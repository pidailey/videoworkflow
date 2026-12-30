import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {prepareSocialPublication,reserveSocialPublication,acquireSocialPublicationLease} from '../worker/social-upload-journal.js';
import {advanceYouTubePublication} from '../worker/social-youtube-publication.js';
import {youtubePublicationMetadataHash,YOUTUBE_CHUNK_BYTES} from '../worker/social-youtube.js';
const ms=Date.now(),t=Math.floor(ms/1000),sessionHash='a'.repeat(64),encryptionKey='d'.repeat(64),channel='UC'+'X'.repeat(22),url='https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=synthetic-session',videoId='abcdefghijk',bytes=new Uint8Array(YOUTUBE_CHUNK_BYTES+21).fill(7);
const metadata={title:'Approved synthetic',description:'Reviewed',tags:['one'],categoryId:'22',privacyStatus:'private',madeForKids:false,containsSyntheticMedia:false};
async function fixture(){
 const raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON');
 for(const file of readdirSync(new URL('../migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const db={prepare(sql){const wrap=(args=[])=>({bind(...a){return wrap(a)},async first(){return raw.prepare(sql).get(...args)||null},async run(){return {success:true,meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}}});return wrap()}};
 const actor={id:'A'.repeat(22),email:'owner@example.test',owner_ref:'b'.repeat(64),revision:1,status:'approved',access:'full'};
 raw.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,'approved','full',1,?,?)").run(actor.id,actor.email,'private-drive',actor.owner_ref,t,t);
 raw.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash,actor.id,'generation',t+10000,t);
 const link={account_id:actor.id,account_revision:1,owner_ref:actor.owner_ref,platform:'youtube',project:'pr_one',config:'ac_one',connection:'ca_one',user_id:'pidailey-upload-'+actor.id,subject:'12345678',target:channel,label:'Exact channel',email_matched:1,callback_verified_at:t,link_attempt_hash:'c'.repeat(64),callback_receipt:'e'.repeat(64),linked_at:t};
 raw.prepare('INSERT INTO portal_social_links('+Object.keys(link).join(',')+') VALUES('+Object.keys(link).map(()=>'?').join(',')+')').run(...Object.values(link));
 const scope={account_id:actor.id,account_revision:1,owner_ref:actor.owner_ref,platform:'youtube',project:link.project,config:link.config,connection:link.connection,user_id:link.user_id,subject:link.subject,target:channel,link_receipt:link.callback_receipt,run:'synthetic-test-run',creation_instance:'1'.repeat(32),source_head:'2'.repeat(40),source_revision:9,final_review_sha256:'3'.repeat(64),approval_scope_sha256:'4'.repeat(64),storage_identity:'5'.repeat(64),artifact_id:'6'.repeat(64),file_id:'private-drive-id',artifact_generation:'rev1',artifact_sha256:createHash('sha256').update(bytes).digest('hex'),artifact_size:bytes.length,mime_type:'video/mp4',metadata_sha256:youtubePublicationMetadataHash(metadata),mode:'private'};
 const p=prepareSocialPublication(scope);await reserveSocialPublication(db,{scope,consent:{confirmed:true,digest:p.consent_hash,confirmed_at:t-1,expires:t+3600},sessionHash,now:t});
 const row=()=>raw.prepare('SELECT * FROM portal_social_upload_jobs').get();
 let calls=[],offset=0,seq=0,lose='',invalidIdentity=false,invalidSource=false,invalidGrant=false,revoked=false;
 const receipt={status:200,data:{id:videoId,snippet:{channelId:channel},status:{privacyStatus:'private'}}};
 const transport=async r=>{
  calls.push(r.op);if(r.op==='init'){assert.equal(row().phase,'writing');if(lose==='init')throw Error('unknown init');return {status:200,headers:{Location:url}}}
  assert.equal(r.endpoint,url);
  if(r.op==='probe')return offset===bytes.length?receipt:{status:308,headers:offset?{range:'bytes=0-'+(offset-1)}:{}};
  assert.equal(row().phase,'writing');assert.deepEqual(r.bytes,bytes.slice(offset,offset+r.bytes.length));offset+=r.bytes.length;
  if(lose==='chunk')throw Error('unknown ack');
  if(revoked)raw.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(sessionHash);
  return offset===bytes.length?receipt:{status:308,headers:{range:'bytes=0-'+(offset-1)}};
 };
 const identityProvider={async identity(){return {platform:'youtube',connection:link.connection,subject:link.subject,target:channel,label:link.label,source:'provider',authorized:true,email:invalidIdentity?'wrong@example.test':actor.email,email_verified:true}}};
 const verifyWriteGrant=async()=>({source:invalidGrant?'requested_scopes':'provider_granted_scopes',project:link.project,config:link.config,connection:link.connection,user_id:link.user_id,subject:link.subject,target:channel,observed_at:t,scopes:['https://www.googleapis.com/auth/youtube.upload']});
 const recheckSource=async s=>({...s,source_head:invalidSource?'f'.repeat(40):s.source_head,immutable:true,private:true,verified:true});
 const readChunk=async(a,start,end)=>({start,end,generation:a.generation,bytes:bytes.slice(start,end)});
 const acquire=async(mode='work')=>{
  const base={jobId:p.job_id,scopeHash:p.scope_hash,sessionHash,leaseTokenHash:String(++seq).padStart(64,'a'),now:t,mode};
  const j=await acquireSocialPublicationLease(db,base);
  return {...base,leaseEpoch:j.lease_epoch,expectedVersion:j.version};
 };
 const run=async(lease,extra={})=>advanceYouTubePublication({db,lease,actor,link,metadata,identityProvider,verifyWriteGrant,recheckSource,readChunk,transport,encryptionKey,now:()=>ms,...extra});
 return {raw,db,p,row,acquire,run,calls,set lose(x){lose=x},set invalidIdentity(x){invalidIdentity=x},set invalidSource(x){invalidSource=x},set invalidGrant(x){invalidGrant=x},set revoked(x){revoked=x}};
}
test('actual D1 durable journal and pure adapter record one bounded step, encrypted session, exact submitted receipt',async()=>{
 const f=await fixture();
 assert.equal((await f.run(await f.acquire())).phase,'uploading');assert.ok(f.row().encrypted_session.startsWith('v1.'));assert.ok(!JSON.stringify(f.row()).includes(url));assert.equal(f.row().lease_until,0);
 let result=await f.run(await f.acquire());assert.equal(result.offset,YOUTUBE_CHUNK_BYTES);assert.equal(result.phase,'uploading');
 result=await f.run(await f.acquire());assert.deepEqual(result,{job_id:f.p.job_id,phase:'submitted',offset:bytes.length,size:bytes.length,attention:false});assert.equal(f.row().provider_media_id,videoId);assert.equal(f.row().encrypted_session,null);assert.equal(f.row().lease_until,0);assert.deepEqual(f.calls,['init','probe','chunk','probe','chunk']);
 await assert.rejects(f.acquire(),/lease_unavailable/);assert.equal(f.calls.filter(x=>x==='init').length,1);
});
test('unverified write scope, changed metadata, wrong identity and source change prevent any provider dispatch',async()=>{
 for(const fail of ['scope','source','identity','metadata','no-grant']){
  const f=await fixture();f.invalidGrant=fail==='scope';f.invalidSource=fail==='source';f.invalidIdentity=fail==='identity';
  const extra=fail==='metadata'?{metadata:{...metadata,madeForKids:true}}:fail==='no-grant'?{verifyWriteGrant:undefined}:{};
  await assert.rejects(f.run(await f.acquire(),extra),/youtube_(publication_unavailable|write_grant_unverified)/);assert.deepEqual(f.calls,[]);assert.equal(f.row().phase,'reserved');assert.equal(f.row().lease_until,0);
 }
});
test('lost init is uncertain and not restarted; lost chunk read-only probe reconciles exact receipt',async()=>{
 let f=await fixture();f.lose='init';await assert.rejects(f.run(await f.acquire()),/unavailable/);assert.equal(f.row().phase,'uncertain');assert.equal(f.row().encrypted_session,null);await assert.rejects(f.acquire('reconcile'),/lease_unavailable/);await assert.rejects(f.acquire(),/lease_unavailable/);assert.deepEqual(f.calls,['init']);
 f=await fixture();await f.run(await f.acquire());await f.run(await f.acquire());f.lose='chunk';await assert.rejects(f.run(await f.acquire()),/unavailable/);assert.equal(f.row().phase,'uncertain');assert.ok(f.row().encrypted_session);f.lose='';f.invalidGrant=true;
 const result=await f.run(await f.acquire('reconcile'),{verifyWriteGrant:undefined,readChunk:undefined});assert.equal(result.phase,'submitted');assert.equal(f.row().provider_media_id,videoId);assert.equal(f.row().encrypted_session,null);assert.equal(f.calls.filter(x=>x==='chunk').length,2);assert.equal(f.calls.at(-1),'probe');
});
test('lost intermediate chunk confirms offset without writing in reconciliation',async()=>{
 const f=await fixture();await f.run(await f.acquire());f.lose='chunk';await assert.rejects(f.run(await f.acquire()),/unavailable/);assert.equal(f.row().phase,'uncertain');
 f.lose='';const resolved=await f.run(await f.acquire('reconcile'),{verifyWriteGrant:undefined,readChunk:undefined});assert.equal(resolved.phase,'uploading');assert.equal(resolved.offset,YOUTUBE_CHUNK_BYTES);assert.equal(f.calls.at(-1),'probe');
 assert.equal((await f.run(await f.acquire())).phase,'submitted');assert.equal(f.calls.filter(x=>x==='chunk').length,2);
});
test('revoked local session during provider call cannot commit receipt',async()=>{
 const f=await fixture();await f.run(await f.acquire());f.revoked=true;
 await assert.rejects(f.run(await f.acquire()),/unavailable/);assert.equal(f.row().phase,'writing');assert.equal(f.row().provider_media_id,null);assert.ok(f.row().encrypted_session);
});

test('provider grant that expires during slow source verification cannot dispatch',async()=>{
 const f=await fixture();let clock=ms;
 const result=f.run(await f.acquire(),{now:()=>clock,recheckSource:async source=>{clock=ms+61000;return {...source,immutable:true,private:true,verified:true}}});
 await assert.rejects(result,/write_grant_unverified/);assert.deepEqual(f.calls,[]);assert.equal(f.row().phase,'reserved');assert.equal(f.row().lease_until,0);
});
