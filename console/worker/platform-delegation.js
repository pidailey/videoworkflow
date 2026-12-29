// Private execution-time authority for already-claimed technical refresh work.
// This is not a queue/claim API and cannot dispatch work or grant permissions.
import {liveTechnicalSession} from './platform-role-policy.js';
import {delegatedRequestGuard} from './console-roles.js';
import {technicalAllowed,driveRosterBounds} from './monitor.js';
export function platformStamp(actor){
 const p=actor?.platformSnapshot;
 if(!p?.account||!['admin','owner'].includes(p.platform_role)||actor.role!=='full')return null;
 return JSON.stringify({role:p.platform_role,account:p.account.id,owner:p.account.owner_ref,
  accountRevision:p.account.revision,grantRevision:p.grantRevision});
}
export async function preapplyPlatformRefresh(env,id,claim){
 if(!env?.DB||!env.WORKFLOW_DB||typeof id!=='string'||!id||id.length>200||typeof claim!=='string'||!claim||claim.length>200)return null;
 const query="SELECT id,profile,run,revision,kind,value,created,actor_run_head,actor_session,actor_platform FROM requests WHERE id=? AND status='applying' AND kind='refresh' AND actor_session IS NOT NULL AND claim_id=? AND claim_expires>unixepoch() AND "+delegatedRequestGuard;
 const read=()=>env.DB.prepare(query).bind(id,claim).first();
 const row=await read();if(!row)return null;
 const a=await liveTechnicalSession(env,row.actor_session);if(!a||platformStamp(a)!==row.actor_platform||!await technicalAllowed(env.DB,a,driveRosterBounds(),true))return null;
 const last=await read();if(!last||last.actor_session!==row.actor_session||last.actor_platform!==row.actor_platform||platformStamp(await liveTechnicalSession(env,row.actor_session))!==row.actor_platform)return null;
 const {actor_session,actor_platform,...publicRequest}=last;return publicRequest;
}
