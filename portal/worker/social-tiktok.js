// Private TikTok draft adapter. The caller must authenticate the creator, resolve
// the live private connection/immutable artifact and supply durable CAS journal
// hooks. Never expose those hooks, staged object keys, or provider receipts to a
// browser. This adapter has no HTTP route, OAuth token, public URL or agent API.
// Direct Post is deliberately not implemented: TikTok direct-post approval is
// not available for an internal team-only uploader. Draft upload still requires
// Content Posting API product/scope approval and an authorized provider canary.
import {createHash} from 'node:crypto';
const SHA=/^[a-f0-9]{64}$/;
const INSTANCE=/^[a-f0-9]{32}$/;
const IDS={projectId:/^pr_[A-Za-z0-9_-]{1,180}$/,authConfigId:/^ac_[A-Za-z0-9_-]{1,180}$/,accountId:/^ca_[A-Za-z0-9_-]{1,180}$/};
const MIME_EXT={'video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm'};
const ID=/^[A-Za-z0-9_-]{1,180}$/;
const PUB=/^[A-Za-z0-9_~.:-]{1,64}$/;
const MAX=4_000_000_000;
const safe=(x,n=180)=>typeof x==='string'&&x.length>0&&x.length<=n&&x===x.trim()&&!/[\x00-\x1f\x7f]/.test(x);
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).sort().join(',')===keys;
const err=()=>Error('TikTok draft unavailable or operation outside scope.');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
async function checked(f){try{return await f()}catch{throw err()}}
const same=(a,b,fields)=>object(a)&&object(b)&&fields.every(k=>a[k]===b[k]);
const matches=(x,r)=>typeof x==='string'&&r.test(x);
const nonzeroSha=x=>matches(x,SHA)&&!/^0+$/.test(x);
const DRAFT_SCOPES=Object.freeze(['user.info.basic','video.upload']);
const exactDraftScopes=scopes=>Array.isArray(scopes)&&scopes.length===DRAFT_SCOPES.length&&new Set(scopes).size===DRAFT_SCOPES.length&&DRAFT_SCOPES.every(x=>scopes.includes(x));
const ID_FIELDS=['projectId','authConfigId','accountId','userId','ownerId','providerId'];
const SOURCE_FIELDS=['artifactId','creationInstance','mime','size','sha256'];
const STATES=new Set(['processing','inbox-delivered','published','failed','unknown']);
function validBinding(b){
 if(!exact(b,'accountId,authConfigId,ownerId,projectId,providerId,toolkit,userId')||b.toolkit!=='tiktok'||!nonzeroSha(b.ownerId)||!safe(b.userId)||!matches(b.providerId,ID)||Object.entries(IDS).some(([k,p])=>typeof b[k]!=='string'||!p.test(b[k])))throw err();
}
function validSource(s){
 if(!exact(s,'artifactId,creationInstance,mime,sha256,size')||!matches(s.artifactId,ID)||!matches(s.creationInstance,INSTANCE)||!nonzeroSha(s.sha256)||!Object.hasOwn(MIME_EXT,s.mime)||!Number.isSafeInteger(s.size)||s.size<1||s.size>MAX)throw err();
}
function stageKey(v){return typeof v==='string'&&v.length<=600&&/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(v)&&!v.split('/').some(part=>part==='.'||part==='..');}
function sourceStage(s,stage,b,now){
 if(!object(stage)||stage.verified!==true||stage.private!==true||stage.projectId!==b.projectId||stage.ownerId!==b.ownerId||!same(stage,s,SOURCE_FIELDS)||!stageKey(stage.s3key)||!safe(stage.name,128)||!/^[A-Za-z0-9][A-Za-z0-9_. -]*$/.test(stage.name)||!stage.name.toLowerCase().endsWith('.'+MIME_EXT[s.mime])||!Number.isSafeInteger(stage.expiresAt)||stage.expiresAt<=now||stage.expiresAt>now+60*60*1000||typeof stage.durationSec!=='number'||!Number.isFinite(stage.durationSec)||stage.durationSec<=0||stage.durationSec>600)throw err();
 return {name:stage.name,mimetype:s.mime,s3key:stage.s3key};
}
function mode(deps){if(!object(deps)||deps.draftEnabled!==true||typeof deps.lookupIdentity!=='function'||typeof deps.execute!=='function')throw err();}
async function identity(b,deps){
 mode(deps); validBinding(b);
 let p;try{p=await deps.lookupIdentity(b)}catch{throw err()}
 // lookupIdentity must verify the live account is private, still active and
 // matches project, config, user; then read /v2/user/info/ with injected OAuth.
 // TikTok does not expose email. A linked open_id, not a username/account label,
 // is the security identity. Names are display only; verify again at submit.
 if(!object(p)||!same(p,b,ID_FIELDS)||p.toolkit!=='tiktok'||p.active!==true||p.private!==true||!safe(p.displayName,150)||!exactDraftScopes(p.scopes))throw err();
 if(p.username!==undefined&&(!safe(p.username,100)||!/^[-_.A-Za-z0-9]+$/.test(p.username)))throw err();
 return {displayName:p.displayName,...(p.username?{username:p.username}:{})};
}
export async function tiktokCreator(binding,deps){validBinding(binding);return identity(Object.freeze({...binding}),deps);}
// Read-only preview. verifyPreview checks the current creator-owned final review
// and immutable source without staging or writing; the draft is finished in TikTok.
// The submit path separately revalidates the current reviewed source and consent.
export async function tiktokDraftPreview(binding,request,deps){
 mode(deps);validBinding(binding);
 if(!exact(request,'mode,source,targetId')||request.mode!=='draft'||request.targetId!==binding.providerId||typeof deps.verifyPreview!=='function')throw err();
 validSource(request.source);
 const b=Object.freeze({...binding}),s=Object.freeze({...request.source}),creator=await identity(b,deps);
 if(await checked(()=>deps.verifyPreview(b,s,creator))!==true)throw err();
 const latest=await identity(b,deps);if(!same(latest,creator,['displayName','username']))throw err();
 if(await checked(()=>deps.verifyPreview(b,s,latest))!==true)throw err();
 return {mode:'draft',creator:latest,media:{mime:s.mime,size:s.size},finishInTikTok:true};
}
function unpack(result){
 // Composio execute returns successful/data; accept either its projected
 // fields or the provider's structured data/error response, never free text.
 if(!object(result)||result.successful!==true||result.error||!object(result.data))throw err();
 const p=result.data;if(Object.hasOwn(p,'error')){if(!object(p.error)||p.error.code!=='ok'||!object(p.data))throw err();return p.data;}
 return p;
}
function safeState(record){
 // Neither publish_id nor internal account/storage/intent key is public.
 if(!object(record)||!STATES.has(record.state)||record.state!=='unknown'&&!matches(record.publishId,PUB)||record.state==='unknown'&&record.publishId!==null&&!matches(record.publishId,PUB))throw err();return {state:record.state};
}
// Stable creator/provider/immutable source key intentionally excludes the
// replaceable connection/entity pin. A relink to the same provider identity
// cannot silently replay an old uncertain upload; the journal then blocks
// against the mismatching old pin until explicit reconciliation.
function receiptId(b,source){return hash(['tiktok-draft-v1',b.ownerId,b.projectId,b.authConfigId,b.providerId,...SOURCE_FIELDS.map(k=>source[k])]);}
function scopedReceipt(r,b,source,key){return object(r)&&r.key===key&&same(r.binding,b,ID_FIELDS)&&same(r.source,source,SOURCE_FIELDS)&&r.binding.toolkit==='tiktok';}
// record must atomically compare the expected prior state and publish ID.
// This prevents a stale status reader from overwriting a terminal outcome.
async function mark(deps,b,key,record,expected){
 try{if(await deps.record(b,key,record,expected)!==true)throw err()}catch{throw err()}
}
export async function tiktokDraftRequest(binding,request,deps){
 mode(deps);validBinding(binding);
 if(!exact(request,'confirmed,mode,source,targetId')||request.mode!=='draft'||request.confirmed!==true||request.targetId!==binding.providerId||typeof deps.verifySource!=='function'||typeof deps.reserve!=='function'||typeof deps.record!=='function'||typeof deps.verifyConsent!=='function')throw err();
 validSource(request.source);
 binding=Object.freeze({...binding});
 request=Object.freeze({...request,source:Object.freeze({...request.source})});
 const s=request.source,key=receiptId(binding,s);
 const current=await identity(binding,deps);
 // Consent is checked against the current live identity, exact mode and
 // reviewed immutable source by the server; a client boolean alone is not proof.
 if(await checked(()=>deps.verifyConsent(binding,request,current))!==true)throw err();
 const staged=Object.freeze({...await checked(()=>deps.verifySource(binding,s))});const file=sourceStage(s,staged,binding,Date.now());
 // reserve must compare-and-set one durable row for this exact account, source
 // and upload mode. Existing attempts are never reinitialized automatically.
 const row=await checked(()=>deps.reserve(binding,key,s));
 if(!scopedReceipt(row,binding,s,key))throw err();
 if(row.acquired!==true)return {uploadId:key,...safeState(row)};
 if(row.state!=='unknown'||row.publishId!==null)throw err();
 // Re-read current linked identity before making the only external mutation.
 // On an exception, the reserved row remains unknown; there is no unsafe retry.
 try{
  const latest=await identity(binding,deps);
  if(!same(latest,current,['displayName','username'])||await deps.verifyConsent(binding,request,latest)!==true||staged.expiresAt<=Date.now())throw err();
  const result=unpack(await deps.execute(binding,'TIKTOK_UPLOAD_VIDEO',{file_to_upload:file,publish:false}));
  if(!matches(result.publish_id,PUB)||result.published!==false||typeof result.upload_completed!=='boolean'||typeof result.upload_url!=='string'||result.upload_url.length>4096)throw err();
  const state=result.upload_completed?'processing':'unknown';
  await mark(deps,binding,key,{state,publishId:result.publish_id},{state:'unknown',publishId:null});
  return {uploadId:key,state};
 }catch{
  // Preserve unknown on uncertain dispatch or failed durable receipt update.
  // Do not overwrite a successful receipt if acknowledgment was lost: the CAS
  // journal treats this reservation as blocked until explicit reconciliation.
  return {uploadId:key,state:'unknown'};
 }
}
function projectStatus(d,operation){
 if(!matches(operation,PUB)||d.publish_id!==undefined&&d.publish_id!==operation)throw err();
 switch(d.status){
  case 'PROCESSING_UPLOAD':case 'PROCESSING_DOWNLOAD':return 'processing';
  case 'SEND_TO_USER_INBOX':return 'inbox-delivered';
  case 'PUBLISH_COMPLETE':return 'published';
  case 'FAILED':return 'failed';
  default:throw err();
 }
}
export async function tiktokDraftStatus(binding,uploadId,deps){
 mode(deps);validBinding(binding);
 if(typeof uploadId!=='string'||!SHA.test(uploadId)||typeof deps.readReceipt!=='function'||typeof deps.record!=='function')throw err();
 binding=Object.freeze({...binding});
 await identity(binding,deps);
 const row=await checked(()=>deps.readReceipt(binding,uploadId));
 if(!object(row)||!object(row.binding)||!object(row.source))throw err();
 validSource(row.source);
 if(!scopedReceipt(row,binding,row.source,uploadId)||receiptId(binding,row.source)!==uploadId)throw err();
 const status=safeState(row);
 // Unknown with no publish_id needs explicit recovery; never initiate again.
 if(['failed','published'].includes(row.state)||row.state==='unknown'&&row.publishId===null)return {uploadId,...status};
 if(typeof row.publishId!=='string'||!PUB.test(row.publishId))throw err();
 let next;
 try{next=projectStatus(unpack(await deps.execute(binding,'TIKTOK_FETCH_PUBLISH_STATUS',{publish_id:row.publishId})),row.publishId);}
 catch{return {uploadId,...status};}
 // Inbox-delivered cannot regress to upload processing. It is not evidence of
 // posting; the user must finish in TikTok. Only provider PUBLISH_COMPLETE
 // is projected as published; no requested or reported boolean substitutes.
 if(row.state==='inbox-delivered'&&next==='processing')return {uploadId,...status};
 await mark(deps,binding,uploadId,{state:next,publishId:row.publishId},{state:row.state,publishId:row.publishId});
 return {uploadId,state:next};
}

// The production-facing bridge uses the common immutable publication journal.
// It is still sold as an inbox draft, never as a Direct Post. Deployment must
// separately verify the exact provider approval and managed private FILE staging
// capability; neither can be established by a browser flag or a tool name.
import {prepareSocialPublication,assertSocialPublicationLease,checkpointSocialPublication,releaseSocialPublicationLease,readSocialPublication} from './social-upload-journal.js';
const SOURCE_SCOPE=['account_id','account_revision','owner_ref','platform','project','config','connection','user_id','subject','target','link_receipt','run','creation_instance','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','artifact_id','file_id','artifact_generation','artifact_sha256','artifact_size','mime_type','metadata_sha256','mode'];
const GRANT_FIELDS=['account_id','account_revision','owner_ref','platform','project','config','connection','user_id','subject','target'];
const scopeFromJob=j=>Object.fromEntries(SOURCE_SCOPE.map(k=>[k,j[k]]));
export async function advanceTikTokPublication({db,lease,actor,link,identityProvider,recheckSource,resolveMedia,verifyConsent,execute,capability,managedDraftApproved=false,now=()=>Math.floor(Date.now()/1000)}){
 if(!object(lease)||!object(actor)||!object(link)||!db||typeof identityProvider?.identity!=='function'||typeof capability?.check!=='function'||typeof recheckSource!=='function'||typeof execute!=='function'||typeof now!=='function')throw err();
 const a=Object.freeze({...actor}),l=Object.freeze({...link});let j=null;
 const leaseInput=()=>({...lease,now:now(),...(j?{expectedVersion:j.version,leaseEpoch:j.lease_epoch}:{})});
 const prove=async(write=false)=>{j=await assertSocialPublicationLease(db,{...leaseInput(),write});return j};
 const commit=async patch=>{j=await checkpointSocialPublication(db,{...leaseInput(),patch});return j};
 const capabilityProof=async()=>{const p=await capability.check(l);if(!exact(p,'app_digest,approval_digest,connection,mode,status_schema_digest,subject,upload_schema_digest,version')||!/^20\d{6}_\d{2}$/.test(p.version)||p.connection!==j.connection||p.subject!==j.subject||p.mode!=='draft'||!['app_digest','approval_digest','status_schema_digest','upload_schema_digest'].every(k=>nonzeroSha(p[k])))throw err();return Object.freeze({...p})};
 const project=async()=>readSocialPublication(db,{jobId:lease.jobId,scopeHash:lease.scopeHash,sessionHash:lease.sessionHash,now:now()});
 const fresh=async()=>{
  // Exact immutable scope must be reproven, not a bare "still ready" flag.
  const current=prepareSocialPublication(await recheckSource(scopeFromJob(j)));
  if(current.job_id!==j.job_id||current.scope_hash!==j.scope_hash||current.consent_hash!==j.consent_hash)throw err();
  const identity=await identityProvider.identity(l);
  if(!object(identity)||identity.platform!=='tiktok'||identity.connection!==j.connection||identity.subject!==j.subject||identity.target!==j.target||identity.source!=='provider'||identity.authorized!==true||identity.email!==null||identity.email_unavailable!==true||!safe(identity.label,120)||!exactDraftScopes(identity.granted_scopes))throw err();
  return identity;
 };
 try{
  await prove();
  const initial=prepareSocialPublication(scopeFromJob(j));
  if(j.platform!=='tiktok'||j.mode!=='draft'||j.subject!==j.target||initial.job_id!==lease.jobId||initial.scope_hash!==lease.scopeHash||initial.consent_hash!==j.consent_hash||a.id!==j.account_id||a.revision!==j.account_revision||a.owner_ref!==j.owner_ref||a.status!=='approved'||a.access!=='full'||!same(l,j,GRANT_FIELDS)||l.callback_receipt!==j.link_receipt)throw err();
  // Reconciliation reads only. It never resolves a staged file or sends bytes.
  if(j.lease_mode==='reconcile'){
   if(!matches(j.provider_operation_id,PUB)||!['processing','uncertain','inbox-delivered'].includes(j.phase)||j.provider_media_id!==null||j.encrypted_session!==null)throw err();
   await fresh();const evidence=await capabilityProof();await prove(false);
   let next;
   try{next=projectStatus(unpack(await execute(l,'TIKTOK_FETCH_PUBLISH_STATUS',{publish_id:j.provider_operation_id},{version:evidence.version})),j.provider_operation_id)}catch{await releaseSocialPublicationLease(db,leaseInput());return project()}
   // Re-prove the linkage and scope after the read. An older status cannot
   // regress inbox-delivered or resurrect an uncertain write.
   await fresh();await prove(false);
   if(next==='processing'&&j.phase!=='processing'){await releaseSocialPublicationLease(db,leaseInput());return project()}
   await commit({phase:next,release:true,...(['published','inbox-delivered'].includes(next)?{offset:j.artifact_size}:{})});
   return project();
  }
  if(j.lease_mode!=='work'||!['reserved','ready'].includes(j.phase)||j.provider_operation_id!==null||j.provider_media_id!==null||j.encrypted_session!==null||j.consent_expires<=now()||managedDraftApproved!==true||typeof resolveMedia!=='function'||typeof verifyConsent!=='function')throw err();
  const current=await fresh(),evidence=await capabilityProof();
  if(await verifyConsent(scopeFromJob(j),j.consent_hash,current,'send-to-tiktok-inbox')!==true)throw err();
  // resolveMedia must prove approved managed staging actually exists, is
  // private/immutable and is bound to this exact final reviewed Drive bytes
  // and job digest. There is deliberately no Drive URL fallback.
  await prove(false);
  const staged=Object.freeze({...await resolveMedia(scopeFromJob(j),j.scope_hash)});
  const b={projectId:j.project,ownerId:j.owner_ref};
  const s={artifactId:j.artifact_id,creationInstance:j.creation_instance,mime:j.mime_type,size:j.artifact_size,sha256:j.artifact_sha256};
  if(staged.staging!=='composio-managed'||staged.scope_hash!==j.scope_hash||staged.storage_identity!==j.storage_identity||staged.file_id!==j.file_id||staged.artifact_generation!==j.artifact_generation)throw err();
  const file=sourceStage(s,staged,b,now()*1000);
  const latest=await fresh(),latestEvidence=await capabilityProof();
  if(!same(evidence,latestEvidence,Object.keys(evidence))||latest.label!==current.label||await verifyConsent(scopeFromJob(j),j.consent_hash,latest,'send-to-tiktok-inbox')!==true||staged.expiresAt<=now()*1000)throw err();
  await prove(false);await commit({phase:'writing',release:false});
  await prove(true);
  // One non-idempotent write after durable fence. No direct/publish options.
  const result=unpack(await execute(l,'TIKTOK_UPLOAD_VIDEO',{file_to_upload:file,publish:false},{version:latestEvidence.version}));
  if(!matches(result.publish_id,PUB)||result.published!==false||typeof result.upload_completed!=='boolean'||typeof result.upload_url!=='string'||result.upload_url.length>4096)throw err();
  // Receipt is recorded only against the same live lease and verified link.
  // Lost acknowledgment or raced revocation cannot enable a second attempt.
  await prove(true);await commit({phase:result.upload_completed?'processing':'uncertain',provider_operation_id:result.publish_id,release:true,...(result.upload_completed?{}:{last_error:'provider_unconfirmed'})});
  return project();
 }catch{
  // No retry; an interrupted/non-acknowledged durable write becomes uncertain.
  // If logout/revocation prevents release, the expiry recovery in journal
  // independently converts writing to uncertain before another lease.
  if(j&&j.lease_token_hash===lease.leaseTokenHash){try{await releaseSocialPublicationLease(db,leaseInput())}catch{}}
  throw err();
 }
}
