// Future trusted selected creator media broker. No public route, no upload
// transport, no public ACL or browser-supplied file/receipt identifier.
import {openServerStorageFinalMedia} from './server-storage-provider.js';
import {boundedMediaRange,readVerifiedFinalMediaRange,verifyFinalMediaReceipt} from './social-media-source.js';
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(v);
const exact=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===fields.slice().sort().join(',');
const fields=['pipeline','run','creation_instance','creator_id','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','folder_id','container_id','artifact_sha256','artifact_size','artifact_filename'];
const same=(a,b,keys)=>keys.every(k=>a?.[k]===b?.[k]);
const deny=()=>{throw Error('Private native media unavailable.')};
function checkedBroker(env,selected,session){
 const console=env.CONSOLE_SHARED,journal=env.NATIVE_FINAL_MEDIA_JOURNAL,owner=env.SERVER_DRIVE_OWNER_PERMISSION_ID;
 if(env.NATIVE_FINAL_MEDIA_BROKER_ENABLED!=='1'||env.SERVER_DRIVE_SOCIAL_MEDIA_READ_ENABLED!=='1'||env.SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED!=='1'||!id(owner)||typeof console?.nativeMediaScope!=='function'||typeof console?.nativeMediaHistorical!=='function'||typeof journal?.resolveNativeMediaJournal!=='function'||!exact(selected,['run','creation_instance','expected_head','expected_revision'])||!exact(session,['id','revision','sessionHash'])||typeof session.id!=='string'||! /^[A-Za-z0-9_-]{22}$/.test(session.id)||!hex(session.sessionHash,64)||!Number.isSafeInteger(session.revision)||session.revision<1)deny();
 return {console,journal,owner};
}
function selectedScope(s,selected){
 if(!exact(s,fields)||s.pipeline!=='video'||s.run!==selected.run||s.creation_instance!==selected.creation_instance||s.source_head!==selected.expected_head||s.source_revision!==selected.expected_revision)deny();return s
}
const pinFields=['account_id','account_revision','owner_ref','run','creation_instance','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','artifact_id','file_id','artifact_generation','artifact_sha256','artifact_size','mime_type','metadata_sha256'];
const pick=(o,ks)=>Object.fromEntries(ks.map(k=>[k,o[k]]));
function expectedPin(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||pinFields.some(k=>!Object.hasOwn(v,k)||v[k]===undefined||v[k]===null))deny();
 // Do not use the expected file/receipt ID to select storage objects. The
 // pin is only an equality fence against an independently resolved receipt.
 return Object.freeze(pick(v,pinFields));
}
async function publicationContract(console,selected,session){
 if(typeof console.nativeMediaPublicationScope!=='function')deny();
 const p=await console.nativeMediaPublicationScope(selected,session);
 if(!exact(p,['scope','metadata','metadata_sha256','duration_ms'])||!Number.isSafeInteger(p.duration_ms)||p.duration_ms<1||p.duration_ms>1500000||!hex(p.metadata_sha256,64)||!exact(p.metadata,['title','description','tags','summary']))deny();
 return {...p,scope:selectedScope(p.scope,selected)};
}
async function journalProof(journal,selected,session,scope,owner){
 const receipt=await journal.resolveNativeMediaJournal(selected,session,scope);
 if(!exact(receipt,['receiptRows','chunkRows','lease'])||!receipt.lease)deny();
 const v=verifyFinalMediaReceipt({...scope,owner_permission_id:owner},receipt.receiptRows,receipt.chunkRows),r=v.receipt,l=receipt.lease;
 if(!same(r,l,['upload_id','job_id','lease_epoch','account_id','run_id','source_head','source_revision','creation_instance','creator_id'])||!Number.isSafeInteger(l.generation)||l.generation<1)deny();
 return {receipt,r,l};
}
function sourcePin(scope,session,metadata_sha256,r,l){
 const generation='job-'+r.job_id+'-g'+l.generation+'-l'+r.lease_epoch;
 return {account_id:session.id,account_revision:session.revision,owner_ref:scope.creator_id,run:scope.run,creation_instance:scope.creation_instance,source_head:scope.source_head,source_revision:scope.source_revision,final_review_sha256:scope.final_review_sha256,approval_scope_sha256:scope.approval_scope_sha256,storage_identity:scope.storage_identity,artifact_id:r.upload_id,file_id:r.file_id,artifact_generation:generation,artifact_sha256:r.sha256,artifact_size:r.size_bytes,mime_type:r.mime_type,metadata_sha256};
}
// Read-only consent source. An immutable journal and independently verified
// review package are evidence of the selected publication intent, NOT proof
// that Drive will return the full object now. No provider file URLs escape.
export async function resolveNativePublicationSource(env,selected,session){
 const {console,journal,owner}=checkedBroker(env,selected,session);
 const p=await publicationContract(console,selected,session),scope=p.scope;
 const {r,l}=await journalProof(journal,selected,session,scope,owner);
 if(await console.nativeMediaHistorical(selected,session,scope,l)!==true||!same(selectedScope(await console.nativeMediaScope(selected,session),selected),scope,fields))deny();
 return {source:sourcePin(scope,session,p.metadata_sha256,r,l),metadata:p.metadata,filename:r.filename,md5:r.md5,duration_ms:p.duration_ms,proof:'journal_and_review_verified',physical_verified:false};
}
export async function readNativeFinalMedia(env,selected,session,range,{fetcher=fetch,open=openServerStorageFinalMedia,expectedSource}={}){
 const {console,journal,owner}=checkedBroker(env,selected,session);
 const expected=expectedSource===undefined?null:expectedPin(expectedSource);
 const current=async(verifyPackage=false)=>selectedScope(await console.nativeMediaScope(selected,session,verifyPackage),selected);
 // Publishing requires an actual independent pin, including the private
 // metadata hash from an exact decoded package (not a label copied from job).
 const p=expected?await publicationContract(console,selected,session):null;
 const scope=p?.scope??await current(true);boundedMediaRange(range,scope.artifact_size);
 const {receipt,r,l}=await journalProof(journal,selected,session,scope,owner);
 const pin=expected?sourcePin(scope,session,p.metadata_sha256,r,l):null;
 if(expected&&!same(expected,pin,pinFields))deny();
 const s={...scope,owner_permission_id:owner};
 const checkCurrent=async()=>({...await current(),owner_permission_id:owner});
 const verifyHistoricalSource=async h=>{
  if(h.pipeline!=='video'||!same(h,l,['upload_id','job_id','lease_epoch','account_id','run_id','source_head','source_revision','creation_instance','creator_id']))return false;
  return await console.nativeMediaHistorical(selected,session,scope,l)===true;
 };
 // The adapter's private signed Drive transport never crosses the RPC.
 // Verify every native chunk before any selected bytes leave this Worker.
 const out=await readVerifiedFinalMediaRange({scope:s,receiptRows:receipt.receiptRows,chunkRows:receipt.chunkRows,range,checkCurrent,verifyHistoricalSource,openVerifiedPrivateMedia:(ss,rr)=>open(env,ss,rr,fetcher)});
 if(!expected)return out;
 // Re-resolve independently: a concurrent new candidate/ambiguous journal
 // or changed actual file/generation must deny delivery rather than be
 // silently attributed to the prior expected pin.
 const at=await current();if(!same(at,scope,fields))deny();
 const again=await journalProof(journal,selected,session,scope,owner);
 const finalPin=sourcePin(scope,session,p.metadata_sha256,again.r,again.l);
 if(!same(finalPin,pin,pinFields)||!same(finalPin,expected,pinFields)||!same(await current(),scope,fields))deny();
 return {...out,sourcePin:finalPin};
}
// A first verified native chunk is only a bounded preflight proof. Even a
// small object which fits in that chunk is not asserted to have undergone a
// complete SHA256+MD5 provider-upload verification. No bytes or locator
// leave the trusted caller apart from the private immutable scope pin.
export async function preflightNativePublicationSource(env,selected,session,expectedSource,options={}){
 const expected=expectedPin(expectedSource);
 const out=await readNativeFinalMedia(env,selected,session,'bytes=0-',{...options,expectedSource:expected});
 if(!out.sourcePin||!same(out.sourcePin,expected,pinFields)||out.start!==0||out.bytes.length!==Math.min(1024*1024,out.size)||out.end!==out.bytes.length-1)deny();
 return {sourcePin:out.sourcePin,verified_bytes:out.bytes.length,proof:'first_native_chunk_verified',physical_verified:false};
}
