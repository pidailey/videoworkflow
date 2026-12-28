import {WorkerEntrypoint} from 'cloudflare:workers';
import {sameConsoleActor} from './console-roles.js';
import {projectCloudflare} from './monitor.js';
import {manualV5,manualAssignment,manualReady} from './manual-assignment.js';
import {projectRunCreative} from './creative-projection.js';
import {runFreshness} from './native-sync.js';
import {readLivePlanSource} from './live-plan-source.js';
import {canonicalManualAssign,manualAssignmentAvailable} from './canonical-manual-assignment.js';
import {auditActor,portalUserAdmin} from './portal-user-admin.js';
const safeName=x=>typeof x==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(x);
const agents=new Set(['Gemini','ChatGPT','Muse','Claude','Unassigned']);
// Canonical workflow step assignments, matching studio.statusFor (including clip-specific assignments).
const defaultAgents=Object.freeze({'01-research':'Gemini','02-hooks':'ChatGPT','03-script':'Gemini','04-critic':'ChatGPT','05-reference':'Muse','06-art':'Claude','07-voice':'Gemini','08-motion':'Muse','09-render-qa':'Muse','10-package':'ChatGPT','11-quality-check':'Muse','12-upload':'Claude'});
function assignedAgent(r,id,s){
 if(manualV5(r)){const a=manualAssignment(r,id);return {agent:a?.agent||"Unassigned",...(a?.mode==='manual_external'?{assignment_mode:'manual_external'}:{})}};
 const v=s.agent||r.agent_overrides?.[id]||(r.format==='clip'&&['01-research','03-script'].includes(id)?'Muse':Object.hasOwn(defaultAgents,id)?defaultAgents[id]:'Unassigned');
 return agents.has(v)?{agent:v}:{};
}
const stepStates=new Set(['pending','ready','claimed','done','completed','skipped','blocked','approved','cancelled','failed']);
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
// Only a named service-binding RPC export. The public Console fetch handler
// has no public/shared-runs route. Return deliberately limited run status.
function projectRuns(data){
 if(!Array.isArray(data?.runs)||data.runs.length>100)return null;
 const runs=[];for(let r of data.runs){if(r?.version===6){try{r=projectRunCreative(r)}catch{return null}}if(!safeName(r?.run)||!r.steps||typeof r.steps!=='object'||Array.isArray(r.steps))continue;const steps=Object.entries(r.steps).slice(0,30).flatMap(([id,s])=>/^[a-z0-9-]{1,50}$/.test(id)&&stepStates.has(s?.state)?[{id,state:manualV5(r)&&s.state==="ready"&&!manualReady(r,id)?"pending":s.state,...assignedAgent(r,id,s)}]:[]);runs.push({name:r.run,format:['short','video','clip'].includes(r.format)?r.format:'workflow',...(Number.isSafeInteger(r.version)&&r.version>=2&&r.version<=6?{version:r.version}:{}),...(Number.isSafeInteger(r.revision)&&r.revision>=1?{revision:r.revision}:{}),steps})}
 return {runs};
}
export function projectSharedRuns(payload){
 if(typeof payload!=='string'||payload.length>500000)return null;try{return projectRuns(JSON.parse(payload))}catch{return null}
}
// Only the proven safe projection and an exact SHA-256 of its source are memoized.
// Always read the database first and check dynamic freshness; no time-based cache,
// raw workspace retention, principal data, or cache-dependent authorization.
let sharedProjection=null;
async function sharedRunProjection(payload){
 if(typeof payload!=='string'||payload.length>500000)return null;
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload))),b=>b.toString(16).padStart(2,'0')).join('');
 if(sharedProjection?.digest===digest)return sharedProjection;
 const data=JSON.parse(payload),safe=projectRuns(data);if(!safe)return null;
 const revisions=data.runs.map(r=>({run:r?.run,revision:r?.revision}));
 sharedProjection={digest,safe,revisions};return sharedProjection;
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
 async listSharedRuns(){try{const row=await this.env.DB.prepare("SELECT payload FROM workspace WHERE id='workflow' AND length(payload)<=500000").first();const p=await sharedRunProjection(row?.payload);if(!p)return null;return {...structuredClone(p.safe),runFreshness:await runFreshness(this.env.DB,p.revisions)}}catch{return null}}
 async livePlanSource(run){return readLivePlanSource(this.env.DB,run)}
 // Combined private read avoids a separate readiness round-trip; only
 // a verified exact source is returned and no account status is cached.
 async livePlanReview(run){return {source:await readLivePlanSource(this.env.DB,run),manual_available:manualAssignmentAvailable(this.env)}}
 async manualAssignmentStatus(){return {available:manualAssignmentAvailable(this.env)}}
 async publishManualAssignment(run,body,auth){
  // Private named service-binding RPC, independent of public browser routes.
  // Only the hashed session verifier is forwarded, never cookie/password.
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision)||!this.env.WORKFLOW_DB)return {status:403,body:{ok:false,error:'Access denied.'}};
  const recheck=async()=>{const a=await this.env.WORKFLOW_DB.prepare("SELECT a.id FROM portal_sessions s JOIN portal_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.id=? AND a.status='approved' AND a.access='full' AND a.revision=?").bind(auth.sessionHash,Math.floor(Date.now()/1000),auth.id,auth.revision).first();return a?.id===auth.id};
  const r=await canonicalManualAssign(this.env,run,body,{accountId:'portal-'+auth.id,recheck});return {status:r.status,body:await r.json()}
 }
 async sharedResources(){try{const row=await this.env.DB.prepare("SELECT payload,updated FROM workspace WHERE id='cloudflare_stats' AND length(payload)<=500000").first();return projectSharedResources(row)}catch{return null}}
}
// Both master-key and verified Drive Full sessions map to the same logical Full role.
export async function portalAdminApi(req,env,actor,body){
 if(!actor||!['owner','drive'].includes(actor.scope)||actor.role!=='full'||!await sameConsoleActor(env.DB,actor))return response({error:'Full access required'},403);
 const kind=actor.scope==='owner'?'console_master':'console_drive',identity=actor.scope==='owner'?actor.id:actor.profile;
 return portalUserAdmin(req,env.WORKFLOW_DB,{current:()=>sameConsoleActor(env.DB,actor),audit:await auditActor(kind,identity)},body);
}
