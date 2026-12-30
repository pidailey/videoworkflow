// Private, future owner-operated service connection receipts. This module
// cannot change runtime bindings, activate the project verifier or call an API.
// Only trusted server dispatch may supply exact provider readback/ack evidence.
import {createHash} from 'node:crypto';
import {normalizeEmail} from './crypto.js';
import {workflowOwnerEmail} from './portal-user-admin.js';
const err=()=>Error('Managed service connection unavailable or changed.');
const need=x=>{if(!x)throw err()};
const positive=x=>Number.isSafeInteger(x)&&x>0;
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const id=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'[A-Za-z0-9_-]{1,180}$').test(x);
const clean=(x,r)=>typeof x==='string'&&r.test(x);
const serviceName=x=>clean(x,/^[a-z][a-z0-9-]{1,63}$/);
const toolkit=x=>clean(x,/^[a-z][a-z0-9_-]{1,79}$/);
const reserved=new Set(['google-users','google-user','googledrive','google-drive','drive-db','gmail','gmail-otp','email-otp','youtube','tiktok','instagram','facebook','youtube-users','youtube-user','tiktok-users','tiktok-user','instagram-users','instagram-user','facebook-users','facebook-user']);
const isReserved=x=>typeof x==='string'&&reserved.has(x.toLowerCase().replaceAll('_','-').replaceAll(' ','-'));
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const rand=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const email=x=>typeof x==='string'&&normalizeEmail(x)===x;
const canonicalUrl=x=>{try{let u=new URL(x);return typeof x==='string'&&x.length<=400&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.pathname==='/api/social-link/callback'&&u.href===x}catch{return false}};
const fields=['runtime_id','account_id','account_revision','owner_ref','session_hash','actor_role','service','project','config','toolkit','user_id','verifier_url','issued','expires'];
const where=fields.map(k=>k+'=?').join(' AND ');
const vals=r=>fields.map(k=>r[k]);
const same=(a,b,keys)=>!!a&&!!b&&keys.every(k=>Object.hasOwn(a,k)&&Object.hasOwn(b,k)&&a[k]===b[k]);
const ownerLive="EXISTS (SELECT 1 FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.id=? AND a.revision=? AND a.owner_ref=? AND a.email=? AND a.status='approved' AND a.access='full')";
const ownerArgs=({actor,sessionHash,now})=>[sessionHash,now,actor.id,actor.revision,actor.owner_ref,actor.email];
function verifierReady(s,now){
 const v=s.verifier;return v?.source==='provider_project_readback'&&v.project===s.project&&v.url===s.verifierUrl&&v.mode==='composio_deferred_oauth'&&v.enabled===true&&positive(v.observedAt)&&v.observedAt<=now&&v.observedAt>now-300;
}
// Strict provider readback before any external call. This is not an
// authorization derived from an ACTIVE account or a local feature flag.
function scopeReady(s,now){
 need(s?.enabled===true&&serviceName(s.service)&&!isReserved(s.service)&&id(s.project,'pr_')&&id(s.config,'ac_')&&toolkit(s.toolkit)&&clean(s.name,/^[A-Za-z0-9][A-Za-z0-9 _-]{1,119}$/)&&!isReserved(s.name)&&!isReserved(s.toolkit)&&email(s.ownerEmail)&&canonicalUrl(s.verifierUrl)&&positive(now)&&verifierReady(s,now));
 const v=s.configEvidence;
 need(v?.source==='provider_auth_config_readback'&&v.project===s.project&&v.config===s.config&&v.toolkit===s.toolkit&&v.name===s.name&&v.enabled===true&&v.scheme==='OAUTH2'&&positive(v.observedAt)&&v.observedAt<=now&&v.observedAt>now-300);
}
export function managedServiceUserId(s){need(serviceName(s?.service)&&id(s.project,'pr_')&&id(s.config,'ac_'));return 'pidailey-service-'+sha(['managed-service-user-v1',s.project,s.config,s.service])}
export function managedServiceConfig(env,service,verifier,configEvidence,now=Math.floor(Date.now()/1000)){
 const project=env.MANAGED_OAUTH_SERVICES_PROJECT_ID,ownerEmail=workflowOwnerEmail(env),key=env.MANAGED_OAUTH_SERVICES_API_KEY,verifierUrl=env.SOCIAL_CALLBACK_VERIFIER_URL;
 need(env.MANAGED_OAUTH_SERVICES_ENABLED==='true'&&env.SOCIAL_CALLBACK_VERIFIER_ENABLED==='true'&&ownerEmail&&id(project,'pr_')&&[env.WORKFLOW_COMPOSIO_PROJECT_ID,env.WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID,env.SERVER_DRIVE_COMPOSIO_PROJECT_ID].every(p=>p===project)&&serviceName(service)&&!isReserved(service)&&typeof key==='string'&&key===key.trim()&&key.length>16&&key.length<=1000&&canonicalUrl(verifierUrl)&&new URL(verifierUrl).origin===env.WORKFLOW_ORIGIN);
 need(![env.WORKFLOW_COMPOSIO_API_KEY,env.WORKFLOW_DRIVE_COMPOSIO_API_KEY,env.SERVER_DRIVE_COMPOSIO_API_KEY,env.WORKFLOW_DRIVE_WEBHOOK_SETUP_API_KEY,env.WORKFLOW_MANAGED_ENROLLMENT_API_KEY,env.SOCIAL_COMPOSIO_API_KEY,env.COMPOSIO_API_KEY].includes(key));
 let list;try{need(typeof env.MANAGED_OAUTH_SERVICE_CONFIGS==='string'&&env.MANAGED_OAUTH_SERVICE_CONFIGS.length<=16000);list=JSON.parse(env.MANAGED_OAUTH_SERVICE_CONFIGS)}catch{throw err()}
 need(list&&typeof list==='object'&&!Array.isArray(list)&&Object.keys(list).length<=80&&Object.hasOwn(list,service));
 const protectedIds=Object.entries(env).filter(([k,v])=>/AUTH_CONFIG_ID$/.test(k)&&id(v,'ac_')).map(([,v])=>v);
 const configs=[];for(const [slug,v] of Object.entries(list)){
  need(serviceName(slug)&&!isReserved(slug)&&v&&Object.keys(v).sort().join(',')==='config,name,toolkit'&&id(v.config,'ac_')&&toolkit(v.toolkit)&&clean(v.name,/^[A-Za-z0-9][A-Za-z0-9 _-]{1,119}$/)&&!isReserved(v.name)&&!isReserved(v.toolkit)&&!protectedIds.includes(v.config));configs.push(v.config)
 }
 need(new Set(configs).size===configs.length);
 const row=list[service],scope={enabled:true,service,project,ownerEmail,verifierUrl,verifier,configEvidence,...row};
 scopeReady(scope,now);return {scope,key};
}
function ownerInput(i){const {actor,sessionHash,scope,now}=i;scopeReady(scope,now);need(actor?.status==='approved'&&actor.access==='full'&&clean(actor.id,/^[A-Za-z0-9_-]{22}$/)&&hex(actor.owner_ref)&&positive(actor.revision)&&actor.email===scope.ownerEmail&&hex(sessionHash))}
function checkRow(r,i){
 ownerInput(i);const {actor,sessionHash,scope,now}=i;
 need(r&&hex(r.runtime_id)&&r.account_id===actor.id&&r.account_revision===actor.revision&&r.owner_ref===actor.owner_ref&&r.session_hash===sessionHash&&r.actor_role==='owner'&&r.service===scope.service&&r.project===scope.project&&r.config===scope.config&&r.toolkit===scope.toolkit&&r.user_id===managedServiceUserId(scope)&&r.verifier_url===scope.verifierUrl&&positive(r.issued)&&r.issued<=now&&r.expires===r.issued+600&&r.expires>now&&['reserved','linked','redeeming','verified'].includes(r.phase));
 if(r.phase!=='reserved')need(id(r.connection,'ca_'));
 if(['redeeming','verified'].includes(r.phase))need(hex(r.callback_uri_hash));
 if(r.phase==='verified')need(positive(r.callback_at)&&r.callback_at>=r.issued&&r.callback_at<=now&&r.callback_receipt===receipt(r,r.callback_uri_hash,r.callback_at));
 return r;
}
const receipt=(r,h,t)=>sha(['managed-oauth-ack-v1',...vals(r),r.connection,h,t]);
export async function readManagedOAuth(db,input){
 ownerInput(input);return checkRow(await db.prepare('SELECT * FROM portal_managed_oauth_attempts WHERE session_hash=? AND service=? AND expires>? AND '+ownerLive).bind(input.sessionHash,input.scope.service,input.now,...ownerArgs(input)).first(),input);
}
async function exact(db,input,expected,phase){const r=await readManagedOAuth(db,input);need(same(r,expected,[...fields,'connection','callback_uri_hash','callback_receipt'])&&r.phase===phase);return r}
export async function beginManagedOAuth(db,input){
 ownerInput(input);const {actor,sessionHash,scope,now,confirmed}=input;need(confirmed===true);
 const r={runtime_id:rand(),account_id:actor.id,account_revision:actor.revision,owner_ref:actor.owner_ref,session_hash:sessionHash,actor_role:'owner',service:scope.service,project:scope.project,config:scope.config,toolkit:scope.toolkit,user_id:managedServiceUserId(scope),verifier_url:scope.verifierUrl,issued:now,expires:now+600,phase:'reserved',connection:null,callback_uri_hash:null,callback_receipt:null,callback_at:null};
 const q=await db.batch([
  db.prepare('DELETE FROM portal_managed_oauth_attempts WHERE runtime_id IN (SELECT runtime_id FROM portal_managed_oauth_attempts WHERE expires<=? LIMIT 100)').bind(now),
  db.prepare('INSERT INTO portal_managed_oauth_attempts('+fields.join(',')+') SELECT '+fields.map(()=>'?').join(',')+' WHERE '+ownerLive+' AND NOT EXISTS(SELECT 1 FROM portal_managed_oauth_links WHERE service=? OR config=?) ON CONFLICT DO NOTHING').bind(...vals(r),...ownerArgs(input),r.service,r.config)
 ]);
 need(q[1]?.meta?.changes===1);return r;
}
// Named trusted adapter must return the exact hosted link response. A lost
// provider response leaves the reservation active until expiry, never retry.
export async function finishManagedOAuthStart(db,input){
 const {reservation,connection,now}=input;need(id(connection,'ca_'));const r=await exact(db,input,reservation,'reserved');
 const q=await db.prepare("UPDATE portal_managed_oauth_attempts SET phase='linked',connection=? WHERE "+where+" AND phase='reserved' AND expires>? AND "+ownerLive+" AND NOT EXISTS (SELECT 1 FROM portal_managed_oauth_links WHERE connection=?) AND NOT EXISTS (SELECT 1 FROM portal_social_links WHERE connection=?) AND NOT EXISTS (SELECT 1 FROM portal_managed_enrollment_invitations WHERE connection=?)").bind(connection,...vals(r),now,...ownerArgs(input),connection,connection,connection).run();need(q?.meta?.changes===1);return {...r,phase:'linked',connection}
}
export async function claimManagedOAuthCallback(db,input){
 need(hex(input.sessionUriHash));const r=await readManagedOAuth(db,input),{now,sessionUriHash}=input;need(r.phase==='linked');
 const guard=where+" AND phase='linked' AND connection=? AND expires>? AND "+ownerLive,args=[...vals(r),r.connection,now,...ownerArgs(input)];
 const q=await db.batch([
  db.prepare('INSERT INTO portal_social_oauth_callback_claims(uri_hash,runtime_id,claimed) SELECT ?,runtime_id,? FROM portal_managed_oauth_attempts WHERE '+guard+' ON CONFLICT DO NOTHING').bind(sessionUriHash,now,...args),
  db.prepare("UPDATE portal_managed_oauth_attempts SET phase='redeeming',callback_uri_hash=? WHERE "+guard+" AND EXISTS(SELECT 1 FROM portal_social_oauth_callback_claims c WHERE c.runtime_id=portal_managed_oauth_attempts.runtime_id AND c.uri_hash=? AND c.claimed=?)").bind(sessionUriHash,...args,sessionUriHash,now)
 ]);need(q[0]?.meta?.changes===1&&q[1]?.meta?.changes===1);return {...r,phase:'redeeming',callback_uri_hash:sessionUriHash};
}
export async function recordManagedOAuthCompletion(db,input){
 const {claim,completion,now}=input,r=await exact(db,input,claim,'redeeming');
 need(completion?.source==='composio_complete_auth'&&completion.httpStatus===200&&completion.project===r.project&&completion.userId===r.user_id&&completion.response?.connected_account_id===r.connection&&completion.response?.toolkit_slug===r.toolkit&&completion.sessionUriHash===r.callback_uri_hash);
 const proof=receipt(r,r.callback_uri_hash,now);
 const q=await db.prepare("UPDATE portal_managed_oauth_attempts SET phase='verified',callback_at=?,callback_receipt=? WHERE "+where+" AND phase='redeeming' AND connection=? AND callback_uri_hash=? AND expires>? AND "+ownerLive+" AND EXISTS(SELECT 1 FROM portal_social_oauth_callback_claims c WHERE c.runtime_id=portal_managed_oauth_attempts.runtime_id AND c.uri_hash=?)").bind(now,proof,...vals(r),r.connection,r.callback_uri_hash,now,...ownerArgs(input),r.callback_uri_hash).run();
 need(q?.meta?.changes===1);return {...r,phase:'verified',callback_at:now,callback_receipt:proof};
}
function accountReady(a,r){
 const projects=[a?.project_id,a?.auth_config?.project_id],types=[a?.account_type,a?.experimental?.account_type];
 return a?.id===r.connection&&a.user_id===r.user_id&&a.auth_config?.id===r.config&&a.auth_config.is_disabled===false&&a.auth_config.auth_scheme==='OAUTH2'&&a.toolkit?.slug===r.toolkit&&String(a.status).toUpperCase()==='ACTIVE'&&a.is_disabled===false&&projects.some(x=>x===r.project)&&projects.every(x=>x===undefined||x===r.project)&&types.some(x=>x==='PRIVATE')&&types.every(x=>x===undefined||x==='PRIVATE')
}
async function review(db,input){const r=await readManagedOAuth(db,input);need(r.phase==='verified'&&accountReady(input.account,r));const claim=await db.prepare('SELECT runtime_id FROM portal_social_oauth_callback_claims WHERE uri_hash=?').bind(r.callback_uri_hash).first();need(claim?.runtime_id===r.runtime_id);return r}
const consentDigest=(r)=>sha(['managed-service-owner-confirm-v1',...vals(r),r.connection,r.callback_receipt]);
export async function reviewManagedOAuth(db,input){const r=await review(db,input);return {service:r.service,toolkit:r.toolkit,status:'awaiting_owner_confirmation',digest:consentDigest(r)}}
export async function confirmManagedOAuth(db,input){
 const r=await review(db,input),d=consentDigest(r),{consent,now}=input;need(consent?.confirmed===true&&consent.digest===d);
 const params=[r.service,r.project,r.config,r.toolkit,r.connection,r.user_id,r.account_id,r.account_revision,r.owner_ref,r.account_id,r.account_revision,r.owner_ref,r.runtime_id,r.callback_receipt,d,now];
 const guard=where+" AND phase='verified' AND connection=? AND callback_uri_hash=? AND callback_at=? AND callback_receipt=? AND expires>? AND "+ownerLive;
 const q=await db.batch([
  db.prepare('INSERT INTO portal_managed_oauth_links(service,project,config,toolkit,connection,user_id,initiator_account_id,initiator_revision,initiator_owner_ref,approved_by,approved_revision,approved_owner_ref,attempt_id,callback_receipt,consent_digest,linked_at) SELECT '+params.map(()=>'?').join(',')+' WHERE EXISTS(SELECT 1 FROM portal_managed_oauth_attempts WHERE '+guard+') AND EXISTS(SELECT 1 FROM portal_social_oauth_callback_claims WHERE uri_hash=? AND runtime_id=?) ON CONFLICT DO NOTHING').bind(...params,...vals(r),r.connection,r.callback_uri_hash,r.callback_at,r.callback_receipt,now,...ownerArgs(input),r.callback_uri_hash,r.runtime_id),
  db.prepare('DELETE FROM portal_managed_oauth_attempts WHERE runtime_id=? AND EXISTS(SELECT 1 FROM portal_managed_oauth_links WHERE attempt_id=? AND consent_digest=?)').bind(r.runtime_id,r.runtime_id,d)
 ]);need(q[0]?.meta?.changes===1&&q[1]?.meta?.changes===1);return {service:r.service,status:'linked_receipt',runtime_changed:false};
}
