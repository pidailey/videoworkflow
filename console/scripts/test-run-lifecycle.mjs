import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,cpSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {nativeGenesis,runLifecycle} from '../worker/run-lifecycle.js';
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
const accounts=new DatabaseSync(':memory:');accounts.exec('CREATE TABLE drive_profiles(id TEXT,email TEXT,payload TEXT,active INT);CREATE TABLE drive_access_keys(profile TEXT,email TEXT,folder_id TEXT,key_file_id TEXT,created TEXT);');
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
