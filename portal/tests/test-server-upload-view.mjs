import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {serverStorageIdentity,serverStorageUploadView} from '../worker/server-storage-provider.js';
const env={SERVER_DRIVE_COMPOSIO_API_KEY:'synthetic-storage-key-only',SERVER_DRIVE_COMPOSIO_USER_ID:'server',SERVER_DRIVE_COMPOSIO_PROJECT_ID:'pr_test',SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID:'ac_test',SERVER_DRIVE_COMPOSIO_CONNECTION_ID:'ca_test',SERVER_DRIVE_OWNER_PERMISSION_ID:'owner',SERVER_DRIVE_ROOT_ID:'top',SERVER_DRIVE_RUN_ROOT_ID:'runs',SERVER_DRIVE_USER_ASSETS_ROOT_ID:'assets',SERVER_DRIVE_TEMP_ROOT_ID:'temps'};
const raw={pipeline:'video',run:'canary',creation_instance:'a'.repeat(32)},marker='Pidailey server run video/'+raw.run+' '+raw.creation_instance;
const folder=(id,name,parent,description)=>({id,name,mimeType:'application/vnd.google-apps.folder',parents:[parent],description,ownedByMe:true,shared:false,trashed:false});
const root=name=>'Pidailey dedicated server storage v1: '+name;
const file={id:'exact-final',name:'final-output.mp4',mimeType:'video/mp4',parents:['video-folder'],ownedByMe:true,shared:false,trashed:false,size:'1234567',sha256Checksum:'b'.repeat(64),copyRequiresWriterPermission:false,capabilities:{canDownload:true},downloadRestrictions:{itemDownloadRestriction:{restrictedForReaders:false,restrictedForWriters:false},effectiveDownloadRestrictionWithContext:{restrictedForReaders:false,restrictedForWriters:false}}};
const files=new Map([['root',folder('myroot','root','none','none')],['top',folder('top','pidailey-server','myroot',root('pidailey-server'))],['runs',folder('runs','run','top',root('run'))],['assets',folder('assets','user_assets','top',root('user_assets'))],['temps',folder('temps','temporary','top',root('temporary'))],['run-folder',folder('run-folder','video--'+raw.run+'--'+raw.creation_instance,'runs',marker)],['video-folder',folder('video-folder','videos','run-folder',marker+' videos')],['exact-final',file]]);
const owner={id:'owner',type:'user',role:'owner',emailAddress:'storage@example.test'},email='creator@example.test';
let providerCalls=0,writes=0,listMode='normal',wrongReadback=false,extraRootAcl=false,permissions=[owner],lostAck=false,grantAccess='full',revokeAfterWrite=false;
const result=(status,data)=>Response.json({status,data});
const fetcher=async(url,opt)=>{providerCalls++;const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(opt.redirect,'error');assert.equal(opt.headers['x-api-key'],env.SERVER_DRIVE_COMPOSIO_API_KEY);
 if(u.pathname.endsWith('/connected_accounts'))return Response.json({items:[{id:'ca_test',user_id:'server',auth_config:{id:'ac_test',project_id:'pr_test'},toolkit:{slug:'googledrive'},account_type:'PRIVATE',status:'ACTIVE'}]});
 assert.equal(u.pathname,'/api/v3.1/tools/execute/proxy');const b=JSON.parse(opt.body);assert.equal(b.connected_account_id,'ca_test');assert.equal(b.user_id,'server');const g=new URL(b.endpoint);assert.equal(g.origin,'https://www.googleapis.com');
 if(g.pathname.endsWith('/about'))return result(200,{user:{permissionId:'owner'},storageQuota:{limit:'15000000000',usage:'0'}});
 if(g.pathname==='/drive/v3/files'){
  assert.equal(b.method,'GET');assert.equal(g.searchParams.get('q'),"trashed = false and 'video-folder' in parents and name = 'final-output.mp4'");assert.equal(g.searchParams.get('pageSize'),'32');
  if(listMode==='missing')return result(200,{files:[]});
  if(listMode==='duplicate')return result(200,{files:[file,{...file,id:'other-final'}]});
  if(listMode==='page')return result(200,{files:[file],nextPageToken:'hidden'});
  if(listMode==='incomplete')return result(200,{files:[file],incompleteSearch:true});
  return result(200,{files:[file],incompleteSearch:false});
 }
 if(g.pathname.endsWith('/permissions')){
  if(b.method==='POST'){
   assert.equal(g.pathname,'/drive/v3/files/exact-final/permissions');assert.equal(g.searchParams.get('sendNotificationEmail'),'false');assert.deepEqual(b.body,{type:'user',role:'reader',emailAddress:email});
   writes++;const p={id:'reader-id',type:'user',role:'reader',emailAddress:email};permissions=[owner,p];file.shared=true;
   if(revokeAfterWrite)grantAccess='none';if(lostAck)throw Error('Lost acknowledgement');return result(200,p);
  }
  assert.equal(b.method,'GET');if(g.pathname.includes('/exact-final/'))return result(200,{permissions});
  return result(200,{permissions:[owner,...(extraRootAcl?[{id:'x',type:'anyone',role:'reader'}]:[])]});
 }
 assert.equal(b.method,'GET');const stored=files.get(g.pathname.split('/').at(-1));if(wrongReadback&&stored===file)return result(200,{...stored,sha256Checksum:'e'.repeat(64)});return stored?result(200,stored):result(404,{});
};
const identity=await serverStorageIdentity(env,fetcher);assert.equal(identity.ready,true);
const args={expectedIdentity:identity.identity,folderId:'run-folder',containerId:'video-folder',filename:file.name,sha256:file.sha256Checksum,size:Number(file.size),email};
const call=(verb='inspect',more={})=>serverStorageUploadView(env,raw,verb,{...args,...more},fetcher);
let p=await call();assert.deepEqual(p,{identity:identity.identity,sha256:args.sha256,size:args.size,fileId:'exact-final',access:'none',state:'grant_required'});assert.equal(writes,0);assert(!JSON.stringify(p).includes('http'));
assert.equal((await call('inspect',{email:'storage@example.test'})).access,'owner');
file.description=marker+' artifact videos '+args.sha256;await assert.rejects(call());assert.equal((await call('inspect',{email:'storage@example.test'})).access,'owner');delete file.description;
listMode='missing';assert.equal((await call()).state,'missing');listMode='normal';
for(const mode of ['duplicate','page','incomplete']){listMode=mode;await assert.rejects(call())}listMode='normal';
const original=structuredClone(file);
for(const bad of [{parents:['other']},{mimeType:'text/plain'},{ownedByMe:false},{sha256Checksum:'f'.repeat(64)},{size:'123'},{trashed:true},{copyRequiresWriterPermission:true},{capabilities:{canDownload:false}},{downloadRestrictions:{effectiveDownloadRestrictionWithContext:{restrictedForReaders:true}}}]){Object.assign(file,bad);await assert.rejects(call());Object.assign(file,structuredClone(original))}
wrongReadback=true;await assert.rejects(call());wrongReadback=false;extraRootAcl=true;await assert.rejects(call());extraRootAcl=false;
file.shared=true;for(const wrong of [{id:'x',type:'anyone',role:'reader'},{id:'x',type:'user',role:'reader',emailAddress:'other@example.test'},{id:'x',type:'user',role:'writer',emailAddress:email}]){permissions=[owner,wrong];await assert.rejects(call())}permissions=[owner];file.shared=false;
const before=providerCalls;await assert.rejects(call('inspect',{filename:'../final-output.mp4'}));await assert.rejects(call('inspect',{filename:"evil' q=.mp4"}));await assert.rejects(call('inspect',{containerId:'assets'}));await assert.rejects(call('inspect',{email:'Bad@example.test'}));assert.equal(providerCalls,before);
// Independent current Portal session/creator ownership and linked Full role
// checked in the private provider immediately before grant and again after.
const db=new DatabaseSync(':memory:');for(const path of ['0010_key_auth.sql','0011_run_ownership.sql'])db.exec(readFileSync(new URL('../migrations/'+path,import.meta.url),'utf8'));
const id='X'.repeat(22),creator='c'.repeat(64),sessionHash='d'.repeat(64),creation='e'.repeat(40),keyCreated='test-key',profile='googledrive_creator';
db.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,'approved','full',1,1,1)").run(id,email,profile,creator);
db.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sessionHash,id,keyCreated,Math.floor(Date.now()/1000)+180,1);
db.prepare("INSERT INTO run_ownership(pipeline,run,creation_instance,creator_id,drive_profile,base_head,state_sha256,created,status) VALUES('video',?,?,?,?,?,?,1,'pending')").run(raw.run,raw.creation_instance,creator,profile,'1'.repeat(40),'2'.repeat(64));
db.prepare("UPDATE run_ownership SET status='verified',creation_commit=?,verified=1 WHERE run=?").run(creation,raw.run);
env.WORKFLOW_DB={prepare(sql){const stmt=db.prepare(sql);return {bind:(...a)=>({first:async()=>stmt.get(...a)||null})}}};
let grantChecks=0,fenceChecks=0,fenceReady=true;env.CONSOLE_SHARED={uploadDriveMediaGrantFence:async(s,a)=>{fenceChecks++;assert.deepEqual(s,raw);assert.deepEqual(a.authorization,authorization);return fenceReady},workflowKeyGrant:async b=>{grantChecks++;assert.deepEqual(b,{profile,email,keyCreated});return {profile,email,keyCreated,ownerRef:creator,access:grantAccess}}};
const authorization={id,revision:1,sessionHash,creator_id:creator,creation_commit:creation,expected_head:'6'.repeat(40),expected_revision:5,grant_id:'7'.repeat(64),grant_token:'8'.repeat(32)},grant={expectedFileId:file.id,confirmed:true,authorization};
file.description=marker+' artifact videos '+args.sha256;await assert.rejects(call('grant-reader',grant));assert.equal(writes,0);delete file.description;
await assert.rejects(call('grant-reader',{...grant,expectedFileId:'wrong-file'}));await assert.rejects(call('grant-reader',{...grant,authorization:{...authorization,revision:99}}));grantAccess='none';await assert.rejects(call('grant-reader',grant));grantAccess='full';fenceReady=false;await assert.rejects(call('grant-reader',grant));fenceReady=true;assert.equal(writes,0);
let count=providerCalls;p=await call('grant-reader',grant);const grantCalls=providerCalls-count;assert.equal(p.state,'ready');assert.equal(p.access,'reader');assert.equal(writes,1);assert.equal(grantChecks,4);assert.equal(fenceChecks,3);assert(grantCalls<=45,`grant request budget ${grantCalls}`);
assert.equal((await call('grant-reader',grant)).access,'reader');assert.equal(writes,1);assert.equal((await call()).state,'ready');
// Ambiguous provider acknowledgement: no automatic duplicate permission.
permissions=[owner];file.shared=false;lostAck=true;await assert.rejects(call('grant-reader',grant));lostAck=false;assert.equal(writes,2);assert.equal((await call()).access,'reader');assert.equal(writes,2);
permissions=[owner];file.shared=false;revokeAfterWrite=true;await assert.rejects(call('grant-reader',grant));assert.equal(writes,3);revokeAfterWrite=false;grantAccess='full';
permissions=[owner];file.shared=false;db.prepare("INSERT INTO run_ownership_deletions VALUES('video',?,?,?,?,?,?,?)").run(raw.run,raw.creation_instance,creator,'3'.repeat(40),'4'.repeat(40),1,2);await assert.rejects(call('grant-reader',grant));assert.equal(writes,3);
console.log(`PASS exact manual Drive file selection, private viewer/owner ACL, grant confirmation + live creator authorization, lost ack reconciliation, download restrictions, ambiguous file and public access denial; ${grantCalls} bounded synthetic provider calls`);
