import {safeRun,safeAccount,safeAgent,hex40,hex64,digest,b64url} from './auth.js';

export const MODE='shadow', MAX_SNAPSHOT_AGE=300, LEASE_SECONDS=120;
const LEASE_MAX=21600, EXPIRED_RETRY_DELAY=30, MAX_ATTEMPTS=3;
const STATES=new Set(['pending','claimed','done','skipped','blocked','failed','cancelled']);
const GATES=new Set(['not_required','approved','pending','blocked']);
const AVAILABILITY=new Set(['verified','unknown','unavailable']);
const SATISFIED=new Set(['done','skipped']);
const FAILURE=new Set(['transient','unavailable','input_changed','cancelled','validation']);
const safeStep=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(v);
const safeJob=v=>typeof v==='string'&&/^[0-9a-f]{32}$/.test(v);
const leaseToken=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const sortBy=k=>(a,b)=>a[k]<b[k]?-1:a[k]>b[k]?1:0;
export class QueueError extends Error{constructor(status,code){super(code);this.status=status;this.code=code}}
const bad=()=>new QueueError(400,'invalid_request');
const forbidden=()=>new QueueError(403,'forbidden');
const stale=()=>new QueueError(409,'stale_snapshot_or_lease');
const missing=()=>new QueueError(404,'not_found');
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
function fields(v,required,optional=[]){return object(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>required.includes(k)||optional.includes(k))}
function param(db,sql,...values){return db.prepare(sql).bind(...values)}
function changed(result){return Number(result?.meta?.changes||0)}
function rows(result){return result?.results||[]}
function scope(actor,run,role){if(!safeRun(run)||!safeAccount(actor?.account_id)||actor.run_id!==run||actor.role!==role)throw forbidden()}
function nowInt(t){if(!Number.isSafeInteger(t)||t<0)throw bad();return t}
function leaseHashInput(v){if(!leaseToken(v))throw bad();return v}
function epoch(v){if(!Number.isSafeInteger(v)||v<1)throw bad();return v}

// Coordinator snapshots contain only canonical hashes, state and configured
// identities, not report text, media URLs, credentials or provider logs.
export function normalizeSnapshot(v,t){
 nowInt(t);
 if(!fields(v,['run_id','head','revision','state_digest','observed_at','agents','steps'])||!safeRun(v.run_id)||!hex40(v.head)||!hex64(v.state_digest)||!Number.isSafeInteger(v.revision)||v.revision<0||!Number.isSafeInteger(v.observed_at)||v.observed_at>t+5||v.observed_at<t-MAX_SNAPSHOT_AGE||!Array.isArray(v.agents)||!v.agents.length||v.agents.length>32||!Array.isArray(v.steps)||!v.steps.length||v.steps.length>80)throw bad();
 const roster=new Map();
 for(const a of v.agents){
  if(!fields(a,['agent_id','availability'],['capabilities'])||!safeAgent(a.agent_id)||!AVAILABILITY.has(a.availability)||roster.has(a.agent_id)||a.capabilities!==undefined&&(!Array.isArray(a.capabilities)||a.capabilities.length>80||a.capabilities.some(x=>!safeStep(x))||new Set(a.capabilities).size!==a.capabilities.length))throw bad();
  roster.set(a.agent_id,{agent_id:a.agent_id,availability:a.availability,...(a.capabilities!==undefined?{capabilities:[...a.capabilities].sort()}: {})});
 }
 const steps=new Map();
 for(const s of v.steps){
  if(!fields(s,['step_id','agent','canonical_agent','selection_revision','selection_authorized','state','deps','gate_state','evidence_verified','ready','input_digest'],['blocked_reason'])||!safeStep(s.step_id)||steps.has(s.step_id)||(s.agent!==null&&!roster.has(s.agent))||(s.canonical_agent!==null&&!roster.has(s.canonical_agent))||typeof s.selection_authorized!=='boolean'||(s.agent===null?(s.selection_authorized||s.selection_revision!==null||s.ready):(s.agent!==s.canonical_agent||!s.selection_authorized||!Number.isSafeInteger(s.selection_revision)||s.selection_revision<1||s.state!=='pending'))||!STATES.has(s.state)||!GATES.has(s.gate_state)||typeof s.evidence_verified!=='boolean'||typeof s.ready!=='boolean'||!hex64(s.input_digest)||!Array.isArray(s.deps)||s.deps.length>80||s.deps.some(d=>!safeStep(d)||d===s.step_id)||new Set(s.deps).size!==s.deps.length)throw bad();
  if(s.blocked_reason!==undefined&&(typeof s.blocked_reason!=='string'||!/^[a-z0-9_-]{1,50}$/.test(s.blocked_reason)))throw bad();
  if(s.blocked_reason==='manual_external_handoff'&&(s.agent!==null||s.selection_authorized||s.selection_revision!==null||s.ready))throw bad();
  steps.set(s.step_id,{step_id:s.step_id,agent:s.agent,canonical_agent:s.canonical_agent,selection_revision:s.selection_revision,selection_authorized:s.selection_authorized,state:s.state,deps:[...s.deps].sort(),gate_state:s.gate_state,evidence_verified:s.evidence_verified,ready:s.ready,input_digest:s.input_digest,blocked_reason:s.blocked_reason||null});
 }
 const depth=new Map(),visiting=new Set();
 function visit(id){
  if(depth.has(id))return depth.get(id);
  if(visiting.has(id)||!steps.has(id))throw bad();
  visiting.add(id);const s=steps.get(id),n=s.deps.length?1+Math.max(...s.deps.map(visit)):0;
  visiting.delete(id);depth.set(id,n);return n
 }
 for(const [id,s] of steps){
  const n=visit(id);
  if(s.ready&&(s.state!=='pending'||!s.evidence_verified||!['approved','not_required'].includes(s.gate_state)||s.deps.some(d=>!SATISFIED.has(steps.get(d)?.state))))throw bad();
  const a=roster.get(s.agent);s.agent_verified=!!a&&s.selection_authorized&&a.availability==='verified'&&Array.isArray(a.capabilities)&&a.capabilities.includes(s.step_id);
  s.layer_id='layer-'+String(n).padStart(2,'0');
 }
 return {run_id:v.run_id,head:v.head,revision:v.revision,state_digest:v.state_digest,observed_at:v.observed_at,agents:[...roster.values()].sort(sortBy('agent_id')),steps:[...steps.values()].sort(sortBy('step_id'))}
}

const ingestGuard="EXISTS(SELECT 1 FROM orch_runs r WHERE r.account_id=? AND r.run_id=? AND r.ingest_token=?)";
const stepGenerationChanged="orch_steps.agent IS NOT excluded.agent OR orch_steps.canonical_agent IS NOT excluded.canonical_agent OR orch_steps.selection_revision IS NOT excluded.selection_revision OR orch_steps.selection_authorized<>excluded.selection_authorized OR orch_steps.state<>excluded.state OR orch_steps.ready<>excluded.ready OR orch_steps.input_digest<>excluded.input_digest OR orch_steps.gate_state<>excluded.gate_state OR orch_steps.evidence_verified<>excluded.evidence_verified OR orch_steps.agent_verified<>excluded.agent_verified OR orch_steps.layer_id<>excluded.layer_id OR orch_steps.deps_json<>excluded.deps_json";
const selectionsGuard="NOT EXISTS(SELECT 1 FROM json_each(?) x WHERE NOT EXISTS(SELECT 1 FROM orch_plan_assignments pa WHERE pa.account_id=? AND pa.run_id=? AND pa.step_id=json_extract(x.value,'$.step_id') AND pa.planned_agent=json_extract(x.value,'$.agent') AND pa.selection_revision=json_extract(x.value,'$.selection_revision')))";
export const isDraftRun=v=>typeof v==='string'&&/^draft-current-(short-v7|video-v8-topic|video-v8-reference|clip-v9)$/.test(v);
// Reserved stale client IDs are rejected everywhere; they never become live jobs.
export const retiredDraft=v=>typeof v==='string'&&v.startsWith('draft-')&&!isDraftRun(v);
export async function ingestSnapshot(db,actor,value,t,{blueprint=false}={}){
 const s=normalizeSnapshot(value,t);scope(actor,s.run_id,'coordinator');
 if(retiredDraft(s.run_id)||isDraftRun(s.run_id)!==blueprint)throw forbidden();
 if(blueprint&&(s.revision!==0||s.agents.some(a=>a.availability!=='unknown'||a.capabilities!==undefined)||s.steps.some(x=>x.agent!==null||x.canonical_agent!==null||x.selection_authorized||x.ready||x.evidence_verified||!['pending','skipped'].includes(x.state))))throw bad();
 const account=actor.account_id,token=crypto.randomUUID(),sd=await digest(JSON.stringify(s));
 const proofs=s.steps.filter(x=>x.selection_authorized).map(({step_id,agent,selection_revision})=>({step_id,agent,selection_revision}));
 // A trusted coordinator's canonical authorization is necessary, never
 // sufficient: a separate manual selection for this verified account is required.
 const batch=[param(db,"INSERT INTO orch_runs(account_id,run_id,head,revision,state_digest,snapshot_digest,observed_at,ingest_token,agents_json) SELECT ?,?,?,?,?,?,?,?,? WHERE "+selectionsGuard+" ON CONFLICT(account_id,run_id) DO UPDATE SET head=excluded.head,revision=excluded.revision,state_digest=excluded.state_digest,snapshot_digest=excluded.snapshot_digest,observed_at=excluded.observed_at,ingest_token=excluded.ingest_token,agents_json=excluded.agents_json WHERE excluded.observed_at>=orch_runs.observed_at AND (excluded.revision>orch_runs.revision OR (excluded.revision=orch_runs.revision AND excluded.state_digest=orch_runs.state_digest AND excluded.observed_at>orch_runs.observed_at))",account,s.run_id,s.head,s.revision,s.state_digest,sd,s.observed_at,token,JSON.stringify(s.agents),JSON.stringify(proofs),account,s.run_id)];
 for(const x of s.steps){
  batch.push(param(db,"INSERT INTO orch_steps(account_id,run_id,step_id,generation,agent,canonical_agent,selection_revision,selection_authorized,state,ready,input_digest,gate_state,evidence_verified,agent_verified,layer_id,deps_json,snapshot_token,blocked_reason) SELECT ?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE "+ingestGuard+" ON CONFLICT(account_id,run_id,step_id) DO UPDATE SET generation=orch_steps.generation+CASE WHEN "+stepGenerationChanged+" THEN 1 ELSE 0 END,agent=excluded.agent,canonical_agent=excluded.canonical_agent,selection_revision=excluded.selection_revision,selection_authorized=excluded.selection_authorized,state=excluded.state,ready=excluded.ready,input_digest=excluded.input_digest,gate_state=excluded.gate_state,evidence_verified=excluded.evidence_verified,agent_verified=excluded.agent_verified,layer_id=excluded.layer_id,deps_json=excluded.deps_json,snapshot_token=excluded.snapshot_token,blocked_reason=excluded.blocked_reason",account,s.run_id,x.step_id,x.agent,x.canonical_agent,x.selection_revision,+x.selection_authorized,x.state,+x.ready,x.input_digest,x.gate_state,+x.evidence_verified,+x.agent_verified,x.layer_id,JSON.stringify(x.deps),token,x.blocked_reason,account,s.run_id,token));
 }
 batch.push(param(db,"UPDATE orch_steps SET state='cancelled',agent=NULL,selection_authorized=0,selection_revision=NULL,ready=0,agent_verified=0,generation=generation+1 WHERE account_id=? AND run_id=? AND snapshot_token<>? AND (state<>'cancelled' OR ready<>0 OR agent_verified<>0 OR agent IS NOT NULL) AND "+ingestGuard,account,s.run_id,token,account,s.run_id,token));
 batch.push(param(db,"UPDATE orch_jobs SET state='superseded',finished_at=?,updated_at=? WHERE account_id=? AND run_id=? AND state IN ('queued','leased','retry_wait') AND "+ingestGuard+" AND NOT EXISTS(SELECT 1 FROM orch_steps st WHERE st.account_id=orch_jobs.account_id AND st.run_id=orch_jobs.run_id AND st.step_id=orch_jobs.step_id AND st.generation=orch_jobs.generation AND st.ready=1 AND st.agent_verified=1 AND st.selection_authorized=1 AND st.snapshot_token=?)",t,t,account,s.run_id,account,s.run_id,token,token));
 batch.push(param(db,"INSERT OR IGNORE INTO orch_jobs(job_id,account_id,run_id,step_id,agent,generation,selection_revision,state,input_digest,max_attempts,available_at,source_head,source_revision,created_at,updated_at) SELECT lower(hex(randomblob(16))),st.account_id,st.run_id,st.step_id,st.agent,st.generation,st.selection_revision,'queued',st.input_digest,?,?,r.head,r.revision,?,? FROM orch_steps st JOIN orch_runs r ON r.account_id=st.account_id AND r.run_id=st.run_id JOIN orch_plan_assignments pa ON pa.account_id=st.account_id AND pa.run_id=st.run_id AND pa.step_id=st.step_id AND pa.planned_agent=st.agent AND pa.selection_revision=st.selection_revision WHERE st.account_id=? AND st.run_id=? AND r.ingest_token=? AND st.snapshot_token=r.ingest_token AND st.ready=1 AND st.agent_verified=1 AND st.selection_authorized=1",MAX_ATTEMPTS,t,t,t,account,s.run_id,token));
 const out=await db.batch(batch);
 if(changed(out[0])!==1){
  const prior=await param(db,"SELECT snapshot_digest FROM orch_runs WHERE account_id=? AND run_id=?",account,s.run_id).first();
  if(prior?.snapshot_digest===sd)return {ok:true,accepted:false,unchanged:true,run_id:s.run_id,revision:s.revision,mode:MODE};
  throw stale();
 }
 return {ok:true,accepted:true,run_id:s.run_id,revision:s.revision,mode:MODE,queued:changed(out[out.length-1])}
}

const currentJoin=" JOIN orch_steps st ON st.account_id=j.account_id AND st.run_id=j.run_id AND st.step_id=j.step_id AND st.generation=j.generation JOIN orch_runs r ON r.account_id=j.account_id AND r.run_id=j.run_id JOIN orch_plan_assignments pa ON pa.account_id=j.account_id AND pa.run_id=j.run_id AND pa.step_id=j.step_id AND pa.planned_agent=j.agent AND pa.selection_revision=j.selection_revision ";
const currentCondition="st.snapshot_token=r.ingest_token AND st.ready=1 AND st.agent_verified=1 AND st.selection_authorized=1 AND st.selection_revision=j.selection_revision AND st.agent=j.agent AND st.input_digest=j.input_digest AND r.observed_at>=? AND r.observed_at<=?";
const publicLeaseColumns="job_id,account_id,run_id,step_id,agent,generation,selection_revision,lease_epoch,lease_expires_at AS expires_at,source_head,source_revision,input_digest";
export async function claimJob(db,actor,body,t){
 nowInt(t);if(!fields(body,['run_id']))throw bad();scope(actor,body.run_id,'agent');if(!safeAgent(actor.agent)||isDraftRun(body.run_id)||retiredDraft(body.run_id))throw forbidden();
 const raw=b64url(crypto.getRandomValues(new Uint8Array(32))), hash=await digest(raw);
 const batch=[
  param(db,"UPDATE orch_jobs SET state='dead',last_failure='lease_expired',finished_at=?,updated_at=? WHERE account_id=? AND run_id=? AND agent=? AND state='leased' AND lease_expires_at<=? AND attempts>=max_attempts",t,t,actor.account_id,body.run_id,actor.agent,t),
  param(db,"UPDATE orch_jobs SET state='leased',lease_epoch=lease_epoch+1,lease_hash=?,lease_expires_at=?,claimed_at=?,attempts=attempts+1,source_head=(SELECT head FROM orch_runs WHERE account_id=orch_jobs.account_id AND run_id=orch_jobs.run_id),source_revision=(SELECT revision FROM orch_runs WHERE account_id=orch_jobs.account_id AND run_id=orch_jobs.run_id),updated_at=?,finished_at=NULL,last_failure=NULL WHERE job_id=(SELECT j.job_id FROM orch_jobs j"+currentJoin+"WHERE j.account_id=? AND j.run_id=? AND j.agent=? AND "+currentCondition+" AND j.attempts<j.max_attempts AND ((j.state IN ('queued','retry_wait') AND j.available_at<=?) OR (j.state='leased' AND j.lease_expires_at<=?)) ORDER BY st.layer_id,j.available_at,j.created_at,j.job_id LIMIT 1) RETURNING "+publicLeaseColumns,hash,t+LEASE_SECONDS,t,t,actor.account_id,body.run_id,actor.agent,t-MAX_SNAPSHOT_AGE,t+5,t,t-EXPIRED_RETRY_DELAY)
 ];
 const out=await db.batch(batch),lease=rows(out[1])[0];
 return {ok:true,mode:MODE,lease:lease?{...lease,lease_token:raw,mode:MODE}:null}
}

// This exact fence is shared with the private artifact/collaboration transaction
// gate. Never approve a mutation based only on a preflight SELECT.
export async function leaseFence(job,actor,t){
 nowInt(t);
 if(actor?.role!=='agent'||!safeAccount(actor.account_id)||(job?.account_id!==undefined&&job.account_id!==actor.account_id)||!safeJob(job?.job_id)||!safeRun(job?.run_id)||!safeStep(job?.step_id)||!safeAgent(actor.agent)||actor.run_id!==job.run_id||actor.agent!==job.agent||!hex64(job.input_digest)||!Number.isSafeInteger(job.generation)||job.generation<1||!Number.isSafeInteger(job.selection_revision)||job.selection_revision<1)throw forbidden();
 const hash=await digest(leaseHashInput(job.lease_token));
 return {sql:"EXISTS(SELECT 1 FROM orch_jobs j"+currentJoin+"WHERE j.job_id=? AND j.account_id=? AND j.run_id=? AND j.step_id=? AND j.agent=? AND j.generation=? AND j.selection_revision=? AND j.input_digest=? AND j.state='leased' AND j.lease_epoch=? AND j.lease_hash=? AND j.lease_expires_at>? AND "+currentCondition+")",params:[job.job_id,actor.account_id,job.run_id,job.step_id,actor.agent,job.generation,job.selection_revision,job.input_digest,epoch(job.lease_epoch),hash,t,t-MAX_SNAPSHOT_AGE,t+5]}
}
async function findJob(db,actor,id){
 if(actor?.role!=='agent'||!safeAccount(actor.account_id)||!safeRun(actor.run_id)||!safeAgent(actor.agent))throw forbidden();
 if(!safeJob(id))throw bad();
 const j=await param(db,"SELECT job_id,account_id,run_id,step_id,agent,generation,selection_revision,input_digest FROM orch_jobs WHERE job_id=? AND account_id=? AND run_id=? AND agent=?",id,actor.account_id,actor.run_id,actor.agent).first();
 if(!j)throw missing();return j
}
async function leased(db,actor,id,body,t,extra=[]){
 if(!fields(body,['lease_epoch','lease_token',...extra]))throw bad();
 epoch(body.lease_epoch);leaseHashInput(body.lease_token);
 const j=await findJob(db,actor,id);const job={...j,lease_epoch:body.lease_epoch,lease_token:body.lease_token};
 return {job,fence:await leaseFence(job,actor,t)}
}
export async function heartbeat(db,actor,id,body,t){
 const {fence}=await leased(db,actor,id,body,t);
 const updated=await param(db,"UPDATE orch_jobs SET lease_expires_at=MIN(?,claimed_at+?),updated_at=? WHERE job_id=? AND claimed_at+?>? AND "+fence.sql+" RETURNING lease_expires_at AS expires_at",t+LEASE_SECONDS,LEASE_MAX,t,id,LEASE_MAX,t,...fence.params).all();
 const r=rows(updated)[0];if(!r)throw stale();
 return {ok:true,mode:MODE,job_id:id,expires_at:r.expires_at}
}
async function receipt(db,actor,id,body,t,kind,value){
 const hash=await digest(leaseHashInput(body.lease_token));
 const key=kind==='result'?'result_digest':'last_failure';
 const condition=kind==='result'?"j.state='shadow_done'":"j.state IN ('retry_wait','dead')";
 const r=await param(db,"SELECT j.state,j.result_digest,j.last_failure,j.available_at FROM orch_jobs j"+currentJoin+"WHERE j.job_id=? AND j.account_id=? AND j.run_id=? AND j.agent=? AND j.lease_epoch=? AND j.lease_hash=? AND j."+key+"=? AND "+condition+" AND "+currentCondition,id,actor.account_id,actor.run_id,actor.agent,epoch(body.lease_epoch),hash,value,t-MAX_SNAPSHOT_AGE,t+5).first();
 return r||null
}
export async function completeJob(db,actor,id,body,t){
 if(!hex64(body?.result_digest))throw bad();
 const {fence}=await leased(db,actor,id,body,t,['result_digest']);
 const info=await param(db,"UPDATE orch_jobs SET state='shadow_done',result_digest=?,finished_at=?,updated_at=? WHERE job_id=? AND "+fence.sql+" RETURNING state,result_digest",body.result_digest,t,t,id,...fence.params).all();
 const r=rows(info)[0];if(r)return {ok:true,mode:MODE,job_id:id,state:r.state,result_digest:r.result_digest,canonical_completed:false};
 const previous=await receipt(db,actor,id,body,t,'result',body.result_digest);
 if(previous)return {ok:true,mode:MODE,job_id:id,state:previous.state,result_digest:previous.result_digest,canonical_completed:false,replay:true};
 throw stale()
}
export async function failJob(db,actor,id,body,t){
 if(!FAILURE.has(body?.error_code))throw bad();
 const {fence}=await leased(db,actor,id,body,t,['error_code']);
 const retry=['transient','unavailable'].includes(body.error_code)?1:0;
 const info=await param(db,"UPDATE orch_jobs SET state=CASE WHEN ?=1 AND attempts<max_attempts THEN 'retry_wait' ELSE 'dead' END,available_at=CASE WHEN ?=1 AND attempts<max_attempts THEN ?+MIN(300,30*(1 << (attempts-1))) ELSE ? END,finished_at=CASE WHEN ?=1 AND attempts<max_attempts THEN NULL ELSE ? END,last_failure=?,updated_at=? WHERE job_id=? AND "+fence.sql+" RETURNING state,available_at,last_failure",retry,retry,t,t,retry,t,body.error_code,t,id,...fence.params).all();
 const r=rows(info)[0];if(r)return {ok:true,mode:MODE,job_id:id,state:r.state,available_at:r.available_at,error_code:r.last_failure};
 const previous=await receipt(db,actor,id,body,t,'failure',body.error_code);
 if(previous)return {ok:true,mode:MODE,job_id:id,state:previous.state,available_at:previous.available_at,error_code:previous.last_failure,replay:true};
 throw stale()
}

export async function getRun(db,actor,run,t){
 nowInt(t);
 if(!safeRun(run)||!safeAccount(actor?.account_id)||actor.run_id!==run||!['owner','coordinator','agent'].includes(actor.role)||actor.role==='agent'&&!safeAgent(actor.agent))throw forbidden();
 const only=actor.role==='agent'?" AND st.agent=?":"",jobOnly=actor.role==='agent'?" AND j.agent=?":"";
 const extra=actor.role==='agent'?[actor.agent]:[];
 const out=await db.batch([
  param(db,"SELECT run_id,head,revision,observed_at,agents_json FROM orch_runs WHERE account_id=? AND run_id=?",actor.account_id,run),
  param(db,"SELECT st.step_id,st.layer_id,st.agent,st.canonical_agent,st.selection_revision,st.selection_authorized,st.state,st.ready,st.generation,st.gate_state,st.evidence_verified,st.agent_verified,st.input_digest,st.deps_json,st.blocked_reason FROM orch_steps st JOIN orch_runs r ON r.account_id=st.account_id AND r.run_id=st.run_id AND st.snapshot_token=r.ingest_token WHERE st.account_id=? AND st.run_id=?"+only+" ORDER BY st.layer_id,st.step_id",actor.account_id,run,...extra),
  param(db,"SELECT j.job_id,j.step_id,j.agent,j.generation,j.state,j.attempts,j.max_attempts,j.available_at,j.lease_expires_at,j.last_failure,j.result_digest,j.updated_at FROM orch_jobs j WHERE j.account_id=? AND j.run_id=?"+jobOnly+" ORDER BY j.created_at DESC,j.job_id LIMIT 200",actor.account_id,run,...extra)
 ]);
 const r=rows(out[0])[0];if(!r)throw missing();
 const steps=rows(out[1]).map(({deps_json,...s})=>({...s,assignment_id:s.step_id,selection_authorized:!!s.selection_authorized,ready:!!s.ready,evidence_verified:!!s.evidence_verified,agent_verified:!!s.agent_verified,deps:JSON.parse(deps_json)}));
 const agents=JSON.parse(r.agents_json).filter(a=>actor.role!=='agent'||a.agent_id===actor.agent);
 return {ok:true,mode:MODE,run_id:r.run_id,head:r.head,revision:r.revision,observed_at:r.observed_at,fresh:r.observed_at>=t-MAX_SNAPSHOT_AGE&&r.observed_at<=t+5,agents,steps,jobs:rows(out[2])}
}
