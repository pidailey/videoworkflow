// Reconcile only an explicit immutable sole-owner approval into a missing/None
// Console grant. No auto Full, no silent overwrite or replay of an old grant.
import {auditActor,workflowOwnerEmail} from './portal-user-admin.js';
import {workflowKeyGrant} from './workflow-key-auth.js';
const modes=new Set(['read_only','full']);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
async function verifiedOwner(env){
 const email=workflowOwnerEmail(env);if(!email)return null;
 const a=await env.WORKFLOW_DB.prepare("SELECT id,email,drive_profile,owner_ref FROM portal_key_accounts WHERE email=? AND status='approved' AND access='full'").bind(email).first();
 if(!a)return null;
 const k=await env.DB.prepare("SELECT created FROM drive_access_keys WHERE profile=? AND email=?").bind(a.drive_profile,email).first();
 const live=k&&await workflowKeyGrant(env,{profile:a.drive_profile,email,keyCreated:k.created});
 if(!live||live.access!=='full'||live.ownerRef!==a.owner_ref)return null;
 return {email,portal:(await auditActor('portal',a.id)).ref,console_drive:(await auditActor('console_drive',a.drive_profile)).ref};
}
function allowed(a,owner){return a&&['portal','console_drive'].includes(a.actor_kind)&&hex(a.actor_ref)&&a.actor_ref===owner[a.actor_kind]&&modes.has(a.to_access)}
async function intent(db,email,owner){
 const account=await db.prepare("SELECT id,status,access,owner_ref,drive_profile FROM portal_key_accounts WHERE email=?").bind(email).first();
 if(account&&account.status!=='approved')return null;
 if(account){
  const a=await db.prepare("SELECT id,actor_kind,actor_ref,to_status,to_access,created FROM portal_key_access_actions WHERE target_id=? ORDER BY to_revision DESC LIMIT 1").bind(account.id).first();
  if(a)return allowed(a,owner)&&a.to_status==='approved'&&a.to_access===account.access?{kind:'account',action:a,account}:null;
 }
 const e=await db.prepare("SELECT id,status,access,key_ready_at FROM portal_drive_enrollments WHERE email=? AND status IN ('accepted','registered')").bind(email).first();
 if(!e||!modes.has(e.access)||!e.key_ready_at&&!account||account&&(account.id!==e.id||account.access!==e.access))return null;
 const a=await db.prepare("SELECT id,actor_kind,actor_ref,to_status,to_access,created FROM portal_drive_enrollment_actions WHERE target_id=? ORDER BY to_revision DESC LIMIT 1").bind(e.id).first();
 return allowed(a,owner)&&a.to_status==='accepted'&&a.to_access===e.access?{kind:'enrollment',action:a,account}:null;
}
async function finishInstallation(env,record){
 let confirmed=false;
 try{
  const owner=await verifiedOwner(env),latest=owner&&await intent(env.WORKFLOW_DB,record.email,owner);
  confirmed=!!latest&&latest.kind===record.approval_kind&&latest.action.id===record.approval_id&&latest.action.to_access===record.mode;
 }catch{/* transient check failure never confirms a grant */}
 if(confirmed)await env.DB.prepare('INSERT OR IGNORE INTO workflow_owner_role_confirmations VALUES(?,?)').bind(record.id,new Date().toISOString()).run();
 else await env.DB.prepare('INSERT OR IGNORE INTO workflow_owner_role_reverts VALUES(?,?)').bind(record.id,new Date().toISOString()).run();
 return confirmed;
}
export async function reconcileWorkflowOwnerRoles(env,roster){
 if(!env.DB||!env.WORKFLOW_DB||!Array.isArray(roster?.identities))return 0;
 // Reconcile any previously interrupted cross-D1 post-check before new
 // decisions. The exact timestamp guard prevents reverting a newer change.
 const uncertain=(await env.DB.prepare("SELECT i.* FROM workflow_owner_role_installations i WHERE i.outcome='applied' AND NOT EXISTS(SELECT 1 FROM workflow_owner_role_confirmations c WHERE c.installation_id=i.id) AND NOT EXISTS(SELECT 1 FROM workflow_owner_role_reverts r WHERE r.installation_id=i.id) ORDER BY i.installed_at LIMIT 4").all()).results;
 for(const row of uncertain)await finishInstallation(env,row);
 const owner=await verifiedOwner(env);if(!owner)return 0;
 let applied=0,checked=0;
 // Current exact dedicated roster only, max 12 connections and four actual
 // previously unprocessed approvals per cron. No stale/disconnected grant.
 for(const identity of roster.identities){
  if(checked>=4)break;if(identity.email===owner.email)continue;
  const decision=await intent(env.WORKFLOW_DB,identity.email,owner);if(!decision)continue;
  const {kind,action,account}=decision,id=kind+':'+action.id;
  if(await env.DB.prepare('SELECT 1 AS seen FROM workflow_owner_role_installations WHERE id=?').bind(id).first())continue;
  checked++;
  const key=(await env.DB.prepare("SELECT k.profile,k.email,k.folder_id,k.created FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email WHERE k.email=? LIMIT 2").bind(identity.email).all()).results;
  if(key.length!==1)continue;const k=key[0],grant=await workflowKeyGrant(env,{profile:k.profile,email:k.email,keyCreated:k.created});
  if(!grant||account&&(account.drive_profile!==k.profile||account.owner_ref!==grant.ownerRef))continue;
  const currentOwner=await verifiedOwner(env),latest=currentOwner&&await intent(env.WORKFLOW_DB,k.email,currentOwner);
  if(!latest||latest.kind!==kind||latest.action.id!==action.id||latest.action.to_access!==action.to_access)continue;
  const stamp=new Date().toISOString();
  // The exact immutable decision is consumed once. A newer or non-None
  // Console grant is recorded as preserved, never overwritten or replayed.
  const inserted=await env.DB.prepare("INSERT OR IGNORE INTO workflow_owner_role_installations(id,approval_kind,approval_id,profile,email,folder_id,key_created,mode,approval_created,installed_at,outcome) SELECT ?,?,?,?,?,?,?,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM monitor_permissions m WHERE m.profile=? AND (m.email!=? OR m.mode!='none' OR strftime('%s',m.updated) IS NULL OR CAST(strftime('%s',m.updated) AS INTEGER)>?)) THEN 'preserved' ELSE 'applied' END WHERE EXISTS(SELECT 1 FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email JOIN workflow_drive_membership d ON d.profile=k.profile AND d.email=k.email AND d.folder_id=k.folder_id AND d.key_created=k.created WHERE k.profile=? AND k.email=? AND k.folder_id=? AND k.created=? AND d.connected=1 AND d.observed_at BETWEEN unixepoch()*1000-2100000 AND unixepoch()*1000+5000)").bind(id,kind,action.id,k.profile,k.email,k.folder_id,k.created,action.to_access,action.created,stamp,k.profile,k.email,action.created,k.profile,k.email,k.folder_id,k.created).run();
  if(inserted.meta?.changes!==1)continue;
  const record=await env.DB.prepare('SELECT outcome FROM workflow_owner_role_installations WHERE id=?').bind(id).first();
  if(record?.outcome!=='applied')continue;
  // Cross-D1 acceptance cannot be atomic with Console D1. Recheck after the
  // exact install; if owner/decision changed, revert only our own exact
  // timestamp+mode, not a subsequent independent Console grant.
  if(await finishInstallation(env,{id,email:k.email,approval_kind:kind,approval_id:action.id,mode:action.to_access}))applied++;
 }
 return applied;
}
