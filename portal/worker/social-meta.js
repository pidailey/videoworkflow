// Meta publishing adapter. Internal, not a route. All records are supplied by
// the authenticated service (never accepted from browser parameters). The
// service MUST durably claim each phase before calling this adapter and persist
// its result before releasing the claim. Ambiguous writes are never replayed.
import {normalizeEmail} from './crypto.js';
export const META_PLATFORMS=Object.freeze(['instagram','facebook']);
const PROVIDER_ID=/^[0-9]{1,30}$/;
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
   if(!isObject(p)||!valid(p.id,PROVIDER_ID)||seen.has(p.id)||!Array.isArray(p.tasks)||p.tasks.some(t=>!string(t,60)))deny();seen.add(p.id);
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
  return {...base,providerId,name:readName(p.name),identity:'provider_email',destinations:await facebookPages(execute,connection)};
 }
 const p=await call(execute,connection,'INSTAGRAM_GET_USER_INFO',{ig_user_id:'me',fields:'id,user_id,username,name,account_type'});
 // Use the IG User ID returned by this toolkit; never switch to an unrelated
 // identifier from the caller or infer an ID from the display name.
 const providerId=requireId(p.id);
 if(p.user_id!==undefined)requireId(p.user_id);
 if(!['BUSINESS','CREATOR','MEDIA_CREATOR'].includes(p.account_type)||!string(p.username,30)||!/^[A-Za-z0-9_.]{1,30}$/.test(p.username))deny();
 // If a future provider includes an email claim, it cannot contradict the
 // current verified Pidailey identity (the current toolkit does not supply it).
 if(p.email!==undefined&&p.email!==null&&normalizeEmail(p.email)!==base.email)deny();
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
