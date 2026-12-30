import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareYouTubeUpload,youtubeUploadStep,validateYouTubeSession,createYouTubeProxyTransport,YOUTUBE_CHUNK_BYTES,YOUTUBE_MAX_BYTES} from '../worker/social-youtube.js';

const now=Date.now();
const owner='a'.repeat(22);
const link={ownerId:owner,email:'owner@example.com',projectId:'pr_social',authConfigId:'ac_youtube',connectionId:'ca_youtube',connectionUserId:'pidailey-upload-'+owner,providerSubject:'12345678',channelId:'UC'+'a'.repeat(22)};
const bytes=new Uint8Array(YOUTUBE_CHUNK_BYTES*2+123);for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
const hash=createHash('sha256').update(bytes).digest('hex');
const artifact={ownerId:link.ownerId,runId:'synthetic-video-run',creationInstance:'b'.repeat(32),storageIdentity:'c'.repeat(64),artifactId:'receipt1',fileId:'drive1',generation:'revision1',sha256:hash,size:bytes.length,mime:'video/mp4'};
const metadata={title:'Approved synthetic video',description:'A description\nMore details.',tags:['one','two'],categoryId:'22',privacyStatus:'private',madeForKids:false,containsSyntheticMedia:false};
const prepared=prepareYouTubeUpload({link,artifact,metadata});
assert.equal(prepareYouTubeUpload({link,artifact,metadata}).fingerprint,prepared.fingerprint);
const session='https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=syntheticsession123';
const videoId='abcdefghijk';
const receipt={id:videoId,snippet:{channelId:link.channelId},status:{privacyStatus:metadata.privacyStatus}};
function fixture(){
 let job={id:'uploadjob',fingerprint:prepared.fingerprint,state:'ready',offset:0,session:null,videoId:null};
 const consent={jobId:job.id,ownerId:link.ownerId,fingerprint:prepared.fingerprint,confirmed:true,confirmedAt:now-1000,expiresAt:now+3600_000};
 const original={...link,active:true,private:true,emailVerified:true,configName:'youtube_users',provider:'youtube',oauthScopesVerified:true};
 const source={...artifact,immutable:true,private:true,verified:true};
 let writes=0,offset=0,inits=0,chunks=0,calls=[],loseChunk=false,loseInit=false,corruptReceipt=false,hostileSession=false,forceResponse=null,conflict=false,changedChunk=false,changedLinkOnRead=false;
 const sent=new Uint8Array(bytes.length);
 const transport=async r=>{
  calls.push(r.op);assert.deepEqual(r.link,link);
  if(r.op==='init'){
   inits++;assert.equal(job.state,'initializing');
   assert.equal(new URL(r.endpoint).hostname,'www.googleapis.com');
   assert.deepEqual(r.body,{snippet:{title:metadata.title,description:metadata.description,tags:metadata.tags,categoryId:metadata.categoryId},status:{privacyStatus:'private',selfDeclaredMadeForKids:false,containsSyntheticMedia:false}});
   assert.equal(r.headers['X-Upload-Content-Length'],String(bytes.length));
   if(loseInit)throw Error('simulated lost ack');
   return {status:200,headers:{Location:hostileSession?'https://evil.example/upload/youtube/v3/videos?upload_id=123456789':session}};
  }
  assert.equal(r.endpoint,session);
  if(forceResponse)return forceResponse;
  if(r.op==='probe'){
   assert.equal(r.bytes.length,0);assert.equal(r.headers['Content-Range'],'bytes */'+bytes.length);
   return offset===bytes.length?{status:200,data:receipt}:{status:308,headers:offset?{Range:'bytes=0-'+(offset-1)}:{}};
  }
  chunks++;
  assert.equal(r.headers['Content-Length'],String(r.bytes.length));
  assert.equal(r.headers['Content-Range'],`bytes ${offset}-${offset+r.bytes.length-1}/${bytes.length}`);
  assert.ok(r.bytes.length<=YOUTUBE_CHUNK_BYTES);
  sent.set(r.bytes,offset);offset+=r.bytes.length;
  if(loseChunk)throw Error('simulated lost ack');
  if(offset===bytes.length)return {status:200,data:corruptReceipt?{...receipt,snippet:{channelId:'UC'+'d'.repeat(22)}}:receipt};
  return {status:308,headers:{range:'bytes=0-'+(offset-1)}};
 };
 const readChunk=async(a,start,end)=>{
  assert.deepEqual(a,artifact);if(changedLinkOnRead)original.emailVerified=false;
  return {start,end,generation:changedChunk?'wrong':artifact.generation,bytes:bytes.slice(start,end)};
 };
 const checkpoint=async(before,after)=>{
  if(conflict)return false;
  assert.deepEqual(before,job);job={...after};writes++;return true;
 };
 const run=overrides=>youtubeUploadStep({prepared,job,consent,resolveIdentity:async()=>original,verifySource:async()=>source,readChunk,transport,checkpoint,now,...overrides});
 return {run,consent,original,source,transport,readChunk,checkpoint,sent,get job(){return job},get counts(){return {writes,offset,inits,chunks,calls:[...calls]}},set loseChunk(v){loseChunk=v},set loseInit(v){loseInit=v},set corruptReceipt(v){corruptReceipt=v},set hostileSession(v){hostileSession=v},set forceResponse(v){forceResponse=v},set conflict(v){conflict=v},set changedChunk(v){changedChunk=v},set changedLinkOnRead(v){changedLinkOnRead=v}};
}

let f=fixture();
for(const v of ['https://evil.example/upload/youtube/v3/videos?upload_id=123456789','https://www.googleapis.com/a?upload_id=123456789','http://www.googleapis.com/upload/youtube/v3/videos?upload_id=123456789','https://www.googleapis.com/upload/youtube/v3/videos?upload_id=123456789&upload_id=abcdefghi','https://www.googleapis.com/upload/youtube/v3/videos?upload_id=123456789&redirect_uri=https://evil.example','https://www.googleapis.com:8888/upload/youtube/v3/videos?upload_id=123456789','https://x@www.googleapis.com/upload/youtube/v3/videos?upload_id=123456789'])assert.throws(()=>validateYouTubeSession(v),/session_invalid/);
assert.equal(validateYouTubeSession(session),session);
assert.throws(()=>prepareYouTubeUpload({link,artifact:{...artifact,ownerId:'j'.repeat(22)},metadata}),/owner_mismatch/);
assert.throws(()=>prepareYouTubeUpload({link,artifact:{...artifact,size:YOUTUBE_MAX_BYTES+1},metadata}),/artifact_invalid/);
assert.throws(()=>prepareYouTubeUpload({link:{...link,connectionUserId:'pg-test'},artifact,metadata}),/link_invalid/);
assert.throws(()=>prepareYouTubeUpload({link:{...link,channelId:'UCshort'},artifact,metadata}),/link_invalid/);
assert.throws(()=>prepareYouTubeUpload({link,artifact,metadata:{...metadata,madeForKids:null}}),/metadata_invalid/);
assert.throws(()=>prepareYouTubeUpload({link,artifact,metadata:{...metadata,evil:'other'}}),/metadata_invalid/);
assert.throws(()=>prepareYouTubeUpload({link,artifact,metadata:{...metadata,title:'<wrong>'}}),/metadata_invalid/);
await assert.rejects(()=>f.run({consent:{...f.consent,confirmed:false}}),/consent_required/);
await assert.rejects(()=>f.run({consent:{...f.consent,expiresAt:now}}),/consent_required/);
await assert.rejects(()=>f.run({prepared:{...prepared,metadata:{...metadata,title:'edited after approval'}}}),/state_invalid|payload_changed/);
f.original.emailVerified=false;
await assert.rejects(()=>f.run(),/identity_unverified/);
f.original.emailVerified=true;f.original.channelId='UC'+'d'.repeat(22);
await assert.rejects(()=>f.run(),/identity_unverified/);
f.original.channelId=link.channelId;f.original.authConfigId='ac_wrong';
await assert.rejects(()=>f.run(),/identity_unverified/);
f.original.authConfigId=link.authConfigId;f.original.oauthScopesVerified=false;
await assert.rejects(()=>f.run(),/identity_unverified/);
f.original.oauthScopesVerified=true;f.original.configName='youtube_user';f.source.generation='wrong';
await assert.rejects(()=>f.run(),/artifact_unverified/);
f.source.generation=artifact.generation;f.source.immutable=false;
await assert.rejects(()=>f.run(),/artifact_unverified/);
f.source.immutable=true;f.conflict=true;
await assert.rejects(()=>f.run(),/checkpoint_conflict/);
assert.deepEqual(f.counts.calls,[]);
f.conflict=false;
assert.deepEqual(await f.run(),{state:'uploading',offset:0});
assert.equal(f.job.session,session);
f.changedChunk=true;
await assert.rejects(()=>f.run(),/chunk_invalid/);
assert.equal(f.counts.chunks,0);
f.changedChunk=false;f.changedLinkOnRead=true;
await assert.rejects(()=>f.run(),/identity_unverified/);
assert.equal(f.counts.chunks,0);
f.changedLinkOnRead=false;f.original.emailVerified=true;
f.loseChunk=true;
await assert.rejects(()=>f.run(),/simulated lost ack/);
assert.equal(f.job.offset,0);assert.equal(f.counts.offset,YOUTUBE_CHUNK_BYTES);
f.loseChunk=false;
assert.deepEqual(await f.run(),{state:'uploading',offset:YOUTUBE_CHUNK_BYTES*2});
f.loseChunk=true;
await assert.rejects(()=>f.run(),/simulated lost ack/);
assert.equal(f.job.offset,YOUTUBE_CHUNK_BYTES*2);assert.equal(f.counts.offset,bytes.length);
f.loseChunk=false;
assert.deepEqual(await f.run(),{state:'complete',offset:bytes.length,videoId});
assert.equal(f.job.session,null);assert.equal(f.counts.inits,1);assert.equal(f.counts.chunks,3);assert.equal(createHash('sha256').update(f.sent).digest('hex'),hash);
const count=f.counts.calls.length;assert.equal((await f.run()).videoId,videoId);assert.equal(f.counts.calls.length,count);

f=fixture();f.loseInit=true;await assert.rejects(()=>f.run(),/simulated lost ack/);assert.equal(f.job.state,'initializing');f.loseInit=false;await assert.rejects(()=>f.run(),/initialization_uncertain/);assert.equal(f.counts.inits,1);
f=fixture();f.hostileSession=true;await assert.rejects(()=>f.run(),/session_invalid/);assert.equal(f.job.state,'initializing');
f=fixture();await f.run();f.forceResponse={status:308,headers:{range:'bytes=0-123'}};await assert.rejects(()=>f.run(),/offset_invalid/);assert.equal(f.counts.chunks,0);
f.forceResponse={status:200,data:{...receipt,snippet:{channelId:'UC'+'f'.repeat(22)}}};await assert.rejects(()=>f.run(),/receipt_unverified/);assert.equal(f.job.state,'uploading');
f.forceResponse={status:410,headers:{}};await assert.rejects(()=>f.run(),/session_expired/);assert.equal(f.counts.inits,1);
f.forceResponse=null;await f.run();f.forceResponse={status:308,headers:{}};await assert.rejects(()=>f.run(),/offset_invalid/);

const proxyCalls=[];
assert.throws(()=>createYouTubeProxyTransport({enabled:false,link,apiKey:'test-private-api-key-123'}),/not_configured/);
const proxy=createYouTubeProxyTransport({enabled:true,link,apiKey:'test-private-api-key-123',fetcher:async(url,opts)=>{
 assert.equal(url,'https://backend.composio.dev/api/v3.1/tools/execute/proxy');assert.equal(opts.redirect,'error');assert.equal(opts.headers['x-api-key'],'test-private-api-key-123');
 const request=JSON.parse(opts.body);assert.equal(request.connected_account_id,link.connectionId);assert.equal(request.user_id,link.connectionUserId);proxyCalls.push(request);
 return Response.json(request.method==='POST'?{status:200,headers:{location:session}}:{status:308,headers:{range:'bytes=0-'+(YOUTUBE_CHUNK_BYTES-1)}});
}});
await assert.rejects(()=>proxy({op:'probe',link:{...link,connectionId:'ca_wrong'},endpoint:session,headers:{'Content-Length':'0','Content-Range':'bytes */123'},bytes:new Uint8Array()}),/route_mismatch/);
await assert.rejects(()=>proxy({op:'probe',link,endpoint:session,headers:{Authorization:'evil','Content-Length':'0','Content-Range':'bytes */123'},bytes:new Uint8Array()}),/route_mismatch/);
assert.equal(proxyCalls.length,0);
f=fixture();
assert.deepEqual(await f.run({transport:proxy}),{state:'uploading',offset:0});
const noProgressProbe=await proxy({op:'probe',link,endpoint:session,headers:{'Content-Length':'0','Content-Range':'bytes */'+bytes.length},bytes:new Uint8Array()});
assert.equal(noProgressProbe.status,308);
const data=bytes.slice(0,YOUTUBE_CHUNK_BYTES);
await proxy({op:'chunk',link,endpoint:session,headers:{'Content-Type':'video/mp4','Content-Length':String(data.length),'Content-Range':'bytes 0-'+(data.length-1)+'/'+bytes.length},bytes:data});
assert.equal(proxyCalls.length,3);
assert.equal(Buffer.from(proxyCalls[2].binary_body.base64,'base64').compare(Buffer.from(data)),0);
// Upstream proxy status is nested; only the pinned nonredirected JSON
// envelope can authorize an acknowledgment. Never return binary or raw errors.
for(const response of [
 new Response('sensitive',{status:401}),
 new Response('sensitive',{status:200,headers:{'content-type':'text/html'}}),
 new Response('{}',{status:200,headers:{'content-type':'application/json','content-length':'999999'}}),
 Response.json({status:200,data:{},error:'sensitive'}),
 Response.json({status:200,data:{},binary_data:{base64:'sensitive'}}),
 Response.json({status:700}),
]){
 const invalid=createYouTubeProxyTransport({enabled:true,link,apiKey:'test-private-api-key-123',fetcher:async()=>response});
 await assert.rejects(()=>invalid({op:'probe',link,endpoint:session,headers:{'Content-Length':'0','Content-Range':'bytes */'+bytes.length},bytes:new Uint8Array()}),/youtube_(transport_uncertain|upstream_invalid)/);
}
console.log('YouTube isolated upload protocol: exact identity/consent and immutable source, chunk cap, durable offsets, lost initialization/chunk acknowledgement, hostile URLs, and exact Composio route verified.');
