import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {serverStorageIdentity,openServerStorageFinalMedia} from '../worker/server-storage-provider.js';
import {readVerifiedFinalMediaRange} from '../worker/social-media-source.js';
const U=1024*1024,data=new Uint8Array(U+64);for(let i=0;i<data.length;i++)data[i]=(i*13+17)%251;
const hash=(x,a='sha256')=>createHash(a).update(x).digest('hex');
const host='temp.'+'1'.repeat(32)+'.r2.cloudflarestorage.com',other='temp.'+'2'.repeat(32)+'.r2.cloudflarestorage.com';
const env={SERVER_DRIVE_COMPOSIO_API_KEY:'synthetic-storage-key-only',SERVER_DRIVE_COMPOSIO_USER_ID:'server',SERVER_DRIVE_COMPOSIO_PROJECT_ID:'pr_test',SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID:'ac_test',SERVER_DRIVE_COMPOSIO_CONNECTION_ID:'ca_test',SERVER_DRIVE_OWNER_PERMISSION_ID:'owner',SERVER_DRIVE_ROOT_ID:'top',SERVER_DRIVE_RUN_ROOT_ID:'runs',SERVER_DRIVE_USER_ASSETS_ROOT_ID:'assets',SERVER_DRIVE_TEMP_ROOT_ID:'temps',SERVER_DRIVE_COMPOSIO_STAGING_HOST:host};
const ci='1'.repeat(32),run='canary',marker='Pidailey server run video/'+run+' '+ci;
const folder=(id,name,parent,description)=>({id,name,mimeType:'application/vnd.google-apps.folder',parents:[parent],description,ownedByMe:true,shared:false,trashed:false});
const root=name=>'Pidailey dedicated server storage v1: '+name;
const file={id:'media',name:'final.mp4',mimeType:'video/mp4',parents:['video-folder'],description:marker+' artifact videos '+hash(data),ownedByMe:true,shared:false,trashed:false,size:String(data.length),sha256Checksum:hash(data),md5Checksum:hash(data,'md5')};
const files=new Map([['root',folder('myroot','root','none','none')],['top',folder('top','pidailey-server','myroot',root('pidailey-server'))],['runs',folder('runs','run','top',root('run'))],['assets',folder('assets','user_assets','top',root('user_assets'))],['temps',folder('temps','temporary','top',root('temporary'))],['run-folder',folder('run-folder','video--'+run+'--'+ci,'runs',marker)],['video-folder',folder('video-folder','videos','run-folder',marker+' videos')],['media',file]]);
let providerCalls=0,rangeCalls=[],stagedHost=host,signedCalls=0,badStatus=206,badRange=false,badLength=false,badDescriptor=false,redirect=false,encoded=false,extraACL=false,failPostAcl=false,mutateAfterRead=false;
const res=(status,data)=>Response.json({status,data});
const signed=()=>`https://${stagedHost}/download/media?X-Amz-Date=${new Date().toISOString().replace(/[-:]|\.\d{3}/g,'')}&X-Amz-Expires=900&X-Amz-Signature=${'1'.repeat(64)}`;
const fetcher=async(url,opt)=>{
 providerCalls++;const u=new URL(url);assert.equal(opt.redirect,'error');
 if(u.hostname===host||u.hostname===other||u.hostname==='bucket.s3.amazonaws.com'){
  signedCalls++;assert.equal(opt.method,'GET');assert.equal(opt.headers['x-api-key'],undefined);assert.equal(opt.headers.Authorization,undefined);const m=/^bytes=(\d+)-(\d+)$/.exec(opt.headers.Range);assert.ok(m);const start=Number(m[1]),end=Number(m[2]);rangeCalls.push([start,end]);
  if(redirect)return new Response(null,{status:302,headers:{Location:'https://evil.invalid/'}});
  const payload=data.slice(start,end+1);if(mutateAfterRead)payload[0]^=1;if(failPostAcl)extraACL=true;
  return new Response(payload,{status:badStatus,headers:{'content-type':'video/mp4','content-length':badLength?'1':String(payload.length),'content-range':badRange?'bytes 0-0/1':`bytes ${start}-${end}/${data.length}`,...(encoded?{'content-encoding':'gzip'}:{})}})
 }
 assert.equal(u.hostname,'backend.composio.dev');assert.equal(opt.headers['x-api-key'],env.SERVER_DRIVE_COMPOSIO_API_KEY);
 if(u.pathname.endsWith('/connected_accounts')){assert.equal(u.searchParams.get('user_ids'),'server');assert.equal(u.searchParams.get('auth_config_ids'),'ac_test');return Response.json({items:[{id:'ca_test',user_id:'server',auth_config:{id:'ac_test',project_id:'pr_test'},toolkit:{slug:'googledrive'},account_type:'PRIVATE',status:'ACTIVE'}]})}
 assert.equal(u.pathname,'/api/v3.1/tools/execute/proxy');const b=JSON.parse(opt.body);assert.equal(b.method,'GET');assert.equal(b.connected_account_id,'ca_test');assert.equal(b.user_id,'server');const g=new URL(b.endpoint);assert.equal(g.origin,'https://www.googleapis.com');
 if(g.pathname.endsWith('/about'))return res(200,{user:{permissionId:'owner'},storageQuota:{limit:'15000000000',usage:'0'}});
 if(g.pathname.endsWith('/permissions'))return res(200,{permissions:[{id:'owner',type:'user',role:'owner'},...(extraACL&&g.pathname.includes('/media/')?[{id:'anyone',type:'anyone',role:'reader'}]:[])]});
 if(g.searchParams.get('alt')==='media'){assert.equal(g.pathname,'/drive/v3/files/media');return Response.json({status:200,binary_data:{size:badDescriptor?1:data.length,url:signed()}})}
 const stored=files.get(g.pathname.split('/').at(-1));return stored?res(200,stored):res(404,{});
};
const identity=await serverStorageIdentity(env,fetcher);assert.equal(identity.ready,true);
const scope={pipeline:'video',run,creation_instance:ci,creator_id:'2'.repeat(64),source_head:'3'.repeat(40),source_revision:5,final_review_sha256:'4'.repeat(64),approval_scope_sha256:'5'.repeat(64),storage_identity:identity.identity,owner_permission_id:'owner',folder_id:'run-folder',container_id:'video-folder',artifact_sha256:hash(data),artifact_size:data.length,artifact_filename:'final.mp4'};
const row={upload_id:'6'.repeat(64),job_id:'7'.repeat(32),lease_epoch:1,account_id:'portal-test',run_id:run,source_head:'8'.repeat(40),source_revision:4,creation_instance:ci,creator_id:scope.creator_id,storage_identity:scope.storage_identity,folder_id:scope.folder_id,container_id:scope.container_id,kind:'videos',filename:scope.artifact_filename,mime_type:'video/mp4',sha256:scope.artifact_sha256,md5:hash(data,'md5'),size_bytes:data.length,public_safe:0,file_id:'media',receipt:null,receipt_expires_ms:null,offset:data.length,status:'ready',view_link:null,lock_token:null,lock_until:null,transport:'native'};
const chunks=[0,1].map(i=>({upload_id:row.upload_id,chunk_index:i,sha256:hash(data.slice(i*U,(i+1)*U)),size_bytes:data.slice(i*U,(i+1)*U).length}));
const read=()=>readVerifiedFinalMediaRange({scope,receiptRows:[row],chunkRows:chunks,range:`bytes=${U-2}-${U+2}`,checkCurrent:async()=>scope,verifyHistoricalSource:async()=>true,openVerifiedPrivateMedia:(s,r)=>openServerStorageFinalMedia(env,s,r,fetcher)});
const before=providerCalls;await assert.rejects(read);assert.equal(providerCalls,before);env.SERVER_DRIVE_SOCIAL_MEDIA_READ_ENABLED='1';await assert.rejects(read);assert.equal(providerCalls,before);env.SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED='1';
const value=await read();assert.deepEqual(value.bytes,data.slice(U-2,U+3));assert.deepEqual(rangeCalls,[[0,U-1],[U,U+63]]);const firstCalls=providerCalls-before;assert(firstCalls<=47,`range operation subrequest budget ${firstCalls}`);assert(!JSON.stringify(value).includes(host));assert(!JSON.stringify(value).includes('media'));
for(const wrongHost of [other,'bucket.s3.amazonaws.com']){stagedHost=wrongHost;const n=signedCalls;await assert.rejects(read);assert.equal(signedCalls,n)}stagedHost=host;
badDescriptor=true;await assert.rejects(read);badDescriptor=false;
redirect=true;await assert.rejects(read);redirect=false;badStatus=200;await assert.rejects(read);badStatus=206;badRange=true;await assert.rejects(read);badRange=false;badLength=true;await assert.rejects(read);badLength=false;encoded=true;await assert.rejects(read);encoded=false;
extraACL=true;await assert.rejects(read);extraACL=false;failPostAcl=true;await assert.rejects(read);failPostAcl=false;extraACL=false;mutateAfterRead=true;await assert.rejects(read);mutateAfterRead=false;
assert.equal(file.shared,false);assert.deepEqual((await read()).bytes,data.slice(U-2,U+3));
console.log(`PASS pinned private Drive range adapter and chunk integrity; no writes, no redirects, no wrong signed host, no ACL drift; ${firstCalls} provider calls for verified two-chunk read`);
