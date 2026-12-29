import {requiredAgent,draftFormat} from './blueprint.js';
import {MODE,MAX_SNAPSHOT_AGE,QueueError,isDraftRun,retiredDraft} from './queue.js';
import {safeRun,safeAccount,safeAgent,signSelectionReceipt} from './auth.js';
const bad=()=>new QueueError(400,'invalid_request'),forbidden=()=>new QueueError(403,'forbidden'),stale=()=>new QueueError(409,'stale_plan_or_source'),missing=()=>new QueueError(404,'not_found');
const safeStep=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(v);
const int=v=>Number.isSafeInteger(v)&&v>=0;
function planScope(actor,run,roles){if(!safeRun(run)||retiredDraft(run)||!safeAccount(actor?.account_id)||actor.run_id!==run||!roles.includes(actor.role))throw forbidden()}
function p(db,sql,...args){return db.prepare(sql).bind(...args)}
const rows=r=>r?.results||[];
const cap=(a,id)=>Array.isArray(a?.capabilities)?a.capabilities.includes(id)?'verified':'incompatible':'unknown';
function fresh(r,t){return r.observed_at>=t-MAX_SNAPSHOT_AGE&&r.observed_at<=t+5}
const locked=s=>s.state!=='pending'||['leased','shadow_done'].includes(s.shadow_state);
async function readPlan(db,account,run){
 const results=await db.batch([
  p(db,"SELECT run_id,head,revision,observed_at,ingest_token,agents_json FROM orch_runs WHERE account_id=? AND run_id=?",account,run),
  p(db,"SELECT revision FROM orch_plans WHERE account_id=? AND run_id=?",account,run),
  p(db,"SELECT st.step_id,st.layer_id,st.agent,st.canonical_agent,st.selection_revision AS effective_selection_revision,st.selection_authorized,st.state,st.generation,st.input_digest,st.deps_json,j.state AS shadow_state FROM orch_steps st JOIN orch_runs r ON r.account_id=st.account_id AND r.run_id=st.run_id AND st.snapshot_token=r.ingest_token LEFT JOIN orch_jobs j ON j.account_id=st.account_id AND j.run_id=st.run_id AND j.step_id=st.step_id AND j.generation=st.generation WHERE st.account_id=? AND st.run_id=? ORDER BY st.layer_id,st.step_id",account,run),
  p(db,"SELECT step_id,planned_agent,source_generation,source_revision,selection_revision FROM orch_plan_assignments WHERE account_id=? AND run_id=?",account,run)
 ]);
 const r=rows(results[0])[0];if(!r)throw missing();
 return {r,revision:rows(results[1])[0]?.revision??0,steps:rows(results[2]),selections:new Map(rows(results[3]).map(x=>[x.step_id,x])),agents:JSON.parse(r.agents_json)}
}
function project(data,t,canEdit){
 const {r,revision,steps,selections,agents}=data,isFresh=fresh(r,t),layers=new Map(),cycle=draftFormat(r.run_id);
 for(const s of steps){
  const saved=selections.get(s.step_id),candidate=saved&&agents.find(a=>a.agent_id===saved.planned_agent);
  const authorized=!!saved&&s.selection_authorized===1&&saved.planned_agent===s.agent&&saved.selection_revision===s.effective_selection_revision;
  const state=!saved?'unassigned':authorized?'authorized':saved.source_generation!==s.generation||!candidate||cap(candidate,s.step_id)==='incompatible'?'needs_review':'planned';
  const eligible_agents=agents.filter(a=>!cycle||a.agent_id===requiredAgent(cycle.version,s.step_id,cycle.route)).map(a=>({agent_id:a.agent_id,availability:a.availability,capability_status:cap(a,s.step_id),selectable:canEdit&&isFresh&&!locked(s)&&cap(a,s.step_id)!=='incompatible'}));
  const row={assignment_id:s.step_id,step_id:s.step_id,effective_agent:authorized?s.agent:null,canonical_agent:s.canonical_agent,planned_agent:saved?.planned_agent??null,state:s.state,shadow_state:s.shadow_state||null,deps:JSON.parse(s.deps_json),selection_revision:saved?.selection_revision??null,selection_state:state,requires_canonical_review:!!saved&&!authorized,...(cycle?{required_agent:requiredAgent(cycle.version,s.step_id,cycle.route)}:{}),eligible_agents};
  if(!layers.has(s.layer_id))layers.set(s.layer_id,{layer_id:s.layer_id,assignments:[]});
  layers.get(s.layer_id).assignments.push(row)
 }
 return {ok:true,mode:MODE,run_id:r.run_id,...(cycle?{workflow_version:cycle.version,...(cycle.version===8?{workflow_route:cycle.route}:{})}:{}),plan_revision:revision,source_revision:r.revision,source_head:r.head,fresh:isFresh,layers:[...layers.values()]}
}
export async function getPlan(db,actor,run,t){
 planScope(actor,run,['owner','planner','viewer']);return project(await readPlan(db,actor.account_id,run),t,actor.role!=='viewer')
}
export async function savePlanChoice(db,actor,run,body,t){
 planScope(actor,run,['owner','planner']);
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!=='agent_id,assignment_id,confirmed,expected_plan_revision,expected_source_revision'||body.confirmed!==true||!safeStep(body.assignment_id)||!(body.agent_id===null||safeAgent(body.agent_id))||!int(body.expected_plan_revision)||!int(body.expected_source_revision))throw bad();
 const account=actor.account_id,data=await readPlan(db,account,run),r=data.r;
 if(!fresh(r,t)||r.revision!==body.expected_source_revision||data.revision!==body.expected_plan_revision)throw stale();
 const step=data.steps.find(s=>s.step_id===body.assignment_id),agent=data.agents.find(a=>a.agent_id===body.agent_id);
 if(!step||locked(step))throw stale();
 if(body.agent_id!==null&&(!agent||cap(agent,step.step_id)==='incompatible'||draftFormat(run)&&requiredAgent(draftFormat(run).version,step.step_id,draftFormat(run).route)!==body.agent_id))throw bad();
 const token=crypto.randomUUID(),next=data.revision+1;
 const guard="EXISTS(SELECT 1 FROM orch_runs r JOIN orch_steps st ON st.account_id=r.account_id AND st.run_id=r.run_id AND st.snapshot_token=r.ingest_token WHERE r.account_id=? AND r.run_id=? AND r.revision=? AND r.ingest_token=? AND r.observed_at>=? AND r.observed_at<=? AND st.step_id=? AND st.generation=? AND st.state='pending' AND NOT EXISTS(SELECT 1 FROM orch_jobs j WHERE j.account_id=st.account_id AND j.run_id=st.run_id AND j.step_id=st.step_id AND j.generation=st.generation AND j.state IN ('leased','shadow_done')))";
 const ownPlan="EXISTS(SELECT 1 FROM orch_plans WHERE account_id=? AND run_id=? AND update_token=?)";
 const batch=[
  p(db,"INSERT INTO orch_plans(account_id,run_id,revision,source_revision,source_snapshot_token,update_token,updated_at) SELECT ?,?,?,?,?,?,? WHERE "+guard+" AND COALESCE((SELECT revision FROM orch_plans WHERE account_id=? AND run_id=?),0)=? ON CONFLICT(account_id,run_id) DO UPDATE SET revision=excluded.revision,source_revision=excluded.source_revision,source_snapshot_token=excluded.source_snapshot_token,update_token=excluded.update_token,updated_at=excluded.updated_at WHERE orch_plans.revision=?",account,run,next,r.revision,r.ingest_token,token,t,account,run,r.revision,r.ingest_token,t-MAX_SNAPSHOT_AGE,t+5,step.step_id,step.generation,account,run,data.revision,data.revision),
  body.agent_id===null?p(db,"DELETE FROM orch_plan_assignments WHERE account_id=? AND run_id=? AND step_id=? AND "+ownPlan,account,run,step.step_id,account,run,token):p(db,"INSERT INTO orch_plan_assignments(account_id,run_id,step_id,planned_agent,source_generation,source_revision,selection_revision,updated_at) SELECT ?,?,?,?,?,?,?,? WHERE "+ownPlan+" ON CONFLICT(account_id,run_id,step_id) DO UPDATE SET planned_agent=excluded.planned_agent,source_generation=excluded.source_generation,source_revision=excluded.source_revision,selection_revision=excluded.selection_revision,updated_at=excluded.updated_at",account,run,step.step_id,agent.agent_id,step.generation+(step.selection_authorized===1?1:0),r.revision,next,t,account,run,token),
  // A changed manual selection can only revoke shadow eligibility, never
  // create it. The trusted canonical snapshot must explicitly reauthorize.
  p(db,"UPDATE orch_steps SET agent=NULL,selection_revision=NULL,selection_authorized=0,ready=0,agent_verified=0,generation=generation+CASE WHEN selection_authorized=1 THEN 1 ELSE 0 END,blocked_reason='unassigned' WHERE account_id=? AND run_id=? AND step_id=? AND "+ownPlan,account,run,step.step_id,account,run,token),
  p(db,"UPDATE orch_jobs SET state='superseded',finished_at=?,updated_at=? WHERE account_id=? AND run_id=? AND step_id=? AND state IN ('queued','retry_wait') AND "+ownPlan,t,t,account,run,step.step_id,account,run,token)
 ];
 const out=await db.batch(batch);
 if(out[0]?.meta?.changes!==1||(body.agent_id!==null&&out[1]?.meta?.changes!==1)||out[2]?.meta?.changes!==1)throw stale();
 return getPlan(db,actor,run,t)
}
export async function getSelectionReceipts(db,actor,run,t,secret){
 planScope(actor,run,['coordinator']);
 if(isDraftRun(run))return {ok:true,mode:MODE,receipts:[]};
 const data=await readPlan(db,actor.account_id,run),r=data.r;
 if(!fresh(r,t))throw stale();
 const receipts=[];
 for(const s of data.steps){
  const saved=data.selections.get(s.step_id),a=saved&&data.agents.find(x=>x.agent_id===saved.planned_agent);
  if(!saved||!a||s.state!=='pending'||cap(a,s.step_id)==='incompatible')continue;
  // A changed step generation invalidates an unverified choice. Never
  // re-sign it against a newly observed head/input just because the saved
  // agent name still matches. Only an already-current, independently
  // authorized canonical selection may have advanced generation during
  // the authorization transition itself.
  const currentAuthorized=s.selection_authorized===1&&s.canonical_agent===saved.planned_agent&&s.agent===saved.planned_agent&&s.effective_selection_revision===saved.selection_revision;
  if(saved.source_generation!==s.generation&&!currentAuthorized)continue;
  // Proof of manual choice only, not proof of canonical assignment/capability.
  receipts.push(await signSelectionReceipt({aud:'pidailey-assignment-selection-v1',account_id:actor.account_id,run_id:run,assignment_id:s.step_id,agent_id:a.agent_id,selection_revision:saved.selection_revision,source_head:r.head,source_revision:r.revision,input_digest:s.input_digest,iat:t,exp:t+300},secret))
 }
 return {ok:true,mode:MODE,receipts}
}
