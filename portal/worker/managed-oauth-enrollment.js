// Future invitation-only onboarding. Trusted internal callers only. No
// browser-supplied identity/config, normal login session, provider calls, or
// direct enrollment/access writes. Existing signed activation reconciles
// after the scoped proof is durable.
import {mac,normalizeEmail,secretReady} from './crypto.js';
import {workflowOwnerEmail} from './portal-user-admin.js';
import {driveProviderCredentials} from './drive-provider-config.js';
const err=()=>Error('Enrollment unavailable or changed.');
const need=x=>{if(!x)throw err()};
const hex=(x,n=64)=>typeof x==='string'&&x.length===n&&/^[0-9a-f]+$/.test(x)&&!/^0+$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const id=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'[A-Za-z0-9_-]{1,180}$').test(x);
const email=x=>typeof x==='string'&&x===normalizeEmail(x)&&x.length<=254;
const shortId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x);
const safeUser=x=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
const rand=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),v=>v.toString(16).padStart(2,'0')).join('');
const numCode=()=>{let n;do{n=crypto.getRandomValues(new Uint32Array(1))[0]}while(n>=4294000000);return String(n%1000000).padStart(6,'0')};
const secureSecret=s=>need(secretReady(s)&&!/^0+$/.test(s));
const scopes=['project','auth_config','provider_user_id','verifier_url'];
const fixed=['id','token_hash','owner_id','owner_ref','owner_revision','email',...scopes,'issued','expires'];
const eq=(a,b,keys)=>a&&b&&keys.every(k=>a[k]===b[k]);
const keyArgs=r=>fixed.map(k=>r[k]);
const where=fixed.map(k=>k+'=?').join(' AND ');
function scopeReady(s,now,verifier=false){
 let url;try{url=new URL(s?.verifier_url)}catch{throw err()}
 need(s.enabled===true&&email(s.owner_email)&&id(s.project,'pr_')&&id(s.auth_config,'ac_')&&safeUser(s.provider_user_id)&&url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash&&url.pathname==='/api/social-link/callback'&&url.href===s.verifier_url&&positive(now));
 if(verifier){const v=s.verifier,c=s.configEvidence;need(v?.source==='provider_project_readback'&&v.project===s.project&&v.url===s.verifier_url&&v.mode==='composio_deferred_oauth'&&v.enabled===true&&positive(v.observedAt)&&v.observedAt<=now&&v.observedAt>now-300);
  need(c?.source==='provider_auth_config_readback'&&c.project===s.project&&c.config===s.auth_config&&c.toolkit==='googledrive'&&c.name==='google_users'&&c.enabled===true&&c.scheme==='OAUTH2'&&positive(c.observedAt)&&c.observedAt<=now&&c.observedAt>now-300)}
}
export function managedEnrollmentConfig(env,verifier,configEvidence=null){
 const creds=driveProviderCredentials(env),owner_email=workflowOwnerEmail(env),secret=env.MANAGED_ENROLLMENT_SECRET,key=env.WORKFLOW_MANAGED_ENROLLMENT_API_KEY;
 need(env.WORKFLOW_MANAGED_ENROLLMENT_GATE_ENABLED==='true'&&env.WORKFLOW_MANAGED_EMAIL_ENROLLMENT_ENABLED==='true'&&creds?.dedicated&&owner_email&&env.WORKFLOW_MANAGED_ENROLLMENT_AUTH_CONFIG_ID===creds.config&&env.WORKFLOW_MANAGED_ENROLLMENT_USER_ID===creds.user);
 secureSecret(secret);need(secret!==env.WORKFLOW_AUTH_SECRET&&secret!==env.SOCIAL_OAUTH_STATE_SECRET&&typeof key==='string'&&key===key.trim()&&key.length>16&&key.length<=1000&&![creds.key,env.WORKFLOW_COMPOSIO_API_KEY,env.SERVER_DRIVE_COMPOSIO_API_KEY,env.WORKFLOW_DRIVE_WEBHOOK_SETUP_API_KEY,env.SOCIAL_COMPOSIO_API_KEY,env.MANAGED_OAUTH_SERVICES_API_KEY,env.COMPOSIO_API_KEY].includes(key));
 const scope={enabled:true,owner_email,project:env.WORKFLOW_MANAGED_ENROLLMENT_PROJECT_ID,auth_config:creds.config,provider_user_id:creds.user,verifier_url:env.SOCIAL_CALLBACK_VERIFIER_URL,verifier,configEvidence};
 scopeReady(scope,Math.floor(Date.now()/1000));need(new URL(scope.verifier_url).origin===env.WORKFLOW_ORIGIN&&[env.WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID,env.WORKFLOW_COMPOSIO_PROJECT_ID,env.SERVER_DRIVE_COMPOSIO_PROJECT_ID].every(p=>p===scope.project)&&![env.SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID,env.WORKFLOW_GMAIL_AUTH_CONFIG_ID,...Object.entries(env).filter(([k])=>/^SOCIAL_.*_AUTH_CONFIG_ID$/.test(k)).map(([,v])=>v)].includes(scope.auth_config));
 return {scope,secret,key,identityKey:creds.key};
}
const rootLive="EXISTS (SELECT 1 FROM portal_key_accounts a WHERE a.id=? AND a.revision=? AND a.owner_ref=? AND a.email=? AND a.status='approved' AND a.access='full')";
const ownerLive="EXISTS (SELECT 1 FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.id=? AND a.revision=? AND a.owner_ref=? AND a.email=? AND a.status='approved' AND a.access='full')";
const rootArgs=(r,s)=>[r.owner_id,r.owner_revision,r.owner_ref,s.owner_email];
const ownerArgs=(a,s,now,hash)=>[hash,now,a.id,a.revision,a.owner_ref,s.owner_email];
const ownerInput=({owner,ownerSessionHash,scope,secret,now})=>{scopeReady(scope,now);secureSecret(secret);need(owner?.status==='approved'&&owner.access==='full'&&shortId(owner.id)&&positive(owner.revision)&&hex(owner.owner_ref)&&owner.email===scope.owner_email&&hex(ownerSessionHash))};
const tokenHash=(secret,token)=>{secureSecret(secret);need(hex(token));return mac(secret,'managed-enrollment-invitation-v1',token)};
const sessHash=(secret,token)=>{secureSecret(secret);need(hex(token));return mac(secret,'managed-enrollment-restricted-session-v1',token)};
const codeHash=(secret,invite,challenge,code)=>mac(secret,'managed-enrollment-code-v1',JSON.stringify([invite,challenge,code]));
function inviteChecked(r,{scope,secret,now}){
 scopeReady(scope,now);secureSecret(secret);
 need(r&&hex(r.id)&&hex(r.token_hash)&&shortId(r.owner_id)&&positive(r.owner_revision)&&hex(r.owner_ref)&&email(r.email)&&r.email!==scope.owner_email&&eq(r,scope,scopes)&&positive(r.issued)&&r.issued<=now&&r.expires===r.issued+86400&&r.expires>now);return r;
}
const notMember="NOT EXISTS(SELECT 1 FROM portal_key_accounts a WHERE a.email=?) AND NOT EXISTS(SELECT 1 FROM portal_drive_enrollments e WHERE e.email=?) AND NOT EXISTS(SELECT 1 FROM portal_managed_enrollment_proofs p WHERE p.email=?)";
export async function cleanupManagedEnrollment(db,now){
 need(positive(now));
 await db.batch([
  db.prepare('DELETE FROM portal_managed_enrollment_otps WHERE invitation_id IN (SELECT invitation_id FROM portal_managed_enrollment_otps WHERE expires<=? LIMIT 100)').bind(now),
  db.prepare('DELETE FROM portal_managed_enrollment_invitations WHERE id IN (SELECT i.id FROM portal_managed_enrollment_invitations i LEFT JOIN portal_managed_enrollment_sessions s ON s.invitation_id=i.id WHERE i.expires<=? OR (i.phase<>\'open\' AND (s.id IS NULL OR s.expires<=?)) LIMIT 100)').bind(now,now),
  db.prepare('DELETE FROM portal_managed_enrollment_daily WHERE day<?').bind(Math.floor(now/86400)-2)
 ]);
}
export async function issueManagedEnrollmentInvitation(db,input){
 ownerInput(input);const {owner,ownerSessionHash,scope,secret,now,confirmed,recipientEmail}=input;
 need(confirmed===true&&email(recipientEmail)&&recipientEmail!==scope.owner_email);
 await cleanupManagedEnrollment(db,now);
 const token=rand(),r={id:rand(),token_hash:tokenHash(secret,token),owner_id:owner.id,owner_ref:owner.owner_ref,owner_revision:owner.revision,email:recipientEmail,...Object.fromEntries(scopes.map(k=>[k,scope[k]])),issued:now,expires:now+86400},day=Math.floor(now/86400);
 const results=await db.batch([
  db.prepare('INSERT INTO portal_managed_enrollment_invitations('+fixed.join(',')+') SELECT '+fixed.map(()=>'?').join(',')+' WHERE '+ownerLive+' AND '+notMember+' AND (SELECT COUNT(*) FROM portal_managed_enrollment_invitations)<20 AND NOT EXISTS (SELECT 1 FROM portal_managed_enrollment_daily WHERE day=? AND invites>=12) ON CONFLICT DO NOTHING').bind(...keyArgs(r),...ownerArgs(owner,scope,now,ownerSessionHash),recipientEmail,recipientEmail,recipientEmail,day),
  db.prepare('INSERT INTO portal_managed_enrollment_daily(day,invites) SELECT ?,1 WHERE EXISTS(SELECT 1 FROM portal_managed_enrollment_invitations WHERE id=?) ON CONFLICT(day) DO UPDATE SET invites=invites+1').bind(day,r.id)
 ]);
 need(results[0]?.meta?.changes===1&&results[1]?.meta?.changes===1);
 return {invitationId:r.id,invitationToken:token,email:recipientEmail,expires:r.expires};
}
export async function revokeManagedEnrollmentInvitation(db,input){
 ownerInput(input);const {owner,ownerSessionHash,scope,now,confirmed,invitationId}=input;need(confirmed===true&&hex(invitationId));
 const q=await db.prepare('DELETE FROM portal_managed_enrollment_invitations WHERE id=? AND owner_id=? AND '+ownerLive).bind(invitationId,owner.id,...ownerArgs(owner,scope,now,ownerSessionHash)).run();need(q?.meta?.changes===1);return true;
}
async function byToken(db,input){
 const {scope,secret,now,invitationToken}=input;scopeReady(scope,now);
 const r=await db.prepare('SELECT * FROM portal_managed_enrollment_invitations WHERE token_hash=? AND expires>?').bind(tokenHash(secret,invitationToken),now).first();inviteChecked(r,input);need(r.phase==='open'&&!!await db.prepare('SELECT 1 AS ok WHERE '+rootLive).bind(...rootArgs(r,scope)).first());return r;
}
export async function reserveManagedEnrollmentOtp(db,input){
 const {scope,secret,now}=input;const r=await byToken(db,input),challengeId=rand(),code=numCode();
 // No resend while an existing sending/sent code is fresh. Unknown delivery
 // stays sending until expiry; maximum three codes for the invitation.
 const result=await db.batch([
  db.prepare('DELETE FROM portal_managed_enrollment_otps WHERE invitation_id=? AND expires<=?').bind(r.id,now),
  db.prepare("INSERT INTO portal_managed_enrollment_otps(invitation_id,challenge_id,code_hash,issued,expires,status) SELECT ?,?,?,?,?,'sending' WHERE EXISTS(SELECT 1 FROM portal_managed_enrollment_invitations WHERE "+where+" AND phase='open' AND sends<3 AND expires>?) AND "+rootLive+" AND "+notMember+" ON CONFLICT DO NOTHING").bind(r.id,challengeId,codeHash(secret,r.id,challengeId,code),now,now+600,...keyArgs(r),now,...rootArgs(r,scope),r.email,r.email,r.email),
  db.prepare("UPDATE portal_managed_enrollment_invitations SET sends=sends+1 WHERE id=? AND phase='open' AND EXISTS(SELECT 1 FROM portal_managed_enrollment_otps WHERE invitation_id=? AND challenge_id=?)").bind(r.id,r.id,challengeId)
 ]);
 need(result[1]?.meta?.changes===1&&result[2]?.meta?.changes===1);
 // Trusted sender ONLY: do not serialize code/email server return to browser.
 return {invitationId:r.id,challengeId,email:r.email,code,expires:now+600};
}
export async function markManagedEnrollmentOtpSent(db,input){
 const {scope,now,invitationId,challengeId,deliveryAcknowledged}=input;scopeReady(scope,now);need(deliveryAcknowledged===true&&hex(invitationId)&&hex(challengeId));
 const r=await db.prepare('SELECT * FROM portal_managed_enrollment_invitations WHERE id=?').bind(invitationId).first();inviteChecked(r,input);need(r.phase==='open');
 const q=await db.prepare("UPDATE portal_managed_enrollment_otps SET status='sent' WHERE invitation_id=? AND challenge_id=? AND status='sending' AND expires>? AND "+rootLive).bind(r.id,challengeId,now,...rootArgs(r,scope)).run();need(q?.meta?.changes===1);return true;
}
export async function verifyManagedEnrollmentOtp(db,input){
 const {scope,secret,now,challengeId,code}=input;need(hex(challengeId)&&typeof code==='string'&&/^\d{6}$/.test(code));
 const r=await byToken(db,input),sessionToken=rand(),sessionId=sessHash(secret,sessionToken);
 const result=await db.batch([
  db.prepare("INSERT INTO portal_managed_enrollment_sessions(id,invitation_id,issued,expires) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM portal_managed_enrollment_invitations WHERE "+where+" AND phase='open' AND expires>?) AND EXISTS(SELECT 1 FROM portal_managed_enrollment_otps WHERE invitation_id=? AND challenge_id=? AND status='sent' AND expires>? AND attempts<5 AND code_hash=?) AND "+rootLive+" AND "+notMember+" ON CONFLICT DO NOTHING").bind(sessionId,r.id,now,now+900,...keyArgs(r),now,r.id,challengeId,now,codeHash(secret,r.id,challengeId,code),...rootArgs(r,scope),r.email,r.email,r.email),
  db.prepare("UPDATE portal_managed_enrollment_invitations SET phase='verified',otp_verified_at=? WHERE id=? AND phase='open' AND EXISTS(SELECT 1 FROM portal_managed_enrollment_sessions WHERE id=? AND invitation_id=?)").bind(now,r.id,sessionId,r.id),
  db.prepare("DELETE FROM portal_managed_enrollment_otps WHERE invitation_id=? AND challenge_id=? AND EXISTS(SELECT 1 FROM portal_managed_enrollment_sessions WHERE id=? AND invitation_id=?)").bind(r.id,challengeId,sessionId,r.id),
  db.prepare("UPDATE portal_managed_enrollment_otps SET attempts=attempts+1 WHERE invitation_id=? AND challenge_id=? AND status='sent' AND expires>? AND attempts<5 AND NOT EXISTS(SELECT 1 FROM portal_managed_enrollment_sessions WHERE id=?)").bind(r.id,challengeId,now,sessionId)
 ]);
 need(result[0]?.meta?.changes===1&&result[1]?.meta?.changes===1&&result[2]?.meta?.changes===1);
 // Never insert or return a portal_key_sessions token.
 return {enrollmentSessionToken:sessionToken,expires:now+900};
}
const restrictedLive="EXISTS(SELECT 1 FROM portal_managed_enrollment_sessions s WHERE s.id=? AND s.invitation_id=? AND s.expires>?)";
const restrictedArgs=(input,r)=>[sessHash(input.secret,input.enrollmentSessionToken),r.id,input.now];
export async function readManagedEnrollmentSession(db,input){
 const {scope,secret,now,enrollmentSessionToken}=input;scopeReady(scope,now);const hash=sessHash(secret,enrollmentSessionToken);
 const r=await db.prepare('SELECT i.* FROM portal_managed_enrollment_invitations i JOIN portal_managed_enrollment_sessions s ON s.invitation_id=i.id WHERE s.id=? AND s.expires>? AND i.expires>?').bind(hash,now,now).first();
 inviteChecked(r,input);need(r.phase!=='open'&&positive(r.otp_verified_at)&&r.otp_verified_at<=now&&!!await db.prepare('SELECT 1 AS ok WHERE '+rootLive).bind(...rootArgs(r,scope)).first());return r;
}
export async function reserveManagedEnrollmentLink(db,input){
 const {scope,now}=input;scopeReady(scope,now,true);const r=await readManagedEnrollmentSession(db,input);need(r.phase==='verified');
 const q=await db.prepare("UPDATE portal_managed_enrollment_invitations SET phase='link_reserved' WHERE "+where+" AND phase='verified' AND expires>? AND "+rootLive+" AND "+restrictedLive).bind(...keyArgs(r),now,...rootArgs(r,scope),...restrictedArgs(input,r)).run();need(q?.meta?.changes===1);
 return {...r,phase:'link_reserved'};
}
export async function finishManagedEnrollmentLink(db,input){
 const {scope,now,reservation,connection}=input;scopeReady(scope,now,true);need(id(connection,'ca_'));const r=await readManagedEnrollmentSession(db,input);need(r.phase==='link_reserved'&&eq(r,reservation,fixed));
 const q=await db.prepare("UPDATE portal_managed_enrollment_invitations SET phase='linked',connection=? WHERE "+where+" AND phase='link_reserved' AND expires>? AND "+rootLive+" AND "+restrictedLive).bind(connection,...keyArgs(r),now,...rootArgs(r,scope),...restrictedArgs(input,r)).run();need(q?.meta?.changes===1);return {...r,phase:'linked',connection};
}
export async function claimManagedEnrollmentCallback(db,input){
 const {scope,now,sessionUriHash}=input;scopeReady(scope,now,true);need(hex(sessionUriHash));const r=await readManagedEnrollmentSession(db,input);need(r.phase==='linked'&&id(r.connection,'ca_'));
 const guard=where+" AND phase='linked' AND connection=? AND expires>? AND "+rootLive+" AND "+restrictedLive, args=[...keyArgs(r),r.connection,now,...rootArgs(r,scope),...restrictedArgs(input,r)];
 const result=await db.batch([
  db.prepare('INSERT INTO portal_social_oauth_callback_claims(uri_hash,runtime_id,claimed) SELECT ?,id,? FROM portal_managed_enrollment_invitations WHERE '+guard+' ON CONFLICT DO NOTHING').bind(sessionUriHash,now,...args),
  db.prepare("UPDATE portal_managed_enrollment_invitations SET phase='callback_claimed',callback_claim_hash=? WHERE "+guard+" AND EXISTS(SELECT 1 FROM portal_social_oauth_callback_claims c WHERE c.uri_hash=? AND c.runtime_id=portal_managed_enrollment_invitations.id AND c.claimed=?)").bind(sessionUriHash,...args,sessionUriHash,now)
 ]);
 need(result[0]?.meta?.changes===1&&result[1]?.meta?.changes===1);return {...r,phase:'callback_claimed',callback_claim_hash:sessionUriHash};
}
export async function recordManagedEnrollmentCallback(db,input){
 const {scope,now,claim,completion}=input;scopeReady(scope,now,true);const r=await readManagedEnrollmentSession(db,input);
 need(r.phase==='callback_claimed'&&eq(r,claim,[...fixed,'connection','callback_claim_hash'])&&completion?.source==='composio_complete_auth'&&completion.httpStatus===200&&completion.project===r.project&&completion.userId===r.provider_user_id&&completion.response?.connected_account_id===r.connection&&completion.response?.toolkit_slug==='googledrive'&&completion.sessionUriHash===r.callback_claim_hash);
 const q=await db.prepare("UPDATE portal_managed_enrollment_invitations SET phase='callback_verified',callback_verified_at=? WHERE "+where+" AND phase='callback_claimed' AND connection=? AND callback_claim_hash=? AND expires>? AND "+rootLive+" AND "+restrictedLive+" AND EXISTS(SELECT 1 FROM portal_social_oauth_callback_claims c WHERE c.uri_hash=? AND c.runtime_id=portal_managed_enrollment_invitations.id)").bind(now,...keyArgs(r),r.connection,r.callback_claim_hash,now,...rootArgs(r,scope),...restrictedArgs(input,r),r.callback_claim_hash).run();
 need(q?.meta?.changes===1);return {...r,phase:'callback_verified',callback_verified_at:now};
}
export async function finishManagedEnrollmentProof(db,input){
 const {scope,now,account,identity}=input;scopeReady(scope,now,true);const r=await readManagedEnrollmentSession(db,input);
 // Exact account + independent Google Drive About read. Both inputs must be
 // obtained server-side against the same provider connection, not browser.
 const projects=[account?.project_id,account?.auth_config?.project_id],types=[account?.account_type,account?.experimental?.account_type];
 need(r.phase==='callback_verified'&&id(r.connection,'ca_')&&account?.id===r.connection&&account.user_id===r.provider_user_id&&account.auth_config?.id===r.auth_config&&account.auth_config.is_disabled===false&&account.auth_config.auth_scheme==='OAUTH2'&&account.toolkit?.slug==='googledrive'&&String(account.status).toLowerCase()==='active'&&account.is_disabled===false&&projects.some(x=>x===r.project)&&projects.every(x=>x===undefined||x===r.project)&&types.some(x=>x==='PRIVATE')&&types.every(x=>x===undefined||x==='PRIVATE'));
 need(identity?.source==='google_drive_about'&&identity.authorized===true&&identity.connection===r.connection&&typeof identity.email==='string'&&normalizeEmail(identity.email)===r.email&&typeof account.word_id==='string'&&/^googledrive_[A-Za-z0-9_-]{1,128}$/.test(account.word_id)&&identity.profile===account.word_id);
 const target=await sha('workflow-drive-connection:v1:'+r.connection),p=[r.id,r.owner_id,r.owner_ref,r.owner_revision,r.email,r.project,r.auth_config,r.provider_user_id,identity.profile,target,r.otp_verified_at,r.callback_verified_at,now];
 const result=await db.batch([
  db.prepare('INSERT INTO portal_managed_enrollment_proofs(invitation_id,owner_id,owner_ref,owner_revision,email,project,auth_config,provider_user_id,provider_profile,connection_hash,otp_verified_at,callback_verified_at,created) SELECT '+p.map(()=>'?').join(',')+' WHERE EXISTS(SELECT 1 FROM portal_managed_enrollment_invitations WHERE '+where+" AND phase='callback_verified' AND connection=? AND callback_claim_hash=? AND callback_verified_at=? AND expires>?) AND "+rootLive+" AND "+restrictedLive+" AND "+notMember+' ON CONFLICT DO NOTHING').bind(...p,...keyArgs(r),r.connection,r.callback_claim_hash,r.callback_verified_at,now,...rootArgs(r,scope),...restrictedArgs(input,r),r.email,r.email,r.email),
  db.prepare('DELETE FROM portal_managed_enrollment_invitations WHERE id=? AND EXISTS(SELECT 1 FROM portal_managed_enrollment_proofs WHERE invitation_id=? AND connection_hash=?)').bind(r.id,r.id,target)
 ]);
 need(result[0]?.meta?.changes===1&&result[1]?.meta?.changes===1);return {status:'awaiting_membership',target,email:r.email};
}
