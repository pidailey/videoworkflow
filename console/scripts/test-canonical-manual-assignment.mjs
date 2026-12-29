import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {canonicalManualAssign,manualSourceReview,manualAssignmentReadiness} from '../worker/canonical-manual-assignment.js';
import {readLivePlanSource} from '../worker/live-plan-source.js';
import {consoleManualAssignment} from '../worker/assignment-plan-gateway.js';
import {portalManualAssignment} from '../../portal/worker/assignment-plan.js';
import {keyPortalSchema,minimalDriveSchema,driveFixture,portalSessionFixture} from './key-auth-fixture.mjs';
import {WorkflowSharedRuns} from '../worker/workflow-portal.js';
function database(){
 const sql=new DatabaseSync(':memory:');
 class Statement{constructor(text,params=[]){this.text=text;this.params=params}bind(...params){return new Statement(this.text,params)}result(){return {results:sql.prepare(this.text).all(...this.params),meta:{changes:sql.prepare('SELECT changes() n').get().n}}}async first(){return sql.prepare(this.text).get(...this.params)||null}async all(){return this.result()}}
 return {sql,prepare:s=>new Statement(s),async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(x=>x.result());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}}
}
const db=database(),portal=database(),run='fixture-manual-run',ids=['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload'];
let head='a'.repeat(40),newHead='b'.repeat(40);
db.sql.exec("CREATE TABLE workspace(id TEXT PRIMARY KEY,payload TEXT,updated TEXT);CREATE TABLE run_lifecycle(run TEXT PRIMARY KEY,generation INTEGER,active INTEGER,updated TEXT);CREATE TABLE sync_inbox(id TEXT,status TEXT,next_attempt TEXT,updated TEXT,failure_kind TEXT)");
keyPortalSchema(portal.sql);minimalDriveSchema(db.sql);
const initial={run,topic:'Synthetic fixture',format:'video',version:8,route:'topic',format_review:{},creative:{mode:'default',presets:{style:'style-1234567890abcdef',motion:'motion-1234567890abcdef'},captionPreset:'brand',palette:['#112233','#FFFFFF'],caption:null,beatSeconds:1,zoom:0,pan:[0,0],transitions:{},composition:{}},intake:{version:2,topic_confirmed:true,direction_authorized:'Synthetic topic confirmed',source_kind:'topic'},revision:1,steps:Object.fromEntries(ids.map(id=>[id,{state:'pending'}])),approvals:{topic:'pending',storyline:'pending',render:'pending',final:'pending'},manual_assignments:Object.fromEntries(ids.map(id=>[id,null])),assignment_log:[],minutes:0};
const python=spawnSync('python3',['-c',`import json,sys,hashlib
s=json.load(sys.stdin);s["minutes"]=0.0
a={"artifacts":[{"type":"thumbnail","verified":False,"duration":0.0}]}
def d(v):return hashlib.sha256(json.dumps(v,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
s["revision_log"]=[{"revision":1,"action":"init","at":"2026-01-01T00:00:00+00:00","state_sha256":d(s),"artifacts_sha256":d(a)}]
print(json.dumps([json.dumps(s,indent=1,ensure_ascii=False)+"\\n",json.dumps(a,indent=1)+"\\n"]))`],{input:JSON.stringify(initial),encoding:'utf8'});
assert.equal(python.status,0,python.stderr);let [stateText,artsText]=JSON.parse(python.stdout);
const initialState=JSON.parse(stateText),display={...initialState,artifacts:JSON.parse(artsText).artifacts};
const stamp=new Date().toISOString();
for(const [id,value] of [['workflow',{runs:[display],eventEpochs:{[run]:1}}],['github_observation',{sha:head,observedAt:stamp,source:'action',runs:[{run,revision:1}]}],['github_action_observation',{head,observedAt:stamp,sequence:1}]])db.sql.prepare('INSERT INTO workspace VALUES(?,?,?)').run(id,JSON.stringify(value),stamp);
db.sql.prepare('INSERT INTO run_lifecycle VALUES(?,?,?,?)').run(run,1,1,stamp);
const config=readFileSync(new URL('../../workflow.json',import.meta.url),'utf8');
const digestBlob=text=>createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0').update(text).digest('hex');
const blob=text=>({oid:digestBlob(text),text,byteSize:Buffer.byteLength(text),isBinary:false,isTruncated:false});
const ent=(name,text)=>({name,mode:33188,type:'blob',object:{oid:digestBlob(text)}});
let operations=[],written=null,mutationFail=false,wrongHead=false,verifyWrong=false,wrongIdentity=false,statusText=null,writtenStatus=null;
const identity={nameWithOwner:'pidailey/videoworkflow',databaseId:1510420184,owner:{databaseId:316597086}};
const fake=async(url,options)=>{
 assert.equal(url,'https://api.github.com/graphql');assert.equal(options.redirect,'error');assert.match(options.headers.authorization,/^Bearer github_pat_fixture/);
 const q=JSON.parse(options.body);operations.push(q.operationName);
 if(q.operationName==='ManualAssignmentReadiness')return Response.json({data:{repository:{...identity,viewerPermission:'WRITE'}}});
 if(q.operationName==='ManualAssignmentSource'){
  assert.equal(q.variables.state,head+':runs/'+run+'/state.json');assert.equal(q.variables.arts,head+':runs/'+run+'/artifacts.json');assert.equal(q.variables.workflow,head+':workflow.json');assert.equal(q.variables.legacyWorkflow,undefined);
  return Response.json({data:{repository:{...identity,...(wrongIdentity?{databaseId:0}:{}),ref:{target:{oid:wrongHead?newHead:head}},base:{oid:head,tree:{entries:[ent('workflow.json',config)]}},runTree:{entries:[ent('state.json',stateText),ent('artifacts.json',artsText),...(statusText?[ent('STATUS.md',statusText)]:[])]},state:blob(stateText),arts:blob(artsText),workflow:blob(config),status:statusText?blob(statusText):null}}})
 }
 if(q.operationName==='ManualAssignmentCommit'){
  const input=q.variables.input;
  assert.equal(input.expectedHeadOid,head);assert.deepEqual(input.branch,{repositoryNameWithOwner:identity.nameWithOwner,branchName:'main'});
  assert.deepEqual(input.fileChanges.additions.map(x=>x.path),['runs/'+run+'/state.json',...(statusText?['runs/'+run+'/STATUS.md']:[])]);
  if(mutationFail)return Response.json({errors:[{type:'STALE_DATA'}]});
  written=Buffer.from(input.fileChanges.additions[0].contents,'base64').toString('utf8');if(statusText)writtenStatus=Buffer.from(input.fileChanges.additions[1].contents,'base64').toString('utf8');
  return Response.json({data:{createCommitOnBranch:{commit:{oid:newHead,parents:{nodes:[{oid:head}]}}}}})
 }
 assert.equal(q.operationName,'ManualAssignmentVerify');assert.equal(q.variables.state,newHead+':runs/'+run+'/state.json');
 return Response.json({data:{repository:{...identity,commit:{oid:newHead,parents:{nodes:[{oid:head}]}},state:blob(verifyWrong?stateText:written),status:statusText?blob(writtenStatus):null}}})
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
// Batch intent: one state journal advance / guarded GraphQL commit for all
// changes, including an unchanged selection, with individual signed receipts.
const batchChoice=changes=>({changes,expected_source_revision:1,expected_source_review:review,confirmed:true});
const batchRows=[{assignment_id:ids[0],agent_id:'Gemini'},{assignment_id:ids[1],agent_id:'ChatGPT'},{assignment_id:ids[2],agent_id:null}];
const batch=body=>canonicalManualAssign(env,run,body,auth,fake);
operations=[];r=await batch(batchChoice(batchRows));assert.equal(r.status,200,await r.clone().text());
assert.deepEqual(await r.json(),{ok:true,publication:'committed',changes:batchRows.map(c=>({assignment_id:c.assignment_id,canonical_agent:c.agent_id})),source_head:newHead,source_revision:2,execution_authorized:false});
assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);
const firstBatchText=written,multi=JSON.parse(written);assert.equal(multi.revision,2);assert.equal(multi.revision_log.length,2);assert.equal(multi.assignment_log.length,2);assert.equal(multi.manual_assignments[ids[0]].agent,'Gemini');assert.equal(multi.manual_assignments[ids[1]].agent,'ChatGPT');assert.equal(multi.manual_assignments[ids[2]],null);
assert.equal(multi.manual_assignments[ids[0]].source_revision,1);assert.equal(multi.manual_assignments[ids[1]].source_revision,1);
assert.notEqual(multi.manual_assignments[ids[0]].receipt_sha256,multi.manual_assignments[ids[1]].receipt_sha256);
const batchParity=spawnSync('python3',['-c',`import sys,json,hashlib
s=json.load(sys.stdin)
event=s.pop('revision_log')[-1]
assert hashlib.sha256(json.dumps(s,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()==event['state_sha256']
assert s['revision']==2
`],{input:written,encoding:'utf8'});assert.equal(batchParity.status,0,batchParity.stderr);
operations=[];r=await batch(batchChoice([{assignment_id:ids[0],agent_id:null},{assignment_id:ids[1],agent_id:null}]));assert.equal(r.status,200);assert.equal((await r.json()).publication,'unchanged');assert.deepEqual(operations,['ManualAssignmentSource']);
for(const changes of [[],[batchRows[0],batchRows[0]],[{assignment_id:ids[0],agent_id:'Unknown'}],[{...batchRows[0],unexpected:true}]]){operations=[];r=await batch(batchChoice(changes));assert.equal(r.status,400);assert.deepEqual(operations,[])}
operations=[];r=await batch(batchChoice([batchRows[0],{assignment_id:'03-hooks',agent_id:'Gemini'}]));assert.equal(r.status,409);assert.deepEqual(operations,[]);
operations=[];mutationFail=true;r=await batch(batchChoice(batchRows));assert.equal(r.status,409);assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit']);mutationFail=false;
operations=[];verifyWrong=true;r=await batch(batchChoice(batchRows));assert.equal(r.status,503);assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);verifyWrong=false;
operations=[];let authCalls=0;r=await canonicalManualAssign(env,run,batchChoice(batchRows),{accountId:'fixture-account',recheck:async()=>++authCalls===1},fake);assert.equal(r.status,403);assert.deepEqual(operations,['ManualAssignmentSource']);

const req=(origin,agent)=>new Request(origin+'/api/manual-assignment?run='+run,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(choice(agent))});
const oldFetch=globalThis.fetch;globalThis.fetch=fake;
try{
 operations=[];r=await consoleManualAssignment(req('https://console.example.test','Gemini'),env,{...actor,role:'read_only'},choice('Gemini'),async()=>true);assert.equal(r.status,403);assert.equal(operations.length,0);
 r=await consoleManualAssignment(req('https://console.example.test','Gemini'),env,actor,choice('Gemini'),async()=>true);assert.equal(r.status,200);assert.equal((await r.json()).canonical_agent,'Gemini');
 const pEnv={WORKFLOW_ORIGIN:'https://portal.example.test',WORKFLOW_DB:portal,WORKFLOW_AUTH_SECRET:'b0'.repeat(32),CONSOLE_SHARED:new WorkflowSharedRuns({},env)};
 const id='a'.repeat(22),cookie='c'.repeat(43);
 const registration=driveFixture(db.sql,{profile:'googledrive_manual_fixture',email:'fixture@example.test'});
 portalSessionFixture(portal.sql,pEnv,{id,cookie,...registration});
 const preq=()=>new Request(pEnv.WORKFLOW_ORIGIN+'/api/manual-assignment?run='+run,{method:'POST',headers:{origin:pEnv.WORKFLOW_ORIGIN,'content-type':'application/json',cookie:'__Host-pidailey_workflow='+cookie},body:JSON.stringify(choice('Gemini'))});
 operations=[];portal.sql.exec("UPDATE portal_key_accounts SET access='read_only'");r=await portalManualAssignment(preq(),pEnv);assert.equal(r.status,403);assert.equal(operations.length,0);
 portal.sql.exec("UPDATE portal_key_accounts SET access='none'");r=await portalManualAssignment(preq(),pEnv);assert.equal(r.status,403);assert.equal(operations.length,0);
 portal.sql.exec("UPDATE portal_key_accounts SET access='full'");r=await portalManualAssignment(preq(),pEnv);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).canonical_agent,'Gemini');
 const batchReq=origin=>new Request(origin+'/api/manual-assignment?run='+run,{method:'POST',headers:{origin,'content-type':'application/json',cookie:'__Host-pidailey_workflow='+cookie},body:JSON.stringify(batchChoice(batchRows))});
 operations=[];r=await consoleManualAssignment(batchReq('https://console.example.test'),env,actor,batchChoice(batchRows),async()=>true);assert.equal(r.status,200);assert.equal((await r.json()).changes.length,3);assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);
 operations=[];portal.sql.exec("UPDATE portal_key_accounts SET access='read_only'");r=await portalManualAssignment(batchReq(pEnv.WORKFLOW_ORIGIN),pEnv);assert.equal(r.status,403);assert.deepEqual(operations,[]);
 operations=[];portal.sql.exec("UPDATE portal_key_accounts SET access='full'");r=await portalManualAssignment(batchReq(pEnv.WORKFLOW_ORIGIN),pEnv);assert.equal(r.status,200,await r.clone().text());assert.deepEqual((await r.json()).changes,batchRows.map(c=>({assignment_id:c.assignment_id,canonical_agent:c.agent_id})));assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);
 operations=[];db.sql.prepare("UPDATE monitor_permissions SET mode='read_only' WHERE profile=?").run(registration.profile);r=await portalManualAssignment(preq(),pEnv);assert.equal(r.status,403);assert.deepEqual(operations,[]);
 db.sql.prepare("UPDATE monitor_permissions SET mode='full' WHERE profile=?").run(registration.profile);
 db.sql.prepare('UPDATE drive_access_keys SET created=? WHERE profile=?').run('rotated-generation',registration.profile);r=await portalManualAssignment(preq(),pEnv);assert.equal(r.status,401);assert.deepEqual(operations,[]);

}finally{globalThis.fetch=oldFetch}
// A subsequent observed exact committed head can clear and switch two existing
// signed manual assignments in one transaction, while preserving other rows.
stateText=firstBatchText;head=newHead;newHead='c'.repeat(40);
identity.nameWithOwner='pidailey/workflow';
const secondState=JSON.parse(stateText),freshStamp=new Date().toISOString();
for(const [id,value] of [['workflow',{runs:[{...secondState,artifacts:JSON.parse(artsText).artifacts}],eventEpochs:{[run]:1}}],['github_observation',{sha:head,observedAt:freshStamp,source:'action',runs:[{run,revision:2}]}],['github_action_observation',{head,observedAt:freshStamp,sequence:2}]])db.sql.prepare('UPDATE workspace SET payload=?,updated=? WHERE id=?').run(JSON.stringify(value),freshStamp,id);
const secondSource=await readLivePlanSource(db,run),secondReview=await manualSourceReview(secondSource);
const secondChanges=[{assignment_id:ids[0],agent_id:null},{assignment_id:ids[1],agent_id:null}];
statusText=['- Revision: 2','| '+ids[0]+' | Gemini | Pending |','| '+ids[1]+' | ChatGPT | Pending |','| '+ids[2]+' | Unassigned | Pending |',''].join('\n');

operations=[];r=await batch({changes:secondChanges,expected_source_revision:2,expected_source_review:secondReview,confirmed:true});assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).source_revision,3);assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);
const second=JSON.parse(written);assert.equal(second.revision,3);assert.equal(second.manual_assignments[ids[0]],null);assert.equal(second.manual_assignments[ids[1]],null);assert.deepEqual(second.assignment_log.slice(-2).map(x=>[x.from,x.to]),[['Gemini',null],['ChatGPT',null]]);assert.equal(second.revision_log.length,3);
assert.equal(writtenStatus,['- Revision: 3','| '+ids[0]+' | Unassigned | Pending |','| '+ids[1]+' | Unassigned | Pending |','| '+ids[2]+' | Unassigned | Pending |',''].join('\n'));
const records=spawnSync('python3',['-c',`import sys,json
sys.path.insert(0,'../scripts')
import assignment_policy as a
s=json.load(sys.stdin)
roster=['Gemini','ChatGPT','Claude','Muse/Subhajit']
assert a.assignment_record(s,'01-research',roster) is None
assert a.assignment_record(s,'02-storyboard',roster) is None
`],{input:written,encoding:'utf8',cwd:new URL('../',import.meta.url)});assert.equal(records.status,0,records.stderr);

console.log('PASS: exact manual canonical GitHub source+branch CAS+readback, Python journal float parity, no-op, source/role/credential/repo conflicts, no provider proof, actual Console/Portal gateway Full/Read-only/None');

// V7 canonical manual assignment remains explicit and immutable; fixed roles only.
const shortIds=['01-reference','02-voiceover','03-production','04-upload'];
const shortState={run,topic:'',format:'short',version:7,intake:{version:2,topic_confirmed:false,direction_authorized:'Synthetic direction approved',source_kind:'reference'},creative:{mode:'reference'},short_review:{},revision:1,steps:Object.fromEntries(shortIds.map(id=>[id,{state:'pending'}])),approvals:{topic:'pending',storyline:'pending',render:'pending',final:'pending'},manual_assignments:Object.fromEntries(shortIds.map(id=>[id,null])),assignment_log:[]};
const shortRaw=spawnSync('python3',['-c',`import sys,json,hashlib
s=json.load(sys.stdin);a={'artifacts':[]}
def d(v):return hashlib.sha256(json.dumps(v,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
s['revision_log']=[{'revision':1,'action':'init','at':'2026-01-01T00:00:00+00:00','state_sha256':d(s),'artifacts_sha256':d(a)}]
print(json.dumps([json.dumps(s)+'\\n',json.dumps(a)+'\\n']))`],{input:JSON.stringify(shortState),encoding:'utf8'});
assert.equal(shortRaw.status,0,shortRaw.stderr);[stateText,artsText]=JSON.parse(shortRaw.stdout);statusText=null;head='d'.repeat(40);newHead='e'.repeat(40);
const ss=new Date().toISOString();for(const [id,value] of [['workflow',{runs:[{...JSON.parse(stateText),artifacts:[]}],eventEpochs:{[run]:2}}],['github_observation',{sha:head,observedAt:ss,source:'action',runs:[{run,revision:1}]}],['github_action_observation',{head,observedAt:ss,sequence:3}]])db.sql.prepare('UPDATE workspace SET payload=?,updated=? WHERE id=?').run(JSON.stringify(value),ss,id);
db.sql.prepare('UPDATE run_lifecycle SET generation=2 WHERE run=?').run(run);
const shortSource=await readLivePlanSource(db,run),shortReview=await manualSourceReview(shortSource);
const sc={assignment_id:'02-voiceover',agent_id:'ChatGPT',expected_source_revision:1,expected_source_review:shortReview,confirmed:true};
operations=[];r=await canonicalManualAssign(env,run,sc,auth,fake);assert.equal(r.status,409);assert.deepEqual(operations,[]);
operations=[];r=await canonicalManualAssign(env,run,{...sc,agent_id:'Gemini'},auth,fake);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).execution_authorized,false);assert.equal(JSON.parse(written).manual_assignments['02-voiceover'].agent,'Gemini');assert.equal(JSON.parse(written).steps['02-voiceover'].state,'pending');assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);
console.log('PASS exact V7 canonical manual CAS rejects wrong fixed agent, preserves pending state/no execution authority');
let epoch=3;
for(const f of [{version:8,format:'video',route:'topic',ids:['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload'],agent:'Gemini'},{version:8,format:'video',route:'reference',ids:shortIds,agent:'ChatGPT'},{version:9,format:'clip',ids:['01-autoclip','02-upload'],agent:'Muse'}]){
 const topic=f.route==='reference'?'':'Fixture topic',raw={run,topic,format:f.format,version:f.version,...(f.route?{route:f.route}:{}),intake:{version:2,topic_confirmed:!!topic,direction_authorized:'Synthetic owner direction',source_kind:f.version===9?'topic':f.route},...(f.version===8?{creative:f.route==='reference'?{mode:'reference'}:{mode:'default',presets:{style:'style-1234567890abcdef',motion:'motion-1234567890abcdef'},captionPreset:'brand',palette:['#112233','#FFFFFF'],caption:null,beatSeconds:1,zoom:0,pan:[0,0],transitions:{},composition:{}}}:{}),format_review:{},revision:1,steps:Object.fromEntries(f.ids.map(id=>[id,{state:'pending'}])),approvals:{topic:'pending',final:'pending',...(f.version===8?{storyline:'pending',render:'pending'}:{})},manual_assignments:Object.fromEntries(f.ids.map(id=>[id,null])),assignment_log:[]};
 const p=spawnSync('python3',['-c',`import sys,json,hashlib\ns=json.load(sys.stdin);a={'artifacts':[]}\ndef d(v):return hashlib.sha256(json.dumps(v,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()\ns['revision_log']=[{'revision':1,'action':'init','at':'2026-01-01T00:00:00+00:00','state_sha256':d(s),'artifacts_sha256':d(a)}]\nprint(json.dumps([json.dumps(s)+'\\n',json.dumps(a)+'\\n']))`],{input:JSON.stringify(raw),encoding:'utf8'});assert.equal(p.status,0,p.stderr);[stateText,artsText]=JSON.parse(p.stdout);head=String(epoch).repeat(40);newHead=String(epoch+1).repeat(40);
 const ss=new Date().toISOString();for(const [id,value] of [['workflow',{runs:[{...JSON.parse(stateText),artifacts:[]}],eventEpochs:{[run]:epoch}}],['github_observation',{sha:head,observedAt:ss,source:'action',runs:[{run,revision:1}]}],['github_action_observation',{head,observedAt:ss,sequence:epoch}]])db.sql.prepare('UPDATE workspace SET payload=?,updated=? WHERE id=?').run(JSON.stringify(value),ss,id);db.sql.prepare('UPDATE run_lifecycle SET generation=? WHERE run=?').run(epoch++,run);
 const s=await readLivePlanSource(db,run),review=await manualSourceReview(s),ch={assignment_id:f.ids[0],agent_id:'Claude',expected_source_revision:1,expected_source_review:review,confirmed:true};operations=[];r=await canonicalManualAssign(env,run,ch,auth,fake);assert.equal(r.status,409);assert.deepEqual(operations,[]);
 operations=[];r=await canonicalManualAssign(env,run,{...ch,agent_id:f.agent},auth,fake);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).execution_authorized,false);assert.equal(JSON.parse(written).manual_assignments[f.ids[0]].agent,f.agent);assert.equal(JSON.parse(written).steps[f.ids[0]].state,'pending');assert.deepEqual(operations,['ManualAssignmentSource','ManualAssignmentCommit','ManualAssignmentVerify']);
}console.log('PASS V8 topic/reference and V9 exact canonical manual CAS fixed agents; no execution authority');
