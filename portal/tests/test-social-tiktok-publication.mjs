// Actual common journal + TikTok publication bridge; provider is mocked only.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {advanceTikTokPublication} from '../worker/social-tiktok.js';
import {prepareSocialPublication,reserveSocialPublication,acquireSocialPublicationLease} from '../worker/social-upload-journal.js';
const raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const db={prepare(sql){const wrap=(args=[])=>({bind(...a){return wrap(a)},async first(){return raw.prepare(sql).get(...args)||null},async run(){return {success:true,meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}}});return wrap()}};
const t=1800000000,account_id='A'.repeat(22),owner_ref='a'.repeat(64),sessionHash='b'.repeat(64),subject='verified-open-id';
const actor={id:account_id,owner_ref,revision:1,email:'owner@example.test',status:'approved',access:'full'};
const binding={account_id,account_revision:1,owner_ref,platform:'tiktok',project:'pr_one',config:'ac_one',connection:'ca_one',user_id:'pidailey-upload-'+account_id,subject,target:subject};
const link={...binding,callback_receipt:'9'.repeat(64),linked_at:t,callback_verified_at:t,link_attempt_hash:'8'.repeat(64)};
const scope={...binding,link_receipt:link.callback_receipt,run:'synthetic-test-run',creation_instance:'c'.repeat(32),source_head:'d'.repeat(40),source_revision:9,final_review_sha256:'e'.repeat(64),approval_scope_sha256:'f'.repeat(64),storage_identity:'1'.repeat(64),artifact_id:'2'.repeat(64),file_id:'private-drive-id',artifact_generation:'rev1',artifact_sha256:'3'.repeat(64),artifact_size:1200000,mime_type:'video/mp4',metadata_sha256:'4'.repeat(64),mode:'draft'};
raw.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,'approved','full',1,?,?)").run(account_id,actor.email,'drive-one',owner_ref,t,t);
raw.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash,account_id,'generation',t+3600,t);
raw.prepare('INSERT INTO portal_social_links(account_id,account_revision,owner_ref,platform,project,config,connection,user_id,subject,target,label,email_matched,callback_verified_at,link_attempt_hash,callback_receipt,linked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(account_id,1,owner_ref,'tiktok',scope.project,scope.config,scope.connection,scope.user_id,subject,subject,'Creator',0,t,link.link_attempt_hash,link.callback_receipt,t);
const identity={platform:'tiktok',connection:scope.connection,subject,target:subject,label:'Creator',source:'provider',authorized:true,email:null,email_unavailable:true,granted_scopes:['user.info.basic','video.upload']};
let mutations=0,reads=0,stages=0,status='PROCESSING_UPLOAD',clock=t;
const row=id=>raw.prepare('SELECT * FROM portal_social_upload_jobs WHERE job_id=?').get(id);
async function make(s=scope){
 const prep=prepareSocialPublication(s);
 await reserveSocialPublication(db,{scope:s,consent:{confirmed:true,digest:prep.consent_hash,confirmed_at:t,expires:t+3600},sessionHash,now:clock});
 return prep;
}
async function getLease(p,mode='work'){
 const leaseTokenHash=crypto.randomUUID().replaceAll('-','').repeat(2),base={jobId:p.job_id,scopeHash:p.scope_hash,sessionHash,leaseTokenHash};
 const j=await acquireSocialPublicationLease(db,{...base,mode,now:clock});
 return {...base,leaseEpoch:j.lease_epoch,expectedVersion:j.version};
}
const evidence={version:'20261228_00',app_digest:'6'.repeat(64),approval_digest:'7'.repeat(64),upload_schema_digest:'8'.repeat(64),status_schema_digest:'9'.repeat(64),connection:scope.connection,subject,mode:'draft'};
const options=lease=>({capability:{check:async()=>evidence},db,lease,actor,link,identityProvider:{identity:async l=>{assert.equal(l.callback_receipt,link.callback_receipt);return identity}},recheckSource:async s=>s,managedDraftApproved:true,resolveMedia:async (s,hash)=>{stages++;return {staging:'composio-managed',scope_hash:hash,storage_identity:s.storage_identity,file_id:s.file_id,artifact_generation:s.artifact_generation,verified:true,private:true,projectId:s.project,ownerId:s.owner_ref,artifactId:s.artifact_id,creationInstance:s.creation_instance,mime:s.mime_type,size:s.artifact_size,sha256:s.artifact_sha256,s3key:'1234/googledrive/exact.mp4',name:'exact.mp4',expiresAt:(clock+120)*1000,durationSec:42}},verifyConsent:async(s,d,i,action)=>d===prepareSocialPublication(s).consent_hash&&i.subject===subject&&action==='send-to-tiktok-inbox',execute:async(l,slug,args,{version})=>{
 assert.equal(l.subject,subject);assert.equal(version,evidence.version);
 if(slug==='TIKTOK_UPLOAD_VIDEO'){mutations++;assert.deepEqual(args,{file_to_upload:{name:'exact.mp4',mimetype:'video/mp4',s3key:'1234/googledrive/exact.mp4'},publish:false});return {successful:true,data:{publish_id:'synthetic-operation',published:false,upload_completed:true,upload_url:'https://private.test/never-expose'}}}
 assert.equal(slug,'TIKTOK_FETCH_PUBLISH_STATUS');assert.deepEqual(args,{publish_id:'synthetic-operation'});reads++;return {successful:true,data:{data:{status},error:{code:'ok'}}};
},now:()=>clock});
try{
 const p=await make(),lease=await getLease(p);
 const outcome=await advanceTikTokPublication(options(lease));
 assert.equal(outcome.phase,'processing');assert.equal(mutations,1);assert.equal(stages,1);assert.equal(outcome.provider_operation_id,undefined);
 assert.equal(row(p.job_id).provider_operation_id,'synthetic-operation');
 await assert.rejects(async()=>advanceTikTokPublication(options(await getLease(p,'work'))));assert.equal(mutations,1);
 status='SEND_TO_USER_INBOX';assert.equal((await advanceTikTokPublication(options(await getLease(p,'reconcile')))).phase,'inbox-delivered');assert.equal(stages,1);assert.equal(mutations,1);
 status='PROCESSING_UPLOAD';assert.equal((await advanceTikTokPublication(options(await getLease(p,'reconcile')))).phase,'inbox-delivered');
 status='PUBLISH_COMPLETE';assert.equal((await advanceTikTokPublication(options(await getLease(p,'reconcile')))).phase,'published');assert.equal(mutations,1);assert.equal(reads,3);
 // Different run IDs yield isolated jobs. Missing approval/consent/source proof
 // and malformed staging never dispatch the non-idempotent provider write.
 const patches=[
  o=>({...o,managedDraftApproved:false}),
  o=>({...o,capability:{check:async()=>null}}),
  o=>{let n=0;return {...o,capability:{check:async()=>++n===1?evidence:{...evidence,approval_digest:'5'.repeat(64)}}}},
  o=>({...o,verifyConsent:async()=>false}),
  o=>({...o,recheckSource:async s=>({...s,source_revision:10})}),
  o=>({...o,identityProvider:{identity:async()=>({...identity,subject:'wrong'})}}),
  o=>({...o,identityProvider:{identity:async()=>({...identity,granted_scopes:['user.info.basic','video.upload','video.publish']})}}),
  o=>({...o,resolveMedia:async(s,h)=>({...await o.resolveMedia(s,h),private:false})}),
  o=>({...o,resolveMedia:async(s,h)=>({...await o.resolveMedia(s,h),scope_hash:'0'.repeat(64)})}),
  o=>({...o,resolveMedia:async(s,h)=>({...await o.resolveMedia(s,h),s3key:'https://drive.google.com/some-file'})}),
 ];
 for(const [i,patch] of patches.entries()){const f=await make({...scope,run:'denied-'+i});const l=await getLease(f);await assert.rejects(advanceTikTokPublication(patch(options(l))));assert.equal(row(f.job_id).phase,'reserved');assert.equal(mutations,1)}
 const lost=await make({...scope,run:'lost-ack'}),lostLease=await getLease(lost);await assert.rejects(advanceTikTokPublication({...options(lostLease),execute:async()=>{mutations++;throw Error('synthetic missing response')}}));
 assert.equal(row(lost.job_id).phase,'uncertain');assert.equal(row(lost.job_id).provider_operation_id,null);
 await assert.rejects(getLease(lost,'work'));await assert.rejects(getLease(lost,'reconcile'));assert.equal(mutations,2);
 const incomplete=await make({...scope,run:'incomplete'}),iLease=await getLease(incomplete),iOpts=options(iLease);
 const partial=await advanceTikTokPublication({...iOpts,execute:async()=>{mutations++;return {successful:true,data:{publish_id:'synthetic-operation',published:false,upload_completed:false,upload_url:'https://private.test/never-expose'}}}});
 assert.equal(partial.phase,'uncertain');assert.equal(row(incomplete.job_id).provider_operation_id,'synthetic-operation');assert.equal(mutations,3);assert.equal(partial.upload_url,undefined);
 await assert.rejects(getLease(incomplete,'work'));status='SEND_TO_USER_INBOX';
 assert.equal((await advanceTikTokPublication(options(await getLease(incomplete,'reconcile')))).phase,'inbox-delivered');assert.equal(mutations,3);
 const races=await make({...scope,run:'session-revoke'}),r=await getLease(races),o=options(r);
 await assert.rejects(advanceTikTokPublication({...o,verifyConsent:async()=>{raw.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(sessionHash);return true}}));assert.equal(mutations,3);
 console.log('PASS TikTok journal: exact creator, source/consent, managed private staging approval, one write, read-only inbox status and no uncertain retry. Synthetic only.');
}finally{raw.close()}
