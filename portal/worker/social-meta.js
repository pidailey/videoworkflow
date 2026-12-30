// Meta publishing adapter. Internal, not a route. All records are supplied by
// the authenticated service (never accepted from browser parameters). The
// service MUST durably claim each phase before calling this adapter and persist
// its result before releasing the claim. Ambiguous writes are never replayed.
import {normalizeEmail} from './crypto.js';
export const META_PLATFORMS=Object.freeze(['instagram','facebook']);
const PROVIDER_ID=/^[1-9][0-9]{0,29}$/;
const CONFIG=/^ac_[A-Za-z0-9_-]{1,180}$/;
const CONNECTION=/^ca_[A-Za-z0-9_-]{1,180}$/;
const PROJECT=/^pr_[A-Za-z0-9_-]{1,180}$/;
const SHA=/^[a-f0-9]{64}$/;
const HEAD=/^[a-f0-9]{40}$/;
const INSTANCE=/^[a-f0-9]{32}$/;
const ID=/^[A-Za-z0-9_-]{1,180}$/;
const MAX_PAGE_COUNT=250,MAX_PAGE_REQUESTS=10;
const MAX_BYTES=512*1024*1024;
const AUTH_FIELDS=['userId','ownerRef','email','platform','projectId','authConfigId','connectionId','connectionUserId','providerId','destinationId'];
const ASSET_FIELDS=['assetId','fileId','generation','storageIdentity','sha256','size','mime','run','creationInstance','revision','sourceHead'];
const APPROVAL_FIELDS=[...AUTH_FIELDS,...ASSET_FIELDS,'requestId','title','caption','format','visibility','aiGenerated','shareToFeed'];
const FB_PERMISSIONS=['email','pages_show_list','pages_read_engagement','pages_manage_posts'];
const TERMINAL=new Set(['submitted','draft','failed','uncertain']);
const isObject=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const string=(x,max)=>typeof x==='string'&&x.length>0&&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
const safeText=(x,max)=>typeof x==='string'&&x.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x);
const valid=(r,re)=>typeof r==='string'&&re.test(r);
const same=(a,b,fields)=>isObject(a)&&isObject(b)&&fields.every(k=>Object.hasOwn(a,k)&&Object.hasOwn(b,k)&&a[k]===b[k]);
const unavailable=()=>Error('Meta publishing unavailable or outside approved scope.');
const deny=()=>{throw unavailable()};
function scope({platform,user,connection,expected,enabled}){
 if(enabled!==true||!META_PLATFORMS.includes(platform)||!isObject(user)||!valid(user.id,ID)||!valid(user.ownerRef,SHA)||/^0+$/.test(user.ownerRef)||typeof user.email!=='string'||!normalizeEmail(user.email)||normalizeEmail(user.email)!==user.email||user.access!=='full'||user.verified!==true||!isObject(expected)||!valid(expected.projectId,PROJECT)||!valid(expected.authConfigId,CONFIG)||!isObject(connection)||connection.projectId!==expected.projectId||connection.authConfigId!==expected.authConfigId||connection.platform!==platform||connection.userId!=='pidailey-upload-'+user.id||!valid(connection.id,CONNECTION)||connection.status!=='ACTIVE'||connection.accountType!=='PRIVATE'||connection.enabled!==true||connection.authConfigEnabled!==true)deny();
 return {userId:user.id,ownerRef:user.ownerRef,email:user.email,platform,projectId:connection.projectId,authConfigId:connection.authConfigId,connectionId:connection.id,connectionUserId:connection.userId};
}
// Restrict exact action and explicit connected account in the injected executor.
// Only sanitized provider data leaves this module; provider error bodies can
// contain credentials and must not be propagated to logs or UI.
async function call(execute,connection,slug,args){
 if(typeof execute!=='function')deny();
 let result;try{result=await execute(slug,args,connection)}catch{deny()}
 if(!isObject(result)||result.successful!==true||result.error||!isObject(result.data))deny();
 return result.data;
}
function requireId(x){if(!valid(x,PROVIDER_ID))deny();return x}
function readName(s){if(!string(s,120))deny();return s}
async function facebookPages(execute,connection){
 const pages=[],seen=new Set(),cursors=new Set();let after;
 for(let n=0;n<MAX_PAGE_REQUESTS;n++){
  const data=await call(execute,connection,'FACEBOOK_LIST_MANAGED_PAGES',{user_id:'me',fields:'id,name,tasks',limit:25,...(after?{after}:{})});
  if(!Array.isArray(data.data)||data.data.length>25)deny();
  for(const p of data.data){
   if(!isObject(p)||!valid(p.id,PROVIDER_ID)||seen.has(p.id))deny();seen.add(p.id);
   if(p.tasks==null)continue;
   if(!Array.isArray(p.tasks)||p.tasks.length>64||p.tasks.some(t=>!string(t,60)))deny();
   if(p.tasks.includes('CREATE_CONTENT'))pages.push({id:p.id,name:readName(p.name)});
   if(seen.size>MAX_PAGE_COUNT)deny();
  }
  if(!data.paging?.next)return pages;
  after=data.paging?.cursors?.after;if(!string(after,900)||cursors.has(after))deny();cursors.add(after);
 }
 deny();
}
// Discovery is read-only, may precede the explicit enrollment receipt. A
// verified Pidailey session is required. Facebook must return the same email;
// Instagram exposes no account email, so a committed explicit link (below)
// is the proof for this provider, never a username or alias/email coincidence.
export async function metaIdentity(ctx){
 const base=scope(ctx),{platform,execute,connection}=ctx;
 if(platform==='facebook'){
  const p=await call(execute,connection,'FACEBOOK_GET_CURRENT_USER',{fields:'id,name,email'});
  const providerId=requireId(p.id);
  if(normalizeEmail(p.email)!==base.email||p.email_verified===false)deny();
  const perms=await call(execute,connection,'FACEBOOK_LIST_PERMISSIONS',{status:'granted'});
  if(!Array.isArray(perms.data)||perms.data.length>200||perms.paging?.next)deny();
  const granted=new Map();for(const item of perms.data){if(!isObject(item)||typeof item.permission!=='string'||!['granted','declined','expired'].includes(item.status)||granted.has(item.permission))deny();granted.set(item.permission,item.status)}
  if(!FB_PERMISSIONS.every(p=>granted.get(p)==='granted'))deny();
  return {...base,providerId,name:readName(p.name),identity:'provider_email',destinations:await facebookPages(execute,connection)};
 }
 const p=await call(execute,connection,'INSTAGRAM_GET_USER_INFO',{ig_user_id:'me',fields:'id,username,account_type'});
 // Use the IG User ID returned by this toolkit; never switch to an unrelated
 // identifier from the caller or infer an ID from the display name.
 const providerId=requireId(p.id);
 if(p.user_id!==undefined)requireId(p.user_id);
 if(!['BUSINESS','CREATOR','MEDIA_CREATOR'].includes(p.account_type)||!string(p.username,30)||!/^[A-Za-z0-9_.]{1,30}$/.test(p.username))deny();
 // If a future provider includes an email claim, it cannot contradict the
 // current verified Pidailey identity (the current toolkit does not supply it).
 if(p.email!==undefined&&p.email!==null&&(p.email_verified!==true||normalizeEmail(p.email)!==base.email))deny();
 return {...base,providerId,name:p.username,identity:'explicit_link',destinations:[{id:providerId,name:p.username}]};
}
function linkScope(identity,link){
 if(!isObject(link)||link.status!=='linked'||link.explicit!==true||link.verifier!=='authenticated_owner' || !same(identity,link,AUTH_FIELDS.filter(k=>k!=='destinationId'))||!identity.destinations.some(d=>d.id===link.destinationId))deny();
 return {...Object.fromEntries(AUTH_FIELDS.filter(k=>k!=='destinationId').map(k=>[k,identity[k]])),destinationId:link.destinationId};
}
function approvedAsset(a){
 if(!isObject(a)||!valid(a.assetId,ID)||!valid(a.fileId,ID)||!valid(a.generation,ID)||!valid(a.storageIdentity,SHA)||/^0+$/.test(a.storageIdentity)||!valid(a.sha256,SHA)||/^0+$/.test(a.sha256)||!Number.isSafeInteger(a.size)||a.size<1||a.size>MAX_BYTES||a.mime!=='video/mp4'||!valid(a.run,ID)||!valid(a.creationInstance,INSTANCE)||!Number.isSafeInteger(a.revision)||a.revision<1||!valid(a.sourceHead,HEAD))deny();
}
function approvalReady(approval,auth,now){
 if(!Number.isSafeInteger(now)||now<1||!same(approval,auth,AUTH_FIELDS)||approval.status!=='approved'||approval.explicit!==true||!valid(approval.requestId,ID)||!Number.isSafeInteger(approval.expiresAt)||approval.expiresAt<=now||!Number.isSafeInteger(approval.confirmedAt)||approval.confirmedAt>now||approval.confirmedAt>=approval.expiresAt||approval.expiresAt-approval.confirmedAt>24*60*60*1000||!safeText(approval.title,100)||!safeText(approval.caption,2200)||typeof approval.aiGenerated!=='boolean'||typeof approval.shareToFeed!=='boolean')deny();
 if(approval.platform==='instagram'&&(approval.format!=='reel'||approval.visibility!=='published'||approval.title!=='')||approval.platform==='facebook'&&(approval.format!=='reel'&&approval.format!=='video'||!['draft','published'].includes(approval.visibility)||approval.format==='video'&&(approval.visibility==='draft'||approval.aiGenerated===true)||approval.shareToFeed!==false))deny();
 approvedAsset(approval);
}
// S3 references are accepted only from a trusted resolver of exact immutable
// media receipts, never from user-supplied HTTP URLs or Drive viewer links.
// The resolver must verify physical bytes and ACL and confirm approved handoff
// to the provider; the source Drive remains private. The provider's own
// temporary storage semantics must be verified/approved at activation.
function mediaFile(media,approval){
 if(!same(media,approval,[...AUTH_FIELDS,...ASSET_FIELDS,'requestId'])||media.immutable!==true||media.private!==true||media.verified!==true||media.deliveryApproved!==true||media.expiresAt<=Date.now()||!Number.isSafeInteger(media.expiresAt)||media.expiresAt>Date.now()+3600000||media.transport!=='composio_private_transfer'||!isObject(media.file)||Object.keys(media.file).sort().join(',')!=='mimetype,name,s3key'||!string(media.file.name,120)||!(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}\.mp4$/i.test(media.file.name))||media.file.mimetype!==approval.mime||!string(media.file.s3key,512)||!/^[-_A-Za-z0-9/.]{1,512}$/.test(media.file.s3key)||media.file.s3key.includes('..')||media.file.s3key.startsWith('/'))deny();
 return {name:media.file.name,mimetype:media.file.mimetype,s3key:media.file.s3key};
}
// Caller supplies current authorization closure (rechecks live role, link,
// source head/revision and approved immutable bytes); it must perform a final
// fence immediately before each external write. No write on prepare.
export async function metaPrepare(ctx){
 const identity=await metaIdentity(ctx),auth=linkScope(identity,ctx.link),now=ctx.now??Date.now();
 approvalReady(ctx.approval,auth,now);
 if(typeof ctx.revalidate!=='function'||await ctx.revalidate(ctx.approval)!==true)deny();
 return {...Object.fromEntries(APPROVAL_FIELDS.map(k=>[k,ctx.approval[k]])),state:'prepared',containerId:null,providerMediaId:null,pollCount:0,nextPollAt:null};
}
function withState(job,state,patch={}){return {...job,state,...patch}}
function nextPhase(job){if(job.state==='prepared')return 'start';if(job.platform==='instagram'&&job.state==='processing')return 'poll';if(job.platform==='instagram'&&job.state==='ready')return 'finish';return null}
// One phase per request: caller persists each result using a per-job CAS
// lease and never automatically retries an interrupted or ambiguous write.
// A read-only status check can safely be attempted again.
export async function metaAdvance(ctx,job){
 if(!isObject(job)||TERMINAL.has(job.state)||!nextPhase(job)||!same(ctx.approval,job,APPROVAL_FIELDS)||typeof ctx.checkpoint!=='function')deny();
 const commit=async(from,to)=>{if(await ctx.checkpoint(from,to)!==true)deny();return to};
 const identity=await metaIdentity(ctx),auth=linkScope(identity,ctx.link),now=ctx.now??Date.now(),approval=ctx.approval;
 approvalReady(approval,auth,now);
 if(typeof ctx.revalidate!=='function'||await ctx.revalidate(approval)!==true)deny();
 const exec=(slug,args)=>call(ctx.execute,ctx.connection,slug,args);
 const phase=nextPhase(job);
 if(phase==='poll'){
  requireId(job.containerId);
  if(!Number.isSafeInteger(job.pollCount)||job.pollCount<0||job.pollCount>30||!Number.isSafeInteger(job.nextPollAt)||now<job.nextPollAt)deny();
  if(job.pollCount===30)return commit(job,withState(job,'failed'));
  const data=await exec('INSTAGRAM_GET_POST_STATUS',{creation_id:job.containerId,fields:'status_code'});
  if(data.id!==job.containerId)deny();
  switch(data.status_code){
   case 'FINISHED':return commit(job,withState(job,'ready'));
   case 'IN_PROGRESS':return commit(job,withState(job,'processing',{pollCount:job.pollCount+1,nextPollAt:now+Math.min(60000,5000*2**Math.min(job.pollCount,4))}));
   case 'ERROR':case 'EXPIRED':return commit(job,withState(job,'failed'));
   case 'PUBLISHED':return commit(job,withState(job,'uncertain'));
   default:deny();
  }
 }
 if(phase==='start'){
  if(job.containerId!==null||job.providerMediaId!==null||typeof ctx.resolveMedia!=='function')deny();
  const file=mediaFile(await ctx.resolveMedia(approval),approval);
  if(await ctx.revalidate(approval)!==true)deny();
  // Mark uncertain before the provider mutation. If a worker crashes after
  // dispatch, a subsequent worker cannot replay the prepared operation.
  const writing=await commit(job,withState(job,'uncertain'));
  if(await ctx.revalidate(approval)!==true)return writing;
  let result;
  try{
   if(approval.platform==='instagram'){
    const data=await exec('INSTAGRAM_POST_IG_USER_MEDIA',{ig_user_id:auth.destinationId,media_type:'REELS',video_file:file,caption:approval.caption,share_to_feed:approval.shareToFeed,is_ai_generated:approval.aiGenerated});
    result=withState(job,'processing',{containerId:requireId(data.id),nextPollAt:now+5000});
   }else if(approval.format==='reel'){
    const data=await exec('FACEBOOK_PUBLISH_PAGE_REEL',{page_id:auth.destinationId,video:file,...(approval.title?{title:approval.title}:{}),...(approval.caption?{description:approval.caption}:{}),is_ai_generated:approval.aiGenerated,video_state:approval.visibility==='draft'?'DRAFT':'PUBLISHED'});
    const id=requireId(data.video_id);
    if(data.upload_success!==true||data.finish_success!==true||data.video_state!==(approval.visibility==='draft'?'DRAFT':'PUBLISHED'))result=withState(job,'uncertain',{providerMediaId:id});
    // Finish accepted, not evidence of public availability.
    else result=withState(job,approval.visibility==='draft'?'draft':'submitted',{providerMediaId:id});
   }else{
    const data=await exec('FACEBOOK_CREATE_VIDEO_POST',{page_id:auth.destinationId,video:file,title:approval.title,description:approval.caption,published:true});
    result=withState(job,'submitted',{providerMediaId:requireId(data.id)});
   }
  }catch{return writing}
  return commit(writing,result);
 }
 requireId(job.containerId);
 const current=await exec('INSTAGRAM_GET_POST_STATUS',{creation_id:job.containerId,fields:'status_code'});
 if(current.id!==job.containerId||current.status_code!=='FINISHED')return commit(job,withState(job,current.status_code==='ERROR'||current.status_code==='EXPIRED'?'failed':'uncertain'));
 if(await ctx.revalidate(approval)!==true)deny();
 const writing=await commit(job,withState(job,'uncertain'));
 if(await ctx.revalidate(approval)!==true)return writing;
 let result;
 try{
  const data=await exec('INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH',{ig_user_id:auth.destinationId,creation_id:job.containerId,max_wait_seconds:0});
  result=withState(job,'submitted',{providerMediaId:requireId(data.id)});
 }catch{return writing}
 return commit(writing,result);
}

// Durable shared-publication-journal entry point. A private coordinator owns
// the DB/session/lease, official provider credential and independently verified
// source/staging receipts; this is not a browser or agent route. All callbacks
// below are server dependencies, never accepted from request JSON.
import {assertSocialPublicationLease,checkpointSocialPublication,releaseSocialPublicationLease} from './social-upload-journal.js';
const JOURNAL_SOURCE=['run','creation_instance','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','artifact_id','file_id','artifact_generation','artifact_sha256','artifact_size','mime_type','metadata_sha256'];
const JOURNAL_LINK=['account_id','account_revision','owner_ref','platform','project','config','connection','user_id','subject','target'];
const safeResult=j=>({job_id:j.job_id,phase:j.phase,offset:j.offset,size:j.artifact_size,attention:j.phase==='uncertain'});
// Pure capability projection: an explicit production grant and actual private
// staging/scope implementations are required. It is never sufficient to set a
// feature toggle or construct a Drive URL. Facebook public mode separately
// enabled only after the same provider restrictions have been verified.
export function metaPublicationCapability(platform,deps){
 const enabled=META_PLATFORMS.includes(platform)&&deps?.enabled===true&&deps.privateTransportVerified===true&&typeof deps.identityProvider?.identity==='function'&&typeof deps.recheckSource==='function'&&typeof deps.verifyPublishGrant==='function'&&typeof deps.resolveMedia==='function'&&typeof deps.execute==='function';
 return {enabled,draft:enabled&&platform==='facebook',published:enabled&&(platform==='instagram'||deps.allowFacebookPublished===true)};
}
function journalMetadata(job,evidence){
 if(!same(job,evidence,JOURNAL_SOURCE)||evidence.verified!==true||evidence.sourcePrivate!==true||!isObject(evidence.metadata)||!safeText(evidence.metadata.title,100)||!evidence.metadata.title.trim()||!safeText(evidence.metadata.description,2200)||!evidence.metadata.description.trim()||typeof evidence.metadata.aiGenerated!=='boolean'||evidence.disclosureVerified!==true)deny();
 // Metadata must come from the canonical independently read-back package;
 // the producer's AI disclosure comes from the reviewed approval evidence,
 // not a UI default or inference. No truncation or title/caption edits.
 return {title:evidence.metadata.title,description:evidence.metadata.description,aiGenerated:evidence.metadata.aiGenerated};
}
function journalMedia(job,staged,now){
 if(!same(job,staged,[...JOURNAL_SOURCE,...JOURNAL_LINK,'job_id','consent_hash'])||staged.verified!==true||staged.private!==true||staged.sourceAclUnchanged!==true||staged.deliveryApproved!==true||staged.transport!=='composio_private_transfer'||!Number.isSafeInteger(staged.expiresAt)||staged.expiresAt<=now||staged.expiresAt>now+3600000||!isObject(staged.file)||Object.keys(staged.file).sort().join(',')!=='mimetype,name,s3key'||staged.file.mimetype!==job.mime_type||!string(staged.file.name,120)||!(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,115}\.mp4$/i.test(staged.file.name))||staged.file.name.includes('..')||!string(staged.file.s3key,512)||!/^[-_A-Za-z0-9]+(?:\/[A-Za-z0-9_.-]+)+$/.test(staged.file.s3key)||staged.file.s3key.split('/').some(p=>p==='.'||p==='..'))deny();
 return {name:staged.file.name,mimetype:staged.file.mimetype,s3key:staged.file.s3key};
}
function linkedJournal(job,link,actor){
 if(!same(job,link,JOURNAL_LINK)||link.callback_receipt!==job.link_receipt||!valid(link.link_attempt_hash,SHA)||!valid(link.callback_receipt,SHA)||!isObject(actor)||actor.id!==job.account_id||actor.owner_ref!==job.owner_ref||actor.revision!==job.account_revision||actor.status!=='approved'||actor.access!=='full'||typeof actor.email!=='string'||normalizeEmail(actor.email)!==actor.email||job.platform==='facebook'&&link.email_matched!==1&&link.email_matched!==true)deny();
}
function verifyJournalIdentity(job,actor,identity){
 if(!isObject(identity)||identity.source!=='provider'||identity.authorized!==true||identity.platform!==job.platform||identity.connection!==job.connection||identity.subject!==job.subject||identity.target!==job.target)deny();
 if(job.platform==='facebook'&&(identity.email!==actor.email||identity.email_verified!==true||identity.page_authorized!==true))deny();
 if(job.platform==='instagram'&&(!['BUSINESS','CREATOR','MEDIA_CREATOR'].includes(identity.account_type)||identity.subject!==identity.target||!(identity.email===null&&identity.email_unavailable===true&&identity.email_verified===false||identity.email===actor.email&&identity.email_verified===true)))deny();
}
export async function advanceMetaPublication({db,lease,actor,link,deps,now=Date.now}){
 if(typeof now!=='function'||!isObject(lease)||!db||!isObject(actor)||!isObject(link)||!isObject(deps))deny();
 const a=Object.freeze({...actor}),l=Object.freeze({...link}),base=Object.freeze({...lease});
 const instant=()=>{const t=now();if(!Number.isSafeInteger(t)||t<=0)deny();return t};
 let job=await assertSocialPublicationLease(db,{...base,now:Math.floor(instant()/1000),write:false});
 const cap=metaPublicationCapability(job.platform,deps);
 if(!cap.enabled||!cap[job.mode==='draft'?'draft':'published'])deny();
 linkedJournal(job,l,a);
 function args(){return {...base,leaseEpoch:job.lease_epoch,expectedVersion:job.version,now:Math.floor(instant()/1000)}}
 async function fence(write=false){job=await assertSocialPublicationLease(db,{...args(),write});linkedJournal(job,l,a);return job}
 async function evidence(){
  await fence(false);
  const s=await deps.recheckSource(job);
  const metadata=journalMetadata(job,s);
  const identity=await deps.identityProvider.identity(l,job.target);verifyJournalIdentity(job,a,identity);
  // Instagram login grant requires actual provider grant proof; configured or
  // requested scopes alone are not evidence. Facebook requires current Page
  // grant and actual page-target permission from identity provider.
  if(await deps.verifyPublishGrant(job,l,identity)!==true)deny();
  await fence(false);return metadata;
 }
 async function checkpoint(patch){job=await checkpointSocialPublication(db,{...args(),patch});return job}
 async function tool(slug,opts,write=false){
  const allowed=job.platform==='instagram'?['INSTAGRAM_POST_IG_USER_MEDIA','INSTAGRAM_GET_POST_STATUS','INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH']:['FACEBOOK_PUBLISH_PAGE_REEL'];
  if(!allowed.includes(slug))deny();
  await fence(write);
  // Executor uses exact persisted link/project/config/user/account from this
  // trusted caller. It may not use an arbitrary provider URL or browser ID.
  return call((name,body)=>deps.execute(l,name,body),l,slug,opts);
 }
 const release=async()=>{job=await releaseSocialPublicationLease(db,args());return safeResult(job)};
 async function uncertain(patch={}){
  // A failed CAS cannot be retried as work; the writing lease itself remains
  // the durable interruption barrier until its expiry recovery.
  try{return safeResult(await checkpoint({phase:'uncertain',release:true,last_error:'provider_unconfirmed',...patch}))}catch{throw unavailable()}
 }
 // Only read status of a known IG container. No provider result can establish
 // a published media ID without the actual publishing response; PUBLISHED
 // container status after an ambiguous finish is still an uncertain result.
 if(job.phase==='processing'){
  if(job.platform!=='instagram'||!valid(job.provider_operation_id,PROVIDER_ID))deny();
  await evidence();
  const data=await tool('INSTAGRAM_GET_POST_STATUS',{creation_id:job.provider_operation_id,fields:'status_code'});
  if(data.id!==job.provider_operation_id)deny();
  if(data.status_code==='IN_PROGRESS')return release();
  if(['ERROR','EXPIRED'].includes(data.status_code))return safeResult(await checkpoint({phase:'failed',release:true,last_error:'provider_rejected'}));
  if(data.status_code==='PUBLISHED')return uncertain();
  if(data.status_code!=='FINISHED')deny();
  // FINISHED is a read-only container receipt. Record ready and release;
  // the next, separately authorized work lease is required to publish.
  return safeResult(await checkpoint({phase:'ready',release:true}));
 }
 // Read-only reconcile after interrupted dispatch never issues a new post.
 if(job.phase==='uncertain'){
  if(job.platform!=='instagram'||!valid(job.provider_operation_id,PROVIDER_ID)||job.lease_mode!=='reconcile')deny();
  await evidence();
  const data=await tool('INSTAGRAM_GET_POST_STATUS',{creation_id:job.provider_operation_id,fields:'status_code'});
  if(data.id!==job.provider_operation_id||!['FINISHED','IN_PROGRESS','PUBLISHED','ERROR','EXPIRED'].includes(data.status_code))deny();
  // Even FINISHED does not prove a prior publish attempt wasn't accepted.
  return release();
 }
 if(job.lease_mode!=='work'||!['reserved','ready'].includes(job.phase))deny();
 let metadata=await evidence(),stage=null,file=null;
 const finish=job.platform==='instagram'&&job.phase==='ready';
 if(finish){
  if(!valid(job.provider_operation_id,PROVIDER_ID)||job.provider_media_id!==null)deny();
  const status=await tool('INSTAGRAM_GET_POST_STATUS',{creation_id:job.provider_operation_id,fields:'status_code'});
  if(status.id!==job.provider_operation_id||status.status_code!=='FINISHED')deny();
 }else{
  if(job.phase!=='reserved'||job.provider_operation_id!==null||job.provider_media_id!==null)deny();
  // Receipt resolver reads an already verified private immutable staging
  // receipt for this exact consent/source. It cannot publish or set a Drive
  // ACL and must not hand over an arbitrary presigned URL.
  stage=await deps.resolveMedia(job);file=journalMedia(job,stage,instant());
 }
 const again=await evidence();if(!same(metadata,again,['title','description','aiGenerated']))deny();metadata=again;
 // Commit WRITING prior to all irreversible provider requests. On a lost
 // acknowledgement or crash, expired WRITING becomes UNCERTAIN; work
 // reacquisition cannot repeat the send.
 await checkpoint({phase:'writing',release:false});
 try{
  const final=await evidence();if(!same(metadata,final,['title','description','aiGenerated']))return uncertain();
  if(!finish)file=journalMedia(job,stage,instant());
  if(job.platform==='instagram'){
   if(finish){
    const result=await tool('INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH',{ig_user_id:job.target,creation_id:job.provider_operation_id,max_wait_seconds:0},true);
    return safeResult(await checkpoint({phase:'submitted',release:true,provider_media_id:requireId(result.id),offset:job.artifact_size}));
   }
   const result=await tool('INSTAGRAM_POST_IG_USER_MEDIA',{ig_user_id:job.target,media_type:'REELS',video_file:file,caption:metadata.description,share_to_feed:false,is_ai_generated:metadata.aiGenerated},true);
   return safeResult(await checkpoint({phase:'processing',release:true,provider_operation_id:requireId(result.id),offset:job.artifact_size}));
  }
  const requested=job.mode==='draft'?'DRAFT':'PUBLISHED';
  const result=await tool('FACEBOOK_PUBLISH_PAGE_REEL',{page_id:job.target,video:file,title:metadata.title,description:metadata.description,is_ai_generated:metadata.aiGenerated,video_state:requested},true);
  const media=requireId(result.video_id);
  if(result.upload_success!==true||result.finish_success!==true||result.video_state!==requested)return uncertain({provider_media_id:media});
  return safeResult(await checkpoint({phase:job.mode==='draft'?'draft':'submitted',release:true,provider_media_id:media,offset:job.artifact_size}));
 }catch{return uncertain()}
}
