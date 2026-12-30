// Private server-only OAuth orchestration state. These functions do not call
// a provider. The caller must verify the project config and current actor
// before every external call, and never retry an ambiguous provider write.
import {mac,normalizeEmail,secretReady} from './crypto.js';
import {prepareSocialLink,reserveSocialAttempt,recordSocialCallbackCompletion,commitSocialLink,reviewSocialLink,socialUserId} from './social-account-link.js';

const fields=['runtime_id','account_id','account_revision','owner_ref','session_hash','platform','project','config','verifier_url','issued','expires'];
const attemptFields=['state_hash','account_id','account_revision','owner_ref','session_hash','platform','project','config','connection','user_id','verifier_url','issued','expires'];
const phases=['reserved','linked','redeeming','verified'];
const platforms=['youtube','tiktok','instagram','facebook'];
const err=()=>Error('Social OAuth attempt unavailable or changed.');
const need=ok=>{if(!ok)throw err()};
const hex=(x,n=64)=>typeof x==='string'&&x.length===n&&/^[0-9a-f]+$/.test(x)&&!/^0+$/.test(x);
const id=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'[A-Za-z0-9_-]{1,180}$').test(x);
const integer=x=>Number.isSafeInteger(x)&&x>0;
const same=(a,b,keys)=>a&&b&&keys.every(k=>Object.hasOwn(a,k)&&Object.hasOwn(b,k)&&a[k]===b[k]);
const boundedActor=a=>a?.status==='approved'&&a.access==='full'&&typeof a.id==='string'&&/^[A-Za-z0-9_-]{22}$/.test(a.id)&&hex(a.owner_ref)&&integer(a.revision)&&typeof a.email==='string'&&normalizeEmail(a.email)===a.email;
const sha=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),x=>x.toString(16).padStart(2,'0')).join('');
const rand=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const live='EXISTS (SELECT 1 FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.id=? AND a.revision=? AND a.owner_ref=? AND a.email=? AND a.status=\'approved\' AND a.access=\'full\')';
const liveArgs=(a,s,now)=>[s,now,a.id,a.revision,a.owner_ref,a.email];
const where=fields.map(k=>k+'=?').join(' AND ');
function currentInput({actor,sessionHash,now}){need(boundedActor(actor)&&hex(sessionHash)&&integer(now))}
function checkedScope(scope,now){
 let url;try{url=new URL(scope?.verifierUrl)}catch{throw err()}
 const v=scope?.verifier;
 need(platforms.includes(scope?.platform)&&id(scope.project,'pr_')&&id(scope.config,'ac_')&&scope.verifierUrl.length<=400&&url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash&&url.pathname==='/api/social-link/callback'&&url.href===scope.verifierUrl);
 need(v?.source==='provider_project_readback'&&v.project===scope.project&&v.url===scope.verifierUrl&&v.mode==='composio_deferred_oauth'&&v.enabled===true&&integer(v.observedAt)&&v.observedAt<=now&&v.observedAt>now-300);
}
const safeSecret=secret=>need(secretReady(secret)&&!/^0+$/.test(secret));
function deriveNonce(secret,r){safeSecret(secret);return mac(secret,'social-oauth-runtime-nonce-v1',JSON.stringify(fields.map(k=>r[k])))}
const rowArgs=r=>fields.map(k=>r[k]);
function checkedRow(r,input){
 const {actor,sessionHash,now}=input;currentInput(input);
 need(r&&hex(r.runtime_id)&&r.account_id===actor.id&&r.account_revision===actor.revision&&r.owner_ref===actor.owner_ref&&r.session_hash===sessionHash&&platforms.includes(r.platform)&&id(r.project,'pr_')&&id(r.config,'ac_')&&integer(r.issued)&&r.expires===r.issued+600&&r.issued<=now&&r.expires>now&&phases.includes(r.phase));
 if(r.phase==='reserved')need(r.connection===null&&r.state_hash===null&&r.callback_claim_hash===null);
 else {need(id(r.connection,'ca_')&&hex(r.state_hash));if(r.phase==='linked')need(r.callback_claim_hash===null);else need(hex(r.callback_claim_hash))}
 if(input.scope){checkedScope(input.scope,now);need(r.platform===input.scope.platform&&r.project===input.scope.project&&r.config===input.scope.config&&r.verifier_url===input.scope.verifierUrl)}
 return r;
}
export async function readSocialOAuthRuntime(db,input){
 currentInput(input);
 const {actor,sessionHash,now}=input;
 const r=await db.prepare('SELECT * FROM portal_social_oauth_runtime WHERE session_hash=? AND account_id=? AND expires>? AND '+live).bind(sessionHash,actor.id,now,...liveArgs(actor,sessionHash,now)).first();
 return checkedRow(r,input);
}
async function exactRuntime(db,input,expected,phase){
 const r=await readSocialOAuthRuntime(db,input);
 need(same(r,expected,fields)&&r.phase===phase&&r.connection===expected.connection&&r.state_hash===expected.state_hash&&r.callback_claim_hash===expected.callback_claim_hash);
 return r;
}
export async function reserveSocialOAuthStart(db,input){
 const {actor,sessionHash,scope,secret,now}=input;currentInput(input);checkedScope(scope,now);safeSecret(secret);
 const r={runtime_id:rand(),account_id:actor.id,account_revision:actor.revision,owner_ref:actor.owner_ref,session_hash:sessionHash,platform:scope.platform,project:scope.project,config:scope.config,verifier_url:scope.verifierUrl,issued:now,expires:now+600,phase:'reserved',connection:null,state_hash:null,callback_claim_hash:null};
 const result=await db.batch([
  db.prepare('DELETE FROM portal_social_oauth_runtime WHERE runtime_id IN (SELECT runtime_id FROM portal_social_oauth_runtime WHERE expires<=? ORDER BY expires LIMIT 100)').bind(now),
  db.prepare('DELETE FROM portal_social_link_attempts WHERE state_hash IN (SELECT state_hash FROM portal_social_link_attempts WHERE expires<=? ORDER BY expires LIMIT 100)').bind(now),
  db.prepare('INSERT INTO portal_social_oauth_runtime('+fields.join(',')+') SELECT '+fields.map(()=>'?').join(',')+' WHERE '+live+' AND NOT EXISTS (SELECT 1 FROM portal_social_links WHERE account_id=? AND platform=?) AND NOT EXISTS (SELECT 1 FROM portal_social_link_attempts WHERE (account_id=? AND platform=?) OR session_hash=?) ON CONFLICT DO NOTHING').bind(...rowArgs(r),...liveArgs(actor,sessionHash,now),actor.id,scope.platform,actor.id,scope.platform,sessionHash)
 ]);
 need(result[2]?.meta?.changes===1);return r;
}
// Last-mile fence after provider configuration reads and immediately before
// POST /link. The caller owns the freshly reserved random runtime and supplies
// a current authoritative account; no provider parameters come from browser.
export async function assertSocialOAuthStart(db,input){
 safeSecret(input.secret);await exactRuntime(db,input,input.runtime,'reserved');return true;
}
export async function finishSocialOAuthStart(db,input){
 const {actor,sessionHash,scope,secret,runtime,connection,now}=input;
 need(id(connection,'ca_'));const r=await exactRuntime(db,input,runtime,'reserved');
 const nonce=deriveNonce(secret,r);
 const attempt=await prepareSocialLink(actor,sessionHash,scope,connection,nonce,now);
 // A lost ack between these mutations fails closed. The already-reserved
 // runtime prevents any second provider initiation; its expiry bounds recovery.
 await reserveSocialAttempt(db,attempt,now);
 const result=await db.prepare("UPDATE portal_social_oauth_runtime SET phase='linked',connection=?,state_hash=? WHERE "+where+" AND phase='reserved' AND expires>? AND "+live+" AND EXISTS (SELECT 1 FROM portal_social_link_attempts a WHERE a.state_hash=? AND a.connection=? AND a.session_hash=? AND a.expires>?)").bind(connection,attempt.state_hash,...rowArgs(r),now,...liveArgs(actor,sessionHash,now),attempt.state_hash,connection,sessionHash,now).run();
 need(result?.meta?.changes===1);return attempt;
}
async function currentAttempt(db,input,r){
 const {actor,sessionHash,scope,secret,now}=input;checkedRow(r,input);need(r.phase!=='reserved');const nonce=deriveNonce(secret,r);
 const a=await db.prepare('SELECT * FROM portal_social_link_attempts WHERE state_hash=? AND session_hash=? AND expires>?').bind(r.state_hash,sessionHash,now).first();
 need(a&&same(a,r,['account_id','account_revision','owner_ref','session_hash','platform','project','config','connection','verifier_url','state_hash'])&&a.user_id===socialUserId(actor.id)&&integer(a.issued)&&a.issued>=r.issued&&a.issued<r.expires&&a.expires===a.issued+600&&a.issued<=now&&now<a.expires);
 need(a.state_hash===await sha(['social-link-v2',nonce,actor.id,actor.revision,actor.owner_ref,sessionHash,scope.platform,scope.project,scope.config,a.connection,scope.verifierUrl,a.issued]));
 return {attempt:a,nonce};
}
export async function claimSocialOAuthCallback(db,input){
 const {actor,sessionHash,sessionUriHash,now}=input;need(hex(sessionUriHash));const r=await readSocialOAuthRuntime(db,input);need(r.phase==='linked');
 const {attempt,nonce}=await currentAttempt(db,input,r);
 need(attempt.callback_verified_at===null&&attempt.callback_session_hash===null&&attempt.callback_receipt===null);
 // Claim globally before redeeming. Both statements are one D1 transaction.
 // If competing URI/callback loses either check, no provider call is allowed.
 const result=await db.batch([
  db.prepare("INSERT INTO portal_social_oauth_callback_claims(uri_hash,runtime_id,claimed) SELECT ?,runtime_id,? FROM portal_social_oauth_runtime WHERE "+where+" AND phase='linked' AND connection=? AND state_hash=? AND expires>? AND "+live+" ON CONFLICT DO NOTHING").bind(sessionUriHash,now,...rowArgs(r),r.connection,r.state_hash,now,...liveArgs(actor,sessionHash,now)),
  db.prepare("UPDATE portal_social_oauth_runtime SET phase='redeeming',callback_claim_hash=? WHERE "+where+" AND phase='linked' AND connection=? AND state_hash=? AND expires>? AND "+live+" AND EXISTS (SELECT 1 FROM portal_social_oauth_callback_claims c WHERE c.uri_hash=? AND c.runtime_id=portal_social_oauth_runtime.runtime_id AND c.claimed=?)").bind(sessionUriHash,...rowArgs(r),r.connection,r.state_hash,now,...liveArgs(actor,sessionHash,now),sessionUriHash,now)
 ]);
 need(result[0]?.meta?.changes===1&&result[1]?.meta?.changes===1);
 return {runtime:{...r,phase:'redeeming',callback_claim_hash:sessionUriHash},attempt,nonce};
}
// Last-mile fence after connection lookup and immediately before the one
// deferred complete_auth mutation. A consumed receipt or mismatched digest
// must not permit another remote redemption.
export async function assertSocialOAuthCallback(db,input){
 const {runtime,sessionUriHash}=input;need(hex(sessionUriHash));
 const r=await exactRuntime(db,input,runtime,'redeeming'),{attempt,nonce}=await currentAttempt(db,input,r);
 need(r.callback_claim_hash===sessionUriHash&&same(input.attempt,attempt,attemptFields)&&input.nonce===nonce&&attempt.callback_verified_at===null&&attempt.callback_session_hash===null&&attempt.callback_receipt===null);
 const claim=await db.prepare('SELECT runtime_id FROM portal_social_oauth_callback_claims WHERE uri_hash=?').bind(sessionUriHash).first();
 need(claim?.runtime_id===r.runtime_id);await exactRuntime(db,input,r,'redeeming');return true;
}
async function receiptMatches(a,r,now){
 return integer(a.callback_verified_at)&&a.callback_verified_at>=a.issued&&a.callback_verified_at<Math.min(a.expires,r.expires)&&a.callback_verified_at<=now&&a.callback_session_hash===r.callback_claim_hash&&hex(a.callback_receipt)&&a.callback_receipt===await sha(['social-verifier-v1',...attemptFields.map(k=>a[k]),a.callback_session_hash,a.callback_verified_at]);
}
async function promoteVerified(db,input,r,a){
 const {actor,sessionHash,now}=input;
 need(await receiptMatches(a,r,now));
 const result=await db.prepare("UPDATE portal_social_oauth_runtime SET phase='verified' WHERE "+where+" AND phase='redeeming' AND connection=? AND state_hash=? AND callback_claim_hash=? AND expires>? AND "+live+" AND EXISTS (SELECT 1 FROM portal_social_link_attempts p WHERE p.state_hash=? AND p.callback_receipt=? AND p.callback_session_hash=? AND p.callback_verified_at=?) AND EXISTS (SELECT 1 FROM portal_social_oauth_callback_claims c WHERE c.uri_hash=? AND c.runtime_id=portal_social_oauth_runtime.runtime_id)").bind(...rowArgs(r),r.connection,r.state_hash,r.callback_claim_hash,now,...liveArgs(actor,sessionHash,now),a.state_hash,a.callback_receipt,a.callback_session_hash,a.callback_verified_at,r.callback_claim_hash).run();
 if(result?.meta?.changes===1)return {...r,phase:'verified'};
 // Readback of a concurrent successful promotion is safe; never re-redeem.
 return exactRuntime(db,input,{...r,phase:'verified'},'verified');
}
export async function finishSocialOAuthCallback(db,input){
 const {actor,sessionHash,scope,completion,runtime,now}=input;
 const r=await exactRuntime(db,input,runtime,'redeeming');
 const {attempt,nonce}=await currentAttempt(db,input,r);
 need(completion?.sessionUriHash===r.callback_claim_hash&&same(input.attempt,attempt,attemptFields)&&input.nonce===nonce);
 const claim=await db.prepare('SELECT runtime_id FROM portal_social_oauth_callback_claims WHERE uri_hash=?').bind(r.callback_claim_hash).first();
 need(claim?.runtime_id===r.runtime_id);
 // Only a trusted, actual complete_auth acknowledgment is admitted by the
 // existing strict receipt validator. On ambiguity leave redeeming forever
 // (until expiry); the URI tombstone survives.
 const verified=await recordSocialCallbackCompletion(db,{actor,sessionHash,scope,attempt,nonce,now,completion});
 const latest=await promoteVerified(db,input,r,verified);
 return {runtime:latest,attempt:verified,nonce};
}
export async function readSocialOAuthVerified(db,input){
 let r=await readSocialOAuthRuntime(db,input);need(['redeeming','verified'].includes(r.phase));
 const {attempt,nonce}=await currentAttempt(db,input,r);
 need(await receiptMatches(attempt,r,input.now));
 const claim=await db.prepare('SELECT runtime_id FROM portal_social_oauth_callback_claims WHERE uri_hash=?').bind(r.callback_claim_hash).first();
 need(claim?.runtime_id===r.runtime_id);
 // If the exact existing receipt completed before a lost runtime CAS, the
 // durable acknowledgement is sufficient to promote without another call.
 if(r.phase==='redeeming')r=await promoteVerified(db,input,r,attempt);
 else r=await exactRuntime(db,input,r,'verified');
 return {runtime:r,attempt,nonce};
}
export async function commitSocialOAuthLink(db,input){
 const {actor,sessionHash,scope,account,identity,consent,now}=input;
 const {attempt,nonce}=await readSocialOAuthVerified(db,input);
 // Existing transaction rechecks session/owner/scoped provider proof and
 // consumes the attempt. The FK-like trigger consumes runtime too.
 return commitSocialLink(db,{actor,sessionHash,scope,attempt,nonce,account,identity,consent,now});
}

// For actual HTTP review/selection: reread the exact durable runtime and
// validate all provider identity evidence before projecting consent material.
export async function reviewSocialOAuthLink(db,input){
 const {actor,sessionHash,scope,account,identity,now}=input;
 const {runtime,attempt,nonce}=await readSocialOAuthVerified(db,input);
 const review=await reviewSocialLink({actor,sessionHash,scope,attempt,nonce,account,identity,now});
 const current=await readSocialOAuthVerified(db,input);
 need(same(current.runtime,runtime,fields)&&current.runtime.state_hash===runtime.state_hash&&current.attempt.callback_receipt===attempt.callback_receipt);
 return review;
}
