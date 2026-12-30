import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {ingestSnapshot,claimJob,leaseFence} from '../worker/queue.js';
import {savePlanChoice} from '../worker/planner.js';
import {createNativeArtifactUpload} from '../worker/native-artifact-upload.js';
import {NativeFinalMediaJournal} from '../worker/rpc-entry.js';
import {readNativeFinalMedia,resolveNativePublicationSource,preflightNativePublicationSource} from '../../portal/worker/native-final-media-broker.js';
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
for(const name of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
const db={prepare(query){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>sql.prepare(query).get(...params)??null,all:async()=>({results:sql.prepare(query).all(...params)}),run:async()=>({meta:{changes:Number(sql.prepare(query).run(...params).changes)}}),_exec(){const q=sql.prepare(query);if(/\bRETURNING\b/i.test(query)||/^SELECT\b/i.test(query)){const results=q.all(...params);return {results,meta:{changes:results.length}}}return {meta:{changes:Number(q.run(...params).changes)}}}});return make()},async batch(stmts){sql.exec('BEGIN');try{let r=stmts.map(s=>s._exec());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
const hash=(v,a='sha256')=>createHash(a).update(v).digest('hex'),U=1024*1024,media=new Uint8Array(U+61);for(let i=0;i<media.length;i++)media[i]=(i*23+5)%251;
const instance='1'.repeat(32),creator='2'.repeat(64),storage='3'.repeat(64),historicalHead='4'.repeat(40),account_id='portal-'+'P'.repeat(22),producer='Claude';
let tick=1000,revision=0;const actor={role:'agent',account_id,run_id:'fixture',agent:producer},coordinator={role:'coordinator',account_id,run_id:'fixture'},owner={role:'owner',account_id,run_id:'fixture'};
const snapshot=selected=>({run_id:'fixture',head:historicalHead,revision,state_digest:hash('state'+revision),observed_at:tick,agents:[{agent_id:producer,availability:'verified',capabilities:['03-production']}],steps:[{step_id:'03-production',agent:selected?producer:null,canonical_agent:selected?producer:null,selection_revision:selected?1:null,selection_authorized:selected,state:'pending',deps:[],gate_state:'not_required',evidence_verified:selected,ready:selected,input_digest:hash('input')}]});
await ingestSnapshot(db,coordinator,snapshot(false),tick);
await savePlanChoice(db,owner,'fixture',{assignment_id:'03-production',agent_id:producer,expected_plan_revision:0,expected_source_revision:0,confirmed:true},tick);
tick++;revision++;await ingestSnapshot(db,coordinator,snapshot(true),tick);
const lease=(await claimJob(db,actor,{run_id:'fixture'},tick)).lease;assert(lease);
let put=0,offset=0,parts=[],providerWriteCalls=0;
const resolver={resolveArtifactRun:async q=>({...q,active:true,creation_instance:instance,creator_id:creator,storage_identity:storage,folder_id:'folder1',layout:{videos:'videos1'}})};
const provider={serverStorageIdentity:async()=>({identity:storage,availableBytes:3*U}),serverStorageArtifact:async(s,verb,args)=>{
 providerWriteCalls++;assert.deepEqual(s,{pipeline:'video',run:'fixture',creation_instance:instance});
 const base={identity:storage,fileId:'file1'};
 if(verb==='reserve')return base;
 if(verb==='start')return {...base,receipt:'a'.repeat(50)+'.opaque',offset:0,expiresAt:tick*1000+86400000};
 if(verb==='chunk'){assert.equal(args.offset,offset);parts.push(Buffer.from(args.bytes));offset+=args.bytes.length;put++;return {...base,offset,state:offset===media.length?'complete':'pending'}}
 assert.equal(verb,'finalize');assert.equal(hash(Buffer.concat(parts)),hash(media));return {...base,state:'ready',folderId:'folder1',sha256:hash(media),size:media.length}
}};
const upload=createNativeArtifactUpload({db,resolver,provider,lease,actor,fence:leaseFence,clock:()=>tick});
const meta={kind:'videos',filename:'final.mp4',mime_type:'video/mp4',sha256:hash(media),md5:hash(media,'md5'),size_bytes:media.length,public_safe:false};
const started=await upload.start(meta);assert(started.upload_id);assert.equal(sql.prepare('SELECT count(*) n FROM orch_native_media_lease_receipts').get().n,0);
await upload.chunk(started.upload_id,0,media.slice(0,U));await upload.chunk(started.upload_id,1,media.slice(U));assert.equal(put,2);
const done=await upload.finalize(started.upload_id);assert.equal(done.status,'ready');assert(!('view_url' in done));
const stored=sql.prepare('SELECT * FROM orch_native_media_lease_receipts').get();assert.equal(stored.job_id,lease.job_id);assert.equal(stored.source_head,historicalHead);assert.equal(stored.account_id,account_id);assert.equal(stored.lease_epoch,lease.lease_epoch);assert.equal(stored.agent,producer);assert.equal(stored.input_digest,hash('input'));assert.equal(stored.selection_revision,1);
assert.throws(()=>sql.exec("UPDATE orch_native_media_lease_receipts SET claimed_at=1"),/immutable/);
assert.throws(()=>sql.exec('DELETE FROM orch_native_media_lease_receipts'),/preserve/);
// Later job/assignment mutation cannot rewrite the captured historical evidence.
sql.prepare("UPDATE orch_jobs SET state='superseded',lease_epoch=lease_epoch+1 WHERE job_id=?").run(lease.job_id);
assert.equal(sql.prepare('SELECT lease_epoch FROM orch_native_media_lease_receipts').get().lease_epoch,lease.lease_epoch);
const scope={pipeline:'video',run:'fixture',creation_instance:instance,creator_id:creator,source_head:'5'.repeat(40),source_revision:6,final_review_sha256:'6'.repeat(64),approval_scope_sha256:'7'.repeat(64),storage_identity:storage,folder_id:'folder1',container_id:'videos1',artifact_sha256:hash(media),artifact_size:media.length,artifact_filename:'final.mp4'};
const session={id:'C'.repeat(22),revision:1,sessionHash:'8'.repeat(64)},selected={run:scope.run,creation_instance:instance,expected_head:scope.source_head,expected_revision:scope.source_revision};
let revoked=false,changed=false,wrongSource=false,packageVerified=0,calls=0;
const gate={nativeMediaScope:async(b,a,verifyPackage=false)=>{calls++;if(verifyPackage)packageVerified++;if(revoked||JSON.stringify(a)!==JSON.stringify(session)||JSON.stringify(b)!==JSON.stringify(selected))return null;return changed?{...scope,artifact_sha256:'9'.repeat(64)}:scope},
 nativeMediaHistorical:async(b,a,s,l)=>!revoked&&!wrongSource&&JSON.stringify(a)===JSON.stringify(session)&&s.artifact_sha256===scope.artifact_sha256&&l.upload_id===started.upload_id&&l.source_head===stored.source_head&&l.agent===stored.agent&&l.lease_epoch===stored.lease_epoch&&l.input_digest===stored.input_digest};
const jenv={ORCHESTRATION_DB:db,FINAL_MEDIA_CONSOLE:gate,NATIVE_FINAL_MEDIA_JOURNAL_ENABLED:'1'};
const rpc=new NativeFinalMediaJournal({},jenv);
const journal=await rpc.resolveNativeMediaJournal(selected,session,scope);assert.equal(journal.receiptRows.length,1);assert.equal(journal.chunkRows.length,2);assert.equal(journal.receiptRows[0].receipt,null);assert.equal(journal.receiptRows[0].view_link,null);
assert(!JSON.stringify(journal).includes('opaque'));assert(!JSON.stringify(journal).includes(lease.lease_token));
const approvedMetadata={title:'Approved video',description:'Exact reviewed description',tags:['test'],summary:'Exact approved summary'};
gate.nativeMediaPublicationScope=async(b,a)=>{const s=await gate.nativeMediaScope(b,a,true);return s?{scope:s,metadata:approvedMetadata,metadata_sha256:hash('approved-metadata'),duration_ms:45000}:null};
const core={CONSOLE_SHARED:gate,NATIVE_FINAL_MEDIA_JOURNAL:rpc,SERVER_DRIVE_OWNER_PERMISSION_ID:'owner1',NATIVE_FINAL_MEDIA_BROKER_ENABLED:'1',SERVER_DRIVE_SOCIAL_MEDIA_READ_ENABLED:'1',SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED:'1'};
let reads=0,opens=0,corrupt=false,publicACL=false,revokeAfter=false;
const open=async(_env,s,r)=>{opens++;const m={identity:storage,owner_permission_id:'owner1',folder_id:'folder1',parent_id:'videos1',file_id:'file1',filename:'final.mp4',mime_type:'video/mp4',description:'Pidailey server run video/fixture '+instance+' artifact videos '+r.sha256,size_bytes:r.size_bytes,sha256:r.sha256,md5:r.md5,owned_by_me:true,owner_only:!publicACL,trashed:false};
 return {metadata:m,readRange:async(start,end)=>{reads++;let bytes=media.slice(start,end+1);if(corrupt)bytes[0]^=1;return new Response(bytes,{status:206,headers:{'content-range':`bytes ${start}-${end}/${media.length}`,'content-length':String(bytes.length),'content-type':'video/mp4'}})},recheck:async()=>{if(revokeAfter)revoked=true;return m}}
};
const play=(env=core,a=session,b=selected)=>readNativeFinalMedia(env,b,a,`bytes=${U-6}-${U+7}`,{open,fetcher:async()=>{throw Error('No live network')}});
const publication=await resolveNativePublicationSource(core,selected,session);assert.equal(publication.physical_verified,false);assert.equal(publication.proof,'journal_and_review_verified');assert.equal(publication.source.artifact_id,started.upload_id);assert.equal(publication.source.file_id,'file1');assert.equal(publication.source.artifact_generation,'job-'+lease.job_id+'-g'+stored.generation+'-l'+lease.lease_epoch);assert.deepEqual(publication.metadata,approvedMetadata);assert.equal(publication.md5,hash(media,'md5'));assert.equal(publication.duration_ms,45000);assert.equal(publication.source.metadata_sha256,hash('approved-metadata'));assert(!JSON.stringify(publication).includes('opaque'));assert.equal(opens,0);
await assert.rejects(resolveNativePublicationSource(core,selected,{...session,id:'D'.repeat(22)}));assert.equal(opens,0);
const verified=await play();assert.deepEqual(verified.bytes,media.slice(U-6,U+8));assert.equal(reads,2);assert(packageVerified>=2);assert.deepEqual(Object.keys(verified).sort(),['bytes','end','mime','size','start']);
// Publishing reads must pin the independently derived journal, not merely
// label its bytes with expected generation. Preflight checks one full native
// chunk only and never presents that as proof of the entire media.
const pin=publication.source,pinOpts={open,fetcher:async()=>{throw Error('No live network')},expectedSource:pin};
const pinned=await readNativeFinalMedia(core,selected,session,`bytes=${U-6}-${U+7}`,pinOpts);
assert.deepEqual(pinned.sourcePin,pin);assert.deepEqual(pinned.bytes,media.slice(U-6,U+8));
let preReads=reads;const preflight=await preflightNativePublicationSource(core,selected,session,pin,pinOpts);assert.deepEqual(preflight,{sourcePin:pin,verified_bytes:U,proof:'first_native_chunk_verified',physical_verified:false});assert.equal(reads,preReads+1);
const pinOpen=opens;
for(const bad of [{artifact_id:'a'.repeat(64)},{file_id:'different-file'},{artifact_generation:'different-generation'},{artifact_sha256:'a'.repeat(64)},{artifact_size:media.length-1},{storage_identity:'a'.repeat(64)},{final_review_sha256:'a'.repeat(64)},{approval_scope_sha256:'a'.repeat(64)},{metadata_sha256:'a'.repeat(64)},{source_revision:5},{owner_ref:'a'.repeat(64)},{account_revision:2}])await assert.rejects(readNativeFinalMedia(core,selected,session,'bytes=0-1',{...pinOpts,expectedSource:{...pin,...bad}}));
await assert.rejects(preflightNativePublicationSource(core,selected,session,undefined,pinOpts));
assert.equal(opens,pinOpen,'pin mismatches fail before provider open');
let journalReads=0;
const changedJournal={resolveNativeMediaJournal:async(...args)=>{const found=await rpc.resolveNativeMediaJournal(...args);if(++journalReads===2)found.receiptRows[0].file_id='substituted-file';return found}};
await assert.rejects(readNativeFinalMedia({...core,NATIVE_FINAL_MEDIA_JOURNAL:changedJournal},selected,session,'bytes=0-1',pinOpts));assert.equal(journalReads,2);
revokeAfter=true;await assert.rejects(readNativeFinalMedia(core,selected,session,'bytes=0-1',pinOpts));revokeAfter=false;revoked=false;
const before=opens;await assert.rejects(play({...core,NATIVE_FINAL_MEDIA_BROKER_ENABLED:'0'}));await assert.rejects(play(core,{...session,id:'D'.repeat(22)}));await assert.rejects(play(core,session,{...selected,expected_head:'a'.repeat(40)}));await assert.rejects(rpc.resolveNativeMediaJournal(selected,session,{...scope,artifact_sha256:'a'.repeat(64)}));
wrongSource=true;await assert.rejects(play());wrongSource=false;changed=true;await assert.rejects(play());changed=false;revoked=true;await assert.rejects(play());revoked=false;assert.equal(opens,before);
publicACL=true;await assert.rejects(play());publicACL=false;corrupt=true;await assert.rejects(play());corrupt=false;
revokeAfter=true;await assert.rejects(play());revokeAfter=false;revoked=false;
const old=sql.prepare('SELECT * FROM orch_native_uploads WHERE upload_id=?').get(started.upload_id);
const other={...old,upload_id:'b'.repeat(64),file_id:'file2'};
sql.prepare('INSERT INTO orch_native_uploads('+Object.keys(other).join(',')+') VALUES('+Object.keys(other).map(()=>'?').join(',')+')').run(...Object.values(other));
assert.equal(sql.prepare('SELECT count(*) n FROM orch_native_media_lease_receipts').get().n,1,'no legacy guessed lease proof');
await assert.rejects(rpc.resolveNativeMediaJournal(selected,session,scope));assert.equal(providerWriteCalls,5,'read broker did no provider writes');
console.log('PASS real native upload/lease ready CAS and gated named journal RPC → selected private range broker, immutable historic receipts, no legacy inference, exact actor/current review/source/hash, owner-only provider readback and no writes/public IDs');
