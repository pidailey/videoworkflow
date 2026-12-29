import {WorkerEntrypoint} from 'cloudflare:workers';
import {sameConsoleActor} from './console-roles.js';
import {projectCloudflare} from './monitor.js';
import {manualAssignment,displayAgent} from './manual-assignment.js';
import {projectRunCreative} from './creative-projection.js';
import {runFreshness} from './native-sync.js';
import {readLivePlanSource} from './live-plan-source.js';
import {canonicalManualAssign,manualAssignmentAvailable} from './canonical-manual-assignment.js';
import {universalPipelines} from './universal-pipelines.js';
import {portalCreationPrincipal} from './run-creators-write.js';
import {creatorRunAvatar} from './universal-pipelines.js';
import {creatorAvatarScope} from './run-creators-read.js';
import {auditActor,portalUserAdmin} from './portal-user-admin.js';
const safeName=x=>typeof x==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(x);
function assignedAgent(r,id){const a=manualAssignment(r,id);return {agent:displayAgent(a?.agent)||"Unassigned",...(a?.mode==='manual_external'?{assignment_mode:'manual_external'}:{})}}
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
// Only a named service-binding RPC export. The public Console fetch handler
// has no public/shared-runs route. Return deliberately limited run status.
function projectRuns(data){
 if(!Array.isArray(data?.runs)||data.runs.length>100)return null;
 const runs=[];for(let r of data.runs){try{r=projectRunCreative(r)}catch{return null}if(!safeName(r.run))return null;const steps=Object.entries(r.steps).map(([id,s])=>({id,state:s.state,...assignedAgent(r,id)}));runs.push({name:r.run,format:r.format,version:r.version,revision:r.revision,steps})}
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
 async pipelineRequest(path,method,body,auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision)||!this.env.WORKFLOW_DB)return {status:403,body:{error:'Access denied.'}};
  const recheck=async write=>{const a=await this.env.WORKFLOW_DB.prepare("SELECT a.id,a.access FROM portal_sessions s JOIN portal_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.id=? AND a.status='approved' AND a.revision=?").bind(auth.sessionHash,Math.floor(Date.now()/1000),auth.id,auth.revision).first();return a?.id===auth.id&&(write?a.access==='full':['full','read_only'].includes(a.access))};
  // Destructive run review/commit belongs only to this named Portal RPC.
  // Bind its digest to the verified account, grant revision and hashed
  // session. Ordinary Console callers never obtain this private scope.
  const deletionScope=typeof path==='string'&&path.endsWith('/deletion')?
   Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['pipeline-delete-v1',auth.id,auth.revision,auth.sessionHash])))),x=>x.toString(16).padStart(2,'0')).join(''):undefined;
  const r=await universalPipelines(this.env,path,method,body,{recheck,creation:()=>portalCreationPrincipal(auth),deletionScope,deletionPrincipal:deletionScope?{accountId:auth.id,revision:auth.revision,sessionHash:auth.sessionHash}:undefined});return {status:r.status,body:await r.json()}
 }
 // Named private RPC, independent authentication and exact source checks.
 async creatorAvatar(path,search,auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision)||!this.env.WORKFLOW_DB)return {status:403};
  const scope=creatorAvatarScope(path,search);if(!scope)return {status:404};
  const recheck=async()=>{const a=await this.env.WORKFLOW_DB.prepare("SELECT a.id FROM portal_sessions s JOIN portal_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.id=? AND a.status='approved' AND a.access IN ('full','read_only') AND a.revision=?").bind(auth.sessionHash,Math.floor(Date.now()/1000),auth.id,auth.revision).first();return a?.id===auth.id};
  return creatorRunAvatar(this.env,scope,recheck)
 }
 async sharedResources(){try{const row=await this.env.DB.prepare("SELECT payload,updated FROM workspace WHERE id='cloudflare_stats' AND length(payload)<=500000").first();return projectSharedResources(row)}catch{return null}}
}
// Both master-key and verified Drive Full sessions map to the same logical Full role.
export async function portalAdminApi(req,env,actor,body){
 if(!actor||!['owner','drive'].includes(actor.scope)||actor.role!=='full'||!await sameConsoleActor(env.DB,actor))return response({error:'Full access required'},403);
 const kind=actor.scope==='owner'?'console_master':'console_drive',identity=actor.scope==='owner'?actor.id:actor.profile;
 return portalUserAdmin(req,env.WORKFLOW_DB,{current:()=>sameConsoleActor(env.DB,actor),audit:await auditActor(kind,identity)},body);
}
