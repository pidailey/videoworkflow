import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {flushPointerOutbox,pushPointerBatch} from '../worker/pointer-index.js';
import {flushPointerOutbox as flushConsole} from '../../console/worker/pointer-outbox.js';
import {flushPointerOutbox as flushOrch} from '../../orchestrator/worker/pointer-outbox.js';
const path=(x)=>new URL('../../'+x,import.meta.url),source=x=>readFileSync(path(x),'utf8');
assert.equal(source('portal/worker/pointer-outbox.js'),source('console/worker/pointer-outbox.js'));
assert.equal(source('portal/worker/pointer-outbox.js'),source('orchestrator/worker/pointer-outbox.js'));
for(const dir of ['console','orchestrator']){
 const core=source(dir+'/worker/pointer-outbox.js');
 assert(!core.includes('NEON_POINTER_DATABASE_URL')&&!core.includes('Neon-Connection-String')&&!core.includes('storage_pointers AS p'));
}
assert(source('portal/worker/pointer-index.js').includes('Neon-Connection-String'));

const db=()=>new DatabaseSync(':memory:');
const portal=db(),consoleDB=db(),orch=db();
portal.exec('PRAGMA foreign_keys=ON');consoleDB.exec('PRAGMA foreign_keys=ON');orch.exec('PRAGMA foreign_keys=ON');
const apply=(d,dir,files)=>files.forEach(name=>d.exec(source(dir+'/migrations/'+name)));
apply(portal,'portal',['0010_key_auth.sql','0019_server_profiles.sql','0021_pointer_outbox.sql']);
consoleDB.exec('CREATE TABLE creator_run_drive(pipeline TEXT,run TEXT,creation_instance TEXT)');
apply(consoleDB,'console',['0028_server_run_drive.sql','0029_pointer_outbox.sql']);
apply(orch,'orchestrator',['0002_collaboration.sql','0005_central_artifact_scope.sql','0006_native_artifact_upload.sql','0007_pointer_outbox.sql']);
let statements=0;
const bind=raw=>({prepare(sql){statements++;const make=(params=[])=>({bind:(...p)=>make(p),all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return make()}});
const p=bind(portal),c=bind(consoleDB),o=bind(orch);
const identity='a'.repeat(64),sha='b'.repeat(64),user='A'.repeat(22),run='private-run-name',instance='c'.repeat(32),upload='d'.repeat(64),time=Math.floor(Date.now()/1000);
const env={NEON_POINTERS_ENABLED:'true',NEON_POINTER_DATABASE_URL:'postgresql://pidailey_pointer_writer:fixture-only@ep-fixture-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require',NEON_POINTER_EXPECTED_HOST:'ep-fixture-pooler.us-east-2.aws.neon.tech',NEON_POINTER_DB_NAME:'neondb',NEON_POINTER_DB_ROLE:'pidailey_pointer_writer'};
const rows=raw=>raw.prepare('SELECT * FROM pointer_outbox ORDER BY kind,scope_key').all();
const index=new Map();let requests=0,mutations=0,loseAck=false,afterRequest=null,rateLimit=false;
async function fake(url,opt){
 requests++;
 assert.equal(url,'https://api.us-east-2.aws.neon.tech/sql');assert.equal(opt.method,'POST');assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');
 assert.equal(opt.headers['Neon-Connection-String'],env.NEON_POINTER_DATABASE_URL);assert.equal(opt.headers['Neon-Array-Mode'],'true');assert.equal(opt.headers['Neon-Raw-Text-Output'],'true');
 const {query,params}=JSON.parse(opt.body);assert(query.includes('WHERE p.generation<EXCLUDED.generation'));assert(query.includes('i.payload_sha256=p.payload_sha256'));
 assert.equal(params.length,1);assert(!params[0].includes(run));assert(!params[0].includes(user));assert(!params[0].includes('private@example.test'));assert(!params[0].includes('https://'));assert(!params[0].includes('fixture-only'));
 const items=JSON.parse(params[0]);assert(items.length<=8);if(afterRequest)await afterRequest(items);
 if(rateLimit)return new Response('{}',{status:429,headers:{'retry-after':'360'}});
 const output=[];
 for(const v of items){
  assert.equal(Object.keys(v).sort().join(','),'checksum_sha256,generation,kind,parent_scope_hash,payload_sha256,provider,scope_hash,size_bytes,source_revision,storage_identity,target_id,tombstone');
  assert.equal(v.provider,'drive');assert.match(v.scope_hash,/^[a-f0-9]{64}$/);
  const key=v.kind+':'+v.scope_hash,old=index.get(key);
  if(!old||old.generation<v.generation){index.set(key,v);mutations++}
  const current=index.get(key);if(current.generation===v.generation&&current.payload_sha256===v.payload_sha256)output.push([v.kind,v.scope_hash,String(v.generation),v.payload_sha256]);
 }
 if(loseAck){loseAck=false;throw Error('connection lost after commit')}
 return Response.json({rows:output});
}
// Console/orchestrator hold no credential; fixed named service carries the
// typed opaque projection to Portal's independently validated Neon driver.
const workerEnv={NEON_POINTERS_ENABLED:'true',WORKFLOW_DRIVE_PROVIDER:{serverStoragePointers:(namespace,values)=>pushPointerBatch(env,namespace,values,fake)}};
assert.equal((await flushConsole({NEON_POINTERS_ENABLED:'true'},c,'console',fake)).status,'unavailable');
// Non-Portal Workers cannot accidentally use direct Neon credentials.
const beforeNoLocal=statements;
assert.deepEqual(await flushConsole(env,c,'portal'),{status:'unavailable',acked:0});
assert.equal(statements,beforeNoLocal);assert.equal(requests,0);

const beforeInvalid=requests;assert.equal((await pushPointerBatch(env,'console',[{username:'private'}],fake)).status,'deferred');assert.equal(requests,beforeInvalid);
const snapshot=()=>portal.prepare('SELECT * FROM portal_server_profiles WHERE account_id=?').get(user);
portal.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,?,?,1,?,?)").run(user,'private@example.test','googledrive_fixture',identity,'approved','full',time,time);
portal.prepare('INSERT INTO portal_server_profiles(account_id,storage_identity,folder_id,updated) VALUES(?,?,?,?)').run(user,identity,'folder-private',time);
assert.equal(rows(portal).length,0);
function profile(rev,photo='avatar-original',photoRev=1){
 portal.prepare('UPDATE portal_server_profiles SET username=?,profile_revision=?,avatar_revision=?,manifest_id=?,manifest_sha256=?,manifest_size=?,avatar_id=?,avatar_sha256=?,avatar_size=?,avatar_mime=? WHERE account_id=?').run('PrivateUsername',rev,photoRev,'manifest-'+rev,sha,100,photo,photo?sha:null,photo?70:null,photo?'image/png':null,user);
}
portal.exec('BEGIN');profile(1);assert.equal(rows(portal).length,2);portal.exec('ROLLBACK');assert.equal(rows(portal).length,0);assert.equal(snapshot().manifest_id,null);
profile(1);assert.equal(rows(portal).length,2);
const before=statements;
assert.deepEqual(await flushPointerOutbox({...env,NEON_POINTERS_ENABLED:'false'},p,'portal',fake),{status:'disabled',acked:0});
assert.equal(statements,before);assert.equal(requests,0);
assert.equal((await flushPointerOutbox({...env,NEON_POINTER_EXPECTED_HOST:'evil.example'},p,'portal',fake)).status,'unavailable');assert.equal(statements,before);
assert.deepEqual(await flushPointerOutbox(env,p,'portal',fake),{status:'ok',acked:2});assert.equal(requests,1);assert.equal(mutations,2);
assert.deepEqual(await flushPointerOutbox(env,p,'portal',fake),{status:'idle',acked:0});assert.equal(requests,1);
profile(2);assert.equal(rows(portal).find(r=>r.kind==='profile_avatar').generation,1,'username manifest changes do not re-index avatar');
loseAck=true;assert.equal((await flushPointerOutbox(env,p,'portal',fake)).status,'deferred');assert.equal(mutations,3);
let pending=rows(portal).find(r=>r.kind==='profile_manifest');
assert.equal(pending.ack_generation,1);assert(pending.next_attempt>time);
assert.equal((await flushPointerOutbox(env,p,'portal',fake)).status,'idle');
portal.prepare('UPDATE pointer_outbox SET next_attempt=0').run();
assert.deepEqual(await flushPointerOutbox(env,p,'portal',fake),{status:'ok',acked:1});assert.equal(mutations,3,'lost acknowledgement replay should not mutate same generation');
profile(3,null,2);rateLimit=true;
assert.equal((await flushPointerOutbox(env,p,'portal',fake)).status,'deferred');
assert(rows(portal).every(r=>r.next_attempt>=time+360));rateLimit=false;
portal.prepare('UPDATE pointer_outbox SET next_attempt=0').run();
assert.equal((await flushPointerOutbox(env,p,'portal',fake)).acked,2);
const deletedPhoto=[...index.values()].find(r=>r.kind==='profile_avatar');assert.equal(deletedPhoto.target_id,null);assert.equal(deletedPhoto.tombstone,true);
profile(4,'avatar-replacement',3);
let resume,started;const held=new Promise(r=>resume=r),startedPromise=new Promise(r=>started=r);
afterRequest=async items=>{if(items.some(x=>x.kind==='profile_manifest'&&x.generation===4)){started();await held}};
const oldFlight=flushPointerOutbox(env,p,'portal',fake);await startedPromise;
profile(5,'avatar-replacement',3);
assert.equal((await flushPointerOutbox(env,p,'portal',fake)).acked,1);
resume();await oldFlight;afterRequest=null;
assert.equal([...index.values()].find(r=>r.kind==='profile_manifest').generation,5);
assert.equal(rows(portal).find(r=>r.kind==='profile_manifest').ack_generation,5);
portal.prepare('DELETE FROM portal_server_profiles WHERE account_id=?').run(user);
assert.equal((await flushPointerOutbox(env,p,'portal',fake)).acked,2);
assert([...index.values()].filter(x=>x.kind.startsWith('profile_')).every(x=>x.tombstone&&x.target_id===null));
// Console run pointer and deletion, no fake content hash/size.
consoleDB.prepare('INSERT INTO server_run_drive(pipeline,run,creation_instance,creator_id,source_head,storage_identity,folder_id,layout_json,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)').run('video',run,instance,'e'.repeat(64),'f'.repeat(40),identity,'run-folder',JSON.stringify({manifest:'run-manifest'}),time,time);
assert.equal(rows(consoleDB).length,0);
consoleDB.prepare("UPDATE server_run_drive SET status='active'").run();
assert.equal((await flushConsole(workerEnv,c,'console',()=>{throw Error('must use private RPC')})).acked,2);
const runPointer=[...index.values()].find(r=>r.kind==='run_folder');assert.equal(runPointer.target_id,'run-folder');assert.equal(runPointer.checksum_sha256,null);
assert.equal([...index.values()].find(r=>r.kind==='run_manifest').parent_scope_hash,runPointer.scope_hash);
// Native upload receipt only, not staging/session ciphertext/URL/file name.
orch.prepare("INSERT INTO orch_native_uploads(upload_id,job_id,lease_epoch,account_id,run_id,source_head,source_revision,creation_instance,creator_id,storage_identity,folder_id,container_id,kind,filename,mime_type,sha256,md5,size_bytes,public_safe,file_id,receipt,offset,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(upload,'job',1,user,run,'f'.repeat(40),2,instance,'e'.repeat(64),identity,'run-folder','artifact-container','art','private-filename.png','image/png',sha,'1'.repeat(32),70,1,'opaque-artifact-id','private-session-receipt',70,'uploading',time);
assert.equal(rows(orch).length,0);
orch.prepare("UPDATE orch_native_uploads SET status='ready',receipt=NULL,view_link='https://drive.google.com/file/d/opaque-artifact-id/view'").run();
assert.equal((await flushOrch(workerEnv,o,'orchestrator',()=>{throw Error('must use private RPC')})).acked,1);
const file=[...index.values()].find(r=>r.kind==='artifact_file');assert.equal(file.target_id,'opaque-artifact-id');assert.equal(file.checksum_sha256,sha);assert.equal(file.parent_scope_hash,runPointer.scope_hash);
const transferId='5'.repeat(64),artifactId='6'.repeat(64);
orch.prepare("INSERT INTO orch_transfers(transfer_id,job_id,account_id,run_id,step_id,generation,lease_epoch,agent,input_digest,sha256,size_bytes,mime_type,chunk_size,source_revision,source_head,source_artifact_ids,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(transferId,'job',user,run,'art',1,1,'Claude',sha,sha,70,'image/png',70,3,'f'.repeat(40),'[]',time);
orch.prepare("INSERT INTO orch_central_transfer_scopes(transfer_id,creation_instance,creator_id,storage_identity) VALUES(?,?,?,?)").run(transferId,instance,'e'.repeat(64),identity);
orch.prepare("INSERT INTO orch_artifact_manifests(artifact_id,transfer_id,job_id,account_id,run_id,step_id,generation,lease_epoch,agent,input_digest,sha256,size_bytes,mime_type,storage_ref,source_head,source_revision,source_artifact_ids,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(artifactId,transferId,'job',user,run,'art',1,1,'Claude',sha,sha,70,'image/png','7'.repeat(64),'f'.repeat(40),3,'[]',time);
assert.equal((await flushOrch(workerEnv,o,'orchestrator')).acked,1);
assert.equal([...index.values()].find(r=>r.kind==='artifact_manifest').target_id,'7'.repeat(64));
orch.prepare('DELETE FROM orch_native_uploads WHERE upload_id=?').run(upload);
assert.equal((await flushOrch(workerEnv,o,'orchestrator')).acked,1);
assert.equal([...index.values()].find(r=>r.kind==='artifact_file').tombstone,true);
consoleDB.prepare("UPDATE server_run_drive SET status='trashed'").run();
assert.equal((await flushConsole(workerEnv,c,'console',()=>{throw Error('must use private RPC')})).acked,2);
assert.equal([...index.values()].find(r=>r.kind==='run_folder').tombstone,true);
console.log('PASS: D1 transactional coalescing, explicit metadata-only batches, no idle/off provider calls, lost ACK idempotence, stale CAS, tombstones, rate horizon, provider/secret/input bounds, native/run/profile exact pointer custody.');
