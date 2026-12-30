// The browser never receives storage pointers, provider identities, or credentials.
// Console owns all source and immutable style checks; recheck the exact Portal
// account and hashed session on both sides of its named private RPC.
import {currentAccount,readCookie,sessionHash} from './auth.js';

const path='/api/visual-quality',maxRequest=4096,maxStyles=100;
const encode=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true});
const response=(status,body)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
const errors={400:'Invalid visual quality request.',401:'Sign in required.',403:'Access denied.',404:'Source unavailable.',405:'Method not allowed.',409:'Visual quality source changed. Refresh before retrying.',413:'Request too large.',429:'Too many requests. Try again later.',503:'Visual quality unavailable. Refresh before retrying.'};
const err=status=>response(status,{error:errors[status]||errors[503]});
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s);
const run=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(s)&&!s.startsWith('draft-')&&!['constructor','prototype','__proto__'].includes(s);
const revision=n=>Number.isSafeInteger(n)&&n>=1;
const approved=a=>a?.status==='approved'&&a.access==='full'&&/^[A-Za-z0-9_-]{22}$/.test(a.id||'')&&revision(a.revision);
const name=s=>typeof s==='string'&&s===s.trim()&&s.length>=1&&s.length<=70&&encode.encode(s).length<=70&&!/[\x00-\x1f\x7f-\x9f]/.test(s);
const styleId=s=>hex(s,32)&&s!=='0'.repeat(32);
const timestamp=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|\+00:00)$/.test(s)&&Number.isFinite(Date.parse(s));
function safeStyle(s){
 if(!obj(s)||!styleId(s.style_id)||!name(s.name)||(!hex(s.style_sha256,64)||s.style_sha256==='0'.repeat(64))||!timestamp(s.createdAt))throw Error('Invalid saved style projection');
 return {style_id:s.style_id,name:s.name,style_sha256:s.style_sha256,createdAt:s.createdAt}
}
function projection(j){
 if(!obj(j)||j.available!==true||!Array.isArray(j.styles)||j.styles.length>maxStyles)throw Error('Invalid style list');
 const styles=j.styles.map(safeStyle);
 if(new Set(styles.map(s=>s.style_id)).size!==styles.length)throw Error('Duplicate style');
 return {styles,available:true}
}
async function readBody(req){
 const declared=req.headers.get('content-length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>maxRequest))return {status:413};
 if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return {status:400};
 const reader=req.body?.getReader();if(!reader)return {status:400};
 const parts=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxRequest)return {status:413};parts.push(value)}
  const bytes=new Uint8Array(size);let at=0;for(const part of parts){bytes.set(part,at);at+=part.byteLength}
  const b=JSON.parse(decode.decode(bytes));
  if(!obj(b)||Object.keys(b).sort().join(',')!=='action,confirmed,creation_instance,expected_head,expected_revision,name,run'||b.action!=='save-style'||b.confirmed!==true||!run(b.run)||!hex(b.creation_instance,32)||!hex(b.expected_head,40)||!revision(b.expected_revision)||!name(b.name))return {status:400};
  return {body:b}
 }catch{return {status:400}}finally{await reader.cancel().catch(()=>{})}
}
export async function visualQuality(req,env){
 try{
  const u=new URL(req.url),write=req.method==='POST';
  if(u.pathname!==path||u.search||u.hash||req.url!==u.origin+path)return err(404);
  if(!env.WORKFLOW_ORIGIN||u.origin!==env.WORKFLOW_ORIGIN||req.headers.has('origin')&&req.headers.get('origin')!==u.origin||write&&req.headers.get('origin')!==u.origin)return err(403);
  if(!['GET','POST'].includes(req.method))return err(405);
  const a=await currentAccount(req,env),token=readCookie(req);
  if(!a||!token)return err(401);
  if(!approved(a))return err(403);
  let body=null;
  if(write){const result=await readBody(req);if(result.status)return err(result.status);body=result.body}
  if(typeof env.CONSOLE_SHARED?.visualQualityRequest!=='function')return err(503);
  const r=await env.CONSOLE_SHARED.visualQualityRequest(req.method,body,{id:a.id,revision:a.revision,sessionHash:sessionHash(env,token)});
  const b=await currentAccount(req,env);
  if(!approved(b)||a.id!==b.id||a.revision!==b.revision||a.email!==b.email||a.drive_profile!==b.drive_profile||a.owner_ref!==b.owner_ref||a.key_created!==b.key_created)return err(403);
  if(!obj(r)||!Number.isInteger(r.status))return err(503);
  if(write&&r.status===202){if(!obj(r.body)||r.body.pending!==true||r.body.retry_after_seconds!==1)return err(503);return response(202,{pending:true,retry_after_seconds:1})}
  if(r.status!==200)return err([400,403,404,409,413,429,503].includes(r.status)?r.status:503);
  return response(200,write?safeStyle(r.body):projection(r.body))
 }catch{return err(503)}
}
