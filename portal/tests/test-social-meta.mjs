import assert from 'node:assert/strict';
import {test} from 'node:test';
import {metaIdentity,metaPrepare,metaAdvance} from '../worker/social-meta.js';
const at=1700000000000,pid='123456789',page='222222',container='333333',published='444444';
const sha='f'.repeat(64),head='d'.repeat(40),instance='b'.repeat(32);
const mutations=new Set(['INSTAGRAM_POST_IG_USER_MEDIA','INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH','FACEBOOK_PUBLISH_PAGE_REEL','FACEBOOK_CREATE_VIDEO_POST']);
function fixture(platform='instagram'){
 const seen=[],user={id:'user123',ownerRef:'a'.repeat(64),email:'owner@example.test',access:'full',verified:true},expected={projectId:'pr_exact',authConfigId:'ac_exact'},connection={id:'ca_exact',...expected,platform,userId:'pidailey-upload-'+user.id,status:'ACTIVE',accountType:'PRIVATE',enabled:true,authConfigEnabled:true};
 const binding={userId:user.id,ownerRef:user.ownerRef,email:user.email,platform,...expected,connectionId:connection.id,connectionUserId:connection.userId,providerId:pid,destinationId:platform==='instagram'?pid:page};
 const link={...binding,status:'linked',explicit:true,verifier:'authenticated_owner'};
 const approval={...binding,requestId:'req_1',assetId:'asset_1',fileId:'exact_drive_file',generation:'immutable_generation',storageIdentity:'1'.repeat(64),sha256:sha,size:123456,mime:'video/mp4',run:'one',creationInstance:instance,revision:7,sourceHead:head,title:'',caption:'Caption #exact',format:'reel',visibility:'published',aiGenerated:true,shareToFeed:false,status:'approved',explicit:true,confirmedAt:at-10,expiresAt:at+100000};
 const media={...approval,private:true,immutable:true,verified:true,transport:'composio_private_transfer',deliveryApproved:true,expiresAt:Date.now()+600000,file:{name:'final.mp4',mimetype:'video/mp4',s3key:'verified/opaque-file'}};
 const replies={INSTAGRAM_GET_USER_INFO:{id:pid,username:'ivideo',account_type:'BUSINESS'},FACEBOOK_GET_CURRENT_USER:{id:pid,name:'Owner',email:user.email},FACEBOOK_LIST_MANAGED_PAGES:{data:[{id:page,name:'Owner Page',tasks:['CREATE_CONTENT'],access_token:'DO NOT LEAK'},{id:'99999',name:'Not writable',tasks:['MODERATE']}]},INSTAGRAM_POST_IG_USER_MEDIA:{id:container},INSTAGRAM_GET_POST_STATUS:{id:container,status_code:'FINISHED'},INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH:{id:published},FACEBOOK_PUBLISH_PAGE_REEL:{video_id:published,upload_success:true,finish_success:true,video_state:'PUBLISHED'},FACEBOOK_CREATE_VIDEO_POST:{id:published}};
 const ctx={enabled:true,platform,user,expected,connection,link,approval,now:at,resolveMedia:async()=>media,checkpoint:async()=>true,revalidate:async()=>true,execute:async(slug,args,conn)=>{seen.push({slug,args,conn});assert.equal(conn,connection);const r=replies[slug];assert.ok(r,'unknown provider action '+slug);if(r instanceof Error)throw r;return {successful:true,data:r}}};
 return {ctx,seen,replies,media};
}
const writes=f=>f.seen.filter(x=>mutations.has(x.slug));
const reject=p=>assert.rejects(p,/Meta publishing unavailable/);
test('Instagram discovery is authenticated, no email guessed, exact profile',async()=>{
 const f=fixture(),i=await metaIdentity(f.ctx);assert.equal(i.providerId,pid);assert.equal(i.identity,'explicit_link');assert.equal(i.destinations.length,1);assert.equal(f.seen[0].args.ig_user_id,'me');assert.equal(writes(f).length,0);
 f.replies.INSTAGRAM_GET_USER_INFO.account_type='PERSONAL';await reject(metaIdentity(f.ctx));
 f.replies.INSTAGRAM_GET_USER_INFO.account_type='CREATOR';assert.equal((await metaIdentity(f.ctx)).providerId,pid);
 f.replies.INSTAGRAM_GET_USER_INFO.email='another@example.test';await reject(metaIdentity(f.ctx));
});
test('Facebook email gate and exact authorized Page list; tokens do not escape',async()=>{
 const f=fixture('facebook');const i=await metaIdentity(f.ctx);assert.equal(i.identity,'provider_email');assert.deepEqual(i.destinations,[{id:page,name:'Owner Page'}]);assert.ok(!JSON.stringify(i).includes('DO NOT LEAK'));assert.equal(f.seen[1].args.fields,'id,name,tasks');
 for(const email of [undefined,'wrong@example.test',null]){f.replies.FACEBOOK_GET_CURRENT_USER.email=email;await reject(metaIdentity(f.ctx));}
 f.replies.FACEBOOK_GET_CURRENT_USER.email=f.ctx.user.email;f.replies.FACEBOOK_GET_CURRENT_USER.email_verified=false;await reject(metaIdentity(f.ctx));
});
test('owner, project, scope, config, access and private connection enforced before any provider call',async()=>{
 for(const [path,value] of [['user.verified',false],['user.email',null],['user.access','read_only'],['connection.userId','another'],['connection.authConfigId','ac_other'],['connection.projectId','pr_other'],['connection.platform','facebook'],['connection.status','EXPIRED'],['connection.enabled',false],['connection.authConfigEnabled',false],['connection.accountType','SHARED']]){
  const f=fixture();const [obj,key]=path.split('.');f.ctx[obj][key]=value;await reject(metaIdentity(f.ctx));assert.equal(f.seen.length,0,path);
 }
});
test('Facebook paginates only bounded explicit fields and rejects looping cursors',async()=>{
 const f=fixture('facebook');let n=0;const prev=f.ctx.execute;f.ctx.execute=async(slug,args,conn)=>slug==='FACEBOOK_LIST_MANAGED_PAGES'?{successful:true,data:{data:[{id:String(22+n++),name:'Page',tasks:['CREATE_CONTENT']}],paging:{next:'https://untrusted.example/a',cursors:{after:'loop'}}}}:prev(slug,args,conn);await reject(metaIdentity(f.ctx));assert.equal(n,2);
});
test('missing, mismatched explicit links and expired or altered approval forbid writes',async()=>{
 for(const [obj,key,value] of [['link','explicit',false],['link','providerId','999'],['link','destinationId','999'],['link','ownerRef','b'.repeat(64)],['link','connectionId','ca_other'],['approval','explicit',false],['approval','status','pending'],['approval','expiresAt',at],['approval','ownerRef','c'.repeat(64)],['approval','sha256','123'],['approval','size',0],['approval','creationInstance','bad'],['approval','sourceHead','bad'],['approval','visibility','private'],['approval','format','video']]){
  const f=fixture();f.ctx[obj][key]=value;await reject(metaPrepare(f.ctx));assert.equal(writes(f).length,0,key);
 }
});
test('Instagram create, processing poll, fresh ready check, submit exact immutable source once',async()=>{
 const f=fixture();let job=await metaPrepare(f.ctx);assert.equal(writes(f).length,0);assert.equal(job.state,'prepared');job=await metaAdvance(f.ctx,job);assert.equal(job.state,'processing');assert.equal(job.containerId,container);
 assert.deepEqual(writes(f)[0].args,{ig_user_id:pid,media_type:'REELS',video_file:f.media.file,caption:f.ctx.approval.caption,share_to_feed:false,is_ai_generated:true});
 await reject(metaAdvance(f.ctx,job));f.ctx.now=job.nextPollAt;f.replies.INSTAGRAM_GET_POST_STATUS.status_code='IN_PROGRESS';job=await metaAdvance(f.ctx,job);assert.equal(job.state,'processing');assert.equal(job.pollCount,1);f.ctx.now=job.nextPollAt;f.replies.INSTAGRAM_GET_POST_STATUS.status_code='FINISHED';job=await metaAdvance(f.ctx,job);assert.equal(job.state,'ready');job=await metaAdvance(f.ctx,job);assert.equal(job.state,'submitted');assert.equal(job.providerMediaId,published);
 assert.deepEqual(writes(f)[1].args,{ig_user_id:pid,creation_id:container,max_wait_seconds:0});await reject(metaAdvance(f.ctx,job));assert.equal(writes(f).length,2);
});
test('Instagram stale status, mismatched container and in-flight approval changes block publish',async()=>{
 let f=fixture(),job=await metaAdvance(f.ctx,await metaPrepare(f.ctx));f.ctx.now=job.nextPollAt;f.replies.INSTAGRAM_GET_POST_STATUS.id='999';await reject(metaAdvance(f.ctx,job));f.replies.INSTAGRAM_GET_POST_STATUS.id=container;job=await metaAdvance(f.ctx,job);
 f.replies.INSTAGRAM_GET_POST_STATUS.status_code='PUBLISHED';let result=await metaAdvance(f.ctx,job);assert.equal(result.state,'uncertain');assert.equal(writes(f).length,1);
 f=fixture();job=await metaAdvance(f.ctx,await metaPrepare(f.ctx));f.ctx.now=job.nextPollAt;job=await metaAdvance(f.ctx,job);f.ctx.approval.caption='different';await reject(metaAdvance(f.ctx,job));assert.equal(writes(f).length,1);
});
test('revalidate after async media resolution immediately before write and fail closed',async()=>{
 const f=fixture();const job=await metaPrepare(f.ctx);let resolved=false;f.ctx.resolveMedia=async()=>{resolved=true;return f.media};f.ctx.revalidate=async()=>!resolved;await reject(metaAdvance(f.ctx,job));assert.equal(writes(f).length,0);
});
test('immutable private source requires exact owner/hash/revision/media; rejects URLs and untrusted references',async()=>{
 for(const [key,value] of [['private',false],['immutable',false],['verified',false],['sha256','a'.repeat(64)],['revision',8],['ownerRef','b'.repeat(64)],['connectionId','ca_other'],['requestId','other'],['file',{name:'file.mp4',mimetype:'video/mp4',s3key:'https://drive.example/view'}],['file',{name:'../file.mp4',mimetype:'video/mp4',s3key:'opaque'}],['file',{name:'file.mp4',mimetype:'video/mp4',s3key:'../file'}]]){
  const f=fixture(),job=await metaPrepare(f.ctx);f.media[key]=value;await reject(metaAdvance(f.ctx,job));assert.equal(writes(f).length,0,key);
 }
});
test('Facebook revalidates Page CREATE_CONTENT tasks; explicit draft or publish only',async()=>{
 let f=fixture('facebook'),job=await metaPrepare(f.ctx);f.replies.FACEBOOK_LIST_MANAGED_PAGES.data[0].tasks=['MODERATE'];await reject(metaAdvance(f.ctx,job));assert.equal(writes(f).length,0);
 f=fixture('facebook');f.ctx.approval.visibility='draft';f.media.visibility='draft';f.replies.FACEBOOK_PUBLISH_PAGE_REEL.video_state='DRAFT';job=await metaAdvance(f.ctx,await metaPrepare(f.ctx));assert.equal(job.state,'draft');assert.equal(writes(f)[0].args.video_state,'DRAFT');
 f=fixture('facebook');job=await metaAdvance(f.ctx,await metaPrepare(f.ctx));assert.equal(job.state,'submitted');assert.equal(writes(f)[0].args.page_id,page);assert.equal(writes(f)[0].args.video_state,'PUBLISHED');await reject(metaAdvance(f.ctx,job));
 f=fixture('facebook');f.ctx.approval.format='video';f.ctx.approval.aiGenerated=false;f.media.format='video';job=await metaAdvance(f.ctx,await metaPrepare(f.ctx));assert.equal(writes(f)[0].slug,'FACEBOOK_CREATE_VIDEO_POST');assert.equal(writes(f)[0].args.published,true);assert.equal(job.state,'submitted');
});
test('all mutating provider ambiguity becomes terminal uncertain, never blindly retried',async()=>{
 for(const platform of ['instagram','facebook']){
  const f=fixture(platform);f.replies[platform==='instagram'?'INSTAGRAM_POST_IG_USER_MEDIA':'FACEBOOK_PUBLISH_PAGE_REEL']=Error('provider timeout: secret source key');const job=await metaAdvance(f.ctx,await metaPrepare(f.ctx));assert.equal(job.state,'uncertain');assert.ok(!JSON.stringify(job).includes('secret'));await reject(metaAdvance(f.ctx,job));assert.equal(writes(f).length,1);
 }
 const f=fixture('facebook');f.replies.FACEBOOK_PUBLISH_PAGE_REEL.finish_success=false;const job=await metaAdvance(f.ctx,await metaPrepare(f.ctx));assert.equal(job.state,'uncertain');assert.equal(job.providerMediaId,published);
});
test('durable compare-and-set fence blocks concurrent duplicate external mutation',async()=>{
 const f=fixture('facebook'),job=await metaPrepare(f.ctx);let current=job;
 f.ctx.checkpoint=async(before,after)=>{if(JSON.stringify(current)!==JSON.stringify(before))return false;current=after;return true};
 const results=await Promise.allSettled([metaAdvance(f.ctx,job),metaAdvance(f.ctx,job)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);assert.equal(writes(f).length,1);assert.equal(current.state,'submitted');
});
test('short-lived verified delivery and private transport declaration are required',async()=>{
 for(const [key,value] of [['deliveryApproved',false],['expiresAt',Date.now()-1000],['expiresAt',Date.now()+3601000],['storageIdentity','2'.repeat(64)],['generation','different'],['fileId','different']]){
  const f=fixture(),job=await metaPrepare(f.ctx);f.media[key]=value;await reject(metaAdvance(f.ctx,job));assert.equal(writes(f).length,0,key);
 }
});
