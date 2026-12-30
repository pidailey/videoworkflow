import assert from 'node:assert/strict';
import {tiktokCreator,tiktokDraftPreview,tiktokDraftRequest,tiktokDraftStatus} from '../worker/social-tiktok.js';
const binding={toolkit:'tiktok',projectId:'pr_valid',authConfigId:'ac_tiktok_users',accountId:'ca_verified',userId:'verified-entity',ownerId:'a'.repeat(64),providerId:'tiktok-open-id'};
const source={artifactId:'final-video',creationInstance:'a'.repeat(32),mime:'video/mp4',size:1000,sha256:'b'.repeat(64)};
const request={mode:'draft',confirmed:true,targetId:binding.providerId,source};
let active=true,owner=binding.ownerId,provider=binding.providerId,account=binding.accountId,stagedPatch={},consent=true,draftEnabled=true,scope=['user.info.basic','video.upload'];
let status='PROCESSING_UPLOAD',behavior='normal',mutationCount=0,queryCount=0,lookupCount=0,stageCount=0;
const receipts=new Map();
const deps={get draftEnabled(){return draftEnabled},lookupIdentity:async b=>{lookupCount++;return {...b,active,private:true,ownerId:owner,providerId:provider,accountId:account,displayName:'Test creator',username:'test.creator',scopes:scope}},verifyConsent:async (b,r,c)=>consent&&r.confirmed===true&&r.targetId===b.providerId&&c.username==='test.creator',verifySource:async (b,s)=>{stageCount++;return {...s,verified:true,private:true,projectId:b.projectId,ownerId:b.ownerId,s3key:'1234/googledrive/verified.mp4',name:'render.mp4',expiresAt:Date.now()+300000,durationSec:42,...stagedPatch}},reserve:async (b,key,s)=>{
 const prior=receipts.get(key);if(prior)return {...prior,acquired:false};
 const r={key,binding:{...b},source:{...s},state:'unknown',publishId:null};receipts.set(key,r);return {...r,acquired:true};},record:async (b,key,patch,expected)=>{const r=receipts.get(key);assert.equal(b.ownerId,r.binding.ownerId);if(behavior==='record-fail'||r.state!==expected.state||r.publishId!==expected.publishId)return false;receipts.set(key,{...r,...patch});return true},readReceipt:async (b,key)=>receipts.get(key),execute:async (b,slug,args)=>{
 assert.deepEqual(b,binding);
 if(slug==='TIKTOK_UPLOAD_VIDEO'){
  mutationCount++;assert.deepEqual(args,{file_to_upload:{name:'render.mp4',mimetype:'video/mp4',s3key:'1234/googledrive/verified.mp4'},publish:false});
  if(behavior==='lost-ack')throw Error('provider network response lost');
  return {successful:true,error:null,data:{publish_id:behavior==='missing-id'?undefined:'draft-id-1',published:behavior==='mislabeled',upload_completed:behavior!=='incomplete',upload_url:'https://private.test/never-disclose'}};
 }
 assert.equal(slug,'TIKTOK_FETCH_PUBLISH_STATUS');assert.deepEqual(args,{publish_id:'draft-id-1'});queryCount++;
 return {successful:true,data:{data:{status},error:{code:'ok'}}};
}};
assert.deepEqual(await tiktokCreator(binding,deps),{displayName:'Test creator',username:'test.creator'});
const preview={mode:'draft',targetId:binding.providerId,source};
let previewReads=0;
const previewDeps={...deps,verifyPreview:async (b,s,c)=>{previewReads++;assert.deepEqual(b,binding);assert.deepEqual(s,source);return c.username==='test.creator'}};
assert.deepEqual(await tiktokDraftPreview(binding,preview,previewDeps),{mode:'draft',creator:{displayName:'Test creator',username:'test.creator'},media:{mime:'video/mp4',size:1000},finishInTikTok:true});assert.equal(previewReads,2);
await assert.rejects(()=>tiktokDraftPreview(binding,{...preview,mode:'direct'},previewDeps));
await assert.rejects(()=>tiktokDraftPreview(binding,{...preview,targetId:'wrong'},previewDeps));
await assert.rejects(()=>tiktokDraftPreview(binding,preview,{...previewDeps,verifyPreview:async()=>false}));
await assert.rejects(()=>tiktokDraftPreview(binding,preview,deps));
assert.equal(stageCount,0);assert.equal(mutationCount,0);

for(const invalid of [{...request,mode:'direct'},{...request,confirmed:false},{...request,targetId:'wrong'},{...request,source:{...source,sha256:'0'.repeat(63)}},{...request,source:{...source,artifactId:undefined}},{...request,source:{...source,mime:'image/png'}},{...request,source:{...source,size:4_000_000_001}},{...request,source:{...source,url:'https://drive.google.com/anything'}}])await assert.rejects(()=>tiktokDraftRequest(binding,invalid,deps));
assert.equal(stageCount,0);assert.equal(mutationCount,0);
for(const patch of [{verified:false},{private:false},{projectId:'pr_other'},{ownerId:'c'.repeat(64)},{sha256:'c'.repeat(64)},{size:2000},{mime:'video/webm'},{name:'render.webm'},{name:'../render.mp4'},{s3key:'https://untrusted.test/foo'},{s3key:'bucket/../file'},{expiresAt:Date.now()-1},{durationSec:601}]){stagedPatch=patch;await assert.rejects(()=>tiktokDraftRequest(binding,request,deps));}
stagedPatch={};
for(const [set,reset] of [[()=>active=false,()=>active=true],[()=>owner='c'.repeat(64),()=>owner=binding.ownerId],[()=>provider='wrong',()=>provider=binding.providerId],[()=>account='ca_wrong',()=>account=binding.accountId],[()=>consent=false,()=>consent=true],[()=>draftEnabled=false,()=>draftEnabled=true],[()=>scope=['user.info.basic'],()=>scope=['user.info.basic','video.upload']]]){set();await assert.rejects(()=>tiktokDraftRequest(binding,request,deps));reset();}
scope=['user.info.basic','video.upload','video.publish'];await assert.rejects(()=>tiktokDraftRequest(binding,request,deps));scope=['user.info.basic','video.upload'];
assert.equal(receipts.size,0);assert.equal(mutationCount,0);
const attempts=await Promise.all(Array.from({length:20},()=>tiktokDraftRequest(binding,request,deps)));assert.equal(mutationCount,1);assert.equal(new Set(attempts.map(a=>a.uploadId)).size,1);
const result=await tiktokDraftRequest(binding,request,deps);assert.equal(result.state,'processing');assert.equal(mutationCount,1);assert.deepEqual(Object.keys(result).sort(),['state','uploadId']);assert.match(result.uploadId,/^[a-f0-9]{64}$/);
const relink={...binding,accountId:'ca_relinked'};account=relink.accountId;await assert.rejects(()=>tiktokDraftRequest(relink,request,deps));account=binding.accountId;assert.equal(mutationCount,1);
await assert.rejects(()=>tiktokDraftRequest(binding,{...request,source:{...source,artifactId:'new-asset'}},{...deps,verifySource:async()=>{throw Error('https://private.example/internal?secret=key')}}),{message:'TikTok draft unavailable or operation outside scope.'});
for(const invalid of [{...binding,ownerId:'c'.repeat(64)},{...binding,accountId:'ca_other'},{...binding,providerId:'other'}])await assert.rejects(()=>tiktokDraftStatus(invalid,result.uploadId,deps));assert.equal(queryCount,0);
status='SEND_TO_USER_INBOX';assert.equal((await tiktokDraftStatus(binding,result.uploadId,deps)).state,'inbox-delivered');
status='PROCESSING_UPLOAD';assert.equal((await tiktokDraftStatus(binding,result.uploadId,deps)).state,'inbox-delivered');
status='bogus';assert.equal((await tiktokDraftStatus(binding,result.uploadId,deps)).state,'inbox-delivered');
status='PUBLISH_COMPLETE';assert.equal((await tiktokDraftStatus(binding,result.uploadId,deps)).state,'published');
const queries=queryCount;assert.equal((await tiktokDraftStatus(binding,result.uploadId,deps)).state,'published');assert.equal(queryCount,queries);
for(const [i,failure] of ['lost-ack','mislabeled','missing-id','record-fail'].entries()){
 behavior=failure;const req={...request,source:{...source,artifactId:'result-'+i}};const n=mutationCount;
 const out=await tiktokDraftRequest(binding,req,deps);assert.equal(out.state,'unknown');assert.equal(mutationCount,n+1);
 assert.equal((await tiktokDraftRequest(binding,req,deps)).state,'unknown');assert.equal(mutationCount,n+1);
 assert.equal((await tiktokDraftStatus(binding,out.uploadId,deps)).state,'unknown');assert.equal(queryCount,queries);
}
behavior='normal';const failed=await tiktokDraftRequest(binding,{...request,source:{...source,artifactId:'failed-result'}},deps);status='FAILED';assert.equal((await tiktokDraftStatus(binding,failed.uploadId,deps)).state,'failed');
console.log('TikTok draft-only: verified live account scope, exact private immutable media, explicit consent, 20-way dedup, asynchronous inbox/publish status, uncertainty recovery lock and no credential exposure PASS');
