import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {writeServerProfile,readServerProfileAvatar,readOwnProfileRecord,serverProfileRow} from '../worker/server-profile-storage.js';
import {profile,avatar} from '../worker/profile.js';
import {sessionHash} from '../worker/auth.js';
import {projectRunCreator,readRunCreatorAvatar} from '../../console/worker/run-creators-read.js';
const raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON');
for(const f of ['0008_run_creators.sql','0010_key_auth.sql','0011_run_ownership.sql','0016_profile_avatar_limit.sql','0019_server_profiles.sql','0022_profile_continuations.sql'])raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const db={prepare(sql){const make=(params=[])=>({bind:(...p)=>make(p),first:async()=>raw.prepare(sql).get(...params)??null,run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return make()}};
const now=()=>Math.floor(Date.now()/1000),id='A'.repeat(22),other='B'.repeat(22),identity='f'.repeat(64),origin='https://workflow.example.test',sha=v=>createHash('sha256').update(v).digest('hex');
const env={WORKFLOW_DB:db,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'a3'.repeat(32),SERVER_DRIVE_PROFILE_STORAGE_ENABLED:'false',CONSOLE_SHARED:{workflowKeyGrant:async b=>({...b,ownerRef:sha(b.profile),access:'full'})}};
function account(account,status,access){
 const token=account[0].repeat(43),drive='googledrive_'+account;
 raw.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,?,?,1,?,?)").run(account,account[0].toLowerCase()+'@example.test',drive,sha(drive),status,access,now(),now());
 raw.prepare("INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)").run(sessionHash(env,token),account,'fixture-key',now()+3600,now());
 return {id:account,status,access,revision:1,email:account[0].toLowerCase()+'@example.test',drive_profile:drive,owner_ref:sha(drive),key_created:'fixture-key',cookie:'__Host-pidailey_workflow='+token}
}
const a=account(id,'approved','full'),b=account(other,'pending','none');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGMUmhTAwMDAxMDAwMDAAAALXAD4Bv47zwAAAABJRU5ErkJggg==','base64');
raw.prepare('INSERT INTO portal_key_account_profiles(account_id,username,avatar_mime,avatar_bytes,updated) VALUES(?,?,?,?,?)').run(id,'Legacy','image/png',png,now());
const original=raw.prepare('SELECT * FROM portal_key_account_profiles WHERE account_id=?').get(id);
const folders=new Map(),files=new Map(),calls=[];let serial=0,failRead=false,losePut=false,loseBeforePut=false,loseBeforeFolder=false,inspectFailure=false,corruptBytes=false,afterGet=null;
const mock={
 async serverStorageIdentity(){return {ready:true,identity,availableBytes:10485760}},
 async serverStorageProfile(scope,verb,args){
  assert.deepEqual(Object.keys(scope),['accountId']);assert([id,other].includes(scope.accountId));assert.equal(args.expectedIdentity,identity);calls.push([scope.accountId,verb,args.kind]);
  const folder=folders.get(scope.accountId);let r={identity};
  if(verb==='prepare')return folder?{...r,state:'ready',folderId:folder}:{...r,state:'missing'};
  if(verb==='reserve')return {...r,folderId:'folder-'+(++serial)};
  if(verb==='inspect')return {...r,folderId:args.folderId,state:folder===args.folderId?'ready':'missing'};
  if(verb==='create'){assert(!folder);if(loseBeforeFolder){loseBeforeFolder=false;throw Error('before create')}folders.set(scope.accountId,args.folderId);return {...r,folderId:args.folderId,state:'ready'}}
  assert.equal(folder,args.folderId);
  if(verb==='reserve-object')return {...r,fileId:'file-'+(++serial)};
  if(verb==='inspect-object'){
   if(inspectFailure)throw Error('unknown missing state');const file=files.get(args.fileId);
   if(file){assert.equal(file.account,scope.accountId);for(const k of ['sha256','size','kind','revision','mime','folderId'])assert.equal(file.args[k],args[k])}
   return {...r,fileId:args.fileId,state:file?'ready':'missing'};
  }
  if(verb==='put-object'){
   if(loseBeforePut){loseBeforePut=false;throw Error('before put')}
   assert(!files.has(args.fileId));assert.equal(sha(args.bytes),args.sha256);assert.equal(args.bytes.length,args.size);
   files.set(args.fileId,{account:scope.accountId,args:{...args,bytes:undefined},bytes:Uint8Array.from(args.bytes)});
   if(losePut){losePut=false;throw Error('lost ack')}
   return {...r,fileId:args.fileId,state:'ready'};
  }
  assert.equal(verb,'get-object');const file=files.get(args.fileId);assert.equal(file.account,scope.accountId);
  for(const k of ['sha256','size','kind','revision','mime','folderId'])assert.equal(file.args[k],args[k]);
  if(failRead)throw Error('read unavailable');
  if(afterGet)await afterGet(args);
  const bytes=Uint8Array.from(file.bytes);if(corruptBytes)bytes[0]^=1;
  return {...r,fileId:args.fileId,bytes};
 }
};
const check=async()=>true;
const phase=(acct,change,recheck=check,continuation=null)=>writeServerProfile(env,acct,change,recheck,sessionHash(env,acct.cookie.split('=')[1]),mock,continuation);
const put=async(acct,change,recheck=check)=>{let continuation=null;for(let i=0;i<15;i++){const r=await phase(acct,change,recheck,continuation);if(r.status!=='pending')return r;assert.match(r.continuation,/^[a-f0-9]{64}$/);continuation=r.continuation}throw Error('Too many phases')};
assert.deepEqual(await readOwnProfileRecord(db,id).then(x=>({username:x.username,hasAvatar:x.hasAvatar})),{username:'Legacy',hasAvatar:true});
await assert.rejects(put(a,{username:'Disabled'}));assert.equal(calls.length,0);
env.SERVER_DRIVE_PROFILE_STORAGE_ENABLED='true';
assert.deepEqual(await put(a,{username:'Current'}),{username:'Current',hasAvatar:true});
let row=await serverProfileRow(db,id);
assert.equal(row.profile_revision,2);assert.equal(row.avatar_revision,1);
assert.deepEqual(Buffer.from((await readServerProfileAvatar(env,row,mock)).bytes),png);
assert.deepEqual(raw.prepare('SELECT * FROM portal_key_account_profiles WHERE account_id=?').get(id),original,'legacy data untouched after verified migration');
const manifest=JSON.parse(Buffer.from(files.get(row.manifest_id).bytes).toString());
assert.equal(manifest.accountId,id);assert.equal(manifest.username,'Current');assert.equal(manifest.avatar.sha256,row.avatar_sha256);
const count=calls.length;
assert.deepEqual(await put(a,{username:'Current'}),{username:'Current',hasAvatar:true});assert.equal(calls.length,count,'same value no provider writes or reads');
loseBeforeFolder=true;await assert.rejects(put(b,{username:'PendingUser'}));
const reservedFolder=(await serverProfileRow(db,other)).folder_id;
assert(reservedFolder);assert.equal((await serverProfileRow(db,other)).folder_attempted,1);assert(!folders.has(other));
assert.deepEqual(await put(b,{username:'PendingUser'}),{username:'PendingUser',hasAvatar:false});
assert.equal((await serverProfileRow(db,other)).folder_id,reservedFolder,'recovery uses the exact reserved ID');
assert.notEqual((await serverProfileRow(db,other)).folder_id,row.folder_id);
const request=(who,m='GET',data)=>new Request(origin+'/api/profile',{method:m,headers:{cookie:who.cookie,...(m==='POST'?{origin,'content-type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});
assert.deepEqual(await (await profile(request(a),env)).json(),{username:'Current',hasAvatar:true});
assert.deepEqual(await (await profile(request(b),env)).json(),{username:'PendingUser',hasAvatar:false});
// Unconfigured real provider must not seek user-owned fallback or expose legacy.
env.SERVER_DRIVE_PROFILE_STORAGE_ENABLED='false';
assert.equal((await profile(request(a,'POST',{username:'NoFallback'}),env)).status,503);
assert.equal((await avatar(request(a),env)).status,503);
assert.deepEqual(await (await profile(request(a),env)).json(),{username:'Current',hasAvatar:true});
env.SERVER_DRIVE_PROFILE_STORAGE_ENABLED='true';
assert.equal((await profile(request(a,'POST',{username:'Unconfigured'}),env)).status,503);
assert.equal((await serverProfileRow(db,id)).username,'Current');
assert.deepEqual(raw.prepare('SELECT * FROM portal_key_account_profiles WHERE account_id=?').get(id),original);
// Verified creator membership and ACL projection use only committed central data.
const member={pipeline:'video',run:'fixture',creation_instance:'c'.repeat(32),state_sha256:'e'.repeat(64)};
const fields=raw.prepare('PRAGMA table_info(portal_run_creators)').all().map(x=>x.name);
assert(fields.includes('account_id'));
raw.prepare("INSERT INTO portal_run_creators(pipeline,run,creation_instance,state_sha256,actor_kind,account_id,base_head,created) VALUES(?,?,?,?,?,?,?,?)").run(member.pipeline,member.run,member.creation_instance,member.state_sha256,'portal',id,'a'.repeat(40),now());
raw.prepare("UPDATE portal_run_creators SET status='verified',creation_commit=?,verified=? WHERE pipeline=? AND run=? AND creation_instance=?").run('b'.repeat(40),now(),member.pipeline,member.run,member.creation_instance);
const scope={pipeline:member.pipeline,run:member.run,creation_instance:member.creation_instance,version:row.avatar_revision};
const summary=await projectRunCreator(db,member);assert.equal(summary.username,'Current');assert(summary.avatar_url.endsWith('?v=1'));assert(!JSON.stringify(summary).includes(row.avatar_id));
const got=await readRunCreatorAvatar(db,scope,check,async()=>member,mock);assert.equal(got.status,200);assert.deepEqual(Buffer.from(got.bytes),png);
assert.equal((await readRunCreatorAvatar(db,scope,async()=>false,async()=>member,mock)).status,403);
corruptBytes=true;assert.equal((await readRunCreatorAvatar(db,scope,check,async()=>member,mock)).status,503);corruptBytes=false;
assert.equal((await readRunCreatorAvatar(db,scope,check,async()=>member,null)).status,503);
// Recheck viewer, exact canonical membership and creator grant after central
// remote bytes, not just before read.
let viewer=true;afterGet=()=>{viewer=false};
assert.equal((await readRunCreatorAvatar(db,scope,async()=>viewer,async()=>member,mock)).status,403);afterGet=null;
let sourceReads=0;
assert.equal((await readRunCreatorAvatar(db,scope,check,async()=>++sourceReads===1?member:{...member,state_sha256:'d'.repeat(64)},mock)).status,404);
afterGet=()=>raw.prepare("UPDATE portal_key_accounts SET access='none',revision=revision+1 WHERE id=?").run(id);
assert.equal((await readRunCreatorAvatar(db,scope,check,async()=>member,mock)).status,404);afterGet=null;
raw.prepare("UPDATE portal_key_accounts SET access='full',revision=revision+1 WHERE id=?").run(id);a.revision+=2;
// No mutation publishes after live grant changes or failed readback.
losePut=true;await assert.rejects(put(a,{username:'LostAck'}));assert.equal((await serverProfileRow(db,id)).username,'Current');
let puts=calls.filter(x=>x[1]==='put-object').length;
assert.deepEqual(await put(a,{username:'LostAck'}),{username:'LostAck',hasAvatar:true});assert.equal(calls.filter(x=>x[1]==='put-object').length,puts,'ambiguous acknowledgement only read back');
loseBeforePut=true;await assert.rejects(put(a,{username:'MissingBeforePut'}));
const absent=raw.prepare("SELECT file_id,attempted,verified FROM portal_server_profile_objects WHERE account_id=? AND kind='profile' AND revision=?").get(id,(await serverProfileRow(db,id)).profile_revision+1);
assert.equal(absent.attempted,1);assert.equal(absent.verified,0);assert(!files.has(absent.file_id));
puts=calls.filter(x=>x[1]==='put-object').length;
inspectFailure=true;await assert.rejects(put(a,{username:'MissingBeforePut'}));inspectFailure=false;
assert.equal(calls.filter(x=>x[1]==='put-object').length,puts,'untrusted missing response must not permit a write');
assert.deepEqual(await put(a,{username:'MissingBeforePut'}),{username:'MissingBeforePut',hasAvatar:true});
assert.equal((await serverProfileRow(db,id)).manifest_id,absent.file_id,'exact object ID recovered');
assert.equal(calls.filter(x=>x[1]==='put-object').length,puts+1);
failRead=true;await assert.rejects(put(a,{username:'ReadFail'}));failRead=false;assert.equal((await serverProfileRow(db,id)).username,'MissingBeforePut');
let allowed=true;afterGet=()=>{allowed=false};await assert.rejects(put(a,{username:'NoGrant'},async()=>allowed));afterGet=null;assert.equal((await serverProfileRow(db,id)).username,'MissingBeforePut');
afterGet=()=>{raw.prepare('DELETE FROM portal_key_sessions WHERE account_id=?').run(other)};
await assert.rejects(put(b,{username:'SessionGone'}));afterGet=null;
assert.equal((await serverProfileRow(db,other)).username,'PendingUser');
let resume,start;const held=new Promise(r=>resume=r),reading=new Promise(r=>start=r);
afterGet=async()=>{start();await held;};
const first=put(a,{username:'FirstWins'});await reading;
await assert.rejects(put(a,{username:'Concurrent'}));resume();await first;afterGet=null;
assert.equal((await serverProfileRow(db,id)).username,'FirstWins');
assert.deepEqual(await put(a,{avatar:null}),{username:'FirstWins',hasAvatar:false});row=await serverProfileRow(db,id);
assert.equal(row.avatar_revision,2);assert(!row.avatar_id);
assert.equal((await readRunCreatorAvatar(db,scope,check,async()=>member,mock)).status,404);
assert.deepEqual(await put(a,{avatar:{mime:'image/png',bytes:png}}),{username:'FirstWins',hasAvatar:true});
row=await serverProfileRow(db,id);assert.equal(row.avatar_revision,3);
assert.deepEqual(raw.prepare('SELECT * FROM portal_key_account_profiles WHERE account_id=?').get(id),original);
console.log('PASS: private central profile migration/immutable reads, no legacy falling back on disabled/unavailable, own/creator access, exact SHA, revoked/ambiguous upload and revision CAS; existing BLOB retained.');
