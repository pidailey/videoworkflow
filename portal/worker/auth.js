import {normalizeUptimeMonitor} from './uptime-monitor.js';
import {projectVisualQuality} from './visual-quality-projection.js';
import {randomToken,sixDigitCode,validToken,safeEqual,secretReady,mac,normalizeEmail} from './crypto.js';
import {createHash} from 'node:crypto';
import {mailReady,sendCode} from './mail.js';
import {dedicatedDriveConfigurationValid} from './drive-provider-config.js';
import {workflowOwnerEmail} from './portal-user-admin.js';
import {recordAuthenticationNotice,recoverAuthenticationNotices} from './auth-notices.js';
const COOKIE='__Host-pidailey_workflow';

const LEGACY_SCHEME='pbkdf2-sha256-600000-v1',V2_SCHEME='sha256-token-v2';
export const TTL=7*86400;
const CODE_TTL=600, RESOLVE_TTL=120, AUTH_ATTEMPTS=10;
const headers={'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
export const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{...headers,...extra}});
const invalid=()=>json({error:'The code is invalid or expired. Reload the page to request a new code.'},400);
const limited=()=>json({error:'Too many attempts. Try again later.'},429,{'retry-after':'600'});
const unavailable=()=>json({error:'Workflow authentication is temporarily unavailable.'},503);
const now=()=>Math.floor(Date.now()/1000);
export const cookie=(t,age=TTL)=>COOKIE+'='+t+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age;
export function readCookie(req){let list=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));if(list.length!==1)return null;const t=list[0].slice(COOKIE.length+1);return validToken(t)?t:null}
function validOrigin(req,env){return new URL(req.url).origin===env.WORKFLOW_ORIGIN&&req.headers.get('origin')===env.WORKFLOW_ORIGIN}
async function body(req,keys){
 if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||Number(req.headers.get('content-length')||0)>4096)return null;
 const stream=req.body?.getReader();if(!stream)return null;let size=0,parts=[];
 while(true){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;if(size>4096){await stream.cancel();return null}parts.push(value)}
 try{const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));return data&&typeof data==='object'&&!Array.isArray(data)&&Object.keys(data).sort().join(',')===keys?data:null}catch{return null}
}
export async function limit(db,bucket,seconds,max,t){
 const window=Math.floor(t/seconds)*seconds;
 const r=await db.prepare('INSERT INTO portal_key_limits(bucket,window,count) VALUES(?,?,1) ON CONFLICT(bucket,window) DO UPDATE SET count=count+1 WHERE count<?').bind(bucket,window,max).run();return r.meta?.changes===1;
}
// All well-formed challenge tokens, including synthetic and expired tokens,
// share this opaque per-token guard. Anchor the window to its first attempt
// so a live ten-minute OTP cannot gain a fresh quota at a clock boundary.
async function limitChallenge(db,id,t){
 const bucket='verify-challenge:'+id;
 const r=await db.prepare('INSERT INTO portal_key_limits(bucket,window,count) VALUES(?,COALESCE((SELECT MAX(window) FROM portal_key_limits WHERE bucket=? AND window>?),?),1) ON CONFLICT(bucket,window) DO UPDATE SET count=count+1 WHERE count<?').bind(bucket,bucket,t-CODE_TTL,t,AUTH_ATTEMPTS).run();
 return r.meta?.changes===1;
}
export function addr(req){return (req.headers.get('CF-Connecting-IP')||'unknown').slice(0,80)}
const resolutionHash=(env,id)=>mac(env.WORKFLOW_AUTH_SECRET,'key-resolution',id);
const challengeHash=(env,id)=>mac(env.WORKFLOW_AUTH_SECRET,'key-challenge',id);
const otpHash=(env,id,code)=>mac(env.WORKFLOW_AUTH_SECRET,'key-otp',id+':'+code);
// Separate HMAC domains prevent the new email challenge from authenticating via the legacy key-proof endpoint, or vice versa. No schema or session identity changes.
const emailChallengeHash=(env,id)=>mac(env.WORKFLOW_AUTH_SECRET,'email-challenge',id);
const emailOtpHash=(env,id,code)=>mac(env.WORKFLOW_AUTH_SECRET,'email-otp',id+':'+code);
export const sessionHash=(env,id)=>mac(env.WORKFLOW_AUTH_SECRET,'session',id);
const invalidKey=()=>json({error:'Invalid or expired auth token.'},401);
const roles={none:0,read_only:1,full:2};
const grantValid=g=>g&&typeof g.profile==='string'&&/^googledrive_[A-Za-z0-9_-]{1,128}$/.test(g.profile)&&typeof g.email==='string'&&normalizeEmail(g.email)===g.email&&typeof g.keyCreated==='string'&&g.keyCreated.length>0&&g.keyCreated.length<=100&&Object.hasOwn(roles,g.access)&&typeof g.ownerRef==='string'&&/^[a-f0-9]{64}$/.test(g.ownerRef);
const binding=x=>({profile:x.drive_profile,email:x.email,keyCreated:x.key_created});
const sameBinding=(row,g)=>grantValid(g)&&row.drive_profile===g.profile&&row.email===g.email&&row.key_created===g.keyCreated&&row.owner_ref===g.ownerRef;
export function portalReady(env){return !!env.WORKFLOW_DB&&secretReady(env.WORKFLOW_AUTH_SECRET)&&typeof env.WORKFLOW_ORIGIN==='string'&&/^https:\/\/[a-z0-9.-]+$/.test(env.WORKFLOW_ORIGIN)}
const baseAuthReady=env=>portalReady(env)&&mailReady(env)&&dedicatedDriveConfigurationValid(env)&&!!workflowOwnerEmail(env)&&env.WORKFLOW_EMAIL_AUTH_ENABLED==='true'&&typeof env.CONSOLE_SHARED?.workflowKeyGrant==='function'&&typeof env.CONSOLE_SHARED?.workflowKeyRebind==='function';
export function authTokenReady(env){return baseAuthReady(env)&&env.WORKFLOW_LEGACY_KEY_AUTH_ENABLED!=='false'&&typeof env.CONSOLE_SHARED?.resolveWorkflowKey==='function'&&typeof env.CONSOLE_SHARED?.verifyWorkflowKey==='function'}
export function emailCodeReady(env){return baseAuthReady(env)&&typeof env.CONSOLE_SHARED?.workflowEmailGrant==='function'}
const unavailableAccount=()=>json({error:'Account is not available.'},401);
async function currentEmailGrant(env,row){
 try{const g=await env.CONSOLE_SHARED.workflowEmailGrant(row.email);return sameBinding(row,g)?g:null}catch{return null}
}
async function currentKeyGrant(env,row){
 try{
  const g=await env.CONSOLE_SHARED?.workflowKeyGrant(binding(row));
  return sameBinding(row,g)?g:null;
 }catch{return null}
}
export async function currentAccount(req,env){
 if(!portalReady(env))return null;const t=readCookie(req);if(!t)return null;
 const sid=sessionHash(env,t),db=env.WORKFLOW_DB;
 const a=await db.prepare("SELECT a.id,a.email,a.drive_profile,a.owner_ref,a.status,a.access,a.revision,s.key_created FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.status IN ('pending','approved')").bind(sid,now()).first();
 if(!a)return null;
 const grant=await currentKeyGrant(env,a);if(!grant)return null;
 // The Console grant lookup crosses a service/D1 boundary. A successful
 // reply cannot revive a locally logged-out, expired, rebound or revoked
 // session, or authorize an obsolete local account revision/role. Keep the
 // final fence local and indexed; never repeat the provider/service lookup.
 const live=await db.prepare("SELECT 1 AS present FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND s.key_created=? AND a.id=? AND a.email=? AND a.drive_profile=? AND a.owner_ref=? AND a.status=? AND a.access=? AND a.revision=?").bind(sid,now(),a.key_created,a.id,a.email,a.drive_profile,a.owner_ref,a.status,a.access,a.revision).first();
 if(live?.present!==1)return null;
 // A portal grant cannot outrank the live Drive role; no key generation or
 // private source identity is projected into public workspace/UK responses.
 return {...a,access:a.status==='approved'&&Object.hasOwn(roles,a.access)?(roles[a.access]<=roles[grant.access]?a.access:grant.access):'none'};
}
// User-facing "Authenticate" performs this lookup and the following proof
// internally. The existing key is random and registered; only the checksum
// selector reaches the Console RPC, never the file contents or a key list.
// Neither a checksum match nor a salt response authenticates the caller.
export async function resolveKey(req,env){
 if(!authTokenReady(env))return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);
 const b=await body(req,'filename,key'),key=typeof b?.key==='string'&&/^[A-Za-z0-9_-]{43}(?:\r?\n)?$/.test(b.key)?b.key.slice(0,43):null;
 if(b?.filename!=='auth.subhajitkey'||!validToken(key))return invalidKey();
 const db=env.WORKFLOW_DB,t=now(),ip=mac(env.WORKFLOW_AUTH_SECRET,'ip',addr(req)),keyBucket=mac(env.WORKFLOW_AUTH_SECRET,'key-selector',key);
 if(!await limit(db,'key-resolve-ip:'+ip,600,AUTH_ATTEMPTS,t)||!await limit(db,'key-resolve-token:'+keyBucket,600,AUTH_ATTEMPTS,t)||!await limit(db,'key-resolve-global',600,60,t))return limited();
 // The download provider may append a single LF (44 bytes) or CRLF
 // (45 bytes) to the 43-character file. Only canonical token material
 // participates in the existing verifier; offer exact checksum variants
 // for private registered metadata selection without forwarding the key.
 const checksum=(algorithm,suffix='')=>createHash(algorithm).update(key+suffix).digest('hex');
 const checks={sha:checksum('sha256'),md5:checksum('md5'),shaLF:checksum('sha256','\n'),md5LF:checksum('md5','\n'),shaCRLF:checksum('sha256','\r\n'),md5CRLF:checksum('md5','\r\n')};
 let r;try{r=await env.CONSOLE_SHARED.resolveWorkflowKey(checks)}catch{return unavailable()}
 if(r?.status==='unavailable')return unavailable();
 if(r?.status!=='matched'||!grantValid(r)||typeof r.salt!=='string'||!/^[a-f0-9]{64}$/.test(r.salt))return invalidKey();
 const scheme=r.scheme===undefined?LEGACY_SCHEME:r.scheme;
 if(![LEGACY_SCHEME,V2_SCHEME].includes(scheme))return invalidKey();
 const challenge=randomToken(),id=resolutionHash(env,challenge);
 await db.prepare('INSERT INTO portal_key_resolutions(id,drive_profile,email,owner_ref,key_created,expires,created) VALUES(?,?,?,?,?,?,?)').bind(id,r.profile,r.email,r.ownerRef,r.keyCreated,t+RESOLVE_TTL,t).run();
 return json({ok:true,challenge,salt:r.salt,scheme,expiresIn:RESOLVE_TTL});
}
// No account or grant is resurrected merely because an address appears in
// the new roster. A moved provider alias must have the same registered owner
// root digest, and Console must independently prove the prior registration moved.
async function accountForGrant(env,g){
 const db=env.WORKFLOW_DB,account=await db.prepare('SELECT id,email,drive_profile,owner_ref,status FROM portal_key_accounts WHERE owner_ref=?').bind(g.ownerRef).first();
 const conflict=await db.prepare('SELECT 1 AS found FROM portal_key_accounts WHERE owner_ref<>? AND (email=? OR drive_profile=?)').bind(g.ownerRef,g.email,g.profile).first();
 if(conflict||account&&(account.email!==g.email||account.status==='revoked'))return {allowed:false};
 const enrollment=account?null:await db.prepare("SELECT id,status,access,revision FROM portal_drive_enrollments WHERE email=? AND status!='registered'").bind(g.email).first();
 if(enrollment?.status==='revoked')return {allowed:false};
 if(account&&account.drive_profile!==g.profile){
  try{if(await env.CONSOLE_SHARED.workflowKeyRebind({profile:g.profile,email:g.email,keyCreated:g.keyCreated},account.drive_profile,g.ownerRef)!==true)return {allowed:false}}catch{return {allowed:false}}
  return {allowed:true,account,enrollment,rebindFrom:account.drive_profile};
 }
 return {allowed:true,account,enrollment,rebindFrom:null};
}
export async function begin(req,env,ctx,send=sendCode){
 if(!authTokenReady(env))return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);
 const b=await body(req,'challenge,proof');if(!validToken(b?.challenge)||!validToken(b?.proof))return invalidKey();
 const db=env.WORKFLOW_DB,t=now(),ip=mac(env.WORKFLOW_AUTH_SECRET,'ip',addr(req)),id=resolutionHash(env,b.challenge);
 if(!await limit(db,'key-proof-ip:'+ip,600,AUTH_ATTEMPTS,t)||!await limit(db,'key-proof-resolution:'+id,600,5,t))return limited();
 const row=await db.prepare('SELECT drive_profile,email,owner_ref,key_created,expires,consumed_nonce FROM portal_key_resolutions WHERE id=?').bind(id).first();
 if(!row||row.consumed_nonce||row.expires<=t)return invalidKey();
 let grant;try{grant=await env.CONSOLE_SHARED.verifyWorkflowKey(binding(row),b.proof)}catch{return unavailable()}
 if(!sameBinding(row,grant))return invalidKey();
 const found=await accountForGrant(env,grant);if(!found.allowed)return invalidKey();const account=found.account;
 const emailBucket=mac(env.WORKFLOW_AUTH_SECRET,'email',grant.email);
 if(!await limit(db,'start-ip:'+ip,600,AUTH_ATTEMPTS,t)||!await limit(db,'start-email:'+emailBucket,900,AUTH_ATTEMPTS,t))return limited();
 const challenge=randomToken(),otpId=challengeHash(env,challenge),nonce=randomToken(16),code=sixDigitCode(),accountId=account?.id||found.enrollment?.id||randomToken(16);
 // One resolution admits at most one OTP. The resolution and OTP row are
 // claimed atomically; competing proof requests never dispatch a second code.
 // The consumed resolution is removed in the same transaction as OTP issue.
 const issued=await db.batch([
  db.prepare('UPDATE portal_key_resolutions SET consumed_nonce=? WHERE id=? AND consumed_nonce IS NULL AND expires>?').bind(nonce,id,t),
  db.prepare("INSERT INTO portal_key_challenges(id,account_id,email,drive_profile,owner_ref,key_created,code_hash,status,expires,created) SELECT ?,?,email,drive_profile,owner_ref,key_created,?,'sending',?,? FROM portal_key_resolutions WHERE id=? AND consumed_nonce=?").bind(otpId,accountId,otpHash(env,otpId,code),t+CODE_TTL,t,id,nonce),
  db.prepare('DELETE FROM portal_key_resolutions WHERE id=? AND consumed_nonce=?').bind(id,nonce)
 ]);
 if(issued[0]?.meta?.changes!==1||issued[1]?.meta?.changes!==1)return invalidKey();
 // Only a verified key proof may spend email quota. Acknowledged delivery
 // is required before the UI claims which exact account actually received it.
 try{
  if(!await limit(db,'global-mail',86400,30,t)){await db.prepare("DELETE FROM portal_key_challenges WHERE id=? AND status='sending'").bind(otpId).run();return limited()}
  if(!await currentKeyGrant(env,row)||!(await accountForGrant(env,grant)).allowed)throw Error('Key grant changed');
  if(await send(env,grant.email,code,'login')!==true)throw Error('Delivery acknowledgement missing');
  if(!await currentKeyGrant(env,row)||!(await accountForGrant(env,grant)).allowed)throw Error('Key grant changed');
  const sent=await db.prepare("UPDATE portal_key_challenges SET status='sent' WHERE id=? AND status='sending' AND expires>?").bind(otpId,now()).run();
  if(sent.meta?.changes!==1)throw Error('OTP expired before delivery acknowledgement');
 }catch{
  await db.prepare("DELETE FROM portal_key_challenges WHERE id=? AND status='sending'").bind(otpId).run();
  return unavailable();
 }
 return json({ok:true,challenge,email:grant.email,expiresIn:Math.max(1,t+CODE_TTL-now())},202);
}
// Existing account and role mapping remains authoritative. Email lookup alone
// grants nothing; only a one-use, acknowledged verification code can issue a session.
export async function beginEmail(req,env,ctx,send=sendCode){
 if(!emailCodeReady(env))return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);
 const b=await body(req,'email'),email=normalizeEmail(b?.email);if(!email)return unavailableAccount();
 const db=env.WORKFLOW_DB,t=now(),ip=mac(env.WORKFLOW_AUTH_SECRET,'ip',addr(req)),emailBucket=mac(env.WORKFLOW_AUTH_SECRET,'email',email);
 // Charge before roster lookup (including unknown addresses); shared start/mail limits prevent protocol hopping.
 // Check IP first to prevent one caller exhausting global quota; then cap global work before allocating arbitrary email bucket rows.
 if(!await limit(db,'start-ip:'+ip,600,AUTH_ATTEMPTS,t)||!await limit(db,'email-lookup-global',600,60,t)||!await limit(db,'start-email:'+emailBucket,900,AUTH_ATTEMPTS,t))return limited();
 let g;try{g=await env.CONSOLE_SHARED.workflowEmailGrant(email)}catch{return unavailable()}
 // A missed provider activation may leave an otherwise eligible account unregistered.
 // Recovery is a private, bounded, exact-email Console operation, never authority
 // on its own. Do not ask it to recover an invalid or mismatched grant.
 if(g==null&&typeof env.CONSOLE_SHARED.recoverWorkflowEmailGrant==='function'){
  try{
   const revoked=await db.prepare("SELECT 1 AS denied FROM portal_key_accounts WHERE email=? AND status='revoked' UNION ALL SELECT 1 FROM portal_drive_enrollments WHERE email=? AND status='revoked' LIMIT 1").bind(email,email).first();
   if(revoked||!await limit(db,'email-recover-ip:'+ip,300,3,t)||!await limit(db,'email-recover-global',60,3,t)||!await limit(db,'email-recover-email:'+emailBucket,300,2,t))return unavailableAccount();
   const recovered=await env.CONSOLE_SHARED.recoverWorkflowEmailGrant(email);
   if(!grantValid(recovered)||recovered.email!==email)return unavailableAccount();
   g=await env.CONSOLE_SHARED.workflowEmailGrant(email);
   if(!sameBinding({drive_profile:recovered.profile,email:recovered.email,key_created:recovered.keyCreated,owner_ref:recovered.ownerRef},g))return unavailableAccount();
  }catch{return unavailableAccount()}
 }
 if(!grantValid(g)||g.email!==email)return unavailableAccount();
 const found=await accountForGrant(env,g);if(!found.allowed)return unavailableAccount();
 const row={drive_profile:g.profile,email:g.email,key_created:g.keyCreated,owner_ref:g.ownerRef};
 if(!await limit(db,'global-mail',86400,30,t))return limited();
 const challenge=randomToken(),id=emailChallengeHash(env,challenge),code=sixDigitCode(),accountId=found.account?.id||found.enrollment?.id||randomToken(16);
 const issued=await db.prepare("INSERT INTO portal_key_challenges(id,account_id,email,drive_profile,owner_ref,key_created,code_hash,status,expires,created) VALUES(?,?,?,?,?,?,?,'sending',?,?)").bind(id,accountId,g.email,g.profile,g.ownerRef,g.keyCreated,emailOtpHash(env,id,code),t+CODE_TTL,t).run();
 if(issued.meta?.changes!==1)return unavailable();
 try{
  if(!await currentEmailGrant(env,row)||!(await accountForGrant(env,g)).allowed)throw Error('Email grant changed');
  if(await send(env,g.email,code,'login')!==true)throw Error('Delivery acknowledgement missing');
  if(!await currentEmailGrant(env,row)||!(await accountForGrant(env,g)).allowed)throw Error('Email grant changed');
  const sent=await db.prepare("UPDATE portal_key_challenges SET status='sent' WHERE id=? AND status='sending' AND expires>?").bind(id,now()).run();
  if(sent.meta?.changes!==1)throw Error('OTP expired before delivery acknowledgement');
 }catch{await db.prepare("DELETE FROM portal_key_challenges WHERE id=? AND status='sending'").bind(id).run();return unavailable()}
 return json({ok:true,challenge,email:g.email,expiresIn:Math.max(1,t+CODE_TTL-now())},202);
}
export const verify=(req,env,ctx)=>verifyCode(req,env,ctx,false);
export const verifyEmail=(req,env,ctx)=>verifyCode(req,env,ctx,true);
async function verifyCode(req,env,ctx,emailMode){
 if(!(emailMode?emailCodeReady(env):authTokenReady(env)))return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);
 const b=await body(req,'challenge,code');if(!validToken(b?.challenge)||typeof b?.code!=='string'||!/^\d{6}$/.test(b.code))return invalid();
 const t=now(),db=env.WORKFLOW_DB,ip=mac(env.WORKFLOW_AUTH_SECRET,'ip',addr(req));if(!await limit(db,'verify-ip:'+ip,600,30,t))return limited();
 const id=(emailMode?emailChallengeHash:challengeHash)(env,b.challenge);if(!await limitChallenge(db,id,t))return limited();
 const row=await db.prepare('SELECT account_id,email,drive_profile,owner_ref,key_created,code_hash,status,attempts,consumed_nonce,expires FROM portal_key_challenges WHERE id=?').bind(id).first();
 if(!row||row.status!=='sent'||row.attempts>=AUTH_ATTEMPTS||row.consumed_nonce||row.expires<=t)return invalid();
 const supplied=(emailMode?emailOtpHash:otpHash)(env,id,b.code);
 if(!safeEqual(supplied,row.code_hash)){await db.batch([db.prepare("UPDATE portal_key_challenges SET attempts=attempts+1 WHERE id=? AND status='sent' AND consumed_nonce IS NULL AND attempts<? AND expires>?").bind(id,AUTH_ATTEMPTS,t),db.prepare('DELETE FROM portal_key_challenges WHERE id=? AND attempts>=?').bind(id,AUTH_ATTEMPTS)]);return invalid()}
 const checkGrant=emailMode?currentEmailGrant:currentKeyGrant;
 const g=await checkGrant(env,row);if(!g)return invalid();
 const found=await accountForGrant(env,g);if(!found.allowed)return invalid();
 const nonce=randomToken(16),session=randomToken(),sid=sessionHash(env,session);
 const enrollment=found.enrollment,accountId=found.account?.id||enrollment?.id||row.account_id;
 const initialStatus=g.email===workflowOwnerEmail(env)||enrollment?.status==='accepted'?'approved':'pending';
 const initialAccess=g.email===workflowOwnerEmail(env)?g.access:enrollment?.status==='accepted'?enrollment.access:'none';
 // Grant and account checks await private services. Re-read the clock before
 // consuming the code so a check that crosses its expiry cannot authenticate.
 const commitAt=now();if(row.expires<=commitAt)return invalid();
 // Fresh identities originate only after the exact registered Drive grant
 // and verified email code; no credential or legacy grant is migrated.
 // Remove the consumed challenge once the one-use session transaction completes.
 const result=await db.batch([
  db.prepare("UPDATE portal_key_challenges SET consumed_nonce=? WHERE id=? AND status='sent' AND code_hash=? AND expires>? AND attempts<? AND consumed_nonce IS NULL").bind(nonce,id,supplied,commitAt,AUTH_ATTEMPTS),
  db.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) SELECT ?,c.email,c.drive_profile,c.owner_ref,?,?,1,?,? FROM portal_key_challenges c WHERE c.id=? AND c.consumed_nonce=? AND (NOT EXISTS(SELECT 1 FROM portal_drive_enrollments e WHERE e.email=c.email AND e.status!='registered') OR EXISTS(SELECT 1 FROM portal_drive_enrollments e WHERE e.email=c.email AND e.id=? AND e.revision=? AND e.status IN ('pending','accepted'))) ON CONFLICT DO NOTHING").bind(accountId,initialStatus,initialAccess,commitAt,commitAt,id,nonce,enrollment?.id??null,enrollment?.revision??null),
  // On verified root-preserving alias move, invalidate every previous
  // alias session in the same transaction before rebinding stable identity.
  db.prepare("DELETE FROM portal_key_sessions WHERE account_id IN (SELECT id FROM portal_key_accounts WHERE owner_ref=? AND email=? AND drive_profile=? AND status IN ('pending','approved')) AND EXISTS(SELECT 1 FROM portal_key_challenges WHERE id=? AND consumed_nonce=?)").bind(g.ownerRef,g.email,found.rebindFrom,id,nonce),
  db.prepare("UPDATE portal_key_accounts SET drive_profile=?,revision=revision+1,updated=? WHERE owner_ref=? AND email=? AND drive_profile=? AND status IN ('pending','approved') AND EXISTS(SELECT 1 FROM portal_key_challenges WHERE id=? AND consumed_nonce=?)").bind(g.profile,commitAt,g.ownerRef,g.email,found.rebindFrom,id,nonce),
  db.prepare("INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) SELECT ?,a.id,c.key_created,?,? FROM portal_key_challenges c JOIN portal_key_accounts a ON a.drive_profile=c.drive_profile AND a.owner_ref=c.owner_ref AND a.email=c.email WHERE c.id=? AND c.consumed_nonce=? AND a.status IN ('pending','approved')").bind(sid,commitAt+TTL,commitAt,id,nonce),
  db.prepare("UPDATE portal_drive_enrollments SET status='registered',updated=?,revision=revision+1 WHERE id=? AND revision=? AND status IN ('pending','accepted') AND EXISTS(SELECT 1 FROM portal_key_accounts a JOIN portal_key_challenges c ON a.email=c.email AND a.owner_ref=c.owner_ref AND a.drive_profile=c.drive_profile WHERE a.id=portal_drive_enrollments.id AND c.id=? AND c.consumed_nonce=?)").bind(commitAt,enrollment?.id??null,enrollment?.revision??null,id,nonce),
  db.prepare('DELETE FROM portal_key_challenges WHERE id=? AND consumed_nonce=?').bind(id,nonce)
 ]);
 if(result[0]?.meta?.changes!==1||result[4]?.meta?.changes!==1)return invalid();
 // A rotation/revocation racing cross-D1 session issue is never allowed to
 // return an authenticated cookie. Every later request repeats this guard.
 if(!await checkGrant(env,row)||(emailMode&&!await currentKeyGrant(env,row))){await db.prepare('DELETE FROM portal_key_sessions WHERE id=?').bind(sid).run();return invalid()}
 // Local account revocation racing the final remote grant check deletes the
 // session via trigger. Never return a success cookie for that removed row.
 const live=await db.prepare("SELECT 1 AS present FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND s.key_created=? AND a.owner_ref=? AND a.email=? AND a.drive_profile=? AND a.status IN ('pending','approved')").bind(sid,now(),g.keyCreated,g.ownerRef,g.email,g.profile).first();
 if(live?.present!==1){await db.prepare('DELETE FROM portal_key_sessions WHERE id=?').bind(sid).run();return invalid()}
 await recordAuthenticationNotice(env,ctx,sid,req.cf,g.email);
 return json({ok:true},200,{'set-cookie':cookie(session)});
}
export async function logout(req,env){if(!portalReady(env))return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);const token=readCookie(req);if(token)await env.WORKFLOW_DB.prepare('DELETE FROM portal_key_sessions WHERE id=?').bind(sessionHash(env,token)).run();return json({ok:true},200,{'set-cookie':cookie('',0)})}
const effectiveAccess=a=>a?.status==='approved'&&['read_only','full'].includes(a.access)?a.access:'none';
const currentGrant=(a,b)=>!!b&&b.id===a.id&&b.status==='approved'&&b.revision===a.revision&&effectiveAccess(b)===effectiveAccess(a);
// Memory-only validators scoped to exact authenticated session, grant revision,
// and response bytes. No shared/browser cache is authorized.
function workspaceResponse(req,env,a,data){
 const body=JSON.stringify(data),tag='"'+mac(env.WORKFLOW_AUTH_SECRET,'workspace-etag',JSON.stringify([sessionHash(env,readCookie(req)),a.revision,body]))+'"';
 const h={...headers,etag:tag};
 return req.headers.get('if-none-match')===tag?new Response(null,{status:304,headers:h}):new Response(body,{headers:h});
}
export async function workspace(req,env){
 const a=await currentAccount(req,env);if(!a)return json({error:'Sign in required'},401);
 const access=effectiveAccess(a);if(access==='none')return workspaceResponse(req,env,a,{status:a.status,email:a.email,access,can_admin_users:false,runs:[]});
 if(!env.CONSOLE_SHARED||typeof env.CONSOLE_SHARED.listSharedRuns!=='function')return json({error:'Shared workflow data is temporarily unavailable'},503);
 const runs=await env.CONSOLE_SHARED.listSharedRuns();
 const latest=await currentAccount(req,env);if(!currentGrant(a,latest))return json({error:'Account access changed'},403);
 if(!runs||!Array.isArray(runs.runs)||runs.runs.length>100)return json({error:'Shared workflow data is temporarily unavailable'},503);
 // A second projection on portal output ensures no raw Console record escapes.
 const states=new Set(['pending','ready','claimed','done','completed','skipped','blocked','approved','cancelled','failed']);
 // The versioned graph is fixed; a mismatched or omitted required stage
 // means the binding did not supply a canonical run.
 const shortV7=['01-reference','02-voiceover','03-production','04-upload'],shortAgents=['ChatGPT','Gemini','ChatGPT','Claude'];
 const topicV8=['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload'],topicAgents=['Gemini','ChatGPT','Gemini','ChatGPT','ChatGPT','Claude'],clipV9=['01-autoclip','02-upload'],clipAgents=['Muse','Claude'];
 const currentStates=new Set(['pending','claimed','done','blocked']);
 for(const r of runs.runs){
  if(!(r?.version===7&&r.format==='short'&&r.route==null)&&!(r?.version===8&&r.format==='video'&&['topic','reference'].includes(r.route))&&!(r?.version===9&&r.format==='clip'&&r.route==null))return json({error:'Shared workflow data is temporarily unavailable'},503);
  const ids=r.version===9?clipV9:r.version===8&&r.route==='topic'?topicV8:shortV7;
  if(!ids.length||!Array.isArray(r.steps)||r.steps.length!==ids.length||new Set(r.steps.map(s=>s?.id)).size!==ids.length||!r.steps.every(s=>ids.includes(s?.id)&&currentStates.has(s.state)&&(s.required_agent===(r.version===9?clipAgents:r.version===8&&r.route==='topic'?topicAgents:shortAgents)[ids.indexOf(s.id)]&&([s.required_agent,'Unassigned',null,undefined].includes(s.agent)||s.assignment_mode==='manual_external'&&['Gemini','ChatGPT','Claude','Muse'].includes(s.agent))&&JSON.stringify(s.deps)===JSON.stringify(ids.indexOf(s.id)?[ids[ids.indexOf(s.id)-1]]:[]))))return json({error:'Shared workflow data is temporarily unavailable'},503);
 }
 const visual=new Map();
 for(const r of runs.runs){
  try{const q=r.visual_quality===undefined?{}:{visual_quality:projectVisualQuality(r.visual_quality,r.format)};
   if(r.visual_style_eligible!==undefined&&typeof r.visual_style_eligible!=='boolean')throw Error('Invalid visual style eligibility');
   if(r.visual_style_eligible===true){if(!(r.version===7&&r.format==='short'||r.version===8&&r.format==='video'&&r.route==='reference')||!r.steps.some(s=>s.id==='01-reference'&&s.state==='done'))throw Error('Invalid visual style eligibility');q.visual_style_eligible=true}
   // Canonical registry evidence only; absent older snapshots remain
   // unknown to the UI. Never expose receipt digests, source paths or IDs.
   if(r.draft_handoff!==undefined){
    if(!['registered','missing','not_required'].includes(r.draft_handoff)||r.format==='clip'&&r.draft_handoff!=='not_required')throw Error('Invalid draft handoff status');
    if(r.draft_handoff==='registered'){
     const producer=r.version===8&&r.route==='topic'?'02-storyboard':'01-reference';
     if(!r.steps.some(s=>s.id===producer&&['claimed','blocked','done'].includes(s.state)))throw Error('Invalid draft handoff status')
    }
    q.draft_handoff=r.draft_handoff;
   }
   visual.set(r,q)
  }catch{return json({error:'Shared workflow data is temporarily unavailable'},503)}
 }
 const safe=[];for(const r of runs.runs){if(!r||typeof r.name!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(r.name)||!Array.isArray(r.steps))continue;safe.push({name:r.name,format:['short','video','clip'].includes(r.format)?r.format:'workflow',version:r.version,...(r.version===8?{route:r.route}:{}),...(Number.isSafeInteger(r.revision)&&r.revision>=1?{revision:r.revision}:{}),...visual.get(r),steps:r.steps.slice(0,30).filter(s=>s&&typeof s.id==='string'&&/^[a-z0-9-]{1,50}$/.test(s.id)&&states.has(s.state)).map(s=>({id:s.id,state:s.state,...(r.version>=7?{required_agent:s.required_agent,deps:[...s.deps]}:{}),...(['Gemini','ChatGPT','Muse','Muse/Subhajit','Claude','Unassigned'].includes(s.agent)?{agent:s.agent==='Muse/Subhajit'?'Muse':s.agent}:{}),...(['Gemini','ChatGPT','Muse','Muse/Subhajit','Claude'].includes(s.agent)&&s.assignment_mode==='manual_external'?{assignment_mode:'manual_external'}:{})}))})}
 // Only public freshness scalars, never provider or GitHub identity data.
 const f=runs.runFreshness;const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&v.length<=32?new Date(v).toISOString():null;
 const runFreshness={observedAt:stamp(f?.observedAt),source:['native','webhook','coordinator','action'].includes(f?.source)?f.source:null,...(/^[a-f0-9]{40}$/.test(f?.source_head||'')?{source_head:f.source_head}:{}),pending:f?.pending===true,cooldownUntil:stamp(f?.cooldownUntil),stale:f?.stale!==false||!stamp(f?.observedAt)};
 return workspaceResponse(req,env,a,{status:'approved',email:a.email,access,can_admin_users:a.email===workflowOwnerEmail(env)&&access==='full',runs:safe,runFreshness});
}
// Reconstruct only the documented scalar aggregate schema, even at this trusted binding boundary.
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const numeric=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1e15?x:null;
const timestamp=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z)?$/.test(x)&&Number.isFinite(Date.parse(x))?x:null;
const fields=(x,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>[k,numeric(x[k])]));
const workerFields=['requests','errors','subrequests','cpuP50Ms','cpuP99Ms'];
export function safeResources(m){
 if(!record(m)||!['pending','ok'].includes(m.status))return null;
 if(m.status==='pending')return {status:'pending'};
 const out={status:'ok',checkedAt:timestamp(m.checkedAt),syncedAt:timestamp(m.syncedAt)};
 if(record(m.window))out.window={start:timestamp(m.window.start),end:timestamp(m.window.end),todayUTC:timestamp(m.window.todayUTC)};
 if(record(m.workers)){out.workers=fields(m.workers,['count']);for(const key of ['today','last24h'])if(record(m.workers[key]))out.workers[key]=fields(m.workers[key],workerFields)}
 if(record(m.d1))out.d1=fields(m.d1,['count','storageBytes']);
 if(Array.isArray(m.deployments)&&m.deployments.length<=10)out.deployments=m.deployments.filter(record).map(x=>({at:timestamp(x.at),source:['api','dashboard','wrangler','upload','rollback','deploy','version'].includes(x.source)?x.source:'Deployment'}));
 if(record(m.cron)&&Number.isInteger(m.cron.count)&&m.cron.count>=0&&m.cron.count<=20)out.cron={count:m.cron.count};
 if(record(m.build))out.build={has_reached_build_minutes_limit:typeof m.build.has_reached_build_minutes_limit==='boolean'?m.build.has_reached_build_minutes_limit:null,build_minutes_refresh_on:timestamp(m.build.build_minutes_refresh_on)};
 if(record(m.limits))out.limits={basis:'Published Workers Free tier reference; billing plan not independently verified.',...fields(m.limits,['requestsDaily','workers','d1ReadsDaily','d1WritesDaily','d1StorageBytes','d1Databases','d1SingleBytes','cronTriggers','cpuMs'])};
 return out;
}
export async function resources(req,env){
 const a=await currentAccount(req,env);if(!a)return json({error:'Sign in required'},401);
 if(effectiveAccess(a)!=='full')return json({error:'Full access required'},403);
 if(!env.CONSOLE_SHARED||typeof env.CONSOLE_SHARED.sharedResources!=='function')return json({error:'Shared workflow data is temporarily unavailable'},503);
 const snapshot=await env.CONSOLE_SHARED.sharedResources(),latest=await currentAccount(req,env);
 if(!currentGrant(a,latest))return json({error:'Account access changed'},403);
 const data=safeResources(snapshot);return data?json(data):json({error:'Shared workflow data is temporarily unavailable'},503);
}
export async function apiMonitor(req,env){
 const a=await currentAccount(req,env);if(!a)return json({error:'Sign in required'},401);
 if(effectiveAccess(a)!=='full')return json({error:'Full access required'},403);
 if(typeof env.CONSOLE_SHARED?.apiMonitorSnapshot!=='function')return json({error:'API monitor temporarily unavailable'},503);
 const token=readCookie(req);if(!token)return json({error:'Sign in required'},401);
 const data=await env.CONSOLE_SHARED.apiMonitorSnapshot({id:a.id,revision:a.revision,sessionHash:sessionHash(env,token)});
 if(!currentGrant(a,await currentAccount(req,env)))return json({error:'Account access changed'},403);
 // The named RPC applies the canonical, fixed Console projections. Do not forward arbitrary RPC fields.
 if(!data||!['ok','pending'].includes(data.status))return json({error:'API monitor temporarily unavailable'},503);
 const out={status:data.status,checkedAt:data.checkedAt??null,window:{todayUTC:data.window?.todayUTC??null},workers:{today:{requests:data.workers?.today?.requests??null,errors:data.workers?.today?.errors??null,subrequests:data.workers?.today?.subrequests??null}},composioUsage:data.composioUsage??null,composioAccountIdentities:data.composioAccountIdentities??null,providerObservations:data.providerObservations??null,driveProviderObservations:data.driveProviderObservations??null,providerCapabilities:data.providerCapabilities??null};
 return json(out);
}
export async function uptimeMonitor(req,env){
 const a=await currentAccount(req,env);if(!a)return json({error:'Sign in required'},401);
 if(effectiveAccess(a)!=='full')return json({error:'Full access required'},403);
 const token=readCookie(req);if(!token)return json({error:'Sign in required'},401);
 let snapshot=null;try{if(typeof env.CONSOLE_SHARED?.uptimeMonitorSnapshot==='function')snapshot=await env.CONSOLE_SHARED.uptimeMonitorSnapshot({id:a.id,revision:a.revision,sessionHash:sessionHash(env,token)})}catch{}
 if(!currentGrant(a,await currentAccount(req,env)))return json({error:'Account access changed'},403);
 return json(normalizeUptimeMonitor(snapshot));
}
export async function prune(env){
 if(!env.WORKFLOW_DB)return;
 const t=now(),db=env.WORKFLOW_DB;
 await db.batch([
  db.prepare('DELETE FROM portal_key_resolutions WHERE id IN (SELECT id FROM portal_key_resolutions WHERE expires<? LIMIT 500)').bind(t),
  db.prepare("DELETE FROM portal_key_challenges WHERE id IN (SELECT id FROM portal_key_challenges WHERE expires<? OR status='failed' OR attempts>=10 LIMIT 500)").bind(t),
  db.prepare('DELETE FROM portal_key_sessions WHERE id IN (SELECT id FROM portal_key_sessions WHERE expires<? LIMIT 500)').bind(t),
  db.prepare('DELETE FROM portal_key_limits WHERE rowid IN (SELECT rowid FROM portal_key_limits WHERE window<? LIMIT 500)').bind(t-172800),
  // Clear only expired continuation metadata, never a live lease, committed
  // profile, reserved object or attempted/verified recovery receipt.
  db.prepare("UPDATE portal_server_profiles SET operation_token_hash=NULL,operation_hash=NULL,operation_phase=NULL,operation_expires=0 WHERE account_id IN (SELECT account_id FROM portal_server_profiles WHERE operation_expires>0 AND operation_expires<=? AND lease_until<=? ORDER BY operation_expires,account_id LIMIT 500) AND operation_expires>0 AND operation_expires<=? AND lease_until<=?").bind(t,t,t,t)
 ]);
 await recoverAuthenticationNotices(env);
}
