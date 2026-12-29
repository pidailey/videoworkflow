// Exercise the website/SDK production entrypoint, not just the utility module.
// Only in-memory D1 and an explicit synthetic grant; never call a provider.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import worker from '../worker/index.js';
import {cookie,sessionHash} from '../worker/auth.js';
import {randomToken} from '../worker/crypto.js';
const db=new DatabaseSync(':memory:');
const migrations=new URL('../migrations/',import.meta.url);
for(const name of readdirSync(migrations).filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync(new URL(name,migrations),'utf8'));
const dbBinding={prepare(stmt){const run=(values=[])=>({bind:(...v)=>run(v),first:async()=>db.prepare(stmt).get(...values)??null,all:async()=>({results:db.prepare(stmt).all(...values)}),run:async()=>({meta:{changes:db.prepare(stmt).run(...values).changes}})});return run()}};
const origin='https://workflow.fixture.test',u={id:randomToken(16),email:'verified@example.test',profile:'googledrive_fixture',ownerRef:'c'.repeat(64),keyCreated:'fixture-epoch-1',access:'full'},tok=randomToken();
const env={WORKFLOW_DB:dbBinding,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'aa'.repeat(32),CONSOLE_SHARED:{async workflowKeyGrant(binding){return Object.entries(binding).every(([k,v])=>u[k]===v)?{...u}:null}}};
const t=Math.floor(Date.now()/1000),fresh=()=>{
 db.prepare('INSERT OR REPLACE INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash(env,tok),u.id,u.keyCreated,t+3600,t);
};
db.prepare('INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,?,?,?,?,?)').run(u.id,u.email,u.profile,u.ownerRef,'approved','full',1,t,t);
fresh();
const send=(path,body=undefined,auth=true,extra={})=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...(auth?{cookie:cookie(tok).split(';')[0]}:{}),...(body!==undefined?{'content-type':'application/json',origin}:{}),...extra},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env);
const previous=globalThis.fetch;globalThis.fetch=async()=>{throw Error('This service test must not call a network provider.')};
try{
 assert.equal((await send('/api/platform/services',undefined,false)).status,401);
 const services=await (await send('/api/platform/services')).json();assert(services.can_run);assert(services.services.find(x=>x.id==='json.csv'));
 const body={idempotency_key:randomUUID(),service:'json.csv',input:[{name:'A',quantity:2}],options:{fields:['name','quantity']}};
 const bad=await send('/api/platform/jobs',body,true,{origin:'https://not-portal.example'});assert.equal(bad.status,403);
 const created=await send('/api/platform/jobs',body);assert.equal(created.status,201,await created.clone().text());const job=(await created.json()).job;
 assert.equal(job.output,'"name","quantity"\r\n"A","2"');assert.equal((await (await send('/api/platform/jobs')).json()).jobs[0].id,job.id);
 const replay=await send('/api/platform/jobs',body);assert.equal(replay.status,200);assert.equal((await replay.json()).replayed,true);
 assert.equal((await send('/api/platform/hooks/'+job.id,{input:'test'},false)).status,401);
 const out=await send('/api/auth/logout',{});assert.equal(out.status,200);assert.equal((await send('/api/platform/jobs/'+job.id)).status,401);
 assert.equal(db.prepare('SELECT count(*) AS n FROM platform_service_jobs').get().n,1);
}finally{globalThis.fetch=previous;db.close()}
console.log('Actual Portal entrypoint: session, grant checks, CSRF, real CSV result, listing, replay, read and logout verified.');
