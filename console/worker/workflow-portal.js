import {WorkerEntrypoint} from 'cloudflare:workers';
import {sameConsoleActor} from './console-roles.js';
import {projectCloudflare} from './monitor.js';
import {getUptimeMonitor} from './uptime-monitor.js';
import {manualAssignment,displayAgent} from './manual-assignment.js';
import {projectRunCreative,workflowGraph,fixedStepAgent} from './creative-projection.js';
import {runFreshness} from './native-sync.js';
import {readLivePlanSource} from './live-plan-source.js';
import {canonicalManualAssign,manualAssignmentAvailable} from './canonical-manual-assignment.js';
import {universalPipelines} from './universal-pipelines.js';
import {runLifecycle,runHandoff,creatorRunAvatar,visualQualityRequest,visualStyleEligible,resolveUploadDriveMedia,readUploadMetadataPackage,verifyNativeMediaHistorical} from './run-lifecycle.js';
import {uploadCandidates} from './upload-candidates.js';
import {uploadMetadata,decodeUploadMetadata} from './upload-metadata.js';
import {uploadDriveMedia,uploadDriveMediaGrantFence} from './upload-drive-media.js';
import {creatorAvatarScope} from './run-creators-read.js';
import {auditActor,portalUserAdmin,workflowOwnerEmail} from './portal-user-admin.js';
import {resolveWorkflowKey,verifyWorkflowKey,workflowKeyGrant,workflowEmailGrant,workflowKeyRebind,portalSessionGrant} from './workflow-key-auth.js';
import {policyReady,queueAuthenticationNotice} from './discord-notifications.js';
import {authNoticeLocation,validNoticeDetails} from './discord-protocol.js';
import {reconcileDriveActivation,recoverWorkflowEmailGrant} from './workflow-drive-enrollments.js';
const safeName=x=>typeof x==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(x);
function assignedAgent(r,id){const a=manualAssignment(r,id);return {agent:displayAgent(a?.agent)||"Unassigned",...(a?.mode==='manual_external'?{assignment_mode:'manual_external'}:{})}}
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
// Only a named service-binding RPC export. The public Console fetch handler
// has no public/shared-runs route. Return deliberately limited run status.
function projectRuns(data){
 if(!Array.isArray(data?.runs)||data.runs.length>100)return null;
 const runs=[];for(let r of data.runs){try{r=projectRunCreative(r)}catch{return null}if(!safeName(r.run))return null;const steps=Object.entries(r.steps).map(([id,s])=>({id,state:s.state,...assignedAgent(r,id),...(r.version>=7?{required_agent:fixedStepAgent(r.version,id,r.route),deps:workflowGraph(r.format,r.version,r.route).find(x=>x.id===id).deps}:{})}));runs.push({name:r.run,format:r.format,version:r.version,...(r.version===8?{route:r.route}:{}),revision:r.revision,...(r.visual_quality?{visual_quality:r.visual_quality}:{}),...(r.draft_handoff!==undefined?{draft_handoff:r.draft_handoff}:{}),...(r.publication?{publication:r.publication}:{}),...(r.final_review?{final_review:r.final_review}:{}),visual_style_eligible:visualStyleEligible(r),steps})}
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
 if(m.sections){out.sections=m.sections;out.partial=m.partial===true;}
 if(m.workers){const {count,today,last24h}=m.workers;out.workers={...(count===undefined?{}:{count}),...(today?{today}:{}),...(last24h?{last24h}:{})}}
 if(m.d1){const {count,storageBytes}=m.d1;out.d1={...(count===undefined?{}:{count}),...(storageBytes===undefined?{}:{storageBytes})}}
 const raw=JSON.parse(row.payload);
 if(Array.isArray(raw.deployments)&&raw.deployments.length<=10&&Array.isArray(m.deployments))out.deployments=m.deployments.map(({at,source})=>({at,source}));
 if(Array.isArray(raw.cron)&&raw.cron.length<=20&&Array.isArray(m.cron))out.cron={count:m.cron.length};
 if(m.build)out.build=m.build;
 if(m.limits)out.limits=m.limits;
 return out;
}
// Installed once by the Console entry module, keeping this named RPC free
// from a cyclic dependency on the inbox processor.
let wakeAuthenticationInbox=null;
export function installAuthenticationInboxWake(wake){wakeAuthenticationInbox=wake}
let apiMonitorReader=null;
export function installApiMonitorReader(read){apiMonitorReader=read}
export class WorkflowSharedRuns extends WorkerEntrypoint {
 async apiMonitorSnapshot(auth){try{return apiMonitorReader?await apiMonitorReader(this.env,auth):null}catch{return null}}
 async uptimeMonitorSnapshot(auth){
  // Same exact verified Portal Full-session authority as API Monitor.
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision)||!this.env.WORKFLOW_DB)return null;
  const authorize=async()=>{const a=await portalSessionGrant(this.env,auth);return a?.status==='approved'&&a.access==='full'};
  try{if(!await authorize())return null;const data=await getUptimeMonitor(this.env,authorize);return await authorize()?data:null}catch{return null}
 }

 async reconcileDriveActivation(targetDigest){return reconcileDriveActivation(this.env,targetDigest)}
 async resolveWorkflowKey(checks){return resolveWorkflowKey(this.env,checks)}
 async verifyWorkflowKey(binding,proof){return verifyWorkflowKey(this.env,binding,proof)}
 async workflowKeyGrant(binding){return workflowKeyGrant(this.env,binding)}
 async workflowEmailGrant(email){return workflowEmailGrant(this.env,email)}
 async recoverWorkflowEmailGrant(email){return recoverWorkflowEmailGrant(this.env,email)}
 async workflowKeyRebind(binding,oldProfile,ownerRef){return workflowKeyRebind(this.env,binding,oldProfile,ownerRef)}
 // Only a fresh, claimed, opaque receipt from the private Portal database
 // can authorize this generic notice. No browser route or auth material.
 async authenticationNotice(id){
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(id)||!this.env.WORKFLOW_DB)return false;
  try{
   const t=Math.floor(Date.now()/1000),receipt=await this.env.WORKFLOW_DB.prepare('SELECT created,details_json FROM portal_auth_notice_receipts WHERE id=? AND created>? AND created<=? AND attempts BETWEEN 1 AND 3 AND next_attempt>?').bind(id,t-86400,t,t).first();
   if(!receipt)return false;
   const details=receipt.details_json===null?authNoticeLocation(null):JSON.parse(receipt.details_json);
   if(!validNoticeDetails(details,'authentication_success'))return false;
   return await queueAuthenticationNotice(this.env.DB,'auth:'+id,policyReady(this.env)&&!!this.env.DISCORD_IDENTITY&&typeof this.env.DISCORD_IDENTITY.notify==='function',receipt.created*1000,details,()=>wakeAuthenticationInbox?.(this.env,this.ctx));
  }catch{return false}
 }
 async listSharedRuns(){try{const row=await this.env.DB.prepare("SELECT payload,updated FROM workspace WHERE id='workflow' AND length(payload)<=500000").first();const p=await sharedRunProjection(row?.payload);if(!p)return null;return {...structuredClone(p.safe),runFreshness:await runFreshness(this.env.DB,p.revisions,row)}}catch{return null}}
 async livePlanSource(run){return readLivePlanSource(this.env.DB,run)}
 // Combined private read avoids a separate readiness round-trip; only
 // a verified exact source is returned and no account status is cached.
 async livePlanReview(run){return {source:await readLivePlanSource(this.env.DB,run),manual_available:manualAssignmentAvailable(this.env)}}
 async manualAssignmentStatus(){return {available:manualAssignmentAvailable(this.env)}}
 async publishManualAssignment(run,body,auth){
  // Private named service-binding RPC, independent of public browser routes.
  // Only the hashed session verifier is forwarded, never cookie/password.
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision)||!this.env.WORKFLOW_DB)return {status:403,body:{ok:false,error:'Access denied.'}};
  const recheck=async()=>{const a=await portalSessionGrant(this.env,auth);return a?.status==='approved'&&a.access==='full'};
  const r=await canonicalManualAssign(this.env,run,body,{accountId:'portal-'+auth.id,recheck});return {status:r.status,body:await r.json()}
 }
 async lifecycleRequest(method,body,auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision))return {status:403,body:{error:'Access denied.'}};
  const actor=async write=>{const a=await portalSessionGrant(this.env,auth);return a?.status==='approved'&&(write?a.access==='full':['full','read_only'].includes(a.access))?{profile:a.drive_profile,access:a.access}:null};
  const r=await runLifecycle(this.env,method,body,{actor});return {status:r.status,body:await r.json()}
 }
 async uploadCandidatesRequest(auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision))return {status:403,body:{error:'Access denied.'}};
  const actor=async()=>{const a=await portalSessionGrant(this.env,auth);return a?.status==='approved'&&a.access==='full'?{profile:a.drive_profile,access:a.access}:null};
  const r=await uploadCandidates(this.env,{actor});return {status:r.status,body:await r.json()}
 }
 // Private exact proof, not an HTTP route. Only selected authenticated
 // creator and a fresh canonical review can obtain a broker scope.
 async nativeMediaScope(body,auth,verifyMetadata=false){
  try{
   if(this.env.NATIVE_FINAL_MEDIA_SCOPE_ENABLED!=='1'||typeof verifyMetadata!=='boolean')return null;
   if(verifyMetadata)return (await this.nativeMediaPublicationScope(body,auth))?.scope??null;
   const identity=()=>portalSessionGrant(this.env,auth),selected=await resolveUploadDriveMedia(this.env,body,{identity,session:auth});
   await selected.recheck();return selected.nativeMediaScope;
  }catch{return null}
 }
 async nativeMediaPublicationScope(body,auth){
  try{
   if(this.env.NATIVE_FINAL_MEDIA_SCOPE_ENABLED!=='1')return null;
   const identity=()=>portalSessionGrant(this.env,auth),selected=await resolveUploadDriveMedia(this.env,body,{identity,session:auth});
   if(!Number.isSafeInteger(selected.nativeMediaDurationMs)||selected.nativeMediaDurationMs<1||selected.nativeMediaDurationMs>1500000)return null;
   const p=await readUploadMetadataPackage(this.env,body,{actor:async()=>{const a=await identity();return a?.status==='approved'&&a.access==='full'?{profile:a.drive_profile,access:a.access}:null}});
   const metadata=await decodeUploadMetadata(p.bytes,p.metadata_sha256);await p.recheck();await selected.recheck();
   return {scope:selected.nativeMediaScope,metadata,metadata_sha256:p.metadata_sha256,duration_ms:selected.nativeMediaDurationMs};
  }catch{return null}
 }
 async nativeMediaHistorical(body,auth,scope,lease){
  return verifyNativeMediaHistorical(this.env,body,{identity:()=>portalSessionGrant(this.env,auth),session:auth},scope,lease);
 }
 async uploadDriveMediaGrantFence(scope,args){
  const a=args?.authorization;
  if(!a)return false;
  const session={id:a.id,revision:a.revision,sessionHash:a.sessionHash};
  const identity=()=>portalSessionGrant(this.env,session);
  return uploadDriveMediaGrantFence(this.env,scope,args,{identity,session})
 }
 async uploadDriveMediaRequest(body,auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision)||auth.revision<1)return {status:403,body:{error:'Access denied.'}};
  const identity=()=>portalSessionGrant(this.env,auth);
  const r=await uploadDriveMedia(this.env,body,{identity,session:auth});return {status:r.status,body:await r.json()}
 }
 async uploadMetadataRequest(body,auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision))return {status:403,body:{error:'Access denied.'}};
  const actor=async()=>{const a=await portalSessionGrant(this.env,auth);return a?.status==='approved'&&a.access==='full'?{profile:a.drive_profile,access:a.access}:null};
  const r=await uploadMetadata(this.env,body,{actor});return {status:r.status,body:await r.json()}
 }
 async visualQualityRequest(method,body,auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision))return {status:403,body:{error:'Access denied.'}};
  const actor=async()=>{const a=await portalSessionGrant(this.env,auth);return a?.status==='approved'&&a.access==='full'?{profile:a.drive_profile,access:a.access}:null};
  const r=await visualQualityRequest(this.env,method,body,{actor});return {status:r.status,body:await r.json()}
 }
 async handoffRequest(body,auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision))return {status:403,body:{error:'Access denied.'}};
  const actor=async()=>{const a=await portalSessionGrant(this.env,auth);return a?.status==='approved'&&a.access==='full'?{profile:a.drive_profile,access:a.access}:null};
  const r=await runHandoff(this.env,body,{actor});return {status:r.status,body:await r.json()}
 }
 async pipelineRequest(path,method,body,auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision)||!this.env.WORKFLOW_DB)return {status:403,body:{error:'Access denied.'}};
  const recheck=async write=>{const a=await portalSessionGrant(this.env,auth);return a?.status==='approved'&&(write?a.access==='full':['full','read_only'].includes(a.access))};
  const r=await universalPipelines(this.env,path,method,body,{recheck});return {status:r.status,body:await r.json()}
 }
 // Named private RPC, independent authentication and exact source checks.
 async creatorAvatar(path,search,auth){
  if(!auth||Object.keys(auth).sort().join(',')!=='id,revision,sessionHash'||!/^[A-Za-z0-9_-]{22}$/.test(auth.id||'')||!/^[a-f0-9]{64}$/.test(auth.sessionHash||'')||!Number.isSafeInteger(auth.revision)||!this.env.WORKFLOW_DB)return {status:403};
  const scope=creatorAvatarScope(path,search);if(!scope)return {status:404};
  const recheck=async()=>{const a=await portalSessionGrant(this.env,auth);return a?.status==='approved'&&['full','read_only'].includes(a.access)};
  return creatorRunAvatar(this.env,scope,recheck)
 }
 async sharedResources(){try{const row=await this.env.DB.prepare("SELECT payload,updated FROM workspace WHERE id='cloudflare_stats' AND length(payload)<=500000").first();return projectSharedResources(row)}catch{return null}}
}
// The shared master cannot prove an email identity. Only the live registered
// Drive owner, with an independently approved exact Workflow owner grant, may administer accounts.
async function consolePortalAdminGrant(env,actor){
 try{
  const ownerEmail=workflowOwnerEmail(env);
  if(!ownerEmail||actor?.scope!=='drive'||actor.role!=='full'||!env.WORKFLOW_DB||!await sameConsoleActor(env.DB,actor))return null;
  const grant=await workflowKeyGrant(env,{profile:actor.profile,email:ownerEmail,keyCreated:actor.keyCreated});
  if(!grant||grant.email!==ownerEmail||grant.access!=='full')return null;
  const account=await env.WORKFLOW_DB.prepare("SELECT id,revision,owner_ref FROM portal_key_accounts WHERE email=? AND drive_profile=? AND owner_ref=? AND status='approved' AND access='full'").bind(ownerEmail,actor.profile,grant.ownerRef).first();
  return account&&workflowOwnerEmail(env)===ownerEmail&&await sameConsoleActor(env.DB,actor)?{...account,ownerEmail}:null;
 }catch{return null}
}
export async function consolePortalAdminAccess(env,actor){return !!await consolePortalAdminGrant(env,actor)}
export async function portalAdminApi(req,env,actor,body){
 const a=await consolePortalAdminGrant(env,actor);if(!a)return response({error:'Workflow owner approval authority required'},403);
 const current=async()=>{const b=await consolePortalAdminGrant(env,actor);return !!b&&b.id===a.id&&b.revision===a.revision&&b.owner_ref===a.owner_ref&&b.ownerEmail===a.ownerEmail};
 return portalUserAdmin(req,env.WORKFLOW_DB,{current,ownerEmail:a.ownerEmail,selfId:a.id,audit:await auditActor('console_drive',actor.profile),atomic:{
  sql:"EXISTS(SELECT 1 FROM portal_key_accounts a WHERE a.id=? AND a.email=? AND a.drive_profile=? AND a.owner_ref=? AND a.status='approved' AND a.access='full' AND a.revision=?)",
  params:[a.id,a.ownerEmail,actor.profile,a.owner_ref,a.revision]
 }},body);
}
