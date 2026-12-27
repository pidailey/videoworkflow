import {WorkerEntrypoint} from 'cloudflare:workers';
import {sameConsoleActor} from './console-roles.js';
const cleanId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x);
const safeName=x=>typeof x==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(x);
const stepStates=new Set(['pending','ready','claimed','done','completed','skipped','blocked','approved','cancelled','failed']);
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
// Only a named service-binding RPC export. The public Console fetch handler
// has no public/shared-runs route. Return deliberately limited run status.
export function projectSharedRuns(payload){
 if(typeof payload!=='string'||payload.length>500000)return null;let data;try{data=JSON.parse(payload)}catch{return null}
 if(!Array.isArray(data?.runs)||data.runs.length>100)return null;
 const runs=[];for(const r of data.runs){if(!safeName(r?.run)||!r.steps||typeof r.steps!=='object'||Array.isArray(r.steps))continue;const steps=Object.entries(r.steps).slice(0,30).flatMap(([id,s])=>/^[a-z0-9-]{1,50}$/.test(id)&&stepStates.has(s?.state)?[{id,state:s.state}]:[]);runs.push({name:r.run,format:['short','video','clip'].includes(r.format)?r.format:'workflow',steps})}
 return {runs};
}
export class WorkflowSharedRuns extends WorkerEntrypoint {
 async listSharedRuns(){try{const row=await this.env.DB.prepare("SELECT payload FROM workspace WHERE id='workflow' AND length(payload)<=500000").first();return projectSharedRuns(row?.payload)}catch{return null}}
}
// This handler is called only after the real master-key cookie verified on
// canonical same-origin Console. The optional portal DB is physically separate.
// No account credential columns are selected and no Console roles are changed.
export async function portalAdminApi(req,env,actor,body){
 if(actor?.scope!=='owner'||actor.role!=='full'||!await sameConsoleActor(env.DB,actor))return response({error:'Owner access required'},403);
 if(!env.WORKFLOW_DB)return response({error:'Workflow account portal is not configured.'},503);
 const db=env.WORKFLOW_DB,u=new URL(req.url);
 if(req.method==='GET'){
  const after=u.searchParams.get('after');if([...u.searchParams.keys()].some(k=>k!=='after')||u.searchParams.getAll('after').length>1||after!==null&&!cleanId(after))return response({error:'Invalid cursor'},400);
  const q=await db.prepare('SELECT id,email,status,revision,created,updated FROM portal_accounts WHERE id>? ORDER BY id LIMIT 51').bind(after||'').all();
  if(!await sameConsoleActor(env.DB,actor))return response({error:'Owner access required'},403);
  const rows=q.results.slice(0,50);return response({accounts:rows,next:q.results.length>50?rows.at(-1).id:null});
 }
 if(req.method!=='POST'||u.search||req.headers.get('origin')!==u.origin||!body||Object.keys(body).sort().join(',')!=='action,confirmed,id,revision'||body.confirmed!==true||!cleanId(body.id)||!Number.isSafeInteger(body.revision)||body.revision<1||!['approve','revoke'].includes(body.action))return response({error:'Invalid or unconfirmed action'},400);
 // A fresh owner session recheck immediately before the target CAS. The
 // portal's revoke trigger eliminates only this account's sessions.
 if(!await sameConsoleActor(env.DB,actor))return response({error:'Owner access required'},403);
 const status=body.action==='approve'?'approved':'revoked';const q=await db.prepare("UPDATE portal_accounts SET status=?,revision=revision+1,updated=unixepoch() WHERE id=? AND revision=? AND status!=?").bind(status,body.id,body.revision,status).run();
 return q.meta?.changes===1?response({ok:true,status,revision:body.revision+1}):response({error:'Account changed. Refresh the list before retrying.'},409);
}
