// Ordinary private display choices deliberately cannot create canonical
// receipts, queue jobs, authorize a provider, dispatch, or modify GitHub.
import {QueueError,MODE,isDraftRun,retiredDraft} from './queue.js';
import {safeRun,safeAccount,digest,hex40} from './auth.js';
import {blueprintGraph,requiredAgent} from './blueprint.js';
const MAX_AGE=70*60; // same saved canonical observation bound as Console
const agents=['ChatGPT','Claude','Gemini','Muse'];
const canonicalAgent=a=>a==='Muse/Subhajit'?'Muse':a;
const states=new Set(['pending','claimed','blocked','done','skipped','failed','cancelled']);
const stepId=v=>typeof v==='string'&&/^(?:0[1-9]|1[0-2])-[a-z][a-z0-9-]{0,40}$/.test(v);
const int=v=>Number.isSafeInteger(v)&&v>=0;
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const bad=()=>new QueueError(400,'invalid_request'),denied=()=>new QueueError(403,'forbidden'),stale=()=>new QueueError(409,'stale_plan_or_source');
const p=(db,sql,...args)=>db.prepare(sql).bind(...args);
const rows=r=>r?.results||[];
function scope(actor,run,write){if(!safeRun(run)||isDraftRun(run)||retiredDraft(run)||!safeAccount(actor?.account_id)||actor.run_id!==run||!(write?['owner','planner']:['owner','planner','viewer']).includes(actor.role))throw denied()}
async function normalize(v,run,t){
 if(!fields(v,['run_id','source_head','source_revision','generation','observed_at','steps','workflow_version',...(v?.workflow_version===8?['workflow_route']:[])])||![7,8,9].includes(v.workflow_version)||v.workflow_version===8&&!['topic','reference'].includes(v.workflow_route)||v.run_id!==run||!hex40(v.source_head)||!int(v.source_revision)||v.source_revision<1||!int(v.generation)||v.generation<1||!int(v.observed_at)||v.observed_at>(t+5)*1000||!Array.isArray(v.steps)||v.steps.length<1||v.steps.length>12)throw bad();
 const map=new Map();
 for(const s of v.steps){
  if(!fields(s,['step_id','state','canonical_agent','effective_agent','deps'])||!stepId(s.step_id)||map.has(s.step_id)||!states.has(s.state)||!(s.canonical_agent===null||agents.includes(canonicalAgent(s.canonical_agent)))||!(s.effective_agent===null||s.effective_agent===s.canonical_agent)||!Array.isArray(s.deps)||s.deps.length>12||s.deps.some(x=>!stepId(x)||x===s.step_id)||new Set(s.deps).size!==s.deps.length)throw bad();
  map.set(s.step_id,{...s,deps:[...s.deps].sort()});
 }
 {
  const graph=blueprintGraph(v.workflow_version===7?'short':v.workflow_version===8?'video':'clip',v.workflow_version,v.workflow_route);
  if(map.size!==graph.length||graph.some(x=>!map.has(x.step_id)||map.get(x.step_id).state==='skipped'||v.workflow_version>=7&&map.get(x.step_id).canonical_agent!==null&&map.get(x.step_id).canonical_agent!==requiredAgent(v.workflow_version,x.step_id,v.workflow_route)||JSON.stringify(map.get(x.step_id).deps)!==JSON.stringify([...x.deps].sort())))throw bad();
 }
 const depth=new Map(),visiting=new Set();
 function walk(id){if(depth.has(id))return depth.get(id);if(visiting.has(id)||!map.has(id))throw bad();visiting.add(id);const ds=map.get(id).deps;const n=ds.length?1+Math.max(...ds.map(walk)):0;visiting.delete(id);depth.set(id,n);return n}
 const steps=[...map.values()].sort((a,b)=>a.step_id.localeCompare(b.step_id)).map(s=>({...s,layer_id:'layer-'+String(walk(s.step_id)).padStart(2,'0')}));
 // Exclude expiry-derived effective agent, HEAD (unrelated commits can change
 // it), and observation timestamp. Revision/generation + canonical graph bind source.
 const source_digest=await digest(JSON.stringify([run,v.source_revision,v.generation,steps.map(({effective_agent,...s})=>s)]));
 const source_review=await digest(JSON.stringify([v.source_head,v.generation,v.source_revision,source_digest]));
 return {...v,steps,source_digest,source_review,fresh:v.observed_at>=(t-MAX_AGE)*1000};
}
async function read(db,actor,s){
 const args=[actor.account_id,s.run_id,s.generation];
 const out=await db.batch([
  p(db,"SELECT * FROM orch_display_plans WHERE account_id=? AND run_id=? AND generation=?",...args),
  p(db,"SELECT step_id,planned_agent,source_revision,source_digest,selection_revision FROM orch_display_selections WHERE account_id=? AND run_id=? AND generation=?",...args),
  p(db,"SELECT MAX(generation) AS generation FROM orch_display_plans WHERE account_id=? AND run_id=?",actor.account_id,s.run_id)
 ]);
 const plan=rows(out[0])[0],latest=rows(out[2])[0]?.generation??0;
 if(latest>s.generation||plan&&(plan.source_revision>s.source_revision||plan.observed_at>s.observed_at||plan.source_revision===s.source_revision&&plan.source_digest!==s.source_digest||plan.observed_at===s.observed_at&&plan.source_head!==s.source_head))throw stale();
 return {plan,revision:plan?.revision??0,selections:new Map(rows(out[1]).map(x=>[x.step_id,x]))}
}
function project(s,data,actor){
 const layers=new Map();
 for(const st of s.steps){
  const old=data.selections.get(st.step_id),editable=actor.role!=='viewer'&&s.fresh&&st.state==='pending';
  const state=!old?'unassigned':old.source_revision!==s.source_revision||old.source_digest!==s.source_digest?'needs_review':'planned';
  const row={assignment_id:st.step_id,step_id:st.step_id,effective_agent:canonicalAgent(st.effective_agent),canonical_agent:canonicalAgent(st.canonical_agent),planned_agent:s.workflow_version>=7&&canonicalAgent(old?.planned_agent)!==requiredAgent(s.workflow_version,st.step_id,s.workflow_route)?null:canonicalAgent(old?.planned_agent??null),state:st.state,shadow_state:null,deps:st.deps,selection_revision:old?.selection_revision??null,selection_state:state,requires_canonical_review:!!old,...(s.workflow_version>=7?{required_agent:requiredAgent(s.workflow_version,st.step_id,s.workflow_route)}:{}),eligible_agents:agents.filter(agent_id=>s.workflow_version===6||agent_id===requiredAgent(s.workflow_version,st.step_id,s.workflow_route)).map(agent_id=>({agent_id,availability:'unknown',capability_status:'unknown',selectable:editable&&(s.workflow_version===6||agent_id===requiredAgent(s.workflow_version,st.step_id,s.workflow_route))}))};
  if(!layers.has(st.layer_id))layers.set(st.layer_id,{layer_id:st.layer_id,assignments:[]});layers.get(st.layer_id).assignments.push(row)
 }
 return {ok:true,mode:MODE,run_id:s.run_id,...(s.workflow_version>=7?{workflow_version:s.workflow_version,...(s.workflow_version===8?{workflow_route:s.workflow_route}:{})}:{}),plan_revision:data.revision,source_revision:s.source_revision,source_head:s.source_head,source_review:s.source_review,fresh:s.fresh,layers:[...layers.values()].sort((a,b)=>a.layer_id.localeCompare(b.layer_id))}
}
export async function displayPlan(db,actor,run,body,t){
 // Trusted service callers alone sign planner/viewer actors. Browser
 // request bodies never supply the source; the gateways attach it.
 if(!fields(body,['source','choice']))throw bad();
 const write=body.choice!==null;
 scope(actor,run,write);
 const s=await normalize(body.source,run,t),data=await read(db,actor,s);
 if(!write)return project(s,data,actor); // absolutely no writes on read path
 const c=body.choice;
 if(!fields(c,['assignment_id','agent_id','expected_plan_revision','expected_source_revision','expected_source_review','confirmed'])||c.confirmed!==true||!stepId(c.assignment_id)||!(c.agent_id===null||agents.includes(canonicalAgent(c.agent_id)))||!int(c.expected_plan_revision)||!int(c.expected_source_revision)||typeof c.expected_source_review!=='string'||!/^[a-f0-9]{64}$/.test(c.expected_source_review))throw bad();
 const step=s.steps.find(x=>x.step_id===c.assignment_id);
 if(!s.fresh||!step||step.state!=='pending'||s.workflow_version>=7&&c.agent_id!==null&&canonicalAgent(c.agent_id)!==requiredAgent(s.workflow_version,step.step_id,s.workflow_route)||c.expected_source_revision!==s.source_revision||c.expected_source_review!==s.source_review||c.expected_plan_revision!==data.revision||data.revision>=Number.MAX_SAFE_INTEGER)throw stale();
 const account=actor.account_id,next=data.revision+1,token=crypto.randomUUID(),args=[account,run,s.generation];
 const prior="COALESCE((SELECT revision FROM orch_display_plans WHERE account_id=? AND run_id=? AND generation=?),0)=?";
 const noLater="NOT EXISTS(SELECT 1 FROM orch_display_plans WHERE account_id=? AND run_id=? AND generation>?)";
 const own="EXISTS(SELECT 1 FROM orch_display_plans WHERE account_id=? AND run_id=? AND generation=? AND update_token=?)";
 const batch=[p(db,"INSERT INTO orch_display_plans(account_id,run_id,generation,revision,source_revision,source_head,source_digest,observed_at,update_token,updated_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE "+prior+" AND "+noLater+" ON CONFLICT(account_id,run_id,generation) DO UPDATE SET revision=excluded.revision,source_revision=excluded.source_revision,source_head=excluded.source_head,source_digest=excluded.source_digest,observed_at=excluded.observed_at,update_token=excluded.update_token,updated_at=excluded.updated_at WHERE orch_display_plans.revision=? AND excluded.source_revision>=orch_display_plans.source_revision AND excluded.observed_at>=orch_display_plans.observed_at AND (excluded.source_revision<>orch_display_plans.source_revision OR excluded.source_digest=orch_display_plans.source_digest) AND (excluded.observed_at<>orch_display_plans.observed_at OR excluded.source_head=orch_display_plans.source_head)",...args,next,s.source_revision,s.source_head,s.source_digest,s.observed_at,token,t,...args,data.revision,...args,data.revision)];
 if(c.agent_id===null)batch.push(p(db,"DELETE FROM orch_display_selections WHERE account_id=? AND run_id=? AND generation=? AND step_id=? AND "+own,...args,step.step_id,...args,token));
 else batch.push(p(db,"INSERT INTO orch_display_selections(account_id,run_id,generation,step_id,planned_agent,source_revision,source_digest,selection_revision,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE "+own+" ON CONFLICT(account_id,run_id,generation,step_id) DO UPDATE SET planned_agent=excluded.planned_agent,source_revision=excluded.source_revision,source_digest=excluded.source_digest,selection_revision=excluded.selection_revision,updated_at=excluded.updated_at",...args,step.step_id,canonicalAgent(c.agent_id),s.source_revision,s.source_digest,next,t,...args,token));
 const out=await db.batch(batch);if(out[0]?.meta?.changes!==1||c.agent_id!==null&&out[1]?.meta?.changes!==1)throw stale();
 // Return the exact transaction result from local data. Re-reading can race a
 // different user's tab and turn a successful save into false acknowledgement.
 const selections=new Map(data.selections);
 if(c.agent_id===null)selections.delete(step.step_id);else selections.set(step.step_id,{planned_agent:canonicalAgent(c.agent_id),source_revision:s.source_revision,source_digest:s.source_digest,selection_revision:next});
 return project(s,{revision:next,selections},actor)
}
