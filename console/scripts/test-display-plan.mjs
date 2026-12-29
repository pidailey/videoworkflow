import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createWorker} from '../../orchestrator/worker/index.js';
import {assignmentPlanGateway} from '../worker/assignment-plan-gateway.js';
import {readLivePlanSource} from '../worker/live-plan-source.js';
import {createAssignmentPlanHandler} from '../../portal/worker/assignment-plan.js';
import {WorkflowSharedRuns} from '../worker/workflow-portal.js';

function database(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 const metrics={statements:0,bytes:0};
 class Statement{
  constructor(text,params=[]){this.text=text;this.params=params}
  bind(...params){return new Statement(this.text,params)}
  result(){const results=sql.prepare(this.text).all(...this.params);return {results,meta:{changes:sql.prepare('SELECT changes() n').get().n}}}
  async first(){const row=sql.prepare(this.text).get(...this.params)||null;metrics.statements++;metrics.bytes+=Buffer.byteLength(JSON.stringify(row));return row}
  async all(){return this.result()}
 }
 return {sql,metrics,prepare:s=>new Statement(s),async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const results=stmts.map(s=>s.result());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}}
}
const canonical=database(),planner=database();
canonical.sql.exec("CREATE TABLE workspace(id TEXT PRIMARY KEY,payload TEXT,updated TEXT);CREATE TABLE run_lifecycle(run TEXT PRIMARY KEY,generation INTEGER,active INTEGER,updated TEXT);CREATE TABLE sync_inbox(id TEXT,status TEXT,next_attempt TEXT,updated TEXT,failure_kind TEXT)");
for(const name of ['0001_orchestration.sql','0004_display_plans.sql'])planner.sql.exec(readFileSync(new URL('../../orchestrator/migrations/'+name,import.meta.url),'utf8'));
// Additive migration idempotence, no existing tables or live account is touched.
planner.sql.exec(readFileSync(new URL('../../orchestrator/migrations/0004_display_plans.sql',import.meta.url),'utf8'));
const run='fixture-current',ids=['01-autoclip','02-upload'],now=Date.now();
let src={run,topic:'Synthetic fixture',format:'clip',version:9,format_review:{},revision:1,intake:{version:2,source_kind:'topic',topic_confirmed:true,direction_authorized:'Synthetic approval',topic_quote:'Synthetic topic'},steps:Object.fromEntries(ids.map(id=>[id,{state:'pending'}])),approvals:{topic:'pending',final:'pending'},manual_assignments:Object.fromEntries(ids.map(id=>[id,null])),assignment_log:[],artifacts:[]};
function update({generation=1,head='a'.repeat(40),stamp=Date.now(),observedRevision=src.revision,active=1}={}){
 const at=new Date(stamp).toISOString();
 const w={runs:[src],eventEpochs:{[run]:generation}},o={sha:head,observedAt:at,source:'action',runs:[{run,revision:observedRevision}]};
 for(const [id,value] of [['workflow',w],['github_observation',o],['github_action_observation',{head,observedAt:at,sequence:1}]])canonical.sql.prepare('INSERT OR REPLACE INTO workspace VALUES(?,?,?)').run(id,JSON.stringify(value),at);
 canonical.sql.prepare('INSERT OR REPLACE INTO run_lifecycle VALUES(?,?,?,?)').run(run,generation,active,at)
}
update({stamp:now});
// Reproducible binding-cost fixture: one active native run plus unrelated
// canonical metadata and large workspace history. Measure serialized row
// payload bytes (not a claim about physical cloud/network latency).
const extra={...src,run:'fixture-other-run',revision:9,topic:'Synthetic unrelated '+ 'x'.repeat(9000)};
const enriched={runs:[src,extra],eventEpochs:{[run]:1,'fixture-other-run':1},qa:{summary:'q'.repeat(50000)},analytics:{summary:'a'.repeat(50000)}};
const verified={sha:'a'.repeat(40),observedAt:new Date(now).toISOString(),source:'action',runs:[{run,revision:1},{run:'fixture-other-run',revision:9}]};
canonical.sql.prepare("UPDATE workspace SET payload=? WHERE id='workflow'").run(JSON.stringify(enriched));
canonical.sql.prepare("UPDATE workspace SET payload=? WHERE id='github_observation'").run(JSON.stringify(verified));
const oldRows=[
 canonical.sql.prepare("SELECT payload FROM workspace WHERE id='workflow'").get(),
 canonical.sql.prepare("SELECT payload FROM workspace WHERE id='github_observation'").get(),
 canonical.sql.prepare("SELECT generation,active FROM run_lifecycle WHERE run=?").get(run),
 canonical.sql.prepare("SELECT payload FROM workspace WHERE id='github_action_observation'").get(),
 canonical.sql.prepare("SELECT id FROM sync_inbox WHERE status='processing' LIMIT 1").get()||null
],oldBytes=oldRows.reduce((n,r)=>n+Buffer.byteLength(JSON.stringify(r)),0);
canonical.metrics.statements=canonical.metrics.bytes=0;
const scoped=await readLivePlanSource(canonical,run);
assert.equal(scoped.source_revision,1);
assert.equal(scoped.steps.length,ids.length);
assert.equal(canonical.metrics.statements,1);
const scopedBytes=canonical.metrics.bytes;
assert(scopedBytes<oldBytes/10,'unrelated data must stay in D1');
console.log('Scoped source binding fixture: 5→'+canonical.metrics.statements+' statements, '+oldBytes+'→'+scopedBytes+' serialized row bytes');
// Full observed set remains required even though only one raw run crosses
// the binding; a mismatched unrelated revision fails closed.
canonical.sql.prepare("UPDATE workspace SET payload=? WHERE id='github_observation'").run(JSON.stringify({...verified,runs:[verified.runs[0],{run:'fixture-other-run',revision:10}]}));
await assert.rejects(readLivePlanSource(canonical,run),/Unverified/);
canonical.sql.prepare("UPDATE workspace SET payload=? WHERE id='github_observation'").run(JSON.stringify({...verified,runs:[verified.runs[0],verified.runs[0]]}));
await assert.rejects(readLivePlanSource(canonical,run),/Unverified/);
update({stamp:now});

const serviceOrigin='https://planner.example.test',consoleOrigin='https://console.example.test',portalOrigin='https://portal.example.test',secret='ab'.repeat(32),portalKey='cd'.repeat(32);
const worker=createWorker(),wenv={ORCHESTRATION_MODE:'shadow',ORCHESTRATION_AUTH_SECRET:secret,ORCHESTRATION_PORTAL_AUTH_SECRET:portalKey,ORCHESTRATION_ORIGIN:serviceOrigin,ORCHESTRATION_DB:planner};
let calls=0;
const transport={fetch(req){calls++;assert.equal(new URL(req.url).origin,serviceOrigin);return worker.fetch(req,wenv)}};
const actor={scope:'owner',role:'full',profile:null,id:'fixture-session'};
const cenv={DB:canonical,ORCHESTRATION_AUTH_SECRET:secret,ORCHESTRATION_OWNER_ACCOUNT_ID:'fixture-owner',ORCHESTRATION_ORIGIN:serviceOrigin,ORCHESTRATION_SERVICE:transport};
let account={id:'a'.repeat(22),status:'approved',access:'full',revision:1};
const portalHandler=createAssignmentPlanHandler(async()=>account);
const shared=new WorkflowSharedRuns({}, {DB:canonical});
let scopedSourceReads=0,broadListReads=0,readinessReads=0;
const measuredShared={
 listSharedRuns:async()=>{broadListReads++;return shared.listSharedRuns()},
 livePlanSource:async name=>{scopedSourceReads++;return shared.livePlanSource(name)},
 manualAssignmentStatus:()=>{readinessReads++;return shared.manualAssignmentStatus()}
};
const penv={WORKFLOW_ORIGIN:portalOrigin,ORCHESTRATION_PORTAL_AUTH_SECRET:portalKey,ORCHESTRATION_ORIGIN:serviceOrigin,ORCHESTRATION_SERVICE:transport,CONSOLE_SHARED:measuredShared};
const req=(origin,method='GET',body=null,path='/api/assignment-plan?run='+run)=>new Request(origin+path,{method,headers:method==='POST'?{'origin':origin,'content-type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
const row=(plan,id=ids[0])=>plan.layers.flatMap(l=>l.assignments).find(x=>x.assignment_id===id);
async function c(method='GET',body=null,env=cenv,who=actor){let r=await assignmentPlanGateway(req(consoleOrigin,method,body),env,who,body,async()=>true);return {status:r.status,data:await r.json()}}
async function u(method='GET',body=null){let r=await portalHandler(req(portalOrigin,method,body),penv);return {status:r.status,data:await r.json()}}
let reviewed;const choose=(agent,plan=0,source=1,token=reviewed)=>({assignment_id:ids[0],agent_id:agent,expected_plan_revision:plan,expected_source_revision:source,expected_source_review:token,confirmed:true});
const get=(table)=>planner.sql.prepare('SELECT COUNT(*) n FROM '+table).get().n;
let p=await c();assert.equal(p.status,200,JSON.stringify(p));assert.equal(p.data.plan_revision,0);assert.equal(row(p.data).planned_agent,null);assert.equal(row(p.data).effective_agent,null);assert(row(p.data).eligible_agents.every(a=>a.selectable&&a.capability_status==='unknown'));assert.equal(get('orch_display_plans'),0,'GET never persists');
assert.equal(calls,1);reviewed=p.data.source_review;assert.match(reviewed,/^[a-f0-9]{64}$/);
p=await c('POST',choose('Muse'));assert.equal(p.status,200,JSON.stringify(p));assert.equal(calls,2,'one service request per selection');assert.equal(row(p.data).planned_agent,'Muse');assert.equal(row(p.data).effective_agent,null);assert.equal(row(p.data).requires_canonical_review,true);assert.equal(p.data.plan_revision,1);
assert.equal(get('orch_display_plans'),1);assert.equal(get('orch_display_selections'),1);assert.equal(get('orch_runs'),0);assert.equal(get('orch_jobs'),0);
assert.equal((await c('POST',choose('Claude'))).status,409);
assert.equal((await c('POST',choose('unregistered',1))).status,400);
p=await c('GET',null,{...cenv,ORCHESTRATION_OWNER_ACCOUNT_ID:'other-account'});assert.equal(p.status,200);assert.equal(row(p.data).planned_agent,null);assert.equal(get('orch_display_plans'),1);
// Portal Full uses its own private scope, same exact canonical source.
p=await u();assert.equal(p.status,200,JSON.stringify(p));assert.equal(row(p.data).planned_agent,null);assert.equal(scopedSourceReads,2,'exact source read before and after');assert.equal(broadListReads,0,'no broad workspace list for verified native v5 read');
assert.equal(readinessReads,1,'legacy RPC needs one separate readiness request');
let combinedReads=0;
const oldBinding=penv.CONSOLE_SHARED;
penv.CONSOLE_SHARED={...measuredShared,livePlanReview:async name=>{combinedReads++;return shared.livePlanReview(name)}};
const optimized=await u();
assert.equal(optimized.status,200);assert.deepEqual(optimized.data,p.data);
assert.equal(combinedReads,2,'combined RPC still checks exact source before and after');
assert.equal(scopedSourceReads,2,'no legacy source RPC on combined path');
assert.equal(readinessReads,1,'no extra readiness RPC on combined path');
assert.equal(broadListReads,0);
penv.CONSOLE_SHARED=oldBinding;

let before=calls;p=await u('POST',choose('Muse'));assert.equal(p.status,200,JSON.stringify(p));assert.equal(calls,before+1);assert.equal(row(p.data).planned_agent,'Muse');assert.equal(scopedSourceReads,4,'exact source remains twice per change');assert.equal(broadListReads,0,'no broad workspace list for verified native v5 mutation');assert.equal(row((await c()).data).planned_agent,'Muse');
// Preserve the second exact source fence despite eliminating broad listing.
const ordinaryLiveSource=measuredShared.livePlanSource;let raceReads=0;
measuredShared.livePlanSource=async name=>{const source=await ordinaryLiveSource(name);return ++raceReads===2?{...source,source_head:'e'.repeat(40)}:source};
assert.equal((await u()).status,409);assert.equal(broadListReads,0);
measuredShared.livePlanSource=ordinaryLiveSource;
// A late role downgrade during source recheck must never expose the plan.
raceReads=0;measuredShared.livePlanSource=async name=>{const source=await ordinaryLiveSource(name);if(++raceReads===2)account.access='none';return source};
assert.equal((await u()).status,403);assert.equal(broadListReads,0);account.access='full';measuredShared.livePlanSource=ordinaryLiveSource;

account.access='read_only';p=await u();assert.equal(p.status,200);assert.equal(row(p.data).planned_agent,'Muse');assert.equal(broadListReads,0);assert(row(p.data).eligible_agents.every(a=>!a.selectable));before=calls;assert.equal((await u('POST',choose(null,1))).status,403);assert.equal(calls,before);
account.access='none';assert.equal((await u()).status,403);assert.equal((await u('POST',choose(null,1))).status,403);account.access='full';
p=await u('POST',choose(null,1));assert.equal(p.status,200);assert.equal(p.data.plan_revision,2);assert.equal(row(p.data).planned_agent,null);assert.equal(get('orch_display_selections'),1);
p=await c('POST',choose(null,1));assert.equal(p.status,200);assert.equal(p.data.plan_revision,2);assert.equal(row(p.data).planned_agent,null);assert.equal(get('orch_display_selections'),0);
// Fresh reviewed revision change: source mismatch rejects stale browser save,
// prior selected choice retained with explicit needs-review, no native receipt.
assert.equal((await c('POST',choose('Muse',2))).status,200);
src={...src,revision:2};update({head:'b'.repeat(40),stamp:now+100});
p=await c();assert.equal(p.status,200);assert.equal(row(p.data).selection_state,'needs_review');reviewed=p.data.source_review;assert.equal((await c('POST',choose('Muse',3,1))).status,409);assert.equal((await c('POST',choose('Muse',3,2))).status,200);
update({head:'c'.repeat(40),stamp:now+200,observedRevision:1});
assert.equal((await c()).status,503,'mismatched exact observation fails closed');assert.equal((await u()).status,503);assert.equal(broadListReads,1,'fallback listing only preserves missing versus invalid status');
update({head:'b'.repeat(40),stamp:now-71*60000});
assert.equal((await c()).status,409,'older than last accepted source cannot regress');
update({head:'b'.repeat(40),stamp:now+300});
canonical.sql.prepare("UPDATE workspace SET payload=? WHERE id='github_action_observation'").run(JSON.stringify({head:'e'.repeat(40),observedAt:new Date(now+300).toISOString(),sequence:2}));
assert.equal((await c()).status,503,'unpaired action marker fails closed');
update({head:'b'.repeat(40),stamp:now+300});
canonical.sql.prepare("INSERT INTO sync_inbox(id,status) VALUES('native:github:fixture','processing')").run();
assert.equal((await c()).status,503,'active processing cannot pair old observation with new workflow');
canonical.sql.prepare("DELETE FROM sync_inbox WHERE id='native:github:fixture'").run();
const real=await readLivePlanSource(canonical,run);assert.equal(real.source_revision,2);assert.equal(real.generation,1);
// Delete/recreate of same ID gets fresh virtual plan, never prior selection.
src={...src,revision:1};update({generation:2,head:'d'.repeat(40),stamp:now+400});
p=await c();assert.equal(p.status,200);assert.equal(p.data.plan_revision,0);assert.equal(row(p.data).planned_agent,null);assert.equal((await c('POST',choose('Claude',0,1))).status,409,'stale reviewed generation cannot mutate recreated run');reviewed=p.data.source_review;assert.equal((await c('POST',choose('Muse',0,1))).status,200);
update({generation:1,head:'b'.repeat(40),stamp:now+500});assert.equal((await c()).status,409);
assert.equal(get('orch_runs'),0);assert.equal(get('orch_plan_assignments'),0);assert.equal(get('orch_jobs'),0);
// Canonical disappearance must not fall back to an old executable/private plan.
canonical.sql.prepare("UPDATE workspace SET payload=? WHERE id='workflow'").run(JSON.stringify({runs:[],eventEpochs:{}}));
assert.equal((await c()).status,503);assert.equal((await u()).status,404);
update({generation:2,head:'d'.repeat(40),stamp:now+600});
const newerOwner={...cenv,ORCHESTRATION_OWNER_ACCOUNT_ID:'stale-first-use'};
update({generation:2,head:'d'.repeat(40),stamp:now-71*60000});
p=await c('GET',null,newerOwner);assert.equal(p.status,200);assert.equal(p.data.fresh,false);assert(row(p.data).eligible_agents.every(a=>!a.selectable));
assert.equal((await c('POST',choose('Muse',0,1,p.data.source_review),newerOwner)).status,409);
update({generation:2,head:'d'.repeat(40),stamp:now+600});
// Current draft contract preserves explicit null clear, no retired namespace.
const draftPath='/api/assignment-plan?run=draft-current-short-v7';
const cp=async(path,body)=>{let r=await assignmentPlanGateway(req(consoleOrigin,'POST',body,path),cenv,actor,body,async()=>true);return {status:r.status,data:await r.json()}};
wenv.FORMATS_BLUEPRINT_SOURCE_HEAD='9'.repeat(40);
let d=await cp('/api/assignment-blueprint?format=current-short-v7',{confirmed:true});assert.equal(d.status,200);
assert.equal(d.data.source_review,undefined);
const dr=d.data.layers.flatMap(l=>l.assignments).find(a=>a.eligible_agents.some(x=>x.selectable));
const dc={assignment_id:dr.assignment_id,agent_id:dr.eligible_agents[0].agent_id,expected_plan_revision:d.data.plan_revision,expected_source_revision:d.data.source_revision,confirmed:true};
d=await cp(draftPath,dc);assert.equal(d.status,200);assert.equal(row(d.data,dr.assignment_id).planned_agent,dc.agent_id);
d=await cp(draftPath,{...dc,agent_id:null,expected_plan_revision:d.data.plan_revision});assert.equal(d.status,200);assert.equal(row(d.data,dr.assignment_id).planned_agent,null);assert.equal(d.data.source_review,undefined);
assert.equal(get('orch_jobs'),0);
console.log('PASS: actual Console and Portal assignment gateways, real-run virtual GET, one scoped mutation, D1 persistence, clear, CAS, read-only/none, account isolation, verified source mismatch, revision review, lifecycle fence, no canonical jobs/receipts/changes');

// Retired native V6 snapshot is no longer a live assignment source.
src={...src,version:6};update({generation:3,head:'e'.repeat(40),stamp:now+700});
await assert.rejects(readLivePlanSource(canonical,run),/Invalid creative run projection|Unverified|Unsupported canonical run/);
assert.equal((await c()).status,503);
for(const format of ['current-short','current-video','current-clip','short','v6-short'])assert.equal((await cp('/api/assignment-blueprint?format='+format,{confirmed:true})).status,400);
for(const old of ['draft-current-short','draft-current-video','draft-current-clip','draft-short','draft-v6-short'])assert.equal((await cp('/api/assignment-plan?run='+old,{})).status,404);
delete wenv.FORMATS_BLUEPRINT_SOURCE_HEAD;
// New Short live source and separate V7 draft with fixed roles and no authorization.
const v7ids=['01-reference','02-voiceover','03-production','04-upload'];
src={...src,topic:'',version:7,format:'short',revision:1,intake:{version:2,source_kind:'reference',topic_confirmed:false,direction_authorized:'Synthetic approval'},creative:{mode:'reference'},short_review:{},steps:Object.fromEntries(v7ids.map(id=>[id,{state:'pending'}])),manual_assignments:Object.fromEntries(v7ids.map(id=>[id,null])),assignment_log:[],artifacts:[]};
update({generation:4,head:'a'.repeat(40),stamp:now+1000});
const s7=await readLivePlanSource(canonical,run);assert.equal(s7.workflow_version,7);
const c7=await c(),p7=await u();assert.equal(c7.status,200,JSON.stringify(c7));assert.equal(p7.status,200,JSON.stringify(p7));
for(const plan of [c7.data,p7.data]){assert.equal(plan.workflow_version,7);const rows=plan.layers.flatMap(x=>x.assignments);assert.deepEqual(rows.map(x=>x.step_id),v7ids);assert.deepEqual(rows.map(x=>x.required_agent),['ChatGPT','Gemini','ChatGPT','Claude']);for(const r of rows){assert.equal(r.effective_agent,null);assert.deepEqual(r.eligible_agents.map(x=>x.agent_id).sort(),['ChatGPT','Claude','Gemini','Muse'])}}
const v7choice={assignment_id:'01-reference',agent_id:'Gemini',expected_plan_revision:0,expected_source_revision:1,expected_source_review:c7.data.source_review,confirmed:true};
assert.equal((await c('POST',{...v7choice,agent_id:'unknown'})).status,400);
assert.equal((await c('POST',v7choice)).status,200);
assert.equal((await cp('/api/assignment-blueprint?format=current-short-v7',{confirmed:true})).status,503);
wenv.FORMATS_BLUEPRINT_SOURCE_HEAD='9'.repeat(40);
const v7draft=await cp('/api/assignment-blueprint?format=current-short-v7',{confirmed:true});assert.equal(v7draft.status,200,JSON.stringify(v7draft));assert.equal(v7draft.data.run_id,'draft-current-short-v7');assert.equal(v7draft.data.workflow_version,7);
const p7draft=await portalHandler(req(portalOrigin,'POST',{confirmed:true},'/api/assignment-blueprint?format=current-short-v7'),penv);assert.equal(p7draft.status,200);assert.equal((await p7draft.json()).workflow_version,7);
assert.equal(get('orch_jobs'),0);
console.log('PASS actual V7 Console/Portal live and new reserved draft, flexible pending agent choices, separate deployment pin, no jobs');
// Distinct new native format routes: both real gateway paths, fixed agents, no job.
const fmtCases=[{version:8,format:'video',route:'topic',ids:['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload'],agents:['Gemini','ChatGPT','Gemini','ChatGPT','ChatGPT','Claude'],draft:'video-v8-topic'},{version:8,format:'video',route:'reference',ids:['01-reference','02-voiceover','03-production','04-upload'],agents:['ChatGPT','Gemini','ChatGPT','Claude'],draft:'video-v8-reference'},{version:9,format:'clip',ids:['01-autoclip','02-upload'],agents:['Muse','Claude'],draft:'clip-v9'}];
const defaultCreative={mode:'default',presets:{style:'style-1234567890abcdef',motion:'motion-1234567890abcdef'},captionPreset:'brand',palette:['#112233','#FFFFFF'],caption:null,beatSeconds:1,zoom:0,pan:[0,0],transitions:{},composition:{}};
let gen=5;
for(const f of fmtCases){
 const ref=f.route==='reference';src={run,topic:ref?'':'Synthetic topic',format:f.format,version:f.version,...(f.route?{route:f.route}:{}),revision:1,intake:{version:2,source_kind:f.version===9?'clip_source':f.route,topic_confirmed:!ref,direction_authorized:'Synthetic approval'},...(f.version===8?{creative:ref?{mode:'reference'}:defaultCreative}:{}),format_review:{},steps:Object.fromEntries(f.ids.map(id=>[id,{state:'pending'}])),manual_assignments:Object.fromEntries(f.ids.map(id=>[id,null])),assignment_log:[],approvals:{topic:'pending',final:'pending',...(f.version===8?{storyline:'pending',render:'pending'}:{})},artifacts:[]};
 update({generation:gen++,head:'b'.repeat(40),stamp:now+1100+gen});const a=await c(),b=await u();assert.equal(a.status,200,JSON.stringify(a));assert.equal(b.status,200,JSON.stringify(b));
 for(const plan of [a.data,b.data]){assert.equal(plan.workflow_version,f.version);assert.equal(plan.workflow_route,f.route);const rows=plan.layers.flatMap(x=>x.assignments);assert.deepEqual(rows.map(x=>x.step_id),f.ids);assert.deepEqual(rows.map(x=>x.required_agent),f.agents);for(const r of rows){assert.equal(r.effective_agent,null);assert.deepEqual(r.eligible_agents.map(x=>x.agent_id).sort(),['ChatGPT','Claude','Gemini','Muse'])}}
 const choice={assignment_id:f.ids[0],agent_id:'Claude',expected_plan_revision:0,expected_source_revision:1,expected_source_review:a.data.source_review,confirmed:true};assert.equal((await c('POST',{...choice,agent_id:'unknown'})).status,400);assert.equal((await c('POST',choice)).status,200);
 delete wenv.FORMATS_BLUEPRINT_SOURCE_HEAD;assert.equal((await cp('/api/assignment-blueprint?format=current-'+f.draft,{confirmed:true})).status,503);wenv.FORMATS_BLUEPRINT_SOURCE_HEAD='9'.repeat(40);
 const d=await cp('/api/assignment-blueprint?format=current-'+f.draft,{confirmed:true});assert.equal(d.status,200,JSON.stringify(d));assert.equal(d.data.run_id,'draft-current-'+f.draft);assert.equal(d.data.workflow_version,f.version);assert.equal(d.data.workflow_route,f.route);
 const pd=await portalHandler(req(portalOrigin,'POST',{confirmed:true},'/api/assignment-blueprint?format=current-'+f.draft),penv);assert.equal(pd.status,200);assert.equal((await pd.json()).workflow_version,f.version);delete wenv.FORMATS_BLUEPRINT_SOURCE_HEAD;
}assert.equal(get('orch_jobs'),0);console.log('PASS actual Long topic/reference and Clip live + distinct draft APIs, flexible pending choices and fixed route, no jobs');
