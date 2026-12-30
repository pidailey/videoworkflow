import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,cpSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {nativeGenesis,runLifecycle,runHandoff,resumePendingServer,visualQualityRequest} from '../worker/run-lifecycle.js';
import {canonical,parseNative} from '../worker/canonical-manual-assignment.js';
import {universalPipelines,pipelineTransition} from '../worker/universal-pipelines.js';
import catalog from '../worker/pipeline-catalog.js';
const root=new URL('../../',import.meta.url),hash=(s,algorithm='sha1')=>createHash(algorithm).update(s).digest('hex'),blob=t=>t===undefined?null:{oid:hash('blob '+Buffer.byteLength(t)+'\0'+t),text:t,byteSize:Buffer.byteLength(t),isBinary:false,isTruncated:false};
const repo={nameWithOwner:'pidailey/workflow',databaseId:1510420184,owner:{databaseId:316597086}};
let h='a'.repeat(40),files={},commits=new Map(),writes=0,failCommit=false,failVerify=false,revoked=false,graphCalls=[];
const snapshots=new Map();
const readSource=p=>{
 if(p.startsWith('runs/')||p.startsWith('pipeline-runs/'))return undefined;
 try{return readFileSync(new URL(p,root),'utf8')}catch{return undefined}
};
function find(expr){const at=expr.indexOf(':'),head=expr.slice(0,at),path=expr.slice(at+1),state=head===h?files:snapshots.get(head)||{};return [state,path]}
function file(expr){const [state,path]=find(expr);return blob(state[path]??readSource(path))}
function tree(expr){const [state,path]=find(expr),prefix=path+'/',entries=new Map();for(const [key,text] of Object.entries(state))if(key.startsWith(prefix)){const n=key.slice(prefix.length),[name,...rest]=n.split('/');if(rest.length)entries.set(name,{name,type:'tree',mode:16384,object:{oid:hash(prefix+name)}});else entries.set(name,{name,type:'blob',mode:33188,object:{oid:blob(text).oid}})}return entries.size?{oid:hash(path),entries:[...entries.values()]}:null}
const fetcher=async(url,req)=>{
 // The provider is deliberately unavailable; canonical outcome must remain
 // committed but drive_pending must be reported truthfully.
 if(url!=='https://api.github.com/graphql')throw Error('offline provider');
 const {operationName:o,variables:v}=JSON.parse(req.body);graphCalls.push(o);let r={...repo};
 if(o==='LifecycleHead')r.ref={target:{oid:h}};
 else if(o==='LifecycleList'){
  r.nativeRoot=tree(v.native);r.genericRoot=tree(v.generic);
  for(const e of r.genericRoot?.entries||[])if(e.type==='tree')e.object=tree(v.generic+'/'+e.name)
 }
 else if(o==='LifecycleTree')r.item=tree(v.path);
 else if(o==='LifecycleFile')r.item=file(v.path);
 else if(o==='LifecycleDetail'){r.tree=tree(v.tree);r.state=file(v.state);if(v.arts)r.arts=file(v.arts)}
 else if(o==='LifecycleDetails'){for(const [k,expr] of Object.entries(v))r[k]=k.endsWith('tree')?tree(expr):file(expr)}
 else if(o==='LifecycleVerify')r.commit={oid:failVerify?'f'.repeat(40):v.commit,parents:{nodes:[{oid:commits.get(v.commit)}]}};
 else if(o==='PipelineEvidence')for(const [i,x] of Object.values(v).entries())r['r'+i]=file(x);
 else if(o==='LifecycleCommit'){
  const input=v.input;if(input.expectedHeadOid!==h)return Response.json({errors:[{type:'STALE_DATA'}]});
  let old=h; snapshots.set(h,{...files});for(const a of input.fileChanges.additions||[])files[a.path]=Buffer.from(a.contents,'base64').toString();for(const d of input.fileChanges.deletions||[])delete files[d.path];h=hash('commit-'+ ++writes);commits.set(h,old);snapshots.set(h,{...files});
  if(failCommit)throw Error('lost response');
  return Response.json({data:{createCommitOnBranch:{commit:{oid:h,parents:{nodes:[{oid:old}]}}}}})
 }else throw Error(o);
 return Response.json({data:{repository:r}})
};
function adapter(raw){return {prepare(sql){const p=raw.prepare(sql);const bind=(...args)=>({first:async()=>p.get(...args)||null,all:async()=>({results:p.all(...args)}),run:async()=>({meta:p.run(...args)})});return {bind,...bind()}}}}
const accounts=new DatabaseSync(':memory:');accounts.exec('CREATE TABLE drive_profiles(id TEXT,email TEXT,payload TEXT,active INT);CREATE TABLE drive_access_keys(profile TEXT,email TEXT,folder_id TEXT,key_file_id TEXT,created TEXT);CREATE TABLE workspace(id TEXT PRIMARY KEY,payload TEXT,updated TEXT);CREATE TABLE sync_inbox(id TEXT PRIMARY KEY,payload TEXT,status TEXT,created TEXT,updated TEXT,next_attempt TEXT,failure_kind TEXT);');
for(const [id,email,folder] of [['googledrive_a','a@example.test','A'],['googledrive_b','b@example.test','B']]){accounts.prepare('INSERT INTO drive_profiles VALUES(?,?,?,1)').run(id,email,'{}');accounts.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?)').run(id,email,folder,'K','generation-1')}
const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../../portal/migrations/0011_run_ownership.sql',import.meta.url),'utf8'));
const env={GITHUB_TOKEN:'github_pat_'+'x'.repeat(40),DB:adapter(accounts),WORKFLOW_DB:adapter(db)};
const actor=(name='googledrive_a',access='full')=>({actor:async()=>revoked?null:{profile:name,access}});
const call=(body,auth=actor())=>runLifecycle(env,body?'POST':'GET',body,auth,fetcher);
const action=(kind,pipeline,run,revision,fields={})=>({action:kind,pipeline,run,expected_head:h,expected_revision:revision,confirmed:true,public_safe:true,quote:(kind==='create'?'Create':kind==='delete'?'Delete':'Repair Drive')+' '+pipeline+'/'+run,...fields});
const generic=d=>({objective:'Public objective',inputs:Object.fromEntries(d.inputFields.filter(x=>x.required).map(x=>[x.id,x.type==='url'?'https://example.test':'Test']))});
const tmp=mkdtempSync(join(tmpdir(),'run-genesis-'));
try{
 for(const [name,format,extra] of [['short','short',{}],['short-ref','short',{topic:'',reference:'https://youtu.be/ABCDEFGHIJK'}],['video','video',{minutes:12}],['video-ref','video',{reference:'https://www.youtube.com/watch?v=ABCDEFGHIJK'}],['clip','clip',{}],['clip-ref','clip',{topic:'',reference:'https://youtu.be/ABCDEFGHIJK'}]]){
  const body=action('create','video',name,0,{format,topic:'Test topic',brief:'Test brief',...extra});
  const q=await nativeGenesis(env,fetcher,h,body,'a'.repeat(32));
  const fixture=join(tmp,name);mkdirSync(fixture);cpSync(new URL('workflow.json',root),join(fixture,'workflow.json'));cpSync(new URL('codevideo/',root),join(fixture,'codevideo'),{recursive:true});mkdirSync(join(fixture,'runs',name),{recursive:true});
  for(const [path,text] of Object.entries(q.files))writeFileSync(join(fixture,'runs',name,path),text);
  execFileSync('python',['-c','import sys; from scripts.workflow import Run; r=Run(sys.argv[1],sys.argv[2]).load(); assert r.status()==(r.dir/"STATUS.md").read_text()',fixture,name],{cwd:new URL('../../',import.meta.url)});
 }
}finally{rmSync(tmp,{recursive:true,force:true})}
assert.equal((await call(null,actor(null))).status,200);
assert.equal((await (await call(null,actor(null))).json()).available,false);
assert.equal((await call(action('create','research','denied',0,generic(catalog.pipelines.find(x=>x.id==='research'))),actor('googledrive_a','read_only'))).status,403);
assert.equal((await universalPipelines(env,'/api/pipelines/research/denied','POST',{action:'create'},{recheck:async()=>true},fetcher)).status,403);
assert.equal(writes,0);
// Keep website lifecycle slugs consistent with the SDK and native artifact
// resolver: a run named prototype otherwise poisons the whole SDK list.
const invalidRunsBefore=graphCalls.length;
for(const [pipeline,fields] of [['video',{format:'short',topic:'Topic',brief:'Brief'}],['research',generic(catalog.pipelines.find(x=>x.id==='research'))]]){
 assert.equal((await call(action('create',pipeline,'prototype',0,fields))).status,400);
}
assert.equal(graphCalls.length,invalidRunsBefore);assert.equal(writes,0);
// Malformed public intake is a request validation error, not an ambiguous
// provider failure; no canonical or Drive writes are attempted.
assert.equal((await call(action('create','video','bad-topic',0,{format:'short',topic:42,brief:'Brief'}))).status,400);
assert.equal(writes,0);
for(const id of ['knowledge','business-intelligence','social-media','seo','localization','productivity']){
 const before=graphCalls.length;
 for(const [kind,revision,fields] of [['create',0,{objective:'Cannot create',inputs:{}}],['delete',1,{}],['repair-drive',0,{creation_instance:'a'.repeat(32)}]]){
  assert.equal((await call(action(kind,id,'retired',revision,fields))).status,400);
 }
 assert.equal(graphCalls.length,before,'Retired lifecycle requests must not contact GitHub');assert.equal(writes,0);
}
for(const d of catalog.pipelines){
 const b=action('create',d.id,'demo',0,generic(d));assert.equal((await call({...b,quote:'unreviewed'})).status,400);
 const q=await call(b);assert.equal(q.status,200,await q.clone().text());const v=await q.json();assert.equal(v.revision,1);assert.equal(v.drive_pending,true);assert.equal(v.execution_authorized,false);
 graphCalls=[];const snapshot=await (await call(null)).json();assert.equal(graphCalls.filter(x=>x==='LifecycleList').length,1);assert.equal(graphCalls.filter(x=>x==='LifecycleTree').length,0);const run=snapshot.runs.find(x=>x.pipeline===d.id&&x.run==='demo');assert(run.can_delete&&run.creator.id.length===64&&run.drive_pending);assert(snapshot.repairs.some(x=>x.pipeline===d.id&&x.run==='demo'&&x.revision===1));assert(!(await (await call(null,actor('googledrive_b'))).json()).repairs.some(x=>x.pipeline===d.id&&x.run==='demo'));
 assert.equal((await call(action('delete',d.id,'demo',1),actor('googledrive_b'))).status,403);
 assert.equal((await call(action('delete',d.id,'demo',1),actor(null))).status,403);
 const prior=writes;assert.equal((await call({...action('delete',d.id,'demo',1),expected_head:'f'.repeat(40)})).status,409);assert.equal(writes,prior);
 const deletion=await call(action('delete',d.id,'demo',1));assert.equal(deletion.status,200,await deletion.clone().text());
 const deleted=await deletion.json();assert((await (await call(null)).json()).repairs.some(x=>x.pipeline===d.id&&x.run==='demo'&&x.creation_instance===deleted.creation_instance&&x.revision===0));const repair=action('repair-drive',d.id,'demo',0,{creation_instance:deleted.creation_instance});
 assert.equal((await call(repair,actor('googledrive_b'))).status,403);
 const fix=await call(repair);assert.equal(fix.status,200,await fix.clone().text());assert.equal((await fix.json()).drive_pending,true);
 assert(!Object.keys(files).some(p=>p.startsWith('pipeline-runs/'+d.id+'/demo/')));
}
const n=await call(action('create','video','Native_1',0,{format:'short',topic:'Topic',brief:'Public brief'}));assert.equal(n.status,200,await n.clone().text());const native=await (await call(null)).json();assert(native.runs.some(x=>x.run==='Native_1'&&x.can_delete));
assert.equal((await call(action('delete','video','Native_1',1),actor('googledrive_b'))).status,403);
assert.equal((await call(action('delete','video','Native_1',1))).status,200);
// Exact slug reuse before the last published run's removal is observed
// causes revision regression and stale event epochs. Queue native sync but
// never create a second incarnation before its old projection is removed.
const putWorkflow=accounts.prepare("INSERT INTO workspace(id,payload,updated) VALUES('workflow',?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated");
putWorkflow.run(JSON.stringify({runs:[{run:'Native_1',revision:8},{run:'Native_10',revision:4}]}),new Date().toISOString());
const beforeReuse=writes;
const reusedEarly=await call(action('create','video','Native_1',0,{format:'short',topic:'Second topic',brief:'Public brief'}));
assert.equal(reusedEarly.status,409);assert.match((await reusedEarly.json()).error,/Wait for Workflow sync to confirm deletion/);assert.equal(writes,beforeReuse);
assert.equal(accounts.prepare("SELECT COUNT(*) AS n FROM sync_inbox WHERE id LIKE 'native:github:%' AND status='pending'").get().n,1);
const retryEarly=await call(action('create','video','Native_1',0,{format:'short',topic:'Second topic',brief:'Public brief'}));
assert.equal(retryEarly.status,409);assert.equal(accounts.prepare("SELECT COUNT(*) AS n FROM sync_inbox WHERE id LIKE 'native:github:%'").get().n,1);
putWorkflow.run(JSON.stringify({runs:[{run:'Native_10',revision:4}]}),new Date().toISOString());
const reuse=await call(action('create','video','Native_1',0,{format:'short',topic:'Second topic',brief:'Public brief'}));
assert.equal(reuse.status,200,await reuse.clone().text());assert.notEqual((await reuse.json()).creation_instance,(await n.json()).creation_instance);
assert.equal((await call(action('delete','video','Native_1',1))).status,200);
accounts.exec("DELETE FROM workspace WHERE id='workflow'; DELETE FROM sync_inbox");


// Creator identity survives alias/key changes only for the same verified root
// and email. A different root/account cannot become the historical creator.
const def=catalog.pipelines.find(x=>x.id==='research');
const original=await call(action('create','research','alias',0,generic(def)));assert.equal(original.status,200);
const own=(await original.json()).creation_instance;
accounts.exec("UPDATE drive_profiles SET active=0 WHERE id='googledrive_a'");
accounts.prepare("INSERT INTO drive_profiles VALUES(?,?,?,1)").run('googledrive_reconnected','a@example.test','{}');
accounts.prepare("INSERT INTO drive_access_keys VALUES(?,?,?,?,?)").run('googledrive_reconnected','a@example.test','A','rotated-key','generation-2');
const reconnected=actor('googledrive_reconnected');
assert.equal((await (await call(null,reconnected)).json()).runs.find(x=>x.run==='alias').can_delete,true);
accounts.exec("UPDATE drive_access_keys SET folder_id='different-root' WHERE profile='googledrive_reconnected'");
assert.equal((await call(action('delete','research','alias',1),reconnected)).status,403);
accounts.exec("UPDATE drive_access_keys SET folder_id='A' WHERE profile='googledrive_reconnected'");
const rr=await call(action('delete','research','alias',1),reconnected);assert.equal(rr.status,200,await rr.clone().text());
accounts.exec("DELETE FROM drive_access_keys WHERE profile='googledrive_reconnected'; DELETE FROM drive_profiles WHERE id='googledrive_reconnected'; UPDATE drive_profiles SET active=1 WHERE id='googledrive_a'");
// Two owners racing an exact reviewed head: one commit, one stale conflict.
const race=action('create','research','race',0,generic(def)),beforeRace=writes;
const racers=await Promise.all([call(race,actor()),call(race,actor('googledrive_b'))]);
assert.deepEqual(racers.map(r=>r.status).sort(),[200,409]);assert.equal(writes,beforeRace+1);
const winner=racers[0].status===200?actor():actor('googledrive_b'),loser=racers[0].status===200?actor('googledrive_b'):actor();
assert.equal((await call(action('delete','research','race',1),loser)).status,403);
// A claimed stage blocks even the exact creator, with no mutation.
let state=JSON.parse(files['pipeline-runs/research/race/state.json']),step=state.definition.stages[0];
state=(await pipelineTransition(state,'research','race',{action:'assign',expected_revision:state.revision,confirmed:true,changes:[{step:step.id,agent:'ChatGPT'}]})).state;
if(step.approvalRequired)state=(await pipelineTransition(state,'research','race',{action:'approve',expected_revision:state.revision,confirmed:true,public_safe:true,step:step.id,quote:'Reviewed'})).state;
state=(await pipelineTransition(state,'research','race',{action:'claim',expected_revision:state.revision,confirmed:true,step:step.id,agent:'ChatGPT'})).state;
files['pipeline-runs/research/race/state.json']=JSON.stringify(state);
const beforeActive=writes;assert.equal((await call(action('delete','research','race',state.revision),winner)).status,409);assert.equal(writes,beforeActive);
const same=await call(action('create','research','revoke',0,generic(def)),{actor:async()=>null});assert.equal(same.status,403);
assert.equal((await call({...action('create','research','spoof',0,generic(def)),creator_id:'0'.repeat(64)})).status,400);
assert.equal(db.prepare("SELECT COUNT(*) n FROM run_ownership WHERE run IN ('spoof','revoke')").get().n,0);
let rotationChecks=0;const rotateBefore={actor:async()=>{if(++rotationChecks===2)accounts.exec("UPDATE drive_access_keys SET created='generation-3' WHERE profile='googledrive_a'");return {profile:'googledrive_a',access:'full'}}};
const beforeRotation=writes;assert.equal((await call(action('create','research','rotation-race',0,generic(def)),rotateBefore)).status,403);assert.equal(writes,beforeRotation);
accounts.exec("UPDATE drive_access_keys SET created='generation-1' WHERE profile='googledrive_a'");

// Production CLI cannot initialize from actual controller root (no files created).
for(const [script,args] of [['workflow.py',['init','--run','blocked-production-fixture','--format','clip','--topic','Synthetic','--owner-authorized','--quote','Synthetic']],['pipelines.py',['init','--pipeline','research','--run','blocked-production-fixture','--objective','Synthetic','--inputs','{}','--confirmed','--public-safe','--quote','Synthetic']]]){
 assert.throws(()=>execFileSync('python',['scripts/'+script,...args],{cwd:root,stdio:'pipe'}),e=>String(e.stderr).includes('Production run creation is restricted'));
}
// A fresh central run pins its mode before the post-Git actor recheck.
for(const name of ['0018_creator_run_drive.sql','0028_server_run_drive.sql'])accounts.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
env.SERVER_DRIVE_STORAGE_ENABLED='true';
let centralChecks=0;
const revokedAfterGit={actor:async()=>{
 if(++centralChecks===4){
  const owner=db.prepare("SELECT status,creation_instance,creation_commit FROM run_ownership WHERE run='central-revoked'").get();
  assert.equal(owner.status,'verified');
  const pinned=accounts.prepare("SELECT creation_instance,source_head,status FROM server_run_drive WHERE run='central-revoked'").get();
  assert.deepEqual({...pinned},{creation_instance:owner.creation_instance,source_head:owner.creation_commit,status:'pending'});
  return null;
 }
 return {profile:'googledrive_a',access:'full'};
}};
const central=await call(action('create','research','central-revoked',0,generic(def)),revokedAfterGit);
assert.equal(central.status,200,await central.clone().text());
const centralResult=await central.json();
assert.equal(centralResult.drive_pending,true);
assert.equal(centralChecks,4);
const auto={action:'connect-server',pipeline:'research',run:'central-revoked',creation_instance:centralResult.creation_instance,expected_revision:1,expected_head:h};
const beforeAuto=writes;
assert.equal((await call(auto,actor('googledrive_b'))).status,403);
assert.equal((await call({...auto,expected_revision:2})).status,409);
assert.equal((await call({...auto,confirmed:true})).status,400);
const automatic=await call(auto);assert.equal(automatic.status,200);assert.equal((await automatic.json()).drive_pending,true);assert.equal(writes,beforeAuto);
// A permanently missing old canonical run must not monopolize the
// bounded scheduler wake or cause creation/deletion work on any other run.
const realCentral=accounts.prepare("SELECT * FROM server_run_drive WHERE run='central-revoked'").get();
accounts.prepare("UPDATE server_run_drive SET updated=2 WHERE run='central-revoked'").run();
accounts.prepare("INSERT INTO server_run_drive(pipeline,run,creation_instance,creator_id,source_head,created,updated) VALUES(?,?,?,?,?,0,1)").run('research','missing-cron','0'.repeat(32),realCentral.creator_id,realCentral.source_head);
await resumePendingServer(env,fetcher);
assert(accounts.prepare("SELECT updated FROM server_run_drive WHERE run='missing-cron'").get().updated>2);
assert.equal(accounts.prepare("SELECT updated FROM server_run_drive WHERE run='central-revoked'").get().updated,2);
await resumePendingServer(env,fetcher);
assert(accounts.prepare("SELECT updated FROM server_run_drive WHERE run='central-revoked'").get().updated>2);
const beforeIdle=graphCalls.length;await resumePendingServer(env,fetcher);
assert.equal(graphCalls.length,beforeIdle,'no source calls when no row is due');
assert.equal(writes,beforeAuto,'scheduler never publishes canonical changes');


env.SERVER_DRIVE_STORAGE_ENABLED='false';
const repairCentral=await call(action('repair-drive','research','central-revoked',1,{creation_instance:centralResult.creation_instance}));
assert.equal(repairCentral.status,200,await repairCentral.clone().text());
assert.equal((await repairCentral.json()).drive_pending,true);
assert.equal(accounts.prepare("SELECT COUNT(*) n FROM creator_run_drive WHERE run='central-revoked'").get().n,0);
assert.equal(accounts.prepare("SELECT status FROM server_run_drive WHERE run='central-revoked'").get().status,'pending');
const lost=action('create','research','lost',0,generic(catalog.pipelines.find(x=>x.id==='research')));failCommit=true;assert.equal((await call(lost)).status,503);failCommit=false;
assert.equal(db.prepare("SELECT status FROM run_ownership WHERE run='lost'").get().status,'pending');
assert.equal((await call(action('delete','research','lost',1))).status,403);
assert.equal((await (await call(null)).json()).runs.find(x=>x.run==='lost').can_delete,false);
console.log('16 domains, six native intake variants verified by Python controller, creator-only deletion, immutable pending receipt on lost commit, exact-head stale refusal: PASS');


// Workers supports native MD5 in SubtleCrypto (nonstandard compatibility
// checksum). Simulate only that algorithm in this Node test, where native
// WebCrypto otherwise deliberately omits MD5.
const nativeDigest=crypto.subtle.digest.bind(crypto.subtle);
crypto.subtle.digest=async (algorithm,bytes)=>algorithm==='MD5'?Uint8Array.from(createHash('md5').update(bytes).digest()).buffer:nativeDigest(algorithm,bytes);
// Manual package transport: synthetic ZIP-like bytes; provider is a private
// fixture. Current creator, exact claimed stage and scope remain authoritative.
accounts.exec(readFileSync(new URL('../migrations/0031_manual_handoff.sql',import.meta.url),'utf8'));
env.SERVER_DRIVE_STORAGE_ENABLED='true';
const hCreated=await call(action('create','video','handoff-test',0,{format:'short',topic:'Synthetic handoff',brief:'Public safe'}));
assert.equal(hCreated.status,200,await hCreated.clone().text());
const hRun=await hCreated.json(),hOwner=db.prepare("SELECT creator_id,creation_commit FROM run_ownership WHERE run='handoff-test'").get(),hci=hRun.creation_instance,hIdentity='d'.repeat(64);
accounts.prepare("UPDATE server_run_drive SET storage_identity=?,folder_id=?,layout_json=?,status='active',layout_attempted=1 WHERE pipeline='video' AND run='handoff-test'").run(hIdentity,'h-run-folder',JSON.stringify({packages:'h-packages',videos:'h-videos',captions:'h-captions',temporary:'h-temp',thumbnails:'h-thumbs',manifest:'h-manifest'}));
const hPath='runs/handoff-test/state.json',hState=JSON.parse(files[hPath]),hArts=JSON.parse(files['runs/handoff-test/artifacts.json']);
snapshots.set(h,{...files});h=hash(h+"handoff-claimed");
hState.revision=3;
hState.assignment_log=[];
const assignedAt='2026-12-30T06:40:05+00:00';
for(const [step,agent] of [['01-reference','ChatGPT'],['02-voiceover','Gemini'],['03-production','ChatGPT'],['04-upload','Claude']]){
 const q='Full Access confirmed manual handoff of '+step+' to '+agent+' at revision 1',d='c'.repeat(64);
 hState.manual_assignments[step]={agent,source_head:h,source_revision:1,selection_revision:1,input_digest:d,receipt_sha256:d,owner_quote_sha256:hash(q,'sha256'),iat:1,exp:301,at:assignedAt,mode:'manual_external'};
 hState.assignment_log.push({step,to:agent,policy:'manual-external-v5',source_revision:1,receipt_sha256:d,at:assignedAt,quote:q})
}
function handoffState(){
 const stateHash=hash(canonical(parseNative(JSON.stringify(Object.fromEntries(Object.entries(hState).filter(([k])=>k!=='revision_log'))))),'sha256');
 hState.revision_log=[{revision:hState.revision,state_sha256:stateHash,artifacts_sha256:hash(canonical(parseNative(JSON.stringify(hArts))),'sha256')}];
 files[hPath]=canonical(parseNative(JSON.stringify(hState)));files['runs/handoff-test/artifacts.json']=canonical(parseNative(JSON.stringify(hArts)))
}
hState.steps['01-reference']={state:'claimed',agent:'ChatGPT',claimed_at:assignedAt,updated:assignedAt};
handoffState();
let providerOps=[],objects=new Map(),wrong=false;
env.WORKFLOW_DRIVE_PROVIDER={serverStorageHandoff:async(scope,verb,args)=>{
 assert.deepEqual(scope,{pipeline:'video',run:'handoff-test',creation_instance:hci});
 assert.equal(args.expectedIdentity,hIdentity);assert.equal(args.folderId,'h-run-folder');assert.equal(args.containerId,'h-packages');
 providerOps.push(verb);const r={identity:hIdentity,fileId:args.fileId||'h-package-'+providerOps.length,sha256:args.sha256,size:args.size,state:verb==='reserve'?'reserved':'ready'};
 if(verb==='put'){assert.ok(accounts.prepare('SELECT file_id FROM manual_run_handoff WHERE file_id=?').get(args.fileId),'pointer must be durable before writing');objects.set(args.fileId,args.bytes.slice())}
 if(verb==='get')r.bytes=wrong?new Uint8Array(args.size):objects.get(args.fileId);
 return r
}};
const hBytes=Uint8Array.from([80,75,3,4,7,9,10,11]),hashBytes=(algorithm)=>createHash(algorithm).update(hBytes).digest('hex');
const hBody={action:'handoff-put',pipeline:'video',run:'handoff-test',creation_instance:hci,expected_head:h,expected_revision:3,step:'01-reference',agent:'ChatGPT',sha256:hashBytes('sha256'),size:hBytes.length,md5:hashBytes('md5'),bytes_base64:Buffer.from(hBytes).toString('base64')};
const hCall=(b,a=actor())=>runHandoff(env,b,a,fetcher);
const hGet={...hBody,action:'handoff-get',consumer_step:'01-reference'};delete hGet.bytes_base64;
assert.equal((await hCall(hBody,actor('googledrive_b'))).status,403);
assert.equal((await hCall(hBody,actor('googledrive_a','read_only'))).status,403);
assert.equal((await hCall({...hBody,agent:'Gemini'})).status,403);
assert.equal((await hCall({...hBody,expected_head:'0'.repeat(40)})).status,409);
assert.equal((await hCall({...hBody,creation_instance:'0'.repeat(32)})).status,409);
assert.equal((await hCall({...hBody,bytes_base64:'not-base64'})).status,400);
assert.equal((await hCall({...hBody,bytes_base64:hBody.bytes_base64.slice(0,-2)+'t='})).status,400,'invalid noncanonical pad bits');
assert.equal((await hCall({...hBody,md5:'f'.repeat(32)})).status,400,'false MD5 denied before pointer reservation');
assert.equal((await hCall({...hBody,file_id:'arbitrary'})).status,400);
assert.equal((await hCall(hGet)).status,409);
assert.deepEqual(providerOps,[]);
const hWrites=writes;
const hPending=await hCall(hBody);assert.equal(hPending.status,202,await hPending.clone().text());assert.deepEqual(await hPending.json(),{pending:true});assert.deepEqual(providerOps,['reserve']);
assert.equal(accounts.prepare("SELECT status FROM manual_run_handoff").get().status,'reserved');assert.equal((await hCall(hGet)).status,409);
const hPut=await hCall(hBody);assert.equal(hPut.status,200,await hPut.clone().text());
const hReceipt={pipeline:'video',run:'handoff-test',creation_instance:hci,step:'01-reference',sha256:hBody.sha256,size:hBody.size,md5:hBody.md5};
assert.deepEqual(await hPut.json(),{receipt:hReceipt});
const receipt2={...hReceipt,receipt_version:2,claimed_at:assignedAt};
assert.equal((await hCall({...hBody,receipt_version:1})).status,400);
assert.deepEqual(await (await hCall({...hGet,receipt_version:2})).json(),{receipt:receipt2,bytes_base64:hBody.bytes_base64});
assert.deepEqual(providerOps,['reserve','put','get']);
assert.deepEqual(await (await hCall(hGet)).json(),{receipt:hReceipt,bytes_base64:hBody.bytes_base64});
assert.equal((await hCall({...hGet,consumer_step:'02-voiceover',agent:'Gemini'})).status,403,'not done yet');
assert.equal((await hCall(hBody)).status,200);assert.equal(providerOps.filter(x=>x==='put').length,1,'retry must read only');
hState.steps['01-reference'].state='done';hState.revision=4;handoffState();
assert.equal((await hCall(hGet)).status,409,'stale revision');
const next={...hGet,consumer_step:'02-voiceover',agent:'Gemini',expected_revision:4};
assert.equal((await hCall(next)).status,409,'recipient may only retrieve canonical registered receipts');
hArts.handoff_packages=[{...hReceipt,files:{'script.md':'e'.repeat(64)}}];handoffState();
assert.deepEqual(await (await hCall(next)).json(),{receipt:hReceipt,bytes_base64:hBody.bytes_base64});
// The controller requires the input archive before a blocked consumer can
// reclaim. A currently assigned same-agent blocked claim must be readable.
const pendingVoice=hState.steps['02-voiceover'];
hState.steps['02-voiceover']={state:'blocked',agent:'Gemini',claimed_at:assignedAt,updated:assignedAt};handoffState();
assert.deepEqual(await (await hCall(next)).json(),{receipt:hReceipt,bytes_base64:hBody.bytes_base64});
hState.steps['02-voiceover'].agent='Claude';handoffState();
assert.equal((await hCall(next)).status,403,'blocked claim cannot borrow another agent assignment');
hState.steps['02-voiceover']=pendingVoice;handoffState();

assert.equal((await hCall({...next,agent:'Claude'})).status,403);
assert.equal((await hCall({...next,agent:'Claude',consumer_step:'04-upload'})).status,403,'upload receives only direct producer');
assert.equal((await hCall({...next,agent:'ChatGPT',consumer_step:'03-production'})).status,200,'production receives draft and direct dependency');
wrong=true;assert.equal((await hCall(next)).status,503);wrong=false;
assert.throws(()=>accounts.prepare("UPDATE manual_run_handoff SET file_id='wrong'").run(),/immutable/);
assert.equal(writes,hWrites,'handoff never writes Git');
assert.equal(accounts.prepare("SELECT COUNT(*) n FROM manual_run_handoff").get().n,1);
// Explicit recovery/reclaim creates a distinct epoch, even for identical ZIP
// bytes. A released stage cannot read or write; the new claim cannot read the
// earlier receipt until its own provider readback is complete.
hState.steps['01-reference']={state:'pending'};hState.revision=5;hArts.handoff_packages=[];handoffState();
assert.equal((await hCall({...hGet,expected_revision:5})).status,403);
hState.steps['01-reference']={state:'claimed',agent:'ChatGPT',claimed_at:'2026-12-30T07:00:00+00:00',updated:assignedAt};hState.revision=6;handoffState();
assert.equal((await hCall({...hGet,expected_revision:6})).status,409);
assert.equal((await hCall({...hBody,expected_revision:6})).status,202);
assert.equal((await hCall({...hBody,expected_revision:6})).status,200);
assert.equal(accounts.prepare("SELECT COUNT(*) n FROM manual_run_handoff").get().n,2);
const reclaimed={...hGet,expected_revision:6,receipt_version:2};
assert.deepEqual((await (await hCall(reclaimed)).json()).receipt,{...receipt2,claimed_at:hState.steps['01-reference'].claimed_at});
hState.steps['01-reference'].state='done';hArts.handoff_packages=[{...receipt2,files:{'script.md':'e'.repeat(64)}}];handoffState();
assert.equal((await hCall({...reclaimed,consumer_step:'02-voiceover',agent:'Gemini'})).status,409,'stale epoch canonical receipt denied');
hArts.handoff_packages[0].claimed_at=hState.steps['01-reference'].claimed_at;handoffState();
assert.equal((await hCall({...reclaimed,consumer_step:'02-voiceover',agent:'Gemini'})).status,200);
hArts.handoff_packages.push({...receipt2,files:{'script.md':'e'.repeat(64)}});handoffState();
assert.equal((await hCall({...reclaimed,consumer_step:'02-voiceover',agent:'Gemini'})).status,409,'duplicate identity cannot be hidden by stale claim epoch');
hState.steps['01-reference'].state='claimed';hArts.handoff_packages=[];handoffState();
// Cross-check the worker's MD5 compatibility checksum at MD5 padding
// boundaries and the maximum supported package size against Node test crypto.
for(const size of [55,56,63,64,65,1048576]){
 const bytes=Uint8Array.from({length:size},(_,i)=>(i*13+29)&255);bytes.set([80,75,3,4]);
 const b={...hBody,expected_revision:6,size,sha256:createHash('sha256').update(bytes).digest('hex'),md5:createHash('md5').update(bytes).digest('hex'),bytes_base64:Buffer.from(bytes).toString('base64')};
 assert.equal((await hCall(b)).status,202,'MD5/SHA256 boundary '+size);assert.equal((await hCall(b)).status,200);
}
console.log('Private handoff: immutable reservation, exact full creator and assigned stages, revision/link isolation, readback, replay denial, no Git writes: PASS');
// Final Review metadata can use the existing exact producer handoff, not
// impersonate a downstream account. Exercise real ZIP bytes with a single
// private metadata member through actual worker code and isolated storage.
{
 const metadata=Buffer.from(JSON.stringify({schema:1,title:'Synthetic review',description:'Fixture only',tags:[],summary:'Fixture summary',source_notes:'Fixture source assessment',metadata_status:'verified',source_status:'verified'}));
 const zip=execFileSync('python3',['-c','import io,sys,zipfile; b=io.BytesIO(); z=zipfile.ZipFile(b,"w",compression=zipfile.ZIP_DEFLATED); z.writestr("upload-metadata.json",sys.stdin.buffer.read()); z.close(); sys.stdout.buffer.write(b.getvalue())'],{input:metadata});
 const current='2026-12-30T07:30:00+00:00';
 hState.steps['01-reference'].state='done';hState.steps['02-voiceover']={state:'done',agent:'Gemini',claimed_at:assignedAt,updated:assignedAt};hState.steps['03-production']={state:'done',agent:'ChatGPT',claimed_at:assignedAt,updated:assignedAt};hState.steps['04-upload']={state:'claimed',agent:'Claude',claimed_at:current,updated:current};hState.publication={mode:'review'};hState.revision=7;handoffState();
 const put={...hBody,receipt_version:2,step:'04-upload',agent:'Claude',expected_revision:7,size:zip.length,sha256:createHash('sha256').update(zip).digest('hex'),md5:createHash('md5').update(zip).digest('hex'),bytes_base64:zip.toString('base64')};
 const get={...put,action:'handoff-get',consumer_step:'04-upload'};delete get.bytes_base64;
 assert.equal((await hCall(put,actor('googledrive_b'))).status,403);
 assert.equal((await hCall({...put,agent:'Gemini'})).status,403);
 assert.equal((await hCall(put)).status,202,'final-stage exact private reservation');
 const result=await hCall(put);assert.equal(result.status,200,await result.clone().text());const receipt=(await result.json()).receipt;
 assert.equal(receipt.claimed_at,current);assert.equal(receipt.step,'04-upload');
 const readback=await hCall(get);assert.equal(readback.status,200);assert.deepEqual(await readback.json(),{receipt,bytes_base64:put.bytes_base64});
 hArts.handoff_packages=[{...receipt,files:{'upload-metadata.json':createHash('sha256').update(metadata).digest('hex')}}];hState.steps['04-upload'].state='done';hState.revision=8;handoffState();
 assert.equal((await hCall(get)).status,409,'stale final stage revision');
 assert.equal((await hCall({...get,expected_revision:8},actor('googledrive_b'))).status,403);
 assert.equal((await hCall({...get,expected_revision:8,agent:'ChatGPT',consumer_step:'03-production'})).status,403,'no backward metadata access');
 const after=await hCall({...get,expected_revision:8});assert.equal(after.status,200);assert.deepEqual(await after.json(),{receipt,bytes_base64:put.bytes_base64});
 wrong=true;assert.equal((await hCall({...get,expected_revision:8})).status,503);wrong=false;
 assert.equal(writes,hWrites,'review package handoff never writes Git');
}
console.log('Final Review metadata: real single-member ZIP, current creator and stage, private reservation and readback, stale/wrong creator/wrong stage/corrupt rejection: PASS');

// Creator-controlled save from a completed, approved exact reference analysis.
// All provider data is synthetic and private; real checked-in records validate
// the canonical controls and subsequent Python genesis digest interoperability.
accounts.exec(readFileSync(new URL('../migrations/0032_saved_visual_styles.sql',import.meta.url),'utf8'));
const vc=await call(action('create','video','style-source',0,{format:'short',topic:'',brief:'Public test',reference:'https://youtu.be/ABCDEFGHIJK'}));
assert.equal(vc.status,200,await vc.clone().text());const sourceRun=await vc.json(),sourcePath='runs/style-source/state.json',sourceState=JSON.parse(files[sourcePath]);
const catPath='codevideo/presets/index.json',catText=readSource(catPath),cat=JSON.parse(catText),recordPaths=Object.fromEntries(['style','motion'].map(k=>[k,cat.presets[cat.defaults[k]].path])),recordTexts=Object.fromEntries(Object.entries(recordPaths).map(([k,p])=>[k,readSource(p)]));
const records=Object.fromEntries(Object.entries(recordPaths).map(([k,p])=>[k,{id:cat.defaults[k],path:p,sha256:hash(recordTexts[k],'sha256')}]));
const st=JSON.parse(recordTexts.style).controls,mo=JSON.parse(recordTexts.motion).controls,report=hash('test approved reference report','sha256');
const manifestCore={version:1,revision:h,catalog_sha256:hash(catText,'sha256'),records,reference_report_sha256:report};
const manifest={...manifestCore,digest:hash(canonical(manifestCore),'sha256')};
const styleControls={mode:'reference',presets:cat.defaults,captionPreset:cat.defaults.style,palette:st.palette,caption:st.captionEstimate,beatSeconds:mo.beatSeconds,zoom:mo.zoom,pan:mo.pan,transitions:mo.transitions,composition:st.composition||{}};
const refStep='01-reference',assignmentQuote='Full Access confirmed manual handoff of '+refStep+' to ChatGPT at revision 1',receiptHash='b'.repeat(64);
sourceState.topic='Analyzed synthetic topic';sourceState.intake.topic_confirmed=true;sourceState.revision=2;sourceState.approvals.topic='approved';sourceState.approvals.storyline='approved';
sourceState.manual_assignments[refStep]={agent:'ChatGPT',source_head:h,source_revision:1,selection_revision:2,input_digest:'c'.repeat(64),receipt_sha256:receiptHash,owner_quote_sha256:hash(assignmentQuote,'sha256'),iat:1,exp:301,at:assignedAt,mode:'manual_external'};
sourceState.assignment_log=[{step:refStep,to:'ChatGPT',policy:'manual-external-v5',source_revision:1,receipt_sha256:receiptHash,at:assignedAt,quote:assignmentQuote}];
sourceState.steps[refStep]={state:'done',agent:'ChatGPT',report_sha256:report};
sourceState.short_review.reference={report_sha256:report,analysis_sha256:'d'.repeat(64)};
sourceState.creative={...styleControls,style_manifest:manifest};
function reviseSource(){const clean=Object.fromEntries(Object.entries(sourceState).filter(([k])=>k!=='revision_log'));sourceState.revision_log=[{revision:sourceState.revision,state_sha256:hash(canonical(parseNative(JSON.stringify(clean))),'sha256'),artifacts_sha256:hash(canonical(parseNative(files['runs/style-source/artifacts.json'])),'sha256')}];files[sourcePath]=canonical(parseNative(JSON.stringify(sourceState)))}
snapshots.set(h,{...files});h=hash(h+'analyzed');reviseSource();
let styleOps=[],styleObjects=new Map(),loseStyleAck=false;env.WORKFLOW_DRIVE_PROVIDER.serverStorageIdentity=async()=>({ready:true,identity:hIdentity,availableBytes:999999});
env.WORKFLOW_DRIVE_PROVIDER.serverStorageStyle=async(scope,verb,args)=>{
 assert.equal(scope.accountId,hOwner.creator_id);assert.match(scope.styleId,/^[a-f0-9]{32}$/);assert.equal(args.expectedIdentity,hIdentity);
 styleOps.push(verb);const q={identity:hIdentity,fileId:args.fileId||'style-object',sha256:args.sha256,size:args.size,state:verb==='reserve'?'reserved':'ready'};
 if(verb==='put'){assert.equal(accounts.prepare("SELECT status FROM saved_visual_styles WHERE file_id=?").get(args.fileId).status,'writing');styleObjects.set(args.fileId,args.bytes.slice());if(loseStyleAck)throw Error('lost provider response')}
 if(verb==='get')q.bytes=styleObjects.get(args.fileId);
 return q;
};
const saveBody={action:'save-style',run:'style-source',creation_instance:sourceRun.creation_instance,expected_head:h,expected_revision:2,name:'Synthetic saved style',confirmed:true};
const styleCall=(body,auth=actor())=>visualQualityRequest(env,body?'POST':'GET',body,auth,fetcher);
assert.equal((await styleCall(saveBody,actor('googledrive_b'))).status,403);
assert.equal((await styleCall(null,actor('googledrive_a','read_only'))).status,403);
assert.equal((await styleCall({...saveBody,expected_revision:1})).status,409);
assert.equal((await styleCall({...saveBody,name:'bad\u0080name'})).status,400);
assert.deepEqual(await (await styleCall(null)).json(),{available:true,styles:[]});
const pendingStyle=await styleCall(saveBody);assert.equal(pendingStyle.status,202,await pendingStyle.clone().text());assert.deepEqual(styleOps,['reserve']);
loseStyleAck=true;const ambiguous=await styleCall(saveBody);assert.equal(ambiguous.status,503);loseStyleAck=false;
const savedStyle=await styleCall(saveBody);assert.equal(savedStyle.status,200,await savedStyle.clone().text());let summary=await savedStyle.json();assert.deepEqual(styleOps,['reserve','put','get']);
assert.deepEqual(await (await styleCall(saveBody)).json(),summary);assert.deepEqual(styleOps,['reserve','put','get']);
assert.deepEqual((await (await styleCall(null)).json()).styles,[summary]);assert.deepEqual((await (await styleCall(null,actor('googledrive_b'))).json()).styles,[]);
const savedState=JSON.parse(styleObjects.get('style-object')&&Buffer.from(styleObjects.get('style-object')).toString());
assert.equal(savedState.source.run,'style-source');assert.equal(savedState.controls.mode,'default');
assert.equal(accounts.prepare("SELECT style_sha256 FROM saved_visual_styles WHERE style_id=?").get(summary.style_id).style_sha256,summary.style_sha256);
assert.equal((await call(action('create','video','styled-denied',0,{format:'short',topic:'Topic',brief:'Public',visual_quality:{mode:'saved_style',style_id:summary.style_id}}),actor('googledrive_b'))).status,409);
assert.equal((await call(action('create','video','styled-clip-denied',0,{format:'clip',topic:'Topic',brief:'Public',visual_quality:{mode:'saved_style',style_id:summary.style_id}}))).status,400);
const styled=await call(action('create','video','styled',0,{format:'short',topic:'Topic',brief:'Public',visual_quality:{mode:'saved_style',style_id:summary.style_id}}));assert.equal(styled.status,200,await styled.clone().text());
const styledState=JSON.parse(files['runs/styled/state.json']);assert.equal(styledState.creative.mode,'saved');assert.equal(styledState.visual_quality.style_id,summary.style_id);
assert.equal(styledState.visual_quality.style_sha256,summary.style_sha256);assert(!files['runs/styled/state.json'].includes('Synthetic saved style'));assert(!files['runs/styled/state.json'].includes('style-source'));
const styledTmp=mkdtempSync(join(tmpdir(),'style-genesis-'));
try{cpSync(new URL('workflow.json',root),join(styledTmp,'workflow.json'));cpSync(new URL('codevideo/',root),join(styledTmp,'codevideo'),{recursive:true});mkdirSync(join(styledTmp,'runs/styled'),{recursive:true});for(const p of ['state.json','artifacts.json','STATUS.md'])writeFileSync(join(styledTmp,'runs/styled',p),files['runs/styled/'+p]);execFileSync('python',['-c','import sys; from scripts.workflow import Run; r=Run(sys.argv[1], "styled").load(); assert r.status()==(r.dir/"STATUS.md").read_text()',styledTmp],{cwd:new URL('../../',import.meta.url)})}finally{rmSync(styledTmp,{recursive:true,force:true})}
assert.equal((await call(action('create','video','effort',0,{format:'clip',topic:'Topic',brief:'Public',visual_quality:{mode:'effort',level:'high'}}))).status,200);
assert.equal(JSON.parse(files['runs/effort/state.json']).visual_quality.level,'high');
assert.equal((await call(action('delete','video','styled',1))).status,200);assert.equal((await call(action('delete','video','effort',1))).status,200);assert.equal((await call(action('delete','video','style-source',2))).status,200);
console.log('Private analyzed style save: exact source/creator, reserved write readback, lost acknowledgement, creator isolation, safe canonical saved style/effort and Python parity: PASS');
const beforeBulkWrites=writes;

// A busy dashboard must not perform two GitHub and three D1 requests per
// run. Exercise exact historical genesis checks for 30 revised native runs.
for(let i=0;i<30;i++){
 const run='batch-'+i,ci=hash('batch-instance-'+i).slice(0,32),genesis=hash('batch-genesis-'+i);
 const q=await nativeGenesis(env,fetcher,h,action('create','video',run,0,{format:'short',topic:'Synthetic',brief:'Public fixture'}),ci);
 const paths=Object.fromEntries(Object.entries(q.files).map(([path,text])=>['runs/'+run+'/'+path,text]));
 snapshots.set(genesis,paths);Object.assign(files,paths);
 const genesisHash=i===29?'f'.repeat(64):hash(q.files['state.json'],'sha256');
 db.prepare("INSERT INTO run_ownership(pipeline,run,creation_instance,creator_id,drive_profile,base_head,state_sha256,created) VALUES('video',?,?,?,?,?,?,0)").run(run,ci,hOwner.creator_id,'googledrive_a','a'.repeat(40),genesisHash);
 db.prepare("UPDATE run_ownership SET status='verified',creation_commit=?,verified=1 WHERE pipeline='video' AND run=? AND creation_instance=?").run(genesis,run,ci);
 const st=JSON.parse(q.files['state.json']);st.revision=2;
 const clean=Object.fromEntries(Object.entries(st).filter(([k])=>k!=='revision_log'));
 st.revision_log=[{revision:2,state_sha256:hash(canonical(parseNative(JSON.stringify(clean))),'sha256'),artifacts_sha256:hash(canonical(parseNative(q.files['artifacts.json'])),'sha256')}];
 files['runs/'+run+'/state.json']=canonical(parseNative(JSON.stringify(st)));
 accounts.prepare("INSERT INTO server_run_drive(pipeline,run,creation_instance,creator_id,source_head,created,updated) VALUES('video',?,?,?,?,0,1)").run(run,ci,hOwner.creator_id,genesis);
}
graphCalls=[];
const bulk=await call(null);assert.equal(bulk.status,200,await bulk.clone().text());
const bulkRows=(await bulk.json()).runs.filter(r=>r.run.startsWith('batch-'));
assert.equal(bulkRows.length,30);
assert.equal(bulkRows.filter(r=>r.can_delete&&r.drive_pending&&r.creator?.id===hOwner.creator_id).length,29);
assert.equal(bulkRows.find(r=>r.run==='batch-29').can_delete,false);
assert.equal(bulkRows.find(r=>r.run==='batch-29').creator,null);
assert.equal(graphCalls.filter(o=>o==='LifecycleDetail').length,0);
assert(graphCalls.filter(o=>o==='LifecycleDetails').length<=5);
const otherRows=(await (await call(null,actor('googledrive_b'))).json()).runs.filter(r=>r.run.startsWith('batch-'));
assert.equal(otherRows.length,30);assert(otherRows.every(r=>!r.can_delete&&!Object.hasOwn(r,'creation_instance')&&!Object.hasOwn(r,'drive_pending')));
assert.equal(writes,beforeBulkWrites);
console.log('Busy dashboard: 30 exact historical native genesis listings with bounded transport, invalid genesis and other-creator access denied: PASS');
