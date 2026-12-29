// Platform privileges never derive from a legacy Full/Read-only workflow grant.
import {resolveConsoleActor} from './console-roles.js';
import {workflowOwnerEmail,auditActor} from './portal-user-admin.js';
import {workflowKeyGrant,portalSessionGrant} from './workflow-key-auth.js';
import {driveIdentityFresh,driveRosterBounds} from './monitor.js';
const isAccountId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{22}$/.test(id);
const eligible=a=>!!a&&a.status==='approved'&&['full','read_only'].includes(a.access);
export function publicPlatformRole(role='user',workspace=false){
 if(!['owner','admin'].includes(role))role='user';
 const tech=role!=='user';
 return {platform_role:role,capabilities:{use_workspace:!!workspace,view_technical:tech,manage_technical:tech,manage_admins:role==='owner'}};
}
export function masterMaintenanceRole(){return publicPlatformRole('admin',true)}
const unsupported=()=>({status:403,body:{error:'Verified platform Owner required.'}});
const conflict=()=>({status:409,body:{error:'Account or role changed. Refresh before retrying.'}});
const invalid=()=>({status:400,body:{error:'Invalid account role request.'}});
const unavailable=()=>({status:503,body:{error:'Platform access temporarily unavailable.'}});
function sameIdentity(a,b){return !!a&&!!b&&a.id===b.id&&a.owner_ref===b.owner_ref&&a.drive_profile===b.drive_profile&&a.email===b.email&&a.revision===b.revision&&a.access===b.access&&a.status===b.status}
const registry=" FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND lower(p.email)=k.email WHERE p.active=1 AND k.profile=? AND k.email=? AND "+driveIdentityFresh('k')+" AND (SELECT count(*) FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=k.email)=1";
async function registration(env,a){
 if(!eligible(a)||!isAccountId(a.id)||!env.DB||!env.WORKFLOW_DB)return null;
 const k=await env.DB.prepare('SELECT k.folder_id,k.created'+registry).bind(a.drive_profile,a.email,...driveRosterBounds()).first();
 if(!k||a.key_created&&k.created!==a.key_created)return null;
 const grant=await workflowKeyGrant(env,{profile:a.drive_profile,email:a.email,keyCreated:k.created});
 return grant&&grant.ownerRef===a.owner_ref&&grant.email===a.email&&grant.profile===a.drive_profile&&['full','read_only'].includes(grant.access)?k:null;
}
async function stored(env,a){return await env.DB.prepare('SELECT enabled,revision,account_revision,profile,email,folder_id,owner_ref FROM platform_admin_grants WHERE account_id=?').bind(a.id).first()}
function sameBinding(s,a,k){return s&&s.profile===a.drive_profile&&s.email===a.email&&s.owner_ref===a.owner_ref&&s.account_revision===a.revision&&s.folder_id===k?.folder_id}
export async function accountPlatformRole(env,a){
 const normal=publicPlatformRole('user',eligible(a));
 if(!eligible(a))return normal;
 const k=await registration(env,a);if(!k)return publicPlatformRole();
 if(a.email===workflowOwnerEmail(env)&&a.access==='full')return {...publicPlatformRole('owner',true),account:a,folder:k.folder_id,generation:k.created,grantRevision:0};
 const s=await stored(env,a);
 return {...publicPlatformRole(s?.enabled===1&&sameBinding(s,a,k)?'admin':'user',true),account:a,folder:k.folder_id,generation:k.created,grantRevision:s?.revision||0};
}
export async function platformFromPortal(env,auth){const a=await portalSessionGrant(env,auth);return a?accountPlatformRole(env,a):null}
export async function platformFromConsole(env,actor){
 if(actor?.scope==='owner')return masterMaintenanceRole();
 if(actor?.scope!=='drive'||!env.WORKFLOW_DB)return publicPlatformRole('user',false);
 const a=await env.WORKFLOW_DB.prepare("SELECT id,email,drive_profile,owner_ref,status,access,revision FROM portal_key_accounts WHERE drive_profile=? AND status='approved'").bind(actor.profile).first();
 if(!a||!['full','read_only'].includes(actor.role)||!['full','read_only'].includes(a.access))return publicPlatformRole('user',false);
 // Preserve the narrower independent workflow grant, not the stronger one.
 if(actor.role!=='full')a.access='read_only';
 const role=await accountPlatformRole(env,{...a,key_created:actor.keyCreated});return {...role,consoleSession:actor.id,consoleRoleUpdated:actor.roleUpdated};
}
export const onlyPublic=p=>({platform_role:p?.platform_role||'user',capabilities:p?.capabilities||publicPlatformRole().capabilities});
export const samePlatform=(a,b)=>!!a&&!!b&&a.platform_role===b.platform_role&&a.grantRevision===b.grantRevision&&a.folder===b.folder&&a.generation===b.generation&&(!a.account&&!b.account||sameIdentity(a.account,b.account));
export async function platformAdmins(env,current,method,body=null,after=''){
 const p=await current();
 if(p?.platform_role!=='owner'||!p.account||!env.WORKFLOW_DB||!env.DB)return unsupported();
 const fresh=async()=>samePlatform(p,await current());
 if(method==='GET'){
  if(after!==''&&!isAccountId(after))return invalid();
  const rows=(await env.WORKFLOW_DB.prepare("SELECT id,email,drive_profile,owner_ref,access,revision FROM portal_key_accounts WHERE status='approved' AND access!='none' AND id>? ORDER BY id LIMIT 51").bind(after).all()).results;
  if(!Array.isArray(rows))return unavailable();
  const page=rows.slice(0,50);let byId=new Map();
  if(page.length){const stored=(await env.DB.prepare('SELECT account_id,enabled,revision,account_revision,profile,email,owner_ref FROM platform_admin_grants WHERE account_id IN ('+page.map(()=>'?').join(',')+')').bind(...page.map(x=>x.id)).all()).results;
   if(!Array.isArray(stored))return unavailable();byId=new Map(stored.map(s=>[s.account_id,s]));}
  if(!await fresh())return unsupported();
  return {status:200,body:{accounts:page.map(a=>{const s=byId.get(a.id);return {id:a.id,email:a.email,platform_role:a.id===p.account.id?'owner':s?.enabled===1&&s.profile===a.drive_profile&&s.email===a.email&&s.owner_ref===a.owner_ref&&s.account_revision===a.revision?'admin':'user',revision:s?.revision||0}}),next:rows.length>50?page.at(-1).id:null}};
 }
 if(method!=='POST'||!body||typeof body!=='object'||Object.keys(body).sort().join(',')!=='account_id,confirmed,expected_revision,role'||body.confirmed!==true||!isAccountId(body.account_id)||!['admin','user'].includes(body.role)||!Number.isSafeInteger(body.expected_revision)||body.expected_revision<0||after)return invalid();
 if(body.account_id===p.account.id)return unsupported();
 const target=await env.WORKFLOW_DB.prepare("SELECT id,email,drive_profile,owner_ref,status,access,revision FROM portal_key_accounts WHERE id=? AND status='approved' AND access!='none'").bind(body.account_id).first();
 if(!target||target.email===workflowOwnerEmail(env))return conflict();
 const k=await registration(env,target);if(!k)return conflict();
 const old=await stored(env,target),expected=body.expected_revision,enabled=Number(body.role==='admin');
 if((old?.revision||0)!==expected||Boolean(old?.enabled&&sameBinding(old,target,k))===!!enabled)return conflict();
 if(!await fresh())return unsupported();
 const actor=(await auditActor('portal',p.account.id)).ref, args=[target.id,target.owner_ref,target.drive_profile,target.email,k.folder_id,target.revision,enabled,expected+1,actor];
 // Same-D1 check of both exact registration generations inside the write.
 const eligibleGrant=" AND EXISTS(SELECT 1 FROM monitor_permissions m WHERE m.profile=k.profile AND m.email=k.email AND m.mode IN ('read_only','full'))";
 const fullOwnerGrant=" AND EXISTS(SELECT 1 FROM monitor_permissions m WHERE m.profile=k.profile AND m.email=k.email AND m.mode='full'"+(p.consoleSession?' AND m.updated=?':'')+')';
 const ownerSession=p.consoleSession?' AND EXISTS(SELECT 1 FROM drive_access_sessions s WHERE s.id=? AND s.expires>unixepoch() AND s.profile=k.profile AND s.email=k.email AND s.key_created=k.created)':'';
 const exists=(extra='')=>'EXISTS(SELECT 1'+registry+' AND k.folder_id=? AND k.created=?'+extra+')';
 const guardArgs=a=>[a.drive_profile,a.email,...driveRosterBounds()];
 const write=await env.DB.prepare('INSERT INTO platform_admin_grants(account_id,owner_ref,profile,email,folder_id,account_revision,enabled,revision,updated,actor_ref) SELECT ?,?,?,?,?,?,?,?,unixepoch(),? WHERE '+exists(eligibleGrant)+' AND '+exists(fullOwnerGrant+ownerSession)+' AND COALESCE((SELECT revision FROM platform_admin_grants WHERE account_id=?),0)=? ON CONFLICT(account_id) DO UPDATE SET owner_ref=excluded.owner_ref,profile=excluded.profile,email=excluded.email,folder_id=excluded.folder_id,account_revision=excluded.account_revision,enabled=excluded.enabled,revision=excluded.revision,updated=excluded.updated,actor_ref=excluded.actor_ref WHERE platform_admin_grants.revision=? RETURNING revision')
  .bind(...args,...guardArgs(target),k.folder_id,k.created,...guardArgs(p.account),p.folder,p.generation,...(p.consoleSession?[p.consoleRoleUpdated,p.consoleSession]:[]),target.id,expected,expected).first();
 if(!write||write.revision!==expected+1)return conflict();
 // SQL cannot join these two D1 databases. Do not acknowledge a stale grant:
 // remove only this exact new grant if actor or target changed; never reverse a
 // demotion or overwrite a later Owner decision. Target revision also gates use.
 const targetNow=await env.WORKFLOW_DB.prepare("SELECT id,email,drive_profile,owner_ref,status,access,revision FROM portal_key_accounts WHERE id=?").bind(target.id).first();
 if(!sameIdentity(target,targetNow)||!await fresh()){
  if(enabled)await env.DB.prepare("UPDATE platform_admin_grants SET enabled=0,revision=revision+1,updated=unixepoch(),actor_ref=printf('%064d',0) WHERE account_id=? AND revision=? AND actor_ref=? AND enabled=1").bind(target.id,write.revision,actor).run();
  return {status:409,body:{error:'Authority changed. Refresh to verify; do not retry automatically.'}};
 }
 return {status:200,body:{ok:true,platform_role:body.role,revision:write.revision}};
}

// Re-evaluate a deferred technical operation at the instant of use.
export async function liveTechnicalSession(env,id){
 if(!env?.DB||!env.WORKFLOW_DB||typeof id!=='string'||!/^[0-9a-f]{64}$/.test(id))return null;
 const a=await resolveConsoleActor(env.DB,'drive',id);if(a?.role!=='full')return null;
 const p=await platformFromConsole(env,a);return p.capabilities.manage_technical?{...a,workflowRole:a.role,platformSnapshot:p}:null;
}
