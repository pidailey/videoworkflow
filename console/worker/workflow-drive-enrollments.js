// Native automatic enrollment: exact dedicated Auth Config and verified
// private identities only. Connection audit is distinct from owner decisions.
import {workflowOwnerEmail} from './portal-user-admin.js';
import {reconcileWorkflowOwnerRoles} from './workflow-owner-role-install.js';
import {workflowKeyGrant,refreshWorkflowKeyMembershipForIdentity} from './workflow-key-auth.js';
const profile=x=>typeof x==='string'&&/^googledrive_[A-Za-z0-9_-]{1,128}$/.test(x);
const email=x=>typeof x==='string'&&x===x.toLowerCase()&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
const config=x=>typeof x==='string'&&/^ac_[A-Za-z0-9_-]{1,180}$/.test(x);
const id=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
// Existing Console key revocations remain authoritative over a provider
// connection. Filter tombstones before selecting one provisioning candidate
// so a revoked earlier account cannot block unrelated verified enrollments.
async function withoutRevokedIdentities(source,identities){
 if(!source||!identities.length)return identities;
 const rows=(await source.prepare("SELECT email FROM drive_key_lifecycle WHERE status!='generated' AND email IN ("+identities.map(()=>'?').join(',')+")").bind(...identities.map(x=>x.email)).all()).results;
 if(!Array.isArray(rows))throw Error('Unverified key lifecycle state');
 const revoked=new Set(rows.map(x=>x.email));
 return identities.filter(x=>!revoked.has(x.email));
}
export async function syncWorkflowDriveEnrollments(env,time=Date.now(),scope=null){
 const owner=workflowOwnerEmail(env);
 if(!owner||!env.WORKFLOW_DB||(!scope?.roster&&typeof env.WORKFLOW_DRIVE_PROVIDER?.discoverDriveIdentities!=='function'))return {status:'disabled'};
 if(env.DB&&!scope?.targetOnly)try{await pruneVerifiedEnrollmentJournals(env)}catch{}
 const r=scope?.roster||await env.WORKFLOW_DRIVE_PROVIDER.discoverDriveIdentities();
 if(r?.configured===false)return {status:'disabled'};
 if(r?.configured!==true||!config(r.authConfig)||!Array.isArray(r.identities)||r.identities.length>12||r.identities.some(x=>!x||Object.keys(x).sort().join(',')!=='email,profile'||!email(x.email)||!profile(x.profile))||new Set(r.identities.map(x=>x.email)).size!==r.identities.length||new Set(r.identities.map(x=>x.profile)).size!==r.identities.length)throw Error('Invalid dedicated enrollment roster');
 const t=Math.floor(time/1000);if(!Number.isSafeInteger(t)||t<0)throw Error('Invalid enrollment time');
 if(scope?.targetOnly&&r.identities.length>1)throw Error('Expected one activation identity');
 const guard=scope?.guard|| (async()=>true),db=env.WORKFLOW_DB,stmts=[];
 if(!await guard())throw Error('Enrollment lease changed');
 for(const x of await withoutRevokedIdentities(env.DB,r.identities.filter(x=>x.email!==owner))){
  // The sole owner is verified by existing root/key+OTP.
  // Never silently migrate an existing account by address alone. An old,
  // untouched pending Key+OTP account can adopt automatic authorization
  // only if its exact registered root identity is still verified.
  const account=await db.prepare("SELECT id,status,access,drive_profile,owner_ref FROM portal_key_accounts WHERE email=?").bind(x.email).first();
  if(account){
   if(account.status!=='pending'||account.access!=='none'||!env.DB)continue;
   const k=await env.DB.prepare("SELECT created FROM drive_access_keys WHERE profile=? AND email=?").bind(account.drive_profile,x.email).first();
   const grant=k&&await workflowKeyGrant(env,{profile:account.drive_profile,email:x.email,keyCreated:k.created});
   if(!grant||grant.ownerRef!==account.owner_ref)continue;
   if(await db.prepare("SELECT 1 AS seen FROM portal_key_access_actions WHERE target_id=?").bind(account.id).first())continue;
  }
  const enrollmentId=account?.id||id();
  stmts.push(db.prepare("INSERT INTO portal_drive_enrollments(id,email,provider_profile,auth_config_id,status,access,revision,created,updated,last_seen) SELECT ?,?,?,?,'pending','none',1,?,?,? WHERE NOT EXISTS(SELECT 1 FROM portal_key_accounts WHERE email=? AND id!=?) AND NOT EXISTS(SELECT 1 FROM portal_drive_enrollments WHERE provider_profile=? AND email!=?) ON CONFLICT(email) DO UPDATE SET provider_profile=excluded.provider_profile,last_seen=excluded.last_seen,revision=portal_drive_enrollments.revision+CASE WHEN portal_drive_enrollments.provider_profile!=excluded.provider_profile THEN 1 ELSE 0 END,updated=CASE WHEN portal_drive_enrollments.provider_profile!=excluded.provider_profile THEN excluded.updated ELSE portal_drive_enrollments.updated END WHERE portal_drive_enrollments.auth_config_id=excluded.auth_config_id AND (portal_drive_enrollments.status!='registered' OR portal_drive_enrollments.id=?) AND NOT EXISTS(SELECT 1 FROM portal_drive_enrollments q WHERE q.provider_profile=excluded.provider_profile AND q.email!=excluded.email)").bind(enrollmentId,x.email,x.profile,r.authConfig,t,t,t,x.email,enrollmentId,x.profile,x.email,account?.id??null));
  stmts.push(db.prepare("INSERT OR IGNORE INTO portal_drive_connection_authorizations(id,enrollment_id,email,provider_profile,auth_config_id,from_revision,created,account_id,account_owner_ref) SELECT ?,e.id,e.email,e.provider_profile,e.auth_config_id,e.revision,?,?,? FROM portal_drive_enrollments e WHERE e.email=? AND e.provider_profile=? AND e.auth_config_id=? AND e.access='none' AND (e.status='pending' OR (e.status='registered' AND e.id=?)) AND NOT EXISTS(SELECT 1 FROM portal_drive_enrollment_actions WHERE target_id=e.id) AND ((? IS NULL AND NOT EXISTS(SELECT 1 FROM portal_key_accounts WHERE email=e.email)) OR EXISTS(SELECT 1 FROM portal_key_accounts a WHERE a.id=? AND a.id=e.id AND a.email=e.email AND a.owner_ref=? AND a.status='pending' AND a.access='none' AND NOT EXISTS(SELECT 1 FROM portal_key_access_actions WHERE target_id=a.id)))").bind(id(),t,account?.id??null,account?.owner_ref??null,x.email,x.profile,r.authConfig,account?.id??null,account?.id??null,account?.id??null,account?.owner_ref??null));
 }
 if(!await guard())throw Error('Enrollment lease changed');
 if(stmts.length)await db.batch(stmts);
 if(!await guard())throw Error('Enrollment lease changed');
 const provisioned=typeof env.WORKFLOW_DRIVE_PROVIDER?.provisionDriveEnrollment==='function'&&env.DB?await provisionOneAccepted(env,r,t,owner,guard):false;
 if(!await guard())throw Error('Enrollment lease changed');
 if(env.DB){if(scope?.targetOnly)await reconcileWorkflowOwnerRoles(env,r,{targetOnly:true,guard});else try{await reconcileWorkflowOwnerRoles(env,r,{guard})}catch{}}
 return {status:'ok',checked:r.identities.length,considered:stmts.length/2,...(provisioned?{provisioned:1}:{})};
}

// One currently verified, authorized connection per sync. Separate role
// reconciliation installs defaults without overriding prior access. A lost/ambiguous provider response is reconciled by the
// Portal's private journal, not retried as another file creation.
const fileId=x=>typeof x==='string'&&/^[-_A-Za-z0-9]{1,180}$/.test(x);
const keyGen=x=>typeof x==='string'&&x.length<=100&&!!x;
const hex64=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
// Recovery-only cleanup. Age is never evidence: a verified, key-ready
// journal is redundant only after exact registered file/generation/verifier
// and v2 scheme readback. Unresolved, ambiguous and leased rows remain.
export async function pruneVerifiedEnrollmentJournals(env){
 const now=Math.floor(Date.now()/1000),db=env.WORKFLOW_DB,source=env.DB;
 if(!db||!source)return 0;
 const rows=(await db.prepare("SELECT j.enrollment_id,j.email,j.root_id,j.key_file_id,j.key_created,j.verifier FROM portal_drive_provisioning j JOIN portal_drive_enrollments e ON e.id=j.enrollment_id AND e.email=j.email WHERE j.status='verified' AND e.key_ready_at IS NOT NULL AND (j.lease_token IS NULL OR j.lease_until<=?) ORDER BY j.updated LIMIT 12").bind(now).all()).results;
 let removed=0;
 for(const r of rows){
  if(!fileId(r.root_id)||!fileId(r.key_file_id)||!keyGen(r.key_created)||!hex64(r.verifier))continue;
  const exact=(await source.prepare("SELECT k.profile FROM drive_access_keys k JOIN drive_key_proof_schemes v ON v.email=k.email AND v.folder_id=k.folder_id AND v.key_created=k.created AND v.scheme='sha256-token-v2' WHERE k.email=? AND k.folder_id=? AND k.key_file_id=? AND k.created=? AND k.verifier=? LIMIT 2").bind(r.email,r.root_id,r.key_file_id,r.key_created,r.verifier).all()).results;
  if(exact.length!==1)continue;
  const result=await db.prepare("DELETE FROM portal_drive_provisioning WHERE enrollment_id=? AND status='verified' AND email=? AND root_id=? AND key_file_id=? AND key_created=? AND verifier=? AND (lease_token IS NULL OR lease_until<=?) AND EXISTS(SELECT 1 FROM portal_drive_enrollments e WHERE e.id=portal_drive_provisioning.enrollment_id AND e.email=portal_drive_provisioning.email AND e.key_ready_at IS NOT NULL)").bind(r.enrollment_id,r.email,r.root_id,r.key_file_id,r.key_created,r.verifier,now).run();
  removed+=Number(result.meta?.changes===1);
 }
 return removed;
}
export async function provisionOneAccepted(env,roster,t,owner,guard=async()=>true){
 const db=env.WORKFLOW_DB,source=env.DB,now=Math.floor(Date.now()/1000),observedAt=Date.now();
 const eligible=await withoutRevokedIdentities(source,roster.identities.filter(x=>x.email!==owner));
 if(!eligible.length)return false;
 const match=eligible.map(()=>"(email=? AND provider_profile=?)").join(" OR ");
 const accepted=await db.prepare("SELECT id,email,provider_profile,auth_config_id,revision FROM portal_drive_enrollments WHERE status='accepted' AND key_ready_at IS NULL AND last_seen>=? AND auth_config_id=? AND ("+match+") ORDER BY created,id LIMIT 1").bind(t-40*60,roster.authConfig,...eligible.flatMap(x=>[x.email,x.profile])).first();
 if(!accepted||!roster.identities.some(x=>x.profile===accepted.provider_profile&&x.email===accepted.email))return false;
 const current=async()=>await db.prepare("SELECT id FROM portal_drive_enrollments WHERE id=? AND revision=? AND status='accepted' AND email=? AND provider_profile=? AND auth_config_id=? AND key_ready_at IS NULL").bind(accepted.id,accepted.revision,accepted.email,accepted.provider_profile,accepted.auth_config_id).first();
 const revoked=async()=>!!await source.prepare("SELECT 1 AS found FROM drive_key_lifecycle WHERE email=? AND status!='generated'").bind(accepted.email).first();
 if(!await guard()||await revoked())return false;
 const registered=(await source.prepare('SELECT profile,email,folder_id,key_file_id,created,verifier FROM drive_access_keys WHERE email=? OR profile=? LIMIT 2').bind(accepted.email,accepted.provider_profile).all()).results;
 if(registered.length){
  // Never regenerate an already registered key. A read-back membership
  // observation proves it is actually available in the approved project.
  const old=registered.length===1&&registered[0];
  if(!old||old.email!==accepted.email)return false;
  const m=await source.prepare('SELECT 1 AS ok FROM workflow_drive_membership WHERE profile=? AND email=? AND folder_id=? AND key_created=? AND connected=1 AND observed_at BETWEEN ? AND ?').bind(old.profile,old.email,old.folder_id,old.created,observedAt-35*60000,observedAt+5000).first();
  if(!m||!await current()||!await guard())return false;
  const done=await db.prepare("UPDATE portal_drive_enrollments SET key_ready_at=?,updated=? WHERE id=? AND revision=? AND status='accepted' AND key_ready_at IS NULL").bind(now,now,accepted.id,accepted.revision).run();
  // A lost final acknowledgement can leave only a redundant verified
  // journal. Retire it after exact registry + v2 scheme readback.
  const scheme=await source.prepare("SELECT 1 AS ok FROM drive_key_proof_schemes WHERE email=? AND folder_id=? AND key_created=? AND scheme='sha256-token-v2'").bind(old.email,old.folder_id,old.created).first();
  if(scheme)await db.prepare("DELETE FROM portal_drive_provisioning WHERE enrollment_id=? AND status='verified' AND email=? AND root_id=? AND key_file_id=? AND key_created=? AND verifier=? AND (lease_token IS NULL OR lease_until<=?)").bind(accepted.id,old.email,old.folder_id,old.key_file_id,old.created,old.verifier,now).run();
  return done.meta?.changes===1;
 }
 const oldProfiles=(await source.prepare('SELECT id,email FROM drive_profiles WHERE lower(email)=? OR id=? LIMIT 2').bind(accepted.email,accepted.provider_profile).all()).results;
 if(oldProfiles.length>1||oldProfiles.some(p=>String(p.email).toLowerCase()!==accepted.email))return false;
 const logical=oldProfiles[0]?.id||accepted.provider_profile;
 if(!profile(logical)||!await current()||await revoked()||!await guard())return false;
 const r=await env.WORKFLOW_DRIVE_PROVIDER.provisionDriveEnrollment(accepted.id);
 if(!r||r.enrollmentId!==accepted.id||r.revision!==accepted.revision||r.email!==accepted.email||r.providerProfile!==accepted.provider_profile||r.authConfig!==accepted.auth_config_id||!fileId(r.folder_id)||!fileId(r.key_file_id)||r.folder_id===r.key_file_id||!keyGen(r.key_created)||!hex64(r.verifier)||r.scheme!=='sha256-token-v2'||!await current()||await revoked()||!await guard())return false;
 const at=new Date().toISOString();
 // Atomic Console registry insertion: no existing key, competing email/profile,
 // owner-revoked tombstone or incompatible provider identity can be overwritten.
 await source.batch([
  source.prepare("INSERT INTO drive_profiles(id,email,label,payload,updated,active) SELECT ?,?,?,?,?,1 WHERE NOT EXISTS(SELECT 1 FROM drive_profiles WHERE lower(email)=? AND id!=?) ON CONFLICT(id) DO UPDATE SET active=1 WHERE lower(drive_profiles.email)=excluded.email").bind(logical,r.email,r.email,JSON.stringify({files:[],status:'pending'}),at,r.email,logical),
  source.prepare("INSERT OR IGNORE INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM drive_profiles p WHERE p.id=? AND lower(p.email)=? AND p.active=1) AND NOT EXISTS(SELECT 1 FROM drive_access_keys WHERE profile=? OR email=?) AND NOT EXISTS(SELECT 1 FROM drive_key_lifecycle WHERE email=? AND status!='generated')").bind(logical,r.email,r.verifier,r.folder_id,r.key_file_id,r.key_created,logical,r.email,logical,r.email,r.email),
  source.prepare("INSERT OR IGNORE INTO drive_key_proof_schemes(email,folder_id,key_created,scheme) SELECT email,folder_id,created,'sha256-token-v2' FROM drive_access_keys WHERE profile=? AND email=? AND folder_id=? AND key_file_id=? AND created=? AND verifier=?").bind(logical,r.email,r.folder_id,r.key_file_id,r.key_created,r.verifier),
  source.prepare("INSERT INTO workflow_drive_membership(profile,email,folder_id,key_created,observed_at,connected,managed) SELECT profile,email,folder_id,created,?,1,1 FROM drive_access_keys WHERE profile=? AND email=? AND folder_id=? AND key_file_id=? AND created=? AND verifier=? AND EXISTS(SELECT 1 FROM drive_key_proof_schemes v WHERE v.email=drive_access_keys.email AND v.folder_id=drive_access_keys.folder_id AND v.key_created=drive_access_keys.created AND v.scheme='sha256-token-v2') ON CONFLICT(profile) DO UPDATE SET email=excluded.email,folder_id=excluded.folder_id,key_created=excluded.key_created,observed_at=excluded.observed_at,connected=1,managed=1 WHERE workflow_drive_membership.observed_at<=excluded.observed_at").bind(Date.now(),logical,r.email,r.folder_id,r.key_file_id,r.key_created,r.verifier)
 ]);
 const exact=await source.prepare("SELECT 1 AS ok FROM drive_access_keys k JOIN drive_key_proof_schemes v ON v.email=k.email AND v.folder_id=k.folder_id AND v.key_created=k.created AND v.scheme='sha256-token-v2' WHERE k.profile=? AND k.email=? AND k.folder_id=? AND k.key_file_id=? AND k.created=? AND k.verifier=?").bind(logical,r.email,r.folder_id,r.key_file_id,r.key_created,r.verifier).first();
 if(!exact||!await current()||!await guard())return false;
 const done=await db.prepare("UPDATE portal_drive_enrollments SET key_ready_at=?,updated=? WHERE id=? AND revision=? AND status='accepted' AND key_ready_at IS NULL").bind(now,now,accepted.id,accepted.revision).run();
 if(done.meta?.changes!==1)return false;
 await db.prepare("DELETE FROM portal_drive_provisioning WHERE enrollment_id=? AND status='verified' AND email=? AND root_id=? AND key_file_id=? AND key_created=? AND verifier=? AND (lease_token IS NULL OR lease_until<=?)").bind(accepted.id,r.email,r.folder_id,r.key_file_id,r.key_created,r.verifier,now).run();
 return true;
}

// Serialize provisioning regardless of trigger. A crash expires the outer
// lease; the existing exact per-enrollment private provider journal still
// fences an ambiguous folder/key mutation and reconciles before creating.
const leaseNow=()=>Math.floor(Date.now()/1000),LEASE_SECONDS=15*60;
export async function withDriveSyncLease(env,work){
 if(!env.DB||typeof work!=='function')return {acquired:false};
 const token=id(),now=leaseNow();
 const result=await env.DB.prepare("UPDATE workflow_drive_sync_lease SET lease_token=?,lease_until=? WHERE id=1 AND (lease_token IS NULL OR lease_until<=?)").bind(token,now+LEASE_SECONDS,now).run();
 if(result.meta?.changes!==1)return {acquired:false};
 const current=async()=>!!await env.DB.prepare("SELECT 1 AS held FROM workflow_drive_sync_lease WHERE id=1 AND lease_token=? AND lease_until>?").bind(token,leaseNow()).first();
 try{return {acquired:true,value:await work(current)}}finally{
  try{await env.DB.prepare("UPDATE workflow_drive_sync_lease SET lease_token=NULL,lease_until=0 WHERE id=1 AND lease_token=?").bind(token).run()}catch{/* Exact expiration is the recovery path. */}
 }
}
const wakeDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
async function activationReceipt(env,target,expected=null){
 if(!env.WORKFLOW_DB||!wakeDigest(target))return false;
 const t=leaseNow(),sql="SELECT w.id,w.lease,h.auth_config_id FROM workflow_drive_wakes w JOIN workflow_drive_hook_secret s ON s.id=1 AND s.binding_hash=w.binding_hash JOIN workflow_drive_hook_setup h ON h.id=1 AND h.state='ready' WHERE w.target=? AND w.status='working' AND w.lease IS NOT NULL AND w.lease_until>? AND w.attempts BETWEEN 1 AND 5 AND w.created>? AND w.created<=?"+(expected?" AND w.id=? AND w.lease=? AND h.auth_config_id=?":"")+" ORDER BY w.created,w.id LIMIT 1";
 const args=[target,t,t-86400,t,...(expected?[expected.id,expected.lease,expected.auth_config_id]:[])],r=await env.WORKFLOW_DB.prepare(sql).bind(...args).first();
 return r?.id&&r.lease&&config(r.auth_config_id)?r:null;
}
// Only an already authenticated, currently claimed signed activation receipt
// can use this named private RPC. Fresh provider lookup pins the exact target
// from the approved Auth Config; the event body never supplies email or ACL.
export async function reconcileDriveActivation(env,target){
 if(!wakeDigest(target)||!env.DB||typeof env.WORKFLOW_DRIVE_PROVIDER?.discoverDriveHookTarget!=='function')return false;
 try{
  const receipt=await activationReceipt(env,target);if(!receipt)return false;
  const result=await withDriveSyncLease(env,async held=>{
   const guard=async()=>await held()&&!!await activationReceipt(env,target,receipt);
   if(!await guard())return false;
   const r=await env.WORKFLOW_DRIVE_PROVIDER.discoverDriveHookTarget(target);
   if(!await guard()||r?.configured!==true||r.authConfig!==receipt.auth_config_id||!config(r.authConfig)||!Array.isArray(r.identities)||r.identities.length>1)return false;
   // A just-activated provider account may be absent briefly during
   // propagation. Keep the existing bounded receipt retry, never full-scan.
   if(!r.identities.length)return false;
   const identity=r.identities[0];
   if(!identity||Object.keys(identity).sort().join(',')!=='email,profile'||!email(identity.email)||!profile(identity.profile))return false;
   const owner=workflowOwnerEmail(env);
   if(!owner)return false;
   const membership=await refreshWorkflowKeyMembershipForIdentity(env,identity);
   if(!await guard()||membership.status==='disabled')return false;
   if(membership.status==='disconnected')return false;
   if(identity.email===owner)return true;
   if(await env.DB.prepare("SELECT 1 AS revoked FROM drive_key_lifecycle WHERE email=? AND status!='generated'").bind(identity.email).first())return true;
   const sync=await syncWorkflowDriveEnrollments(env,Date.now(),{roster:r,targetOnly:true,guard});
   if(sync.status!=='ok'||!await guard())return false;
   const enrolled=await env.WORKFLOW_DB.prepare("SELECT e.id,e.status,e.access,e.key_ready_at,c.id AS connection_id FROM portal_drive_enrollments e LEFT JOIN portal_drive_connection_authorizations c ON c.enrollment_id=e.id WHERE e.email=? AND e.provider_profile=? AND e.auth_config_id=?").bind(identity.email,identity.profile,r.authConfig).first();
   if(!enrolled||!['accepted','registered'].includes(enrolled.status))return true; // reserved existing grants/revocations are never overwritten
   if(enrolled.status==='accepted'&&!enrolled.key_ready_at)return false;
   if(enrolled.connection_id&&enrolled.access==='full'){
    const explicit=await env.WORKFLOW_DB.prepare("SELECT 1 AS present FROM portal_drive_enrollment_actions WHERE target_id=? UNION ALL SELECT 1 FROM portal_key_access_actions WHERE target_id=? LIMIT 1").bind(enrolled.id,enrolled.id).first();
    if(explicit)return true;
    const installed=await env.DB.prepare("SELECT i.outcome,EXISTS(SELECT 1 FROM workflow_owner_role_confirmations c WHERE c.installation_id=i.id) confirmed,EXISTS(SELECT 1 FROM workflow_owner_role_reverts r WHERE r.installation_id=i.id) reverted FROM workflow_owner_role_installations i WHERE i.id=?").bind('connection:'+enrolled.connection_id).first();
    // A later manual restriction always takes precedence. A previously
    // preserved or reverted connection decision is terminal, never elevated.
    if(!installed)return false;
    if(installed.outcome==='applied'&&!installed.confirmed&&!installed.reverted)return false;
   }
   return true;
  });
  return result.acquired&&result.value===true;
 }catch{return false}
}
// Cron handles explicitly approved bootstrap and only due, durable wake work.
// Keep bounded reconciliation until the first signed activation is verified;
// thereafter the verified subscription replaces the 30-minute enrollment scan.
// Independent key-membership refresh must keep session freshness intact.
export async function runDriveEnrollmentSchedule(env,scheduledMs){
 const provider=env.WORKFLOW_DRIVE_PROVIDER;
 if(!provider)return {status:'disabled'};
 const scan=async()=>withDriveSyncLease(env,async held=>{if(!await held())return null;return syncWorkflowDriveEnrollments(env,scheduledMs,{guard:held})});
 const halfHour=new Date(scheduledMs).getUTCMinutes()%30===0;
 if(typeof provider.driveHookStatus!=='function')return halfHour?scan():{status:'idle'};
 try{
  let status=await provider.driveHookStatus();
  const valid=s=>s&&typeof s.ready==='boolean'&&typeof s.verified==='boolean'&&typeof s.bootstrapPending==='boolean'&&typeof s.due==='boolean'&&typeof s.state==='string'&&(s.established===null||typeof s.established==='boolean');
  const preReady=s=>!s.ready&&s.established===false&&['disabled','pending','conflict','unsupported','unconfigured'].includes(s.state);
  if(!valid(status))return {status:'unavailable'};
  if(status.bootstrapPending&&typeof provider.bootstrapDriveHook==='function'){
   await provider.bootstrapDriveHook();status=await provider.driveHookStatus();if(!valid(status))return {status:'unavailable'};
  }
  if(status.due&&typeof provider.drainDriveWake==='function')await provider.drainDriveWake();
  // Subscription creation is not evidence of received signed events. A ready
  // but unverified subscription can otherwise silently strand a new account.
  // Do not widen reconciliation to unavailable or mismatched configurations.
  if(halfHour&&(preReady(status)||(status.ready&&status.established===true&&status.state==='ready'&&!status.verified)))return scan();
  return {status:status.ready?'event_driven':'awaiting_setup'};
 }catch{return {status:'unavailable'}}
}

// Existing manual owner decisions must still reach already registered keys.
// This reads only the exact private registry and fresh verified membership;
// no enrollment discovery or new folder/key mutation is possible here.
export async function reconcileRegisteredWorkflowOwnerRoles(env){
 if(!env.DB||!env.WORKFLOW_DB||!env.WORKFLOW_DRIVE_PROVIDER)return {status:'disabled'};
 const result=await withDriveSyncLease(env,async guard=>{
  const now=Date.now(),r=await env.DB.prepare("SELECT k.profile,k.email FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email JOIN workflow_drive_membership d ON d.profile=k.profile AND d.email=k.email AND d.folder_id=k.folder_id AND d.key_created=k.created WHERE d.connected=1 AND d.observed_at BETWEEN ? AND ? AND (SELECT COUNT(*) FROM drive_access_keys q WHERE q.email=k.email)=1 ORDER BY k.profile LIMIT 13").bind(now-35*60000,now+5000).all();
  if(!Array.isArray(r.results)||r.results.length>12||r.results.some(x=>!profile(x.profile)||!email(x.email)))throw Error('Invalid registered role roster');
  return reconcileWorkflowOwnerRoles(env,{identities:r.results},{guard,manualOnly:true});
 });
 return {status:result.acquired?'ok':'busy',applied:result.value??0};
}
