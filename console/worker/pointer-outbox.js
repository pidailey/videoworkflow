// Byte-identical private worker module in Portal, Console and orchestration.
// D1 remains canonical; this module moves only bounded opaque metadata.
// Credential-bearing HTTP transport exists only in Portal.
const SHA=/^[a-f0-9]{64}$/;
const id=/^[-_A-Za-z0-9]{1,180}$/;
const allowed={portal:new Set(['profile_manifest','profile_avatar']),console:new Set(['run_folder','run_manifest']),orchestrator:new Set(['artifact_file','artifact_manifest'])};
const max=8;
const integer=x=>Number.isSafeInteger(x)&&x>=1;
const sha=x=>typeof x==='string'&&SHA.test(x);
const opaque=x=>typeof x==='string'&&id.test(x);
const epoch=()=>Math.floor(Date.now()/1000);
const error=()=>Error('Pointer index unavailable.');
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),v=>v.toString(16).padStart(2,'0')).join('');
function validScope(kind,scope){
 if(typeof scope!=='string'||scope.length>512)return false;
 let a;try{a=JSON.parse(scope)}catch{return false}
 if(!Array.isArray(a)||a.some(x=>typeof x!=='string')||JSON.stringify(a)!==scope)return false;
 if(kind==='profile_manifest'||kind==='profile_avatar')return a.length===1&&/^[A-Za-z0-9_-]{22}$/.test(a[0]||'');
 if(kind==='run_folder'||kind==='run_manifest')return a.length===3&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(a[0]||'')&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(a[1]||'')&&/^[a-f0-9]{32}$/.test(a[2]||'');
 return a.length===1&&sha(a[0]);
}
const keyHash=(kind,scope)=>hash(JSON.stringify(['pidailey-pointer-v1',kind,scope]));
async function project(row,namespace){
 if(!allowed[namespace]?.has(row?.kind)||!validScope(row.kind,row.scope_key)||row.provider!=='drive'||!integer(row.generation)||![0,1].includes(row.tombstone))throw error();
 const tombstone=row.tombstone===1,kind=row.kind;
 const expectedParent=kind==='profile_avatar'?'profile_manifest':kind==='run_manifest'||namespace==='orchestrator'?'run_folder':null;
 if((expectedParent??null)!==row.parent_kind||expectedParent===null&&row.parent_scope!==null||expectedParent!==null&&!validScope(expectedParent,row.parent_scope))throw error();
 if((namespace==='portal'||kind==='run_manifest')&&expectedParent&&row.parent_scope!==row.scope_key)throw error();
 const checksumRequired=namespace==='portal'||namespace==='orchestrator';
 if(tombstone?[row.storage_identity,row.target_id,row.checksum_sha256,row.size_bytes].some(x=>x!==null):!sha(row.storage_identity)||!opaque(row.target_id)||(checksumRequired?(!sha(row.checksum_sha256)||!integer(row.size_bytes)):(row.checksum_sha256!==null||row.size_bytes!==null)))throw error();
 if(row.source_revision!==null&&!integer(row.source_revision))throw error();
 const value={kind,scope_hash:await keyHash(kind,row.scope_key),generation:row.generation,provider:'drive',storage_identity:row.storage_identity,target_id:row.target_id,checksum_sha256:row.checksum_sha256,size_bytes:row.size_bytes,source_revision:row.source_revision,parent_scope_hash:expectedParent?await keyHash(expectedParent,row.parent_scope):null,tombstone};
 return {...value,payload_sha256:await hash(JSON.stringify(value))};
}
async function deliver(env,namespace,values,local){
 const r=namespace==='portal'?await local.push(values):await env.WORKFLOW_DRIVE_PROVIDER.serverStoragePointers(namespace,values);
 if(r?.status!=='ok'){const e=error();if(Number.isSafeInteger(r?.retryAt)&&r.retryAt>epoch())e.retryAt=r.retryAt;throw e}
 if(!Array.isArray(r.accepted)||r.accepted.length>values.length||r.accepted.some(i=>!Number.isSafeInteger(i)||i<0||i>=values.length)||new Set(r.accepted).size!==r.accepted.length)throw error();
 return new Set(r.accepted);
}
// Invoke after an actual committed storage mutation or explicit operator
// recovery, never from status/GET/idle timers. Feature-off touches neither D1
// nor Neon. Remote failure never fails the canonical storage mutation.
export async function flushPointerOutbox(env,db,namespace,local=null){
 if(env.NEON_POINTERS_ENABLED!=='true')return {status:'disabled',acked:0};
 if(!Object.hasOwn(allowed,namespace)||!db)return {status:'unavailable',acked:0};
 if(namespace==='portal'){try{if(typeof local?.check!=='function'||typeof local?.push!=='function')throw error();local.check()}catch{return {status:'unavailable',acked:0}}}else if(typeof env.WORKFLOW_DRIVE_PROVIDER?.serverStoragePointers!=='function')return {status:'unavailable',acked:0};
 let rows=[],token=crypto.randomUUID(),now=epoch(),acked=0;
 const finish=async(r,ok,retryAt=0)=>{
  const next=ok?0:Math.max(retryAt||0,epoch()+Math.min(3600,30*2**Math.min(7,r.attempts||0)));
  const q=ok?"UPDATE pointer_outbox SET ack_generation=generation,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0 WHERE kind=? AND scope_key=? AND generation=? AND lease_token=?":"UPDATE pointer_outbox SET attempts=MIN(16,attempts+1),next_attempt=?,lease_token=NULL,lease_until=0 WHERE kind=? AND scope_key=? AND generation=? AND lease_token=?";
  const result=await db.prepare(q).bind(...(ok?[]:[next]),r.kind,r.scope_key,r.generation,token).run();
  if(ok&&result.meta?.changes===1)acked++;
 };
 try{
  // One atomic bounded lease, not a global scan followed by a race.
  rows=(await db.prepare("UPDATE pointer_outbox SET lease_token=?,lease_until=? WHERE (kind,scope_key) IN (SELECT kind,scope_key FROM pointer_outbox WHERE ack_generation<generation AND next_attempt<=? AND lease_until<=? ORDER BY next_attempt,kind,scope_key LIMIT ?) RETURNING kind,scope_key,generation,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone,attempts").bind(token,now+30,now,now,max).all()).results??[];
  if(!Array.isArray(rows)||rows.length>max)throw error();
  if(!rows.length)return {status:'idle',acked:0};
  const valid=[],values=[];
  for(const r of rows){try{values.push(await project(r,namespace));valid.push(r)}catch{await finish(r,false)}}
  if(values.length){
   let matched;try{matched=await deliver(env,namespace,values,local)}catch(e){for(const r of valid)await finish(r,false,e.retryAt);return {status:'deferred',acked}}
   for(let i=0;i<valid.length;i++)await finish(valid[i],matched.has(i));
  }
  return {status:acked===rows.length?'ok':'deferred',acked};
 }catch{
  // Lease expiry allows recovery after an uncertain D1 acknowledgement;
  // authoritative storage receipt is never rolled back or re-published.
  return {status:'deferred',acked};
 }
}

export {allowed,max,integer,sha,opaque,epoch,error,hash};
