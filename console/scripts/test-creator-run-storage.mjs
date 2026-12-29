import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {creatorRunStorageTest} from '../worker/creator-run-storage.js';
const digest=async a=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(a)))).toString('hex');
const folderType='application/vnd.google-apps.folder';
const profile='googledrive_fixture_a',email='a@example.test',root='root-fixture-a',key='key-fixture-a';
const other='googledrive_fixture_b';
const scope={pipeline:'video',run:'fixture-run',profile,creation_instance:'a'.repeat(32),creator_id:await digest(['workflow-run-creator-v1',root,email]),source_head:'b'.repeat(40),key_created:'generation'};
function wrap(raw){return {prepare(sql){const p=raw.prepare(sql),bind=(...a)=>({first:async()=>p.get(...a),all:async()=>({results:p.all(...a)}),run:async()=>({meta:p.run(...a)})});return {bind,...bind()}}}}
async function fixture(){
 const raw=new DatabaseSync(':memory:'),portal=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 portal.exec("CREATE TABLE run_ownership(pipeline TEXT,run TEXT,creation_instance TEXT,creator_id TEXT,status TEXT); CREATE TABLE run_ownership_deletions(pipeline TEXT,run TEXT,creation_instance TEXT,creator_id TEXT,deletion_commit TEXT)");
 const creator=await digest(['workflow-run-creator-v1',root,email]);
 portal.prepare('INSERT INTO run_ownership VALUES(?,?,?,?,?)').run(scope.pipeline,scope.run,scope.creation_instance,creator,'verified');

 for(const p of [{profile,email,root,key},{profile:other,email:'b@example.test',root:'root-b',key:'key-b'}]){
  raw.prepare("INSERT INTO drive_profiles(id,email,label,payload,updated,active) VALUES(?,?,?,'{}',?,1)").run(p.profile,p.email,p.profile,new Date().toISOString());
  raw.prepare("INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)").run(p.profile,p.email,'f'.repeat(64),p.root,p.key,'generation');
  raw.prepare("INSERT INTO monitor_permissions(profile,email,mode,updated) VALUES(?,?,'full',?)").run(p.profile,p.email,new Date().toISOString());
 }
 raw.prepare("INSERT OR REPLACE INTO workspace(id,payload,updated) VALUES('drive_roster','{}',?)").run(new Date().toISOString());
 const env={DB:wrap(raw),WORKFLOW_DB:wrap(portal)};
 const owner={type:'user',role:'owner',emailAddress:email,id:'owner'};
 const files=new Map([[root,{id:root,name:'subhajit-workflow',mimeType:folderType,ownedByMe:true,shared:false,trashed:false,parents:['drive-root'],description:'',permissions:[owner]}]]);
 const calls=[];let seq=0,afterCreateFailure=false;
 const dep={accounts:async()=>[{word_id:profile,id:'conn-a'},{word_id:other,id:'conn-b'}],call:async(_env,acc,slug,args)=>{
  calls.push({acc:acc.id,slug,args});assert.equal(acc.id,'conn-a');
  if(slug==='GOOGLEDRIVE_GET_ABOUT')return {user:{emailAddress:email}};
  if(slug==='GOOGLEDRIVE_GET_FILE_METADATA')return {...files.get(args.fileId)};
  if(slug==='GOOGLEDRIVE_LIST_PERMISSIONS')return {permissions:files.get(args.fileId).permissions};
  if(slug==='GOOGLEDRIVE_FIND_FILE')return {files:[...files.values()].filter(x=>x.parents.includes(root)&&args.q.includes("name = '"+x.name+"'")&&!x.trashed)};
  if(slug==='GOOGLEDRIVE_CREATE_FILE'){
   assert.deepEqual(args.parents,[root]);assert.equal(args.mimeType,folderType);
   const id='run-folder-'+(++seq);files.set(id,{id,name:args.name,description:args.description,parents:[root],ownedByMe:true,shared:false,trashed:false,mimeType:folderType,permissions:[owner]});
   if(afterCreateFailure)throw Error('simulated response deadline');
   return {id};
  }
  if(slug==='GOOGLEDRIVE_CREATE_PERMISSION'){
   assert.notEqual(args.file_id,root);assert.notEqual(args.file_id,key);assert.deepEqual({type:args.type,role:args.role,discover:args.allow_file_discovery},{type:'anyone',role:'reader',discover:false});
   const f=files.get(args.file_id);f.permissions.push({id:'share',type:'anyone',role:'reader',allowFileDiscovery:false});f.shared=true;return {id:'share'};
  }
  if(slug==='GOOGLEDRIVE_TRASH_FILE'){assert.notEqual(args.file_id,root);assert.notEqual(args.file_id,key);files.get(args.file_id).trashed=true;return {id:args.file_id,trashed:true}}
  assert.fail(slug);
 }};
 return {raw,portal,env,dep,calls,files,failAfterCreate(){afterCreateFailure=true},readyAfterCreate(){afterCreateFailure=false}};
}
test('creator-only managed folder shares viewer link, never root/key, retries without duplicates, exact trash',async()=>{
 const f=await fixture();
 const result=await creatorRunStorageTest(f.env,scope,false,f.dep);assert.equal(result.ready,true);assert.match(result.link,/run-folder-1$/);
 assert.equal((await creatorRunStorageTest(f.env,scope,false,f.dep)).ready,true);
 assert.equal(f.calls.filter(c=>c.slug==='GOOGLEDRIVE_CREATE_FILE').length,1);
 assert.equal(f.calls.filter(c=>c.slug==='GOOGLEDRIVE_CREATE_PERMISSION').length,1);
 await assert.rejects(creatorRunStorageTest(f.env,scope,true,f.dep));
 f.portal.prepare('INSERT INTO run_ownership_deletions VALUES(?,?,?,?,?)').run(scope.pipeline,scope.run,scope.creation_instance,scope.creator_id,scope.source_head);
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));
 assert.equal((await creatorRunStorageTest(f.env,scope,true,f.dep)).trashed,true);
 assert.equal((await creatorRunStorageTest(f.env,scope,true,f.dep)).trashed,true);
 assert.equal(f.calls.filter(c=>c.slug==='GOOGLEDRIVE_TRASH_FILE').length,1);
 assert.equal(f.files.get(root).shared,false);
});
test('other Full account, pending ownership, missing grants and shared root fail before any write',async()=>{
 const f=await fixture();
 await assert.rejects(creatorRunStorageTest(f.env,{...scope,profile:other},false,f.dep));
 f.portal.exec("UPDATE run_ownership SET status='pending'");
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));
 f.portal.exec("UPDATE run_ownership SET status='verified'");
 f.raw.prepare("UPDATE monitor_permissions SET mode='read_only' WHERE profile=?").run(profile);
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));
 f.raw.prepare("UPDATE monitor_permissions SET mode='full' WHERE profile=?").run(profile);
 f.files.get(root).shared=true;await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));
 assert.equal(f.calls.filter(c=>/CREATE_|TRASH_/.test(c.slug)).length,0);
});
test('unknown same-name folder never adopted or shared; timeout retries reconcile marker without duplicate',async()=>{
 const f=await fixture();
 f.files.set('old',{id:'old',name:scope.run,description:'unrelated',parents:[root],ownedByMe:true,shared:false,trashed:false,mimeType:folderType,permissions:[{type:'user',role:'owner',emailAddress:email}]});
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));
 assert.equal(f.calls.filter(c=>c.slug==='GOOGLEDRIVE_CREATE_PERMISSION').length,0);
 f.files.delete('old');f.failAfterCreate();
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep)); // bounded cooldown
 f.raw.exec('UPDATE creator_run_drive SET lease_until=0');f.readyAfterCreate();
 assert.equal((await creatorRunStorageTest(f.env,scope,false,f.dep)).ready,true);
 assert.equal(f.calls.filter(c=>c.slug==='GOOGLEDRIVE_CREATE_FILE').length,1);
});

test('verified deleted instance without folder proves scoped absence; cannot create late',async()=>{const f=await fixture();f.portal.prepare('INSERT INTO run_ownership_deletions VALUES(?,?,?,?,?)').run(scope.pipeline,scope.run,scope.creation_instance,scope.creator_id,scope.source_head);await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));assert.equal((await creatorRunStorageTest(f.env,scope,true,f.dep)).trashed,true);assert.equal(f.calls.filter(c=>/CREATE_|TRASH_/.test(c.slug)).length,0)});

test('ambiguous create not yet visible cannot cause duplicate after cooldown; rotation same file fails',async()=>{const f=await fixture();f.failAfterCreate();await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));const entry=f.files.get('run-folder-1');f.files.delete('run-folder-1');f.raw.exec('UPDATE creator_run_drive SET lease_until=0');f.readyAfterCreate();await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));assert.equal(f.calls.filter(c=>c.slug==='GOOGLEDRIVE_CREATE_FILE').length,1);f.files.set(entry.id,entry);f.raw.prepare('UPDATE drive_access_keys SET created=? WHERE profile=?').run('new-generation',profile);await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));assert.equal((await creatorRunStorageTest(f.env,{...scope,key_created:'new-generation'},false,f.dep)).ready,true);});

test('new provider alias maps transport only; registered creator, role and rotation gates stay exact',async()=>{
 const f=await fixture(),mapped={id:'new-provider-connection',word_id:'googledrive_new_project_alias',registeredProfile:profile};let maps=0;
 const dep={registeredAccount:async(_env,reg)=>{maps++;assert.deepEqual(reg,{profile,email,folder_id:root,key_file_id:key});return mapped},call:async(env,account,slug,args)=>{
  assert.deepEqual(account,mapped);return f.dep.call(env,{...account,id:'conn-a'},slug,args);
 }};
 const result=await creatorRunStorageTest(f.env,scope,false,dep);assert.equal(result.ready,true);
 const record=f.raw.prepare('SELECT profile,creator_id,root_id FROM creator_run_drive').get();assert.deepEqual({...record},{profile,creator_id:scope.creator_id,root_id:root});
 let n=maps;await assert.rejects(creatorRunStorageTest(f.env,{...scope,profile:other},false,dep));assert.equal(maps,n,'another Full owner does not reach transport mapping');
 f.raw.prepare("UPDATE monitor_permissions SET mode='read_only' WHERE profile=?").run(profile);
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,dep));assert.equal(maps,n);
 f.raw.prepare("UPDATE monitor_permissions SET mode='full' WHERE profile=?").run(profile);
 f.raw.prepare('UPDATE drive_access_keys SET created=? WHERE profile=?').run('rotated',profile);
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,dep));assert.equal(maps,n);
 assert.equal((await creatorRunStorageTest(f.env,{...scope,key_created:'rotated'},false,dep)).ready,true);
 assert.equal(f.calls.filter(c=>c.slug==='GOOGLEDRIVE_CREATE_FILE').length,1);
 const m=maps;await assert.rejects(creatorRunStorageTest(f.env,{...scope,key_created:'rotated'},false,{...dep,registeredAccount:async()=>({...mapped,registeredProfile:other})}));
 assert.equal(maps,m);
 f.portal.prepare('INSERT INTO run_ownership_deletions VALUES(?,?,?,?,?)').run(scope.pipeline,scope.run,scope.creation_instance,scope.creator_id,scope.source_head);
 assert.equal((await creatorRunStorageTest(f.env,{...scope,key_created:'rotated'},true,dep)).trashed,true);
 assert.equal(f.calls.filter(c=>c.slug==='GOOGLEDRIVE_TRASH_FILE').length,1);
});

test('exact dedicated membership permits creator storage without any old For You roster; disconnect denies',async()=>{
 const f=await fixture();f.env.WORKFLOW_DRIVE_PROVIDER={};
 f.raw.prepare("DELETE FROM workspace WHERE id='drive_roster'").run();
 f.raw.prepare("INSERT INTO workflow_drive_membership VALUES(?,?,?,?,?,1,1)").run(profile,email,root,scope.key_created,Date.now());
 assert.equal((await creatorRunStorageTest(f.env,scope,false,f.dep)).ready,true);
 f.raw.prepare("UPDATE workflow_drive_membership SET connected=0 WHERE profile=?").run(profile);
 const before=f.calls.length;
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));assert.equal(f.calls.length,before);
 f.raw.prepare("INSERT INTO workspace VALUES('drive_roster','{}',?)").run(new Date().toISOString());
 await assert.rejects(creatorRunStorageTest(f.env,scope,false,f.dep));assert.equal(f.calls.length,before);
 f.raw.prepare("UPDATE workflow_drive_membership SET connected=1,observed_at=? WHERE profile=?").run(Date.now(),profile);
 f.portal.prepare('INSERT INTO run_ownership_deletions VALUES(?,?,?,?,?)').run(scope.pipeline,scope.run,scope.creation_instance,scope.creator_id,scope.source_head);
 assert.equal((await creatorRunStorageTest(f.env,scope,true,f.dep)).trashed,true);
});
