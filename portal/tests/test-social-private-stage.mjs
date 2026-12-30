import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {prepareSocialPublication,reserveSocialPublication,acquireSocialPublicationLease} from '../worker/social-upload-journal.js';
import {stagePrivateSocialMedia,SOCIAL_STAGE_MAX_BYTES} from '../worker/social-private-stage.js';
const at=1700000000,rawBytes=Buffer.from('exact synthetic private video bytes'),hex=(alg,b=rawBytes)=>createHash(alg).update(b).digest('hex'),sha64=Buffer.from(hex('sha256'),'hex').toString('base64'),md564=Buffer.from(hex('md5'),'hex').toString('base64');
const fixtureDate=new Date(at*1000).toISOString().replace(/[-:]/g,'').replace('.000Z','Z');
const API='https://backend.composio.dev/api/v3.1/files/upload/request',host='pidailey-private-fixture.s3.us-east-1.amazonaws.com',storageKey='project-scope/unique-file',secret='fixture-key-never-logged-abcdef';
const bad=p=>assert.rejects(p,/Verified private social staging unavailable/);
function makePresign({signed='content-md5;content-type;host;x-amz-checksum-sha256',hostOverride=host,key=storageKey,params={}}={}){
 const q=new URLSearchParams({'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':'AKIA1234567890123456/'+fixtureDate.slice(0,8)+'/us-east-1/s3/aws4_request','X-Amz-Date':fixtureDate,'X-Amz-Expires':'600','X-Amz-SignedHeaders':signed,'X-Amz-Signature':'a'.repeat(64),'x-id':'PutObject',...params});
 const url='https://'+hostOverride+'/'+key+'?'+q;
 return {id:'fixture_file_id',key,new_presigned_url:url,newPresignedUrl:url,type:'new',metadata:{storage_backend:'s3'}};
}
async function fixture(platform='instagram',mode=platform==='facebook'?'draft':platform==='tiktok'?'draft':'published',size=rawBytes.length){
 const raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON');
 for(const file of readdirSync(new URL('../migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const db={prepare(sql){const wrap=(args=[])=>({bind(...v){return wrap(v)},first:async()=>raw.prepare(sql).get(...args)||null,run:async()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...args).changes)}})});return wrap()}};
 const account_id='A'.repeat(22),owner_ref='a'.repeat(64),sessionHash='b'.repeat(64),subject=platform==='tiktok'?'exact_open_id':'123456789',target=platform==='facebook'?'222222':subject;
 raw.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,'approved','full',1,?,?)").run(account_id,'owner@example.test','drive-one',owner_ref,at,at);
 raw.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash,account_id,'generation',at+100000,at);
 const job={account_id,account_revision:1,owner_ref,platform,project:'pr_one',config:'ac_one',connection:'ca_one',user_id:'pidailey-upload-'+account_id,subject,target,link_receipt:'9'.repeat(64),run:'synthetic-run',creation_instance:'c'.repeat(32),source_head:'d'.repeat(40),source_revision:1,final_review_sha256:'e'.repeat(64),approval_scope_sha256:'f'.repeat(64),storage_identity:'1'.repeat(64),artifact_id:'2'.repeat(64),file_id:'private-drive-id',artifact_generation:'rev1',artifact_sha256:hex('sha256'),artifact_size:size,mime_type:'video/mp4',metadata_sha256:'4'.repeat(64),mode};
 raw.prepare('INSERT INTO portal_social_links(account_id,account_revision,owner_ref,platform,project,config,connection,user_id,subject,target,label,email_matched,callback_verified_at,link_attempt_hash,callback_receipt,linked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(account_id,1,owner_ref,platform,job.project,job.config,job.connection,job.user_id,subject,target,'Verified Target',platform==='facebook'?1:0,at,'8'.repeat(64),job.link_receipt,at);
 const prep=prepareSocialPublication(job),consent={confirmed:true,digest:prep.consent_hash,confirmed_at:at-1,expires:at+10000},base={jobId:prep.job_id,scopeHash:prep.scope_hash,sessionHash};
 await reserveSocialPublication(db,{scope:job,consent,sessionHash,now:at});const held=await acquireSocialPublicationLease(db,{...base,leaseTokenHash:'5'.repeat(64),mode:'work',now:at});
 const lease={...base,leaseTokenHash:held.lease_token_hash,leaseEpoch:held.lease_epoch,expectedVersion:held.version},proof={...job,job_id:held.job_id,scope_hash:held.scope_hash,consent_hash:held.consent_hash,verified:true,private:true,immutable:true,sourceAclUnchanged:true,deliveryApproved:true};
 const scope={enabled:true,project:job.project,config:job.config,key:secret,region:'us-east-1',storageHost:host,keyPrefix:'project-scope/',bucketOwner:'111122223333'};
 const policy={...scope,source:'verified_provider_storage_policy',storageMode:'composio-managed',private:true,publicAccessBlocked:true,toolTransportPrivate:true,sourceAclUnchanged:true,observedAt:at*1000,minimumRetentionMs:86400000,verified:true};
 const reads=[],calls=[],row=()=>raw.prepare('SELECT * FROM portal_social_stage WHERE job_id=?').get(held.job_id);
 const f={raw,db,job,scope,lease,policy,proof,reads,calls,row,presign:makePresign(),putHeaders:{'x-amz-checksum-sha256':sha64,'x-amz-checksum-type':'FULL_OBJECT'},bytes:rawBytes,md5:hex('md5'),time:at*1000,sourceChange:null};
 const options={db,lease,scope,verifyLinkedAccount:async()=>({id:job.connection,project_id:job.project,user_id:job.user_id,auth_config:{id:job.config,auth_scheme:'OAUTH2',is_disabled:false},toolkit:{slug:platform},status:'ACTIVE',account_type:'PRIVATE',is_disabled:false}),now:()=>f.time,verifyStoragePolicy:async()=>f.policy,recheckSource:async()=>f.sourceChange||f.proof,readVerifiedSource:async()=>{reads.push(1);return {...f.proof,md5:f.md5,filename:'final.mp4',duration_ms:20000,body:new ReadableStream({start(controller){controller.enqueue(new Uint8Array(f.bytes));controller.close()}})}},fetcher:async(url,o)=>{
  if(url.endsWith('/auth_configs/'+job.config)){assert.equal(o.method,'GET');assert.equal(o.headers['x-api-key'],secret);return Response.json(f.configResponse||{id:job.config,name:platform+'_users',toolkit:{slug:platform},status:'ENABLED',auth_scheme:'OAUTH2',project_id:job.project})}
  if(url===API){calls.push('presign');assert.equal(row().state,'reserved');assert.equal(o.method,'POST');assert.equal(o.headers['x-api-key'],secret);assert.deepEqual(JSON.parse(o.body),{toolkit_slug:platform,tool_slug:{instagram:'INSTAGRAM_POST_IG_USER_MEDIA',facebook:'FACEBOOK_PUBLISH_PAGE_REEL',tiktok:'TIKTOK_UPLOAD_VIDEO'}[platform],filename:'final.mp4',mimetype:'video/mp4',md5:hex('md5')});assert.equal(o.redirect,'error');return Response.json(f.presign)}
  calls.push('put');assert.equal(row().state,'putting');assert.equal(url,f.presign.new_presigned_url);assert.equal(o.method,'PUT');assert.equal(o.redirect,'error');assert.equal(o.headers['content-type'],'video/mp4');assert(!o.headers['x-api-key']);assert(!o.headers['x-amz-acl']);assert.deepEqual(Buffer.from(o.body),rawBytes);
  if(f.putError)throw Error('SENSITIVE REQUEST URL SHOULD NEVER LEAK');
  return new Response(null,{status:200,headers:f.putHeaders});
 }};
 f.options=options;f.run=()=>stagePrivateSocialMedia(options);return f;
}
test('Exact job-scoped signed SHA256 upload, actual SQLite journal, same receipt reuse, no URL/secret persisted',async()=>{
 for(const p of ['instagram','facebook','tiktok']){
  const f=await fixture(p);const x=await f.run();assert.deepEqual(f.calls,['presign','put']);assert.equal(x.staging,'composio-managed');assert.equal(x.private,true);assert.equal(x.file.s3key,storageKey);assert.equal(x.scope_hash,f.row().scope_hash);assert.equal(x.durationSec,20);assert.equal(f.row().integrity,'s3-sha256');assert.equal(f.row().state,'verified');assert.deepEqual(await f.run(),x);assert.deepEqual(f.calls,['presign','put']);assert.equal(f.reads.length,1);
  for(const content of [JSON.stringify(x),JSON.stringify(f.row())]){assert(!content.includes('X-Amz'));assert(!content.includes(secret));assert(!content.includes(host))}
  f.raw.close();
 }
});
test('Signed Content-MD5 requires actual matching single-PUT SSE-S3 ETag; no ETag alone or multipart',async()=>{
 const f=await fixture();f.presign=makePresign({signed:'content-md5;content-type;host'});f.putHeaders={'etag':'"'+hex('md5')+'"','x-amz-server-side-encryption':'AES256'};await f.run();assert.equal(f.row().integrity,'s3-single-put-md5');f.raw.close();
 for(const headers of [{'etag':'"'+hex('md5')+'"'},{'etag':'"'+hex('md5')+'-2"','x-amz-server-side-encryption':'AES256'},{'etag':'"'+hex('md5')+'"','x-amz-server-side-encryption':'aws:kms'},{'x-amz-checksum-sha256':'wrong'}]){
  const f=await fixture();f.presign=makePresign({signed:'content-md5;content-type;host'});f.putHeaders=headers;await bad(f.run());assert.equal(f.row().state,'uncertain');await bad(f.run());assert.deepEqual(f.calls,['presign','put']);f.raw.close();
 }
});
test('Foreign host/key, unsigned checksum/content-type, ACL or multipart query, expiry and duplicate query denied before PUT',async()=>{
 const mutations=[
  makePresign({hostOverride:'evil.example.test'}),makePresign({key:'unrelated/path'}),makePresign({signed:'host'}),makePresign({signed:'content-type;host'}),makePresign({params:{'x-amz-acl':'public-read'}}),makePresign({params:{partNumber:'1',uploadId:'other'}}),makePresign({params:{'X-Amz-Expires':'1'}}),makePresign({params:{'X-Amz-Expires':'7200'}}),makePresign({params:{'x-amz-checksum-sha256':'wrong'}}),{...makePresign(),newPresignedUrl:'https://evil.example'},
 ];
 const d=makePresign();d.new_presigned_url+='&X-Amz-Expires=600';d.newPresignedUrl=d.new_presigned_url;mutations.push(d);
 for(const x of mutations){const f=await fixture();f.presign=x;await bad(f.run());assert.deepEqual(f.calls,['presign']);assert.equal(f.row().state,'uncertain');await bad(f.run());assert.deepEqual(f.calls,['presign']);f.raw.close()}
});
test('Exact source and policy recheck before allocation: wrong hash, bytes, MD5, ACL, consent, oversized and BYOB fail closed',async()=>{
 for(const modify of [f=>f.bytes=Buffer.from('changed bytes'),f=>f.md5='0'.repeat(32),f=>f.proof.sourceAclUnchanged=false,f=>f.proof.consent_hash='0'.repeat(64),f=>f.policy.publicAccessBlocked=false,f=>f.policy.toolTransportPrivate=false,f=>f.policy.storageMode='byob',f=>f.scope.enabled=false,f=>f.configResponse={id:'ac_other'},f=>f.options.verifyLinkedAccount=async()=>({status:'EXPIRED'})]){
  const f=await fixture();modify(f);await bad(f.run());assert.equal(f.calls.length,0);assert.equal(f.row(),undefined);f.raw.close()
 }
 const f=await fixture('instagram','published',SOCIAL_STAGE_MAX_BYTES+1);await bad(f.run());assert.equal(f.reads.length,0);f.raw.close();
});
test('Ambiguous PUT cannot be repeated, concurrent same lease at most one presign+PUT, immutable receipt enforced',async()=>{
 const f=await fixture();f.putError=true;await bad(f.run());assert.equal(f.row().state,'uncertain');await bad(f.run());assert.deepEqual(f.calls,['presign','put']);f.raw.close();
 const p=await fixture();const q=await Promise.allSettled([p.run(),p.run()]);assert.equal(q.filter(x=>x.status==='fulfilled').length,1);assert.deepEqual(p.calls,['presign','put']);assert.throws(()=>p.raw.prepare('DELETE FROM portal_social_stage').run(),/dedupe/);assert.throws(()=>p.raw.prepare("UPDATE portal_social_stage SET storage_key='x/y'").run(),/immutable/);p.raw.close();
});
test('Session revocation or source change between allocation and PUT blocks transfer forever',async()=>{
 const f=await fixture(),fetcher=f.options.fetcher;
 f.options.fetcher=async(url,o)=>{const r=await fetcher(url,o);if(url===API)f.sourceChange={...f.proof,source_head:'0'.repeat(40)};return r};
 await bad(f.run());assert.equal(f.calls.length,1);assert.equal(f.row().state,'uncertain');f.sourceChange=null;await bad(f.run());assert.equal(f.calls.length,1);f.raw.close();
});
