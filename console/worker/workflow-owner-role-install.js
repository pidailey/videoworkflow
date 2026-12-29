// Reconcile immutable owner decisions and exact dedicated connection
// authorizations. Provider default is Full only when no Console role exists;
// an explicit owner decision may fill None but never replay or downgrade.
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
function allowed(a,owner){return owner&&a&&['portal','console_drive'].includes(a.actor_kind)&&hex(a.actor_ref)&&a.actor_ref===owner[a.actor_kind]&&modes.has(a.to_access)}
async function intent(db,email,owner,roster=null){
 const account=await db.prepare("SELECT id,status,access,owner_ref,drive_profile FROM portal_key_accounts WHERE email=?").bind(email).first();
 if(account&&account.status!=='approved')return null;
 if(account){
  const a=await db.prepare("SELECT id,actor_kind,actor_ref,to_status,to_access,created FROM portal_key_access_actions WHERE target_id=? ORDER BY to_revision DESC LIMIT 1").bind(account.id).first();
  if(a)return allowed(a,owner)&&a.to_status==='approved'&&a.to_access===account.access?{kind:'account',source:'manual_owner',action:a,account}:null;
 }
 const e=await db.prepare("SELECT id,status,access,key_ready_at,provider_profile,auth_config_id FROM portal_drive_enrollments WHERE email=? AND status IN ('accepted','registered')").bind(email).first();
 if(!e||!modes.has(e.access)||!e.key_ready_at&&!account||account&&(account.id!==e.id||account.access!==e.access))return null;
 const a=await db.prepare("SELECT id,actor_kind,actor_ref,to_status,to_access,created FROM portal_drive_enrollment_actions WHERE target_id=? ORDER BY to_revision DESC LIMIT 1").bind(e.id).first();
 if(a)return allowed(a,owner)&&a.to_status==='accepted'&&a.to_access===e.access?{kind:'enrollment',source:'manual_owner',action:a,account}:null;
 // This immutable receipt proves provider connection authorization, not a
 // human owner action. A later explicit owner action always takes priority.
 if(e.access!=='full'||(roster&&(!roster.identities.some(x=>x.email===email&&x.profile===e.provider_profile)||roster.authConfig!==e.auth_config_id)))return null;
 const connected=await db.prepare("SELECT id,created FROM portal_drive_connection_authorizations WHERE enrollment_id=? AND email=? AND auth_config_id=?").bind(e.id,email,e.auth_config_id).first();
 return connected?{kind:'enrollment',source:'provider_connection',action:{...connected,to_access:'full'},account}:null;
}
async function finishInstallation(env,record){
 let confirmed=false;
 try{
  const owner=record.authorization_source==='provider_connection'?null:await verifiedOwner(env),latest=await intent(env.WORKFLOW_DB,record.email,owner);
  confirmed=!!latest&&latest.kind===record.approval_kind&&latest.source===record.authorization_source&&latest.action.id===record.approval_id&&latest.action.to_access===record.mode;
 }catch{/* transient check failure never confirms a grant */}
 if(confirmed)await env.DB.prepare('INSERT OR IGNORE INTO workflow_owner_role_confirmations VALUES(?,?)').bind(record.id,new Date().toISOString()).run();
 else await env.DB.prepare('INSERT OR IGNORE INTO workflow_owner_role_reverts VALUES(?,?)').bind(record.id,new Date().toISOString()).run();
 return confirmed;
}
export async function reconcileWorkflowOwnerRoles(env,roster,scope=null){
 if(!env.DB||!env.WORKFLOW_DB||!Array.isArray(roster?.identities))return 0;
 // Reconcile any previously interrupted cross-D1 post-check before new
 // decisions. The exact timestamp guard prevents reverting a newer change.
 const guard=scope?.guard|| (async()=>true);
 if(scope?.targetOnly&&roster.identities.length!==1)return 0;
 if(!await guard())return 0;
 const uncertainQuery="SELECT i.* FROM workflow_owner_role_installations i WHERE i.outcome='applied' AND NOT EXISTS(SELECT 1 FROM workflow_owner_role_confirmations c WHERE c.installation_id=i.id) AND NOT EXISTS(SELECT 1 FROM workflow_owner_role_reverts r WHERE r.installation_id=i.id)"+(scope?.targetOnly?" AND i.email=?":"")+(scope?.manualOnly?" AND i.authorization_source='manual_owner'":"")+" ORDER BY i.installed_at LIMIT 4";
 const uncertainStmt=env.DB.prepare(uncertainQuery);
 const uncertain=(await (scope?.targetOnly?uncertainStmt.bind(roster.identities[0].email):uncertainStmt).all()).results;
 for(const row of uncertain){if(!await guard())return 0;await finishInstallation(env,row)}
 const ownerEmail=workflowOwnerEmail(env);if(!ownerEmail)return 0;
 const owner=await verifiedOwner(env);
 let applied=0,checked=0;
 // Current exact dedicated roster only, max 12 connections and four actual
 // previously unprocessed approvals per cron. No stale/disconnected grant.
 for(const identity of roster.identities){
  if(checked>=4||!await guard())break;if(identity.email===ownerEmail)continue;
  const decision=await intent(env.WORKFLOW_DB,identity.email,owner,roster);if(!decision||scope?.manualOnly&&decision.source!=='manual_owner')continue;
  const {kind,source,action,account}=decision,id=(source==='provider_connection'?'connection':kind)+':'+action.id;
  if(await env.DB.prepare('SELECT 1 AS seen FROM workflow_owner_role_installations WHERE id=?').bind(id).first())continue;
  checked++;
  const key=(await env.DB.prepare("SELECT k.profile,k.email,k.folder_id,k.created FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email WHERE k.email=? LIMIT 2").bind(identity.email).all()).results;
  if(key.length!==1)continue;const k=key[0],grant=await workflowKeyGrant(env,{profile:k.profile,email:k.email,keyCreated:k.created});
  if(!grant||account&&(account.drive_profile!==k.profile||account.owner_ref!==grant.ownerRef))continue;
  const currentOwner=source==='provider_connection'?null:await verifiedOwner(env),latest=await intent(env.WORKFLOW_DB,k.email,currentOwner,roster);
  if(!latest||latest.kind!==kind||latest.source!==source||latest.action.id!==action.id||latest.action.to_access!==action.to_access||!await guard())continue;
  const stamp=new Date().toISOString();
  // The exact immutable decision is consumed once. A newer or non-None
  // Console grant is recorded as preserved, never overwritten or replayed.
  const inserted=await env.DB.prepare("INSERT OR IGNORE INTO workflow_owner_role_installations(id,approval_kind,approval_id,profile,email,folder_id,key_created,mode,approval_created,installed_at,authorization_source,outcome) SELECT ?,?,?,?,?,?,?,?,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM monitor_permissions m WHERE m.profile=? AND (?='provider_connection' OR m.email!=? OR m.mode!='none' OR strftime('%s',m.updated) IS NULL OR CAST(strftime('%s',m.updated) AS INTEGER)>?)) THEN 'preserved' ELSE 'applied' END WHERE EXISTS(SELECT 1 FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email JOIN workflow_drive_membership d ON d.profile=k.profile AND d.email=k.email AND d.folder_id=k.folder_id AND d.key_created=k.created WHERE k.profile=? AND k.email=? AND k.folder_id=? AND k.created=? AND d.connected=1 AND d.observed_at BETWEEN unixepoch()*1000-2100000 AND unixepoch()*1000+5000)").bind(id,kind,action.id,k.profile,k.email,k.folder_id,k.created,action.to_access,action.created,stamp,source,k.profile,source,k.email,action.created,k.profile,k.email,k.folder_id,k.created).run();
  if(inserted.meta?.changes!==1)continue;
  const record=await env.DB.prepare('SELECT outcome FROM workflow_owner_role_installations WHERE id=?').bind(id).first();
  if(record?.outcome!=='applied')continue;
  // Cross-D1 acceptance cannot be atomic with Console D1. Recheck after the
  // exact install; if owner/decision changed, revert only our own exact
  // timestamp+mode, not a subsequent independent Console grant.
  if(await finishInstallation(env,{id,email:k.email,approval_kind:kind,approval_id:action.id,mode:action.to_access,authorization_source:source}))applied++;
 }
 return applied;
}
