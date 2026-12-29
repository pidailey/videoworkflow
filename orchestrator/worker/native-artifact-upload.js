// Shared immutable artifact journal for native resumable and private bounded relay.
// Only the trusted provider RPC sees session URIs or staging credentials.
// This shadow route cannot create/delete runs, dispatch agents or publish Git.
import {digest} from './auth.js';
const unit=1024*1024,align=256*1024,max=512*unit,maxOutstanding=2*1024*unit;
export const relayMax=32*unit;
const hex=(n,x)=>typeof x==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(x);
const file=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(x);
const receipt=x=>typeof x==='string'&&x.length>=50&&x.length<=8192&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
const safeName=x=>typeof x==='string'&&x.length<=120&&/^[A-Za-z0-9][A-Za-z0-9_.-]*\.(?:mp4|webm|mov|m4a|mp3|wav|flac|ogg|png|jpg|jpeg|webp|pdf|txt|json|zip|vtt|srt)$/i.test(x)&&!x.includes('..');
const allowed={
 thumbnails:['image/png','image/jpeg','image/webp'],
 captions:['text/plain','text/vtt','application/x-subrip'],
 packages:['application/zip','application/json','application/pdf','text/plain'],
 videos:['video/mp4','video/webm','video/quicktime','audio/mp4','audio/mpeg','audio/wav','audio/flac','audio/ogg'],
 temporary:['video/mp4','video/webm','video/quicktime','audio/mp4','audio/mpeg','audio/wav','audio/flac','audio/ogg','image/png','image/jpeg','image/webp','application/pdf','text/plain','application/json','application/zip','text/vtt','application/x-subrip']
};
const fail=()=>{throw Error('native artifact unavailable')};
export function validNativeUpload(v){
 return v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')==='filename,kind,md5,mime_type,public_safe,sha256,size_bytes'&&typeof v.public_safe==='boolean'&&Object.hasOwn(allowed,v.kind)&&(v.kind!=='temporary'||!v.public_safe)&&safeName(v.filename)&&allowed[v.kind].includes(v.mime_type)&&hex(64,v.sha256)&&hex(32,v.md5)&&Number.isSafeInteger(v.size_bytes)&&v.size_bytes>0&&v.size_bytes<=max;
}
export const validRelayUpload=v=>validNativeUpload(v)&&v.public_safe===false&&v.size_bytes<=relayMax;
export function createNativeArtifactUpload({db,resolver,provider,lease,actor,fence,clock,pointerFlush,transport='native'}){
 const relay=transport==='relay',method=relay?'serverStorageRelay':'serverStorageArtifact';
 if(!['native','relay'].includes(transport)||typeof resolver?.resolveArtifactRun!=='function'||typeof provider?.[method]!=='function'||typeof provider?.serverStorageIdentity!=='function')fail();
 const first=(q,...a)=>db.prepare(q).bind(...a).first();
 const check=async()=>{const g=await fence(lease,actor,clock());if(!await first('SELECT 1 AS ok WHERE ('+g.sql+')',...g.params))fail();return g};
 async function mapping(kind){
  await check();const j=await first('SELECT source_head,source_revision FROM orch_jobs WHERE job_id=?',lease.job_id);
  if(!hex(40,j?.source_head)||!Number.isSafeInteger(j.source_revision)||j.source_revision<0)fail();
  const query={pipeline:'video',account_id:actor.account_id,run:actor.run_id,source_head:j.source_head,source_revision:j.source_revision};
  const resolved=await resolver.resolveArtifactRun(query);
  if(resolved?.active!==true||Object.keys(query).some(k=>resolved[k]!==query[k])||!hex(32,resolved.creation_instance)||!hex(64,resolved.creator_id)||!hex(64,resolved.storage_identity)||!file(resolved.folder_id)||!Object.hasOwn(allowed,kind)||!file(resolved.layout?.[kind])||resolved.layout[kind]===resolved.folder_id)fail();
  await check();return {...query,creation_instance:resolved.creation_instance,creator_id:resolved.creator_id,storage_identity:resolved.storage_identity,folder_id:resolved.folder_id,container_id:resolved.layout[kind]};
 }
 async function approvedShare(m,v){
  if(!(v.public_safe===true||v.public_safe===1))return;
  // Agent declaration alone is never owner approval. A separate private
  // resolver decision must bind this exact class and immutable output bytes.
  if(typeof resolver.authorizeArtifactShare!=='function'||await resolver.authorizeArtifactShare({
   pipeline:m.pipeline,account_id:m.account_id,run:m.run,source_head:m.source_head,source_revision:m.source_revision,
   creation_instance:m.creation_instance,step_id:lease.step_id,kind:v.kind,filename:v.filename,mime_type:v.mime_type,
   sha256:v.sha256,md5:v.md5,size_bytes:v.size_bytes
  })!==true)fail();
  await check();
 }
 function same(a,b){return ['source_head','source_revision','creation_instance','creator_id','storage_identity','folder_id','container_id'].every(k=>a[k]===b[k])}
 async function current(id){
  if(!hex(64,id))fail();
  const r=await first('SELECT * FROM orch_native_uploads WHERE upload_id=?',id);
  if(!r||r.transport!==transport||r.job_id!==lease.job_id||r.lease_epoch!==lease.lease_epoch||r.account_id!==actor.account_id||r.run_id!==actor.run_id)fail();
  const m=await mapping(r.kind);if(!same(r,m))fail();await approvedShare(m,r);return r;
 }
 const scope=r=>({pipeline:'video',run:r.run_id,creation_instance:r.creation_instance});
 const params=r=>({expectedIdentity:r.storage_identity,folderId:r.folder_id,containerId:r.container_id,kind:r.kind,name:r.filename,mime:r.mime_type,size:r.size_bytes,sha256:r.sha256,md5:r.md5,publicSafe:r.public_safe===1});
 const status=r=>({upload_id:r.upload_id,offset:r.offset,size_bytes:r.size_bytes,sha256:r.sha256,...(relay?{transport:'relay'}:{chunk_size:unit}),status:relay?(r.status==='starting'?'staging':r.status==='uploading'?(r.lock_token?'committing':'staged'):r.status):r.status,shadow:true,...(r.status==='ready'&&r.view_link?{view_url:r.view_link,reader:true}:{})});
 const call=(r,verb,args,stream)=>stream===undefined?provider[method](scope(r),verb,args):provider[method](scope(r),verb,args,stream);
 const validResult=(r,x)=>x&&x.identity===r.storage_identity&&x.fileId===r.file_id;
 async function start(v){
  if(!(relay?validRelayUpload(v):validNativeUpload(v)))fail();const m=await mapping(v.kind);await approvedShare(m,v);
  const id=await digest(JSON.stringify([relay?'relay-artifact-v1':'native-artifact-v1',lease.job_id,lease.lease_epoch,actor.account_id,actor.run_id,m.source_head,m.source_revision,m.creation_instance,m.storage_identity,m.folder_id,m.container_id,v.kind,v.filename,v.mime_type,v.sha256,v.md5,v.size_bytes,v.public_safe]));
  const existing=await first('SELECT upload_id FROM orch_native_uploads WHERE upload_id=?',id);
  let quota=maxOutstanding;
  if(!existing){const capacity=await provider.serverStorageIdentity();if(capacity?.identity!==m.storage_identity||!Number.isSafeInteger(capacity.availableBytes)||capacity.availableBytes<0)fail();quota=Math.min(maxOutstanding,capacity.availableBytes)}
  const g=await check();
  // Account-wide cap covers all unsettled sessions including ambiguous start or
  // expired private receipt. No automatic quota release or duplicate initiation.
  await db.prepare("INSERT INTO orch_native_uploads(upload_id,job_id,lease_epoch,account_id,run_id,source_head,source_revision,creation_instance,creator_id,storage_identity,folder_id,container_id,kind,filename,mime_type,sha256,md5,size_bytes,public_safe,status,created_at,transport) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'preparing',?,? WHERE ("+g.sql+") AND (SELECT count(*) FROM orch_native_uploads WHERE job_id=? AND lease_epoch=?)<32 AND COALESCE((SELECT sum(size_bytes) FROM orch_native_uploads WHERE status!='ready'),0)+?<=? ON CONFLICT(upload_id) DO NOTHING")
   .bind(id,lease.job_id,lease.lease_epoch,actor.account_id,actor.run_id,m.source_head,m.source_revision,m.creation_instance,m.creator_id,m.storage_identity,m.folder_id,m.container_id,v.kind,v.filename,v.mime_type,v.sha256,v.md5,v.size_bytes,v.public_safe?1:0,clock(),transport,...g.params,lease.job_id,lease.lease_epoch,v.size_bytes,quota).run();
  let r=await current(id);
  if(r.status==='preparing'){
   const reserved=await call(r,'reserve',params(r));
   if(reserved?.identity!==r.storage_identity||!file(reserved.fileId)||[r.folder_id,r.container_id].includes(reserved.fileId))fail();
   await current(id);const gate=await check();
   await db.prepare("UPDATE orch_native_uploads SET status='reserved',file_id=? WHERE upload_id=? AND status='preparing' AND file_id IS NULL AND ("+gate.sql+")").bind(reserved.fileId,id,...gate.params).run();
   r=await current(id);
  }
  if(relay||r.status!=='reserved')return status(r);
  const gate=await check();
  const claimed=await db.prepare("UPDATE orch_native_uploads SET status='starting' WHERE upload_id=? AND status='reserved' AND file_id=? AND ("+gate.sql+") RETURNING upload_id").bind(id,r.file_id,...gate.params).first();
  if(!claimed)return status(await current(id));
  // Exactly one start per reserved file ID. On ambiguous response leave
  // starting + outstanding quota, never restart automatically.
  const started=await call(r,'start',{...params(r),fileId:r.file_id});
  if(!validResult(r,started)||!receipt(started.receipt)||started.offset!==0||!Number.isSafeInteger(started.expiresAt)||started.expiresAt<=clock()*1000||started.expiresAt>clock()*1000+86401000)fail();
  await current(id);const post=await check();
  await db.prepare("UPDATE orch_native_uploads SET status='uploading',receipt=?,receipt_expires_ms=? WHERE upload_id=? AND status='starting' AND file_id=? AND ("+post.sql+")").bind(started.receipt,started.expiresAt,id,r.file_id,...post.params).run();
  const saved=await current(id);if(saved.status!=='uploading'||saved.receipt!==started.receipt)fail();return status(saved);
 }
 async function lock(r){
  const g=await check(),token=crypto.randomUUID();
  const got=await db.prepare("UPDATE orch_native_uploads SET lock_token=?,lock_until=? WHERE upload_id=? AND status='uploading' AND (lock_token IS NULL OR lock_until<=?) AND ("+g.sql+") RETURNING upload_id").bind(token,clock()+120,r.upload_id,clock(),...g.params).first();
  if(!got)fail();return token;
 }
 async function unlock(id,token){await db.prepare("UPDATE orch_native_uploads SET lock_token=NULL,lock_until=NULL WHERE upload_id=? AND status='uploading' AND lock_token=?").bind(id,token).run()}
 async function chunk(id,index,bytes){
  if(relay)fail();
  let r=await current(id);
  if(!Number.isSafeInteger(index)||index<0||index>=Math.ceil(r.size_bytes/unit)||!(bytes instanceof Uint8Array)||bytes.length!==Math.min(unit,r.size_bytes-index*unit))fail();
  const h=await digest(bytes),begin=index*unit,end=begin+bytes.length;
  let old=await first('SELECT sha256,size_bytes FROM orch_native_upload_chunks WHERE upload_id=? AND chunk_index=?',id,index);
  if(old&&(old.sha256!==h||old.size_bytes!==bytes.length))fail();
  if(r.offset>=end){if(!old)fail();return status(r)}
  if(r.status!=='uploading'||r.offset<begin||!receipt(r.receipt)||r.receipt_expires_ms<=clock()*1000)fail();
  const token=await lock(r);
  try{
   r=await current(id);if(r.lock_token!==token||r.offset<begin||r.offset>=end)fail();
   const gate=await check();
   await db.prepare("INSERT INTO orch_native_upload_chunks(upload_id,chunk_index,sha256,size_bytes) SELECT ?,?,?,? WHERE ("+gate.sql+") AND EXISTS(SELECT 1 FROM orch_native_uploads WHERE upload_id=? AND lock_token=? AND lock_until>?) ON CONFLICT(upload_id,chunk_index) DO NOTHING").bind(id,index,h,bytes.length,...gate.params,id,token,clock()).run();
   old=await first('SELECT sha256,size_bytes FROM orch_native_upload_chunks WHERE upload_id=? AND chunk_index=?',id,index);
   if(!old||old.sha256!==h||old.size_bytes!==bytes.length)fail();
   const offset=r.offset;
   if(offset%align!==0||offset>=end)fail();
   const result=await call(r,'chunk',{expectedIdentity:r.storage_identity,receipt:r.receipt,offset,bytes:bytes.slice(offset-begin)});
   if(!validResult(r,result)||!['pending','complete'].includes(result.state)||!Number.isSafeInteger(result.offset)||result.offset<offset||result.offset>end||(result.offset===r.size_bytes)!==(result.state==='complete')||result.offset!==r.size_bytes&&result.offset%align!==0)fail();
   await current(id);const post=await check();
   await db.prepare("UPDATE orch_native_uploads SET offset=? WHERE upload_id=? AND status='uploading' AND lock_token=? AND lock_until>? AND offset=? AND ("+post.sql+")").bind(result.offset,id,token,clock(),offset,...post.params).run();
   const saved=await current(id);if(saved.offset!==result.offset)fail();return status(saved);
  }finally{await unlock(id,token)}
 }
 async function finalize(id){
  if(relay)return finalizeRelay(id);
  let r=await current(id);if(r.status==='ready')return status(r);
  if(r.status!=='uploading'||r.offset!==r.size_bytes||!receipt(r.receipt)||r.receipt_expires_ms<=clock()*1000)fail();
  const token=await lock(r);
  try{
   r=await current(id);if(r.lock_token!==token||r.offset!==r.size_bytes)fail();
   const proof=await call(r,'finalize',{expectedIdentity:r.storage_identity,receipt:r.receipt});
   if(!validResult(r,proof)||proof.state!=='ready'||proof.folderId!==r.folder_id||proof.sha256!==r.sha256||proof.size!==r.size_bytes||(r.public_safe===1?proof.viewLink!=='https://drive.google.com/open?id='+r.file_id:proof.viewLink!==undefined))fail();
   await current(id);const gate=await check();
   await db.prepare("UPDATE orch_native_uploads SET status='ready',view_link=?,receipt=NULL,receipt_expires_ms=NULL,lock_token=NULL,lock_until=NULL WHERE upload_id=? AND status='uploading' AND lock_token=? AND lock_until>? AND offset=size_bytes AND ("+gate.sql+")").bind(proof.viewLink??null,id,token,clock(),...gate.params).run();
   const saved=await current(id);if(saved.status!=='ready'||saved.receipt!==null)fail();
   try{await pointerFlush?.()}catch{} // D1 is canonical; pointer delivery is retryable.
   return status(await current(id));
  }finally{await unlock(id,token)}
 }
 // A stream is transferred once, after a durable CAS and current lease. The
 // provider independently counts and hashes all bytes before sealing its receipt.
 // No caller-supplied URL or raw staging credential crosses this boundary.
 async function stage(id,stream,length){
  if(!relay||!(stream instanceof ReadableStream)||!Number.isSafeInteger(length)||length<1||length>relayMax)fail();
  const r=await current(id);
  if(r.status!=='reserved'||r.size_bytes!==length||r.public_safe!==0||!file(r.file_id))fail();
  const gate=await check();
  const claimed=await db.prepare("UPDATE orch_native_uploads SET status='starting' WHERE upload_id=? AND status='reserved' AND transport='relay' AND file_id=? AND ("+gate.sql+") RETURNING upload_id").bind(id,r.file_id,...gate.params).first();
  if(!claimed)fail();
  // Stage failure/lost ACK keeps outstanding quota and never restarts.
  const staged=await call(r,'stage',{...params(r),fileId:r.file_id},stream);
  if(!validResult(r,staged)||!receipt(staged.receipt)||!Number.isSafeInteger(staged.expiresAt)||staged.expiresAt<=clock()*1000||staged.expiresAt>clock()*1000+3601000)fail();
  await current(id);const post=await check();
  await db.prepare("UPDATE orch_native_uploads SET status='uploading',receipt=?,receipt_expires_ms=?,offset=size_bytes WHERE upload_id=? AND status='starting' AND transport='relay' AND file_id=? AND ("+post.sql+")").bind(staged.receipt,staged.expiresAt,id,r.file_id,...post.params).run();
  const saved=await current(id);if(saved.status!=='uploading'||saved.receipt!==staged.receipt||saved.offset!==saved.size_bytes)fail();return status(saved);
 }
 async function finalizeRelay(id){
  let r=await current(id);if(r.status==='ready')return status(r);
  if(r.status!=='uploading'||r.offset!==r.size_bytes||r.public_safe!==0||!receipt(r.receipt)||!r.receipt_expires_ms||(!r.lock_token&&r.receipt_expires_ms<=clock()*1000))fail();
  // One irreversible provider commit. Never unlock it for retry, even if
  // the response times out. Subsequent explicit finalize can only inspect.
  const gate=await check(),token=crypto.randomUUID();
  const claimed=await db.prepare("UPDATE orch_native_uploads SET lock_token=? WHERE upload_id=? AND status='uploading' AND transport='relay' AND lock_token IS NULL AND receipt_expires_ms>? AND ("+gate.sql+") RETURNING upload_id").bind(token,id,clock()*1000,...gate.params).first();
  r=await current(id);if(r.status==='ready')return status(r);
  if(!r.lock_token)fail();
  const verb=claimed&&r.lock_token===token?'commit':'inspect';
  if(verb==='commit'&&r.receipt_expires_ms<=clock()*1000)fail();
  const proof=await call(r,verb,{expectedIdentity:r.storage_identity,receipt:r.receipt});
  if(!validResult(r,proof)||proof.state!=='ready'||proof.folderId!==r.folder_id||proof.sha256!==r.sha256||proof.size!==r.size_bytes||proof.viewLink!==undefined)fail();
  const latest=await current(id);if(latest.status==='ready')return status(latest);
  const post=await check();
  const savedWrite=await db.prepare("UPDATE orch_native_uploads SET status='ready',view_link=NULL,receipt=NULL,receipt_expires_ms=NULL,lock_token=NULL,lock_until=NULL WHERE upload_id=? AND status='uploading' AND transport='relay' AND lock_token=? AND offset=size_bytes AND ("+post.sql+")").bind(id,r.lock_token,...post.params).run();
  const saved=await current(id);if(saved.status!=='ready'||saved.receipt!==null)fail();
  if(savedWrite.meta?.changes===1){try{await pointerFlush?.()}catch{}}
  return status(saved);
 }
 return {start,chunk,stage,finalize,inspect:async id=>status(await current(id))};
}
