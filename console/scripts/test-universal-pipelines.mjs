import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pipelineTransition,universalPipelines} from '../worker/universal-pipelines.js';
import catalog from '../worker/pipeline-catalog.js';
const safe=['create','complete','approve'],rev=s=>s?.revision??0;
const payload=(s,action,fields)=>({action,confirmed:true,expected_revision:rev(s),...(safe.includes(action)?{public_safe:true}:{}),...fields});
const create=(p='research')=>payload(null,'create',{objective:'Public demo',inputs:Object.fromEntries(catalog.pipelines.find(x=>x.id===p).inputFields.filter(f=>f.required).map(f=>[f.id,f.type==='url'?'https://example.com':'Public input'])),quote:'Owner confirmed'});
for(const d of catalog.pipelines){
 let {state}=await pipelineTransition(null,d.id,'demo',create(d.id));
 const f=async(a,x)=>{const q=await pipelineTransition(state,d.id,'demo',payload(state,a,x));state=q.state;return q};
 await assert.rejects(()=>pipelineTransition(state,d.id,'demo',payload(state,'assign',{changes:[{step:d.stages[0].id,agent:'Other'}]})));
 const changes=d.stages.map(x=>({step:x.id,agent:'ChatGPT'}));await f('assign',{changes});assert.equal(state.revision,2);assert((await f('assign',{changes})).unchanged);
 for(const x of d.stages){if(x.approvalRequired){await assert.rejects(()=>pipelineTransition(state,d.id,'demo',payload(state,'claim',{step:x.id,agent:'ChatGPT'})));await f('approve',{step:x.id,quote:'Explicitly approved'})}await f('claim',{step:x.id,agent:'ChatGPT'});await f('complete',{step:x.id,agent:'ChatGPT',report:'Verified public report'});}
 assert(Object.values(state.steps).every(s=>s.state==='done'));
}
const custom={id:'custom-test',label:'Test',description:'Custom flow',objectiveLabel:'Goal',stages:[{id:'one',label:'One',role:'Reviewer',deliverable:'Report',dependsOn:[],approvalRequired:true}],metrics:[],inputFields:[]};
let result=await pipelineTransition(null,'builder','demo',payload(null,'create',{objective:'Public objective',inputs:{},quote:'Owner approval',definition:custom}));assert.equal(result.state.definition.id,'custom-test');
await assert.rejects(()=>pipelineTransition(null,'research','demo',{...create(),definition:custom}));
await assert.rejects(()=>pipelineTransition(null,'research','demo',{...create(),public_safe:false}));
// GraphQL mock with exact-head transaction and immutable blob reads.
const sha=(s)=>createHash('sha1').update(s).digest('hex');
const blob=t=>t===undefined?null:{oid:sha('blob '+Buffer.byteLength(t)+'\0'+t),text:t,byteSize:Buffer.byteLength(t),isBinary:false,isTruncated:false};
const repo={nameWithOwner:'pidailey/videoworkflow',databaseId:1510420184,owner:{databaseId:316597086}};
let h='a'.repeat(40),files={},commits=[],count=0,conflict=false;
const parsePath=x=>x.slice(x.indexOf(':')+1);
const responder=async(_url,req)=>{const {operationName:o,query,variables:v}=JSON.parse(req.body);assert.equal((query.match(/\{/g)||[]).length,(query.match(/\}/g)||[]).length);
 let r={...repo};if(o==='PipelineHead')r.ref={target:{oid:h}};
 else if(o==='PipelineList'){let domains={};for(const f of Object.keys(files)){const [,p,run]=f.split('/');if(p&&run)(domains[p]??=new Set()).add(run)}r.root={entries:Object.entries(domains).map(([name,rs])=>({name,type:'tree',mode:16384,object:{entries:[...rs].map(name=>({name,type:'tree',mode:16384}))}}))}}
 else if(o==='PipelineDetail'){let state=blob(files[parsePath(v.state)]);r.state=state;r.runTree=state?{entries:[{name:'state.json',type:'blob',mode:33188,object:{oid:state.oid}}]}:null}
 else if(o==='PipelineEvidence'){for(const [i,x] of Object.values(v).entries())r['r'+i]=blob(files[parsePath(x)])}
 else if(o==='PipelineCommit'){if(conflict)return Response.json({errors:[{type:'STALE_DATA'}]});const input=v.input;assert.equal(input.expectedHeadOid,h);assert(input.fileChanges.additions.every(a=>a.path.startsWith('pipeline-runs/')));let parent=h;for(const a of input.fileChanges.additions)files[a.path]=Buffer.from(a.contents,'base64').toString();h=sha('commit-'+(++count));commits.push({h,parent});return Response.json({data:{createCommitOnBranch:{commit:{oid:h,parents:{nodes:[{oid:parent}]}}}}})}
 else if(o==='PipelineVerify'){r.state=blob(files[parsePath(v.state)]);r.report=blob(files[parsePath(v.report)]);r.commit={oid:h,parents:{nodes:[{oid:commits.at(-1).parent}]}}}
 else throw Error(o);
 return Response.json({data:{repository:r}})
};
const env={GITHUB_TOKEN:'github_pat_'+'x'.repeat(40)},full={recheck:async()=>true},read={recheck:async write=>!write},none={recheck:async()=>false};
let call=async(path,method='GET',body=null,auth=full)=>universalPipelines(env,path,method,body,auth,responder);
const a='/api/pipelines/research/demo',b='/api/pipelines/software/demo';assert.equal((await call(a,'POST',create(),read)).status,403);assert.equal((await call('/api/pipelines','GET',null,none)).status,403);assert.equal(count,0);
let rs=await call(a,'POST',create());assert.equal(rs.status,200);let state=(await rs.json()).state;
assert.equal((await call(b,'POST',create('software'))).status,200);assert.equal(count,2);
let first=state.definition.stages[0].id;rs=await call(a,'POST',payload(state,'assign',{changes:state.definition.stages.map(d=>({step:d.id,agent:'ChatGPT'}))}));assert.equal(rs.status,200);state=(await rs.json()).state;assert.equal(count,3);
let prior=count;assert.equal((await call(a,'POST',payload(state,'assign',{changes:[{step:first,agent:'ChatGPT'}]}))).status,200);assert.equal(count,prior);
conflict=true;assert.equal((await call(a,'POST',payload(state,'assign',{changes:[{step:first,agent:'Gemini'}]}))).status,409);assert.equal(count,prior);conflict=false;
if(state.definition.stages[0].approvalRequired){rs=await call(a,'POST',payload(state,'approve',{step:first,quote:'Approved'}));assert.equal(rs.status,200);state=(await rs.json()).state}
rs=await call(a,'POST',payload(state,'claim',{step:first,agent:'ChatGPT'}));assert.equal(rs.status,200);state=(await rs.json()).state;
rs=await call(a,'POST',payload(state,'complete',{step:first,agent:'ChatGPT',report:'Public report'}));assert.equal(rs.status,200);state=(await rs.json()).state;assert.equal(state.steps[first].state,'done');
const list=await (await call('/api/pipelines')).json();assert.deepEqual(list.runs,[{pipeline:'research',run:'demo'},{pipeline:'software',run:'demo'}]);
files['pipeline-runs/research/demo/reports/'+first+'.md']='tampered';assert.equal((await call(a)).status,409);assert.equal((await call(b)).status,200);
console.log('20 catalog pipelines, custom builder, ACL, single CAS, no-op/conflict, report hash and isolation: pass');
// Real named RPC and Portal HTTP auth gate (no live network).
const {DatabaseSync}=await import('node:sqlite');
const {WorkflowSharedRuns}=await import('../worker/workflow-portal.js');
const {default:portalWorker}=await import('../../portal/worker/index.js');
const {sessionHash}=await import('../../portal/worker/auth.js');
const {default:consoleWorker}=await import('../worker/index.js');
const {readdirSync,readFileSync}=await import('node:fs');
function dbAdapter(raw){return {prepare(sql){const p=raw.prepare(sql);const bind=(...a)=>({first:async()=>p.get(...a)||null,all:async()=>({results:p.all(...a)}),run:async()=>({meta:p.run(...a)})});return{bind,...bind()}},batch:async items=>{raw.exec('BEGIN');try{const r=[];for(const i of items)r.push(await i.run());raw.exec('COMMIT');return r}catch(e){raw.exec('ROLLBACK');throw e}}}}
const raw=new DatabaseSync(':memory:');raw.exec('CREATE TABLE portal_accounts(id TEXT,email TEXT,status TEXT,access TEXT,revision INTEGER);CREATE TABLE portal_sessions(id TEXT,account_id TEXT,expires INTEGER)');
const pe={WORKFLOW_ORIGIN:'https://portal.example.test',WORKFLOW_DB:dbAdapter(raw),WORKFLOW_AUTH_SECRET:'b0'.repeat(32)},id='a'.repeat(22),cookie='c'.repeat(43);
pe.CONSOLE_SHARED=new WorkflowSharedRuns({},{...env,WORKFLOW_DB:pe.WORKFLOW_DB});
raw.prepare('INSERT INTO portal_accounts VALUES(?,?,?,?,?)').run(id,'fixture@example.test','approved','full',1);
raw.prepare('INSERT INTO portal_sessions VALUES(?,?,?)').run(sessionHash(pe,cookie),id,Math.floor(Date.now()/1000)+120);
const oldFetch=globalThis.fetch;globalThis.fetch=responder;
try{
 const pReq=(path,method='GET',body=null,origin=pe.WORKFLOW_ORIGIN,authenticated=true)=>portalWorker.fetch(new Request(pe.WORKFLOW_ORIGIN+path,{method,headers:{...(authenticated?{cookie:'__Host-pidailey_workflow='+cookie}:{}),...(method==='POST'?{origin,'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),pe);
 assert.equal((await pReq('/api/pipelines','GET',null,pe.WORKFLOW_ORIGIN,false)).status,401);
 assert.equal((await pReq('/api/pipelines')).status,200);
 let n=count;assert.equal((await pReq('/api/pipelines/education/demo','POST',create('education'),'https://unsafe.example')).status,403);assert.equal(count,n);
 raw.exec("UPDATE portal_accounts SET access='read_only'");assert.equal((await pReq('/api/pipelines')).status,200);assert.equal((await pReq('/api/pipelines/education/demo','POST',create('education'))).status,403);assert.equal(count,n);
 raw.exec("UPDATE portal_accounts SET access='none'");assert.equal((await pReq('/api/pipelines')).status,403);
 raw.exec("UPDATE portal_accounts SET access='full'");assert.equal((await pReq('/api/pipelines/education/demo','POST',create('education'))).status,200);assert.equal(count,n+1);
 const consoleDb=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())consoleDb.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const ce={...env,DB:dbAdapter(consoleDb)},base='https://console.pidailey.workers.dev';
 const proof=Buffer.alloc(32,7).toString('base64url'),invite=Buffer.alloc(32,8).toString('base64url');
 consoleDb.prepare('INSERT INTO owner_key(id,salt,invite_hash,invite_expires) VALUES(1,?,?,?)').run('synthetic-test-salt',createHash('sha256').update(invite).digest('hex'),Math.floor(Date.now()/1000)+300);
 const cReq=(path,method='GET',body=null,cookie=null,origin=base)=>consoleWorker.fetch(new Request(base+path,{method,headers:{...(cookie?{cookie}:{}),...(method==='POST'?{origin,'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),ce);
 assert.equal((await cReq('/api/pipelines')).status,401);
 let auth=await cReq('/auth/setup','POST',{proof,invite});assert.equal(auth.status,200);let cc=auth.headers.get('set-cookie').split(';')[0];
 assert.equal((await cReq('/api/pipelines','GET',null,cc)).status,200);assert.equal((await cReq('/api/pipelines/audio/demo','POST',create('audio'),cc,'https://bad.example')).status,403);
 assert.equal((await cReq('/api/pipelines/audio/demo','POST',create('audio'),cc)).status,200);
 console.log('Actual Portal RPC and Console master gateway session, Full/Read-only/None, CSRF checks: pass');
}finally{globalThis.fetch=oldFetch}
