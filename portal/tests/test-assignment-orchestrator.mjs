import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createWorker} from '../../orchestrator/worker/index.js';
import {createAssignmentPlanHandler} from '../worker/assignment-plan.js';
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;');
sql.exec(readFileSync(new URL('../../orchestrator/migrations/0001_orchestration.sql',import.meta.url),'utf8'));
class Statement{
 constructor(text,params=[]){this.text=text;this.params=params}
 bind(...params){return new Statement(this.text,params)}
 result(){const r=sql.prepare(this.text).all(...this.params);return {results:r,meta:{changes:sql.prepare('SELECT changes() n').get().n}}}
 async all(){return this.result()}
 async first(){return sql.prepare(this.text).get(...this.params)||null}
}
const db={prepare:s=>new Statement(s),async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const results=stmts.map(s=>s.result());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}};

const origin='https://orchestration.example.test',portalOrigin='https://portal.example.test',secret='ab'.repeat(32),portalSecret='cd'.repeat(32);
const worker=createWorker({time:()=>Math.floor(Date.now()/1000)}),plannerEnv={ORCHESTRATION_MODE:'shadow',ORCHESTRATION_ORIGIN:origin,ORCHESTRATION_AUTH_SECRET:secret,ORCHESTRATION_PORTAL_AUTH_SECRET:portalSecret,ORCHESTRATION_DB:db,FORMATS_BLUEPRINT_SOURCE_HEAD:'9'.repeat(40)};
let account={id:'a'.repeat(22),status:'approved',access:'full',revision:1};
const handler=createAssignmentPlanHandler(async()=>account),env={WORKFLOW_ORIGIN:portalOrigin,ORCHESTRATION_ORIGIN:origin,ORCHESTRATION_PORTAL_AUTH_SECRET:portalSecret,ORCHESTRATION_SERVICE:{fetch:req=>worker.fetch(req,plannerEnv)}};
const post=(path,b)=>new Request(portalOrigin+path,{method:'POST',headers:{origin:portalOrigin,'content-type':'application/json'},body:JSON.stringify(b)}),get=()=>new Request(portalOrigin+'/api/assignment-plan?run=draft-current-short-v7');
async function call(req){const r=await handler(req,env);return {status:r.status,data:await r.json()}}
assert.equal((await call(get())).status,404);
let r=await call(post('/api/assignment-blueprint?format=current-short-v7',{confirmed:true}));assert.equal(r.status,200,JSON.stringify(r));let p=r.data;assert.equal(p.run_id,'draft-current-short-v7');assert.equal(p.layers[0].assignments[0].step_id,'01-reference');assert.equal(p.layers.flatMap(l=>l.assignments).length,4);assert(p.layers.flatMap(l=>l.assignments).every(x=>x.planned_agent===null&&x.effective_agent===null));let item=p.layers.flatMap(l=>l.assignments).find(x=>x.eligible_agents.some(a=>a.selectable));assert(item,'manual choice available even if unverified capability is labeled');let selected=item.eligible_agents.find(a=>a.selectable);
const choose={assignment_id:item.assignment_id,agent_id:selected.agent_id,expected_plan_revision:p.plan_revision,expected_source_revision:p.source_revision,confirmed:true};
r=await call(post('/api/assignment-plan?run=draft-current-short-v7',choose));assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.layers.flatMap(l=>l.assignments).find(x=>x.assignment_id===item.assignment_id).planned_agent,selected.agent_id);assert.equal(r.data.layers.flatMap(l=>l.assignments).find(x=>x.assignment_id===item.assignment_id).effective_agent,null);assert.equal((await call(post('/api/assignment-plan?run=draft-current-short-v7',choose))).status,409);
for(const retired of ['short','v6-short'])assert.equal((await call(post('/api/assignment-blueprint?format='+retired,{confirmed:true}))).status,400);
for(const retired of ['draft-short','draft-v6-short'])assert.equal((await call(post('/api/assignment-plan?run='+retired,choose))).status,404);
assert.equal(sql.prepare('SELECT count(*) n FROM orch_jobs').get().n,0);
account={...account,id:'b'.repeat(22)};assert.equal((await call(get())).status,404);r=await call(post('/api/assignment-blueprint?format=current-short-v7',{confirmed:true}));assert.equal(r.status,200,JSON.stringify(r));assert(r.data.layers.flatMap(l=>l.assignments).every(x=>x.planned_agent===null&&x.effective_agent===null));account.access='read_only';assert.equal((await call(get())).status,200);assert.equal((await call(post('/api/assignment-blueprint?format=current-short-v7',{confirmed:true}))).status,403);account.access='none';assert.equal((await call(get())).status,403);
console.log('Actual portal gateway <> actual shadow planner: independent account draft creation, all Unassigned, explicit selection only, no effective agent, stale CAS, read-only/none passed');
