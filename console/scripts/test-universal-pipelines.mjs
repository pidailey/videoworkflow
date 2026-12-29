import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pipelineTransition,universalPipelines} from '../worker/universal-pipelines.js';
import catalog from '../worker/pipeline-catalog.js';
import {keyPortalSchema,driveFixture,portalSessionFixture} from './key-auth-fixture.mjs';
const safe=['create','complete','approve'],rev=s=>s?.revision??0;
const payload=(s,action,fields)=>({action,confirmed:true,expected_revision:rev(s),...(safe.includes(action)?{public_safe:true}:{}),...fields});
const create=(p='research')=>payload(null,'create',{objective:'Public demo',inputs:Object.fromEntries(catalog.pipelines.find(x=>x.id===p).inputFields.filter(f=>f.required).map(f=>[f.id,f.type==='url'?'https://example.com':'Public input'])),quote:'Owner confirmed'});
// Retired IDs cannot create, assign, or redirect even if historical state survives.
const retired=['knowledge','business-intelligence','social-media','seo','localization','productivity'];
assert.equal(catalog.pipelines.length,15);assert(catalog.pipelines.some(d=>d.id==='e-commerce'));
for(const id of retired){
 assert(!catalog.pipelines.some(d=>d.id===id));
 await assert.rejects(()=>pipelineTransition(null,id,'retired',create()),e=>e.status===404);
 await assert.rejects(()=>pipelineTransition({pipeline:id,run:'retired',revision:1},id,'retired',payload({revision:1},'assign',{changes:[{step:'demo',agent:'Muse'}]})),e=>e.status===404);
 for(const [method,body,status] of [['GET',null,404],['POST',payload({revision:1},'assign',{changes:[{step:'demo',agent:'Muse'}]}),404],['POST',create(),403]]){
  const q=await universalPipelines({},'/api/pipelines/'+id+'/retired',method,body,{recheck:async()=>true},async()=>{assert.fail('Retired request must not contact provider')});assert.equal(q.status,status);
 }
}
// Opaque incarnation is trusted server metadata, not a browser field.
const creationMarker='0123456789abcdef'.repeat(2),otherMarker='fedcba9876543210'.repeat(2);
assert(!Object.hasOwn((await pipelineTransition(null,'research','legacy-incarnation',create())).state,'creation_instance'));
let marked=(await pipelineTransition(null,'research','marked-incarnation',create(),creationMarker)).state;
assert.equal(marked.creation_instance,creationMarker);
const markedStep=marked.definition.stages.find(s=>!s.dependsOn.length);
for(const invalid of ['', 'a'.repeat(31),'a'.repeat(33),'A'.repeat(32),'g'.repeat(32),'a'.repeat(32)+'\n',7,{},[],true]){
 await assert.rejects(()=>pipelineTransition(null,'research','bad-incarnation',create(),invalid));
}
await assert.rejects(()=>pipelineTransition(null,'research','spoof-incarnation',{...create(),creation_instance:creationMarker},otherMarker));
await assert.rejects(()=>pipelineTransition(marked,'research','marked-incarnation',payload(marked,'assign',{changes:[{step:markedStep.id,agent:'Muse'}]}),otherMarker));
await assert.rejects(()=>pipelineTransition(marked,'research','marked-incarnation',payload(marked,'assign',{changes:[{step:markedStep.id,agent:'Muse'}],creation_instance:otherMarker})));
const markedAction=async(action,fields)=>{const q=await pipelineTransition(marked,'research','marked-incarnation',payload(marked,action,fields));marked=q.state;assert.equal(marked.creation_instance,creationMarker);return q};
await markedAction('assign',{changes:[{step:markedStep.id,agent:'Muse'}]});assert((await markedAction('assign',{changes:[{step:markedStep.id,agent:'Muse'}]})).unchanged);
if(markedStep.approvalRequired)await markedAction('approve',{step:markedStep.id,quote:'Approved'});
await markedAction('claim',{step:markedStep.id,agent:'Muse'});await markedAction('release',{step:markedStep.id,agent:'Muse'});
if(markedStep.approvalRequired)await markedAction('approve',{step:markedStep.id,quote:'Reapproved'});
await markedAction('claim',{step:markedStep.id,agent:'Muse'});await markedAction('complete',{step:markedStep.id,agent:'Muse',report:'Public synthetic evidence'});
assert(marked.events.every(e=>!Object.hasOwn(e,'creation_instance')));
for(const reserved of ['constructor','prototype','__proto__'])await assert.rejects(()=>pipelineTransition(null,'research',reserved,create('research')));
for(const d of catalog.pipelines){
 let {state}=await pipelineTransition(null,d.id,'demo',create(d.id));
 const f=async(a,x)=>{const q=await pipelineTransition(state,d.id,'demo',payload(state,a,x));state=q.state;return q};
 await assert.rejects(()=>pipelineTransition(state,d.id,'demo',payload(state,'assign',{changes:[{step:d.stages[0].id,agent:'Other'}]})));
 const changes=d.stages.map(x=>({step:x.id,agent:'ChatGPT'}));await f('assign',{changes});assert.equal(state.revision,2);assert((await f('assign',{changes})).unchanged);
 for(const x of d.stages){if(x.approvalRequired){await assert.rejects(()=>pipelineTransition(state,d.id,'demo',payload(state,'claim',{step:x.id,agent:'ChatGPT'})));await f('approve',{step:x.id,quote:'Explicitly approved'})}await f('claim',{step:x.id,agent:'ChatGPT'});await f('complete',{step:x.id,agent:'ChatGPT',report:'Verified public report'});}
 assert(Object.values(state.steps).every(s=>s.state==='done'));
}
// Legacy assignment remains exact in stored state and historical event.
let muse=(await pipelineTransition(null,'research','muse',create())).state;
const museStep=muse.definition.stages[0].id;
muse=(await pipelineTransition(muse,'research','muse',payload(muse,'assign',{changes:[{step:museStep,agent:'Muse'}]}))).state;
assert.equal(muse.steps[museStep].agent,'Muse');
muse.steps[museStep].agent='Muse/Subhajit';muse.events[1].changes[0].agent='Muse/Subhajit';
if(muse.definition.stages[0].approvalRequired)muse=(await pipelineTransition(muse,'research','muse',payload(muse,'approve',{step:museStep,quote:'Approved'}))).state;
muse=(await pipelineTransition(muse,'research','muse',payload(muse,'claim',{step:museStep,agent:'Muse'}))).state;
assert.equal(muse.steps[museStep].agent,'Muse/Subhajit');assert.equal(muse.events.at(-1).agent,'Muse');
muse=(await pipelineTransition(muse,'research','muse',payload(muse,'release',{step:museStep,agent:'Muse'}))).state;
assert.equal(muse.events.at(-1).agent,'Muse');
assert((await pipelineTransition(muse,'research','muse',payload(muse,'assign',{changes:[{step:museStep,agent:'Muse'}]}))).unchanged);
const custom={id:'custom-test',label:'Test',description:'Custom flow',objectiveLabel:'Goal',stages:[{id:'one',label:'One',role:'Reviewer',deliverable:'Report',dependsOn:[],approvalRequired:true}],metrics:[],inputFields:[]};
let result=await pipelineTransition(null,'builder','demo',payload(null,'create',{objective:'Public objective',inputs:{},quote:'Owner approval',definition:custom}));assert.equal(result.state.definition.id,'custom-test');
await assert.rejects(()=>pipelineTransition(null,'research','demo',{...create(),definition:custom}));
await assert.rejects(()=>pipelineTransition(null,'research','demo',{...create(),public_safe:false}));
// GraphQL mock with exact-head transaction and immutable blob reads.
const sha=(s)=>createHash('sha1').update(s).digest('hex');
const blob=t=>t===undefined?null:{oid:sha('blob '+Buffer.byteLength(t)+'\0'+t),text:t,byteSize:Buffer.byteLength(t),isBinary:false,isTruncated:false};
const repo={nameWithOwner:'pidailey/videoworkflow',databaseId:1510420184,owner:{databaseId:316597086}};
let h='a'.repeat(40),files={},commits=[],count=0,conflict=false,evidenceBatches=[],failCommitResponse=false,failVerify=false,onCommitted=null,reportMode=33188;
const parsePath=x=>x.slice(x.indexOf(':')+1);
const responder=async(_url,req)=>{const {operationName:o,query,variables:v}=JSON.parse(req.body);assert.equal((query.match(/\{/g)||[]).length,(query.match(/\}/g)||[]).length);
 let r={...repo};if(o==='PipelineHead')r.ref={target:{oid:h}};
 else if(o==='PipelineList'){let domains={};for(const f of Object.keys(files)){const [,p,run]=f.split('/');if(p&&run)(domains[p]??=new Set()).add(run)}r.root={entries:Object.entries(domains).map(([name,rs])=>({name,type:'tree',mode:16384,object:{entries:[...rs].map(name=>({name,type:'tree',mode:16384}))}}))}}
 else if(o==='PipelineDetail'){
  const root=parsePath(v.tree)+'/',paths=Object.keys(files).filter(p=>p.startsWith(root));
  const state=blob(files[parsePath(v.state)]);r.state=state;
  const entries=paths.filter(p=>!p.slice(root.length).includes('/')).map(p=>({name:p.slice(root.length),type:'blob',mode:33188,object:{oid:blob(files[p]).oid}}));
  const reports=paths.filter(p=>p.startsWith(root+'reports/')).map(p=>({name:p.slice((root+'reports/').length),type:'blob',mode:reportMode,object:{oid:blob(files[p]).oid}}));
  if(reports.length)entries.push({name:'reports',type:'tree',mode:16384,object:{oid:'d'.repeat(40),entries:reports}});
  r.runTree=paths.length?{entries}:null
 }
 else if(o==='PipelineEvidence'){evidenceBatches.push(Object.values(v).length);for(const [i,x] of Object.values(v).entries())r['r'+i]=blob(files[parsePath(x)])}
 else if(o==='PipelineCommit'){if(conflict)return Response.json({errors:[{type:'STALE_DATA'}]});const input=v.input;if(input.expectedHeadOid!==h)return Response.json({errors:[{type:'STALE_DATA'}]});assert.equal(input.branch.repositoryNameWithOwner,repo.nameWithOwner);assert(input.fileChanges.additions.every(a=>a.path.startsWith('pipeline-runs/')));let parent=h;for(const a of input.fileChanges.additions)files[a.path]=Buffer.from(a.contents,'base64').toString();h=sha('commit-'+(++count));commits.push({h,parent});if(onCommitted)onCommitted();if(failCommitResponse)throw Error('synthetic response loss');return Response.json({data:{createCommitOnBranch:{commit:{oid:h,parents:{nodes:[{oid:parent}]}}}}})}
 else if(o==='PipelineVerify'){r.state=blob(files[parsePath(v.state)]);r.report=blob(files[parsePath(v.report)]);r.commit={oid:failVerify?'f'.repeat(40):h,parents:{nodes:[{oid:commits.at(-1).parent}]}}}
 else throw Error(o);
 return Response.json({data:{repository:r}})
};
const {DatabaseSync:LedgerDatabase}=await import('node:sqlite');
const ledgerRaw=new LedgerDatabase(':memory:');keyPortalSchema(ledgerRaw);
const env={GITHUB_TOKEN:'github_pat_'+'x'.repeat(40),WORKFLOW_DB:dbAdapter(ledgerRaw)},full={recheck:async()=>true,creation:async()=>({kind:'console_master',accountId:null,actorRef:null})},read={recheck:async write=>!write},none={recheck:async()=>false};
let call=async(path,method='GET',body=null,auth=full)=>universalPipelines(env,path,method,body,auth,responder);
const a='/api/pipelines/research/demo',b='/api/pipelines/software/demo';assert.equal((await call(a,'POST',create(),read)).status,403);assert.equal((await call('/api/pipelines','GET',null,none)).status,403);assert.equal(count,0);
// Creation/deletion is no longer admitted by the generic transition gateway.
// test-run-lifecycle.mjs exercises the replacement interactive owner lifecycle.
// Seed historical canonical content using the pure transition for these independent
// assignment/report/ACL regressions; fixture setup is not authority to create.
assert.equal((await call(a,'POST',create())).status,403);
assert.equal((await call(b,'POST',create('software'))).status,403);
assert.equal((await call(a,'POST',{action:'delete'})).status,403);assert.equal(count,0);
async function seed(p,r='demo'){
 const state=(await pipelineTransition(null,p,r,create(p))).state;
 files['pipeline-runs/'+p+'/'+r+'/state.json']=JSON.stringify(state);return state;
}
let state=await seed('research'),rs;await seed('software');
let first=state.definition.stages[0].id;rs=await call(a,'POST',payload(state,'assign',{changes:state.definition.stages.map(d=>({step:d.id,agent:'ChatGPT'}))}));assert.equal(rs.status,200);state=(await rs.json()).state;assert.equal(count,1);
let prior=count;assert.equal((await call(a,'POST',payload(state,'assign',{changes:[{step:first,agent:'ChatGPT'}]}))).status,200);assert.equal(count,prior);
conflict=true;assert.equal((await call(a,'POST',payload(state,'assign',{changes:[{step:first,agent:'Gemini'}]}))).status,409);assert.equal(count,prior);conflict=false;
if(state.definition.stages[0].approvalRequired){rs=await call(a,'POST',payload(state,'approve',{step:first,quote:'Approved'}));assert.equal(rs.status,200);state=(await rs.json()).state}
rs=await call(a,'POST',payload(state,'claim',{step:first,agent:'ChatGPT'}));assert.equal(rs.status,200);state=(await rs.json()).state;
const claimed=state;
let rec=await (await call(a+'/recovery')).json();assert.deepEqual(rec.data.releasable,[{step:first,agent:'ChatGPT'}]);
assert.equal((await call(a,'POST',payload(state,'release',{step:first,agent:'Gemini'}))).status,409);
assert.equal((await call(a,'POST',payload(state,'release',{step:first,agent:'ChatGPT'}),read)).status,403);
rs=await call(a,'POST',payload(state,'release',{step:first,agent:'ChatGPT'}));assert.equal(rs.status,200);state=(await rs.json()).state;
assert.equal(state.steps[first].state,'pending');assert.equal(state.approvals[first],undefined);assert.equal(state.events.at(-1).action,'release');assert.equal(state.revision,claimed.revision+1);
assert.equal((await call(a,'POST',payload(claimed,'release',{step:first,agent:'ChatGPT'}))).status,409);
if(state.definition.stages[0].approvalRequired){assert.equal((await call(a,'POST',payload(state,'claim',{step:first,agent:'ChatGPT'}))).status,409);rs=await call(a,'POST',payload(state,'approve',{step:first,quote:'Approved again'}));state=(await rs.json()).state}
rs=await call(a,'POST',payload(state,'claim',{step:first,agent:'ChatGPT'}));assert.equal(rs.status,200);state=(await rs.json()).state;
rs=await call(a,'POST',payload(state,'complete',{step:first,agent:'ChatGPT',report:'Public report'}));assert.equal(rs.status,200);state=(await rs.json()).state;assert.equal(state.steps[first].state,'done');
for(const view of ['agents','recovery','quality','handoffs','review','analytics','reports']){
 const rr=await call(a+'/'+view,'GET',null,read);assert.equal(rr.status,200);const v=await rr.json();assert.equal(v.pipeline,'research');assert.equal(v.run,'demo');assert.equal(v.revision,state.revision);assert.equal(v.view,view);assert.equal(v.source_head,h);
 assert.equal((await call(a+'/'+view,'GET',null,none)).status,403);assert.equal((await call(a+'/'+view,'POST',payload(state,'release',{step:first,agent:'ChatGPT'}))).status,404);
 if(view==='quality'){assert.deepEqual(v.data.reports,[{step:first,sha256:state.steps[first].report_sha256,verified:true}]);assert.equal(v.data.criteria.length,state.definition.stages.length);assert.equal(v.data.criteria[0].deliverable,state.definition.stages[0].deliverable)}
 if(view==='handoffs')assert.deepEqual(v.data.events,state.events.filter(e=>['claim','complete','release'].includes(e.action)));
 if(view==='analytics'){assert.equal(v.data.done,1);assert.equal(v.data.events.release,1);assert.equal(v.data.revision,state.revision)}
 if(view==='agents')assert.equal(v.data.agents.find(x=>x.agent==='ChatGPT').done,1);
 if(view==='review')assert.deepEqual(v.data.events,state.events);
}
let report=await (await call(a+'/reports/'+first)).json();assert.equal(report.report,'Public report');assert.equal(report.sha256,state.steps[first].report_sha256);
assert.equal((await call(b+'/reports/'+first)).status,404);assert.equal((await call(a+'/reports/'+first,'GET',null,none)).status,403);
assert.equal((await call(a,'POST',payload(state,'release',{step:first,agent:'ChatGPT'}))).status,409);
assert.equal((await call(a+'/unknown')).status,404);
repo.nameWithOwner='pidailey/workflow';assert.equal((await call(a+'/quality')).status,200);
 const list=await (await call('/api/pipelines')).json();assert.deepEqual(list.runs,[{pipeline:'research',run:'demo',creator:null},{pipeline:'software',run:'demo',creator:null}]);
// Shape-valid but journal-inconsistent canonical state must not enable live
// approval/claim/complete, even if CI hasn't replayed the repository yet.
const canonicalPath='pipeline-runs/research/demo/state.json',original=files[canonicalPath];
// Real read validation of the optional public field. Existing unrelated
// top-level identity fields remain rejected and malformed markers fail closed.
const markerPath='pipeline-runs/research/marker-read/state.json',markURL='/api/pipelines/research/marker-read';
const markerState=(await pipelineTransition(null,'research','marker-read',create(),creationMarker)).state;
files[markerPath]=JSON.stringify(markerState);
assert.equal((await call(markURL)).status,200);
assert.equal((await (await call(markURL)).json()).state.creation_instance,creationMarker);
for(const invalid of [null,'a'.repeat(31),'A'.repeat(32),'g'.repeat(32),{},7]){
 files[markerPath]=JSON.stringify({...markerState,creation_instance:invalid});
 assert.equal((await call(markURL)).status,503);
}
files[markerPath]=JSON.stringify({...markerState,creator_email:'synthetic@example.invalid'});
assert.equal((await call(markURL)).status,503);
files[markerPath]=JSON.stringify(markerState);
let beforeMarkerWrites=count;
assert.equal((await call(markURL,'POST',payload(markerState,'assign',{changes:[{step:markerState.definition.stages[0].id,agent:'Muse'}],creation_instance:otherMarker}))).status,400);
assert.equal(count,beforeMarkerWrites);
const markResponse=await call(markURL,'POST',payload(markerState,'assign',{changes:[{step:markerState.definition.stages[0].id,agent:'Muse'}]}));
assert.equal(markResponse.status,200);assert.equal((await markResponse.json()).state.creation_instance,creationMarker);
delete files[markerPath];
const forged=JSON.parse(original);forged.events[forged.events.length-1]={revision:forged.revision,action:'create',quote:'forged event'};
files[canonicalPath]=JSON.stringify(forged);assert.equal((await call(a)).status,503);assert.equal((await call(a+'/quality')).status,503);
assert.equal((await call(a,'POST',payload(state,'assign',{changes:[{step:first,agent:'Gemini'}]}))).status,503);
assert.equal((await call(b)).status,200);
const forgedProgress=JSON.parse(original);forgedProgress.steps[first]={state:'claimed',agent:'ChatGPT'};files[canonicalPath]=JSON.stringify(forgedProgress);assert.equal((await call(a)).status,503);
files[canonicalPath]=original;
// Exact inventory matches the CI replay, including report evidence modes,
// no premature/unknown paths, and nonempty report content.
const reportPath='pipeline-runs/research/demo/reports/'+first+'.md';
const evidence=files[reportPath],extra='pipeline-runs/research/demo/reports/unexpected.md',companion='pipeline-runs/research/demo/extra.txt';
for(const p of [extra,companion]){files[p]='Unexpected fixture';assert.equal((await call(a+'/quality')).status,503);delete files[p]}
delete files[reportPath];assert.equal((await call(a+'/quality')).status,503);files[reportPath]=evidence;
reportMode=33261;assert.equal((await call(a+'/quality')).status,503);reportMode=33188;
const blank=JSON.parse(original),blankDigest=createHash('sha256').update(' ').digest('hex');
blank.steps[first].report_sha256=blankDigest;blank.events.find(e=>e.action==='complete'&&e.step===first).report_sha256=blankDigest;
files[canonicalPath]=JSON.stringify(blank);files[reportPath]=' ';assert.equal((await call(a+'/quality')).status,409);
files[canonicalPath]=original;files[reportPath]=evidence;
assert.equal((await call(a+'/quality')).status,200);
files['pipeline-runs/research/demo/reports/'+first+'.md']='tampered';assert.equal((await call(a)).status,409);for(const view of ['quality','review','handoffs','analytics','reports/'+first])assert.equal((await call(a+'/'+view)).status,409);assert.equal((await call(b)).status,200);
// Maximal legal report set: all reports contain escape-heavy valid UTF-8
// bytes, so an unchunked JSON response would exceed the 2 MB guard.
const hugeDef={...custom,id:'custom-max',stages:Array.from({length:24},(_,i)=>({...custom.stages[0],id:'stage-'+i}))};
const hugeReport='\u0001'.repeat(65534)+'ok';
let huge=(await pipelineTransition(null,'builder','max',payload(null,'create',{objective:'Maximum report fixture',inputs:{},quote:'Confirmed',definition:hugeDef}))).state;
for(const d of hugeDef.stages){
 for(const [action,fields] of [['assign',{changes:[{step:d.id,agent:'ChatGPT'}]}],['approve',{step:d.id,quote:'Approved'}],['claim',{step:d.id,agent:'ChatGPT'}],['complete',{step:d.id,agent:'ChatGPT',report:hugeReport}]]){
  const q=await pipelineTransition(huge,'builder','max',payload(huge,action,fields));huge=q.state;
  if(q.report)files['pipeline-runs/builder/max/'+q.report.path]=q.report.text;
 }
}
files['pipeline-runs/builder/max/state.json']=JSON.stringify(huge);
evidenceBatches=[];let hv=await call('/api/pipelines/builder/max/quality');assert.equal(hv.status,200);assert.equal((await hv.json()).data.reports.length,24);assert.deepEqual(evidenceBatches,[4,4,4,4,4,4]);
evidenceBatches=[];hv=await call('/api/pipelines/builder/max/reports/stage-23');assert.equal(hv.status,200);assert.equal((await hv.json()).report,hugeReport);assert.deepEqual(evidenceBatches,[4,4,4,4,4,4]);
files['pipeline-runs/builder/max/reports/stage-23.md']='tampered';assert.equal((await call('/api/pipelines/builder/max/quality')).status,409);
for(const [e,actor] of [[env,{recheck:async()=>true}],[{...env,WORKFLOW_DB:undefined},full],[env,full]]){
 const n=count;assert.equal((await universalPipelines(e,'/api/pipelines/research/unattributed','POST',create(),actor,responder)).status,403);assert.equal(count,n);
}
assert.equal((await universalPipelines({...env,WORKFLOW_DB:undefined},b,'GET',null,read,responder)).status,200);
let bState=(await (await call(b)).json()).state;
assert.equal((await universalPipelines({...env,WORKFLOW_DB:undefined},b,'POST',payload(bState,'assign',{changes:[{step:bState.definition.stages[0].id,agent:'Muse'}]}),{recheck:async()=>true},responder)).status,200);
// Unknown publication and failed readback remain tested for the surviving
// mutation gateway. Each consumes the observed commit and must not silently
// retry; creator reservation/immutable receipt cases live in the replacement test.
bState=(await (await call(b)).json()).state;
let bStep=bState.definition.stages[0].id,n=count;
failCommitResponse=true;assert.equal((await call(b,'POST',payload(bState,'assign',{changes:[{step:bStep,agent:'Gemini'}]}))).status,503);failCommitResponse=false;
assert.equal(count,++n);
const published=(await (await call(b)).json()).state;assert.equal(published.steps[bStep].agent,'Gemini');
assert.equal((await call(b,'POST',payload(bState,'assign',{changes:[{step:bStep,agent:'Gemini'}]}))).status,409);
failVerify=true;assert.equal((await call(b,'POST',payload(published,'assign',{changes:[{step:bStep,agent:'ChatGPT'}]}))).status,503);failVerify=false;
assert.equal(count,++n);assert.equal((await (await call(b)).json()).state.steps[bStep].agent,'ChatGPT');
assert.equal((await call('/api/pipelines/research/creator-spoof','POST',{...create(),account_id:'a'.repeat(22)})).status,403);
assert.equal(ledgerRaw.prepare('SELECT COUNT(*) n FROM run_ownership').get().n,0);
assert.equal(ledgerRaw.prepare('SELECT COUNT(*) n FROM portal_run_creators').get().n,0);
console.log('Generic lifecycle blocked; historical reads/writes and unknown mutation/readback outcomes: pass');
console.log('15 catalog pipelines, custom builder, ACL, single CAS, no-op/conflict, report hash and isolation: pass');
// Real named RPC and Portal HTTP auth gate (no live network).
const {DatabaseSync}=await import('node:sqlite');
const {WorkflowSharedRuns}=await import('../worker/workflow-portal.js');
const {default:portalWorker}=await import('../../portal/worker/index.js');
const {default:consoleWorker}=await import('../worker/index.js');
const {readdirSync,readFileSync}=await import('node:fs');
function dbAdapter(raw){return {prepare(sql){const p=raw.prepare(sql);const bind=(...a)=>({first:async()=>p.get(...a)||null,all:async()=>({results:p.all(...a)}),run:async()=>({meta:p.run(...a)})});return{bind,...bind()}},batch:async items=>{raw.exec('BEGIN');try{const r=[];for(const i of items)r.push(await i.run());raw.exec('COMMIT');return r}catch(e){raw.exec('ROLLBACK');throw e}}}}
const raw=new DatabaseSync(':memory:');keyPortalSchema(raw);
const pe={WORKFLOW_ORIGIN:'https://portal.example.test',WORKFLOW_DB:dbAdapter(raw),WORKFLOW_AUTH_SECRET:'b0'.repeat(32)},id='a'.repeat(22),cookie='c'.repeat(43);
const consoleDb=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())consoleDb.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const registration=driveFixture(consoleDb,{profile:'googledrive_pipeline_fixture',email:'fixture@example.test'});
portalSessionFixture(raw,pe,{id,cookie,...registration});
pe.CONSOLE_SHARED=new WorkflowSharedRuns({},{...env,DB:dbAdapter(consoleDb),WORKFLOW_DB:pe.WORKFLOW_DB});
const oldFetch=globalThis.fetch;globalThis.fetch=responder;
try{
 const pReq=(path,method='GET',body=null,origin=pe.WORKFLOW_ORIGIN,authenticated=true)=>portalWorker.fetch(new Request(pe.WORKFLOW_ORIGIN+path,{method,headers:{...(authenticated?{cookie:'__Host-pidailey_workflow='+cookie}:{}),...(method==='POST'?{origin,'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),pe);
 assert.equal((await pReq('/api/pipelines','GET',null,pe.WORKFLOW_ORIGIN,false)).status,401);
 assert.equal((await pReq('/api/pipelines')).status,200);
 let n=count;assert.equal((await pReq('/api/pipelines/education/demo','POST',create('education'),'https://unsafe.example')).status,403);assert.equal(count,n);
 raw.exec("UPDATE portal_key_accounts SET access='read_only'");assert.equal((await pReq('/api/pipelines')).status,200);assert.equal((await pReq('/api/pipelines/education/demo','POST',create('education'))).status,403);assert.equal(count,n);
 raw.exec("UPDATE portal_key_accounts SET access='none'");assert.equal((await pReq('/api/pipelines')).status,403);
 raw.exec("UPDATE portal_key_accounts SET access='full'");assert.equal((await pReq('/api/pipelines/education/demo','POST',create('education'))).status,403);assert.equal(count,n);
 await seed('education');
 const pScoped='/api/pipelines/education/demo';
 assert.equal((await pReq(pScoped+'/analytics')).status,200);
 raw.exec("UPDATE portal_key_accounts SET access='read_only'");
 assert.equal((await pReq(pScoped+'/quality')).status,200);
 assert.equal((await pReq(pScoped,'POST',{action:'release',confirmed:true,expected_revision:1,step:'first',agent:'ChatGPT'})).status,403);
 raw.exec("UPDATE portal_key_accounts SET access='none'");assert.equal((await pReq(pScoped+'/review')).status,403);
 raw.exec("UPDATE portal_key_accounts SET access='full'");

 const ce={...env,DB:dbAdapter(consoleDb),WORKFLOW_DB:pe.WORKFLOW_DB},base='https://console.pidailey.workers.dev';
 const proof=Buffer.alloc(32,7).toString('base64url'),invite=Buffer.alloc(32,8).toString('base64url');
 consoleDb.prepare('INSERT INTO owner_key(id,salt,invite_hash,invite_expires) VALUES(1,?,?,?)').run('synthetic-test-salt',createHash('sha256').update(invite).digest('hex'),Math.floor(Date.now()/1000)+300);
 const cReq=(path,method='GET',body=null,cookie=null,origin=base)=>consoleWorker.fetch(new Request(base+path,{method,headers:{...(cookie?{cookie}:{}),...(method==='POST'?{origin,'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),ce);
 assert.equal((await cReq('/api/pipelines')).status,401);
 let auth=await cReq('/auth/setup','POST',{proof,invite});assert.equal(auth.status,200);let cc=auth.headers.get('set-cookie').split(';')[0];
 assert.equal((await cReq('/api/pipelines','GET',null,cc)).status,200);assert.equal((await cReq('/api/pipelines/audio/demo','POST',create('audio'),cc,'https://bad.example')).status,403);
 assert.equal((await cReq('/api/pipelines/audio/demo','POST',create('audio'),cc)).status,403);
 await seed('audio');
 assert.equal((await cReq('/api/pipelines/audio/demo/handoffs','GET',null,cc)).status,200);
 assert.equal((await cReq('/api/pipelines/audio/demo/analytics')).status,401);
 const id2='b'.repeat(22),cookie2='d'.repeat(43);
 const registration2=driveFixture(consoleDb,{profile:'googledrive_pipeline_other',email:'other@example.test'});
 portalSessionFixture(raw,pe,{id:id2,cookie:cookie2,...registration2});
 const scoped=(token,path,body)=>portalWorker.fetch(new Request(pe.WORKFLOW_ORIGIN+path,{method:'POST',headers:{cookie:'__Host-pidailey_workflow='+token,origin:pe.WORKFLOW_ORIGIN,'content-type':'application/json'},body:JSON.stringify(body)}),pe);
 const lifecyclePath='/api/pipelines/research/creator-race',beforeRace=count;
 const results=await Promise.all([scoped(cookie,lifecyclePath,create()),scoped(cookie2,lifecyclePath,create())]);
 assert.deepEqual(results.map(x=>x.status),[403,403]);assert.equal(count,beforeRace);
 assert.equal(raw.prepare('SELECT COUNT(*) n FROM run_ownership').get().n,0);
 assert.equal(raw.prepare('SELECT COUNT(*) n FROM portal_run_creators').get().n,0);
 // Real key-account role cap, rotated generation, and late authorization
 // changes during the surviving canonical assignment publication.
 const pending=await seed('research','late-revoke'),late='/api/pipelines/research/late-revoke',lateStep=pending.definition.stages[0].id;
 const choice=payload(pending,'assign',{changes:[{step:lateStep,agent:'Gemini'}]});
 consoleDb.prepare("UPDATE monitor_permissions SET mode='read_only' WHERE profile=?").run(registration2.profile);
 assert.equal((await scoped(cookie2,late,choice)).status,403);assert.equal(count,beforeRace);
 consoleDb.prepare("UPDATE monitor_permissions SET mode='full' WHERE profile=?").run(registration2.profile);
 onCommitted=()=>consoleDb.prepare("UPDATE monitor_permissions SET mode='read_only' WHERE profile=?").run(registration2.profile);
 assert.equal((await scoped(cookie2,late,choice)).status,403);onCommitted=null;
 assert.equal(count,beforeRace+1);assert.equal(JSON.parse(files['pipeline-runs/research/late-revoke/state.json']).steps[lateStep].agent,'Gemini');
 const registered=JSON.parse(files['pipeline-runs/research/late-revoke/state.json']);
 consoleDb.prepare("UPDATE monitor_permissions SET mode='full' WHERE profile=?").run(registration2.profile);
 consoleDb.prepare('UPDATE drive_access_keys SET created=? WHERE profile=?').run('rotated-other-key',registration2.profile);
 assert.equal((await scoped(cookie2,late,payload(registered,'assign',{changes:[{step:lateStep,agent:'Muse'}]}))).status,401);
 assert.equal(count,beforeRace+1);
 // The Console Drive Full path also can assign but never create/delete via
 // the retired generic lifecycle route; role downgrade blocks mutation.
 const driveP={profile:'googledrive_creator_fixture',email:'drive-new@example.test'},driveProof=Buffer.alloc(32,15).toString('base64url');
 driveFixture(consoleDb,{...driveP,proof:driveProof});
 const unlocked=await cReq('/auth/drive-unlock','POST',{email:driveP.email,proof:driveProof});assert.equal(unlocked.status,200);
 const driveCookie=unlocked.headers.get('set-cookie').split(';')[0];
 assert.equal((await cReq('/api/pipelines/research/drive-created','POST',create(),driveCookie)).status,403);
 const dState=await seed('research','drive-existing'),dPath='/api/pipelines/research/drive-existing',dStep=dState.definition.stages[0].id;
 const dWrite=await cReq(dPath,'POST',payload(dState,'assign',{changes:[{step:dStep,agent:'Muse'}]}),driveCookie);assert.equal(dWrite.status,200);
 const dNew=(await dWrite.json()).state;
 assert(!JSON.stringify(dNew).includes(driveP.email));assert(!JSON.stringify(dNew).includes(driveP.profile));
 consoleDb.prepare("UPDATE monitor_permissions SET mode='read_only' WHERE profile=?").run(driveP.profile);
 assert.equal((await cReq(dPath,'POST',payload(dNew,'assign',{changes:[{step:dStep,agent:'Gemini'}]}),driveCookie)).status,403);
 console.log('Two Portal sessions cannot create through generic gateway; actual Drive grant cap, rotated generation, late publication revoke, and Full Drive assignments: pass');
 console.log('Actual Portal RPC and Console master gateway session, Full/Read-only/None, CSRF checks: pass');
}finally{globalThis.fetch=oldFetch}
