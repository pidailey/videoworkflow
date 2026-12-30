// End-to-end real HTTP controller -> policy -> private staging -> Meta adapter
// -> immutable journal/CAS through SQLite. Only provider evidence/transport and
// canonical source reads are synthetic; no injected publication adapter.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {createSocialUploadWorkspace,socialPublicationCapability} from '../worker/social-upload-workspace.js';
import {createMetaIdentityProvider} from '../worker/social-identity-meta.js';
import {currentAccount,sessionHash,cookie} from '../worker/auth.js';
const API='https://backend.composio.dev/api/v3.1/',HOST='fixture-private-stage.s3.us-east-1.amazonaws.com',PREFIX='project-scope/',STORE=PREFIX+'unique-media',SECRET='fixture-social-provider-secret-key';
const provider='123456789',container='987654321',media='234567891',version='20261225_00';
const bytes=Buffer.alloc(1024*1024+127);for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
const sha=alg=>createHash(alg).update(bytes).digest('hex'),sha64=Buffer.from(sha('sha256'),'hex').toString('base64');
const timestamp=()=>Math.floor(Date.now()/1000);
function signedUrl() {
 const at=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
 const q=new URLSearchParams({'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':'AKIA1234567890123456/'+at.slice(0,8)+'/us-east-1/s3/aws4_request','X-Amz-Date':at,'X-Amz-Expires':'600','X-Amz-SignedHeaders':'content-type;host;x-amz-checksum-sha256','X-Amz-Signature':'a'.repeat(64),'x-id':'PutObject'});
 return 'https://'+HOST+'/'+STORE+'?'+q;
}
async function fixture(){
 const raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON');
 for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const db={prepare(sql){const p=(args=[])=>({bind(...a){return p(a)},first:async()=>raw.prepare(sql).get(...args)??null,all:async()=>({results:raw.prepare(sql).all(...args)}),run:async()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}),_run:()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...args).changes)}})});return p()},async batch(stmts){raw.exec('BEGIN');try{const v=stmts.map(s=>s._run());raw.exec('COMMIT');return v}catch(e){raw.exec('ROLLBACK');throw e}}};
 const origin='https://workflow.example.test',project='pr_fixture',config='ac_instagram',id='U'.repeat(22),email='creator@example.test',owner_ref='a'.repeat(64),profile='googledrive_fixture',generation='g1',token=Buffer.alloc(32,71).toString('base64url');
 const epoch=timestamp(),actor={id,email,owner_ref,revision:1,status:'approved',access:'full',drive_profile:profile,key_created:generation};
 const link={account_id:id,account_revision:1,owner_ref,platform:'instagram',project,config,connection:'ca_instagram',user_id:'pidailey-upload-'+id,subject:provider,target:provider,label:'@verifiedcreator',email_matched:0,callback_receipt:'b'.repeat(64),callback_verified_at:epoch,link_attempt_hash:'c'.repeat(64)};
 const scope={platform:'instagram',project,config,key:SECRET};
 const f={raw,db,actor,link,scope,reads:[],calls:[],policyGranted:true,privatePolicy:true,malformedPut:false,providerTimeout:false,providerStatus:'FINISHED',changed:false,live:true};
 const env={WORKFLOW_DB:db,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'1'.repeat(64),WORKFLOW_COMPOSIO_PROJECT_ID:project,WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID:project,SERVER_DRIVE_COMPOSIO_PROJECT_ID:project,CONSOLE_SHARED:{workflowKeyGrant:async()=>f.live?{email,profile,keyCreated:generation,ownerRef:owner_ref,access:'full'}:null,nativeMediaPublicationScope:async()=>null},SOCIAL_ACCOUNT_LINK_ENABLED:'true',SOCIAL_CALLBACK_VERIFIER_ENABLED:'true',SOCIAL_MANAGED_OAUTH_READY:'true',SOCIAL_OAUTH_STATE_SECRET:'2'.repeat(64),SOCIAL_COMPOSIO_PROJECT_ID:project,SOCIAL_VERIFIER_READBACK:{readProjectVerifier:async()=>null},SOCIAL_UPLOAD_ENABLED:'true',NATIVE_FINAL_MEDIA_BROKER_ENABLED:'1',SERVER_DRIVE_SOCIAL_MEDIA_READ_ENABLED:'1',SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED:'1',NATIVE_FINAL_MEDIA_JOURNAL:{resolveNativeMediaJournal:async()=>null},SOCIAL_STAGE_ENABLED:'1',SOCIAL_STAGE_HOST:HOST,SOCIAL_STAGE_REGION:'us-east-1',SOCIAL_STAGE_PREFIX:PREFIX,SOCIAL_STAGE_BUCKET_OWNER:'111122223333',SOCIAL_UPLOAD_POLICY_VERIFIER:{
  readPublicationPolicy:async l=>({...l,source:'provider_publication_readback',observed_at:timestamp(),product_approved:f.policyGranted,transport_verified:true,private_staging_verified:true,modes:['published'],granted_scopes:['instagram_business_basic','instagram_business_content_publish'],tool_schema_verified:true,tool_versions:{INSTAGRAM_POST_IG_USER_MEDIA:version,INSTAGRAM_GET_POST_STATUS:version,INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH:version}}),
  readStoragePolicy:async l=>({source:'verified_provider_storage_policy',storageMode:'composio-managed',project:l.project,config:l.config,storageHost:HOST,region:'us-east-1',keyPrefix:PREFIX,bucketOwner:'111122223333',private:f.privatePolicy,publicAccessBlocked:f.privatePolicy,toolTransportPrivate:true,sourceAclUnchanged:true,observedAt:Date.now(),minimumRetentionMs:86400000,verified:true})
 }};
 const sid=sessionHash(env,token);
 raw.prepare("INSERT INTO portal_key_accounts VALUES(?,?,?,?,'approved','full',1,?,?)").run(id,email,profile,owner_ref,epoch,epoch);
 raw.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sid,id,generation,epoch+7200,epoch);
 raw.prepare('INSERT INTO portal_social_links(account_id,account_revision,owner_ref,platform,project,config,connection,user_id,subject,target,label,email_matched,callback_verified_at,link_attempt_hash,callback_receipt,linked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,1,owner_ref,link.platform,project,config,link.connection,link.user_id,provider,provider,link.label,0,epoch,link.link_attempt_hash,link.callback_receipt,epoch);
 const input={platform:'instagram',run:'meta-workspace-fixture',creation_instance:'d'.repeat(32),expected_head:'e'.repeat(40),expected_revision:21,mode:'published',disclosures:{ai_generated:true}};
 const source=sel=>({source:{account_id:id,account_revision:1,owner_ref,run:sel.run,creation_instance:sel.creation_instance,source_head:sel.expected_head,source_revision:sel.expected_revision,final_review_sha256:'3'.repeat(64),approval_scope_sha256:'4'.repeat(64),storage_identity:'5'.repeat(64),artifact_id:'6'.repeat(64),file_id:'private_drive_file',artifact_generation:'native_generation',artifact_sha256:f.changed?'7'.repeat(64):sha('sha256'),artifact_size:bytes.length,mime_type:'video/mp4',metadata_sha256:'8'.repeat(64)},metadata:{title:'Reviewed title',description:'Reviewed caption #exact',tags:['exact'],summary:'Summary'},filename:'final.mp4',md5:sha('md5'),duration_ms:40000,proof:'journal_and_review_verified',physical_verified:false});
 const row=()=>raw.prepare('SELECT * FROM portal_social_upload_jobs').get(),stage=()=>raw.prepare('SELECT * FROM portal_social_stage').get();
 const oauth={account:async v=>{assert.equal(v.connection,link.connection);return {id:link.connection,project_id:project,user_id:link.user_id,auth_config:{id:config,auth_scheme:'OAUTH2',is_disabled:false},toolkit:{slug:'instagram'},status:'ACTIVE',account_type:'PRIVATE',is_disabled:false}}};
 let url;
 const fetcher=async (loc,o)=>{
  if(loc===API+'auth_configs/'+config){assert.equal(o.headers['x-api-key'],SECRET);assert.equal(o.method,'GET');return Response.json({id:config,name:'instagram_users',toolkit:{slug:'instagram'},status:'ENABLED',auth_scheme:'OAUTH2',project_id:project})}
  if(loc===API+'files/upload/request'){f.calls.push('presign');assert.equal(stage().state,'reserved');assert.equal(o.method,'POST');assert.equal(o.headers['x-api-key'],SECRET);assert.deepEqual(JSON.parse(o.body),{toolkit_slug:'instagram',tool_slug:'INSTAGRAM_POST_IG_USER_MEDIA',filename:'final.mp4',mimetype:'video/mp4',md5:sha('md5')});url=signedUrl();return Response.json({id:'private_file_fixture',key:STORE,new_presigned_url:url,newPresignedUrl:url,type:'new',metadata:{storage_backend:'s3'}})}
  if(loc===url){f.calls.push('put');assert.equal(stage().state,'putting');assert.equal(o.method,'PUT');assert.equal(o.redirect,'error');assert.equal(o.headers['content-type'],'video/mp4');assert.equal(o.headers['x-amz-checksum-sha256'],sha64);assert(!o.headers['x-api-key']);assert(!o.headers['x-amz-acl']);assert.deepEqual(Buffer.from(o.body),bytes);return new Response(null,{status:200,headers:{'x-amz-checksum-sha256':f.malformedPut?'wrong':sha64,'x-amz-checksum-type':'FULL_OBJECT'}})}
  assert(loc.startsWith(API+'tools/execute/'));assert.equal(o.headers['x-api-key'],SECRET);assert.equal(o.method,'POST');assert.equal(o.redirect,'error');
  const slug=loc.slice((API+'tools/execute/').length),d=JSON.parse(o.body);assert.equal(d.connected_account_id,link.connection);assert.equal(d.user_id,link.user_id);
  if(slug==='INSTAGRAM_GET_USER_INFO'){assert.deepEqual(d.arguments,{ig_user_id:'me',fields:'id,username,account_type'});return Response.json({successful:true,data:{id:provider,username:'verifiedcreator',account_type:'BUSINESS'}})}
  f.calls.push(slug);assert.equal(d.version,version);
  if(slug==='INSTAGRAM_POST_IG_USER_MEDIA'){
   assert.equal(row().phase,'writing');assert.equal(stage().state,'verified');assert.deepEqual(d.arguments,{ig_user_id:provider,media_type:'REELS',video_file:{name:'final.mp4',mimetype:'video/mp4',s3key:STORE},caption:'Reviewed caption #exact',share_to_feed:false,is_ai_generated:true});
   if(f.providerTimeout)throw Error('synthetic provider timeout');return Response.json({successful:true,data:{id:container}});
  }
  if(slug==='INSTAGRAM_GET_POST_STATUS'){assert.deepEqual(d.arguments,{creation_id:container,fields:'status_code'});return Response.json({successful:true,data:{id:container,status_code:f.providerStatus}})}
  if(slug==='INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH'){assert.equal(row().phase,'writing');assert.equal(row().provider_operation_id,container);assert.deepEqual(d.arguments,{ig_user_id:provider,creation_id:container,max_wait_seconds:0});return Response.json({successful:true,data:{id:media}})}
  throw Error('Unexpected provider fixture request');
 };
 const contextFactory=async(req,ev,p)=>{
  assert.equal(ev,env);assert.equal(p,'instagram');const current=async()=>{const a=await currentAccount(req,env);assert.equal(a?.id,id);return true};
  await current();const identityProvider=createMetaIdentityProvider({scope,actor,oauthProvider:oauth,fetcher,recheck:current});
  return {actor,sid,db,link,scope,oauth,identityProvider,identity:await identityProvider.identity(link,provider),current};
 };
 const sourceFactory=async(ev,sel,session)=>{assert.equal(ev,env);assert.deepEqual(session,{id,revision:1,sessionHash:sid});return source(sel)};
 const readMedia=async(ev,sel,session,range,{expectedSource})=>{
  assert.equal(ev,env);assert.equal(sel.run,input.run);assert.deepEqual(session,{id,revision:1,sessionHash:sid});assert.deepEqual(expectedSource,source(sel).source);const m=/^bytes=(\d+)-(\d+)$/.exec(range);assert(m);const start=Number(m[1]),end=Number(m[2]);assert(end-start+1<=1024*1024);f.reads.push([start,end]);return {start,end,size:bytes.length,bytes:new Uint8Array(bytes.subarray(start,end+1)),mime:'video/mp4',sourcePin:{...expectedSource}};
 };
 const ws=createSocialUploadWorkspace({fetcher,contextFactory,sourceFactory,readMedia}); // real policy and adapters
 const request=(path,b)=>new Request(origin+'/api/social-upload/'+path,{method:'POST',headers:{origin,cookie:cookie(token).split(';')[0],'content-type':'application/json'},body:JSON.stringify(b)});
 const call=async(path,b,expected=200)=>{const r=await ws(request(path,b),env),out=await r.json();assert.equal(r.status,expected,JSON.stringify(out));return out};
 return {...f,env,input,row,stage,call,contextFactory,request,state:f};
}
test('Real root Meta controller: review → checksum-verified private stage → IG container → reconcile → submitted',async()=>{
 const f=await fixture();try{
  const context=await f.contextFactory(f.request('review',f.input),f.env,'instagram');assert.equal((await socialPublicationCapability(f.env,context)).upload_available,true);
  const review=(await f.call('review',f.input)).review;assert.equal(review.target_label,'@verifiedcreator');assert.deepEqual(review.disclosures,{ai_generated:true});assert.deepEqual(f.calls,[]);
  const altered={...f.input,disclosures:{ai_generated:false}};await f.call('confirm',{...altered,digest:review.digest,confirmed:true},409);assert.deepEqual(f.calls,[]);
  const confirmed=await f.call('confirm',{...f.input,digest:review.digest,confirmed:true});assert.equal(confirmed.phase,'processing');assert.equal(f.stage().state,'verified');assert.equal(f.stage().integrity,'s3-sha256');assert.equal(f.row().provider_operation_id,container);
  assert.deepEqual(f.reads.filter(r=>r[0]>0),[[1024*1024,bytes.length-1]]);assert(f.reads.filter(r=>r[0]===0).length>=3);
  f.state.providerStatus='IN_PROGRESS';assert.equal((await f.call('continue',{job_id:confirmed.job_id})).phase,'processing');
  f.state.providerStatus='FINISHED';assert.equal((await f.call('continue',{job_id:confirmed.job_id})).phase,'ready');
  const submitted=await f.call('continue',{job_id:confirmed.job_id});assert.equal(submitted.phase,'submitted');assert.equal(f.row().provider_media_id,media);assert.deepEqual(f.calls,['presign','put','INSTAGRAM_POST_IG_USER_MEDIA','INSTAGRAM_GET_POST_STATUS','INSTAGRAM_GET_POST_STATUS','INSTAGRAM_GET_POST_STATUS','INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH']);
  assert(!JSON.stringify(submitted).includes(media));assert(!JSON.stringify(submitted).includes(STORE));assert(!JSON.stringify(f.stage()).includes('X-Amz-Signature'));
  await f.call('continue',{job_id:confirmed.job_id},409);assert.equal(f.calls.filter(x=>x==='put').length,1);
 }finally{f.raw.close()}
});
test('Real root failure path: missing policy blocks review; incorrect S3 checksum permanently blocks transfer and publication',async()=>{
 const f=await fixture();try{
  f.state.policyGranted=false;await f.call('review',f.input,503);assert.deepEqual(f.calls,[]);f.state.policyGranted=true;
  const review=(await f.call('review',f.input)).review;f.state.malformedPut=true;
  const job=await f.call('confirm',{...f.input,digest:review.digest,confirmed:true});assert.equal(job.phase,'failed');assert.equal(f.stage().state,'uncertain');assert.deepEqual(f.calls,['presign','put']);
  f.state.malformedPut=false;await f.call('continue',{job_id:job.job_id},409);assert.equal(f.row().phase,'failed');assert.deepEqual(f.calls,['presign','put']);assert.equal(f.row().provider_operation_id,null);
 }finally{f.raw.close()}
});
