import {driveRosterBounds} from './monitor.js';
import {readWorkflowKeyMetadata} from './native-sync.js';
const MEMBERSHIP_MAX_AGE=35*60000;
const RECOVERY_BACKOFF=10000;
const recoveryFlights=new WeakMap();
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[0-9a-f]+$/.test(x);
const validProfile=x=>typeof x==='string'&&/^googledrive_[A-Za-z0-9_-]{1,128}$/.test(x);
const validEmail=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&x===x.toLowerCase();
const created=x=>typeof x==='string'&&x.length<=100&&x.length>0;
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0};
const roles={none:0,read_only:1,full:2};
const LEGACY='pbkdf2-sha256-600000-v1',V2='sha256-token-v2';
const scheme=x=>x===undefined?LEGACY:[LEGACY,V2].includes(x)?x:null;
const role=x=>Object.hasOwn(roles,x)?x:'none';
const registrationFrom=" FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND lower(p.email)=k.email LEFT JOIN monitor_permissions m ON m.profile=k.profile AND m.email=k.email LEFT JOIN drive_key_proof_schemes v ON v.email=k.email AND v.folder_id=k.folder_id AND v.key_created=k.created";
const uniqueEmail="(SELECT COUNT(*) FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=k.email)=1";
const uniqueRegistered="(SELECT COUNT(*) FROM drive_access_keys q WHERE lower(q.email)=k.email)=1";
const noOtherActive="NOT EXISTS(SELECT 1 FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=k.email AND q.id!=k.profile)";
const unrevoked="NOT EXISTS(SELECT 1 FROM drive_key_lifecycle l WHERE lower(l.email)=k.email AND l.status!='generated')";
const registrationEligible=uniqueRegistered+' AND '+noOtherActive+' AND '+unrevoked;
const safe=row=>row&&validProfile(row.profile)&&validEmail(row.email)&&created(row.keyCreated)&&typeof row.folder_id==='string'&&/^[-_A-Za-z0-9]{1,180}$/.test(row.folder_id)?{profile:row.profile,email:row.email,keyCreated:row.keyCreated,access:role(row.access),scheme:scheme(row.scheme)}:null;
const stableOwner=async row=>sha(JSON.stringify(['workflow-run-creator-v1',row.folder_id,row.email]));
const grant=async row=>safe(row)?{...safe(row),ownerRef:await stableOwner(row)}:null;
const usesMembership=env=>!!env.WORKFLOW_DRIVE_PROVIDER;
async function originalRosterFresh(db){return !!await db.prepare("SELECT 1 AS fresh FROM workspace WHERE id='drive_roster' AND julianday(updated) BETWEEN julianday(?) AND julianday(?)").bind(...driveRosterBounds()).first()}
async function membershipAllowed(env,row){
 if(!usesMembership(env))return originalRosterFresh(env.DB);
 const t=Date.now();
 return !!await env.DB.prepare('SELECT 1 AS ok FROM workflow_drive_membership WHERE profile=? AND email=? AND folder_id=? AND key_created=? AND connected=1 AND managed=1 AND observed_at BETWEEN ? AND ?').bind(row.profile,row.email,row.folder_id,row.keyCreated,t-MEMBERSHIP_MAX_AGE,t+5000).first();
}
// Exact registered identity lookup; never scan/discover or provision a new
// account in an unauthenticated email lookup. A logical alias may legitimately
// be inactive after a provider reconnect, but the exact private root/key and
// current generation must independently verify before restoring it.
async function registeredIdentity(env,email,b=null,includeVerifier=false){
 if(!validEmail(email)||/[\x00-\x1f\x7f]/.test(email))return null;
 const row=await env.DB.prepare("SELECT k.profile,k.email,k.created AS keyCreated,k.folder_id,k.key_file_id,p.active,COALESCE(m.mode,'none') AS access,COALESCE(v.scheme,'pbkdf2-sha256-600000-v1') AS scheme"+(includeVerifier?",k.verifier":"")+registrationFrom+" WHERE k.email=? AND "+registrationEligible+(b?" AND k.profile=? AND k.created=?":"")+" LIMIT 2").bind(email,...(b?[b.profile,b.keyCreated]:[])).all();
 const rows=row?.results;
 return Array.isArray(rows)&&rows.length===1&&safe(rows[0])&&typeof rows[0].key_file_id==='string'&&/^[-_A-Za-z0-9]{1,180}$/.test(rows[0].key_file_id)&&rows[0].key_file_id!==rows[0].folder_id?rows[0]:null;
}
async function currentRegistration(env,b,includeVerifier=false){
 if(!b||!validProfile(b.profile)||!validEmail(b.email)||!created(b.keyCreated))return null;
 if(!usesMembership(env)){
  const row=await env.DB.prepare("SELECT k.profile,k.email,k.created AS keyCreated,k.folder_id,COALESCE(m.mode,'none') AS access,COALESCE(v.scheme,'pbkdf2-sha256-600000-v1') AS scheme"+(includeVerifier?",k.verifier":"")+registrationFrom+" WHERE p.active=1 AND k.profile=? AND k.email=? AND k.created=? AND "+uniqueEmail).bind(b.profile,b.email,b.keyCreated).first();
  return row&&safe(row)&&await membershipAllowed(env,row)?row:null;
 }
 let row=await registeredIdentity(env,b.email,b,includeVerifier);
 if(!row)return null;
 if(row.active===1&&await membershipAllowed(env,row))return row;
 if(!await recoverRegisteredMembership(env,row,false))return null;
 // A successful network result is not a grant. Read the current exact
 // key generation, profile, role and membership again after observation.
 row=await registeredIdentity(env,b.email,b,includeVerifier);
 return row?.active===1&&await membershipAllowed(env,row)?row:null;
}
async function registrationRows(env){
 const eligible=usesMembership(env)?registrationEligible:"p.active=1 AND "+uniqueEmail;
 const rows=(await env.DB.prepare("SELECT k.profile,k.email,k.created AS keyCreated,k.folder_id,k.key_file_id,COALESCE(m.mode,'none') AS access,COALESCE(v.scheme,'pbkdf2-sha256-600000-v1') AS scheme"+registrationFrom+" WHERE "+eligible+" ORDER BY k.profile LIMIT 13").all()).results;
 if(!Array.isArray(rows)||rows.length>12||rows.some(r=>!safe(r)))throw Error('Unverified registered Drive roster');
 return rows;
}
function validMetadata(rows,metadata){return Array.isArray(metadata)&&metadata.length<=rows.length&&new Set(metadata.map(m=>m.profile)).size===metadata.length&&metadata.every(m=>rows.some(row=>row.profile===m.profile)&&[43,44,45].includes(m.size)&&(hex(m.sha,64)||hex(m.md5,32)))}
async function recordMembership(env,rows,metadata,observedAt){
 if(!usesMembership(env)||!rows.length)return;
 const matched=new Set(metadata.map(r=>r.profile));
 // Recheck identical registration in the write itself. A stale/overlapping
 // observation cannot overwrite newer membership or authorize a rotation.
 const statements=[];
 for(const r of rows){
  const connected=matched.has(r.profile)?1:0;
  statements.push(env.DB.prepare("INSERT INTO workflow_drive_membership(profile,email,folder_id,key_created,observed_at,connected,managed) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND lower(p.email)=k.email WHERE k.profile=? AND k.email=? AND k.folder_id=? AND k.created=? AND k.key_file_id=? AND "+registrationEligible+") ON CONFLICT(profile) DO UPDATE SET email=excluded.email,folder_id=excluded.folder_id,key_created=excluded.key_created,observed_at=excluded.observed_at,connected=excluded.connected,managed=CASE WHEN excluded.connected=1 THEN 1 ELSE workflow_drive_membership.managed END WHERE workflow_drive_membership.observed_at<excluded.observed_at").bind(r.profile,r.email,r.folder_id,r.keyCreated,observedAt,connected,connected,r.profile,r.email,r.folder_id,r.keyCreated,r.key_file_id));
  // An old For You roster is no longer the authority for this identity.
  // Restore only after exact private registered root+key metadata has been
  // observed and the same generation is still current in this transaction.
  if(connected)statements.push(env.DB.prepare("UPDATE drive_profiles SET active=1 WHERE id=? AND lower(email)=? AND EXISTS(SELECT 1 FROM workflow_drive_membership d JOIN drive_access_keys k ON k.profile=d.profile AND k.email=d.email AND k.folder_id=d.folder_id AND k.created=d.key_created WHERE d.profile=drive_profiles.id AND d.email=? AND d.folder_id=? AND d.key_created=? AND d.connected=1 AND d.managed=1 AND d.observed_at=? AND k.key_file_id=? AND "+registrationEligible+")").bind(r.profile,r.email,r.email,r.folder_id,r.keyCreated,observedAt,r.key_file_id));
 }
 await env.DB.batch(statements);
}
// Authentication freshness no longer depends on a successful periodic scan.
// Use a single exact registered root/key provider lookup when stale/missing.
// A current negative observation remains authoritative for passive session
// checks; an explicit login may request one bounded reconnect recovery.
// In-flight requests are coalesced by immutable registration within an isolate;
// exact D1 generation/observed_at fences protect across concurrent isolates.
async function recoverRegisteredMembership(env,row,allowNegative){
 if(typeof env.WORKFLOW_DRIVE_PROVIDER?.keyMetadata!=='function')return false;
 const t=Date.now(),m=await env.DB.prepare('SELECT connected,managed,observed_at FROM workflow_drive_membership WHERE profile=? AND email=? AND folder_id=? AND key_created=?').bind(row.profile,row.email,row.folder_id,row.keyCreated).first();
 if(m&&(!Number.isSafeInteger(m.observed_at)||m.observed_at>t+5000))return false;
 if(m&&m.observed_at>=t-MEMBERSHIP_MAX_AGE){
  if(m.connected===1&&m.managed===1&&row.active===1)return true;
  if(m.connected===0&&!allowNegative)return false;
 }
 let pending=recoveryFlights.get(env.DB);if(!pending){pending=new Map();recoveryFlights.set(env.DB,pending)}
 for(const [k,entry] of pending)if(!entry.flight&&entry.retryAfter<=t)pending.delete(k);
 const key=JSON.stringify([row.profile,row.email,row.folder_id,row.key_file_id,row.keyCreated]);
 const cached=pending.get(key);
 if(cached?.flight)return cached.flight;
 if(cached?.retryAfter>t||pending.size>=32)return false;
 const entry={flight:null,retryAfter:0};
 entry.flight=(async()=>{
  try{
   const metadata=await readWorkflowKeyMetadata(env,[row]);
   if(!validMetadata([row],metadata))throw Error('Unverified Drive metadata observation');
   await recordMembership(env,[row],metadata,t);
   const current=await registeredIdentity(env,row.email,{profile:row.profile,keyCreated:row.keyCreated});
   return !!(current?.active===1&&current.folder_id===row.folder_id&&current.key_file_id===row.key_file_id&&await membershipAllowed(env,current));
  }catch{return false}
 })();
 pending.set(key,entry);
 const connected=await entry.flight;
 if(pending.get(key)===entry){if(connected)pending.delete(key);else{entry.flight=null;entry.retryAfter=Date.now()+RECOVERY_BACKOFF}}
 return connected;
}
export async function refreshWorkflowKeyMembership(env,readMetadata=readWorkflowKeyMetadata){
 if(!env.DB||!usesMembership(env))return {status:'disabled'};
 const observedAt=Date.now(),rows=await registrationRows(env),metadata=await readMetadata(env,rows);
 if(!validMetadata(rows,metadata))throw Error('Unverified Drive metadata observation');
 await recordMembership(env,rows,metadata,observedAt);
 return {status:'ok',registered:rows.length,connected:metadata.length};
}
// Event-scoped membership recheck for a single live connected email. It
// verifies the existing exact root/key rather than discovering or enrolling
// unrelated accounts. Alias changes never create replacement credentials.
export async function refreshWorkflowKeyMembershipForIdentity(env,identity,readMetadata=readWorkflowKeyMetadata){
 if(!env.DB||!usesMembership(env)||!validEmail(identity?.email)||!validProfile(identity?.profile))return {status:'disabled'};
 const observedAt=Date.now(),row=await registeredIdentity(env,identity.email);
 if(!row){
  // A conflicting or revoked registry cannot be mistaken for a newly
  // discovered enrollment; a truly absent email is the only absent result.
  if(await env.DB.prepare('SELECT 1 AS found FROM drive_access_keys WHERE lower(email)=? LIMIT 1').bind(identity.email).first())throw Error('Ambiguous registered identity');
  return {status:'absent'};
 }
 const metadata=await readMetadata(env,[row]);
 if(!validMetadata([row],metadata))throw Error('Unverified Drive metadata observation');
 await recordMembership(env,[row],metadata,observedAt);
 const current=await registeredIdentity(env,row.email,{profile:row.profile,keyCreated:row.keyCreated});
 return {status:metadata.length===1&&current?.active===1&&current.folder_id===row.folder_id&&current.key_file_id===row.key_file_id&&await membershipAllowed(env,current)?'connected':'disconnected'};
}
// Private named service binding: checksum selection returns no key/verifier
// and never authenticates by checksum, even if SHA-256 is available. The
// exact legacy per-email PBKDF2 remains on the client, avoiding Worker limits.
export async function resolveWorkflowKey(env,checks,readMetadata=readWorkflowKeyMetadata){
 if(!env.DB||!checks||Object.keys(checks).sort().join(',')!=='md5,md5CRLF,md5LF,sha,shaCRLF,shaLF'||!['sha','shaLF','shaCRLF'].every(k=>hex(checks[k],64))||!['md5','md5LF','md5CRLF'].every(k=>hex(checks[k],32)))return {status:'invalid'};
 try{
  const observedAt=Date.now();
  if(!usesMembership(env)&&!await originalRosterFresh(env.DB))return {status:'unavailable'};
  const rows=await registrationRows(env);if(!rows.length)return {status:'invalid'};
  const metadata=await readMetadata(env,rows);
  if(!validMetadata(rows,metadata))return {status:'unavailable'};
  await recordMembership(env,rows,metadata,observedAt);
  const matches=metadata.filter(m=>{
   const suffix=m.size===44?'LF':m.size===45?'CRLF':'';
   return hex(m.sha,64)?equal(m.sha,checks['sha'+suffix]):equal(m.md5,checks['md5'+suffix]);
  });
  if(matches.length!==1)return {status:'invalid'};
  const r=rows.find(row=>row.profile===matches[0].profile);
  const current=await currentRegistration(env,r);
  if(!current)return {status:'invalid'};
  return {status:'matched',...await grant(current),salt:await sha('Pidailey Drive key v1:'+current.email)};
 }catch{return {status:'unavailable'}}
}
export async function verifyWorkflowKey(env,b,proof){
 if(!env.DB||!token(proof))return null;
 try{
  const row=await currentRegistration(env,b,true),digest=await sha(proof);
  if(!equal(digest,row?.verifier||'0'.repeat(64))||!row)return null;
  return grant(row);
 }catch{return null}
}
// Grant checks use both the current active Drive profile and the exact
// token generation. Rotation, revocation, stale roster or disconnection
// invalidates a prior resolution/challenge/session.
export async function workflowKeyGrant(env,b){
 if(!env.DB)return null;
 try{return await grant(await currentRegistration(env,b))}catch{return null}
}
// A private email lookup for the Portal code challenge. An exact verified
// dedicated membership and unique registered identity are required in one
// database snapshot. The legacy For You roster cannot grant email login.
// No verifier, provider identifiers, proof, or enumeration is returned.
async function freshEmailRegistration(env,email){
 const t=Date.now();
 return env.DB.prepare("SELECT k.profile,k.email,k.created AS keyCreated,k.folder_id,COALESCE(m.mode,'none') AS access,COALESCE(v.scheme,'pbkdf2-sha256-600000-v1') AS scheme"+registrationFrom+" JOIN workflow_drive_membership d ON d.profile=k.profile AND d.email=k.email AND d.folder_id=k.folder_id AND d.key_created=k.created WHERE p.active=1 AND k.email=? AND "+uniqueEmail+" AND "+uniqueRegistered+" AND "+unrevoked+" AND d.connected=1 AND d.managed=1 AND d.observed_at BETWEEN ? AND ?").bind(email,t-MEMBERSHIP_MAX_AGE,t+5000).first();
}
async function emailGrant(env,email,allowNegative){
 if(!env.DB||!usesMembership(env)||!validEmail(email)||/[\x00-\x1f\x7f]/.test(email))return null;
 try{
  let row=await freshEmailRegistration(env,email);if(row)return await grant(row);
  const registered=await registeredIdentity(env,email);
  if(!registered||!await recoverRegisteredMembership(env,registered,allowNegative))return null;
  row=await freshEmailRegistration(env,email);
  return row&&row.profile===registered.profile&&row.keyCreated===registered.keyCreated&&row.folder_id===registered.folder_id?await grant(row):null;
 }catch{return null}
}
export async function workflowEmailGrant(env,email){return emailGrant(env,email,false)}
// Only the rate-limited explicit email-login start uses this variant. It may
// re-observe a previously disconnected exact registered account after a
// reconnect, but never enroll unknown emails or override a revoked grant.
export async function recoverRegisteredWorkflowEmailGrant(env,email){return emailGrant(env,email,true)}
// A provider reconnect can re-associate the registered key/root with a new
// Composio profile. Only the same stable registered root+email digest and a
// genuinely moved registration authorize this internal one-time rebinding.
export async function workflowKeyRebind(env,b,oldProfile,ownerRef){
 if(!env.DB||!validProfile(oldProfile)||oldProfile===b?.profile||!hex(ownerRef,64))return false;
 try{
  const row=await currentRegistration(env,b);
  if(!row||!equal(await stableOwner(row),ownerRef))return false;
  const old=await env.DB.prepare('SELECT 1 AS found FROM drive_access_keys WHERE profile=? AND email=? AND folder_id=?').bind(oldProfile,row.email,row.folder_id).first();
  return !old;
 }catch{return false}
}
// Existing portal grants remain a separate explicit control, but they cannot
// exceed the current authoritative Drive role. Source id is stable across
// rotations and only available inside the owner-approved service boundary.
export async function portalSessionGrant(env,auth){
 if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!hex(auth.sessionHash,64)||!Number.isSafeInteger(auth.revision)||!env.WORKFLOW_DB)return null;
 try{
  const a=await env.WORKFLOW_DB.prepare("SELECT a.id,a.email,a.drive_profile,a.owner_ref,a.status,a.access,a.revision,s.key_created FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.id=? AND a.status IN ('pending','approved') AND a.revision=?").bind(auth.sessionHash,Math.floor(Date.now()/1000),auth.id,auth.revision).first();
  if(!a)return null;
  const g=await workflowKeyGrant(env,{profile:a.drive_profile,email:a.email,keyCreated:a.key_created});
  if(!g||g.ownerRef!==a.owner_ref)return null;
  // Recovery can involve a provider round trip. Never revive a session or
  // old local revision/role that was revoked/rebound while it was in flight.
  const live=await env.WORKFLOW_DB.prepare("SELECT 1 AS present FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND s.key_created=? AND a.id=? AND a.email=? AND a.drive_profile=? AND a.owner_ref=? AND a.status=? AND a.access=? AND a.revision=?").bind(auth.sessionHash,Math.floor(Date.now()/1000),a.key_created,a.id,a.email,a.drive_profile,a.owner_ref,a.status,a.access,a.revision).first();
  if(live?.present!==1)return null;
  const access=a.status==='approved'?(roles[role(a.access)]<=roles[g.access]?role(a.access):g.access):'none';
  return {...a,access};
 }catch{return null}
}
