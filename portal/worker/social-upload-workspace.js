// Explicit creator publication coordinator. All external capabilities default
// off. Native media, actual provider grant/approval, verified private
// transport and single-project callback proof are independent requirements.
import {createHash} from 'node:crypto';
import {currentAccount,readCookie,sessionHash} from './auth.js';
import {socialLinkConfigured,socialLinkContext} from './social-link-workspace.js';
import {resolveNativePublicationSource,readNativeFinalMedia} from './native-final-media-broker.js';
import {prepareSocialPublication,reserveSocialPublication,readSocialPublication,acquireSocialPublicationLease,assertSocialPublicationLease,checkpointSocialPublication,releaseSocialPublicationLease} from './social-upload-journal.js';
import {youtubePublicationMetadataHash,createYouTubeProxyTransport} from './social-youtube.js';
import {advanceYouTubePublication} from './social-youtube-publication.js';
import {advanceTikTokPublication} from './social-tiktok.js';
import {advanceMetaPublication} from './social-meta.js';
import {createTikTokDraftCapability} from './social-tiktok-capability.js';
import {stagePrivateSocialMedia,SOCIAL_STAGE_MAX_BYTES} from './social-private-stage.js';
const MODES={youtube:['private','unlisted','public'],tiktok:['draft'],instagram:['published'],facebook:['draft','published']};
const DISC={youtube:{made_for_kids:'Made for kids',altered_synthetic:'Altered or synthetic content'},tiktok:{},instagram:{ai_generated:'AI-generated content'},facebook:{ai_generated:'AI-generated content'}};
const LINK=['account_id','account_revision','owner_ref','platform','project','config','connection','user_id','subject','target'];
const SOURCE=['owner_ref','run','creation_instance','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','artifact_id','file_id','artifact_generation','artifact_sha256','artifact_size','mime_type'];
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>obj(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const same=(a,b,keys)=>!!a&&!!b&&keys.every(k=>a[k]===b[k]);
const select=(x,keys)=>Object.fromEntries(keys.map(k=>[k,x[k]]));
const hash=(v,n=64)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const opaque=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
const fail=(status=503)=>{throw Object.assign(Error('Direct publication unavailable.'),{status})};
const need=(ok,status=503)=>{if(!ok)fail(status)};
const headers={'cache-control':'private, no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'};
const json=(v,status=200)=>Response.json(v,{status,headers});
const modes=p=>Object.hasOwn(MODES,p)?MODES[p]:[];
const now=()=>Math.floor(Date.now()/1000);
export function socialUploadConfigured(env){
 return socialLinkConfigured(env)&&env.SOCIAL_UPLOAD_ENABLED==='true'&&env.NATIVE_FINAL_MEDIA_BROKER_ENABLED==='1'&&env.SERVER_DRIVE_SOCIAL_MEDIA_READ_ENABLED==='1'&&env.SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED==='1'&&typeof env.NATIVE_FINAL_MEDIA_JOURNAL?.resolveNativeMediaJournal==='function'&&typeof env.CONSOLE_SHARED?.nativeMediaPublicationScope==='function'&&typeof env.SOCIAL_UPLOAD_POLICY_VERIFIER?.readPublicationPolicy==='function';
}
// The only accepted policy source is a trusted server-side provider-readback
// binding. A local checkbox, requested scopes, tool catalog, or ACTIVE account
// alone cannot establish a product grant or transport. No such verified
// production binding is installed until real provider authorization/canaries.
async function policyFor(env,c,t){
 need(socialUploadConfigured(env));
 const v=await env.SOCIAL_UPLOAD_POLICY_VERIFIER.readPublicationPolicy(select(c.link,LINK));
 const platform=c.link.platform,checkedAt=now();
 need(obj(v)&&v.source==='provider_publication_readback'&&same(v,c.link,LINK)&&Number.isSafeInteger(v.observed_at)&&v.observed_at<=checkedAt&&v.observed_at>checkedAt-60&&checkedAt>=t&&v.product_approved===true&&v.transport_verified===true&&Array.isArray(v.modes)&&v.modes.length>0&&new Set(v.modes).size===v.modes.length&&v.modes.every(x=>modes(platform).includes(x))&&Array.isArray(v.granted_scopes)&&v.granted_scopes.length<=128&&v.granted_scopes.every(x=>typeof x==='string'&&/^[!-~]{1,200}$/.test(x))&&new Set(v.granted_scopes).size===v.granted_scopes.length);
 if(platform==='youtube')need(v.granted_scopes.includes('https://www.googleapis.com/auth/youtube.upload')&&typeof v.category_id==='string'&&/^[1-9]\d{0,3}$/.test(v.category_id)&&typeof v.category_label==='string'&&v.category_label.length>0&&v.category_label.length<=80&&env.SOCIAL_YOUTUBE_PROXY_VERIFIED==='true'&&hash(env.SOCIAL_YOUTUBE_SESSION_KEY));
 else need(v.private_staging_verified===true&&env.SOCIAL_STAGE_ENABLED==='1'&&typeof env.SOCIAL_STAGE_HOST==='string'&&typeof env.SOCIAL_STAGE_REGION==='string'&&typeof env.SOCIAL_STAGE_PREFIX==='string'&&typeof env.SOCIAL_STAGE_BUCKET_OWNER==='string'&&typeof env.SOCIAL_UPLOAD_POLICY_VERIFIER.readStoragePolicy==='function');
 if(platform==='tiktok')need(v.granted_scopes.length===2&&['user.info.basic','video.upload'].every(x=>v.granted_scopes.includes(x))&&v.modes.length===1&&v.modes[0]==='draft'&&v.tool_schema_verified===true&&typeof v.tool_version==='string'&&/^20\d{6}_\d{2}$/.test(v.tool_version)&&typeof env.SOCIAL_UPLOAD_POLICY_VERIFIER.readTikTokApproval==='function');
 if(['instagram','facebook'].includes(platform))need(v.tool_schema_verified===true&&exact(v.tool_versions,[...TOOLS[platform]])&&Object.values(v.tool_versions).every(x=>typeof x==='string'&&/^20\d{6}_\d{2}$/.test(x)));
 if(platform==='facebook')need(v.granted_scopes.includes('pages_manage_posts')&&v.granted_scopes.includes('pages_read_engagement')&&v.granted_scopes.includes('pages_show_list'));
 if(platform==='instagram')need(v.granted_scopes.includes('instagram_business_basic')&&v.granted_scopes.includes('instagram_business_content_publish')); // direct Instagram Login only until FB Login's Page proof is independently verified
 need(await c.current()===true,403);return v;
}
const tikTokCapability=(env,c,policy,clock=Date.now,fetcher=fetch)=>createTikTokDraftCapability({scope:c.scope,version:policy.tool_version,readApproval:(project,config)=>env.SOCIAL_UPLOAD_POLICY_VERIFIER.readTikTokApproval(project,config),identityProvider:c.identityProvider,recheck:async()=>c.current(),fetcher,now:()=>Math.floor(clock()/1000)});
export async function socialPublicationCapability(env,context,t=now()){
 try{const p=await policyFor(env,context,t),platform=context.link.platform;if(platform==='tiktok')await tikTokCapability(env,context,p).check(context.link);return {upload_available:true,modes:p.modes.slice(),disclosures:Object.entries(DISC[platform]).map(([id,label])=>({id,label,required:true}))}}
 catch{return {upload_available:false}}
}
async function parse(req){
 need(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json',400);
 const n=req.headers.get('content-length');need(n===null||/^\d+$/.test(n)&&Number(n)<=4096,400);
 const rd=req.body?.getReader();need(rd,400);let size=0,parts=[];try{for(;;){const {done,value}=await rd.read();if(done)break;need(value instanceof Uint8Array&&(size+=value.length)<=4096,400);parts.push(value)}const b=new Uint8Array(size);let at=0;for(const p of parts){b.set(p,at);at+=p.length}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))}catch{fail(400)}finally{await rd.cancel().catch(()=>{})}
}
function selection(b){
 const p=b?.platform;
 need(modes(p).includes(b?.mode)&&typeof b.run==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(b.run)&&!b.run.startsWith('draft-')&&!['constructor','prototype','__proto__'].includes(b.run)&&hash(b.creation_instance,32)&&hash(b.expected_head,40)&&Number.isSafeInteger(b.expected_revision)&&b.expected_revision>0,400);
 const ids=Object.keys(DISC[p]),d=b.disclosures;
 need(ids.length?exact(d,ids)&&ids.every(k=>typeof d[k]==='boolean'):d===undefined,400);
 return {platform:p,mode:b.mode,disclosures:d||{},selected:{run:b.run,creation_instance:b.creation_instance,expected_head:b.expected_head,expected_revision:b.expected_revision}};
}
function canonicalOptions(p,s,policy,targetLabel){
 const d=s.disclosures;
 need(typeof targetLabel==='string'&&targetLabel.trim()===targetLabel&&targetLabel.length>0&&targetLabel.length<=120&&!/[\x00-\x1f\x7f]/.test(targetLabel));
 return {disclosures:Object.fromEntries(Object.keys(d).sort().map(k=>[k,d[k]])),target_label:targetLabel,...(p==='youtube'?{category_id:policy.category_id,category_label:policy.category_label}: {})};
}
function metadata(p,src,options,mode){
 const m=src.metadata,d=options.disclosures;
 need(exact(m,['title','description','tags','summary'])&&typeof m.title==='string'&&m.title.length>0&&m.title.length<=100&&typeof m.description==='string'&&m.description.length>0&&m.description.length<=5000&&Array.isArray(m.tags)&&m.tags.length<=40&&m.tags.every(x=>typeof x==='string'&&x.length>0&&x.length<=100)&&new Set(m.tags).size===m.tags.length);
 if(p==='youtube'){
  const value={title:m.title,description:m.description,tags:[...m.tags],categoryId:options.category_id,privacyStatus:mode,madeForKids:d.made_for_kids,containsSyntheticMedia:d.altered_synthetic};
  return {value,hash:youtubePublicationMetadataHash(value)}
 }
 if(['instagram','facebook'].includes(p))need(m.description.length<=2200);
 const value={title:m.title,description:m.description,tags:[...m.tags],...(p==='tiktok'?{}:{aiGenerated:d.ai_generated})};
 return {value,hash:sha(['pidailey-publication-metadata-v1',p,mode,src.source.metadata_sha256,value])};
}
function selectionFromJob(j){return {run:j.run,creation_instance:j.creation_instance,expected_head:j.source_head,expected_revision:j.source_revision}}
function session(c){return {id:c.actor.id,revision:c.actor.revision,sessionHash:c.sid}}
const SOURCE_PIN=['account_id','account_revision',...SOURCE,'metadata_sha256'];
async function pinnedRange(readMedia,env,selected,auth,expected,start,end,fetcher){
 const v=await readMedia(env,selected,auth,'bytes='+start+'-'+(end-1),{fetcher,expectedSource:expected});
 need(v?.start===start&&v.end===end-1&&v.size===expected.artifact_size&&v.mime==='video/mp4'&&v.bytes instanceof Uint8Array&&v.bytes.length===end-start&&same(v.sourcePin,expected,SOURCE_PIN),409);
 return v
}
async function resolveContext(req,env,s,clock,fetcher,{contextFactory,sourceFactory,policyFactory,readMedia}){
 const c=await contextFactory(req,env,s.platform,{clock,fetcher});const t=Math.floor(clock()/1000);
 const policy=await policyFactory(env,c,t);need(policy.modes.includes(s.mode),403);if(s.platform==='tiktok')await tikTokCapability(env,c,policy,clock,fetcher).check(c.link);
 const src=await sourceFactory(env,s.selected,session(c));
 need(src?.proof==='journal_and_review_verified'&&src.source.account_id===c.actor.id&&src.source.account_revision===c.actor.revision&&src.source.owner_ref===c.actor.owner_ref&&src.source.run===s.selected.run&&src.source.creation_instance===s.selected.creation_instance&&src.source.source_head===s.selected.expected_head&&src.source.source_revision===s.selected.expected_revision&&hash(src.source.metadata_sha256)&&hash(src.md5,32));
 if(s.platform!=='youtube')need(src.source.artifact_size<=SOCIAL_STAGE_MAX_BYTES&&Number.isSafeInteger(src.duration_ms)&&src.duration_ms>0&&src.duration_ms<=600000);
 const options=canonicalOptions(s.platform,s,policy,c.identity.label),m=metadata(s.platform,src,options,s.mode),scope={...select(c.link,LINK),link_receipt:c.link.callback_receipt,...select(src.source,SOURCE),metadata_sha256:m.hash,mode:s.mode};
 const prepared=prepareSocialPublication(scope);
 // Probe one checksum-verified native chunk under the exact private receipt
 // before offering review or allocating any provider upload. Full object
 // integrity is verified incrementally on the actual transfer, not inferred.
 await pinnedRange(readMedia,env,s.selected,session(c),src.source,0,Math.min(src.source.artifact_size,1024*1024),fetcher);await c.current();
 return {c,policy,src,m,options,prepared,s};
}
const errorMessage={401:'Sign in required.',403:'Verified account access required.',409:'Output or review changed. Refresh.',400:'Invalid upload request.'};
async function scopedJob(req,env,jobId){
 need(hash(jobId),400);const actor=await currentAccount(req,env),token=readCookie(req);need(actor&&token,401);need(actor.status==='approved'&&actor.access==='full',403);
 const sid=sessionHash(env,token),db=env.WORKFLOW_DB;
 const row=await db.prepare('SELECT j.* FROM portal_social_upload_jobs j WHERE j.job_id=? AND j.account_id=? AND j.account_revision=? AND j.owner_ref=?').bind(jobId,actor.id,actor.revision,actor.owner_ref).first();
 need(row,404);const current=async()=>{need(same(actor,await currentAccount(req,env),['id','email','owner_ref','revision','status','access','drive_profile','key_created']),403);return true};await current();return {actor,sid,db,row,current};
}
function publicReview(x,reviewId,expires){
 const {s,m,src,c}=x;const metadata=m.value;
 return {available:true,review:{digest:reviewId,platform:s.platform,target_label:c.identity.label,mode:s.mode,title:metadata.title,description:metadata.description,tags:metadata.tags,run:s.selected.run,size:src.source.artifact_size,expires,...(Object.keys(s.disclosures).length?{disclosures:{...s.disclosures}}:{}),...(s.platform==='youtube'?{category_label:x.policy.category_label}:{})}};
}
async function reviewReceipt(x,t){
 const {c,prepared:p,src,options}=x,reviewId=opaque(),expires=t+600;
 const rr=await c.db.batch([c.db.prepare('DELETE FROM portal_social_upload_reviews WHERE review_id IN (SELECT review_id FROM portal_social_upload_reviews WHERE expires<=? LIMIT 100)').bind(t),c.db.prepare('DELETE FROM portal_social_upload_reviews WHERE session_hash=? AND job_id=?').bind(c.sid,p.job_id),c.db.prepare("INSERT INTO portal_social_upload_reviews SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND s.key_created=? AND a.id=? AND a.email=? AND a.owner_ref=? AND a.revision=? AND a.status='approved' AND a.access='full') AND (SELECT COUNT(*) FROM portal_social_upload_reviews WHERE session_hash=?)<8 AND (SELECT COUNT(*) FROM portal_social_upload_reviews)<1000").bind(reviewId,c.actor.id,c.actor.revision,c.sid,p.job_id,p.scope_hash,p.consent_hash,src.source.metadata_sha256,JSON.stringify(options),t,expires,c.sid,t,c.actor.key_created,c.actor.id,c.actor.email,c.actor.owner_ref,c.actor.revision,c.sid)]);need(rr[2]?.meta?.changes===1);
 await c.current();return publicReview(x,reviewId,expires);
}
async function reserve(x,digest,t){
 const {c,prepared:p,src,options}=x,o=JSON.stringify(options);
 const r=await c.db.prepare('DELETE FROM portal_social_upload_reviews WHERE review_id=? AND account_id=? AND account_revision=? AND session_hash=? AND job_id=? AND scope_hash=? AND consent_hash=? AND source_metadata_sha256=? AND options_json=? AND expires>? RETURNING review_id').bind(digest,c.actor.id,c.actor.revision,c.sid,p.job_id,p.scope_hash,p.consent_hash,src.source.metadata_sha256,o,t).first();
 need(r?.review_id===digest,409);await c.current();
 const result=await reserveSocialPublication(c.db,{scope:p.scope,consent:{confirmed:true,digest:p.consent_hash,confirmed_at:t,expires:t+86400},sessionHash:c.sid,now:t});
 // A worker may have died after the immutable job insert but before its
 // options receipt. Only this freshly consumed exact review can repair it.
 // A deduplicated reservation will still never dispatch a second operation.
 const added=await c.db.prepare('INSERT OR IGNORE INTO portal_social_upload_options SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM portal_social_upload_jobs WHERE job_id=? AND scope_hash=? AND consent_hash=? AND account_id=? AND account_revision=? AND owner_ref=?)').bind(p.job_id,src.source.metadata_sha256,o,p.job_id,p.scope_hash,p.consent_hash,c.actor.id,c.actor.revision,c.actor.owner_ref).run();need(added?.success===true);
 const stored=await c.db.prepare('SELECT source_metadata_sha256,options_json FROM portal_social_upload_options WHERE job_id=?').bind(p.job_id).first();
 need(stored?.source_metadata_sha256===src.source.metadata_sha256&&stored.options_json===o,409);return result;
}
// Fixed, exact authenticated provider execution. The only tool slugs come
// from the provider adapters; browser data can never name an endpoint/tool.
const TOOLS={tiktok:new Set(['TIKTOK_UPLOAD_VIDEO','TIKTOK_FETCH_PUBLISH_STATUS']),instagram:new Set(['INSTAGRAM_POST_IG_USER_MEDIA','INSTAGRAM_GET_POST_STATUS','INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH']),facebook:new Set(['FACEBOOK_PUBLISH_PAGE_REEL'])};
async function executeFixed(c,slug,args,fetcher,options,beforeDispatch){
 need(TOOLS[c.link.platform]?.has(slug)&&obj(args));need(exact(options,['version'])&&/^20\d{6}_\d{2}$/.test(options.version));await c.current();
 const url='https://backend.composio.dev/api/v3.1/tools/execute/'+slug;
 need(typeof beforeDispatch==='function');await beforeDispatch();
 const r=await fetcher(url,{method:'POST',redirect:'error',cache:'no-store',headers:{'content-type':'application/json','x-api-key':c.scope.key},body:JSON.stringify({connected_account_id:c.link.connection,user_id:c.link.user_id,arguments:args,...(options?{version:options.version}:{})}),signal:AbortSignal.timeout(30000)});
 need(r instanceof Response&&r.status===200&&!r.redirected&&(!r.url||r.url===url)&&r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'&&r.body);const rd=r.body.getReader();let size=0,raw='';const d=new TextDecoder('utf-8',{fatal:true});
 try{for(;;){const {done,value}=await rd.read();if(done)break;need(value instanceof Uint8Array&&(size+=value.length)<=65536);raw+=d.decode(value,{stream:true})}raw+=d.decode();const data=JSON.parse(raw);await c.current();return data}finally{await rd.cancel().catch(()=>{})}
}
async function dispatchOne(env,x,row,leaseMode,{clock,fetcher,sourceFactory,policyFactory,readMedia,adapter}){
 const {c,prepared:p,s}=x,t=Math.floor(clock()/1000),leaseTokenHash=sha(opaque());
 await c.current();
 let job;
 try{job=await acquireSocialPublicationLease(c.db,{jobId:p.job_id,scopeHash:p.scope_hash,sessionHash:c.sid,leaseTokenHash,mode:leaseMode,now:t})}
 catch{await c.current();const current=await readSocialPublication(c.db,{jobId:p.job_id,scopeHash:p.scope_hash,sessionHash:c.sid,now:Math.floor(clock()/1000)});if(current.phase==='uncertain')return current;fail(409)}
 const lease={jobId:p.job_id,scopeHash:p.scope_hash,sessionHash:c.sid,leaseTokenHash,leaseEpoch:job.lease_epoch,expectedVersion:job.version};
 const freshPolicy=async()=>{
  const v=await policyFactory(env,c,Math.floor(clock()/1000));
  need(v.modes.includes(s.mode)&& (s.platform!=='youtube'||v.category_id===x.options.category_id&&v.category_label===x.options.category_label),403);
  return v
 };
 const recheck=async()=>{
  await c.current();const src=await sourceFactory(env,s.selected,session(c));const m=metadata(s.platform,src,x.options,s.mode);
  need(src.proof==='journal_and_review_verified'&&src.source.account_id===c.actor.id&&src.source.account_revision===c.actor.revision&&same(src.source,p.scope,SOURCE)&&src.source.metadata_sha256===x.src.source.metadata_sha256&&src.md5===x.src.md5&&src.filename===x.src.filename&&src.duration_ms===x.src.duration_ms&&m.hash===p.scope.metadata_sha256,409);return src
 };
 // Root's adapter checkpoint may have advanced the version after receiving
 // its immutable lease. Re-read only the same secret lease token and epoch,
 // then require the journal's exact current authorization before transport.
 const currentLease=async(write)=>{
  const v=await c.db.prepare('SELECT version FROM portal_social_upload_jobs WHERE job_id=? AND scope_hash=? AND lease_token_hash=? AND lease_epoch=?').bind(lease.jobId,lease.scopeHash,lease.leaseTokenHash,lease.leaseEpoch).first();
  need(Number.isSafeInteger(v?.version));return assertSocialPublicationLease(c.db,{...lease,expectedVersion:v.version,now:Math.floor(clock()/1000),write});
 };
 const execute=async(link,slug,args,options)=>{
  need(same(link,c.link,LINK));const write=!['TIKTOK_FETCH_PUBLISH_STATUS','INSTAGRAM_GET_POST_STATUS'].includes(slug);
  const proof=await freshPolicy();const version=s.platform==='tiktok'?proof.tool_version:proof.tool_versions?.[slug];need(typeof version==='string'&&(options===undefined||options.version===version));
  await recheck();return executeFixed(c,slug,args,fetcher,{version},async()=>{
   const t=Math.floor(clock()/1000);need(Number.isSafeInteger(proof.observed_at)&&proof.observed_at<=t&&proof.observed_at>t-60,403);
   await currentLease(write)
  })
 };
 const stagingEvidence=()=>({...p.scope,job_id:p.job_id,scope_hash:p.scope_hash,consent_hash:p.consent_hash,verified:true,private:true,immutable:true,sourceAclUnchanged:true,deliveryApproved:true});
 const stage=async()=>{try{return await stagePrivateSocialMedia({
  db:c.db,lease,scope:{enabled:env.SOCIAL_STAGE_ENABLED==='1',project:c.link.project,config:c.link.config,key:c.scope.key,storageHost:env.SOCIAL_STAGE_HOST,region:env.SOCIAL_STAGE_REGION,keyPrefix:env.SOCIAL_STAGE_PREFIX,bucketOwner:env.SOCIAL_STAGE_BUCKET_OWNER},
  recheckSource:async()=>{await recheck();return stagingEvidence()},
  verifyLinkedAccount:async()=>{await c.current();return c.oauth.account(c.link)},
  verifyStoragePolicy:async()=>{await c.current();return env.SOCIAL_UPLOAD_POLICY_VERIFIER.readStoragePolicy(select(c.link,LINK))},
  readVerifiedSource:async()=>{const src=await recheck();let at=0;const body=new ReadableStream({async pull(controller){try{const end=Math.min(at+1024*1024,p.scope.artifact_size);const v=await pinnedRange(readMedia,env,s.selected,session(c),x.src.source,at,end,fetcher);controller.enqueue(v.bytes);at=end;if(at===p.scope.artifact_size)controller.close()}catch(e){controller.error(e)}}});return {...stagingEvidence(),filename:src.filename,md5:src.md5,duration_ms:src.duration_ms,body}},
  now:clock,fetcher
 })}catch(e){
  // The stage journal is one-shot even when a PUT acknowledgement is lost.
  // If it has a permanent non-verified receipt and no provider write can yet
  // have occurred, end only this exact authorized job rather than inviting
  // endless "Continue upload" attempts against an unrecoverable stage.
  try{
   const st=await c.db.prepare('SELECT state FROM portal_social_stage WHERE job_id=? AND scope_hash=? AND consent_hash=?').bind(p.job_id,p.scope_hash,p.consent_hash).first();
   if(st&&['reserved','allocated','putting','uncertain'].includes(st.state)){
    const j=await currentLease(false);
    if(j.phase==='reserved'&&j.provider_operation_id===null&&j.provider_media_id===null)await checkpointSocialPublication(c.db,{...lease,expectedVersion:j.version,now:Math.floor(clock()/1000),patch:{phase:'failed',last_error:'provider_unconfirmed',release:true}})
   }
  }catch{}
  throw e
 }};
 try{
  if(adapter)await adapter({env,x,job,lease,leaseMode,recheck,execute});
  else if(s.platform==='youtube'){
   const l={ownerId:c.actor.id,email:c.actor.email,projectId:c.link.project,authConfigId:c.link.config,connectionId:c.link.connection,connectionUserId:c.link.user_id,providerSubject:c.link.subject,channelId:c.link.target};
   const transport=createYouTubeProxyTransport({enabled:env.SOCIAL_YOUTUBE_PROXY_VERIFIED==='true',apiKey:c.scope.key,link:l,fetcher});
   await advanceYouTubePublication({db:c.db,lease,actor:c.actor,link:c.link,metadata:x.m.value,identityProvider:c.identityProvider,verifyWriteGrant:async()=>{const v=await freshPolicy();return {source:'provider_granted_scopes',...select(v,['project','config','connection','user_id','subject','target','observed_at']),scopes:v.granted_scopes}},recheckSource:async()=>{await recheck();if(leaseMode==='work'&&job.encrypted_session===null)await pinnedRange(readMedia,env,s.selected,session(c),x.src.source,0,Math.min(x.src.source.artifact_size,1024*1024),fetcher);return {...select(p.scope,SOURCE),immutable:true,private:true,verified:true}},readChunk:async(_a,start,end)=>{const v=await pinnedRange(readMedia,env,s.selected,session(c),x.src.source,start,end,fetcher);return {start,end,generation:v.sourcePin.artifact_generation,bytes:v.bytes}},transport,encryptionKey:env.SOCIAL_YOUTUBE_SESSION_KEY,now:clock});
  }else if(s.platform==='tiktok'){
   await advanceTikTokPublication({db:c.db,lease,actor:c.actor,link:c.link,identityProvider:c.identityProvider,recheckSource:async()=>{await recheck();return p.scope},resolveMedia:stage,verifyConsent:async(_s,d)=>d===p.consent_hash&&(await freshPolicy()).product_approved===true,execute,capability:tikTokCapability(env,c,x.policy,clock,fetcher),managedDraftApproved:true,now:()=>Math.floor(clock()/1000)});
  }else{
   await advanceMetaPublication({db:c.db,lease,actor:c.actor,link:c.link,deps:{enabled:true,privateTransportVerified:true,allowFacebookPublished:x.policy.modes.includes('published'),identityProvider:c.identityProvider,recheckSource:async()=>{await recheck();return {...p.scope,verified:true,sourcePrivate:true,disclosureVerified:true,metadata:x.m.value}},verifyPublishGrant:async()=>!!await freshPolicy(),resolveMedia:stage,execute},now:clock});
  }
 }catch{
  // Adapters normally release or seal uncertain state. If one threw before
  // checkpoint, release only the exact original lease; never reset a writer.
  try{await releaseSocialPublicationLease(c.db,{...lease,now:Math.floor(clock()/1000)})}catch{}
 }
 await c.current();return readSocialPublication(c.db,{jobId:p.job_id,scopeHash:p.scope_hash,sessionHash:c.sid,now:Math.floor(clock()/1000)});
}
export function createSocialUploadWorkspace({clock=Date.now,fetcher=fetch,contextFactory=socialLinkContext,sourceFactory=resolveNativePublicationSource,policyFactory=policyFor,readMedia=readNativeFinalMedia,adapter}={}){
 const deps={contextFactory,sourceFactory,policyFactory,clock,fetcher,readMedia,adapter};
 return async function socialUploadWorkspace(req,env){
  try{
   const u=new URL(req.url),path=u.pathname.split('/').at(-1);need(u.origin===env.WORKFLOW_ORIGIN&&req.url===u.origin+u.pathname&&['review','confirm','status','continue'].includes(path)&&u.pathname==='/api/social-upload/'+path,404);
   need(req.method==='POST',405);need(req.headers.get('origin')===u.origin,403);
   const b=await parse(req),t=Math.floor(clock()/1000);
   if(['status','continue'].includes(path)){
    need(exact(b,['job_id']),400);const {row,db,sid,current}=await scopedJob(req,env,b.job_id);
    if(path==='status'){const v=await readSocialPublication(db,{jobId:row.job_id,scopeHash:row.scope_hash,sessionHash:sid,now:t});await current();return json(v)}
    need(socialUploadConfigured(env));const opt=await db.prepare('SELECT options_json,source_metadata_sha256 FROM portal_social_upload_options WHERE job_id=?').bind(row.job_id).first();need(opt);
    const options=JSON.parse(opt.options_json),s={platform:row.platform,mode:row.mode,selected:selectionFromJob(row),disclosures:options.disclosures};
    const x=await resolveContext(req,env,s,clock,fetcher,deps);need(x.prepared.job_id===row.job_id&&x.prepared.scope_hash===row.scope_hash&&x.src.source.metadata_sha256===opt.source_metadata_sha256&&JSON.stringify(x.options)===opt.options_json,409);
    const mode=['reserved','ready','uploading'].includes(row.phase)?'work':(['processing','uncertain','inbox-delivered'].includes(row.phase)||row.phase==='writing'&&row.lease_until<=Math.floor(clock()/1000))?'reconcile':null;need(mode,409);
    return json(await dispatchOne(env,x,row,mode,deps));
   }
   need(socialUploadConfigured(env));const fields=['platform','run','creation_instance','expected_head','expected_revision','mode'];if(Object.hasOwn(b||{},'disclosures'))fields.push('disclosures');if(path==='confirm')fields.push('confirmed','digest');
   need(exact(b,fields)&&(path!=='confirm'||b.confirmed===true&&hash(b.digest)),400);
   const s=selection(b),x=await resolveContext(req,env,s,clock,fetcher,deps);
   if(path==='review')return json(await reviewReceipt(x,Math.floor(clock()/1000)));
   const reserved=await reserve(x,b.digest,Math.floor(clock()/1000));
   // A duplicate confirmation never starts another provider operation.
   if(!reserved.created)return json(await readSocialPublication(x.c.db,{jobId:x.prepared.job_id,scopeHash:x.prepared.scope_hash,sessionHash:x.c.sid,now:Math.floor(clock()/1000)}));
   return json(await dispatchOne(env,x,reserved.job,'work',deps));
  }catch(e){const status=[400,401,403,404,405,409].includes(e?.status)?e.status:503;return json({error:errorMessage[status]||'Direct publication unavailable. Manual download remains available.'},status)}
 }
}
export const socialUploadWorkspace=createSocialUploadWorkspace();
