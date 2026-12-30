// Private named service binding only. It never reads provider bytes, exposes
// a public URL, writes jobs, or takes arbitrary filter/locator input.
const max=512*1024*1024,unit=1024*1024;
const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x)&&!/^0+$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
const same=(a,b,keys)=>keys.every(k=>a?.[k]===b?.[k]);
const fields=['pipeline','run','creation_instance','creator_id','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','folder_id','container_id','artifact_sha256','artifact_size','artifact_filename'];
const deny=()=>{throw Error('Private native media journal unavailable.')};
const project=(r,keys)=>Object.fromEntries(keys.map(k=>[k,r[k]]));
const receiptFields=['upload_id','job_id','lease_epoch','account_id','run_id','source_head','source_revision','creation_instance','creator_id','storage_identity','folder_id','container_id','kind','filename','mime_type','sha256','md5','size_bytes','public_safe','file_id','status','offset','transport','view_link','receipt','receipt_expires_ms','lock_token','lock_until'];
const leaseFields=['upload_id','job_id','account_id','run_id','step_id','agent','generation','selection_revision','lease_epoch','claimed_at','source_head','source_revision','input_digest','creation_instance','creator_id'];
function scopeOk(s){
 return exact(s,fields)&&s.pipeline==='video'&&typeof s.run==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(s.run)&&!s.run.startsWith('draft-')&&!['__proto__','constructor','prototype'].includes(s.run)&&hex(s.creation_instance,32)&&hex(s.creator_id,64)&&hex(s.source_head,40)&&positive(s.source_revision)&&hex(s.final_review_sha256,64)&&hex(s.approval_scope_sha256,64)&&hex(s.storage_identity,64)&&id(s.folder_id)&&id(s.container_id)&&s.folder_id!==s.container_id&&hex(s.artifact_sha256,64)&&positive(s.artifact_size)&&s.artifact_size<=max&&typeof s.artifact_filename==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,115}\.mp4$/i.test(s.artifact_filename)&&!s.artifact_filename.includes('..');
}
function selectionOk(b,s,a){return exact(b,['run','creation_instance','expected_head','expected_revision'])&&b.run===s.run&&b.creation_instance===s.creation_instance&&b.expected_head===s.source_head&&b.expected_revision===s.source_revision&&exact(a,['id','revision','sessionHash'])&&typeof a.id==='string'&&/^[A-Za-z0-9_-]{22}$/.test(a.id)&&positive(a.revision)&&hex(a.sessionHash,64)}
export async function resolveNativeMediaJournal(env,selection,session,expected){
 if(env.NATIVE_FINAL_MEDIA_JOURNAL_ENABLED!=='1'||!env.ORCHESTRATION_DB||!scopeOk(expected)||!selectionOk(selection,expected,session)||typeof env.FINAL_MEDIA_CONSOLE?.nativeMediaScope!=='function'||typeof env.FINAL_MEDIA_CONSOLE?.nativeMediaHistorical!=='function')deny();
 const s=project(expected,fields),fresh=async()=>{const current=await env.FINAL_MEDIA_CONSOLE.nativeMediaScope(selection,session);if(!scopeOk(current)||!same(s,current,fields))deny()};
 await fresh();
 const db=env.ORCHESTRATION_DB;
 const read=async()=>{
  // Query all native/relay or ambiguous matching ready objects; never pick a
  // hidden winner from duplicates. A producer may not choose the file ID.
  const rows=(await db.prepare("SELECT "+receiptFields.join(',')+" FROM orch_native_uploads WHERE run_id=? AND creation_instance=? AND creator_id=? AND storage_identity=? AND folder_id=? AND container_id=? AND kind='videos' AND filename=? AND sha256=? AND size_bytes=? AND status='ready' LIMIT 2").bind(s.run,s.creation_instance,s.creator_id,s.storage_identity,s.folder_id,s.container_id,s.artifact_filename,s.artifact_sha256,s.artifact_size).all()).results;
  if(!Array.isArray(rows)||rows.length!==1)deny();const r=rows[0];
  if(!hex(r.upload_id,64)||!hex(r.job_id,32)||!positive(r.lease_epoch)||!id(r.account_id)||!hex(r.source_head,40)||!positive(r.source_revision)||r.source_revision>s.source_revision||r.source_revision===s.source_revision&&r.source_head!==s.source_head||r.transport!=='native'||r.public_safe!==0||r.mime_type!=='video/mp4'||!id(r.file_id)||[s.folder_id,s.container_id].includes(r.file_id)||!hex(r.md5,32)||r.offset!==r.size_bytes||['view_link','receipt','receipt_expires_ms','lock_token','lock_until'].some(k=>r[k]!==null))deny();
  const lease=await db.prepare('SELECT '+leaseFields.join(',')+' FROM orch_native_media_lease_receipts WHERE upload_id=?').bind(r.upload_id).first();
  if(!lease||!same(lease,r,['upload_id','job_id','account_id','run_id','lease_epoch','source_head','source_revision','creation_instance','creator_id'])||!positive(lease.generation)||!positive(lease.selection_revision)||!positive(lease.claimed_at)||!hex(lease.input_digest,64)||typeof lease.step_id!=='string'||!/^\d\d-[a-z0-9-]{1,40}$/.test(lease.step_id)||typeof lease.agent!=='string'||!['Gemini','ChatGPT','Claude','Muse','Muse/Subhajit'].includes(lease.agent))deny();
  const chunks=(await db.prepare('SELECT upload_id,chunk_index,sha256,size_bytes FROM orch_native_upload_chunks WHERE upload_id=? ORDER BY chunk_index LIMIT 513').bind(r.upload_id).all()).results;
  if(!Array.isArray(chunks)||chunks.length!==Math.ceil(r.size_bytes/unit)||chunks.some((c,i)=>c.upload_id!==r.upload_id||c.chunk_index!==i||!hex(c.sha256,64)||c.size_bytes!==Math.min(unit,r.size_bytes-i*unit)))deny();
  return {receiptRows:[project(r,receiptFields)],chunkRows:chunks,lease:project(lease,leaseFields)};
 };
 const found=await read();
 // Independently verify source assignment at the exact historic Git commit,
 // with the currently selected creator still authenticated. No proof by name.
 if(await env.FINAL_MEDIA_CONSOLE.nativeMediaHistorical(selection,session,s,found.lease)!==true)deny();
 await fresh();if(JSON.stringify(found)!==JSON.stringify(await read()))deny();
 return found;
}
