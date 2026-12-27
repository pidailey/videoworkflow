import {WorkerEntrypoint} from 'cloudflare:workers';
import {sameConsoleActor} from './console-roles.js';
import {projectCloudflare} from './monitor.js';
const cleanId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x);
const safeName=x=>typeof x==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(x);
const agents=new Set(['Gemini','ChatGPT','Muse','Claude','Unassigned']);
// Canonical workflow step assignments, matching studio.statusFor (including clip-specific assignments).
const defaultAgents=Object.freeze({'01-research':'Gemini','02-hooks':'ChatGPT','03-script':'Gemini','04-critic':'ChatGPT','05-reference':'Muse','06-art':'Claude','07-voice':'Gemini','08-motion':'Muse','09-render-qa':'Muse','10-package':'ChatGPT','11-quality-check':'Muse','12-upload':'Claude'});
function assignedAgent(r,id,s){
 const v=s.agent||r.agent_overrides?.[id]||(r.format==='clip'&&['01-research','03-script'].includes(id)?'Muse':Object.hasOwn(defaultAgents,id)?defaultAgents[id]:'Unassigned');
 return agents.has(v)?{agent:v}:{};
}
const roles=new Set(['none','read_only','full']);
const stepStates=new Set(['pending','ready','claimed','done','completed','skipped','blocked','approved','cancelled','failed']);
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
// Only a named service-binding RPC export. The public Console fetch handler
// has no public/shared-runs route. Return deliberately limited run status.
export function projectSharedRuns(payload){
 if(typeof payload!=='string'||payload.length>500000)return null;let data;try{data=JSON.parse(payload)}catch{return null}
 if(!Array.isArray(data?.runs)||data.runs.length>100)return null;
 const runs=[];for(const r of data.runs){if(!safeName(r?.run)||!r.steps||typeof r.steps!=='object'||Array.isArray(r.steps))continue;const steps=Object.entries(r.steps).slice(0,30).flatMap(([id,s])=>/^[a-z0-9-]{1,50}$/.test(id)&&stepStates.has(s?.state)?[{id,state:s.state,...assignedAgent(r,id,s)}]:[]);runs.push({name:r.run,format:['short','video','clip'].includes(r.format)?r.format:'workflow',steps})}
 return {runs};
}
// Remove private resource-level details from the already validated monitor snapshot.
export function projectSharedResources(row){
 const m=projectCloudflare(row);if(m.status!=='ok')return {status:'pending'};
 const {status,checkedAt,syncedAt,window}=m;const out={status,checkedAt,syncedAt};
 if(window)out.window=window;
 if(m.workers){const {count,today,last24h}=m.workers;out.workers={...(count===undefined?{}:{count}),...(today?{today}:{}),...(last24h?{last24h}:{})}}
 if(m.d1){const {count,storageBytes}=m.d1;out.d1={...(count===undefined?{}:{count}),...(storageBytes===undefined?{}:{storageBytes})}}
 const raw=JSON.parse(row.payload);
 if(Array.isArray(raw.deployments)&&raw.deployments.length<=10&&Array.isArray(m.deployments))out.deployments=m.deployments.map(({at,source})=>({at,source}));
 if(Array.isArray(raw.cron)&&raw.cron.length<=20&&Array.isArray(m.cron))out.cron={count:m.cron.length};
 if(m.build)out.build=m.build;
 if(m.limits)out.limits=m.limits;
 return out;
}
export class WorkflowSharedRuns extends WorkerEntrypoint {
 async listSharedRuns(){try{const row=await this.env.DB.prepare("SELECT payload FROM workspace WHERE id='workflow' AND length(payload)<=500000").first();return projectSharedRuns(row?.payload)}catch{return null}}
 async sharedResources(){try{const row=await this.env.DB.prepare("SELECT payload,updated FROM workspace WHERE id='cloudflare_stats' AND length(payload)<=500000").first();return projectSharedResources(row)}catch{return null}}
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
  const q=await db.prepare("SELECT id,email,status,CASE WHEN status='approved' THEN access ELSE 'none' END AS access,revision,created,updated FROM portal_accounts WHERE id>? ORDER BY id LIMIT 51").bind(after||'').all();
  if(!await sameConsoleActor(env.DB,actor))return response({error:'Owner access required'},403);
  const rows=q.results.slice(0,50);return response({accounts:rows,next:q.results.length>50?rows.at(-1).id:null});
 }
 const keys=body&&typeof body==='object'&&!Array.isArray(body)?Object.keys(body).sort().join(','):'';
 const roleAction=body?.action==='access'||body?.action==='approve';
 const explicit=keys==='access,action,confirmed,id,revision';
 if(req.method!=='POST'||u.search||req.headers.get('origin')!==u.origin||!body||!(explicit&&roleAction&&roles.has(body.access)||keys==='action,confirmed,id,revision'&&['approve','revoke'].includes(body.action))||body.confirmed!==true||!cleanId(body.id)||!Number.isSafeInteger(body.revision)||body.revision<1)return response({error:'Invalid or unconfirmed action'},400);
 // Recheck the real owner immediately before a revision-guarded mutation.
 if(!await sameConsoleActor(env.DB,actor))return response({error:'Owner access required'},403);
 const status=body.action==='revoke'?'revoked':'approved',access=body.action==='revoke'?'none':body.access||'none';
 const q=body.action==='access'
  ?await db.prepare("UPDATE portal_accounts SET access=?,revision=revision+1,updated=unixepoch() WHERE id=? AND revision=? AND status='approved' AND access!=?").bind(access,body.id,body.revision,access).run()
  :await db.prepare("UPDATE portal_accounts SET status=?,access=?,revision=revision+1,updated=unixepoch() WHERE id=? AND revision=? AND status!=?").bind(status,access,body.id,body.revision,status).run();
 return q.meta?.changes===1?response({ok:true,status,access,revision:body.revision+1}):response({error:'Account changed. Refresh the list before retrying.'},409);
}
