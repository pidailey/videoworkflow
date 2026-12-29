import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {makePlatformFilesHandler} from '../worker/platform-files.js';
import {sessionHash} from '../worker/auth.js';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const f of ['0008_run_creators.sql','0010_key_auth.sql','0025_platform_files.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const d1={prepare(q){const mk=(p=[])=>({bind:(...x)=>mk(x),first:async()=>db.prepare(q).get(...p)||null,all:async()=>({results:db.prepare(q).all(...p)}),run:async()=>({meta:{changes:db.prepare(q).run(...p).changes}})});return mk()}};
const sum=b=>createHash('sha256').update(b).digest('hex'),pin='a'.repeat(64),origin='https://workflow.example.test',t=Math.floor(Date.now()/1000);
const grants=new Map();const env={WORKFLOW_DB:d1,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'af'.repeat(32),PLATFORM_FILES_STORAGE_ENABLED:'true',PLATFORM_FILES_STORAGE_IDENTITY:pin,CONSOLE_SHARED:{async workflowKeyGrant(b){return grants.get(b.email)},async workflowEmailGrant(e){return grants.get(e)}}};
function add(letter,access='full',status='approved'){
 const id=letter.repeat(22),token=letter.repeat(43),email=letter.toLowerCase()+'@test.example',profile='googledrive_'+id,ownerRef=sum(id),keyCreated='fixture-key';
 db.prepare('INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,?,?,1,?,?)').run(id,email,profile,ownerRef,status,access,t,t);
 db.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash(env,token),id,keyCreated,t+3600,t);
 grants.set(email,{email,profile,ownerRef,keyCreated,access});return {id,token,email,ownerRef}
}
const a=add('A'),b=add('B'),ro=add('C','read_only'),none=add('D','none'),pending=add('E','none','pending');
const remote=new Map();let seq=0,callback=null,probeCallback=null,failure=null;
const serve=makePlatformFilesHandler(async(e,scope,verb,v)=>{
 if(failure==='offline')throw Error('provider unavailable');
 if(verb==='probe'){if(probeCallback)await probeCallback();return {identity:pin,available:true}};
 if(verb==='reserve')return {identity:pin,folderId:v.folderId??'folder-'+scope.accountId,fileId:'object-'+(++seq)};
 if(verb==='put'){assert.equal(v.folderId,'folder-'+scope.accountId);const got=sum(v.bytes);assert.equal(got,v.sha256);const stored=remote.get(v.fileId);if(stored)assert.deepEqual(Buffer.from(v.bytes),stored);remote.set(v.fileId,Buffer.from(v.bytes));if(failure==='lost_receipt')throw Error();if(callback)await callback();return {identity:pin,fileId:v.fileId,size:v.size,sha256:got}}
 if(verb==='get'){assert.equal(v.folderId,'folder-'+scope.accountId);const bytes=remote.get(v.fileId);if(callback)await callback();return {identity:pin,fileId:v.fileId,size:v.size,sha256:v.sha256,bytes:failure==='wrong_bytes'?new Uint8Array(v.size):new Uint8Array(bytes)}}
 throw Error('unexpected operation')
});
const bytes=Buffer.from('original private art'),meta={request_id:'1'.repeat(32),name:'কলকাতা.txt',collection:'Notes',mime_type:'text/plain',size_bytes:bytes.length,sha256:sum(bytes)};
const call=(p='',account=a,method='GET',data,over={})=>serve(new Request(origin+'/api/platform/files'+p,{method,headers:{...(account?{cookie:'__Host-pidailey_workflow='+account.token}:{}),...(method==='GET'?{}:{origin}),'content-type':Buffer.isBuffer(data)?'application/octet-stream':'application/json',...over},...(data===undefined?{}:{body:Buffer.isBuffer(data)?data:JSON.stringify(data)})}),env);
const check=async(p,a,m,data,status,over)=>{const r=await call(p,a,m,data,over),body=await r.json();assert.equal(r.status,status,JSON.stringify(body));return body};
await check('',null,'GET',undefined,401);await check('',pending,'GET',undefined,403);await check('',none,'GET',undefined,403);
await check('/uploads',a,'POST',meta,403,{origin:'https://wrong.test'});await check('/uploads',ro,'POST',meta,403);
assert.deepEqual((await check('',a,'GET',undefined,200)).files,[]);
env.PLATFORM_FILES_STORAGE_ENABLED='false';assert.equal((await check('',a,'GET',undefined,200)).uploads_available,false);await check('/uploads',a,'POST',meta,503);assert.equal(seq,0);
env.PLATFORM_FILES_STORAGE_ENABLED='true';await check('/uploads',a,'POST',{...meta,size_bytes:1048577},413);await check('/uploads',a,'POST',{...meta,name:'one/two'},400);await check('/uploads',a,'POST',{...meta,owner:b.id},400);
const r=await check('/uploads',a,'POST',meta,201),id=r.file.id;assert.match(id,/^[a-f0-9]{32}$/);assert.equal(r.file.state,'pending');assert.equal(r.file.revision,1);
assert.equal((await check('/uploads',a,'POST',meta,200)).file.id,id);assert.equal(seq,1);await check('/uploads',a,'POST',{...meta,name:'changed'},409);
await check('/'+id,b,'GET',undefined,404);await check('/'+id+'/content',a,'GET',undefined,409);await check('/'+id+'/content',a,'PUT',Buffer.from('bad'),422);
failure='lost_receipt';await check('/'+id+'/content',a,'PUT',bytes,503);assert.equal((await check('/'+id,a,'GET',undefined,200)).file.state,'pending');
failure=null;assert.equal((await check('/'+id+'/content',a,'PUT',bytes,200)).file.revision,2);assert.equal((await check('/'+id+'/content',a,'PUT',bytes,200)).file.revision,2);assert.equal(remote.size,1);
let dl=await call('/'+id+'/content',a);assert.equal(dl.status,200);assert.equal(dl.headers.get('x-content-sha256'),meta.sha256);assert.match(dl.headers.get('content-disposition'),/attachment/);assert.deepEqual(Buffer.from(await dl.arrayBuffer()),bytes);
failure='wrong_bytes';await check('/'+id+'/content',a,'GET',undefined,503);failure=null;
await check('/'+id,a,'PATCH',{revision:1,name:'new',collection:''},409);
assert.equal((await check('/'+id,a,'PATCH',{revision:2,name:'new',collection:'Archive'},200)).file.revision,3);
await check('/'+id+'/shares',a,'POST',{revision:3,recipient_email:'nobody@test.example'},404);await check('/'+id+'/shares',a,'POST',{revision:3,recipient_email:none.email},404);
assert.equal((await check('/'+id+'/shares',a,'POST',{revision:3,recipient_email:b.email},200)).file.revision,4);
assert.deepEqual((await check('/'+id+'/shares',a,'GET',undefined,200)).recipients,[b.email]);
let shared=await check('',b,'GET',undefined,200);assert.equal(shared.files.length,1);assert.equal(shared.files[0].owned,false);await check('/'+id,b,'PATCH',{revision:4,name:'no',collection:''},404);await check('/'+id+'/shares',b,'GET',undefined,404);
assert.deepEqual(Buffer.from(await(await call('/'+id+'/content',b)).arrayBuffer()),bytes);
let g=grants.get(a.email);grants.delete(a.email);await check('/'+id,b,'GET',undefined,404);grants.set(a.email,g);
// Losing owner's provider membership during an availability probe, or during
// the recipient's final session read, hides both list and metadata.
probeCallback=async()=>{probeCallback=null;grants.delete(a.email)};
assert.deepEqual((await check('',b,'GET',undefined,200)).files,[]);grants.set(a.email,g);
const priorGrant=env.CONSOLE_SHARED.workflowKeyGrant;let sessionReads=0;
env.CONSOLE_SHARED.workflowKeyGrant=async request=>{if(request.email===b.email&&++sessionReads===2)grants.delete(a.email);return priorGrant(request)};
await check('/'+id,b,'GET',undefined,404);assert.equal(sessionReads,2);grants.set(a.email,g);env.CONSOLE_SHARED.workflowKeyGrant=priorGrant;
// A grant revoked while private bytes were being read is checked again before response.
callback=async()=>{callback=null;env.PLATFORM_FILES_STORAGE_ENABLED='false';const x=await check('/'+id+'/shares',a,'DELETE',{revision:4,recipient_email:b.email},200);assert.equal(x.file.revision,5)};
await check('/'+id+'/content',b,'GET',undefined,404);assert.equal((await check('',b,'GET',undefined,200)).files.length,0);await check('/'+id+'/content',a,'GET',undefined,503);
env.PLATFORM_FILES_STORAGE_ENABLED='true';await check('/'+id+'/shares',a,'POST',{revision:5,recipient_email:ro.email},200);assert.deepEqual(Buffer.from(await(await call('/'+id+'/content',ro)).arrayBuffer()),bytes);
const r2=await check('/uploads',a,'POST',{...meta,request_id:'2'.repeat(32),name:'two'},201);
callback=async()=>{callback=null;grants.set(a.email,{...grants.get(a.email),access:'none'})};await check('/'+r2.file.id+'/content',a,'PUT',bytes,403);assert.equal(db.prepare('SELECT state FROM platform_files WHERE id=?').get(r2.file.id).state,'pending');
// A stale sharer's first 100 rows cannot conceal a later authorized file or
// expose the IDs used for continuation. Use metadata-only synthetic records.
const seed=db.prepare(`INSERT INTO platform_files(id,owner_id,owner_ref,request_id,request_digest,name,collection,mime_type,size_bytes,sha256,object_id,state,revision,attempted,created,updated) VALUES(?,?,?,?,?,'fixture.txt','','text/plain',1,?,?,'ready',2,1,?,?)`);
for(let i=1;i<=101;i++){const fid=i.toString(16).padStart(32,'0');seed.run(fid,a.id,a.ownerRef,'e'+fid.slice(1),sum(fid),sum('x'),'stale-fixture-'+i,t,t);db.prepare('INSERT INTO platform_file_grants VALUES(?,?,?,?)').run(fid,b.id,b.ownerRef,t)}
db.prepare('INSERT INTO platform_file_spaces VALUES(?,?,?,?)').run(b.id,b.ownerRef,pin,'folder-'+b.id);
const later='f'.repeat(32);seed.run(later,b.id,b.ownerRef,'d'.repeat(32),sum(later),sum('x'),'later-fixture',t,t);
const page1=await check('',b,'GET',undefined,200);assert.deepEqual(page1.files,[]);assert.match(page1.next_cursor,/^v1\.[A-Za-z0-9_-]{64}$/);assert(!page1.next_cursor.includes((100).toString(16).padStart(32,'0')));
const page2=await check('?cursor='+page1.next_cursor,b,'GET',undefined,200);assert.deepEqual(page2.files.map(x=>x.id),[later]);assert.equal(page2.next_cursor,null);
await check('?cursor='+page1.next_cursor,ro,'GET',undefined,400);const changedToken=page1.next_cursor.slice(0,-1)+(page1.next_cursor.endsWith('A')?'B':'A');await check('?cursor='+changedToken,b,'GET',undefined,400);
assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name='platform_files' AND sql LIKE '% BLOB%'").get().n,0);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
console.log('OK: private Files account/recipient boundaries, reserve/upload/read, retries, organization, revocation and unavailable-provider paths');
