// Private creator-only Drive preview grant. No public routing or publishing.
// The selected current canonical run determines all private provider arguments.
// A human must explicitly confirm the sole possible provider mutation: one
// viewer permission for their exact verified email, on the exact final file.
import {resolveUploadDriveMedia} from './run-lifecycle.js';
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(x);
const exact=(v,keys)=>obj(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
const sha=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),x=>x.toString(16).padStart(2,'0')).join('');
const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
const now=()=>Math.floor(Date.now()/1000);
const fail=(status=503)=>{const e=Error('Private final media unavailable.');e.status=status;throw e};
function request(b){
 const keys=['action','run','creation_instance','expected_head','expected_revision'];
 if(!obj(b)||!['inspect','grant-reader'].includes(b.action)||!exact(b,b.action==='grant-reader'?[...keys,'confirmed']:keys)||b.action==='grant-reader'&&b.confirmed!==true)fail(400);
 return {run:b.run,creation_instance:b.creation_instance,expected_head:b.expected_head,expected_revision:b.expected_revision};
}
function verifiedResult(r,p,expectedId=null){
 if(!obj(r)||r.identity!==p.expectedIdentity||r.sha256!==p.sha256||r.size!==p.size||!['missing','grant_required','ready'].includes(r.state))fail();
 if(r.state==='missing'){
  if(r.access!=='none'||r.fileId!==undefined&&r.fileId!==null||expectedId!==null)fail();return {state:'missing'};
 }
 if(!id(r.fileId)||[p.folderId,p.containerId].includes(r.fileId)||expectedId!==null&&r.fileId!==expectedId)fail();
 if(r.state==='grant_required'){if(r.access!=='none')fail();return {state:'reader_required',fileId:r.fileId}}
 if(!['owner','reader'].includes(r.access))fail();
 return {state:'ready',fileId:r.fileId};
}
function projection(b,p,state,fileId){
 const out={run:b.run,creation_instance:b.creation_instance,source_head:b.expected_head,revision:b.expected_revision,state,filename:p.filename};
 if(state==='ready'){
  if(!id(fileId))fail();
  out.view_url='https://drive.google.com/file/d/'+fileId+'/view';
  out.preview_url='https://drive.google.com/file/d/'+fileId+'/preview';
  out.download_url='https://drive.google.com/uc?export=download&id='+fileId;
 }
 return out;
}
async function grantScope(c,fileId){
 const p=c.params,a=c.authorization,s=c.scope;
 const recipient=await sha(['pidailey-upload-reader-email-v1',a.creator_id,p.email]);
 const grantId=await sha(['pidailey-upload-reader-v1',s.run,s.creation_instance,a.creator_id,a.creation_commit,p.expectedIdentity,p.folderId,p.containerId,fileId,p.sha256,recipient]);
 return {grantId,recipient,vals:[grantId,s.run,s.creation_instance,a.creator_id,a.creation_commit,p.expectedIdentity,p.folderId,p.containerId,fileId,p.sha256,p.filename,p.size,recipient]};
}
// Readback, not a prior receipt, is authoritative. A confirmed reader can
// reconcile an in-flight/uncertain grant without creating any permission.
async function recordReady(db,g){
 await db.prepare("UPDATE upload_drive_readers SET state='ready',lease_token=NULL,lease_until=0,updated=MAX(updated,?) WHERE grant_id=? AND state<>'ready'").bind(now(),g.grantId).run();
}
async function blocked(db,g){
 const r=await db.prepare('SELECT state,lease_until FROM upload_drive_readers WHERE grant_id=?').bind(g.grantId).first();
 return !!(r&&(r.state!=='reserved'||r.lease_until>now()));
}
async function reserve(db,c,g,token,b){
 const t=now(),p=c.params,s=c.scope,a=c.authorization;
 // The active local mapping is checked atomically with the only grant
 // reservation; canonical Git and the Portal grant are fenced separately.
 const r=await db.prepare("INSERT INTO upload_drive_readers(grant_id,run,creation_instance,creator_id,creation_commit,storage_identity,folder_id,container_id,file_id,artifact_sha256,filename,size_bytes,recipient_digest,attempt_head,attempt_revision,state,lease_token,lease_until,created,updated) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'reserved',?,?,?,? WHERE EXISTS(SELECT 1 FROM server_run_drive WHERE pipeline='video' AND run=? AND creation_instance=? AND creator_id=? AND source_head=? AND storage_identity=? AND folder_id=? AND json_extract(layout_json,'$.videos')=? AND status='active' AND lease_token IS NULL AND lease_until<=?) ON CONFLICT(grant_id) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until,attempt_head=excluded.attempt_head,attempt_revision=excluded.attempt_revision,updated=excluded.updated WHERE upload_drive_readers.state='reserved' AND upload_drive_readers.lease_until<=? RETURNING grant_id").bind(...g.vals,b.expected_head,b.expected_revision,token,t+120,t,t,s.run,s.creation_instance,a.creator_id,a.creation_commit,p.expectedIdentity,p.folderId,p.containerId,t,t).first();
 return r?.grant_id===g.grantId;
}
async function transition(db,g,token,state,next){
 const t=now();
 const r=await db.prepare("UPDATE upload_drive_readers SET state=?,lease_token=CASE WHEN ?='attempting' THEN lease_token ELSE NULL END,lease_until=CASE WHEN ?='attempting' THEN lease_until ELSE 0 END,updated=MAX(updated,?) WHERE grant_id=? AND lease_token=? AND state=?"+(next==='attempting'?' AND lease_until>?':'')+' RETURNING state').bind(next,next,next,t,g.grantId,token,state,...(next==='attempting'?[t]:[])).first();
 return r?.state===next;
}
// Portal Drive provider uses this private callback immediately before and
// after the actual permissions.create operation. The callback independently
// resolves the same reviewed creator, pinned current Git head and active
// storage mapping, and requires the exact unexpired durable write token.
export async function uploadDriveMediaGrantFence(env,scope,args,auth,fetcher=fetch){
 try{
  const keys=['expectedIdentity','folderId','containerId','filename','sha256','size','email','expectedFileId','confirmed','authorization'];
  const a=args?.authorization;
  if(!exact(scope,['pipeline','run','creation_instance'])||scope.pipeline!=='video'||!exact(args,keys)||args.confirmed!==true||!id(args.expectedFileId)||!exact(a,['id','revision','sessionHash','creator_id','creation_commit','expected_head','expected_revision','grant_id','grant_token'])||typeof a.grant_id!=='string'||! /^[a-f0-9]{64}$/.test(a.grant_id)||typeof a.grant_token!=='string'||! /^[a-f0-9]{32}$/.test(a.grant_token))return false;
  const b={run:scope.run,creation_instance:scope.creation_instance,expected_head:a.expected_head,expected_revision:a.expected_revision};
  const c=await resolveUploadDriveMedia(env,b,auth,fetcher),p=c.params;
  if(Object.keys(p).some(k=>args[k]!==p[k])||Object.keys(c.authorization).some(k=>a[k]!==c.authorization[k]))return false;
  const g=await grantScope(c,args.expectedFileId);if(g.grantId!==a.grant_id)return false;
  const locked=async()=>env.DB.prepare("SELECT grant_id FROM upload_drive_readers WHERE grant_id=? AND run=? AND creation_instance=? AND creator_id=? AND creation_commit=? AND storage_identity=? AND folder_id=? AND container_id=? AND file_id=? AND artifact_sha256=? AND filename=? AND size_bytes=? AND recipient_digest=? AND attempt_head=? AND attempt_revision=? AND state='attempting' AND lease_token=? AND lease_until>?").bind(...g.vals,b.expected_head,b.expected_revision,a.grant_token,now()).first();
  if((await locked())?.grant_id!==g.grantId)return false;
  await c.recheck();return (await locked())?.grant_id===g.grantId;
 }catch{return false}
}
export async function uploadDriveMedia(env,body,auth,fetcher=fetch){
 try{
  const b=request(body),rpc=env.WORKFLOW_DRIVE_PROVIDER;
  if(typeof rpc?.serverStorageUploadView!=='function')fail();
  const c=await resolveUploadDriveMedia(env,b,auth,fetcher),p=c.params;
  const out=(state,fileId)=>json(projection(b,p,state,fileId));
  const inspect=async()=>verifiedResult(await rpc.serverStorageUploadView(c.scope,'inspect',p),p);
  let r;
  try{r=await inspect()}catch{await c.recheck();return out('unavailable')}
  await c.recheck();
  if(r.state==='missing')return out('missing');
  const g=await grantScope(c,r.fileId);
  if(r.state==='ready'){await recordReady(env.DB,g);await c.recheck();return out('ready',r.fileId)}
  // Inspection is always read-only at Drive. A prior attempted/ambiguous
  // permission is never automatically replayed, even after a lease expires.
  if(body.action!=='grant-reader')return out(await blocked(env.DB,g)?'unavailable':'reader_required');
  const token=nonce();
  if(!await reserve(env.DB,c,g,token,b))return out('unavailable');
  let dispatch=false;
  try{
   await c.recheck();
   if(!await transition(env.DB,g,token,'reserved','attempting'))return out('unavailable');
   dispatch=true;
   // Provider independently revalidates this private session, immutable
   // creator receipt, exact file ID, file ACL and recipient before writing.
   r=verifiedResult(await rpc.serverStorageUploadView(c.scope,'grant-reader',{...p,expectedFileId:r.fileId,confirmed:true,authorization:{...c.authorization,expected_head:b.expected_head,expected_revision:b.expected_revision,grant_id:g.grantId,grant_token:token}}),p,r.fileId);
   if(r.state!=='ready')return out('unavailable');
   await c.recheck();await recordReady(env.DB,g);await c.recheck();
   return out('ready',r.fileId);
  }finally{
   if(dispatch)await transition(env.DB,g,token,'attempting','uncertain');
   else await transition(env.DB,g,token,'reserved','reserved');
  }
 }catch(e){
  const status=[400,403,409,503].includes(e?.status)?e.status:503;
  return json({error:status===400?'Invalid final media request.':status===403?'Verified creator access required.':status===409?'Current reviewed output changed; refresh.':'Private final media unavailable or its access update is unconfirmed.'},status);
 }
}
