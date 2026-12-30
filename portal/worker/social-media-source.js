// Private, unbound final-media verification primitives. No HTTP handler,
// Composio credentials, arbitrary URLs, registry writes, or publishing actions.
// A trusted future broker must read the exact creator-scoped canonical review,
// current server mapping and immutable native-upload journal independently.
import {createHash} from 'node:crypto';
const UNIT=1024*1024,MAX=512*UNIT;
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(x);
const run=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(x)&&!x.startsWith('draft-')&&!['constructor','prototype','__proto__'].includes(x);
const filename=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,115}\.mp4$/i.test(x)&&!x.includes('..');
const integer=(x,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const deny=(status=503)=>{const e=Error('Verified private final media unavailable.');e.status=status;throw e};
const sha=b=>createHash('sha256').update(b).digest('hex');
const scopeFields=['pipeline','run','creation_instance','creator_id','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','owner_permission_id','folder_id','container_id','artifact_sha256','artifact_size','artifact_filename'];
const exact=(v,fields)=>object(v)&&Object.keys(v).sort().join(',')===[...fields].sort().join(',');
const select=(v,fields)=>Object.fromEntries(fields.map(k=>[k,v[k]]));
const same=(a,b,fields)=>fields.every(k=>a?.[k]===b?.[k]);
function checkedScope(scope){
 if(!exact(scope,scopeFields)||scope.pipeline!=='video'||!run(scope.run)||!hex(scope.creation_instance,32)||!hex(scope.creator_id,64)||!hex(scope.source_head,40)||!integer(scope.source_revision,1)||!hex(scope.final_review_sha256,64)||!hex(scope.approval_scope_sha256,64)||!hex(scope.storage_identity,64)||![scope.owner_permission_id,scope.folder_id,scope.container_id].every(id)||scope.folder_id===scope.container_id||!hex(scope.artifact_sha256,64)||!integer(scope.artifact_size,1,MAX)||!filename(scope.artifact_filename))deny();
 return Object.freeze(select(scope,scopeFields));
}
const receiptFields=['upload_id','job_id','lease_epoch','account_id','run_id','source_head','source_revision','creation_instance','creator_id','storage_identity','folder_id','container_id','kind','filename','mime_type','sha256','md5','size_bytes','public_safe','file_id','status','offset','transport'];
// Only actual ready, private, native resumable receipts are accepted. A relay
// receipt has no independently recorded per-chunk hashes and cannot authorize
// arbitrary range delivery. One exact receipt is required; conflicts fail.
export function verifyFinalMediaReceipt(scopeValue,receiptRows,chunkRows){
 const scope=checkedScope(scopeValue);
 if(!Array.isArray(receiptRows)||receiptRows.length!==1)deny(409);
 const r=receiptRows[0];
 if(!object(r)||!hex(r.upload_id,64)||!hex(r.job_id,32)||!integer(r.lease_epoch,1)||!id(r.account_id)||r.run_id!==scope.run||!hex(r.source_head,40)||!integer(r.source_revision,1,scope.source_revision)||r.source_revision===scope.source_revision&&r.source_head!==scope.source_head||!same(r,scope,['creation_instance','creator_id','storage_identity','folder_id','container_id'])||r.kind!=='videos'||r.filename!==scope.artifact_filename||r.mime_type!=='video/mp4'||r.sha256!==scope.artifact_sha256||!hex(r.md5,32)||r.size_bytes!==scope.artifact_size||r.public_safe!==0||!id(r.file_id)||[scope.folder_id,scope.container_id].includes(r.file_id)||r.status!=='ready'||r.transport!=='native'||r.offset!==r.size_bytes||r.view_link!==null||r.receipt!==null||r.receipt_expires_ms!==null||r.lock_token!==null||r.lock_until!==null)deny(409);
 const n=Math.ceil(r.size_bytes/UNIT);
 if(!Array.isArray(chunkRows)||chunkRows.length!==n)deny(409);
 const hashes=new Map();
 for(const c of chunkRows){
  if(!object(c)||c.upload_id!==r.upload_id||!integer(c.chunk_index,0,n-1)||hashes.has(c.chunk_index)||!hex(c.sha256,64)||c.size_bytes!==Math.min(UNIT,r.size_bytes-c.chunk_index*UNIT))deny(409);
  hashes.set(c.chunk_index,Object.freeze({sha256:c.sha256,size_bytes:c.size_bytes}));
 }
 // Exactly one digest per aligned native chunk; detach from mutable inputs.
 return Object.freeze({scope,receipt:Object.freeze(select(r,receiptFields)),chunks:Object.freeze(Array.from({length:n},(_,i)=>hashes.get(i)))})
}
// Require a single explicit byte range. Open-ended/large ranges are bounded
// to at most 1MiB; suffix ranges are bounded to the trailing 1MiB. No 200
// response for a partial object and no multipart range support.
export function boundedMediaRange(value,size){
 if(!integer(size,1,MAX)||typeof value!=='string'||value.length>60)deny(416);
 const match=/^bytes=(\d{0,10})-(\d{0,10})$/.exec(value);if(!match||!match[1]&&!match[2])deny(416);
 let start,end;
 if(!match[1]){
  const count=Number(match[2]);if(!integer(count,1))deny(416);
  end=size-1;start=Math.max(0,size-Math.min(UNIT,count));
 }else{
  start=Number(match[1]);const requested=match[2]?Number(match[2]):size-1;
  if(!integer(start,0,size-1)||!integer(requested,start))deny(416);
  end=Math.min(requested,size-1,start+UNIT-1);
 }
 return {start,end};
}
const metadataFields=['identity','owner_permission_id','folder_id','parent_id','file_id','filename','mime_type','description','size_bytes','sha256','md5','owned_by_me','owner_only','trashed'];
function checkMetadata(m,s,r){
 const marker='Pidailey server run '+s.pipeline+'/'+s.run+' '+s.creation_instance+' artifact videos '+r.sha256;
 const expected={identity:s.storage_identity,owner_permission_id:s.owner_permission_id,folder_id:s.folder_id,parent_id:s.container_id,file_id:r.file_id,filename:r.filename,mime_type:r.mime_type,description:marker,size_bytes:r.size_bytes,sha256:r.sha256,md5:r.md5,owned_by_me:true,owner_only:true,trashed:false};
 if(!exact(m,metadataFields)||!same(m,expected,metadataFields))deny(409);
}
async function readChunk(response,start,end,receipt,expected){
 const length=end-start+1;
 if(!(response instanceof Response)||response.status!==206||!response.body||response.redirected||response.headers.get('content-range')!==`bytes ${start}-${end}/${receipt.size_bytes}`||response.headers.get('content-length')!==String(length)||response.headers.has('content-encoding')||!['video/mp4','application/octet-stream'].includes(response.headers.get('content-type'))){await response?.body?.cancel?.().catch(()=>{});deny()}
 const reader=response.body.getReader(),data=new Uint8Array(length);let offset=0,timer;
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Private media read timed out.')),15000)});
 try{
  for(;;){const {done,value}=await Promise.race([reader.read(),timeout]);if(done)break;if(!(value instanceof Uint8Array)||value.length===0||offset+value.length>length)deny();data.set(value,offset);offset+=value.length;}
 }finally{clearTimeout(timer);reader.cancel().catch(()=>{});}
 if(offset!==length||expected.size_bytes!==length||sha(data)!==expected.sha256)deny();
 return data;
}
// Future private provider adapter contract:
// - checkCurrent() freshly verifies the same creator session, canonical final
//   review+approval, exact current instance/head/revision and active mapping.
// - verifyHistoricalSource() verifies the immutable ready upload was authorized
//   at its earlier pinned source, assigned producer job and lease epoch,
//   and belongs to this same run/instance.
// - openVerifiedPrivateMedia() performs actual connected-account/lineage,
//   root/container/file/marker/checksum/owner-only-ACL verification and opens
//   only that exact Drive binary object via a trusted provider transport. It
//   returns metadata, readRange(start,end) and recheck() (fresh same metadata).
//   It must pin hosts, reject redirects, never disclose bearer/signed URLs, and
//   rely on exact provider 206 response; an unavailable transport throws.
// None of these are wired in production by this isolated module. Never pass
// client-supplied scopes, approval booleans, receipt rows, callbacks or IDs.
export async function readVerifiedFinalMediaRange({scope,receiptRows,chunkRows,range,checkCurrent,verifyHistoricalSource,openVerifiedPrivateMedia}){
 if(typeof checkCurrent!=='function'||typeof verifyHistoricalSource!=='function'||typeof openVerifiedPrivateMedia!=='function')deny();
 const v=verifyFinalMediaReceipt(scope,receiptRows,chunkRows),s=v.scope,r=v.receipt;
 const {start,end}=boundedMediaRange(range,r.size_bytes);
 const fresh=async()=>{if(!same(checkedScope(await checkCurrent()),s,scopeFields))deny(409)};
 await fresh();
 const historical={...select(r,['upload_id','job_id','lease_epoch','account_id','run_id','source_head','source_revision','creation_instance','creator_id']),pipeline:s.pipeline};
 if(await verifyHistoricalSource(historical)!==true)deny(409);
 await fresh();
 const provider=await openVerifiedPrivateMedia(s,r);
 if(!object(provider)||typeof provider.readRange!=='function'||typeof provider.recheck!=='function')deny();
 checkMetadata(provider.metadata,s,r);
 const output=new Uint8Array(end-start+1);let at=0;
 // At most two aligned chunks; verify bytes before delivering any slice. On
 // failure no partial bytes reach the browser, even from the earlier chunk.
 for(let i=Math.floor(start/UNIT);i<=Math.floor(end/UNIT);i++){
  await fresh();
  const chunkStart=i*UNIT,chunkEnd=Math.min(r.size_bytes-1,chunkStart+UNIT-1);
  const verified=await readChunk(await provider.readRange(chunkStart,chunkEnd),chunkStart,chunkEnd,r,v.chunks[i]);
  const slice=verified.subarray(Math.max(start,chunkStart)-chunkStart,Math.min(end,chunkEnd)-chunkStart+1);
  output.set(slice,at);at+=slice.length;
 }
 if(at!==output.length)deny();
 checkMetadata(await provider.recheck(),s,r);await fresh();
 // Return only bytes and public-safe range information, never a provider URL,
 // file handle, raw receipt, object identity or credential.
 return {bytes:output,start,end,size:r.size_bytes,mime:'video/mp4'};
}
