import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {canonicalManualAssign,manualSourceReview,manualAssignmentReadiness} from '../worker/canonical-manual-assignment.js';
import {readLivePlanSource} from '../worker/live-plan-source.js';
import {consoleManualAssignment} from '../worker/assignment-plan-gateway.js';
import {portalManualAssignment} from '../../portal/worker/assignment-plan.js';
import {sessionHash} from '../../portal/worker/auth.js';
import {WorkflowSharedRuns} from '../worker/workflow-portal.js';
function database(){
 const sql=new DatabaseSync(':memory:');
 class Statement{constructor(text,params=[]){this.text=text;this.params=params}bind(...params){return new Statement(this.text,params)}result(){return {results:sql.prepare(this.text).all(...this.params),meta:{changes:sql.prepare('SELECT changes() n').get().n}}}async first(){return sql.prepare(this.text).get(...this.params)||null}async all(){return this.result()}}
 return {sql,prepare:s=>new Statement(s),async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(x=>x.result());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}}
}
const v6=process.argv.includes('--v6'),db=database(),portal=database(),run='fixture-manual-run',head='a'.repeat(40),newHead='b'.repeat(40),ids=v6?['01-reference','02-research','04-script','09-render-qa','10-package','11-quality-check','12-upload']:['01-research','03-script','09-render-qa','10-package','11-quality-check','12-upload'];
db.sql.exec("CREATE TABLE workspace(id TEXT PRIMARY KEY,payload TEXT,updated TEXT);CREATE TABLE run_lifecycle(run TEXT PRIMARY KEY,generation INTEGER,active INTEGER,updated TEXT);CREATE TABLE sync_inbox(id TEXT,status TEXT,next_attempt TEXT,updated TEXT,failure_kind TEXT)");
portal.sql.exec("CREATE TABLE portal_accounts(id TEXT,email TEXT,status TEXT,access TEXT,revision INTEGER);CREATE TABLE portal_sessions(id TEXT,account_id TEXT,expires INTEGER)");
const initial={run,topic:'Synthetic fixture',format:'clip',version:v6?6:5,...(v6?{intake:{version:2,topic_confirmed:true,direction_authorized:'Synthetic topic confirmed',source_kind:'topic'}}:{}),revision:1,steps:Object.fromEntries(ids.map(id=>[id,{state:'pending'}])),approvals:{topic:'pending',storyline:'pending',final:'pending'},manual_assignments:Object.fromEntries(ids.map(id=>[id,null])),assignment_log:[],minutes:0};
const python=spawnSync('python3',['-c',`import json,sys,hashlib
s=json.load(sys.stdin);s["minutes"]=0.0
a={"artifacts":[{"type":"thumbnail","verified":False,"duration":0.0}]}
def d(v):return hashlib.sha256(json.dumps(v,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
s["revision_log"]=[{"revision":1,"action":"init","at":"2026-01-01T00:00:00+00:00","state_sha256":d(s),"artifacts_sha256":d(a)}]
print(json.dumps([json.dumps(s,indent=1,ensure_ascii=False)+"\\n",json.dumps(a,indent=1)+"\\n"]))`],{input:JSON.stringify(initial),encoding:'utf8'});
assert.equal(python.status,0,python.stderr);const [stateText,artsText]=JSON.parse(python.stdout);
const initialState=JSON.parse(stateText),display={...initialState,artifacts:JSON.parse(artsText).artifacts};
const stamp=new Date().toISOString();
for(const [id,value] of [['workflow',{runs:[display],eventEpochs:{[run]:1}}],['github_observation',{sha:head,observedAt:stamp,source:'action',runs:[{run,revision:1}]}],['github_action_observation',{head,observedAt:stamp,sequence:1}]])db.sql.prepare('INSERT INTO workspace VALUES(?,?,?)').run(id,JSON.stringify(value),stamp);
db.sql.prepare('INSERT INTO run_lifecycle VALUES(?,?,?,?)').run(run,1,1,stamp);
const config=readFileSync(new URL('../../workflow.json',import.meta.url),'utf8'),legacy=readFileSync(new URL('../../workflow-v5.json',import.meta.url),'utf8');
const digestBlob=text=>createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0').update(text).digest('hex');
const blob=text=>({oid:digestBlob(text),text,byteSize:Buffer.byteLength(text),isBinary:false,isTruncated:false});
const ent=(name,text)=>({name,mode:33188,type:'blob',object:{oid:digestBlob(text)}});
let operations=[],written=null,mutationFail=false,wrongHead=false,verifyWrong=false,wrongIdentity=false;
const identity={nameWithOwner:'pidailey/videoworkflow',databaseId:1510420184,owner:{databaseId:316597086}};
const fake=async(url,options)=>{
 assert.equal(url,'https://api.github.com/graphql');assert.equal(options.redirect,'error');assert.match(options.headers.authorization,/^Bearer github_pat_fixture/);
 const q=JSON.parse(options.body);operations.push(q.operationName);
 if(q.operationName==='ManualAssignmentReadiness')return Response.json({data:{repository:{...identity,viewerPermission:'WRITE'}}});
 if(q.operationName==='ManualAssignmentSource'){
  assert.equal(q.variables.state,head+':runs/'+run+'/state.json');assert.equal(q.variables.arts,head+':runs/'+run+'/artifacts.json');assert.equal(q.variables.workflow,head+':workflow.json');assert.equal(q.variables.legacyWorkflow,head+':workflow-v5.json');
  return Response.json({data:{repository:{...identity,...(wrongIdentity?{databaseId:0}:{}),ref:{target:{oid:wrongHead?newHead:head}},base:{oid:head,tree:{entries:[ent('workflow.json',config),ent('workflow-v5.json',legacy)]}},runTree:{entries:[ent('state.json',stateText),ent('artifacts.json',artsText)]},state:blob(stateText),arts:blob(artsText),workflow:blob(config),legacyWorkflow:blob(legacy),status:null}}})
 }
 if(q.operationName==='ManualAssignmentCommit'){
  const input=q.variables.input;
  assert.equal(input.expectedHeadOid,head);assert.deepEqual(input.branch,{repositoryNameWithOwner:'pidailey/videoworkflow',branchName:'main'});
  assert.deepEqual(input.fileChanges.additions.map(x=>x.path),['runs/'+run+'/state.json']);
  if(mutationFail)return Response.json({errors:[{type:'STALE_DATA'}]});
  written=Buffer.from(input.fileChanges.additions[0].contents,'base64').toString('utf8');
  return Response.json({data:{createCommitOnBranch:{commit:{oid:newHead,parents:{nodes:[{oid:head}]}}}}})
 }
 assert.equal(q.operationName,'ManualAssignmentVerify');assert.equal(q.variables.state,newHead+':runs/'+run+'/state.json');
 return Response.json({data:{repository:{...identity,commit:{oid:newHead,parents:{nodes:[{oid:head}]}},state:blob(verifyWrong?stateText:written),status:null}}})
};
const env={DB:db,WORKFLOW_DB:portal,GITHUB_TOKEN:'github_pat_fixture_'+'a'.repeat(40),MANUAL_HANDOFF_AUTH_SECRET:'cd'.repeat(32),ORCHESTRATION_OWNER_ACCOUNT_ID:'fixture-identity'};
const source=await readLivePlanSource(db,run),review=await manualSourceReview(source);
const choice=agent_id=>({assignment_id:ids[0],agent_id,expected_source_revision:1,expected_source_review:review,confirmed:true});
const actor={scope:'owner',role:'full',profile:null,id:'session'},auth={accountId:'fixture-account',recheck:async()=>true};
const call=(agent,override=env)=>canonicalManualAssign(override,run,choice(agent),auth,fake);
let readiness=await manualAssignmentReadiness(env,fake);assert.equal(readiness.status,200);assert.deepEqual(await readiness.json(),{configured:true,repository_verified:true,repository_write_role:true,write_verified:false});assert.deepEqual(operations,['ManualAssignmentReadiness']);operations=[];
let r=await call('Gemini',{...env,GITHUB_TOKEN:undefined});assert.equal(r.status,503);assert.deepEqual(operations,[]);
r=await call(null);assert.equal(r.status,200);assert.equal((await r.json()).publication,'unchanged');assert.deepEqual(operations,['ManualAssignmentSource']);
operations=[];wrongHead=true;r=await call('Gemini');assert.equal(r.status,409);assert.deepEqual(operations,['ManualAssignmentSource']);wrongHead=false;
operations=[];wrongIdentity=true;r=await call('Gemini');assert.equal(r.status,409);assert.deepEqual(operations,['ManualAssignmentSource']);wrongIdentity=false;
operations=[];r=await canonicalManualAssign(env,run,{...choice('Gemini'),expected_source_review:'f'.repeat(64)},auth,fake);assert.equal(r.status,409);assert.deepEqual(operations,[]);
operations=[];mutationFail=true;r=await call('Gemini');assert.equal(r.status,409);assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit']);mutationFail=false;
operations=[];verifyWrong=true;r=await call('Gemini');assert.equal(r.status,503);assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);verifyWrong=false;
operations=[];r=await call('Gemini');assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,publication:'committed',assignment_id:ids[0],canonical_agent:'Gemini',source_head:newHead,source_revision:2,execution_authorized:false});assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);
// Long-idle manual handoff remains selectable if the explicit mutation
// freshly verifies exact saved HEAD through GitHub; no background polling.
const staleStamp=new Date(Date.now()-71*60000).toISOString();
for(const [id,value] of [['github_observation',{sha:head,observedAt:staleStamp,source:'action',runs:[{run,revision:1}]}],['github_action_observation',{head,observedAt:staleStamp,sequence:1}]])db.sql.prepare('UPDATE workspace SET payload=?,updated=? WHERE id=?').run(JSON.stringify(value),staleStamp,id);
operations=[];r=await call('Gemini');assert.equal(r.status,200);assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);
const result=JSON.parse(written);assert.equal(result.manual_assignments[ids[0]].mode,'manual_external');assert.equal(result.manual_assignments[ids[0]].capability_digest,undefined);assert.equal(result.assignment_log.at(-1).policy,'manual-external-v5');assert.equal(result.steps[ids[0]].state,'pending');assert(!written.includes('fixture-account')&&!written.includes('github_pat_'));
const parity=spawnSync('python3',['-c',`import json,sys,hashlib
s=json.load(sys.stdin); ev=s.pop("revision_log")[-1]
d=hashlib.sha256(json.dumps(s,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
assert d==ev["state_sha256"]
assert isinstance(s["minutes"],float)
`],{input:written,encoding:'utf8'});assert.equal(parity.status,0,parity.stderr);
const req=(origin,agent)=>new Request(origin+'/api/manual-assignment?run='+run,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(choice(agent))});
const oldFetch=globalThis.fetch;globalThis.fetch=fake;
try{
 operations=[];r=await consoleManualAssignment(req('https://console.example.test','Claude'),env,{...actor,role:'read_only'},choice('Claude'),async()=>true);assert.equal(r.status,403);assert.equal(operations.length,0);
 r=await consoleManualAssignment(req('https://console.example.test','Claude'),env,actor,choice('Claude'),async()=>true);assert.equal(r.status,200);assert.equal((await r.json()).canonical_agent,'Claude');
 const pEnv={WORKFLOW_ORIGIN:'https://portal.example.test',WORKFLOW_DB:portal,WORKFLOW_AUTH_SECRET:'b0'.repeat(32),CONSOLE_SHARED:new WorkflowSharedRuns({},env)};
 const id='a'.repeat(22),cookie='c'.repeat(43);
 portal.sql.prepare('INSERT INTO portal_accounts VALUES(?,?,?,?,?)').run(id,'fixture@example.test','approved','full',1);
 portal.sql.prepare('INSERT INTO portal_sessions VALUES(?,?,?)').run(sessionHash(pEnv,cookie),id,Math.floor(Date.now()/1000)+60);
 const preq=()=>new Request(pEnv.WORKFLOW_ORIGIN+'/api/manual-assignment?run='+run,{method:'POST',headers:{origin:pEnv.WORKFLOW_ORIGIN,'content-type':'application/json',cookie:'__Host-pidailey_workflow='+cookie},body:JSON.stringify(choice('ChatGPT'))});
 operations=[];portal.sql.exec("UPDATE portal_accounts SET access='read_only'");r=await portalManualAssignment(preq(),pEnv);assert.equal(r.status,403);assert.equal(operations.length,0);
 portal.sql.exec("UPDATE portal_accounts SET access='none'");r=await portalManualAssignment(preq(),pEnv);assert.equal(r.status,403);assert.equal(operations.length,0);
 portal.sql.exec("UPDATE portal_accounts SET access='full'");r=await portalManualAssignment(preq(),pEnv);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).canonical_agent,'ChatGPT');
}finally{globalThis.fetch=oldFetch}
console.log('PASS: exact manual canonical GitHub source+branch CAS+readback, Python journal float parity, no-op, source/role/credential/repo conflicts, no provider proof, actual Console/Portal gateway Full/Read-only/None');

if(!v6){const child=spawnSync(process.execPath,['--import',new URL('./test-workers-runtime.mjs',import.meta.url).pathname,new URL(import.meta.url).pathname,'--v6'],{encoding:'utf8',timeout:30000});assert.equal(child.status,0,child.stderr);console.log('PASS: v6 canonical intake writer, exact graph version and journal');}
