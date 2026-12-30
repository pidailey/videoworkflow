// Real HTTP controller -> real durable D1 journal -> real YouTube bridge and
// pinned proxy. Only provider, identity policy and private media are fixtures;
// no injected publication adapter, real account, provider call or post.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createSocialUploadWorkspace} from '../worker/social-upload-workspace.js';
import {sessionHash,cookie} from '../worker/auth.js';
import {YOUTUBE_CHUNK_BYTES,youtubePublicationMetadataHash} from '../worker/social-youtube.js';

const origin='https://workflow.example.test',project='pr_fixture',account='U'.repeat(22),email='u@example.test',owner_ref='a'.repeat(64),profile='googledrive_fixture',generation='g1',token=Buffer.alloc(32,71).toString('base64url');
const sessionUrl='https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=synthetic-test-session',videoId='abcdefghijk',projectKey='synthetic-private-project-key-123';
const bytes=new Uint8Array(YOUTUBE_CHUNK_BYTES+19).fill(29),sha=createHash('sha256').update(bytes).digest('hex'),md5=createHash('md5').update(bytes).digest('hex');
const input={platform:'youtube',run:'run-fixture',creation_instance:'d'.repeat(32),expected_head:'e'.repeat(40),expected_revision:21,mode:'unlisted',disclosures:{made_for_kids:false,altered_synthetic:true}};
const flags={title:'Approved title',description:'Reviewed description',tags:['sample','safe'],categoryId:'22',privacyStatus:'unlisted',madeForKids:false,containsSyntheticMedia:true};

function fixture(){
 const raw=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const db={prepare(sql){const p=(params=[])=>({bind(...a){return p(a)},first:async()=>raw.prepare(sql).get(...params)??null,all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}),_run:()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return p()},async batch(stmts){raw.exec('BEGIN');try{const result=stmts.map(s=>s._run());raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}}};
 const epoch=Math.floor(Date.now()/1000),clock=Date.now;
 const actor={id:account,email,owner_ref,revision:1,status:'approved',access:'full',drive_profile:profile,key_created:generation};
 const link={account_id:account,account_revision:1,owner_ref,platform:'youtube',project,config:'ac_fixture',connection:'ca_fixture',user_id:'pidailey-upload-'+account,subject:'google_subject',target:'UC'+'x'.repeat(22),callback_receipt:'b'.repeat(64),email_matched:1};
 const LINK=['account_id','account_revision','owner_ref','platform','project','config','connection','user_id','subject','target'];
 const identity={platform:'youtube',connection:link.connection,subject:link.subject,target:link.target,label:'Verified channel',source:'provider',authorized:true,email,email_verified:true};
 let live=true,invalidGrant=false,failedPreflight=false,badPreflightPin=false,badRangePin=false,changed=false,privateReads=0,offset=0,loseChunk=false;
 const calls=[],sent=new Uint8Array(bytes.length);
 const env={WORKFLOW_DB:db,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'1'.repeat(64),WORKFLOW_COMPOSIO_PROJECT_ID:project,WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID:project,SERVER_DRIVE_COMPOSIO_PROJECT_ID:project,CONSOLE_SHARED:{workflowKeyGrant:async()=>live?{email,profile,keyCreated:generation,ownerRef:owner_ref,access:'full'}:null,nativeMediaPublicationScope:async()=>null},SOCIAL_ACCOUNT_LINK_ENABLED:'true',SOCIAL_CALLBACK_VERIFIER_ENABLED:'true',SOCIAL_MANAGED_OAUTH_READY:'true',SOCIAL_OAUTH_STATE_SECRET:'2'.repeat(64),SOCIAL_COMPOSIO_PROJECT_ID:project,SOCIAL_VERIFIER_READBACK:{readProjectVerifier:async()=>null},SOCIAL_UPLOAD_ENABLED:'true',NATIVE_FINAL_MEDIA_BROKER_ENABLED:'1',SERVER_DRIVE_SOCIAL_MEDIA_READ_ENABLED:'1',SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED:'1',NATIVE_FINAL_MEDIA_JOURNAL:{resolveNativeMediaJournal:async()=>null},SOCIAL_UPLOAD_POLICY_VERIFIER:{readPublicationPolicy:async selected=>{
  assert.deepEqual(selected,Object.fromEntries(LINK.map(k=>[k,link[k]])));
  return {...selected,source:'provider_publication_readback',observed_at:Math.floor(Date.now()/1000),product_approved:true,transport_verified:true,modes:['private','unlisted'],granted_scopes:invalidGrant?['openid','email']:['https://www.googleapis.com/auth/youtube.upload'],category_id:'22',category_label:'People & Blogs'};
 }},SOCIAL_YOUTUBE_PROXY_VERIFIED:'true',SOCIAL_YOUTUBE_SESSION_KEY:'9'.repeat(64)};
 const sid=sessionHash(env,token);
 raw.prepare("INSERT INTO portal_key_accounts VALUES(?,?,?,?, 'approved','full',1,?,?)").run(account,email,profile,owner_ref,epoch,epoch);
 raw.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sid,account,generation,epoch+7200,epoch);
 raw.prepare('INSERT INTO portal_social_links(account_id,account_revision,owner_ref,platform,project,config,connection,user_id,subject,target,label,email_matched,callback_verified_at,link_attempt_hash,callback_receipt,linked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(account,1,owner_ref,link.platform,project,link.config,link.connection,link.user_id,link.subject,link.target,identity.label,1,epoch,'c'.repeat(64),link.callback_receipt,epoch);
 const source=s=>({source:{account_id:account,account_revision:1,owner_ref,run:s.run,creation_instance:s.creation_instance,source_head:s.expected_head,source_revision:s.expected_revision,final_review_sha256:'1'.repeat(64),approval_scope_sha256:'2'.repeat(64),storage_identity:'3'.repeat(64),artifact_id:'4'.repeat(64),file_id:'file_fixture',artifact_generation:changed?'generation_changed':'generation_fixture',artifact_sha256:sha,artifact_size:bytes.length,mime_type:'video/mp4',metadata_sha256:'7'.repeat(64)},metadata:{title:flags.title,description:flags.description,tags:flags.tags,summary:'Summary'},filename:'final.mp4',md5,duration_ms:40000,proof:'journal_and_review_verified',physical_verified:false});
 const auth={id:account,revision:1,sessionHash:sid};
 const contextFactory=async(req,ev,p)=>{assert.equal(ev,env);assert.equal(p,'youtube');assert(req.headers.get('cookie')===cookie(token).split(';')[0]);return {actor,sid,db,link,identity,identityProvider:{identity:async(l,target)=>{assert.deepEqual(l,link);assert.equal(target,link.target);return identity}},scope:{project,key:projectKey,config:link.config},current:async()=>{if(!live)throw Error('revoked');return true}}};
 const sourceFactory=async(ev,s,session)=>{assert.equal(ev,env);assert.deepEqual(session,auth);return source(s)};
 const readMedia=async(ev,s,session,range,options)=>{
  assert.equal(ev,env);assert.deepEqual(session,auth);const pin=source(s).source;assert.deepEqual(options.expectedSource,pin);
  const [,startString,endString]=/^bytes=(\d+)-(\d+)$/.exec(range),start=Number(startString),end=Number(endString);
  privateReads++;calls.push('range');
  if(failedPreflight)throw Error('fixture private Drive denied');
  return {sourcePin:{...pin,...(badPreflightPin||badRangePin&&calls.includes('probe')?{artifact_generation:'wrong_generation'}:{})},start,end,size:bytes.length,mime:'video/mp4',bytes:bytes.slice(start,end+1)};
 };
 const row=()=>raw.prepare('SELECT * FROM portal_social_upload_jobs').get();
 const fetcher=async(url,opts)=>{
  assert.equal(url,'https://backend.composio.dev/api/v3.1/tools/execute/proxy');assert.equal(opts.method,'POST');assert.equal(opts.redirect,'error');assert.equal(opts.headers['x-api-key'],projectKey);
  const r=JSON.parse(opts.body);assert.equal(r.connected_account_id,link.connection);assert.equal(r.user_id,link.user_id);
  const headers=Object.fromEntries(r.parameters.map(h=>[h.name,h.value]));assert.ok(r.parameters.every(h=>h.type==='header'));
  if(r.method==='POST'){
   calls.push('init');assert.ok(privateReads>0,'must physically preflight the private media before any initialization');
   assert.equal(row().phase,'writing');assert.equal(new URL(r.endpoint).pathname,'/upload/youtube/v3/videos');assert.equal(headers['X-Upload-Content-Length'],String(bytes.length));assert.equal(headers['X-Upload-Content-Type'],'video/mp4');
   assert.deepEqual(r.body,{snippet:{title:flags.title,description:flags.description,tags:flags.tags,categoryId:flags.categoryId},status:{privacyStatus:flags.privacyStatus,selfDeclaredMadeForKids:flags.madeForKids,containsSyntheticMedia:flags.containsSyntheticMedia}});
   return Response.json({status:200,headers:{Location:sessionUrl}});
  }
  assert.equal(r.method,'PUT');assert.equal(r.endpoint,sessionUrl);
  const receipt={status:200,data:{id:videoId,snippet:{channelId:link.target},status:{privacyStatus:flags.privacyStatus}}};
  if(headers['Content-Range'].startsWith('bytes */')){calls.push('probe');assert.equal(r.binary_body.base64,'');return Response.json(offset===bytes.length?receipt:{status:308,headers:offset?{Range:'bytes=0-'+(offset-1)}:{}})}
  calls.push('chunk');assert.equal(row().phase,'writing');const payload=Buffer.from(r.binary_body.base64,'base64');
  assert.equal(headers['Content-Range'],`bytes ${offset}-${offset+payload.length-1}/${bytes.length}`);assert.equal(r.binary_body.content_type,'video/mp4');sent.set(payload,offset);offset+=payload.length;
  if(loseChunk)throw Error('fixture lost acknowledgement');
  return Response.json(offset===bytes.length?receipt:{status:308,headers:{Range:'bytes=0-'+(offset-1)}});
 };
 // No adapter/policyFactory injection: actual YouTube bridge, actual policy
 // validation, journal and narrow proxy execute all the way through.
 const ws=createSocialUploadWorkspace({clock,fetcher,contextFactory,sourceFactory,readMedia});
 const call=async(path,b,status=200)=>{const req=new Request(origin+'/api/social-upload/'+path,{method:'POST',headers:{origin,cookie:cookie(token).split(';')[0],'content-type':'application/json'},body:JSON.stringify(b)});const r=await ws(req,env),j=await r.json();assert.equal(r.status,status,JSON.stringify(j));return j};
 const confirm=async()=>{const review=(await call('review',input)).review;assert.equal(review.mode,flags.privacyStatus);assert.deepEqual(review.disclosures,input.disclosures);assert.equal(review.category_label,'People & Blogs');assert.equal(calls.filter(v=>v==='init').length,0);return call('confirm',{...input,digest:review.digest,confirmed:true})};
 return {raw,row,calls,sent,confirm,call,env,set live(v){live=v},set invalidGrant(v){invalidGrant=v},set failedPreflight(v){failedPreflight=v},set badPreflightPin(v){badPreflightPin=v},set badRangePin(v){badRangePin=v},set changed(v){changed=v},set loseChunk(v){loseChunk=v}};
}
test('actual controller sends only exact consented YouTube metadata, pinned private bytes and encrypted receipt',async()=>{
 const f=fixture();try{
  const job=await f.confirm();assert.equal(job.phase,'uploading');assert.equal(f.row().metadata_sha256,youtubePublicationMetadataHash(flags));assert.equal(f.row().mode,'unlisted');assert.ok(f.row().encrypted_session.startsWith('v1.'));assert.equal(JSON.stringify(f.row()).includes(sessionUrl),false);
  const first=await f.call('continue',{job_id:job.job_id});assert.equal(first.phase,'uploading');assert.equal(first.offset,YOUTUBE_CHUNK_BYTES);
  const done=await f.call('continue',{job_id:job.job_id});assert.equal(done.phase,'submitted',JSON.stringify({calls:f.calls,phase:f.row().phase,offset:f.row().offset,error:f.row().last_error}));assert.equal(done.offset,bytes.length);assert.deepEqual(f.sent,bytes);assert.equal(f.row().provider_media_id,videoId);assert.equal(f.row().encrypted_session,null);assert.equal(f.calls.filter(v=>v==='init').length,1);
  assert.equal(JSON.stringify(done).includes(sessionUrl),false);await f.call('continue',{job_id:job.job_id},409);
 }finally{f.raw.close()}
});
test('first private range denied or wrong immutable receipt prevents initialization',async()=>{
 for(const condition of ['failedPreflight','badPreflightPin']){
  const f=fixture();try{const review=(await f.call('review',input)).review;f[condition]=true;await f.call('confirm',{...input,digest:review.digest,confirmed:true},condition==='failedPreflight'?503:409);assert.equal(f.calls.includes('range'),true);assert.equal(f.calls.includes('init'),false);assert.equal(f.row(),undefined)}finally{f.raw.close()}
 }
});
test('mismatched actual range receipt stops chunk, even with correct bytes',async()=>{
 const f=fixture();try{const job=await f.confirm();f.badRangePin=true;const result=await f.call('continue',{job_id:job.job_id});assert.equal(result.phase,'uploading');assert.equal(result.offset,0);assert.ok(f.calls.includes('range'));assert.equal(f.calls.includes('chunk'),false)}finally{f.raw.close()}
});
test('provider policy missing actual grant or changed consent never dispatches',async()=>{
 const f=fixture();try{
  f.invalidGrant=true;await f.call('review',input,503);f.invalidGrant=false;const review=(await f.call('review',input)).review;await f.call('confirm',{...input,disclosures:{...input.disclosures,made_for_kids:true},digest:review.digest,confirmed:true},409);
  f.changed=true;await f.call('confirm',{...input,digest:review.digest,confirmed:true},409);assert.ok(f.calls.every(x=>x==='range'));assert.equal(f.row(),undefined);
 }finally{f.raw.close()}
});
