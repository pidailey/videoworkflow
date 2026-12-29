import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {createWorker} from '../worker/index.js';
import {AUDIENCE} from '../worker/auth.js';
import {leaseFence,ingestSnapshot} from '../worker/queue.js';
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;');
sql.exec(readFileSync(new URL('../migrations/0001_orchestration.sql',import.meta.url),'utf8'));
class Statement{
 constructor(text,params=[]){this.text=text;this.params=params}
 bind(...params){return new Statement(this.text,params)}
 result(){const r=sql.prepare(this.text).all(...this.params);return {results:r,meta:{changes:sql.prepare('SELECT changes() n').get().n}}}
 async all(){return this.result()}
 async first(){return sql.prepare(this.text).get(...this.params)||null}
}
const db={prepare:s=>new Statement(s),async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const results=stmts.map(s=>s.result());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}};
let t=1798380000;
const worker=createWorker({time:()=>t});
const secret='aa'.repeat(32),portalSecret='bc'.repeat(32),origin='https://orchestration.example.test',run='fixture-run',acct='portal-fixture-account-a',other='portal-fixture-account-b';
const env={ORCHESTRATION_MODE:'shadow',ORCHESTRATION_ORIGIN:origin,ORCHESTRATION_AUTH_SECRET:secret,ORCHESTRATION_PORTAL_AUTH_SECRET:portalSecret,ORCHESTRATION_DB:db,FORMATS_BLUEPRINT_SOURCE_HEAD:'b'.repeat(40)};
function token(role,agent,opts={},forceSecret){
 const p={aud:AUDIENCE,sub:'fixture-'+role,role,account_id:acct,run_id:run,iat:t,exp:t+600,...(agent?{agent}:{}),...opts};
 const encoded=Buffer.from(JSON.stringify(p)).toString('base64url');
 return encoded+'.'+createHmac('sha256',Buffer.from(forceSecret||(['planner','viewer'].includes(role)?portalSecret:secret),'hex')).update(encoded).digest('base64url')
}
async function call(method,path,role='owner',agent,body,opts={}){
 const headers={...(role?{authorization:'Bearer '+token(role,agent,opts.claims)}:{}),...(body===undefined?{}:{'content-type':'application/json'}),...opts.headers};
 const res=await worker.fetch(new Request(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),opts.env||env);
 return {status:res.status,data:await res.json()}
}
const agent=(agent_id,availability,capabilities)=>({agent_id,availability,...(capabilities?{capabilities}:{})});
const roster=[agent('Muse/Subhajit','verified',['05-reference']),agent('Gemini','verified',['01-research']),agent('ChatGPT','verified',['02-hooks']),agent('Claude','unknown'),agent('Future/Review','verified',['05-reference'])];
const st=(step_id,canonical_agent,state,deps,tag='a',gate_state='not_required')=>({step_id,agent:null,canonical_agent,selection_revision:null,selection_authorized:false,state,deps,gate_state,evidence_verified:false,ready:false,input_digest:tag.repeat(64)});
const authorized=(s,id,rev)=>({...s,agent:id,canonical_agent:id,selection_revision:rev,selection_authorized:true,ready:true,evidence_verified:true});
const initial=[st('05-reference','Muse/Subhajit','pending',[]),st('01-research','Gemini','pending',['05-reference']),st('02-hooks','ChatGPT','pending',['01-research'],'a','pending')];
let snapshot={run_id:run,head:'a'.repeat(40),revision:1,state_digest:'b'.repeat(64),observed_at:t,agents:roster,steps:initial};
const ingest=(s,account_id=acct)=>call('POST','/v1/runs/snapshot','coordinator',undefined,s,{claims:{account_id}});
const claim=(a,account_id=acct)=>call('POST','/v1/jobs/claim','agent',a,{run_id:run},{claims:{account_id}});
const leaseBody=(lease,extra={})=>({lease_epoch:lease.lease_epoch,lease_token:lease.lease_token,...extra});
const action=(name,lease,extra={},agentId=lease.agent,account_id=acct)=>call('POST','/v1/jobs/'+lease.job_id+'/'+name,'agent',agentId,leaseBody(lease,extra),{claims:{account_id}});
const getPlan=(account_id=acct,role='owner')=>call('GET','/v1/runs/'+run+'/plan',role,undefined,undefined,{claims:{account_id}});
const choose=(assignment_id,agent_id,expected_plan_revision,expected_source_revision,account_id=acct,role='owner')=>call('POST','/v1/runs/'+run+'/plan',role,undefined,{assignment_id,agent_id,expected_plan_revision,expected_source_revision,confirmed:true},{claims:{account_id}});
assert.equal((await call('GET','/v1/readiness',null)).status,401);
assert.equal((await call('GET','/v1/readiness','owner',undefined,undefined,{env:{...env,ORCHESTRATION_MODE:'live'}})).status,503);
assert.equal((await call('GET','/v1/readiness','owner',undefined,undefined,{claims:{exp:t-1}})).status,401);
assert.equal((await call('GET','/v1/readiness','owner',undefined,undefined,{claims:{account_id:null}})).status,401);
assert.equal((await call('GET','/v1/readiness','owner',undefined,undefined,{claims:{aud:'wrong'}})).status,401);
assert.equal((await call('GET','/v1/readiness','owner',undefined,undefined,{headers:{cookie:'fake=1'}})).status,403);
assert.equal((await call('GET','/v1/readiness','owner',undefined,undefined,{headers:{origin:'https://other.example'}})).status,403);
assert.equal((await call('GET','/v1/readiness')).data.production_execution,false);
assert.equal((await call('GET','/v1/readiness','owner',undefined,undefined,{headers:{authorization:'Bearer '+token('owner',undefined,{},portalSecret)}})).status,401,'portal key cannot forge owner');
assert.equal((await call('GET','/v1/readiness','planner',undefined,undefined,{headers:{authorization:'Bearer '+token('planner',undefined,{},secret)}})).status,401,'private/portal keys are distinct domains');
assert.equal((await call('GET','/v1/readiness','planner',undefined,undefined,{claims:{account_id:'console-owner-fixture'}})).status,401,'portal key cannot target owner namespace');
assert.equal((await call('GET','/v1/readiness','planner',undefined,undefined,{env:{...env,ORCHESTRATION_PORTAL_AUTH_SECRET:secret}})).status,401,'same secret not accepted for portal delegation');

// Verified Console principals have private plan-only scopes, not owner/agent authority.
const consoleA='console-drive-'+'1'.repeat(64),consoleB='console-drive-'+'2'.repeat(64),consoleMaster='console-master-'+'3'.repeat(64);
const consoleRun='draft-current-video-v8-topic';
const scopedConsole=(role,account_id,run_id=consoleRun,forceSecret=secret)=>({claims:{account_id,run_id},headers:{authorization:'Bearer '+token(role,undefined,{account_id,run_id,sub:account_id},forceSecret)}});
assert.equal((await call('POST','/v1/blueprints/current-video-v8-topic','planner',undefined,{},scopedConsole('planner',consoleA))).status,200);
assert.equal((await call('GET','/v1/runs/draft-current-video-v8-topic/plan','viewer',undefined,undefined,scopedConsole('viewer',consoleA))).status,200);
assert.equal((await call('POST','/v1/blueprints/current-video-v8-topic','viewer',undefined,{},scopedConsole('viewer',consoleA))).status,403);
assert.equal((await call('GET','/v1/runs/draft-current-video-v8-topic/plan','viewer',undefined,undefined,scopedConsole('viewer',consoleB))).status,404);
assert.equal((await call('GET','/v1/runs/draft-current-video-v8-topic/plan','planner',undefined,undefined,scopedConsole('planner',consoleMaster))).status,404);
assert.equal((await call('POST','/v1/blueprints/current-video-v8-topic','planner',undefined,{},scopedConsole('planner',consoleMaster))).status,200);
assert.equal((await call('GET','/v1/runs/draft-current-video-v8-topic/selection-receipts','planner',undefined,undefined,scopedConsole('planner',consoleA))).status,403);
assert.equal((await call('GET','/v1/runs/draft-current-video-v8-topic','viewer',undefined,undefined,scopedConsole('viewer',consoleA))).status,403);
assert.equal((await call('GET','/v1/runs/draft-current-video-v8-topic/plan','planner',undefined,undefined,scopedConsole('planner','console-drive-invalid'))).status,401);
assert.equal((await call('GET','/v1/runs/draft-current-video-v8-topic/plan','planner',undefined,undefined,scopedConsole('planner',consoleA,consoleRun,portalSecret))).status,401);
assert.equal((await call('GET','/v1/runs/draft-current-video-v8-topic/plan','planner',undefined,undefined,{headers:{authorization:'Bearer '+token('planner',undefined,{account_id:consoleA,run_id:consoleRun,sub:consoleB},secret)}})).status,401,'Console account and subject must match');
assert.equal((await call('GET','/v1/runs/draft-current-video-v8-topic/plan','viewer',undefined,undefined,{...scopedConsole('viewer',consoleA),env:{...env,ORCHESTRATION_PORTAL_AUTH_SECRET:secret}})).status,401,'equal keys cannot authorize Console planning');
assert.equal((await call('POST','/v1/runs/snapshot','owner',undefined,snapshot)).status,403);
assert.equal((await ingest({...snapshot,steps:[...initial.slice(0,1),authorized(initial[1],'Gemini',1),initial[2]]})).status,400,'dependency cannot be bypassed');
assert.equal((await ingest({...snapshot,steps:[{...initial[0],deps:['02-hooks']},...initial.slice(1)]})).status,400,'cycle rejected');
assert.equal((await ingest({...snapshot,steps:[authorized(initial[0],'Muse/Subhajit',1),...initial.slice(1)]})).status,409,'trusted snapshot alone cannot invent manual selection');
assert.equal((await ingest({...snapshot,steps:[{...authorized(initial[0],'Muse/Subhajit',1),blocked_reason:'manual_external_handoff'},...initial.slice(1)]})).status,400,'manual external handoff can never be a scheduling proof');
const first=await ingest(snapshot);assert.equal(first.status,200,JSON.stringify(first));assert.equal(first.data.queued,0);
assert.equal((await ingest(snapshot)).data.unchanged,true);
assert.equal((await ingest({...snapshot,state_digest:'c'.repeat(64),observed_at:t+1})).status,409);
assert.equal((await claim('Muse/Subhajit')).data.lease,null,'no default, including reference-first role');
assert.equal((await getPlan(other)).status,404,'no cross-account fallback');
assert.equal((await ingest(snapshot,other)).status,200);
let plan=await getPlan();assert.equal(plan.status,200);assert.equal(plan.data.plan_revision,0);
assert.equal(plan.data.layers[0].assignments[0].step_id,'05-reference');
const rows=plan.data.layers.flatMap(x=>x.assignments);
assert.equal(rows.length,3);
assert(rows.every(x=>x.effective_agent===null&&x.planned_agent===null&&x.selection_state==='unassigned'));
assert(rows.every(x=>x.eligible_agents.some(a=>a.agent_id==='Claude'&&a.capability_status==='unknown'&&a.selectable)));
assert((await getPlan(acct,'viewer')).data.layers.flatMap(x=>x.assignments).every(x=>x.eligible_agents.every(a=>!a.selectable)));
assert.equal((await choose('01-research','Claude',0,1,acct,'viewer')).status,403);
assert.equal((await call('GET','/v1/runs/'+run,'planner')).status,403,'planner token plan-only');
assert.equal((await call('GET','/v1/runs/'+run,'viewer')).status,403,'viewer token plan-only');
assert.equal((await choose('01-research','ChatGPT',0,1)).status,400,'known incompatible agent rejected');
const save=await choose('01-research','Claude',0,1,acct,'planner');assert.equal(save.status,200,JSON.stringify(save));assert.equal(save.data.plan_revision,1);
const chosen=save.data.layers.flatMap(x=>x.assignments).find(x=>x.step_id==='01-research');
assert.equal(chosen.planned_agent,'Claude');assert.equal(chosen.effective_agent,null);assert.equal(chosen.canonical_agent,'Gemini');assert.equal(chosen.requires_canonical_review,true);
assert.equal((await choose('02-hooks','Claude',0,1)).status,409,'stale plan CAS');
assert.equal((await getPlan(other)).data.plan_revision,0);
assert.equal((await choose('01-research','Gemini',0,1,other,'planner')).status,200);
assert.equal((await getPlan(acct)).data.layers.flatMap(x=>x.assignments).find(x=>x.step_id==='01-research').planned_agent,'Claude');
const select=await choose('05-reference','Muse/Subhajit',1,1);assert.equal(select.status,200,JSON.stringify(select));assert.equal(select.data.plan_revision,2);
assert.equal((await claim('Muse/Subhajit')).data.lease,null,'saved choice alone cannot lease');
const receipts=await call('GET','/v1/runs/'+run+'/selection-receipts','coordinator');
assert.equal(receipts.status,200,JSON.stringify(receipts));assert.equal(receipts.data.receipts.length,2);
const receipt=receipts.data.receipts.map(x=>{const [payload,sig]=x.split('.');assert.equal(sig,createHmac('sha256',Buffer.from(secret,'hex')).update(payload).digest('base64url'));return JSON.parse(Buffer.from(payload,'base64url').toString())}).find(x=>x.assignment_id==='05-reference');
assert.equal(receipt.aud,'pidailey-assignment-selection-v1');assert.equal(receipt.account_id,acct);assert.equal(receipt.selection_revision,2);assert.equal(receipt.agent_id,'Muse/Subhajit');
assert.equal((await call('GET','/v1/runs/'+run+'/selection-receipts','planner')).status,403);
t++;snapshot={...snapshot,observed_at:t,steps:[authorized(initial[0],'Muse/Subhajit',2),...initial.slice(1)]};
assert.equal((await ingest(snapshot,other)).status,409,'account A selection cannot authorize account B');
const accepted=await ingest(snapshot);assert.equal(accepted.status,200,JSON.stringify(accepted));assert.equal(accepted.data.queued,1);
const pair=await Promise.all([claim('Muse/Subhajit'),claim('Muse/Subhajit')]);
const leases=pair.map(x=>x.data.lease).filter(Boolean);assert.equal(leases.length,1);const one=leases[0];
assert.equal(one.step_id,'05-reference');assert.equal(one.lease_epoch,1);assert.equal(one.account_id,acct);
assert.equal((await choose('05-reference','Claude',2,1)).status,409,'leased assignment locked');
assert.equal((await action('heartbeat',one,{},'Muse/Subhajit',other)).status,404);
assert.equal((await action('heartbeat',one,{},'Gemini')).status,404);
const bad={...one,lease_token:'x'.repeat(43)};assert.equal((await action('heartbeat',bad)).status,409);
t+=10;assert.equal((await action('heartbeat',one)).status,200);
const fence=await leaseFence(one,{role:'agent',account_id:acct,run_id:run,agent:one.agent},t);
assert.equal(sql.prepare('SELECT CASE WHEN '+fence.sql+' THEN 1 ELSE 0 END AS allowed').get(...fence.params).allowed,1);
const staleSelectionFence=await leaseFence({...one,selection_revision:one.selection_revision+1},{role:'agent',account_id:acct,run_id:run,agent:one.agent},t);
assert.equal(sql.prepare('SELECT CASE WHEN '+staleSelectionFence.sql+' THEN 1 ELSE 0 END AS allowed').get(...staleSelectionFence.params).allowed,0,'selection revision is fenced');
snapshot={...snapshot,head:'c'.repeat(40),observed_at:t};assert.equal((await ingest(snapshot)).status,200);assert.equal((await action('heartbeat',one)).status,200);
t++;snapshot={...snapshot,revision:2,state_digest:'d'.repeat(64),observed_at:t,steps:[{...snapshot.steps[0],input_digest:'e'.repeat(64)},...initial.slice(1)]};assert.equal((await ingest(snapshot)).status,200);
assert.equal((await action('complete',one,{result_digest:'f'.repeat(64)})).status,409);
const two=(await claim('Muse/Subhajit')).data.lease;assert(two);assert.notEqual(two.job_id,one.job_id);assert.equal(two.generation,one.generation+1);
assert.equal((await action('fail',two,{error_code:'transient'})).data.state,'retry_wait');
assert.equal((await action('fail',two,{error_code:'transient'})).data.replay,true);
assert.equal((await claim('Muse/Subhajit')).data.lease,null);
t+=31;const three=(await claim('Muse/Subhajit')).data.lease;assert(three);assert.equal(three.job_id,two.job_id);assert.equal(three.lease_epoch,2);
assert.equal((await action('heartbeat',two)).status,409);
t+=151;const four=(await claim('Muse/Subhajit')).data.lease;assert(four);assert.equal(four.lease_epoch,3);
assert.equal((await action('heartbeat',three)).status,409);
const complete=await action('complete',four,{result_digest:'f'.repeat(64)});assert.equal(complete.status,200,JSON.stringify(complete));assert.equal(complete.data.canonical_completed,false);
assert.equal((await action('complete',four,{result_digest:'f'.repeat(64)})).data.replay,true);
assert.equal((await action('complete',four,{result_digest:'a'.repeat(64)})).status,409);
const view=(await call('GET','/v1/runs/'+run)).data;assert.equal(view.steps.find(s=>s.step_id==='05-reference').state,'pending');
assert.equal((await claim('Gemini')).data.lease,null);
t++;snapshot={...snapshot,revision:3,state_digest:'a'.repeat(64),observed_at:t,steps:[st('05-reference','Muse/Subhajit','done',[],'e'),st('01-research','Gemini','pending',['05-reference'],'f'),initial[2]]};assert.equal((await ingest(snapshot)).status,200);
assert.equal((await choose('05-reference','Claude',2,3)).status,409);
const reselect=await choose('01-research','Gemini',2,3);assert.equal(reselect.status,200,JSON.stringify(reselect));assert.equal(reselect.data.plan_revision,3);
t++;snapshot={...snapshot,observed_at:t,steps:[snapshot.steps[0],authorized(snapshot.steps[1],'Gemini',3),snapshot.steps[2]]};assert.equal((await ingest(snapshot)).status,200);
const research=(await claim('Gemini')).data.lease;assert(research);t+=301;assert.equal((await action('heartbeat',research)).status,409);assert.equal((await claim('Gemini')).data.lease,null);
// Reserved pre-run plan is deterministic, all-unassigned, and private.
const draftRun='draft-current-short-v7',draftClaims={run_id:draftRun,account_id:acct};
const beforeDraft=await call('GET','/v1/runs/draft-current-short-v7/plan','planner',undefined,undefined,{claims:draftClaims});
assert.equal(beforeDraft.status,404);
const draft=await call('POST','/v1/blueprints/current-short-v7','planner',undefined,{}, {claims:draftClaims});
assert.equal(draft.status,200,JSON.stringify(draft));
assert(draft.data.layers.flatMap(x=>x.assignments).every(x=>x.planned_agent===null&&x.effective_agent===null&&x.selection_state==='unassigned'));
assert.equal((await call('POST','/v1/jobs/claim','agent','Gemini',{run_id:draftRun},{claims:draftClaims})).status,403);
const dbefore=await call('GET','/v1/runs/draft-current-short-v7/plan','viewer',undefined,undefined,{claims:{...draftClaims,account_id:other}});
assert.equal(dbefore.status,404);
assert.equal((await call('POST','/v1/blueprints/current-short-v7','viewer',undefined,{}, {claims:draftClaims})).status,403);
assert.equal((await call('POST','/v1/blueprints/current-short-v7','planner',undefined,{head:'bad'}, {claims:draftClaims})).status,400);
assert.deepEqual((await call('GET','/v1/runs/draft-current-short-v7/selection-receipts','coordinator',undefined,undefined,{claims:draftClaims})).data.receipts,[]);
console.log('PASS: account-scoped unassigned defaults, no implicit readiness, private viewer/planner/owner roles, manual selection CAS and signed proof, verified capability, atomic claims, stale/expired fence, bounded retry, idempotent shadow completion, no canonical mutation or cross-account transfer');
