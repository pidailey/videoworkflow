// Portal-only private Neon HTTP transport. Never packaged in Console/orchestration.
// Official Neon serverless HTTP transport reference, f5efb67:
// github.com/neondatabase/serverless/blob/f5efb67c5ddbb3ff7425d0d0b77cfdec4fc00d19/src/http/index.ts
// /src/shims/net/index.ts (api.<host suffix>/sql). No user-supplied SQL.
import {allowed,max,integer,sha,opaque,epoch,error,hash,flushPointerOutbox as flushCore} from './pointer-outbox.js';
const timeout=6000;
const hostPattern=/^ep-[a-z0-9-]{1,58}(?:\.[a-z0-9-]{1,63})+\.neon\.tech$/;
const dbRole=/^[a-zA-Z0-9_]{1,63}$/;
const fixedSQL=`WITH incoming AS MATERIALIZED (
 SELECT * FROM jsonb_to_recordset($1::jsonb) AS v(kind text,scope_hash text,generation bigint,provider text,storage_identity text,target_id text,checksum_sha256 text,size_bytes bigint,source_revision bigint,parent_scope_hash text,tombstone boolean,payload_sha256 text)
), written AS (
 INSERT INTO pidailey_private.storage_pointers AS p(kind,scope_hash,generation,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_scope_hash,tombstone,payload_sha256)
 SELECT kind,scope_hash,generation,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_scope_hash,tombstone,payload_sha256 FROM incoming WHERE TRUE
 ON CONFLICT(kind,scope_hash) DO UPDATE SET generation=EXCLUDED.generation,provider=EXCLUDED.provider,storage_identity=EXCLUDED.storage_identity,target_id=EXCLUDED.target_id,checksum_sha256=EXCLUDED.checksum_sha256,size_bytes=EXCLUDED.size_bytes,source_revision=EXCLUDED.source_revision,parent_scope_hash=EXCLUDED.parent_scope_hash,tombstone=EXCLUDED.tombstone,payload_sha256=EXCLUDED.payload_sha256
 WHERE p.generation<EXCLUDED.generation
 RETURNING kind,scope_hash,generation::text AS generation,payload_sha256
)
SELECT kind,scope_hash,generation,payload_sha256 FROM written
UNION ALL
SELECT p.kind,p.scope_hash,p.generation::text,p.payload_sha256 FROM pidailey_private.storage_pointers p JOIN incoming i ON i.kind=p.kind AND i.scope_hash=p.scope_hash AND i.generation=p.generation AND i.payload_sha256=p.payload_sha256
WHERE NOT EXISTS(SELECT 1 FROM written w WHERE w.kind=p.kind AND w.scope_hash=p.scope_hash)`;
function config(env){
 const raw=env.NEON_POINTER_DATABASE_URL,h=env.NEON_POINTER_EXPECTED_HOST,d=env.NEON_POINTER_DB_NAME,r=env.NEON_POINTER_DB_ROLE;
 if(typeof raw!=='string'||raw.length>2048||/[\x00-\x20\x7f]/.test(raw)||typeof h!=='string'||!hostPattern.test(h)||!dbRole.test(d||'')||!dbRole.test(r||'')||r!=='pidailey_pointer_writer')throw error();
 let u;try{u=new URL(raw)}catch{throw error()}
 if(!['postgresql:','postgres:'].includes(u.protocol)||u.hostname!==h||u.port&&u.port!=='5432'||u.hash||decodeURIComponent(u.pathname)!=='/'+d||decodeURIComponent(u.username)!==r||!u.password)throw error();
 if([...u.searchParams.keys()].some(k=>!['sslmode','channel_binding'].includes(k))||u.searchParams.getAll('sslmode').length!==1||!['require','verify-full'].includes(u.searchParams.get('sslmode'))||u.searchParams.getAll('channel_binding').length>1||u.searchParams.has('channel_binding')&&u.searchParams.get('channel_binding')!=='require')throw error();
 return {raw,endpoint:'https://api.'+h.slice(h.indexOf('.')+1)+'/sql'};
}
async function validateProjected(v,namespace){
 const keys='checksum_sha256,generation,kind,parent_scope_hash,payload_sha256,provider,scope_hash,size_bytes,source_revision,storage_identity,target_id,tombstone';
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==keys||!allowed[namespace]?.has(v.kind)||!sha(v.scope_hash)||!integer(v.generation)||v.provider!=='drive'||typeof v.tombstone!=='boolean'||!sha(v.payload_sha256))throw error();
 const parent=v.kind==='profile_avatar'||v.kind==='run_manifest'||namespace==='orchestrator';
 if(parent?!sha(v.parent_scope_hash):v.parent_scope_hash!==null)throw error();
 const needsContent=namespace==='portal'||namespace==='orchestrator';
 const sizeLimit=v.kind==='profile_manifest'?4096:v.kind==='profile_avatar'?1048576:536870912;
 if(v.tombstone?[v.storage_identity,v.target_id,v.checksum_sha256,v.size_bytes].some(x=>x!==null):!sha(v.storage_identity)||!opaque(v.target_id)||(needsContent?(!sha(v.checksum_sha256)||!integer(v.size_bytes)||v.size_bytes>sizeLimit):(v.checksum_sha256!==null||v.size_bytes!==null)))throw error();
 if(v.source_revision!==null&&!integer(v.source_revision))throw error();
 const value={kind:v.kind,scope_hash:v.scope_hash,generation:v.generation,provider:v.provider,storage_identity:v.storage_identity,target_id:v.target_id,checksum_sha256:v.checksum_sha256,size_bytes:v.size_bytes,source_revision:v.source_revision,parent_scope_hash:v.parent_scope_hash,tombstone:v.tombstone};
 if(await hash(JSON.stringify(value))!==v.payload_sha256)throw error();
 return {...value,payload_sha256:v.payload_sha256};
}
async function boundedJSON(response){
 if(!response.body)throw error();
 const reader=response.body.getReader(),buffer=new Uint8Array(32768);let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(n+value.length>buffer.length)throw error();buffer.set(value,n);n+=value.length;}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,n)))}finally{await reader.cancel().catch(()=>{})}
}
function delay(response,now){
 const v=response?.headers?.get('retry-after');if(!v)return 0;
 const t=/^\d{1,10}$/.test(v)?now+Number(v):Math.floor(Date.parse(v)/1000);
 return Number.isSafeInteger(t)&&t>now?t:0;
}
async function publish(c,values,fetcher){
 let response;try{response=await fetcher(c.endpoint,{method:'POST',headers:{'content-type':'application/json','Neon-Connection-String':c.raw,'Neon-Raw-Text-Output':'true','Neon-Array-Mode':'true'},body:JSON.stringify({query:fixedSQL,params:[JSON.stringify(values)]}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(timeout)});}catch{throw error()}
 if(!response.ok){const e=error();e.retryAt=delay(response,epoch());throw e}
 const data=await boundedJSON(response);if(!Array.isArray(data?.rows)||data.rows.length>values.length)throw error();
 const matched=new Set();
 for(const row of data.rows){
  if(!Array.isArray(row)||row.length!==4)throw error();
  const index=values.findIndex(v=>row[0]===v.kind&&row[1]===v.scope_hash&&row[2]===String(v.generation)&&row[3]===v.payload_sha256);
  if(index<0||matched.has(index))throw error();matched.add(index);
 }
 return matched;
}
// Only Portal owns the Neon credential. The trusted named Worker RPC receives
// the already projected bounded data, validates it again, and sends fixed SQL.
export async function pushPointerBatch(env,namespace,rows,fetcher=fetch){
 if(env.NEON_POINTERS_ENABLED!=='true')return {status:'disabled',accepted:[]};
 if(!Object.hasOwn(allowed,namespace)||!Array.isArray(rows)||!rows.length||rows.length>max)return {status:'unavailable',accepted:[]};
 try{
  const c=config(env),values=await Promise.all(rows.map(r=>validateProjected(r,namespace)));
  if(new Set(values.map(v=>v.kind+':'+v.scope_hash)).size!==values.length)throw error();
  const found=await publish(c,values,fetcher);
  return {status:'ok',accepted:[...found]};
 }catch(e){return {status:'deferred',accepted:[],retryAt:Number.isSafeInteger(e?.retryAt)?e.retryAt:0}}
}
// Preserve the existing private Portal call signature and configuration check
// before any D1 lease. The remote RPC path never accepts user-supplied SQL.
export function flushPointerOutbox(env,db,namespace,fetcher=fetch){
 return flushCore(env,db,namespace,{check:()=>config(env),push:values=>pushPointerBatch(env,namespace,values,fetcher)});
}
