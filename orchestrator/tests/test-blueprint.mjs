import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {buildBlueprint,BLUEPRINT_SOURCE_HEAD,BLUEPRINT_GRAPH_BLOB,BLUEPRINT_GRAPH_VERSION} from '../worker/blueprint.js';
import {normalizeSnapshot,ingestSnapshot,claimJob} from '../worker/queue.js';
import {getPlan,savePlanChoice} from '../worker/planner.js';
assert.equal(BLUEPRINT_GRAPH_VERSION,4);
assert.match(BLUEPRINT_SOURCE_HEAD,/^[a-f0-9]{40}$/);assert.match(BLUEPRINT_GRAPH_BLOB,/^[a-f0-9]{40}$/);
const t=1000,short=await buildBlueprint('short',BLUEPRINT_SOURCE_HEAD,t),video=await buildBlueprint('video',BLUEPRINT_SOURCE_HEAD,t),clip=await buildBlueprint('clip',BLUEPRINT_SOURCE_HEAD,t);
assert.equal(short.steps.length,12);assert.equal(video.steps.length,12);assert.equal(clip.steps.length,6);
for(const b of [short,video,clip]){
 assert.equal(b.revision,0);assert.equal(b.observed_at,t);assert.equal(b.head,BLUEPRINT_SOURCE_HEAD);
 assert(b.steps.every(s=>s.agent===null&&s.canonical_agent===null&&s.selection_revision===null&&!s.selection_authorized&&!s.ready&&!s.evidence_verified&&s.state==='pending'));
 assert.deepEqual(b.agents,[{agent_id:'ChatGPT',availability:'unknown'},{agent_id:'Claude',availability:'unknown'},{agent_id:'Gemini',availability:'unknown'},{agent_id:'Muse/Subhajit',availability:'unknown'}]);
 assert.equal(normalizeSnapshot(b,t).steps.filter(s=>s.agent_verified).length,0);
 const fresh=await buildBlueprint(b.run_id.slice(6),BLUEPRINT_SOURCE_HEAD,t+1);assert.equal(fresh.state_digest,b.state_digest);assert.deepEqual(fresh.steps,b.steps);
}
assert.notEqual(short.state_digest,video.state_digest);
assert.notEqual(short.steps[0].input_digest,video.steps[0].input_digest);
const step=(b,id)=>b.steps.find(s=>s.step_id===id);
assert.deepEqual(step(short,'01-research').deps,['05-reference']);assert.deepEqual(step(short,'05-reference').deps,[]);
assert.deepEqual(step(video,'06-art').deps,['04-critic','05-reference']);assert.equal(step(short,'09-render-qa').gate_state,'pending');
assert.deepEqual(clip.steps.map(s=>s.step_id),['01-research','03-script','09-render-qa','10-package','11-quality-check','12-upload']);
assert.deepEqual(step(clip,'09-render-qa').deps,['03-script']);assert.equal(step(clip,'09-render-qa').gate_state,'not_required');
assert.equal(step(clip,'03-script').gate_state,'pending');assert.equal(step(clip,'12-upload').gate_state,'pending');
await assert.rejects(buildBlueprint('unknown',BLUEPRINT_SOURCE_HEAD,t),/invalid/);
await assert.rejects(buildBlueprint('short','0'.repeat(40),t),/invalid/);
await assert.rejects(buildBlueprint('short',BLUEPRINT_SOURCE_HEAD,-1),/invalid/);
const raw=new DatabaseSync(':memory:');raw.exec(readFileSync(new URL('../migrations/0001_orchestration.sql',import.meta.url),'utf8'));
const db={prepare(query){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>raw.prepare(query).get(...params)??null,all:async()=>({results:raw.prepare(query).all(...params)}),run:async()=>({meta:{changes:Number(raw.prepare(query).run(...params).changes)}}),_exec(){const q=raw.prepare(query);if(/\bRETURNING\b/i.test(query)||/^SELECT\b/i.test(query)){const results=q.all(...params);return {results,meta:{changes:results.length}}}return {meta:{changes:Number(q.run(...params).changes)}}}});return make()},async batch(stmts){raw.exec('BEGIN');try{const result=stmts.map(s=>s._exec());raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}}};
const scope=(account_id,role,agent)=>({account_id,role,run_id:short.run_id,...(agent?{agent}:{})});
await ingestSnapshot(db,scope('account-a','coordinator'),short,t,{blueprint:true});
await ingestSnapshot(db,scope('account-b','coordinator'),short,t,{blueprint:true});
assert.equal(raw.prepare('SELECT count(*) n FROM orch_runs').get().n,2);assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
const selection={assignment_id:'05-reference',agent_id:'Gemini',expected_plan_revision:0,expected_source_revision:0,confirmed:true};
await savePlanChoice(db,scope('account-a','owner'),short.run_id,selection,t);
const a=await getPlan(db,scope('account-a','owner'),short.run_id,t),b=await getPlan(db,scope('account-b','owner'),short.run_id,t);
assert.equal(a.plan_revision,1);assert.equal(b.plan_revision,0);
assert.equal(raw.prepare("SELECT count(*) n FROM orch_plan_assignments WHERE account_id='account-b'").get().n,0);
await assert.rejects(claimJob(db,scope('account-a','agent','Gemini'),{run_id:short.run_id},t));
await assert.rejects(claimJob(db,scope('account-b','agent','Gemini'),{run_id:short.run_id},t));
assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
console.log('PASS pinned v4 blueprint: exact format DAGs, deterministic digests, no default agent/evidence/provider availability, separate account draft plans, no queue jobs');

// New graph lives in its own account-partitioned namespace and never resets legacy drafts.
const {BLUEPRINT_V6_GRAPH_BLOB,v6BlueprintGraph}=await import('../worker/blueprint.js');
const fs=await import('node:fs'),cryptoNode=await import('node:crypto');
const graphBytes=fs.readFileSync(new URL('../../workflow.json',import.meta.url));
const graphConfig=JSON.parse(graphBytes.toString());
assert.equal(graphConfig.version,6);
assert.equal(cryptoNode.createHash('sha1').update('blob '+graphBytes.length+'\0').update(graphBytes).digest('hex'),BLUEPRINT_V6_GRAPH_BLOB);
const fixtureHead='b'.repeat(40); // synthetic trusted deployment binding in this test only
for(const format of ['short','video','clip']){
 const f=graphConfig.formats[format],skip=f.skip||[];
 const expected=graphConfig.steps.filter(s=>!skip.includes(s.id)).map(s=>{
  const row={...s,...f.steps?.[s.id],...(format==='clip'?{}:graphConfig.creative_flow?.[s.id])};
  return {step_id:s.id,deps:row.deps.filter(d=>!skip.includes(d)),gate:row.gate};
 });
 assert.deepEqual(v6BlueprintGraph(format),expected);
 const b=await buildBlueprint('v6-'+format,fixtureHead,t,{v6SourceHead:fixtureHead});
 assert.equal(b.run_id,'draft-v6-'+format);assert.equal(b.head,fixtureHead);assert.deepEqual(b.steps.map(s=>s.step_id),expected.map(s=>s.step_id));assert.deepEqual(b.steps[0].deps,[]);
 assert(b.steps.every(s=>s.agent===null&&s.canonical_agent===null&&!s.ready&&!s.selection_authorized&&s.state==='pending'));
 assert.equal((await buildBlueprint('v6-'+format,fixtureHead,t+1,{v6SourceHead:fixtureHead})).state_digest,b.state_digest);
 await ingestSnapshot(db,{account_id:'account-a',run_id:b.run_id,role:'coordinator'},b,t,{blueprint:true});
 const plan=await getPlan(db,{account_id:'account-a',run_id:b.run_id,role:'owner'},b.run_id,t);
 assert.equal(plan.layers[0].assignments[0].step_id,'01-reference');
 await assert.rejects(claimJob(db,{account_id:'account-a',run_id:b.run_id,role:'agent',agent:'Gemini'},{run_id:b.run_id},t));
}
await assert.rejects(buildBlueprint('v6-short',fixtureHead,t),/invalid/);
await assert.rejects(buildBlueprint('v6-short',BLUEPRINT_SOURCE_HEAD,t,{v6SourceHead:BLUEPRINT_SOURCE_HEAD}),/invalid/);
assert.equal((await getPlan(db,scope('account-a','owner'),short.run_id,t)).plan_revision,1,'legacy private selection preserved');
assert.equal(raw.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
console.log('PASS pinned v6 blueprint graph matches exact workflow.json blob, separate draft scopes, prior draft unchanged, no dispatch');
