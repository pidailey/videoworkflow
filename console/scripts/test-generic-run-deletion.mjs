// Offline synthetic exact Git trees and real Portal/RPC role gates. Never
// contact GitHub/Drive; Git plumbing writes only a disposable local fixture.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {pipelineTransition,universalPipelines} from '../worker/universal-pipelines.js';
import {WorkflowSharedRuns} from '../worker/workflow-portal.js';
import {portalPipelines} from '../../portal/worker/universal-pipelines.js';
import {sessionHash} from '../../portal/worker/auth.js';
import catalog from '../worker/pipeline-catalog.js';

const temp=mkdtempSync(join(tmpdir(),'pidailey-run-delete-'));
const gitEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')));
Object.assign(gitEnv,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_TERMINAL_PROMPT:'0'});
const git=(args,input)=>execFileSync('git',['-C',temp,...args],{input,env:gitEnv,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
const digest=(algorithm,data)=>createHash(algorithm).update(data).digest('hex');
const repo={nameWithOwner:'pidailey/workflow',databaseId:1510420184,owner:{databaseId:316597086}};
const scope='pipeline-runs/research/target',route='/api/pipelines/research/target/deletion';
const principal={accountId:'p'.repeat(22),revision:1,sessionHash:'a'.repeat(64)};
const full={recheck:async()=>true,deletionScope:'1'.repeat(64),deletionPrincipal:principal},env={GITHUB_TOKEN:'github_pat_'+'x'.repeat(40)};
const deletionMigration=readFileSync(new URL('../../portal/migrations/0010_pipeline_run_deletions.sql',import.meta.url),'utf8');
const databases=[];
function guardDb(raw){return {prepare(sql){const p=raw.prepare(sql);return {bind(...args){return {first:async()=>p.get(...args)||null}}}}}}
function fixtureDatabase(){
 const raw=new DatabaseSync(':memory:');databases.push(raw);
 raw.exec('CREATE TABLE portal_accounts(id TEXT,email TEXT,status TEXT,access TEXT,revision INTEGER);CREATE TABLE portal_sessions(id TEXT,account_id TEXT,expires INTEGER)');
 raw.exec(deletionMigration);
 raw.prepare('INSERT INTO portal_accounts VALUES(?,?,?,?,?)').run(principal.accountId,'synthetic@example.invalid','approved','full',principal.revision);
 raw.prepare('INSERT INTO portal_sessions VALUES(?,?,?)').run(principal.sessionHash,principal.accountId,Math.floor(Date.now()/1000)+900);
 return raw;
}
const serialize=s=>JSON.stringify(s)+'\n';
const create=(run,instance=null)=>pipelineTransition(null,'research',run,{action:'create',confirmed:true,expected_revision:0,public_safe:true,objective:'Synthetic objective',inputs:Object.fromEntries(catalog.pipelines.find(x=>x.id==='research').inputFields.filter(f=>f.required).map(f=>[f.id,f.type==='url'?'https://example.invalid':'Public synthetic input'])),quote:'Synthetic owner authorization'},instance);
const stepState=async (completion=false,instance=null)=>{
 let {state:s}=await create('target',instance),sid=s.definition.stages.find(x=>!x.dependsOn.length).id;
 const change=async(action,fields)=>s=(await pipelineTransition(s,'research','target',{action,confirmed:true,expected_revision:s.revision,...fields})).state;
 await change('assign',{changes:[{step:sid,agent:'Muse'}]});
 if(s.definition.stages.find(x=>x.id===sid).approvalRequired)await change('approve',{step:sid,quote:'Synthetic approval',public_safe:true});
 await change('claim',{step:sid,agent:'Muse'});
 const report='Synthetic public report\n';
 if(completion)await change('complete',{step:sid,agent:'Muse',report,public_safe:true});
 return {state:s,sid,report};
};

function blob(text){const b=Buffer.from(text);return {oid:digest('sha1',Buffer.concat([Buffer.from('blob '+b.length+'\0'),b])),text,byteSize:b.length,isBinary:false,isTruncated:false}}
function buildTree(files){
 const objects=new Map();
 const entriesByDir=new Map([['',new Map()]]);
 function dir(path){
  if(entriesByDir.has(path))return entriesByDir.get(path);
  const name=path.slice(path.lastIndexOf('/')+1),parent=path.includes('/')?path.slice(0,path.lastIndexOf('/')):'';
  const out=new Map();dir(parent).set(name,{tree:path});entriesByDir.set(path,out);return out;
 }
 for(const [path,value] of files){
  const at=path.lastIndexOf('/'),name=path.slice(at+1),parent=at<0?'':path.slice(0,at),v=typeof value==='string'?{text:value,mode:33188}:value;
  const b=blob(v.text);objects.set(path,b);dir(parent).set(name,{oid:b.oid,mode:v.mode,type:'blob'});
 }
 function node(path){
  const entries=[...entriesByDir.get(path)].map(([name,v])=>{
   const info=v.tree?{oid:node(v.tree).oid,mode:16384,type:'tree'}:v;
   return {name,nameRaw:Buffer.from(name).toString('base64'),...info};
  });
  // Let actual Git independently serialize and sort tree entries; the
  // production implementation computes the expected oid in WebCrypto.
  const input=Buffer.concat(entries.map(e=>Buffer.from(e.mode.toString(8).padStart(6,'0')+' '+e.type+' '+e.oid+'\t'+e.name+'\0')));
  const tree={oid:git(['mktree','--missing','-z'],input),entries};objects.set(path,tree);return tree;
 }
 return {root:node(''),objects};
}
class Fixture{
 constructor(state,extra={}){
  this.files=new Map(Object.entries({'README.md':'outside unchanged\n','pipe.txt':'another sibling','pipeline-runs/.gitkeep':'','pipeline-runs/research/target.txt':'preserve file sibling whose prefix matches','pipeline-runs/research/target-other/state.json':'preserve run sibling','pipeline-runs/audio/target/state.json':'preserve other pipeline','pipeline-runs/research/café.md':'non-ASCII sibling',[scope+'/state.json']:serialize(state),...extra}));
  this.raw=fixtureDatabase();this.db=guardDb(this.raw);this.current='1'.repeat(40);this.snapshots=new Map();this.calls=[];this.writes=[];this.serial=0;this.capture();
 }
 capture(parent=null){const {root,objects}=buildTree(this.files);this.snapshots.set(this.current,{root,objects,parent,oid:this.current});}
 move(parent=this.current){
  this.current=digest('sha1','synthetic commit:'+parent+':'+(++this.serial));this.capture(parent);
 }
 object(expr){
  const i=expr.indexOf(':'),h=i<0?expr:expr.slice(0,i),path=i<0?null:expr.slice(i+1),s=this.snapshots.get(h);
  assert.ok(s,'immutable source head exists');
  return path===null?{oid:s.oid,tree:s.root,parents:{nodes:s.parent?[{oid:s.parent}]:[]}}:s.objects.get(path)??null;
 }
 fetch=async(url,req)=>{
  assert.equal(url,'https://api.github.com/graphql');
  const {operationName:o,query,variables:v}=JSON.parse(req.body);this.calls.push(o);
  assert.equal((query.match(/\{/g)||[]).length,(query.match(/\}/g)||[]).length);
  let r={...repo};
  if(o==='PipelineHead')r.ref={target:{oid:this.current}};
  else if(o==='PipelineDeleteSource'){
   r.source=this.object(v.head);for(const k of ['root','kind','scope','reports','state'])r[k]=this.object(v[k]);
   if(this.badTree)r.root={...r.root,entries:r.root.entries.slice(0,-1)};
  }else if(o==='PipelineDetail'){
   r.state=this.object(v.state);const t=this.object(v.tree);r.runTree=t?{...t,entries:t.entries.map(e=>({...e,object:{oid:e.oid}}))}:null;
   if(this.pauseOrdinary)await this.pauseOrdinary();
  }else if(o==='PipelineEvidence'){
   for(const [n,x] of Object.values(v).entries())r['r'+n]=this.object(x);
  }else if(o==='PipelineCommit'){
   const input=v.input;
   assert.equal(input.branch.repositoryNameWithOwner,repo.nameWithOwner);assert.equal(input.branch.branchName,'main');
   assert.deepEqual(Object.keys(input.fileChanges),['deletions']);
   assert(input.fileChanges.deletions.every(x=>Object.keys(x).join(',')==='path'&&x.path.startsWith(scope+'/')));
   if(this.conflict||input.expectedHeadOid!==this.current)return Response.json({errors:[{type:'STALE_DATA'}]});
   this.writes.push(input);const parent=this.current;
   for(const {path} of input.fileChanges.deletions){assert(this.files.has(path));this.files.delete(path)}
   if(this.tamperSibling)this.files.set('README.md','tampered');
   this.move(parent);
   if(this.lostResponse)throw Error('synthetic connection lost');
   return Response.json({data:{createCommitOnBranch:{commit:{oid:this.current,parents:{nodes:[{oid:parent}]}}}}});
  }else if(o==='PipelineDeleteVerify'){
   r.commit=this.object(v.commit);r.removed=this.object(v.scope);
   if(this.advanceAfterWrite){this.files.set(scope+'/state.json',this.recreated);this.move()}
  }else assert.fail('Unexpected private mock operation '+o);
  return Response.json({data:{repository:r}});
 };
 call(method='GET',body=null,auth=full,overrides={},path=route){return universalPipelines({...env,WORKFLOW_DB:this.db,...overrides},path,method,body,auth,this.fetch)}
 guard(){return this.raw.prepare('SELECT * FROM portal_pipeline_run_deletions WHERE pipeline=? AND run=?').get('research','target')}
 async review(overrides={},auth=full){const r=await this.call('GET',null,auth,overrides);assert.equal(r.status,200);const x=await r.json();assert.equal(x.pipeline,'research');assert.equal(x.run,'target');assert.equal(x.confirmation,'DELETE research/target');assert(x.eligible);assert(/^[a-f0-9]{64}$/.test(x.source_review));return x}
}
const confirm=x=>({confirmed:true,confirmation:x.confirmation,expected_revision:x.revision,expected_source_head:x.source_head,expected_source_review:x.source_review});
const fail=(r,status)=>assert.equal(r.status,status);

try{
 git(['init','--bare','-q']);
 const {state:legacy}=await create('target');
 // Real Git independently checks the exact expected post-delete tree, including
 // sibling paths sharing prefixes or names in other workflows and Unicode.
 const fixture=new Fixture(legacy),before=new Map(fixture.files),review=await fixture.review();
 assert.equal(review.file_count,1);const success=await fixture.call('POST',confirm(review));fail(success,200);
 assert.deepEqual(await success.json(),{pipeline:'research',run:'target',revision:1,publication:'deleted',source_head:fixture.current,execution_authorized:false});
 assert.equal(fixture.writes.length,1);assert.deepEqual(fixture.writes[0].fileChanges,{deletions:[{path:scope+'/state.json'}]});
 before.delete(scope+'/state.json');assert.deepEqual(fixture.files,before);fail(await fixture.call('POST',confirm(review)),409);assert.equal(fixture.writes.length,1);
 assert.equal(fixture.guard().status,'verified');assert.equal(fixture.guard().deletion_commit,fixture.current);
 assert.throws(()=>fixture.raw.exec("DELETE FROM portal_pipeline_run_deletions"));
 assert.throws(()=>fixture.raw.exec("UPDATE portal_pipeline_run_deletions SET status='pending',deletion_commit=NULL,verified=NULL"));
 // Retirement survives direct Git reappearance with identical legacy bytes
 // or a new incarnation. Old revision-only SDK and Console mutations deny.
 const legacyBefore=fixture.calls.length;
 fixture.files.set(scope+'/state.json',serialize(legacy));fixture.move();
 fail(await fixture.call('POST',{action:'assign',confirmed:true,expected_revision:1,changes:[{step:legacy.definition.stages[0].id,agent:'Muse'}]},full,{},route.slice(0,-'/deletion'.length)),409);
 const {state:newSame}=await create('target','f'.repeat(32));fixture.files.set(scope+'/state.json',serialize(newSame));fixture.move();
 fail(await fixture.call('POST',{action:'create',confirmed:true,expected_revision:0},full,{},route.slice(0,-'/deletion'.length)),409);
 fail(await fixture.call(),409);
 assert.equal(fixture.calls.length,legacyBefore);
 // Empty directory ancestors disappear without touching anything else,
 // including the repository root sibling. A prefix-lookalike isn't removed.
 const only=new Fixture(legacy);only.files=new Map([['README.md','keep'],[scope+'/state.json',serialize(legacy)]]);only.capture();const o=await only.review();
 fail(await only.call('POST',confirm(o)),200);assert.deepEqual([...only.files],[['README.md','keep']]);

 const {state:completed,sid,report}=await stepState(true);
 const reports=new Fixture(completed,{[scope+'/reports/'+sid+'.md']:report});
 const rr=await reports.review();assert.equal(rr.file_count,2);
 fail(await reports.call('POST',confirm(rr)),200);
 assert.deepEqual(reports.writes[0].fileChanges.deletions.map(x=>x.path).sort(),[scope+'/reports/'+sid+'.md',scope+'/state.json'].sort());
 assert.equal(reports.files.has('pipeline-runs/research/target-other/state.json'),true);

 // No permission escalation or request confirmation bypass.
 const guards=new Fixture(legacy);
 fail(await guards.call('GET',null,{...full,recheck:async write=>!write}),403);
 fail(await guards.call('GET',null,{recheck:async()=>true}),403); // Direct Console has no private deletion scope.
 fail(await guards.call('POST',null,{...full,recheck:async()=>false}),403);
 assert.equal(guards.calls.length,0);
 const g=await guards.review(),body=confirm(g);
 for(const bad of [{...body,confirmed:false},{...body,confirmation:'DELETE research/sibling'},{...body,confirmation:'DELETE research/target '},{...body,extra:'anything'},{...body,expected_revision:true}]){
  fail(await guards.call('POST',bad),400);
 }
 for(const bad of [{...body,expected_revision:2},{...body,expected_source_review:'2'.repeat(64)}]){
  fail(await guards.call('POST',bad),409);
 }
 fail(await guards.call('POST',body,{...full,deletionScope:'3'.repeat(64)}),409);
 let rechecks=0;fail(await guards.call('POST',body,{...full,recheck:async()=>++rechecks<3}),403);
 assert.equal(guards.writes.length,0);assert.equal(guards.guard(),undefined);
 // Stale/recreated same-name same-revision runs cannot consume a prior review.
 guards.files.delete(scope+'/state.json');guards.move();guards.files.set(scope+'/state.json',serialize(legacy));guards.move();
 fail(await guards.call('POST',body),409);
 fail(await guards.call('POST',{...body,expected_source_head:guards.current}),409);
 assert.equal(guards.writes.length,0);
 // CAS conflict no write/retry; transport loss and tampered readback are
 // unconfirmed and never trigger a second mutation or automatic recovery.
 const conflict=new Fixture(legacy),cr=await conflict.review();conflict.conflict=true;
 fail(await conflict.call('POST',confirm(cr)),503);assert.equal(conflict.writes.length,0);assert.equal(conflict.guard().status,'pending');fail(await conflict.call(),409);
 const noDb=new Fixture(legacy);fail(await noDb.call('GET',null,full,{WORKFLOW_DB:undefined}),503);assert.equal(noDb.calls.length,0);
 fail(await noDb.call('POST',{action:'assign',confirmed:true,expected_revision:1},full,{WORKFLOW_DB:undefined},route.slice(0,-'/deletion'.length)),503);assert.equal(noDb.calls.length,0);
 const noSchema=new Fixture(legacy);const bare=new DatabaseSync(':memory:');databases.push(bare);
 fail(await noSchema.call('GET',null,full,{WORKFLOW_DB:guardDb(bare)}),503);assert.equal(noSchema.calls.length,0);
 const concurrent=new Fixture(legacy),cv=await concurrent.review();
 const outcomes=await Promise.all([concurrent.call('POST',confirm(cv)),concurrent.call('POST',confirm(cv))]);
 assert.deepEqual(outcomes.map(x=>x.status).sort(),[200,409]);assert.equal(concurrent.writes.length,1);assert.equal(concurrent.guard().status,'verified');
 // An old ordinary writer can have read the pre-deletion revision before
 // reservation. Its final guard still blocks once deletion is reserved.
 const racing=new Fixture(legacy),racePreview=await racing.review();
 let entered,release;const atDetail=new Promise(resolve=>{entered=resolve}),wait=new Promise(resolve=>{release=resolve});
 racing.pauseOrdinary=async()=>{entered();await wait};
 const oldWrite=racing.call('POST',{action:'assign',confirmed:true,expected_revision:1,changes:[{step:legacy.definition.stages[0].id,agent:'Muse'}]},full,{},route.slice(0,-'/deletion'.length));
 await atDetail;
 try{fail(await racing.call('POST',confirm(racePreview)),200)}finally{release()}
 fail(await oldWrite,409);assert.equal(racing.writes.length,1);assert.equal(racing.guard().status,'verified');
 // Atomic same-D1 grant validation, not just the preceding async role read.
 const revoke=new Fixture(legacy),rv=await revoke.review(),live={...full,recheck:async()=>revoke.raw.prepare('SELECT access FROM portal_accounts WHERE id=?').get(principal.accountId).access==='full'};
 let enteredReservation=false;
 const revokeDb={prepare(sql){if(sql.startsWith('INSERT OR IGNORE INTO portal_pipeline_run_deletions')){enteredReservation=true;revoke.raw.prepare("UPDATE portal_accounts SET access='read_only' WHERE id=?").run(principal.accountId)}return revoke.db.prepare(sql)}};
 fail(await revoke.call('POST',confirm(rv),live,{WORKFLOW_DB:revokeDb}),403);assert(enteredReservation);assert.equal(revoke.writes.length,0);assert.equal(revoke.guard(),undefined);
 // A commit can be verified while D1 finalization fails: the reserved ID
 // remains blocked without leaking the private transaction or retrying it.
 const finalize=new Fixture(legacy),fv=await finalize.review(),badFinalize={prepare(sql){if(sql.startsWith('UPDATE portal_pipeline_run_deletions'))throw Error('synthetic private D1 failure');return finalize.db.prepare(sql)}};
 fail(await finalize.call('POST',confirm(fv),full,{WORKFLOW_DB:badFinalize}),503);assert.equal(finalize.writes.length,1);assert.equal(finalize.guard().status,'pending');fail(await finalize.call(),409);

 for(const fault of ['lostResponse','tamperSibling','advanceAfterWrite']){
  const f=new Fixture(legacy),fr=await f.review();f[fault]=true;f.recreated=serialize(legacy);
  fail(await f.call('POST',confirm(fr)),503);assert.equal(f.writes.length,1);
  assert.equal(f.guard().status,fault==='advanceAfterWrite'?'verified':'pending');
  fail(await f.call(),409);fail(await f.call('POST',{action:'assign',confirmed:true,expected_revision:1},full,{},route.slice(0,-'/deletion'.length)),409);
  assert.equal(f.writes.length,1);
 }

 // Malformed membership or incomplete evidence must fail closed. No
 // broad directory deletion, symlinks, unknown reports, duplicate JSON.
 const {state:claimed}=await stepState();
 fail(await new Fixture(claimed).call(),409);
 for(const extra of [{[scope+'/arbitrary.txt']:'unexpected'},{[scope+'/reports/unused.md']:'unknown'}, {[scope+'/state.json']:{text:serialize(legacy),mode:40960}}, {[scope+'/state.json']:serialize(legacy).replace('"revision":1','"revision":1,"revision":1')} ]){
  const f=new Fixture(legacy,extra);fail(await f.call(),503);assert.equal(f.writes.length,0);
 }
 const damaged=new Fixture(completed,{[scope+'/reports/'+sid+'.md']:'modified'});
 fail(await damaged.call(),409);assert.equal(damaged.writes.length,0);
 const noReport=new Fixture(completed);fail(await noReport.call(),503);assert.equal(noReport.writes.length,0);
 const shortTree=new Fixture(legacy);shortTree.badTree=true;fail(await shortTree.call(),503);assert.equal(shortTree.writes.length,0);

 // Marked server-created runs require the exact creator transaction to
 // have settled. Historical creator records are read, never removed.
 const {state:marked}=await create('target','a'.repeat(32)),markedFixture=new Fixture(marked);
 let creatorStatus='pending';
 const creatorDb={prepare(sql){if(!sql.startsWith('SELECT status FROM portal_run_creators'))return markedFixture.db.prepare(sql);return {bind(...args){assert.deepEqual(args.slice(0,3),['research','target','a'.repeat(32)]);assert(/^[a-f0-9]{64}$/.test(args[3]));return {first:async()=>({status:creatorStatus})}}}}};
 fail(await markedFixture.call('GET',null,full,{WORKFLOW_DB:creatorDb}),409);
 creatorStatus='verified';const mr=await markedFixture.review({WORKFLOW_DB:creatorDb});
 creatorStatus='pending';fail(await markedFixture.call('POST',confirm(mr),full,{WORKFLOW_DB:creatorDb}),409);assert.equal(markedFixture.writes.length,0);
 creatorStatus='verified';fail(await markedFixture.call('POST',confirm(mr),full,{WORKFLOW_DB:creatorDb}),200);

 // Actual Portal handler -> named Cloudflare RPC -> canonical publisher,
 // using synthetic sessions and private SQLite only; no live HTTP service.
 const raw=new DatabaseSync(':memory:');
 raw.exec('CREATE TABLE portal_accounts(id TEXT,email TEXT,status TEXT,access TEXT,revision INTEGER);CREATE TABLE portal_sessions(id TEXT,account_id TEXT,expires INTEGER)');raw.exec(deletionMigration);
 const db={prepare(sql){const p=raw.prepare(sql);return {bind(...args){return {first:async()=>p.get(...args)||null}}}}};
 const portalEnv={WORKFLOW_ORIGIN:'https://portal.example.test',WORKFLOW_DB:db,WORKFLOW_AUTH_SECRET:'b0'.repeat(32)};
 const pf=new Fixture(legacy);portalEnv.CONSOLE_SHARED=new WorkflowSharedRuns({},{...env,WORKFLOW_DB:db});
 const id='a'.repeat(22),id2='b'.repeat(22),cookie='c'.repeat(43),cookie2='d'.repeat(43);
 for(const [actor,token] of [[id,cookie],[id2,cookie2]]){
  raw.prepare('INSERT INTO portal_accounts VALUES(?,?,?,?,?)').run(actor,'synthetic@example.invalid','approved','full',1);
  raw.prepare('INSERT INTO portal_sessions VALUES(?,?,?)').run(sessionHash(portalEnv,token),actor,Math.floor(Date.now()/1000)+900);
 }
 const call=(method='GET',payload=null,token=cookie,origin=portalEnv.WORKFLOW_ORIGIN)=>portalPipelines(new Request(portalEnv.WORKFLOW_ORIGIN+route,{method,headers:{cookie:'__Host-pidailey_workflow='+token,...(method==='POST'?{origin,'content-type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{})}),portalEnv);
 const savedFetch=globalThis.fetch;globalThis.fetch=pf.fetch;
 try{
  raw.prepare("UPDATE portal_accounts SET access='read_only' WHERE id=?").run(id);
  fail(await call(),403);fail(await call('POST',{}),403);assert.equal(pf.calls.length,0);
  raw.prepare("UPDATE portal_accounts SET access='full' WHERE id=?").run(id);
  const pr=await call();fail(pr,200);const reviewed=await pr.json();
  fail(await call('POST',confirm(reviewed),cookie,'https://other.invalid'),403);assert.equal(pf.writes.length,0);
  fail(await call('POST',confirm(reviewed),cookie2),409);assert.equal(pf.writes.length,0);
  raw.prepare("UPDATE portal_accounts SET revision=2 WHERE id=?").run(id);
  fail(await call('POST',confirm(reviewed)),409);assert.equal(pf.writes.length,0);
  const fresh=await call();fail(fresh,200);fail(await call('POST',confirm(await fresh.json())),200);assert.equal(pf.writes.length,1);
 }finally{globalThis.fetch=savedFetch;raw.close()}
 console.log('Generic exact run deletion: Git-computed root tree, exact reviewed files/evidence, CAS, permanent retired-ID guard, writer/reservation race, atomic Full grant, fail-closed unknown outcomes, Portal/RPC: pass');
}finally{for(const db of databases)db.close();rmSync(temp,{recursive:true,force:true})}
