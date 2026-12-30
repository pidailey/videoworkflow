// Shared account-link identity contract. Only trusted server-side OAuth
// evidence may enter these functions; browser IDs/labels/email are NOT
// evidence. No connection is activated simply because an Auth Config exists.
import {normalizeEmail} from './crypto.js';
const platforms=['youtube','tiktok','instagram','facebook'];
const configNames=Object.freeze({youtube:'youtube_users',tiktok:'tiktok_users',instagram:'instagram_users',facebook:'facebook_users'});
const exactId=(v,re)=>typeof v==='string'&&re.test(v);
const accountId=v=>exactId(v,/^[A-Za-z0-9_-]{22}$/);
const projectId=v=>exactId(v,/^pr_[A-Za-z0-9_-]{1,180}$/);
const configId=v=>exactId(v,/^ac_[A-Za-z0-9_-]{1,180}$/);
const connectionId=v=>exactId(v,/^ca_[A-Za-z0-9_-]{1,180}$/);
const sha=v=>exactId(v,/^[a-f0-9]{64}$/)&&!/^0+$/.test(v);
const providerId=v=>exactId(v,/^[A-Za-z0-9_-]{1,160}$/);
const validEmail=v=>typeof v==='string'&&v===v.trim()&&normalizeEmail(v)!==null;
const requireLink=(condition)=>{if(!condition)throw Error('Social account link unavailable or changed.')};
const bytes=v=>new TextEncoder().encode(v);
const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(JSON.stringify(v)))),b=>b.toString(16).padStart(2,'0')).join('');
const cleanLabel=v=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=120&&!/[\x00-\x1f\x7f]/.test(v);
const principal=a=>a?.status==='approved'&&a.access==='full'&&accountId(a.id)&&sha(a.owner_ref)&&Number.isSafeInteger(a.revision)&&a.revision>0&&validEmail(a.email)&&normalizeEmail(a.email)===a.email;
const timelike=t=>Number.isSafeInteger(t)&&t>0;
function callbackUrl(v){
 if(typeof v!=='string'||v.length>400)return false;
 let u;try{u=new URL(v)}catch{return false}
 return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.pathname==='/api/social-link/callback'&&u.href===v;
}
function verifierReady(scope,now){
 const v=scope?.verifier;
 // This observation MUST come from a freshly read exact project setting,
 // not a UI checkbox, a local feature flag or a generic project status.
 return callbackUrl(scope?.verifierUrl)&&v?.source==='provider_project_readback'&&v.project===scope.project&&v.url===scope.verifierUrl&&v.mode==='composio_deferred_oauth'&&v.enabled===true&&timelike(v.observedAt)&&v.observedAt<=now&&v.observedAt>now-300;
}
export const SOCIAL_CONFIG_NAMES=configNames;
export const socialUserId=id=>{requireLink(accountId(id));return 'pidailey-upload-'+id};
// Scope pins are operator config, never values provided by browser/alias.
// No current production route or provider credential is enabled by this.
export function socialConfig(env,platform){
 requireLink(platforms.includes(platform)&&env.SOCIAL_ACCOUNT_LINK_ENABLED==='true'&&env.SOCIAL_CALLBACK_VERIFIER_ENABLED==='true');
 const project=env.SOCIAL_COMPOSIO_PROJECT_ID,config=env['SOCIAL_'+platform.toUpperCase()+'_AUTH_CONFIG_ID'];
 const key=env.SOCIAL_COMPOSIO_API_KEY,verifierUrl=env.SOCIAL_CALLBACK_VERIFIER_URL;
 requireLink(projectId(project)&&configId(config)&&typeof key==='string'&&key.length>16&&key.length<=1000&&key===key.trim()&&callbackUrl(verifierUrl)&&new URL(verifierUrl).origin===env.WORKFLOW_ORIGIN);
 requireLink(![env.WORKFLOW_COMPOSIO_API_KEY,env.WORKFLOW_DRIVE_COMPOSIO_API_KEY,env.SERVER_DRIVE_COMPOSIO_API_KEY,env.COMPOSIO_API_KEY].includes(key));
 requireLink(![env.WORKFLOW_GMAIL_AUTH_CONFIG_ID,env.WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID,env.SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID].includes(config));
 const ids=platforms.map(p=>env['SOCIAL_'+p.toUpperCase()+'_AUTH_CONFIG_ID']).filter(v=>v!==undefined);
 requireLink(ids.every(configId)&&new Set(ids).size===ids.length);
 return {platform,project,config,key,verifierUrl};
}
const attemptFields=['state_hash','account_id','account_revision','owner_ref','session_hash','platform','project','config','connection','user_id','verifier_url','issued','expires'];
const same=(a,b,fields)=>!!a&&!!b&&fields.every(k=>Object.hasOwn(a,k)&&Object.hasOwn(b,k)&&a[k]===b[k]);
function checkedAttempt(a,now){
 requireLink(a&&sha(a.state_hash)&&accountId(a.account_id)&&sha(a.owner_ref)&&Number.isSafeInteger(a.account_revision)&&a.account_revision>0&&sha(a.session_hash)&&platforms.includes(a.platform)&&projectId(a.project)&&configId(a.config)&&connectionId(a.connection)&&a.user_id===socialUserId(a.account_id)&&callbackUrl(a.verifier_url)&&timelike(a.issued)&&a.expires===a.issued+600&&timelike(now)&&now>=a.issued&&now<a.expires);
}
const stateDigest=({actor,sessionHash,scope,connection,nonce,issued})=>digest(['social-link-v2',nonce,actor.id,actor.revision,actor.owner_ref,sessionHash,scope.platform,scope.project,scope.config,connection,scope.verifierUrl,issued]);
// Initiation must be server-authenticated and must have a live observation
// of the project-wide verifier. Provider completion is separately fenced.
export async function prepareSocialLink(actor,sessionHash,scope,connection,nonce,now){
 requireLink(principal(actor)&&sha(sessionHash)&&platforms.includes(scope?.platform)&&projectId(scope.project)&&configId(scope.config)&&connectionId(connection)&&sha(nonce)&&timelike(now)&&verifierReady(scope,now));
 return {account_id:actor.id,account_revision:actor.revision,owner_ref:actor.owner_ref,platform:scope.platform,project:scope.project,config:scope.config,connection,user_id:socialUserId(actor.id),session_hash:sessionHash,state_hash:await stateDigest({actor,sessionHash,scope,connection,nonce,issued:now}),verifier_url:scope.verifierUrl,issued:now,expires:now+600,callback_verified_at:null,callback_session_hash:null,callback_receipt:null};
}
async function matchAttempt({actor,sessionHash,scope,attempt,nonce,now}){
 requireLink(principal(actor)&&sha(sessionHash)&&sha(nonce)&&verifierReady(scope,now));
 checkedAttempt(attempt,now);
 requireLink(attempt.account_id===actor.id&&attempt.account_revision===actor.revision&&attempt.owner_ref===actor.owner_ref&&attempt.platform===scope.platform&&attempt.project===scope.project&&attempt.config===scope.config&&attempt.user_id===socialUserId(actor.id)&&attempt.session_hash===sessionHash&&attempt.verifier_url===scope.verifierUrl&&attempt.state_hash===await stateDigest({actor,sessionHash,scope,connection:attempt.connection,nonce,issued:attempt.issued}));
}
const completionDigest=(a,sessionHash,now)=>digest(['social-verifier-v1',...attemptFields.map(k=>a[k]),sessionHash,now]);
async function verifiedReceipt(a){
 requireLink(timelike(a.callback_verified_at)&&a.callback_verified_at>=a.issued&&a.callback_verified_at<a.expires&&sha(a.callback_session_hash)&&sha(a.callback_receipt)&&a.callback_receipt===await completionDigest(a,a.callback_session_hash,a.callback_verified_at));
}
// Store ONLY the one-time URI digest and acknowledged completion binding.
// The trusted caller MUST redeem the session URI received by the actual
// verifier route, with the server-derived returning session user, using the
// exact project key and non-redirected successful complete_auth response.
// A generic callback query or a merely ACTIVE account cannot make a receipt.
export async function recordSocialCallbackCompletion(db,input){
 await matchAttempt(input);
 const {attempt:a,now,completion}=input;
 requireLink(a.callback_verified_at===null&&a.callback_session_hash===null&&a.callback_receipt===null&&completion?.source==='composio_complete_auth'&&completion.httpStatus===200&&completion.project===a.project&&completion.userId===a.user_id&&completion.response?.connected_account_id===a.connection&&completion.response?.toolkit_slug===a.platform&&sha(completion.sessionUriHash));
 const receipt=await completionDigest(a,completion.sessionUriHash,now);
 const result=await db.prepare("UPDATE portal_social_link_attempts SET callback_verified_at=?,callback_session_hash=?,callback_receipt=? WHERE "+attemptFields.map(k=>'portal_social_link_attempts.'+k+'=?').join(' AND ')+" AND callback_receipt IS NULL AND callback_verified_at IS NULL AND callback_session_hash IS NULL AND EXISTS (SELECT 1 FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=portal_social_link_attempts.session_hash AND s.expires>? AND a.id=portal_social_link_attempts.account_id AND a.revision=portal_social_link_attempts.account_revision AND a.owner_ref=portal_social_link_attempts.owner_ref AND a.email=? AND a.status='approved' AND a.access='full')").bind(now,completion.sessionUriHash,receipt,...attemptFields.map(k=>a[k]),now,input.actor.email).run();
 requireLink(result?.meta?.changes===1);
 return {...a,callback_verified_at:now,callback_session_hash:completion.sessionUriHash,callback_receipt:receipt};
}
async function validatedSocialIdentity(input){
 const {actor,scope,attempt,account,identity,now}=input;
 await matchAttempt(input);await verifiedReceipt(attempt);
 requireLink(attempt.callback_verified_at<=now);
 // Exact current provider account and scope, not browser callback.
 requireLink(account?.id===attempt.connection&&account.user_id===attempt.user_id&&account.auth_config?.id===scope.config&&account.toolkit?.slug===scope.platform&&String(account.status).toLowerCase()==='active'&&account.is_disabled===false&&account.auth_config.is_disabled===false&&[account.account_type,account.experimental?.account_type].some(v=>v==='PRIVATE')&&[account.account_type,account.experimental?.account_type].every(v=>v===undefined||v==='PRIVATE')&&[account.project_id,account.auth_config?.project_id].some(v=>v===scope.project)&&[account.project_id,account.auth_config?.project_id].every(v=>v===undefined||v===scope.project));
 // Provider identity only; no email guesses or alias equivalence.
 requireLink(identity?.platform===scope.platform&&identity.connection===attempt.connection&&providerId(identity.subject)&&providerId(identity.target)&&cleanLabel(identity.label)&&identity.source==='provider'&&identity.authorized===true);
 let emailMatched=false;
 if(identity.email!==undefined&&identity.email!==null){
  requireLink(validEmail(identity.email)&&identity.email_verified===true&&normalizeEmail(identity.email)===actor.email);emailMatched=true;
 }else requireLink(['tiktok','instagram'].includes(scope.platform)&&identity.email_unavailable===true);
 if(scope.platform==='youtube')requireLink(/^UC[A-Za-z0-9_-]{22}$/.test(identity.target));
 if(['instagram','facebook'].includes(scope.platform))requireLink(/^\d{1,32}$/.test(identity.target));
 if(['instagram','tiktok'].includes(scope.platform))requireLink(identity.subject===identity.target);
 if(scope.platform==='instagram')requireLink(['BUSINESS','CREATOR','MEDIA_CREATOR'].includes(identity.account_type));
 if(scope.platform==='facebook')requireLink(identity.page_authorized===true);
 const confirmation=await socialConfirmationDigest({actor,scope,attempt,identity,emailMatched});
 return {confirmation,link:{account_id:actor.id,account_revision:actor.revision,owner_ref:actor.owner_ref,platform:scope.platform,project:scope.project,config:scope.config,connection:attempt.connection,user_id:attempt.user_id,subject:identity.subject,target:identity.target,label:identity.label,email_matched:emailMatched,callback_verified_at:attempt.callback_verified_at,callback_receipt:attempt.callback_receipt,link_attempt_hash:attempt.state_hash,linked_at:now}};
}
// Exact provider identity validation is identical for preview and consent.
// A raw digest alone is not evidence that a target is linkable.
export async function reviewSocialLink(input){
 const {link,confirmation}=await validatedSocialIdentity(input);
 return {state:'review',platform:link.platform,target:link.target,label:link.label,email_matched:link.email_matched,digest:confirmation};
}
export async function validateSocialLink(input){
 const {link,confirmation}=await validatedSocialIdentity(input);
 requireLink(input.consent?.confirmed===true&&input.consent.digest===confirmation);
 return link;
}
// Private link read for a trusted provider re-verification. Never expose a
// database row/connection or treat this receipt alone as active OAuth proof.
export async function readSocialLinkedAccount(db,{actor,sessionHash,scope,now}){
 requireLink(principal(actor)&&sha(sessionHash)&&timelike(now)&&platforms.includes(scope?.platform)&&projectId(scope.project)&&configId(scope.config));
 const l=await db.prepare("SELECT l.* FROM portal_social_links l JOIN portal_key_accounts a ON a.id=l.account_id JOIN portal_key_sessions s ON s.account_id=a.id WHERE l.account_id=? AND l.platform=? AND l.project=? AND l.config=? AND l.account_revision=? AND l.owner_ref=? AND a.revision=l.account_revision AND a.owner_ref=l.owner_ref AND a.email=? AND a.status='approved' AND a.access='full' AND s.id=? AND s.expires>?").bind(actor.id,scope.platform,scope.project,scope.config,actor.revision,actor.owner_ref,actor.email,sessionHash,now).first();
 if(!l)return null;
 requireLink(connectionId(l.connection)&&l.user_id===socialUserId(actor.id)&&providerId(l.subject)&&providerId(l.target)&&cleanLabel(l.label)&&sha(l.callback_receipt)&&sha(l.link_attempt_hash)&&timelike(l.linked_at)&&timelike(l.callback_verified_at)&&l.linked_at>=l.callback_verified_at&&l.linked_at<=now&&[0,1].includes(l.email_matched)&&(['instagram','tiktok'].includes(l.platform)||l.email_matched===1));
 if(l.platform==='youtube')requireLink(/^UC[A-Za-z0-9_-]{22}$/.test(l.target));
 if(['instagram','facebook'].includes(l.platform))requireLink(/^\d{1,32}$/.test(l.target));
 if(['instagram','tiktok'].includes(l.platform))requireLink(l.subject===l.target);
 return l;
}
// User review before positive confirmation: a valid callback receipt alone
// is not consent. Recalculate against the actual current provider profile.
export const socialConfirmationDigest=({actor,scope,attempt,identity,emailMatched})=>digest(['social-confirm-v2',actor.id,actor.owner_ref,actor.revision,scope.platform,scope.project,scope.config,attempt.connection,identity.subject,identity.target,identity.label,emailMatched,attempt.state_hash,attempt.callback_receipt]);
// A trusted internal caller creates the hosted attempt only after verifier
// readiness. Exactly one outstanding attempt per session; no dashboard links.
export async function reserveSocialAttempt(db,attempt,now){
 checkedAttempt(attempt,now);
 requireLink(db&&now===attempt.issued&&attempt.callback_verified_at===null&&attempt.callback_session_hash===null&&attempt.callback_receipt===null);
 const result=await db.batch([
  db.prepare("DELETE FROM portal_social_link_attempts WHERE state_hash IN (SELECT state_hash FROM portal_social_link_attempts WHERE expires<=? ORDER BY expires LIMIT 100)").bind(now),
  db.prepare("INSERT INTO portal_social_link_attempts("+attemptFields.join(',')+") SELECT "+attemptFields.map(()=>'?').join(',')+" WHERE EXISTS (SELECT 1 FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.id=? AND a.revision=? AND a.owner_ref=? AND a.status='approved' AND a.access='full') AND NOT EXISTS (SELECT 1 FROM portal_social_links WHERE account_id=? AND platform=?) ON CONFLICT DO NOTHING").bind(...attemptFields.map(k=>attempt[k]),attempt.session_hash,now,attempt.account_id,attempt.account_revision,attempt.owner_ref,attempt.account_id,attempt.platform)
 ]);
 requireLink(result[1]?.meta?.changes===1);
}
export async function commitSocialLink(db,input){
 const link=await validateSocialLink(input),a=input.attempt,now=input.now;
 const linkFields=Object.keys(link),receiptFields=['callback_verified_at','callback_session_hash','callback_receipt'];
 // Exact completed attempt + current local session/owner and unique provider
 // target. Insert+consume are one transaction. Only the original completed
 // attempt can authorize this link; a failed insert cannot consume another.
 const result=await db.batch([
  db.prepare("INSERT INTO portal_social_links("+linkFields.join(',')+") SELECT "+linkFields.map(()=>'?').join(',')+" WHERE EXISTS (SELECT 1 FROM portal_social_link_attempts p JOIN portal_key_sessions s ON s.id=p.session_hash AND s.account_id=p.account_id JOIN portal_key_accounts a ON a.id=p.account_id WHERE "+[...attemptFields,...receiptFields].map(k=>'p.'+k+'=?').join(' AND ')+" AND p.expires>? AND s.expires>? AND a.revision=p.account_revision AND a.owner_ref=p.owner_ref AND a.email=? AND a.status='approved' AND a.access='full') ON CONFLICT DO NOTHING").bind(...linkFields.map(k=>k==='email_matched'?Number(link[k]):link[k]),...[...attemptFields,...receiptFields].map(k=>a[k]),now,now,input.actor.email),
  db.prepare("DELETE FROM portal_social_link_attempts WHERE state_hash=? AND EXISTS (SELECT 1 FROM portal_social_links WHERE account_id=? AND platform=? AND connection=? AND link_attempt_hash=? AND callback_receipt=?)").bind(a.state_hash,link.account_id,link.platform,link.connection,a.state_hash,a.callback_receipt)
 ]);
 requireLink(result[0]?.meta?.changes===1&&result[1]?.meta?.changes===1);
 return {platform:link.platform,label:link.label,email_matched:link.email_matched};
}
