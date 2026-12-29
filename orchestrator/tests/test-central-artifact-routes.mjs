import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash,createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {ingestSnapshot,claimJob,completeJob} from '../worker/queue.js';
import {savePlanChoice} from '../worker/planner.js';
import {createWorker} from '../worker/index.js';
import {AUDIENCE} from '../worker/auth.js';

const sql=new DatabaseSync(':memory:');
for(const name of ['0001_orchestration.sql','0002_collaboration.sql','0005_central_artifact_scope.sql','0006_native_artifact_upload.sql','0008_relay_artifact_transport.sql'])sql.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
const db={prepare(query){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>sql.prepare(query).get(...params)??null,all:async()=>({results:sql.prepare(query).all(...params)}),run:async()=>({meta:{changes:Number(sql.prepare(query).run(...params).changes)}}),_exec(){const q=sql.prepare(query);if(/\bRETURNING\b/i.test(query)||/^SELECT\b/i.test(query)){const results=q.all(...params);return {results,meta:{changes:results.length}}}return {meta:{changes:Number(q.run(...params).changes)}}}});return make()},async batch(stmts){sql.exec('BEGIN');try{const result=stmts.map(s=>s._exec());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
const sha=x=>createHash('sha256').update(x).digest('hex');
let tick=1000,rev=0,instance='1'.repeat(32),active=true,calls=0,afterSeal=async()=>{},badRead=false;
const account_id='account-a',agent={role:'agent',account_id,run_id:'demo',agent:'Gemini'},coordinator={role:'coordinator',account_id,run_id:'demo'},owner={role:'owner',account_id,run_id:'demo'};
const snapshot=(input,selected=true)=>({run_id:'demo',head:'b'.repeat(40),revision:rev,state_digest:sha('state'+rev),observed_at:tick,agents:[{agent_id:'Gemini',availability:'verified',capabilities:['03-production']}],steps:[{step_id:'03-production',agent:selected?'Gemini':null,canonical_agent:selected?'Gemini':null,selection_revision:selected?1:null,selection_authorized:selected,state:'pending',deps:[],gate_state:'not_required',evidence_verified:selected,ready:selected,input_digest:sha(input)}]});
await ingestSnapshot(db,coordinator,snapshot('input1',false),tick);
await savePlanChoice(db,owner,'demo',{assignment_id:'03-production',agent_id:'Gemini',expected_plan_revision:0,expected_source_revision:0,confirmed:true},tick);
tick++;rev++;await ingestSnapshot(db,coordinator,snapshot('input1'),tick);
const lease=(await claimJob(db,agent,{run_id:'demo'},tick)).lease;
assert(lease);
const chunks=new Map(),seals=new Map(),creator_id='c'.repeat(64),storage_identity='d'.repeat(64);
const check=r=>{assert.equal(r.pipeline,'video');assert.equal(r.run,'demo');assert.equal(r.creation_instance,instance);assert.equal(r.creator_id,creator_id);assert.equal(r.storage_identity,storage_identity);assert.equal(r.account_id,account_id);assert(!('lease_token' in r));assert(!('provider_id' in r));assert(active)};
const service={
 async authorizeArtifactShare(q){return shareApproved&&q.pipeline==='video'&&q.run==='demo'&&q.creation_instance===instance&&q.step_id==='03-production'&&q.kind==='videos'&&q.filename==='render.mp4'&&q.mime_type==='video/mp4'&&q.sha256===sha(new Uint8Array(1048579).fill(17))&&q.size_bytes===1048579},
 async resolveArtifactRun(q){calls++;return {...q,active,creation_instance:instance,creator_id,storage_identity,folder_id:'folder',layout:{videos:'videos',temporary:'temporary'}}},
 async resolveRun(q){calls++;assert.equal(q.account_id,account_id);return {...q,active,creation_instance:instance,creator_id,storage_identity}},
 async putChunk(r){calls++;check(r);const h=sha(r.bytes);assert.equal(h,r.sha256);const key=sha(r.transfer_id+':'+r.index+':'+h);chunks.set(key,Buffer.from(r.bytes));return {storage_ref:key,sha256:h,size_bytes:r.bytes.length}},
 async verifyAndSeal(r){calls++;check(r);const bytes=Buffer.concat(r.chunks.map(c=>chunks.get(c.storage_ref)));assert.equal(sha(bytes),r.sha256);assert.equal(bytes.length,r.size_bytes);const ref=sha('sealed'+r.transfer_id);seals.set(ref,bytes);await afterSeal();return {storage_ref:ref,sha256:sha(bytes),size_bytes:bytes.length}},
 async readSealedChunk(r){calls++;check(r);return badRead?Uint8Array.of(9,9,9):new Uint8Array(seals.get(r.storage_ref).subarray(r.offset,r.offset+r.size_bytes))},

};
const nativeData=new Map();let nativeSeq=0,nativeCalls=0,nativeLostStart=false,partial=true,nativeBadProof=false,lostChunkAck=false,shareApproved=true,availableBytes=2*1024*1024*1024,finalizeRace=async()=>{};
const nativeProvider={async serverStorageIdentity(){nativeCalls++;return {identity:storage_identity,availableBytes}},async serverStorageArtifact(scope,verb,args){
 nativeCalls++;assert.deepEqual(scope,{pipeline:'video',run:'demo',creation_instance:instance});assert.equal(args.expectedIdentity,storage_identity);
 if(verb==='reserve'){assert.equal(args.folderId,'folder');assert.equal(args.containerId,args.kind);return {identity:storage_identity,fileId:'native-'+(++nativeSeq)}}
 if(verb==='start'){if(nativeLostStart)throw Error('lost response');const receipt='a'.repeat(50)+'.'+args.fileId;nativeData.set(receipt,{args,offset:0,list:[]});return {identity:storage_identity,fileId:args.fileId,receipt,offset:0,expiresAt:tick*1000+86400000}}
 const d=nativeData.get(args.receipt);assert(d);const a=d.args;
 if(verb==='chunk'){
  assert(args.bytes instanceof Uint8Array&&args.bytes.length<=1048576);if(args.offset!==d.offset)return {identity:storage_identity,fileId:a.fileId,offset:d.offset,state:d.offset===a.size?'complete':'pending'};
  const n=partial?(partial=false,262144):args.bytes.length;d.list.push(Buffer.from(args.bytes.slice(0,n)));d.offset+=n;if(lostChunkAck){lostChunkAck=false;throw Error('lost chunk response')}
  return {identity:storage_identity,fileId:a.fileId,offset:d.offset,state:d.offset===a.size?'complete':'pending'};
 }
 assert.equal(verb,'finalize');assert.equal(d.offset,a.size);const content=Buffer.concat(d.list);assert.equal(sha(content),a.sha256);assert.equal(createHash('md5').update(content).digest('hex'),a.md5);
 await finalizeRace();
 return {identity:storage_identity,fileId:a.fileId,folderId:a.folderId,state:'ready',sha256:nativeBadProof?'0'.repeat(64):a.sha256,size:a.size,...(a.publicSafe?{viewLink:'https://drive.google.com/open?id='+a.fileId}:{})};
}};
const secret='aa'.repeat(32),origin='https://orch.fixture.test',worker=createWorker({time:()=>tick});
const env={ORCHESTRATION_MODE:'shadow',ORCHESTRATION_ORIGIN:origin,ORCHESTRATION_AUTH_SECRET:secret,ORCHESTRATION_DB:db,CENTRAL_ARTIFACT_MODE:'enabled',CENTRAL_ARTIFACT_STORAGE:service,CENTRAL_NATIVE_UPLOAD_MODE:'enabled',WORKFLOW_DRIVE_PROVIDER:nativeProvider};
function token(who){const p={aud:AUDIENCE,sub:'fixture',iat:tick,exp:tick+600,...who};const encoded=Buffer.from(JSON.stringify(p)).toString('base64url');return encoded+'.'+createHmac('sha256',Buffer.from(secret,'hex')).update(encoded).digest('base64url')}
const base='/v1/jobs/'+lease.job_id+'/artifacts';
async function call(method,path,body,{who=agent,useEnv=env,leaseToken=lease.lease_token,leaseEpoch=lease.lease_epoch,headers={}}={}){
 const raw=body instanceof Uint8Array?body:body===undefined?undefined:JSON.stringify(body);
 return worker.fetch(new Request(origin+base+path,{method,headers:{authorization:'Bearer '+token(who),'x-pidailey-lease-token':leaseToken,'x-pidailey-lease-epoch':String(leaseEpoch),...(body===undefined?{}:{'content-type':body instanceof Uint8Array?'application/octet-stream':'application/json'}),...headers},body:raw}),useEnv)
}
const bytes=Uint8Array.of(1,2,3),meta={sha256:sha(bytes),size_bytes:bytes.length,mime_type:'application/octet-stream',public_safe:true};
assert.equal((await call('POST','/transfers',meta,{useEnv:{...env,CENTRAL_ARTIFACT_MODE:undefined}})).status,503);
assert.equal((await call('POST','/transfers',meta,{who:owner})).status,403);
assert.equal((await call('POST','/transfers',meta,{leaseToken:'A'.repeat(43)})).status,403);
assert.equal((await call('POST','/transfers',meta,{who:{...agent,account_id:'account-b'}})).status,403);
assert.equal((await call('POST','/transfers',{...meta,public_safe:false})).status,400);
assert.equal((await call('POST','/transfers',{...meta,folder_id:'arbitrary'})).status,400);
assert.equal(calls,0);
const begin=await call('POST','/transfers',meta);assert.equal(begin.status,201);const {transfer_id}=await begin.json();const transfer='/transfers/'+transfer_id;
assert.equal((await call('PUT',transfer+'/chunks/0',bytes)).status,200);
const before=calls;assert.equal((await call('PUT',transfer+'/chunks/0',bytes)).status,200);assert.equal(calls,before,'idempotent reattempt');
assert.notEqual((await call('PUT',transfer+'/chunks/0',Uint8Array.of(4,5,6))).status,200);
let result=await call('POST',transfer+'/seal');assert.equal(result.status,200);const manifest=await result.json();
assert(!('storage_ref' in manifest));assert.equal(manifest.sha256,sha(bytes));assert.equal(manifest.shadow,true);
const route='/manifests/'+manifest.artifact_id;
result=await call('GET',route+'/view');assert.equal(result.status,403);
result=await call('GET',route+'/chunks/0');assert.equal(result.status,200);assert.deepEqual(new Uint8Array(await result.arrayBuffer()),bytes);
badRead=true;assert.notEqual((await call('GET',route+'/chunks/0')).status,200);badRead=false;
instance='2'.repeat(32);assert.notEqual((await call('GET',route+'/chunks/0')).status,200);instance='1'.repeat(32);
active=false;assert.notEqual((await call('GET',route+'/chunks/0')).status,200);active=true;
assert.equal((await call('POST','/unknown',meta)).status,404);
const large=new Uint8Array(1048579).fill(17),nativeMeta={kind:'videos',filename:'render.mp4',mime_type:'video/mp4',size_bytes:large.length,sha256:sha(large),md5:createHash('md5').update(large).digest('hex'),public_safe:true};
assert.equal((await call('POST','/native-uploads',nativeMeta,{useEnv:{...env,CENTRAL_NATIVE_UPLOAD_MODE:undefined}})).status,503);
assert.equal((await call('POST','/native-uploads',{...nativeMeta,containerId:'bad'})).status,400);
assert.equal((await call('POST','/native-uploads',{...nativeMeta,kind:'temporary'})).status,400);
shareApproved=false;assert.notEqual((await call('POST','/native-uploads',nativeMeta)).status,201);shareApproved=true;
availableBytes=1;assert.notEqual((await call('POST','/native-uploads',nativeMeta)).status,201);availableBytes=2*1024*1024*1024;
let nr=await call('POST','/native-uploads',nativeMeta);assert.equal(nr.status,201);
let ns=await nr.json(),np='/native-uploads/'+ns.upload_id;assert.equal(ns.status,'uploading');assert(!('receipt' in ns)&&!('upload_url' in ns)&&!('file_id' in ns));
const n0=nativeCalls;assert.equal((await call('POST','/native-uploads',nativeMeta)).status,201);assert.equal(nativeCalls,n0);
assert.notEqual((await call('PUT',np+'/chunks/1',large.slice(1048576))).status,200);
nr=await call('PUT',np+'/chunks/0',large.slice(0,1048576));assert.equal(nr.status,200);assert.equal((await nr.json()).offset,262144);
const altered=large.slice(0,1048576);altered[10]=90;assert.notEqual((await call('PUT',np+'/chunks/0',altered)).status,200);
lostChunkAck=true;assert.notEqual((await call('PUT',np+'/chunks/0',large.slice(0,1048576))).status,200);
nr=await call('PUT',np+'/chunks/0',large.slice(0,1048576));assert.equal(nr.status,200);assert.equal((await nr.json()).offset,1048576);
assert.notEqual((await call('POST',np+'/finalize')).status,200);
nr=await call('PUT',np+'/chunks/1',large.slice(1048576));assert.equal(nr.status,200);assert.equal((await nr.json()).offset,large.length);
shareApproved=false;assert.notEqual((await call('POST',np+'/finalize')).status,200);shareApproved=true;
nativeBadProof=true;assert.notEqual((await call('POST',np+'/finalize')).status,200);nativeBadProof=false;
finalizeRace=async()=>{active=false};assert.notEqual((await call('POST',np+'/finalize')).status,200);active=true;finalizeRace=async()=>{};
assert.equal(sql.prepare('SELECT status FROM orch_native_uploads WHERE upload_id=?').get(ns.upload_id).status,'uploading');
nr=await call('POST',np+'/finalize');assert.equal(nr.status,200);ns=await nr.json();assert.equal(ns.status,'ready');assert.equal(ns.view_url,'https://drive.google.com/open?id=native-1');
const privateRow=sql.prepare('SELECT * FROM orch_native_uploads WHERE upload_id=?').get(ns.upload_id);assert.equal(privateRow.receipt,null);assert.equal(privateRow.receipt_expires_ms,null);
const n1=nativeCalls;assert.equal((await call('POST',np+'/finalize')).status,200);assert.equal(nativeCalls,n1);
instance='2'.repeat(32);assert.notEqual((await call('GET',np)).status,200);instance='1'.repeat(32);
const temp=Uint8Array.of(7),privateMeta={...nativeMeta,kind:'temporary',filename:'cache.mp4',size_bytes:1,sha256:sha(temp),md5:createHash('md5').update(temp).digest('hex'),public_safe:false};
nr=await call('POST','/native-uploads',privateMeta);assert.equal(nr.status,201);const privatePath='/native-uploads/'+(await nr.json()).upload_id;
assert.equal((await call('PUT',privatePath+'/chunks/0',temp)).status,200);
nr=await call('POST',privatePath+'/finalize');assert.equal(nr.status,200);assert(!('view_url' in await nr.json()));
let lost={...nativeMeta,kind:'temporary',filename:'lost.mp4',public_safe:false};nativeLostStart=true;assert.notEqual((await call('POST','/native-uploads',lost)).status,201);
const n2=nativeCalls;nr=await call('POST','/native-uploads',lost);assert.equal(nr.status,201);assert.equal((await nr.json()).status,'starting');assert.equal(nativeCalls,n2);nativeLostStart=false;
assert.equal(sql.prepare("SELECT count(*) n FROM orch_native_uploads WHERE status='starting' AND receipt IS NULL AND file_id IS NOT NULL").get().n,1);
// Private relay fixture uses the same lease and shared quota, but never
// sends staging credentials or buffers the caller's stream in the broker.
let relaySeq=0,stageCalls=0,commitCalls=0,inspectCalls=0,stageLost=false,commitLost=false,stageRace=()=>{},commitRace=()=>{},relayTTL=3600000;
const relayObjects=new Map();
nativeProvider.serverStorageRelay=async(scope,verb,args,stream)=>{
 assert.deepEqual(scope,{pipeline:'video',run:'demo',creation_instance:instance});assert.equal(args.expectedIdentity,storage_identity);
 if(verb==='reserve'){assert.equal(args.publicSafe,false);return {identity:storage_identity,fileId:'relay-'+(++relaySeq)}}
 if(verb==='stage'){
  stageCalls++;assert(stream instanceof ReadableStream);assert.equal(args.publicSafe,false);
  const data=new Uint8Array(await new Response(stream).arrayBuffer()); // synthetic fixture only
  if(data.byteLength!==args.size||sha(data)!==args.sha256||createHash('md5').update(data).digest('hex')!==args.md5)throw Error('invalid bytes');
  const receipt='b'.repeat(50)+'.'+args.fileId;
  relayObjects.set(receipt,{a:args,ready:false});await stageRace();
  if(stageLost)throw Error('stage response lost');
  return {identity:storage_identity,fileId:args.fileId,receipt,expiresAt:tick*1000+relayTTL};
 }
 assert.equal(stream,undefined);const x=relayObjects.get(args.receipt);assert(x);
 if(verb==='commit'){commitCalls++;assert(!x.ready);x.ready=true;await commitRace();if(commitLost)throw Error('commit response lost')}
 else{assert.equal(verb,'inspect');inspectCalls++}
 return {identity:storage_identity,folderId:x.a.folderId,fileId:x.a.fileId,state:x.ready?'ready':'missing',size:x.a.size,sha256:x.a.sha256};
};
env.CENTRAL_RELAY_UPLOAD_MODE='enabled';
const relayMeta={...nativeMeta,filename:'relay.mp4',public_safe:false};
const relayHeader={'content-length':String(large.length)};
assert.equal((await call('POST','/relay-uploads',relayMeta,{useEnv:{...env,CENTRAL_RELAY_UPLOAD_MODE:undefined}})).status,503);
assert.equal((await call('POST','/relay-uploads',relayMeta,{who:owner})).status,403);
assert.equal((await call('POST','/relay-uploads',relayMeta,{leaseEpoch:lease.lease_epoch+1})).status,403);
assert.equal((await call('POST','/relay-uploads',{...relayMeta,public_safe:true})).status,400);
assert.equal((await call('POST','/relay-uploads',{...relayMeta,size_bytes:32*1048576+1})).status,400);
availableBytes=large.length; // unresolved native upload consumes this budget
assert.notEqual((await call('POST','/relay-uploads',relayMeta)).status,201);
availableBytes=2*1024*1024*1024;
let rr=await call('POST','/relay-uploads',relayMeta);assert.equal(rr.status,201);
let rs=await rr.json(),rp='/relay-uploads/'+rs.upload_id;
assert.equal(rs.status,'reserved');assert.equal(rs.transport,'relay');assert(!('receipt' in rs)&&!('file_id' in rs)&&!('view_url' in rs));
assert.equal((await call('POST','/relay-uploads',relayMeta)).status,201);assert.equal(relaySeq,1);
assert.notEqual((await call('GET','/native-uploads/'+rs.upload_id)).status,200);
assert.notEqual((await call('GET','/relay-uploads/'+ns.upload_id)).status,200);
assert.notEqual((await call('POST',rp+'/finalize')).status,200);
assert.notEqual((await call('PUT',rp+'/content',large)).status,200);
assert.notEqual((await call('PUT',rp+'/content',large,{headers:{'content-length':'01'}})).status,200);
assert.notEqual((await call('PUT',rp+'/content',large,{headers:{...relayHeader,'content-encoding':'gzip'}})).status,200);
assert.notEqual((await call('PUT',rp+'/content',large,{headers:{'content-length':String(large.length-1)}})).status,200);
assert.equal(stageCalls,0);
rr=await call('PUT',rp+'/content',large,{headers:relayHeader});assert.equal(rr.status,200);rs=await rr.json();assert.equal(rs.status,'staged');assert.equal(rs.offset,large.length);
assert(!('receipt' in rs)&&!('file_id' in rs));assert.equal(commitCalls,0);
assert.notEqual((await call('PUT',rp+'/content',large,{headers:relayHeader})).status,200);assert.equal(stageCalls,1);
instance='2'.repeat(32);assert.notEqual((await call('POST',rp+'/finalize')).status,200);instance='1'.repeat(32);
commitLost=true;assert.notEqual((await call('POST',rp+'/finalize')).status,200);commitLost=false;
assert.equal(commitCalls,1);assert.equal((await (await call('GET',rp)).json()).status,'committing');
rr=await call('POST',rp+'/finalize');assert.equal(rr.status,200);rs=await rr.json();
assert.equal(rs.status,'ready');assert.equal(commitCalls,1);assert.equal(inspectCalls,1);assert(!('view_url' in rs)&&!('receipt' in rs));
assert.equal(sql.prepare('SELECT receipt FROM orch_native_uploads WHERE upload_id=?').get(rs.upload_id).receipt,null);
assert.throws(()=>sql.prepare("UPDATE orch_native_uploads SET transport='native' WHERE upload_id=?").run(rs.upload_id),/immutable/);
assert.equal((await call('POST',rp+'/finalize')).status,200);assert.equal(commitCalls,1);assert.equal(inspectCalls,1);
const relayBegin=async filename=>{const r=await call('POST','/relay-uploads',{...relayMeta,filename});assert.equal(r.status,201);return '/relay-uploads/'+(await r.json()).upload_id};
const badPath=await relayBegin('bad.mp4');
assert.notEqual((await call('PUT',badPath+'/content',altered,{headers:relayHeader})).status,200);
assert.notEqual((await call('PUT',badPath+'/content',large,{headers:relayHeader})).status,200);
assert.notEqual((await call('POST',badPath+'/finalize')).status,200);
const lostPath=await relayBegin('lost-stage.mp4');stageLost=true;
assert.notEqual((await call('PUT',lostPath+'/content',large,{headers:relayHeader})).status,200);stageLost=false;
assert.notEqual((await call('PUT',lostPath+'/content',large,{headers:relayHeader})).status,200);
const revokePath=await relayBegin('revoked-stage.mp4');stageRace=()=>{active=false};
assert.notEqual((await call('PUT',revokePath+'/content',large,{headers:relayHeader})).status,200);active=true;stageRace=()=>{};
assert.notEqual((await call('POST',revokePath+'/finalize')).status,200);
const revokedCommitPath=await relayBegin('revoked-commit.mp4');assert.equal((await call('PUT',revokedCommitPath+'/content',large,{headers:relayHeader})).status,200);
commitRace=()=>{active=false};assert.notEqual((await call('POST',revokedCommitPath+'/finalize')).status,200);active=true;commitRace=()=>{};
assert.equal((await (await call('GET',revokedCommitPath)).json()).status,'committing');assert.equal(commitCalls,2);
assert.equal((await call('POST',revokedCommitPath+'/finalize')).status,200);assert.equal(commitCalls,2);assert.equal(inspectCalls,2);
const expiryPath=await relayBegin('expired-stage.mp4');relayTTL=1000;assert.equal((await call('PUT',expiryPath+'/content',large,{headers:relayHeader})).status,200);tick+=2;
assert.notEqual((await call('POST',expiryPath+'/finalize')).status,200);assert.equal(commitCalls,2);
const expCommitPath=await relayBegin('expired-commit.mp4');assert.equal((await call('PUT',expCommitPath+'/content',large,{headers:relayHeader})).status,200);
commitLost=true;assert.notEqual((await call('POST',expCommitPath+'/finalize')).status,200);commitLost=false;tick+=2;
assert.equal((await call('POST',expCommitPath+'/finalize')).status,200);assert.equal(commitCalls,3);assert.equal(inspectCalls,3);relayTTL=3600000;
console.log('PASS bounded private relay: disabled, role/lease/length/hash/scope, shared quota, no credentials/view URL, cross-transport denial, one commit, stage/commit loss, expiry and revocation fences');
const b2=Uint8Array.of(4),r2=await call('POST','/transfers',{...meta,sha256:sha(b2),size_bytes:1});const id2=(await r2.json()).transfer_id;
assert.equal((await call('PUT','/transfers/'+id2+'/chunks/0',b2)).status,200);
afterSeal=async()=>completeJob(db,agent,lease.job_id,{lease_epoch:lease.lease_epoch,lease_token:lease.lease_token,result_digest:sha('result')},tick);
assert.notEqual((await call('POST','/transfers/'+id2+'/seal')).status,200);
assert.equal(sql.prepare('SELECT count(*) n FROM orch_artifact_manifests').get().n,1);
assert.equal((await call('GET',route+'/view')).status,403);
assert.throws(()=>sql.exec("UPDATE orch_central_transfer_scopes SET creation_instance='"+"f".repeat(32)+"'"),/immutable/);
console.log('PASS disabled-by-default central artifact routes: signed agent + current lease, explicit public-safe metadata, immutable run instance, byte hashes, idempotency, private shadow read and no generic sharing, native resumable exact partial offset, digest retry, private receipt cleanup, owner-approved viewer vs temporary, ambiguous start no retry.');
