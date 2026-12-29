import {driveRosterBounds,MONITOR_SESSION_FROM,MONITOR_SESSION_WHERE,monitorSessionBindings,technicalGuard,technicalBindings} from './monitor.js';
const now=()=>Math.floor(Date.now()/1000);
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const sha=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0};
const random=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
export const CRITICAL_ACTIONS=new Set(['/api/platform/admins','/api/platform/models','/api/workflow-portal/users','/api/ai-gateway','/api/monitor-permissions','/api/drive-key/lifecycle','/api/drive-key/rotate','/api/security/revoke','/api/security/recover-owner','/api/discord/notifications/register','/api/discord/notifications/code','/api/discord/notifications/config','/api/discord/notifications/delete']);
export async function resolveConsoleActor(db,scope,id){
 if(!hex(id))return null;
 if(scope==='owner')return await db.prepare('SELECT id FROM owner_sessions WHERE id=? AND expires>?').bind(id,now()).first()?{scope,id,role:'full',profile:null}:null;
 if(scope!=='drive')return null;
 const row=await db.prepare("SELECT s.profile,COALESCE(m.mode,'none') AS role,m.updated AS roleUpdated,s.key_created AS keyCreated "+MONITOR_SESSION_FROM+' '+MONITOR_SESSION_WHERE).bind(...monitorSessionBindings(id,driveRosterBounds())).first();
 return row?{scope,id,profile:row.profile,role:['full','read_only','none'].includes(row.role)?row.role:'none',roleUpdated:row.roleUpdated,keyCreated:row.keyCreated}:null;
}
export const canViewTechnical=actor=>actor?.role==='full'||actor?.role==='read_only';
export const canChange=actor=>actor?.role==='full';
export const requiresStepup=(actor,path,method)=>actor?.scope==='drive'&&method==='POST'&&CRITICAL_ACTIONS.has(path);
async function driveProofRow(db,actor){
 if(actor?.scope!=='drive'||actor.role!=='full')return null;
 const row=await db.prepare("SELECT s.profile,s.email,s.key_created,k.verifier,m.updated AS role_updated,COALESCE((SELECT v.scheme FROM drive_key_proof_schemes v WHERE v.email=k.email AND v.folder_id=k.folder_id AND v.key_created=k.created),'pbkdf2-sha256-600000-v1') AS scheme "+MONITOR_SESSION_FROM+' '+MONITOR_SESSION_WHERE+(actor.platformSnapshot?" AND m.mode IN ('full','read_only')":" AND m.mode='full'")).bind(...monitorSessionBindings(actor.id,driveRosterBounds())).first()||null;
 if(row&&actor.platformSnapshot)row.role_updated=JSON.stringify([row.role_updated,actor.platform_role,actor.platformSnapshot.grantRevision,actor.platformSnapshot.account.revision]);
 return row;
}
const revision=async row=>row?.salt&&row?.verifier?sha(JSON.stringify([row.salt,row.verifier])):null;
async function ownerRevision(db){return revision(await db.prepare('SELECT salt,verifier FROM owner_key WHERE id=1').first())}
async function limited(db,actor,kind){
 const bucket=Math.floor(now()/600);
 const r=await db.prepare("INSERT INTO auth_rate(id,bucket,count) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN bucket=excluded.bucket THEN count+1 ELSE 1 END,bucket=excluded.bucket RETURNING count").bind('stepup:'+kind+':'+actor.id,bucket).first();
 return (r?.count||0)<=8;
}
export async function createStepup(db,actor,body){
 if(!body||Object.keys(body).sort().join(',')!=='action,payloadHash'||!CRITICAL_ACTIONS.has(body.action)||!hex(body.payloadHash))return {status:400};
 if(!canChange(actor)||actor.scope!=='drive')return {status:403};
 if(!await limited(db,actor,'challenge'))return {status:429};
 const current=await driveProofRow(db,actor);if(!current)return {status:403};
 const rev=body.action==='/api/security/recover-owner'?await ownerRevision(db):null;
 if(body.action==='/api/security/recover-owner'&&!rev)return {status:409};
 const challenge=random(),id=await sha(challenge),expires=now()+120;
 // At most one outstanding challenge per session. No proof or plaintext key stored.
 const results=await db.batch([
  db.prepare('DELETE FROM console_stepup WHERE session_id=? OR id IN (SELECT id FROM console_stepup WHERE expires<=? LIMIT 1000)').bind(actor.id,now()),
  db.prepare("INSERT INTO console_stepup(id,session_id,profile,key_created,role_updated,action,payload_hash,owner_revision,expires) SELECT ?,?,?,?,?,?,?,?,? WHERE "+technicalGuard(actor,true)).bind(id,actor.id,current.profile,current.key_created,current.role_updated,body.action,body.payloadHash,rev,expires,...technicalBindings(actor,driveRosterBounds()))
 ]);
 if(!results?.[1]?.meta?.changes)return {status:403};
 return {status:200,challenge,salt:await sha('Pidailey Drive key v1:'+current.email),scheme:current.scheme,expiresAt:new Date(expires*1000).toISOString()};
}
export async function consumeStepup(db,actor,path,bodyText,challenge,proof){
 if(!requiresStepup(actor,path,'POST')||!canChange(actor)||!token(challenge)||!token(proof))return null;
 if(!await limited(db,actor,'proof'))return null;
 if(typeof bodyText!=='string'||new TextEncoder().encode(bodyText).length>100000)return null;
 let body;try{body=JSON.parse(bodyText)}catch{return null}
 if(body?.confirmed!==true)return null;
 const id=await sha(challenge),digest=await sha(bodyText),current=await driveProofRow(db,actor);
 if(!current||!same(await sha(proof),current.verifier))return null;
 const row=await db.prepare('SELECT owner_revision FROM console_stepup WHERE id=? AND session_id=? AND profile=? AND key_created=? AND role_updated=? AND action=? AND payload_hash=? AND expires>?').bind(id,actor.id,current.profile,current.key_created,current.role_updated,path,digest,now()).first();
 if(!row)return null;
 if(path==='/api/security/recover-owner'&&!same(row.owner_revision,await ownerRevision(db)))return null;
 const scoped={...actor,roleUpdated:actor.platformSnapshot?actor.roleUpdated:current.role_updated};
 const used=await db.prepare('DELETE FROM console_stepup WHERE id=? AND session_id=? AND profile=? AND key_created=? AND role_updated=? AND action=? AND payload_hash=? AND expires>? AND '+technicalGuard(scoped,true)).bind(id,actor.id,current.profile,current.key_created,current.role_updated,path,digest,now(),...technicalBindings(scoped,driveRosterBounds())).run();
 return used.meta?.changes?{actor:scoped,ownerRevision:row.owner_revision}:null;
}
export async function recoverOwnerKey(db,authorized,body){
 const actor=authorized?.actor;if(!actor||actor.scope!=='drive'||!hex(authorized.ownerRevision)||!body||Object.keys(body).sort().join(',')!=='confirmed,newProof,newSalt'||body.confirmed!==true||!token(body.newProof)||!hex(body.newSalt))return false;
 const old=await db.prepare('SELECT salt,verifier FROM owner_key WHERE id=1').first();
 if(!same(await revision(old),authorized.ownerRevision)||body.newSalt===old.salt)return false;
 const next=await sha(body.newProof);if(same(next,old.verifier))return false;
 const guard=technicalGuard(actor,true),args=technicalBindings(actor,driveRosterBounds());
 // New verifier only. Exact old key CAS and actual live Full actor; revoke
 // master sessions iff this transaction replaced the exact old verifier.
 const result=await db.prepare("UPDATE owner_key SET salt=?,verifier=?,invite_hash=NULL,invite_expires=NULL WHERE id=1 AND salt=? AND verifier=? AND "+guard).bind(body.newSalt,next,old.salt,old.verifier,...args).run();
 // Migration trigger revokes all old master sessions in the very same
 // successful UPDATE; a failed concurrent CAS cannot revoke new sessions.
 return result.meta?.changes===1;
}
// Expired sessions are already unusable. Daily bounded deletion also runs
// existing session/device cleanup triggers when the browser never logs in
// again; valid sessions, key registrations and accepted delivery history stay.
export async function pruneExpiredSessions(db,time=Date.now()){
 const cutoff=Math.floor(time/1000);
 if(!Number.isSafeInteger(cutoff)||cutoff<0)throw Error('Invalid session cleanup time');
 await db.batch([
  db.prepare('DELETE FROM owner_sessions WHERE id IN (SELECT id FROM owner_sessions WHERE expires<=? ORDER BY expires LIMIT 100)').bind(cutoff),
  db.prepare('DELETE FROM drive_access_sessions WHERE id IN (SELECT id FROM drive_access_sessions WHERE expires<=? ORDER BY expires LIMIT 100)').bind(cutoff)
 ]);
}
// Credential recovery journals are private temporary material. A verified
// completion, not age, makes their duplicate checksums/verifiers redundant.
// Pending/processing/blocked jobs may conceal a lost provider response: retain
// them for exact reconciliation, never blindly expire a recovery journal.
export async function pruneCredentialJournals(db,time=Date.now()){
 const cutoff=Math.floor(time/1000);
 if(!Number.isSafeInteger(cutoff)||cutoff<0)throw Error('Invalid credential cleanup time');
 await db.batch([
  db.prepare('UPDATE owner_key SET invite_hash=NULL,invite_expires=NULL WHERE id=1 AND invite_expires IS NOT NULL AND invite_expires<=?').bind(cutoff),
  db.prepare("UPDATE drive_key_rotations SET old_md5=NULL,next_md5=NULL,next_size=NULL,next_verifier=NULL WHERE id IN (SELECT id FROM drive_key_rotations WHERE status='completed' AND next_created IS NOT NULL AND (old_md5 IS NOT NULL OR next_md5 IS NOT NULL OR next_size IS NOT NULL OR next_verifier IS NOT NULL) LIMIT 100)").bind(),
  db.prepare("UPDATE drive_key_lifecycle SET next_md5=NULL,next_size=NULL,next_verifier=NULL,next_created=NULL,next_file_id=NULL WHERE email IN (SELECT email FROM drive_key_lifecycle WHERE status IN ('generated','revoked') AND (next_md5 IS NOT NULL OR next_size IS NOT NULL OR next_verifier IS NOT NULL OR next_created IS NOT NULL OR next_file_id IS NOT NULL) LIMIT 100)").bind(),
  db.prepare("DELETE FROM drive_onboarding WHERE profile IN (SELECT o.profile FROM drive_onboarding o WHERE EXISTS(SELECT 1 FROM drive_access_keys k WHERE k.profile=o.profile AND k.email=o.email AND k.folder_id=o.folder_id AND k.created=o.created AND k.verifier=o.verifier) OR EXISTS(SELECT 1 FROM drive_key_rotations r WHERE r.profile=o.profile AND r.email=o.email AND r.folder_id=o.folder_id AND r.key_created=o.created AND r.status='completed' AND r.next_created IS NOT NULL) LIMIT 100)").bind()
 ]);
}
export async function pruneStepup(db){
 await db.prepare('DELETE FROM console_stepup WHERE id IN (SELECT id FROM console_stepup WHERE expires<=? LIMIT 1000)').bind(now()).run();
 await pruneCredentialJournals(db);
 await pruneTerminalPushPayloads(db);
}
// Preserve receipt identity and status indefinitely for deduplication; only
// clear payload text from exactly terminal deliveries, in bounded daily work.
export async function pruneTerminalPushPayloads(db){
 const r=await db.prepare("UPDATE push_deliveries SET payload='{}' WHERE (event_id,subscription_id) IN (SELECT event_id,subscription_id FROM push_deliveries WHERE status IN ('accepted','failed') AND payload<>'{}' ORDER BY updated,event_id,subscription_id LIMIT 100) AND status IN ('accepted','failed') AND payload<>'{}'").run();
 return r.meta?.changes??0;
}
// The coordinator must also apply this live validity predicate immediately
// before claiming a delegated request; expiry can occur without a DB trigger.
// Older run evidence keeps its independent native gates. A delayed, technical
// refresh instead needs the exact new platform grant at enqueue and dispatch.
const recordedPlatformRefresh="(requests.kind!='refresh' OR (json_extract(requests.actor_platform,'$.role')='owner' OR (json_extract(requests.actor_platform,'$.role')='admin' AND EXISTS(SELECT 1 FROM platform_admin_grants pg WHERE pg.account_id=json_extract(requests.actor_platform,'$.account') AND pg.owner_ref=json_extract(requests.actor_platform,'$.owner') AND pg.account_revision=json_extract(requests.actor_platform,'$.accountRevision') AND pg.revision=json_extract(requests.actor_platform,'$.grantRevision') AND pg.profile=s.profile AND pg.email=s.email AND pg.folder_id=k.folder_id AND pg.enabled=1))))";
export const delegatedRequestGuard="(requests.actor_session IS NULL OR EXISTS(SELECT 1 FROM drive_access_sessions s JOIN drive_access_keys k ON k.profile=s.profile AND k.email=s.email AND k.created=s.key_created JOIN drive_profiles p ON p.id=s.profile AND lower(p.email)=s.email AND p.active=1 JOIN monitor_permissions m ON m.profile=s.profile AND m.email=s.email AND m.mode='full' JOIN workspace roster ON roster.id='drive_roster' AND julianday(roster.updated) BETWEEN julianday('now','-70 minutes') AND julianday('now','+5 seconds') WHERE s.id=requests.actor_session AND s.expires>unixepoch() AND s.key_created=requests.actor_key_created AND m.updated=requests.actor_role_updated AND "+recordedPlatformRefresh+" AND (SELECT COUNT(*) FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=s.email)=1) AND (requests.profile='workspace' OR EXISTS(SELECT 1 FROM drive_access_keys tk JOIN drive_profiles tp ON tp.id=tk.profile AND tp.active=1 AND lower(tp.email)=tk.email WHERE tk.profile=requests.profile AND tk.email=requests.actor_target_email AND tk.created=requests.actor_target_key_created AND (SELECT COUNT(*) FROM drive_profiles tq WHERE tq.active=1 AND lower(tq.email)=tk.email)=1)) AND (requests.run='' OR EXISTS(SELECT 1 FROM workspace w,json_each(w.payload,'$.runs') r WHERE w.id='workflow' AND json_extract(r.value,'$.run')=requests.run AND json_extract(r.value,'$.revision')=requests.revision AND COALESCE((SELECT e.value FROM json_each(w.payload,'$.eventEpochs') e WHERE e.key=requests.run),1)=requests.actor_run_epoch) AND EXISTS(SELECT 1 FROM run_lifecycle l WHERE l.run=requests.run AND l.active=1 AND l.generation=requests.actor_run_epoch) AND EXISTS(SELECT 1 FROM workspace g,json_each(g.payload,'$.runs') r WHERE g.id='github_observation' AND json_extract(g.payload,'$.sha')=requests.actor_run_head AND julianday(json_extract(g.payload,'$.observedAt')) BETWEEN julianday('now','-70 minutes') AND julianday('now','+5 seconds') AND json_extract(r.value,'$.run')=requests.run AND json_extract(r.value,'$.revision')=requests.revision)))";
export async function cancelInvalidDelegatedRequests(db){
 await db.batch([
  db.prepare("UPDATE requests SET status='cancelled',result='Delegated authorization expired or changed',updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id IN (SELECT id FROM requests WHERE status='pending' AND actor_session IS NOT NULL AND NOT "+delegatedRequestGuard+" LIMIT 100)"),
  db.prepare("UPDATE requests SET status='blocked',result='Execution outcome unverified; do not retry automatically',updated=strftime('%Y-%m-%dT%H:%M:%fZ','now'),claim_id=NULL,claim_expires=NULL WHERE id IN (SELECT id FROM requests WHERE status='applying' AND actor_session IS NOT NULL AND claim_expires<=unixepoch() LIMIT 100)")
 ]);
}
export const delegatedPushGuard=alias=>"(("+alias+".actor NOT LIKE 'console-delegated:%' AND "+alias+".actor NOT LIKE 'console-master:%' AND "+alias+".actor!='cloudflare-owner') OR EXISTS(SELECT 1 FROM owner_sessions o WHERE 'console-master:'||o.id="+alias+".actor AND o.expires>unixepoch()) OR EXISTS(SELECT 1 FROM drive_access_sessions s JOIN drive_access_keys k ON k.profile=s.profile AND k.email=s.email AND k.created=s.key_created JOIN drive_profiles p ON p.id=s.profile AND lower(p.email)=s.email AND p.active=1 JOIN monitor_permissions m ON m.profile=s.profile AND m.email=s.email AND m.mode='full' JOIN workspace roster ON roster.id='drive_roster' AND julianday(roster.updated) BETWEEN julianday('now','-70 minutes') AND julianday('now','+5 seconds') WHERE 'console-delegated:'||s.id="+alias+".actor AND s.expires>unixepoch() AND (SELECT COUNT(*) FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=s.email)=1))";

export async function pruneExpiredRateBuckets(db,time=Date.now()){
 const cutoff=Math.floor(time/600000)-1;
 await db.prepare("DELETE FROM auth_rate WHERE id IN (SELECT id FROM auth_rate WHERE bucket<? LIMIT 1000)").bind(cutoff).run();
}

export async function sameConsoleActor(db,actor){
 const current=await resolveConsoleActor(db,actor.scope,actor.id);
 return !!current&&current.role===(actor.workflowRole??actor.role)&&current.profile===actor.profile&&current.keyCreated===actor.keyCreated&&current.roleUpdated===actor.roleUpdated&&(!actor.recheckPlatform||await actor.recheckPlatform());
}
// Trusted coordinator SQL only. No public browser or provider route exposes
// these operations. Claim matches the reviewed request's exact public fields.
export const DELEGATED_CLAIM_SQL="UPDATE requests SET status='applying',claim_id=?,claim_expires=unixepoch()+300,updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND profile=? AND run=? AND revision=? AND kind=? AND value=? AND created=? AND COALESCE(actor_run_head,'')=? AND status='pending' AND actor_session IS NOT NULL AND "+delegatedRequestGuard+" RETURNING id,profile,run,revision,kind,value,created,actor_run_head,claim_expires";
export const DELEGATED_PREAPPLY_SQL="SELECT id,profile,run,revision,kind,value,created,actor_run_head FROM requests WHERE id=? AND status='applying' AND kind!='refresh' AND actor_session IS NOT NULL AND claim_id=? AND claim_expires>unixepoch() AND "+delegatedRequestGuard;
export const DELEGATED_RESOLVE_SQL="WITH approved(status,result,id,claim) AS (SELECT ?,?,?,?) UPDATE requests SET status=(SELECT status FROM approved),result=(SELECT result FROM approved),updated=strftime('%Y-%m-%dT%H:%M:%fZ','now'),claim_id=NULL,claim_expires=NULL WHERE (SELECT status FROM approved) IN ('applied','reviewed','blocked','cancelled') AND id=(SELECT id FROM approved) AND status='applying' AND actor_session IS NOT NULL AND claim_id=(SELECT claim FROM approved) AND claim_expires>unixepoch()";
