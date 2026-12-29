import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {buildBlueprint,FORMATS_BLUEPRINT_GRAPH_BLOB,blueprintGraph,shortAgent} from '../worker/blueprint.js';
import {normalizeSnapshot,ingestSnapshot,claimJob} from '../worker/queue.js';
import {getPlan,savePlanChoice} from '../worker/planner.js';
const BLUEPRINT_SOURCE_HEAD="b".repeat(40),options={sourceHead:BLUEPRINT_SOURCE_HEAD};
const t=1000,short=await buildBlueprint('short-v7',BLUEPRINT_SOURCE_HEAD,t,options);
assert.equal(short.steps.length,4);assert.equal(short.revision,0);assert.equal(short.head,BLUEPRINT_SOURCE_HEAD);
assert(short.steps.every(s=>s.agent===null&&!s.ready&&!s.selection_authorized));
for(const f of ['short','video','clip','unknown','v6-short','current-short'])await assert.rejects(buildBlueprint(f,BLUEPRINT_SOURCE_HEAD,t,options),/invalid/);
for(const f of ['short','video','clip'])assert.equal(blueprintGraph(f,6),null);
const raw=new DatabaseSync(':memory:');raw.exec(readFileSync(new URL('../migrations/0001_orchestration.sql',import.meta.url),'utf8'));
const db={prepare(query){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>raw.prepare(query).get(...params)??null,all:async()=>({results:raw.prepare(query).all(...params)}),run:async()=>({meta:{changes:Number(raw.prepare(query).run(...params).changes)}}),_exec(){const q=raw.prepare(query);if(/\bRETURNING\b/i.test(query)||/^SELECT\b/i.test(query)){const results=q.all(...params);return {results,meta:{changes:results.length}}}return {meta:{changes:Number(q.run(...params).changes)}}}});return make()},async batch(stmts){raw.exec('BEGIN');try{const result=stmts.map(s=>s._exec());raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}}};
const scope=(account_id,role,agent)=>({account_id,role,run_id:short.run_id,...(agent?{agent}:{})});
await ingestSnapshot(db,scope('account-a','coordinator'),short,t,{blueprint:true});
await ingestSnapshot(db,scope('account-b','coordinator'),short,t,{blueprint:true});
assert.equal(raw.prepare('SELECT count(*) n FROM orch_runs').get().n,2);assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
const selection={assignment_id:'01-reference',agent_id:'ChatGPT',expected_plan_revision:0,expected_source_revision:0,confirmed:true};
await savePlanChoice(db,scope('account-a','owner'),short.run_id,selection,t);
const a=await getPlan(db,scope('account-a','owner'),short.run_id,t),b=await getPlan(db,scope('account-b','owner'),short.run_id,t);
assert.equal(a.plan_revision,1);assert.equal(b.plan_revision,0);
assert.equal(raw.prepare("SELECT count(*) n FROM orch_plan_assignments WHERE account_id='account-b'").get().n,0);
await assert.rejects(claimJob(db,scope('account-a','agent','Gemini'),{run_id:short.run_id},t));
await assert.rejects(claimJob(db,scope('account-b','agent','Gemini'),{run_id:short.run_id},t));
assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
const cryptoNode=await import('node:crypto'),graphBytes=readFileSync(new URL('../../workflow.json',import.meta.url)),graphConfig=JSON.parse(graphBytes.toString());
assert.equal(graphConfig.schema,'pidailey.native.formats.v1');
assert.equal(cryptoNode.createHash('sha1').update('blob '+graphBytes.length+'\0').update(graphBytes).digest('hex'),FORMATS_BLUEPRINT_GRAPH_BLOB);
for(const old of ['draft-short','draft-v6-short','draft-current-short','draft-current-video','draft-current-clip']){
 const badDraft={...short,run_id:old};
 await assert.rejects(ingestSnapshot(db,{account_id:'account-a',run_id:old,role:'coordinator'},badDraft,t,{blueprint:true}));
 await assert.rejects(getPlan(db,{account_id:'account-a',run_id:old,role:'owner'},old,t));
}
const v7=await buildBlueprint('short-v7',BLUEPRINT_SOURCE_HEAD,t,options);
assert.equal(v7.run_id,'draft-current-short-v7');assert.equal(v7.revision,0);
assert.deepEqual(v7.steps.map(s=>s.step_id),['01-reference','02-voiceover','03-production','04-upload']);
assert.deepEqual(blueprintGraph('short',7),graphConfig.short_cycle.steps.map(s=>({step_id:s.id,deps:s.deps,gate:s.gate})));
const s7=role=>({account_id:'account-c',run_id:v7.run_id,role});
await ingestSnapshot(db,s7('coordinator'),v7,t,{blueprint:true});
const p7=await getPlan(db,s7('owner'),v7.run_id,t);assert.equal(p7.workflow_version,7);
for(const row of p7.layers.flatMap(l=>l.assignments)){assert.equal(row.required_agent,shortAgent(row.step_id));assert.deepEqual(row.eligible_agents.map(x=>x.agent_id),[row.required_agent]);assert.equal(row.effective_agent,null)}
await assert.rejects(savePlanChoice(db,s7('owner'),v7.run_id,{...selection,agent_id:'Gemini'},t));
await savePlanChoice(db,s7('owner'),v7.run_id,{...selection,agent_id:'ChatGPT'},t);
assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
assert.equal((await getPlan(db,scope('account-a','owner'),short.run_id,t)).plan_revision,1);
console.log('PASS independent V7 draft namespace, fixed allowlist, retired drafts denied, no jobs');
console.log('PASS single pinned canonical blueprint, exact graph blob, separate account private plans, stale IDs forbidden, no jobs');

for(const [f,version,route,config] of [['video-v8-topic',8,'topic',graphConfig.video_cycle.routes.topic],['video-v8-reference',8,'reference',graphConfig.video_cycle.routes.reference],['clip-v9',9,undefined,graphConfig.clip_cycle]]){
 const b=await buildBlueprint(f,BLUEPRINT_SOURCE_HEAD,t,options);assert.equal(b.run_id,'draft-current-'+f);assert.deepEqual(blueprintGraph(version===8?'video':'clip',version,route),config.steps.map(s=>({step_id:s.id,deps:s.deps,gate:s.gate})));
 const actor=role=>({account_id:'account-a',run_id:b.run_id,role});await ingestSnapshot(db,actor('coordinator'),b,t,{blueprint:true});const plan=await getPlan(db,actor('owner'),b.run_id,t);assert.equal(plan.workflow_version,version);assert.equal(plan.workflow_route,route);
 for(const a of plan.layers.flatMap(l=>l.assignments)){assert.equal(a.required_agent,config.steps.find(s=>s.id===a.step_id).agent);assert.deepEqual(a.eligible_agents.map(x=>x.agent_id),[a.required_agent]);assert.equal(a.effective_agent,null)}
 const first=config.steps[0];const choice={assignment_id:first.id,agent_id:'Claude',expected_plan_revision:0,expected_source_revision:0,confirmed:true};await assert.rejects(savePlanChoice(db,actor('owner'),b.run_id,choice,t));await savePlanChoice(db,actor('owner'),b.run_id,{...choice,agent_id:first.agent},t);
}assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);console.log('PASS separate immutable Long topic/reference and Clip drafts, correct fixed graph + agent, zero jobs');

// Actual live display plans let Full/planner select any canonical agent for
// pending stages but never issue a capability receipt, lease, or queue job.
const {displayPlan}=await import('../worker/display-plan.js');
raw.exec(readFileSync(new URL('../migrations/0004_display_plans.sql',import.meta.url),'utf8'));
const liveRun='live-short-fixture',liveActor={account_id:'account-a',run_id:liveRun,role:'planner'};
const liveSource={run_id:liveRun,source_head:BLUEPRINT_SOURCE_HEAD,source_revision:2,generation:1,observed_at:t*1000,workflow_version:7,steps:blueprintGraph('short',7).map((s,i)=>({step_id:s.step_id,state:i===0?'done':i===1?'claimed':'pending',canonical_agent:i===0?'Claude':i===1?'Muse':null,effective_agent:i===0?'Claude':i===1?'Muse':null,deps:s.deps}))};
const live=await displayPlan(db,liveActor,liveRun,{source:liveSource,choice:null},t);
const actualRows=live.layers.flatMap(l=>l.assignments);assert.equal(actualRows[0].canonical_agent,'Claude');assert.equal(actualRows[0].required_agent,'ChatGPT');
for(const row of actualRows){assert.equal(row.eligible_agents.length,4);assert(row.eligible_agents.every(a=>a.selectable===(row.state==='pending')&&a.capability_status==='unknown'&&a.availability==='unknown'))}
const liveChoice={assignment_id:'03-production',agent_id:'Gemini',expected_plan_revision:0,expected_source_revision:2,expected_source_review:live.source_review,confirmed:true};
const picked=await displayPlan(db,liveActor,liveRun,{source:liveSource,choice:liveChoice},t);const actual=picked.layers.flatMap(l=>l.assignments).find(a=>a.assignment_id==='03-production');
assert.equal(actual.planned_agent,'Gemini');assert.equal(actual.required_agent,'ChatGPT');assert.equal(actual.canonical_agent,null);assert.equal(actual.effective_agent,null);assert.equal(picked.plan_revision,1);
for(const invalid of [{...liveChoice,assignment_id:'01-reference',expected_plan_revision:1},{...liveChoice,assignment_id:'02-voiceover',expected_plan_revision:1},{...liveChoice,agent_id:'Unknown',expected_plan_revision:1},liveChoice])await assert.rejects(displayPlan(db,liveActor,liveRun,{source:liveSource,choice:invalid},t));
await assert.rejects(displayPlan(db,{...liveActor,role:'viewer'},liveRun,{source:liveSource,choice:{...liveChoice,expected_plan_revision:1}},t));
assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
console.log('PASS actual native live shadow alternate choices, recommended default metadata, active/done locks, stale/viewer denial, zero jobs');
