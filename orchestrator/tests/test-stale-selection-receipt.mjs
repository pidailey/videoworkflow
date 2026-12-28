// Real private Worker route using in-memory SQLite and synthetic identities.
// Never uses a production token, user record, run or provider.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {createWorker} from '../worker/index.js';
import {AUDIENCE} from '../worker/auth.js';

const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;');
sql.exec(readFileSync(new URL('../migrations/0001_orchestration.sql',import.meta.url),'utf8'));
class Statement{
 constructor(text,params=[]){this.text=text;this.params=params}
 bind(...params){return new Statement(this.text,params)}
 result(){const results=sql.prepare(this.text).all(...this.params);return {results,meta:{changes:sql.prepare('SELECT changes() n').get().n}}}
 async first(){return sql.prepare(this.text).get(...this.params)||null}
 async all(){return this.result()}
}
const db={prepare:s=>new Statement(s),async batch(list){sql.exec('BEGIN IMMEDIATE');try{const r=list.map(s=>s.result());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
let t=1798380000;
const worker=createWorker({time:()=>t});
const run='fixture-stale-receipt',account='portal-fixture-stale-receipt',origin='https://orchestration.example.test',secret='ab'.repeat(32),portalSecret='bc'.repeat(32);
const env={ORCHESTRATION_MODE:'shadow',ORCHESTRATION_ORIGIN:origin,ORCHESTRATION_AUTH_SECRET:secret,ORCHESTRATION_PORTAL_AUTH_SECRET:portalSecret,ORCHESTRATION_DB:db};
function token(role){
 const payload=Buffer.from(JSON.stringify({aud:AUDIENCE,sub:'fixture-'+role,role,account_id:account,run_id:run,iat:t,exp:t+300})).toString('base64url');
 const signKey=['planner','viewer'].includes(role)?portalSecret:secret;
 return payload+'.'+createHmac('sha256',Buffer.from(signKey,'hex')).update(payload).digest('base64url');
}
async function call(method,path,role,body){
 const res=await worker.fetch(new Request(origin+path,{method,headers:{authorization:'Bearer '+token(role),...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}),env);
 return {status:res.status,data:await res.json()};
}
const research={step_id:'01-research',agent:null,canonical_agent:'Gemini',selection_revision:null,selection_authorized:false,state:'pending',deps:[],gate_state:'not_required',evidence_verified:false,ready:false,input_digest:'a'.repeat(64)};
const hooks={...research,step_id:'02-hooks',canonical_agent:'ChatGPT',input_digest:'c'.repeat(64),deps:['01-research']};
const initial={run_id:run,head:'1'.repeat(40),revision:1,state_digest:'2'.repeat(64),observed_at:t,agents:[{agent_id:'Gemini',availability:'unknown'},{agent_id:'ChatGPT',availability:'unknown'}],steps:[research,hooks]};
const ingest=s=>call('POST','/v1/runs/snapshot','coordinator',s);
const choose=(expected_plan_revision,expected_source_revision)=>call('POST','/v1/runs/'+run+'/plan','planner',{assignment_id:research.step_id,agent_id:'Gemini',confirmed:true,expected_plan_revision,expected_source_revision});
const plan=()=>call('GET','/v1/runs/'+run+'/plan','planner');
const receipts=(role='coordinator')=>call('GET','/v1/runs/'+run+'/selection-receipts',role);
const row=p=>p.data.layers.flatMap(l=>l.assignments).find(r=>r.step_id===research.step_id);
const decode=r=>r.data.receipts.map(value=>{
 const [token,sig]=value.split('.');
 assert.equal(sig,createHmac('sha256',Buffer.from(secret,'hex')).update(token).digest('base64url'));
 return JSON.parse(Buffer.from(token,'base64url'));
});
assert.equal((await ingest(initial)).status,200);
const saved=await choose(0,1);assert.equal(saved.status,200);assert.equal(row(saved).selection_state,'planned');
assert.equal((await receipts('viewer')).status,403);
assert.equal(decode(await receipts())[0].source_revision,1);

// A new unrelated observation must not invalidate an unchanged target step.
t++;
const unrelated={...initial,head:'3'.repeat(40),revision:2,state_digest:'4'.repeat(64),observed_at:t,steps:[research,{...hooks,input_digest:'d'.repeat(64)}]};
assert.equal((await ingest(unrelated)).status,200);
assert.equal(row(await plan()).selection_state,'planned');
assert.equal(decode(await receipts())[0].source_revision,2);

// Target-input change advances the generation. Display correctly flags
// review, and the coordinator MUST NOT mint a new scoped choice proof.
t++;
const revisedResearch={...research,input_digest:'b'.repeat(64)};
const changed={...unrelated,head:'5'.repeat(40),revision:3,state_digest:'6'.repeat(64),observed_at:t,steps:[revisedResearch,unrelated.steps[1]]};
assert.equal((await ingest(changed)).status,200);
assert.equal(row(await plan()).selection_state,'needs_review');
assert.equal((await receipts()).status,200);
assert.deepEqual(decode(await receipts()),[],'a stale explicit choice must not be re-signed for newly observed evidence');
assert.equal((await choose(1,2)).status,409,'old review revision cannot overwrite current source');
assert.equal((await ingest(unrelated)).status,409,'prior snapshot cannot resurrect eligibility');

// Explicit fresh selection is allowed and receives a correct current proof.
const renewed=await choose(1,3);assert.equal(renewed.status,200);
const proof=decode(await receipts());
assert.equal(proof.length,1);assert.equal(proof[0].source_head,changed.head);
assert.equal(proof[0].source_revision,3);assert.equal(proof[0].selection_revision,2);
assert.equal(proof[0].input_digest,revisedResearch.input_digest);

// Legitimate canonical authorization itself advances the generation. Keep
// proof refresh for this exact independently verified current selection.
t++;
const verified={...changed,observed_at:t,steps:[{...revisedResearch,agent:'Gemini',selection_revision:2,selection_authorized:true},changed.steps[1]]};
assert.equal((await ingest(verified)).status,200);
assert.equal(row(await plan()).selection_state,'authorized');
const refreshed=decode(await receipts());
assert.equal(refreshed.length,1);assert.equal(refreshed[0].selection_revision,2);
assert.equal(refreshed[0].input_digest,revisedResearch.input_digest);
console.log('Current source generation fences stale choice receipts; unrelated updates and verified selection refresh remain valid.');
