import {driveRosterBounds} from './monitor.js';
import {readWorkflowKeyMetadata} from './native-sync.js';
const MEMBERSHIP_MAX_AGE=35*60000;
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
const safe=row=>row&&validProfile(row.profile)&&validEmail(row.email)&&created(row.keyCreated)&&typeof row.folder_id==='string'&&/^[-_A-Za-z0-9]{1,180}$/.test(row.folder_id)?{profile:row.profile,email:row.email,keyCreated:row.keyCreated,access:role(row.access),scheme:scheme(row.scheme)}:null;
const stableOwner=async row=>sha(JSON.stringify(['workflow-run-creator-v1',row.folder_id,row.email]));
const grant=async row=>safe(row)?{...safe(row),ownerRef:await stableOwner(row)}:null;
const usesMembership=env=>!!env.WORKFLOW_DRIVE_PROVIDER;
async function originalRosterFresh(db){return !!await db.prepare("SELECT 1 AS fresh FROM workspace WHERE id='drive_roster' AND julianday(updated) BETWEEN julianday(?) AND julianday(?)").bind(...driveRosterBounds()).first()}
async function membershipAllowed(env,row){
 if(!usesMembership(env))return originalRosterFresh(env.DB);
 const t=Date.now();
 return !!await env.DB.prepare('SELECT 1 AS ok FROM workflow_drive_membership WHERE profile=? AND email=? AND folder_id=? AND key_created=? AND connected=1 AND observed_at BETWEEN ? AND ?').bind(row.profile,row.email,row.folder_id,row.keyCreated,t-MEMBERSHIP_MAX_AGE,t+5000).first();
}
async function currentRegistration(env,b,includeVerifier=false){
 if(!b||!validProfile(b.profile)||!validEmail(b.email)||!created(b.keyCreated))return null;
 const row=await env.DB.prepare("SELECT k.profile,k.email,k.created AS keyCreated,k.folder_id,COALESCE(m.mode,'none') AS access,COALESCE(v.scheme,'pbkdf2-sha256-600000-v1') AS scheme"+(includeVerifier?",k.verifier":"")+registrationFrom+" WHERE p.active=1 AND k.profile=? AND k.email=? AND k.created=? AND "+uniqueEmail).bind(b.profile,b.email,b.keyCreated).first();
 return row&&safe(row)&&await membershipAllowed(env,row)?row:null;
}
async function registrationRows(env){
 const eligible=usesMembership(env)?"(SELECT COUNT(*) FROM drive_access_keys q WHERE q.email=k.email)=1 AND NOT EXISTS(SELECT 1 FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=k.email AND q.id!=k.profile)":"p.active=1 AND "+uniqueEmail;
 const rows=(await env.DB.prepare("SELECT k.profile,k.email,k.created AS keyCreated,k.folder_id,k.key_file_id,COALESCE(v.scheme,'pbkdf2-sha256-600000-v1') AS scheme"+registrationFrom+" WHERE "+eligible+" ORDER BY k.profile LIMIT 13").all()).results;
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
  statements.push(env.DB.prepare("INSERT INTO workflow_drive_membership(profile,email,folder_id,key_created,observed_at,connected,managed) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND lower(p.email)=k.email WHERE k.profile=? AND k.email=? AND k.folder_id=? AND k.created=? AND NOT EXISTS(SELECT 1 FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=k.email AND q.id!=k.profile)) ON CONFLICT(profile) DO UPDATE SET email=excluded.email,folder_id=excluded.folder_id,key_created=excluded.key_created,observed_at=excluded.observed_at,connected=excluded.connected,managed=CASE WHEN excluded.connected=1 THEN 1 ELSE workflow_drive_membership.managed END WHERE workflow_drive_membership.observed_at<=excluded.observed_at").bind(r.profile,r.email,r.folder_id,r.keyCreated,observedAt,connected,connected,r.profile,r.email,r.folder_id,r.keyCreated));
  // An old For You roster is no longer the authority for this identity.
  // Restore only after exact private registered root+key metadata has been
  // observed and the same generation is still current in this transaction.
  if(connected)statements.push(env.DB.prepare("UPDATE drive_profiles SET active=1 WHERE id=? AND lower(email)=? AND EXISTS(SELECT 1 FROM workflow_drive_membership d JOIN drive_access_keys k ON k.profile=d.profile AND k.email=d.email AND k.folder_id=d.folder_id AND k.created=d.key_created WHERE d.profile=drive_profiles.id AND d.email=? AND d.folder_id=? AND d.key_created=? AND d.connected=1 AND d.managed=1 AND d.observed_at=?) AND NOT EXISTS(SELECT 1 FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=lower(drive_profiles.email) AND q.id!=drive_profiles.id)").bind(r.profile,r.email,r.email,r.folder_id,r.keyCreated,observedAt));
 }
 await env.DB.batch(statements);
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
 const observedAt=Date.now(),rows=(await registrationRows(env)).filter(x=>x.email===identity.email);
 if(!rows.length)return {status:'absent'};
 if(rows.length!==1)throw Error('Ambiguous registered identity');
 const metadata=await readMetadata(env,rows);
 if(!validMetadata(rows,metadata))throw Error('Unverified Drive metadata observation');
 await recordMembership(env,rows,metadata,observedAt);
 return {status:metadata.length===1?'connected':'disconnected'};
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
export async function workflowEmailGrant(env,email){
 if(!env.DB||!usesMembership(env)||!validEmail(email)||/[\x00-\x1f\x7f]/.test(email))return null;
 try{
  const t=Date.now();
  const row=await env.DB.prepare("SELECT k.profile,k.email,k.created AS keyCreated,k.folder_id,COALESCE(m.mode,'none') AS access,COALESCE(v.scheme,'pbkdf2-sha256-600000-v1') AS scheme"+registrationFrom+" JOIN workflow_drive_membership d ON d.profile=k.profile AND d.email=k.email AND d.folder_id=k.folder_id AND d.key_created=k.created WHERE p.active=1 AND k.email=? AND "+uniqueEmail+" AND (SELECT COUNT(*) FROM drive_access_keys q WHERE lower(q.email)=k.email)=1 AND d.connected=1 AND d.managed=1 AND d.observed_at BETWEEN ? AND ?").bind(email,t-MEMBERSHIP_MAX_AGE,t+5000).first();
  return await grant(row);
 }catch{return null}
}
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
  const access=a.status==='approved'?(roles[role(a.access)]<=roles[g.access]?role(a.access):g.access):'none';
  return {...a,access};
 }catch{return null}
}
