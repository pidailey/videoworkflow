import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {buildBlueprint,BLUEPRINT_GRAPH_BLOB,BLUEPRINT_GRAPH_VERSION,SHORT_BLUEPRINT_GRAPH_BLOB,blueprintGraph,shortAgent} from '../worker/blueprint.js';
import {normalizeSnapshot,ingestSnapshot,claimJob} from '../worker/queue.js';
import {getPlan,savePlanChoice} from '../worker/planner.js';
assert.equal(BLUEPRINT_GRAPH_VERSION,6);
const BLUEPRINT_SOURCE_HEAD="b".repeat(40),options={sourceHead:BLUEPRINT_SOURCE_HEAD};
assert.match(BLUEPRINT_SOURCE_HEAD,/^[a-f0-9]{40}$/);assert.match(BLUEPRINT_GRAPH_BLOB,/^[a-f0-9]{40}$/);
const t=1000,short=await buildBlueprint('short',BLUEPRINT_SOURCE_HEAD,t,options),video=await buildBlueprint('video',BLUEPRINT_SOURCE_HEAD,t,options),clip=await buildBlueprint('clip',BLUEPRINT_SOURCE_HEAD,t,options);
assert.equal(short.steps.length,12);assert.equal(video.steps.length,12);assert.equal(clip.steps.length,7);
for(const b of [short,video,clip]){
 assert.equal(b.revision,0);assert.equal(b.observed_at,t);assert.equal(b.head,BLUEPRINT_SOURCE_HEAD);
 assert(b.steps.every(s=>s.agent===null&&s.canonical_agent===null&&s.selection_revision===null&&!s.selection_authorized&&!s.ready&&!s.evidence_verified&&s.state==='pending'));
 assert.deepEqual(b.agents,[{agent_id:'ChatGPT',availability:'unknown'},{agent_id:'Claude',availability:'unknown'},{agent_id:'Gemini',availability:'unknown'},{agent_id:'Muse',availability:'unknown'}]);
 assert.equal(normalizeSnapshot(b,t).steps.filter(s=>s.agent_verified).length,0);
 const fresh=await buildBlueprint(b.run_id.slice("draft-current-".length),BLUEPRINT_SOURCE_HEAD,t+1,options);assert.equal(fresh.state_digest,b.state_digest);assert.deepEqual(fresh.steps,b.steps);
}
assert.notEqual(short.state_digest,video.state_digest);
assert.notEqual(short.steps[0].input_digest,video.steps[0].input_digest);
const step=(b,id)=>b.steps.find(s=>s.step_id===id);
assert.deepEqual(step(short,'02-research').deps,['01-reference']);assert.deepEqual(step(short,'01-reference').deps,[]);
assert.deepEqual(step(video,'06-art').deps,['05-critic','01-reference']);assert.equal(step(short,'09-render-qa').gate_state,'pending');
assert.deepEqual(clip.steps.map(s=>s.step_id),['01-reference','02-research','04-script','09-render-qa','10-package','11-quality-check','12-upload']);
assert.deepEqual(step(clip,'09-render-qa').deps,['04-script']);assert.equal(step(clip,'09-render-qa').gate_state,'not_required');
assert.equal(step(clip,'04-script').gate_state,'pending');assert.equal(step(clip,'12-upload').gate_state,'pending');
await assert.rejects(buildBlueprint('unknown',BLUEPRINT_SOURCE_HEAD,t),/invalid/);
await assert.rejects(buildBlueprint('short','0'.repeat(40),t),/invalid/);
await assert.rejects(buildBlueprint('short',BLUEPRINT_SOURCE_HEAD,-1),/invalid/);
const raw=new DatabaseSync(':memory:');raw.exec(readFileSync(new URL('../migrations/0001_orchestration.sql',import.meta.url),'utf8'));
const db={prepare(query){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>raw.prepare(query).get(...params)??null,all:async()=>({results:raw.prepare(query).all(...params)}),run:async()=>({meta:{changes:Number(raw.prepare(query).run(...params).changes)}}),_exec(){const q=raw.prepare(query);if(/\bRETURNING\b/i.test(query)||/^SELECT\b/i.test(query)){const results=q.all(...params);return {results,meta:{changes:results.length}}}return {meta:{changes:Number(q.run(...params).changes)}}}});return make()},async batch(stmts){raw.exec('BEGIN');try{const result=stmts.map(s=>s._exec());raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}}};
const scope=(account_id,role,agent)=>({account_id,role,run_id:short.run_id,...(agent?{agent}:{})});
await ingestSnapshot(db,scope('account-a','coordinator'),short,t,{blueprint:true});
await ingestSnapshot(db,scope('account-b','coordinator'),short,t,{blueprint:true});
assert.equal(raw.prepare('SELECT count(*) n FROM orch_runs').get().n,2);assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
const selection={assignment_id:'01-reference',agent_id:'Gemini',expected_plan_revision:0,expected_source_revision:0,confirmed:true};
await savePlanChoice(db,scope('account-a','owner'),short.run_id,selection,t);
const a=await getPlan(db,scope('account-a','owner'),short.run_id,t),b=await getPlan(db,scope('account-b','owner'),short.run_id,t);
assert.equal(a.plan_revision,1);assert.equal(b.plan_revision,0);
assert.equal(raw.prepare("SELECT count(*) n FROM orch_plan_assignments WHERE account_id='account-b'").get().n,0);
await assert.rejects(claimJob(db,scope('account-a','agent','Gemini'),{run_id:short.run_id},t));
await assert.rejects(claimJob(db,scope('account-b','agent','Gemini'),{run_id:short.run_id},t));
assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
const cryptoNode=await import('node:crypto'),graphBytes=readFileSync(new URL('../../workflow.json',import.meta.url)),graphConfig=JSON.parse(graphBytes.toString());
assert.equal(graphConfig.version,6);
assert.equal(cryptoNode.createHash('sha1').update('blob '+graphBytes.length+'\0').update(graphBytes).digest('hex'),SHORT_BLUEPRINT_GRAPH_BLOB);
assert.equal(BLUEPRINT_GRAPH_BLOB,'fed01adf7979c9cbed2a424da63cc12fe67fec3a');
for(const format of ['short','video','clip']){
 const f=graphConfig.formats[format],skip=f.skip||[];
 const expected=graphConfig.steps.filter(s=>!skip.includes(s.id)).map(s=>{const row={...s,...f.steps?.[s.id],...(format==='clip'?{}:graphConfig.creative_flow?.[s.id])};return {step_id:s.id,deps:row.deps.filter(d=>!skip.includes(d)),gate:row.gate}});
 assert.deepEqual(blueprintGraph(format),expected);
}
for(const format of ['v6-short','current-short'])await assert.rejects(buildBlueprint(format,BLUEPRINT_SOURCE_HEAD,t,options),/invalid/);
for(const old of ['draft-short','draft-v6-short']){
 const badDraft={...short,run_id:old};
 await assert.rejects(ingestSnapshot(db,{account_id:'account-a',run_id:old,role:'coordinator'},badDraft,t,{blueprint:true}));
 await assert.rejects(getPlan(db,{account_id:'account-a',run_id:old,role:'owner'},old,t));
}
const v7=await buildBlueprint('short-v7',BLUEPRINT_SOURCE_HEAD,t,options);
assert.equal(v7.run_id,'draft-current-short-v7');assert.equal(v7.revision,0);
assert.deepEqual(v7.steps.map(s=>s.step_id),['01-reference','02-voiceover','03-production','04-upload']);
assert.deepEqual(blueprintGraph('short',7),graphConfig.short_cycle.steps.map(s=>({step_id:s.id,deps:s.deps,gate:s.gate})));
const s7=role=>({account_id:'account-a',run_id:v7.run_id,role});
await ingestSnapshot(db,s7('coordinator'),v7,t,{blueprint:true});
const p7=await getPlan(db,s7('owner'),v7.run_id,t);assert.equal(p7.workflow_version,7);
for(const row of p7.layers.flatMap(l=>l.assignments)){assert.equal(row.required_agent,shortAgent(row.step_id));assert.deepEqual(row.eligible_agents.map(x=>x.agent_id),[row.required_agent]);assert.equal(row.effective_agent,null)}
await assert.rejects(savePlanChoice(db,s7('owner'),v7.run_id,selection,t));
await savePlanChoice(db,s7('owner'),v7.run_id,{...selection,agent_id:'ChatGPT'},t);
assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
assert.equal((await getPlan(db,scope('account-a','owner'),short.run_id,t)).plan_revision,1);
console.log('PASS independent V7 draft namespace, fixed allowlist, legacy draft unchanged, no jobs');
console.log('PASS single pinned canonical blueprint, exact graph blob, separate account private plans, stale IDs forbidden, no jobs');
