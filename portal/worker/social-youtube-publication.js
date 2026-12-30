// One bounded private YouTube publication step backed by the durable journal.
// NOT an HTTP route, scheduler or general-purpose tool. Every dependency is
// supplied by the trusted server coordinator, not the browser or an agent.
// No provider operation is allowed until a verified linked OAuth identity,
// exact current final approval/media and consent are independently rechecked.
import {assertSocialPublicationLease,checkpointSocialPublication,releaseSocialPublicationLease,sealSocialPublicationSession,openSocialPublicationSession} from './social-upload-journal.js';
import {prepareYouTubeUpload,youtubeUploadStep,youtubeUploadProbe,youtubePublicationMetadataHash} from './social-youtube.js';
import {normalizeEmail} from './crypto.js';
const same=(a,b,keys)=>!!a&&!!b&&keys.every(k=>a[k]===b[k]);
const select=(o,fields)=>Object.freeze(Object.fromEntries(fields.map(k=>[k,o[k]])));
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const need=(v,code='youtube_publication_unavailable')=>{if(!v)throw Object.assign(Error(code),{code});};
const uploadScope='https://www.googleapis.com/auth/youtube.upload';
const linkFields=['account_id','account_revision','owner_ref','platform','project','config','connection','user_id','subject','target'];
const sourceFields=['owner_ref','run','creation_instance','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','artifact_id','file_id','artifact_generation','artifact_sha256','artifact_size','mime_type'];
const assetFields=['ownerId','runId','creationInstance','storageIdentity','artifactId','fileId','generation','sha256','size','mime'];

function pureLink(j,a){return {ownerId:j.account_id,email:a.email,projectId:j.project,authConfigId:j.config,connectionId:j.connection,connectionUserId:j.user_id,providerSubject:j.subject,channelId:j.target}}
function artifact(j){return {ownerId:j.account_id,runId:j.run,creationInstance:j.creation_instance,storageIdentity:j.storage_identity,artifactId:j.artifact_id,fileId:j.file_id,generation:j.artifact_generation,sha256:j.artifact_sha256,size:j.artifact_size,mime:j.mime_type}}
function auth(j,a,l){
 need(j.platform==='youtube'&&a?.id===j.account_id&&a.owner_ref===j.owner_ref&&a.revision===j.account_revision&&a.status==='approved'&&a.access==='full'&&typeof a.email==='string'&&normalizeEmail(a.email)===a.email&&same(l,j,linkFields)&&l.callback_receipt===j.link_receipt&&(l.email_matched===1||l.email_matched===true),'youtube_publication_scope_changed');
}
function verifiedLink(i,j,a){
 need(i?.platform==='youtube'&&i.connection===j.connection&&i.subject===j.subject&&i.target===j.target&&i.source==='provider'&&i.authorized===true&&i.email===a.email&&i.email_verified===true,'youtube_identity_unverified');
}
// Requested scopes are NOT actual grants. Only trusted independently verified
// provider grant evidence can satisfy this. No deployed Composio read-only
// grant proof currently exists for youtube.upload; the missing dependency
// intentionally fails closed. Never pass an operator flag or browser evidence.
function writeGrant(g,j,now){
 need(g?.source==='provider_granted_scopes'&&same(g,j,['project','config','connection','user_id','subject','target'])&&Number.isSafeInteger(g.observed_at)&&g.observed_at<=now&&g.observed_at>now-60&&Array.isArray(g.scopes)&&g.scopes.length<=128&&g.scopes.every(x=>typeof x==='string'&&/^[!-~]{1,200}$/.test(x))&&new Set(g.scopes).size===g.scopes.length&&g.scopes.includes(uploadScope),'youtube_write_grant_unverified');
}
const view=j=>({job_id:j.job_id,phase:j.phase,offset:j.offset,size:j.artifact_size,attention:j.phase==='uncertain'});
// Inputs: immutable journal lease (jobId,scopeHash,sessionHash,leaseTokenHash,
// leaseEpoch,expectedVersion), actor and exact durable linked row, metadata
// whose canonical hash was explicitly confirmed; identityProvider.identity;
// verifyWriteGrant(link) (trusted, no token retrieval); recheckSource(job)
// returns exact sourceFields above + immutable/private/verified true;
// readChunk(artifact,start,end) returns exact verified chunk generation/bytes;
// transport is only the isolated pinned YouTube proxy implementation (or test
// fixture). Each invocation performs one bounded step, releases the lease;
// ambiguous writing leaves uncertainty, never restarts initialization.
export async function advanceYouTubePublication({db,lease,actor,link,metadata,identityProvider,verifyWriteGrant,recheckSource,readChunk,transport,encryptionKey,now=Date.now}){
 need(db&&lease&&typeof identityProvider?.identity==='function'&&typeof recheckSource==='function'&&typeof transport==='function'&&typeof now==='function'&&sha(encryptionKey));
 const a=Object.freeze({...actor}),l=Object.freeze({...link}),base=Object.freeze({...lease});
 const epoch=()=>{const t=Math.floor(now()/1000);need(Number.isSafeInteger(t)&&t>0);return t};
 let j=await assertSocialPublicationLease(db,{...base,now:epoch(),write:false}),released=false;
 const work=j.lease_mode==='work';
 const params=()=>({...base,expectedVersion:j.version,leaseEpoch:j.lease_epoch,now:epoch()});
 const fence=async write=>{const latest=await assertSocialPublicationLease(db,{...params(),write});auth(latest,a,l);return latest};
 const patch=async p=>{j=await checkpointSocialPublication(db,{...params(),patch:p,encryptionKey});released=j.lease_until===0;return j};
 const release=async()=>{if(!released){j=await releaseSocialPublicationLease(db,params());released=true}};
 try{
  auth(j,a,l);
  need((work&&['reserved','ready','uploading'].includes(j.phase))||(!work&&j.lease_mode==='reconcile'&&['uncertain','uploading'].includes(j.phase)&&j.encrypted_session!==null),'youtube_publication_phase_invalid');
  need(!work||typeof verifyWriteGrant==='function'&&typeof readChunk==='function','youtube_write_grant_unverified');
  need(j.metadata_sha256===youtubePublicationMetadataHash(metadata)&&j.mode===metadata.privacyStatus,'youtube_consent_payload_changed');
  const prepared=prepareYouTubeUpload({link:pureLink(j,a),artifact:artifact(j),metadata});
  const session=j.encrypted_session===null?null:await openSocialPublicationSession(encryptionKey,j,j.encrypted_session);
  const pure={id:j.job_id,fingerprint:prepared.fingerprint,state:session?'uploading':'ready',offset:j.offset,session,videoId:null};
  const consent={jobId:j.job_id,ownerId:j.account_id,fingerprint:prepared.fingerprint,confirmed:true,confirmedAt:j.consent_at*1000,expiresAt:j.consent_expires*1000};
  let grantObservedAt=null;
  const grantFresh=()=>{const t=epoch();need(Number.isSafeInteger(grantObservedAt)&&grantObservedAt<=t&&grantObservedAt>t-60,'youtube_write_grant_unverified')};
  const resolve=async supplied=>{
   need(same(supplied,prepared.link,Object.keys(prepared.link)),'youtube_identity_unverified');
   await fence(false);const evidence=await identityProvider.identity(l,j.target);verifiedLink(evidence,j,a);
   if(work){const g=await verifyWriteGrant(l);writeGrant(g,j,epoch());grantObservedAt=g.observed_at}
   await fence(false);
   return {...prepared.link,provider:'youtube',active:true,private:true,emailVerified:true,oauthScopesVerified:work};
  };
  const source=async supplied=>{
   need(same(supplied,prepared.artifact,assetFields),'youtube_artifact_unverified');
   await fence(false);const evidence=await recheckSource(select(j,sourceFields));need(same(evidence,j,sourceFields)&&evidence.immutable===true&&evidence.private===true&&evidence.verified===true,'youtube_artifact_unverified');
   await fence(false);return {...prepared.artifact,immutable:true,private:true,verified:true};
  };
  let lastOp=null;
  const guardedTransport=async r=>{
   const write=r.op!=='probe';need(!write||work,'youtube_write_grant_unverified');
   // Pure step has just independently rechecked identity and source, or
   // rechecked them again after reading the next chunk. The final D1 CAS
   // is the last operation before dispatch; do not multiply provider calls.
   await fence(write);
   if(write)grantFresh();
   lastOp=r.op;
   const result=await transport(r);
   // A revocation/source change during provider I/O must not commit a
   // positive result. Any possible write remains uncertain until reconciled.
   if(write||!work){await resolve(r.link);await source(prepared.artifact)}
   await fence(write);
   return result;
  };
  if(!work){
   let result;
   try{result=await youtubeUploadProbe({prepared,job:pure,resolveIdentity:resolve,verifySource:source,transport:guardedTransport})}
   catch(e){if(e?.code==='youtube_session_expired'){await patch({phase:'uncertain',encrypted_session:null,last_error:'session_expired',release:true});return view(j)}throw e}
   if(result.state==='complete')await patch({phase:'submitted',provider_media_id:result.videoId,offset:result.offset,last_error:null,release:true});
   else await patch({phase:'uploading',offset:result.offset,last_error:null,release:true});
   return view(j);
  }
  // Work-step adapter checkpoint maps the pure protocol's pre-send CAS and
  // provider-ack receipts to the durable journal. No plaintext session is
  // written. A completed byte upload is submitted, not falsely public/live.
  const checkpoint=async(before,after)=>{
   if(after.state==='initializing'){
    grantFresh();await patch({phase:'writing',release:false});
   }else if(after.state==='complete'){
    if(lastOp==='probe'){await resolve(prepared.link);await source(prepared.artifact)}
    // Probe-only completion under a work lease is an observed receipt. The
    // journal requires writing/reconcile phase for adding provider media id.
    // Mark conservatively before recording, without a second provider write.
    if(j.phase!=='writing')await patch({phase:'writing',release:false});
    await patch({phase:'submitted',offset:after.offset,provider_media_id:after.videoId,last_error:null,release:true});
   }else if(before.state==='initializing'){
    const envelope=await sealSocialPublicationSession(encryptionKey,j,after.session);
    await patch({phase:'uploading',offset:0,encrypted_session:envelope,last_error:null,release:true});
   }else if(after.state==='uploading'&&lastOp==='chunk'){
    await patch({phase:'uploading',offset:after.offset,last_error:null,release:true});
   }else if(after.state==='uploading'&&lastOp==='probe'&&after.offset>before.offset){
    await patch({phase:'uploading',offset:after.offset,last_error:null,release:false});
   }else if(after.state==='uploading'&&lastOp==='probe'&&after.offset===before.offset){
    grantFresh();await patch({phase:'writing',release:false});
   }else need(false,'youtube_checkpoint_conflict');
   return true;
  };
  await youtubeUploadStep({prepared,job:pure,consent,resolveIdentity:resolve,verifySource:source,readChunk,transport:guardedTransport,checkpoint,now:now()});
  need(released,'youtube_checkpoint_conflict');
  return view(j);
 }catch(e){
  if(!released&&e?.code==='youtube_session_expired'&&j.encrypted_session!==null){
   try{await patch({phase:'uncertain',encrypted_session:null,last_error:'session_expired',release:true});return view(j)}catch{/* fail closed on expired lease */}
  }
  try{await release()}catch{/* lease expiration or revocation; journal fences future work */}
  // Never expose remote response, provider session, account-specific details.
  need(false,e?.code==='youtube_write_grant_unverified'?'youtube_write_grant_unverified':'youtube_publication_unavailable');
 }
}
