// Shared public-contract helper, bundled separately into Portal and Console.
// The caller supplies verified auth callbacks only; never deserialize a SQL
// guard, actor, identity, role, or credentials from client input.
// Explicit private Worker binding; never infer approval authority from a Full role.
export function workflowOwnerEmail(env){
 const email=env?.WORKFLOW_OWNER_EMAIL;
 return typeof email==='string'&&email.length<=254&&email===email.toLowerCase()&&/^[a-z0-9][a-z0-9._+%-]*@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(email)&&!email.includes('..')?email:null;
}
const cleanId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x);
const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const roles=new Set(['none','read_only','full']);
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
const forbidden=()=>response({error:'Workflow owner approval authority required'},403);
const changed=()=>response({error:'Account changed. Refresh the list before retrying.'},409);
const unavailable=()=>response({error:'User access management temporarily unavailable'},503);
export async function auditActor(kind,identity){
 if(!['portal','console_drive','console_master'].includes(kind)||typeof identity!=='string'||!identity||identity.length>300)return null;
 const ref=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('portal-access-audit:v1:'+kind+':'+identity))),b=>b.toString(16).padStart(2,'0')).join('');
 return {kind,ref};
}
export async function portalUserAdmin(req,db,auth,body){
 const ownerEmail=workflowOwnerEmail({WORKFLOW_OWNER_EMAIL:auth?.ownerEmail});
 if(!ownerEmail||!auth||!await auth.current())return forbidden();
 if(!db)return unavailable();
 const u=new URL(req.url);if(req.headers.get('origin')&&req.headers.get('origin')!==u.origin)return forbidden();
 if(req.method==='GET'){
  const after=u.searchParams.get('after'),filter=u.searchParams.get('status')??'all';
  if([...u.searchParams.keys()].some(k=>!['after','status'].includes(k))||u.searchParams.getAll('after').length>1||u.searchParams.getAll('status').length>1||after!==null&&!cleanId(after)||!['pending','all'].includes(filter))return response({error:'Invalid filter or cursor'},400);
  const list=await db.prepare("SELECT * FROM (SELECT id,email,status,CASE WHEN status='approved' THEN access ELSE 'none' END AS access,revision,created,updated,0 AS awaiting_key,0 AS awaiting_verification FROM portal_key_accounts UNION ALL SELECT e.id,e.email,CASE WHEN e.status='accepted' THEN 'approved' ELSE e.status END AS status,e.access,e.revision,e.created,e.updated,CASE WHEN e.key_ready_at IS NULL THEN 1 ELSE 0 END AS awaiting_key,CASE WHEN e.status='accepted' AND e.key_ready_at IS NOT NULL THEN 1 ELSE 0 END AS awaiting_verification FROM portal_drive_enrollments e WHERE e.status!='registered' AND NOT EXISTS(SELECT 1 FROM portal_key_accounts a WHERE a.email=e.email)) WHERE id>? AND (?='all' OR status='pending') ORDER BY id LIMIT 51").bind(after||'',filter).all();
  const count=await db.prepare("SELECT (SELECT COUNT(*) FROM portal_key_accounts WHERE status='pending')+(SELECT COUNT(*) FROM portal_drive_enrollments e WHERE e.status='pending' AND NOT EXISTS(SELECT 1 FROM portal_key_accounts a WHERE a.email=e.email)) AS n").first();
  if(!await auth.current())return forbidden();
  if(!Array.isArray(list.results)||!Number.isSafeInteger(count?.n)||count.n<0)return unavailable();
  const rows=list.results.slice(0,50).map(({awaiting_key,awaiting_verification,...a})=>({...a,protected:a.email===ownerEmail,...(awaiting_key?{awaiting_key:true}:{}),...(awaiting_verification?{awaiting_verification:true}:{})}));return response({accounts:rows,next:list.results.length>50?rows.at(-1).id:null,pendingCount:count.n});
 }
 const keys=body&&typeof body==='object'&&!Array.isArray(body)?Object.keys(body).sort().join(','):'';
 const roleAction=body?.action==='access'||body?.action==='approve',explicit=keys==='access,action,confirmed,id,revision';
 if(req.method!=='POST'||u.search||req.headers.get('origin')!==u.origin||!body||!(explicit&&roleAction&&roles.has(body.access)||keys==='action,confirmed,id,revision'&&['approve','revoke'].includes(body.action))||body.confirmed!==true||!cleanId(body.id)||!Number.isSafeInteger(body.revision)||body.revision<1)return response({error:'Invalid or unconfirmed action'},400);
 const actor=auth.audit;if(!actor||!['portal','console_drive'].includes(actor.kind)||!hex64(actor.ref))return forbidden();
 const status=body.action==='revoke'?'revoked':'approved',access=body.action==='revoke'?'none':body.access||'none';
 const predicate=body.action==='access'?"status='approved' AND access!=?":body.action==='approve'?"status='revoked'":"status!='revoked'";
 // For portal authentication, this is an exact same-D1 session/account/revision
 // guard inside INSERT ... SELECT. For separate Console D1, current() checks
 // the verified exact owner immediately before this single audited mutation.
 // The two databases cannot share a transaction; never retry ambiguous/racing writes.
 const guard=auth.atomic;
 if(!guard||typeof guard.sql!=='string'||!Array.isArray(guard.params)||!await auth.current())return forbidden();
 const actionId=crypto.randomUUID();
 // Pending provider enrollments have no key/verifier or account session.
 // Owner acceptance is an audited CAS, never a key generation or grant.
 const enrollment=await db.prepare("SELECT id FROM portal_drive_enrollments e WHERE e.id=? AND e.status!='registered' AND NOT EXISTS(SELECT 1 FROM portal_key_accounts a WHERE a.email=e.email)").bind(body.id).first();
 if(enrollment){
  const es=body.action==='revoke'?'revoked':'accepted',ep=body.action==='access'?"status='accepted' AND access!=?":body.action==='approve'?"status='revoked'":"status!='revoked'";
  if(!await auth.current())return forbidden();
  const q=await db.prepare("INSERT INTO portal_drive_enrollment_actions(id,actor_kind,actor_ref,target_id,action,from_status,from_access,from_revision,to_status,to_access,to_revision,created) SELECT ?,?,?,id,?,status,access,revision,?,?,revision+1,unixepoch() FROM portal_drive_enrollments WHERE id=? AND revision=? AND email!=? AND status!='registered' AND ("+ep+") AND ("+guard.sql+") RETURNING id").bind(actionId,actor.kind,actor.ref,body.action,es,access,body.id,body.revision,ownerEmail,...(body.action==='access'?[access]:[]),...guard.params).first();
  if(q?.id!==actionId){if(!await auth.current())return forbidden();return changed()}
  if(!await auth.current())return response({error:'Access changed while request was processed. Refresh; do not retry automatically.'},409);
  return response({ok:true,status,access,revision:body.revision+1,awaiting_key:true});
 }
 const q=await db.prepare("INSERT INTO portal_key_access_actions(id,actor_kind,actor_ref,target_id,action,from_status,from_access,from_revision,to_status,to_access,to_revision,created) SELECT ?,?,?,id,?,status,access,revision,?,?,revision+1,unixepoch() FROM portal_key_accounts WHERE id=? AND revision=? AND email!=? AND ("+predicate+") AND ("+guard.sql+") RETURNING id").bind(actionId,actor.kind,actor.ref,body.action,status,access,body.id,body.revision,ownerEmail,...(body.action==='access'?[access]:[]),...guard.params).first();
 if(q?.id!==actionId){if(!await auth.current())return forbidden();return changed()}
 // The sole owner account is protected from these actions; a
 // separate actor role change after cross-D1 action yields no privileged data
 // and no retry. The immutable audit remains the authority for outcome.
 if(body.id!==auth.selfId&&!await auth.current())return response({error:'Access changed while request was processed. Refresh; do not retry automatically.'},409);
 return response({ok:true,status,access,revision:body.revision+1});
}
