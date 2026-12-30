import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {creatorRunStorageTest,creatorRunStorageStatus,creatorRunStorageConnection,healthyDriveContinuation} from '../worker/creator-run-storage.js';
const profile='googledrive_creator',email='creator@example.test',key='private-auth-key',root='creator-private-root',identity='1'.repeat(64),otherIdentity='2'.repeat(64);
const scope={pipeline:'video',run:'fixture',creation_instance:'a'.repeat(32),profile,key_created:'generation',creator_id:createHash('sha256').update(JSON.stringify(['workflow-run-creator-v1',root,email])).digest('hex'),source_head:'b'.repeat(40)};
const pending={ready:false,continuationRequired:true};
const adapter=(db,counter)=>({prepare(sql){const p=db.prepare(sql),bind=(...a)=>({first:async()=>{counter.n++;const result=p.get(...a)??null;counter.after?.(sql,result);return result},all:async()=>{counter.n++;return {results:p.all(...a)}},run:async()=>{counter.n++;return {meta:p.run(...a)}}});return {bind,...bind()}}});
function fixture(){
 const db=new DatabaseSync(':memory:'),portal=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 portal.exec(readFileSync(new URL('../../portal/migrations/0011_run_ownership.sql',import.meta.url),'utf8'));
 const now=Date.now(),stamp=new Date(now).toISOString();
 db.prepare("INSERT INTO drive_profiles(id,email,label,payload,updated,active) VALUES(?,?,?,'{}',?,1)").run(profile,email,'Creator',stamp);
 db.prepare('INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)').run(profile,email,'f'.repeat(64),root,key,'generation');
 db.prepare("INSERT INTO monitor_permissions(profile,email,mode,updated) VALUES(?,?,'full',?)").run(profile,email,stamp);
 db.prepare('INSERT INTO workflow_drive_membership(profile,email,folder_id,key_created,observed_at,connected,managed) VALUES(?,?,?,?,?,1,1)').run(profile,email,root,'generation',now);
 const receipt=s=>{portal.prepare("INSERT INTO run_ownership(pipeline,run,creation_instance,creator_id,drive_profile,base_head,state_sha256,created,status) VALUES(?,?,?,?,?,?,?,0,'pending')").run(s.pipeline,s.run,s.creation_instance,s.creator_id,profile,'c'.repeat(40),'d'.repeat(64));portal.prepare("UPDATE run_ownership SET status='verified',creation_commit=?,verified=1 WHERE pipeline=? AND run=? AND creation_instance=?").run('b'.repeat(40),s.pipeline,s.run,s.creation_instance)};
 receipt(scope);
 const tombstone=s=>portal.prepare('INSERT INTO run_ownership_deletions(pipeline,run,creation_instance,creator_id,base_head,deletion_commit,revision,deleted) VALUES(?,?,?,?,?,?,1,2)').run(s.pipeline,s.run,s.creation_instance,s.creator_id,'b'.repeat(40),s.source_head);
 const calls=[],files=new Map(),layouts=new Map();let serial=0,currentIdentity=identity,down=false,lost=false,hidden=false,foreign=false,quota=100,layoutLost=false;
 const rpc={async serverStorageIdentity(){if(down)throw Error('unavailable');return {ready:true,identity:currentIdentity,availableBytes:quota}},async serverStorageRun(s,verb,args){calls.push({s,verb,args});if(down||args.expectedIdentity!==currentIdentity||quota===0&&['reserve','reserveLayout','create','createLayout'].includes(verb))throw Error('unavailable');assert.deepEqual(Object.keys(s).sort(),['creation_instance','pipeline','run']);const id=args.folderId;const out=(state,folderId)=>({state,identity:currentIdentity,...(folderId?{folderId}:{})});if(verb==='prepare'){if(foreign)return out('ready','unknown-folder');return out('missing')}if(verb==='reserve')return {identity:currentIdentity,folderId:'central-'+(++serial)};if(verb==='inspect'){if(hidden)return out('missing',id);return out(files.get(id)||'missing',id)}if(verb==='create'){assert(id.startsWith('central-'));assert(!files.has(id));files.set(id,'ready');if(lost)throw Error('response lost');return out('ready',id)}if(verb==='reserveLayout'){assert.equal(files.get(id),'ready');return {...out('reserved',id),layout:Object.fromEntries(['thumbnails','captions','packages','videos','temporary','manifest'].map(k=>[k,id+'-'+k]))}}if(verb==='inspectLayout'){return {...out(layouts.get(id)||'missing',id),layout:args.layout}}if(verb==='createLayout'){assert.equal(files.get(id),'ready');layouts.set(id,layoutLost?'partial':'ready');if(layoutLost)throw Error('layout response lost');return {...out('ready',id),layout:args.layout}}if(verb==='trash'){assert.equal(files.get(id),'ready');files.set(id,'trashed');return out('trashed',id)}throw Error('unexpected verb')}};
 const counter={n:0,max:0};const env={DB:adapter(db,counter),WORKFLOW_DB:adapter(portal,counter),WORKFLOW_DRIVE_PROVIDER:rpc,SERVER_DRIVE_STORAGE_ENABLED:'true'};
 const call=async(s=scope,trash=false,explicitRepair=false)=>{counter.n=0;try{return await creatorRunStorageTest(env,s,trash,{serverStorage:rpc,explicitRepair,accounts:async()=>assert.fail('must not use personal Drive')})}finally{counter.max=Math.max(counter.max,counter.n);assert(counter.n<40,'central D1 query budget exceeded: '+counter.n)}};
 const complete=async(s=scope)=>{for(let phase=0;phase<5;phase++){const result=await call(s);if(result.ready===true)return result;assert.deepEqual(result,pending)}assert.fail('bounded phases did not converge')};
 const row=(s=scope)=>db.prepare('SELECT * FROM server_run_drive WHERE pipeline=? AND run=? AND creation_instance=?').get(s.pipeline,s.run,s.creation_instance);
 return {db,portal,env,receipt,tombstone,calls,files,call,complete,row,counter,change:{identity:v=>currentIdentity=v,down:v=>down=v,lost:v=>lost=v,hidden:v=>hidden=v,foreign:v=>foreign=v,quota:v=>quota=v,layoutLost:v=>layoutLost=v},close(){db.close();portal.close()}};
}
test('central create exact generation, owner only, private, idempotent and exact tombstone',async()=>{const f=fixture();try{
 assert.deepEqual(await f.call(),pending);assert.equal(f.row().status,'pending');assert.equal((await creatorRunStorageConnection(f.env,scope)).serverConnected,false);assert.equal(f.calls.filter(x=>x.verb==='create').length,0);assert.deepEqual(await f.complete(),{ready:true});assert.equal(f.row().status,'active');assert.equal((await creatorRunStorageConnection(f.env,scope)).serverConnected,true);assert.equal(f.row().source_head,'b'.repeat(40));assert.equal(f.row().storage_identity,identity);assert.equal(f.row().folder_id,'central-1');assert.equal(Object.keys(JSON.parse(f.row().layout_json)).length,6);assert.equal(f.row().layout_attempted,1);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM creator_run_drive').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM managed_drive_run_folders').get().n,0);
 assert.equal(await creatorRunStorageStatus(f.env,scope),'active');assert.deepEqual(await f.call(),{ready:true});assert.equal(f.calls.filter(x=>x.verb==='create').length,1);
 await assert.rejects(f.call({...scope,creator_id:'9'.repeat(64)}));await assert.rejects(f.call(scope,true));
 const deletion={...scope,source_head:'e'.repeat(40)};f.tombstone(deletion);await assert.rejects(f.call(scope,true));assert.deepEqual(await f.call(deletion,true),{trashed:true});assert.deepEqual(await f.call(deletion,true),{trashed:true});assert.equal(f.calls.filter(x=>x.verb==='trash').length,1);
 const replacement={...scope,creation_instance:'b'.repeat(32)};f.receipt(replacement);assert.deepEqual(await f.complete(replacement),{ready:true});assert.notEqual(f.row(replacement).folder_id,f.row().folder_id);console.log('Maximum per-phase D1 queries (both DBs):',f.counter.max);
 assert.throws(()=>f.db.prepare('UPDATE server_run_drive SET folder_id=? WHERE creation_instance=?').run('other',replacement.creation_instance));
 }finally{f.close()}});
test('provider unavailable locks mode; wrong identity, quota, role, stale grant and unsolicited folder fail closed',async()=>{const f=fixture();try{
 f.change.down(true);await assert.rejects(f.call());assert.equal(f.row().status,'pending');f.env.SERVER_DRIVE_STORAGE_ENABLED='false';f.change.down(false);await assert.rejects(f.call());assert.equal(f.calls.length,0);f.env.SERVER_DRIVE_STORAGE_ENABLED='true';
 f.change.foreign(true);await assert.rejects(f.call());assert.equal(f.row().folder_id,null);f.change.foreign(false);f.change.identity(otherIdentity);await assert.rejects(f.call());f.change.identity(identity);
 f.change.quota(0);await assert.rejects(f.call());assert.equal(f.row().folder_id,null);f.change.quota(100);
 f.db.prepare("UPDATE monitor_permissions SET mode='read_only'").run();await assert.rejects(f.call());f.db.prepare("UPDATE monitor_permissions SET mode='full'").run();
 f.db.prepare('UPDATE workflow_drive_membership SET observed_at=0').run();await assert.rejects(f.call());f.db.prepare('UPDATE workflow_drive_membership SET observed_at=?').run(Date.now());
 assert.deepEqual(await f.complete(),{ready:true});assert.equal(f.calls.filter(x=>x.verb==='create').length,1);
 }finally{f.close()}});
test('lost response recovery exact reservation, no resend if still missing, mode exclusion',async()=>{const f=fixture();try{
 assert.deepEqual(await f.call(),pending);f.change.lost(true);await assert.rejects(f.call());const first=f.row();assert.equal(first.create_attempted,1);assert.equal(first.status,'pending');assert.equal(first.folder_id,'central-1');assert(first.lease_until>0);
 await assert.rejects(f.call());f.db.prepare('UPDATE server_run_drive SET lease_until=0').run();f.change.lost(false);f.change.hidden(true);await assert.rejects(f.call());assert.equal(f.calls.filter(x=>x.verb==='create').length,1);f.change.hidden(false);assert.deepEqual(await f.complete(),{ready:true});
 assert.throws(()=>f.db.prepare("INSERT INTO creator_run_drive(pipeline,run,creation_instance,creator_id,profile,root_id,folder_name,created,updated) VALUES(?,?,?,?,?,?,?,?,?)").run(scope.pipeline,scope.run,scope.creation_instance,scope.creator_id,profile,root,scope.run,0,0));
 }finally{f.close()}});

test('explicit human repair of missing reserved ID is duplicate-safe after uncertainty lease',async()=>{const f=fixture();try{
 assert.deepEqual(await f.call(),pending);f.change.lost(true);await assert.rejects(f.call());const before=f.row();assert.equal(before.create_attempted,1);
 await assert.rejects(f.call(scope,false,true)); // lease still protects an in-flight operation
 f.db.prepare('UPDATE server_run_drive SET lease_until=0').run();f.change.lost(false);f.files.delete(before.folder_id); // provider definitively reports the exact ID missing
 await assert.rejects(f.call()); // ordinary follow-up cannot retry an uncertain write
 assert.deepEqual(await f.call(scope,false,true),pending);
 const creates=f.calls.filter(x=>x.verb==='create');assert.equal(creates.length,2);assert.equal(creates[0].args.folderId,creates[1].args.folderId);assert.equal(f.calls.filter(x=>x.verb==='reserve').length,1);
 assert.deepEqual(await f.complete(),{ready:true});assert.equal(f.row().folder_id,before.folder_id);
 }finally{f.close()}});

test('layout ready requires all fixed children and manifest; partial repair only same IDs',async()=>{const f=fixture();try{
 for(let i=0;i<3;i++)assert.deepEqual(await f.call(),pending);f.change.layoutLost(true);await assert.rejects(f.call());const r=f.row();assert.equal(r.status,'pending');assert.equal(r.layout_attempted,1);assert.equal(f.calls.filter(x=>x.verb==='reserveLayout').length,1);assert.equal(f.calls.filter(x=>x.verb==='createLayout').length,1);
 f.db.prepare('UPDATE server_run_drive SET lease_until=0').run();f.change.layoutLost(false);assert.deepEqual(await f.complete(),{ready:true});assert.equal(f.row().layout_json,r.layout_json);assert.equal(f.calls.filter(x=>x.verb==='reserveLayout').length,1);const creates=f.calls.filter(x=>x.verb==='createLayout');assert.equal(creates.length,2);assert.deepEqual(creates[0].args.layout,creates[1].args.layout);assert.throws(()=>f.db.prepare('UPDATE server_run_drive SET layout_json=?').run('{}'));
 }finally{f.close()}});
test('grant revoked after provider create cannot publish readiness or resend; exact repair resumes',async()=>{const f=fixture();try{
 assert.deepEqual(await f.call(),pending);
 const rpc=f.env.WORKFLOW_DRIVE_PROVIDER,original=rpc.serverStorageRun;
 rpc.serverStorageRun=async(...args)=>{const v=await original(...args);if(args[1]==='create')f.db.prepare("UPDATE monitor_permissions SET mode='read_only'").run();return v};
 await assert.rejects(f.call());assert.equal(f.row().status,'pending');assert.equal(f.row().create_attempted,1);assert.equal(f.calls.filter(x=>x.verb==='create').length,1);
 await assert.rejects(f.call());f.db.prepare("UPDATE monitor_permissions SET mode='full'").run();f.db.prepare('UPDATE server_run_drive SET lease_until=0').run();rpc.serverStorageRun=original;
 assert.deepEqual(await f.complete(),{ready:true});assert.equal(f.calls.filter(x=>x.verb==='create').length,1);
 }finally{f.close()}});
test('registered root rebind between joined registration and canonical grant read denies before provider allocation',async()=>{const f=fixture();try{
 f.counter.after=sql=>{if(!sql.startsWith('SELECT k.email AS registered_email'))return;f.counter.after=null;f.db.prepare("UPDATE drive_access_keys SET folder_id='different-root'").run();f.db.prepare("UPDATE workflow_drive_membership SET folder_id='different-root'").run()};
 await assert.rejects(f.call());assert.equal(f.calls.length,0);assert.equal(f.row(),undefined);
 f.db.prepare('UPDATE drive_access_keys SET folder_id=?').run(root);f.db.prepare('UPDATE workflow_drive_membership SET folder_id=?').run(root);assert.deepEqual(await f.complete(),{ready:true});
 }finally{f.close()}});
test('pointer-index batch after central status publication stays within 40 D1 queries',async()=>{const f=fixture();try{
 for(let i=0;i<3;i++)assert.deepEqual(await f.call(),pending);
 const pendingPointer=f.db.prepare("INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,tombstone) VALUES('run_folder',?,'drive',?,?,0)");
 for(let i=0;i<8;i++)pendingPointer.run(JSON.stringify(['video','dummy'+i,'c'.repeat(32)]),identity,'dummy'+i);
 f.env.NEON_POINTERS_ENABLED='true';f.env.WORKFLOW_DRIVE_PROVIDER.serverStoragePointers=async(namespace,values)=>{assert.equal(namespace,'console');assert(values.length<=8);return {status:'ok',accepted:values.map((_,i)=>i)}};
 assert.deepEqual(await f.call(),{ready:true});assert(f.counter.n<40);console.log('Final phase with bounded pointer batch D1 queries:',f.counter.n);
 const deletion={...scope,source_head:'e'.repeat(40)};f.tombstone(deletion);assert.deepEqual(await f.call(deletion,true),{trashed:true});assert(f.counter.n<40);console.log('Trash with bounded pointer batch D1 queries:',f.counter.n);
 }finally{f.close()}});
test('healthy phase continuation yields exact human repair quote/scope only, never generic pending or deletion',async()=>{const f=fixture();try{
 const args=[scope.pipeline,scope.run,scope.creation_instance,scope.source_head,1];
 for(let phase=0;phase<3;phase++){
  const result=await f.call();assert.deepEqual(result,pending);
  assert.deepEqual(healthyDriveContinuation(result,...args),{drive_pending_reason:'continuation_required',drive_continuation:{action:'repair-drive',pipeline:'video',run:'fixture',creation_instance:scope.creation_instance,expected_head:scope.source_head,expected_revision:1,confirmed:true,public_safe:true,quote:'Repair Drive video/fixture'}});
 }
 assert.deepEqual(await f.call(),{ready:true});
 for(const q of [undefined,{ready:false},{ready:false,continuationRequired:false},{ready:true},{trashed:true},{error:'ambiguous'}])assert.deepEqual(healthyDriveContinuation(q,...args),{});
 assert.deepEqual(healthyDriveContinuation(pending,scope.pipeline,scope.run,scope.creation_instance,scope.source_head,0),{});
 assert.deepEqual(healthyDriveContinuation(pending,scope.pipeline,scope.run,'wrong',scope.source_head,1),{});
 }finally{f.close()}});
