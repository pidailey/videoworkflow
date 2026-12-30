import assert from 'node:assert/strict';
import {serverStorageIdentity,serverStorageRun,serverStorageProfile,serverStorageArtifact,serverStorageRelay,serverStorageHandoff,serverStorageStyle} from '../worker/server-storage-provider.js';
import {createHash} from 'node:crypto';
const env={SERVER_DRIVE_COMPOSIO_API_KEY:'synthetic-storage-key-only',SERVER_DRIVE_COMPOSIO_USER_ID:'server',SERVER_DRIVE_COMPOSIO_PROJECT_ID:'pr_test',SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID:'ac_test',SERVER_DRIVE_COMPOSIO_CONNECTION_ID:'ca_test',SERVER_DRIVE_OWNER_PERMISSION_ID:'owner',SERVER_DRIVE_ROOT_ID:'top',SERVER_DRIVE_RUN_ROOT_ID:'runs',SERVER_DRIVE_USER_ASSETS_ROOT_ID:'assets',SERVER_DRIVE_TEMP_ROOT_ID:'temps'};
const scope={pipeline:'video',run:'run1',creation_instance:'a'.repeat(32)};
const FOLDER='application/vnd.google-apps.folder';
const fm=(id,name,parent,description='')=>({id,name,mimeType:FOLDER,parents:[parent],description,ownedByMe:true,shared:false,trashed:false});
const rootMarker=name=>'Pidailey dedicated server storage v1: '+name;
const files=new Map([['root',fm('myroot','root','none')],['top',fm('top','pidailey-server','myroot',rootMarker('pidailey-server'))],['runs',fm('runs','run','top',rootMarker('run'))],['assets',fm('assets','user_assets','top',rootMarker('user_assets'))],['temps',fm('temps','temporary','top',rootMarker('temporary'))]]);
let owner='owner',usage='100',limit='15000000000',extraACL=false,mutations=0,quotaMissing=false,seq=0,stageSeq=0,wrongHash=false;
const staged=new Map(),contents=new Map();
const sessions=new Map();let sessionSeq=0,uploadedChunks=0,hostileLocation=false;
const hash=(x,k)=>createHash(k).update(x).digest('hex');
const r2Host='temp.'+'1'.repeat(32)+'.r2.cloudflarestorage.com',otherR2='temp.'+'2'.repeat(32)+'.r2.cloudflarestorage.com';
let signedHost='bucket.s3.amazonaws.com',stageRedirect=false,downloadRedirect=false,presignedCalls=0;
let parsedMedia=null,providerCalls=0,accountStatus='ACTIVE',accountWrong=false;
const signed=key=>'https://'+signedHost+'/'+key+'?X-Amz-Date='+new Date().toISOString().replace(/[-:]|\.\d{3}/g,'')+'&X-Amz-Expires='+(signedHost.endsWith('.r2.cloudflarestorage.com')?3600:900)+'&X-Amz-Signature='+'a'.repeat(64);
const result=(status,data)=>Response.json({status,data});
async function fetcher(url,opts){
 providerCalls++;
 if(new URL(url).hostname==='www.googleapis.com'){
  assert.equal(opts.method,'PUT');assert.equal(opts.redirect,'manual');assert.equal(opts.headers['x-api-key'],undefined);assert.equal(opts.headers.Authorization,undefined);
  const session=sessions.get(new URL(url).searchParams.get('upload_id'));assert.ok(session);const h=opts.headers['Content-Range'];
  if(h.startsWith('bytes */')){assert.equal(h,'bytes */'+session.size);assert.equal(opts.body.length,0);return session.offset===session.size?new Response('{}',{status:200}):new Response(null,{status:308,headers:session.offset?{Range:'bytes=0-'+(session.offset-1)}:{}});}
  const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(h);assert.ok(m);assert.equal(Number(m[1]),session.offset);assert.equal(Number(m[3]),session.size);assert.equal(Number(m[2])-Number(m[1])+1,opts.body.length);assert.equal(Number(opts.headers['Content-Length']),opts.body.length);
  uploadedChunks++;session.bytes.set(opts.body,session.offset);session.offset+=opts.body.length;
  if(session.offset===session.size){const x=session.metadata;files.set(x.id,{...fm(x.id,x.name,x.parents[0],x.description),mimeType:x.mimeType,size:String(session.size),sha256Checksum:hash(session.bytes,'sha256'),md5Checksum:hash(session.bytes,'md5')});return new Response('{}',{status:200});}
  return new Response(null,{status:308,headers:{Range:'bytes=0-'+(session.offset-1)}});
 }
 if(['bucket.s3.amazonaws.com',r2Host,otherR2].includes(new URL(url).hostname)){presignedCalls++;const key=new URL(url).pathname.slice(1);assert.equal(opts.headers?.['x-api-key'],undefined);assert.equal(opts.headers?.Authorization,undefined);assert.equal(opts.redirect,'error');if(opts.method==='PUT'){if(stageRedirect)return new Response(null,{status:302,headers:{Location:'https://untrusted.test/'}});staged.set(key,opts.body instanceof ReadableStream?new Uint8Array(await new Response(opts.body).arrayBuffer()):new Uint8Array(opts.body));return new Response(null,{status:200});}if(downloadRedirect)return new Response(null,{status:302,headers:{Location:'https://untrusted.test/'}});return new Response(contents.get(key.split('/').at(-1)));}
 assert.equal(new URL(url).hostname,'backend.composio.dev');assert.equal(opts.headers['x-api-key'],env.SERVER_DRIVE_COMPOSIO_API_KEY);
 if(url.includes('connected_accounts')){
  const u=new URL(url);assert.equal(u.searchParams.get('user_ids'),env.SERVER_DRIVE_COMPOSIO_USER_ID);assert.equal(u.searchParams.get('auth_config_ids'),env.SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID);assert.equal(u.searchParams.get('account_type'),'PRIVATE');
  return Response.json({items:[{id:env.SERVER_DRIVE_COMPOSIO_CONNECTION_ID,user_id:env.SERVER_DRIVE_COMPOSIO_USER_ID,toolkit:{slug:'googledrive'},auth_config:{id:env.SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID,project_id:accountWrong?'pr_wrong':env.SERVER_DRIVE_COMPOSIO_PROJECT_ID},account_type:'PRIVATE',status:accountStatus}]});
 }
 if(url.includes('/files/upload/request')){const b=JSON.parse(opts.body);assert.equal(b.tool_slug,'GOOGLEDRIVE_RESUMABLE_UPLOAD');assert.match(b.md5,/^[a-f0-9]{32}$/);const key='stage/'+(++stageSeq);return Response.json({key,type:'new',metadata:{storage_backend:'s3'},new_presigned_url:signed(key)});}
 if(url.endsWith('/GOOGLEDRIVE_RESUMABLE_UPLOAD')){const b=JSON.parse(opts.body);assert.equal(b.connected_account_id,env.SERVER_DRIVE_COMPOSIO_CONNECTION_ID);const x=b.arguments.metadata,bytes=staged.get(b.arguments.file_to_upload.s3key);assert.ok(bytes);mutations++;files.set(x.id,{...fm(x.id,x.name,x.parents[0],x.description),mimeType:x.mimeType,size:String(bytes.length),sha256Checksum:wrongHash?'0'.repeat(64):hash(bytes,'sha256'),md5Checksum:hash(bytes,'md5')});contents.set(x.id,bytes);return Response.json({successful:true,data:{id:x.id}});}
 const b=JSON.parse(opts.body);assert.equal(b.connected_account_id,env.SERVER_DRIVE_COMPOSIO_CONNECTION_ID);assert.equal(b.user_id,env.SERVER_DRIVE_COMPOSIO_USER_ID);const u=new URL(b.endpoint);assert.equal(u.hostname,'www.googleapis.com');const path=u.pathname;
 if(path==='/upload/drive/v3/files'){assert.equal(b.method,'POST');assert.equal(u.searchParams.get('uploadType'),'resumable');const headers=Object.fromEntries(b.parameters.map(x=>[x.name,x.value]));assert.equal(headers['Content-Type'],'application/json; charset=UTF-8');assert.equal(headers['X-Upload-Content-Type'],b.body.mimeType);const size=Number(headers['X-Upload-Content-Length']);const id='upload_id_'+(++sessionSeq);sessions.set(id,{size,offset:0,bytes:new Uint8Array(size),metadata:b.body});return Response.json({status:200,headers:{location:hostileLocation?'https://malicious.example/upload_id='+id:'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id='+id}});}
 if(path.endsWith('/about'))return result(200,{user:{permissionId:owner},storageQuota:{...(quotaMissing?{}:{limit}),usage}});
 if(path.endsWith('/generateIds')){const n=Number(u.searchParams.get('count'));return result(200,{ids:Array.from({length:n},()=>++seq===1?'fresh':'id'+seq)});}
 if(path.endsWith('/permissions')){const f=files.get(path.split('/').at(-2));if(b.method==='POST'){assert.deepEqual(b.body,{type:'anyone',role:'reader',allowFileDiscovery:false});f.shared=true;return result(200,{id:'public'});}return result(200,{permissions:[{id:'owner',type:'user',role:'owner'},...(extraACL?[{id:'public',type:'anyone',role:'reader'}]:f?.shared?[{id:'public',type:'anyone',role:'reader',allowFileDiscovery:false}]:[])]});}
 if(path==='/drive/v3/files'&&b.method==='GET'){const query=u.searchParams.get('q');return result(200,{files:[...files.values()].filter(x=>query.includes("'"+x.parents[0]+"' in parents")&&query.includes("name = '"+x.name+"'")&&!x.trashed)});}
 if(path==='/drive/v3/files'&&b.method==='POST'){mutations++;const x=b.body;if(files.has(x.id))return result(409,{error:{code:409}});files.set(x.id,fm(x.id,x.name,x.parents[0],x.description));return result(200,{id:x.id});}
 const id=path.split('/').at(-1),f=files.get(id);if(!f)return result(404,{error:{code:404}});
 if(u.searchParams.get('alt')==='media')return parsedMedia?Response.json({status:200,...parsedMedia}):Response.json({status:200,binary_data:{size:contents.get(id).length,url:signed('download/'+id)}});
 if(b.method==='PATCH'){mutations++;assert.deepEqual(b.body,{trashed:true});f.trashed=true;return result(200,{id,trashed:true});}return result(200,f);
}
assert.deepEqual(await serverStorageIdentity({},fetcher),{ready:false});
const identity=await serverStorageIdentity(env,fetcher);assert.equal(identity.ready,true);assert.match(identity.identity,/^[a-f0-9]{64}$/);assert.equal(identity.limitBytes,15000000000);assert.equal(identity.usageBytes,100);
const args={expectedIdentity:identity.identity};const run=(verb,more={})=>serverStorageRun(env,scope,verb,{...args,...more},fetcher);
assert.equal((await run('prepare')).state,'missing');assert.equal((await run('reserve')).folderId,'fresh');assert.equal((await run('inspect',{folderId:'fresh'})).state,'missing');
await assert.rejects(()=>run('create',{folderId:'fresh',expectedIdentity:'0'.repeat(64)}));assert.equal(mutations,0);
await assert.rejects(()=>run('trash',{folderId:'top'}));await assert.rejects(()=>run('create',{folderId:'fresh',arbitrary:'x'}));assert.equal(mutations,0);
assert.equal((await run('create',{folderId:'fresh'})).state,'ready');assert.equal((await run('create',{folderId:'fresh'})).state,'ready');assert.equal(mutations,1);
assert.equal((await run('prepare')).folderId,'fresh');assert.equal((await run('inspect',{folderId:'fresh'})).state,'ready');
await assert.rejects(()=>serverStorageRun(env,{...scope,run:'different'},'trash',{...args,folderId:'fresh'},fetcher));assert.equal(mutations,1);
files.get('fresh').shared=true;await assert.rejects(()=>run('trash',{folderId:'fresh'}));files.get('fresh').shared=false;
assert.equal((await run('trash',{folderId:'fresh'})).state,'trashed');assert.equal((await run('trash',{folderId:'fresh'})).state,'trashed');assert.equal(mutations,2);
owner='wrong';assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});await assert.rejects(()=>run('reserve'));owner='owner';extraACL=true;assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});extraACL=false;
quotaMissing=true;assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});quotaMissing=false;usage=limit;assert.equal((await serverStorageIdentity(env,fetcher)).availableBytes,0);await assert.rejects(()=>run('reserve'));assert.equal(mutations,2);
console.log('Dedicated storage identity, scope, quotas, ACL, exact generated folder lifecycle and idempotency verified.');
usage='100';const second=(await run('reserve')).folderId;await run('create',{folderId:second});
const layout=(await run('reserveLayout',{folderId:second})).layout;
assert.deepEqual(Object.keys(layout),['thumbnails','captions','packages','videos','temporary','manifest']);
assert.equal((await run('inspectLayout',{folderId:second,layout})).state,'missing');
for(let i=0;i<4;i++){const before=providerCalls;const result=await run('createLayout',{folderId:second,layout});assert.equal(result.state,i===3?'ready':'partial');assert(providerCalls-before<35,'layout request budget: '+(providerCalls-before));}assert.equal((await run('inspectLayout',{folderId:second,layout})).state,'ready');
const saved=mutations;
// Quota exhaustion must prohibit new writes but not prevent reconciling
// a previously completed, verified layout after a lost acknowledgement.
usage=limit;
assert.equal((await run('createLayout',{folderId:second,layout})).state,'ready');assert.equal(mutations,saved);
const savedManifest=files.get(layout.manifest);files.delete(layout.manifest);
await assert.rejects(()=>run('createLayout',{folderId:second,layout}));assert.equal(mutations,saved);files.set(layout.manifest,savedManifest);
const savedChild=files.get(layout.thumbnails);files.delete(layout.thumbnails);
await assert.rejects(()=>run('createLayout',{folderId:second,layout}));assert.equal(mutations,saved);files.set(layout.thumbnails,savedChild);
usage='100';

const manifest=JSON.parse(new TextDecoder().decode(contents.get(layout.manifest)));assert.equal(manifest.creation_instance,scope.creation_instance);assert.equal(manifest.run,scope.run);
const accountId='a'.repeat(22),profile=(verb,more={})=>serverStorageProfile(env,{accountId},verb,{...args,...more},fetcher);
assert.equal((await profile('prepare')).state,'missing');const folderId=(await profile('reserve')).folderId;await profile('create',{folderId});assert.equal((await profile('inspect',{folderId})).state,'ready');
const bytes=new TextEncoder().encode('{"displayName":"Synthetic"}'),sha256=hash(bytes,'sha256');const obj={folderId,kind:'profile',revision:1,sha256,size:bytes.length,mime:'application/json'};const fileId=(await profile('reserve-object',obj)).fileId;
await assert.rejects(()=>profile('put-object',{...obj,fileId,bytes:new Uint8Array(bytes.length)}));assert.equal((await profile('put-object',{...obj,fileId,bytes})).state,'ready');assert.deepEqual((await profile('get-object',{...obj,fileId})).bytes,bytes);
const n=mutations;await profile('put-object',{...obj,fileId,bytes});assert.equal(mutations,n);
await assert.rejects(()=>serverStorageProfile(env,{accountId:'b'.repeat(22)},'get-object',{...args,...obj,fileId},fetcher));
const badId=(await profile('reserve-object',{...obj,revision:2})).fileId;wrongHash=true;await assert.rejects(()=>profile('put-object',{...obj,revision:2,fileId:badId,bytes}));wrongHash=false;
console.log('Private per-run layout/actual manifest, immutable profile object put/get, exact hashes and cross-user isolation verified.');
// Reusable style data is private and never lives below a run (including
// source runs which have since gone away). No raw media or arbitrary JSON.
const styleScope={accountId:'a'.repeat(64),styleId:'b'.repeat(32)},styleValue={schema:'pidailey.saved_style.v1',account_id:styleScope.accountId,style_id:styleScope.styleId,name:'Warm cinematic look',controls:{mode:'default',presets:{style:'style-'+'8'.repeat(16),motion:'motion-'+'9'.repeat(16)},captionPreset:'brand',palette:['#101010','#FFF9EA'],caption:null,beatSeconds:2.4,zoom:.03,pan:[0,.01],transitions:{cut:3},composition:{}},source:{run:'deleted-reference-run',creation_instance:'c'.repeat(32),head:'d'.repeat(40),revision:3,reference_report_sha256:'e'.repeat(64),style_manifest_sha256:'f'.repeat(64)}};
const styleEncode=v=>new TextEncoder().encode(JSON.stringify(v)+'\n'),styleData=v=>{const b=styleEncode(v);return {bytes:b,size:b.length,sha256:hash(b,'sha256'),md5:hash(b,'md5')}},stylePayload=styleData(styleValue),{bytes:styleRaw,...styleMeta}=stylePayload,styleCall=(verb,more={},scope=styleScope)=>serverStorageStyle(env,scope,verb,{...args,...styleMeta,...more},fetcher);
const beforeStyle=mutations,styleId=(await styleCall('reserve')).fileId;
assert.equal(mutations,beforeStyle);const beforeStylePut=providerCalls;
assert.equal((await styleCall('put',{fileId:styleId,bytes:styleRaw})).state,'ready');assert(providerCalls-beforeStylePut<35);
assert.equal(mutations,beforeStyle+1);
const storedStyle=files.get(styleId);assert.equal(storedStyle.parents[0],'assets');assert.equal(storedStyle.shared,false);assert.equal(storedStyle.name,'style--'+styleScope.accountId+'--'+styleScope.styleId+'.json');
const styleRead=await styleCall('get',{fileId:styleId});assert.deepEqual(styleRead.bytes,styleRaw);assert.equal(styleRead.viewLink,undefined);
await assert.rejects(()=>styleCall('get',{fileId:styleId},{...styleScope,accountId:'b'.repeat(64)}));
await assert.rejects(()=>styleCall('get',{fileId:styleId},{...styleScope,styleId:'c'.repeat(32)}));
await assert.rejects(()=>styleCall('get',{fileId:'assets'}));
await assert.rejects(()=>styleCall('get',{fileId:styleId,expectedIdentity:'0'.repeat(64)}));
storedStyle.shared=true;await assert.rejects(()=>styleCall('get',{fileId:styleId}));storedStyle.shared=false;
usage=limit;assert.deepEqual((await styleCall('get',{fileId:styleId})).bytes,styleRaw);await styleCall('put',{fileId:styleId,bytes:styleRaw});await assert.rejects(()=>styleCall('reserve'));usage='100';
const invalidStyleCalls=providerCalls;
for(const bad of [{...styleValue,raw_video:'data:video/mp4;base64,AAAA'},{...styleValue,name:'bad\nname'},{...styleValue,account_id:'b'.repeat(64)},{...styleValue,source:{...styleValue.source,video_url:'https://example.test'}},{...styleValue,controls:{...styleValue.controls,zoom:99}},{...styleValue,controls:{...styleValue.controls,raw_reference:'media'}},{...styleValue,controls:{...styleValue.controls,mode:'reference'}}]){
 await assert.rejects(()=>styleCall('put',{fileId:styleId,...styleData(bad)}));
}
assert.equal(providerCalls,invalidStyleCalls,'invalid style bytes rejected before provider');
parsedMedia={data:styleValue};assert.deepEqual((await styleCall('get',{fileId:styleId})).bytes,styleRaw);parsedMedia={data:{...styleValue,name:'Tampered'}};await assert.rejects(()=>styleCall('get',{fileId:styleId}));parsedMedia=null;
assert.equal(mutations,beforeStyle+1);
console.log('Private reusable analyzed style: exact owner/ID and pinned root, real JSON upload/readback, independent of run deletion, malformed/truncated data, quota and ACL isolation: PASS');
// Authenticated Files API can use an S3-compatible R2 host; exact private
// pin only, no arbitrary sibling R2 host, missing config or redirect.
env.SERVER_DRIVE_COMPOSIO_STAGING_HOST=r2Host;signedHost=r2Host;
const r2Obj={...obj,revision:3};const r2Id=(await profile('reserve-object',r2Obj)).fileId;
assert.equal((await profile('put-object',{...r2Obj,fileId:r2Id,bytes})).state,'ready');assert.deepEqual((await profile('get-object',{...r2Obj,fileId:r2Id})).bytes,bytes);
const foreignObj={...obj,revision:4},foreignId=(await profile('reserve-object',foreignObj)).fileId;
signedHost=otherR2;const beforeForeign=presignedCalls;await assert.rejects(()=>profile('put-object',{...foreignObj,fileId:foreignId,bytes}));await assert.rejects(()=>profile('get-object',{...r2Obj,fileId:r2Id}));assert.equal(presignedCalls,beforeForeign);
signedHost=r2Host;delete env.SERVER_DRIVE_COMPOSIO_STAGING_HOST;await assert.rejects(()=>profile('put-object',{...foreignObj,fileId:foreignId,bytes}));assert.equal(presignedCalls,beforeForeign);
env.SERVER_DRIVE_COMPOSIO_STAGING_HOST='untrusted.test';assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});
env.SERVER_DRIVE_COMPOSIO_STAGING_HOST=r2Host;stageRedirect=true;await assert.rejects(()=>profile('put-object',{...foreignObj,fileId:foreignId,bytes}));assert.equal(files.has(foreignId),false);stageRedirect=false;
downloadRedirect=true;await assert.rejects(()=>profile('get-object',{...r2Obj,fileId:r2Id}));downloadRedirect=false;
delete env.SERVER_DRIVE_COMPOSIO_STAGING_HOST;signedHost='bucket.s3.amazonaws.com';
console.log('Exact pinned R2 stage and download, wrong/missing host and no-redirect rejection, legacy S3 verified.');
const canonical={displayName:'Synthetic',timezone:'UTC'},canonicalBytes=new TextEncoder().encode(JSON.stringify(canonical)+'\n');
const canonicalObj={...obj,revision:5,size:canonicalBytes.length,sha256:hash(canonicalBytes,'sha256')},canonicalId=(await profile('reserve-object',canonicalObj)).fileId;
await profile('put-object',{...canonicalObj,fileId:canonicalId,bytes:canonicalBytes});
const beforeParsed=presignedCalls,getCanonical=()=>profile('get-object',{...canonicalObj,fileId:canonicalId});
parsedMedia={data:canonical};assert.deepEqual((await getCanonical()).bytes,canonicalBytes);
for(const data of [{timezone:'UTC',displayName:'Synthetic'},{...canonical,timezone:'XYZ'},{...canonical,timezone:'UTC+1'},[canonical],JSON.stringify(canonical),null]){parsedMedia={data};await assert.rejects(getCanonical);}
parsedMedia={data:canonical,binary_data:null};await assert.rejects(getCanonical);assert.equal(presignedCalls,beforeParsed);
const avatarObj={folderId,kind:'avatar',revision:1,size:canonicalBytes.length,sha256:hash(canonicalBytes,'sha256'),mime:'image/png'},avatarId=(await profile('reserve-object',avatarObj)).fileId;
await profile('put-object',{...avatarObj,fileId:avatarId,bytes:canonicalBytes});parsedMedia={data:canonical};await assert.rejects(()=>profile('get-object',{...avatarObj,fileId:avatarId}));
parsedMedia=null;assert.deepEqual((await profile('get-object',{...avatarObj,fileId:avatarId})).bytes,canonicalBytes);
console.log('Authenticated parsed JSON media recovers exact canonical bytes only; order, hash, length, shape, malformed descriptor and avatar rejection verified.');
// Small native handoff package transport: the trusted caller alone journals
// the reservation; provider checks exact destination and actual download.
const zip=new Uint8Array([0x50,0x4b,3,4,0,0xff,0xab,0x99,0x00,0xc7]);
const handoffArgs={...args,folderId:second,containerId:layout.packages,size:zip.length,sha256:hash(zip,'sha256'),md5:hash(zip,'md5')};
const handoff=(verb,more={})=>serverStorageHandoff(env,scope,verb,{...handoffArgs,...more},fetcher);
for(const bad of [
 {size:0},{size:1024*1024+1},{size:1.5},{sha256:'wrong'},{md5:'wrong'},{name:'caller-selected.md'},{publicSafe:true},{fileId:'already-chosen'},{containerId:'top'},{containerId:second}
]){const before=providerCalls;await assert.rejects(()=>handoff('reserve',bad));assert.equal(providerCalls,before);}
await assert.rejects(()=>handoff('reserve',{containerId:layout.videos}));
await assert.rejects(()=>handoff('reserve',{expectedIdentity:'0'.repeat(64)}));
await assert.rejects(()=>serverStorageHandoff(env,{...scope,run:'another'},'reserve',handoffArgs,fetcher));
await assert.rejects(()=>serverStorageHandoff(env,{...scope,creation_instance:'b'.repeat(32)},'reserve',handoffArgs,fetcher));
await assert.rejects(()=>serverStorageHandoff(env,{...scope,pipeline:'research'},'reserve',handoffArgs,fetcher));
await assert.rejects(()=>handoff('trash'));
usage=limit;await assert.rejects(()=>handoff('reserve'));usage='100';
const reservation=await handoff('reserve');const handoffId=reservation.fileId;
assert.deepEqual(reservation,{identity:identity.identity,sha256:handoffArgs.sha256,size:zip.length,fileId:handoffId,state:'reserved'});
const handoffFile={fileId:handoffId};const beforeHandoff=mutations;
await assert.rejects(()=>handoff('get',handoffFile));
await assert.rejects(()=>handoff('put',{...handoffFile,bytes:new Uint8Array(zip.length)}));
await assert.rejects(()=>handoff('put',{...handoffFile,bytes:zip,md5:'0'.repeat(32)}));
await assert.rejects(()=>handoff('put',{fileId:layout.packages,bytes:zip}));
assert.equal(mutations,beforeHandoff);
const beforeCalls=providerCalls;const stored=await handoff('put',{...handoffFile,bytes:zip});
assert(providerCalls-beforeCalls<35,'handoff request budget: '+(providerCalls-beforeCalls));
assert.deepEqual(stored,{...reservation,state:'ready'});assert.equal(mutations,beforeHandoff+1);
assert.equal(files.get(handoffId).name,'handoff-'+handoffArgs.sha256+'.zip');
assert.equal(files.get(handoffId).mimeType,'application/zip');assert.equal(files.get(handoffId).shared,false);
assert.deepEqual(files.get(handoffId).parents,[layout.packages]);
assert.equal(files.get(handoffId).description,'Pidailey server run video/run1 '+scope.creation_instance+' handoff '+handoffArgs.sha256);
assert.deepEqual(await handoff('get',handoffFile),{...stored,bytes:zip});
usage=limit;assert.deepEqual(await handoff('put',{...handoffFile,bytes:zip}),stored);assert.deepEqual((await handoff('get',handoffFile)).bytes,zip);usage='100';
assert.equal(mutations,beforeHandoff+1);
await assert.rejects(()=>handoff('get',{...handoffFile,containerId:layout.videos}));
await assert.rejects(()=>handoff('get',{...handoffFile,sha256:'0'.repeat(64)}));
await assert.rejects(()=>handoff('get',{...handoffFile,md5:'0'.repeat(32)}));
await assert.rejects(()=>handoff('get',{...handoffFile,size:zip.length+1}));
files.get(handoffId).shared=true;await assert.rejects(()=>handoff('get',handoffFile));files.get(handoffId).shared=false;
files.get(layout.packages).shared=true;await assert.rejects(()=>handoff('get',handoffFile));files.get(layout.packages).shared=false;
contents.set(handoffId,new Uint8Array(zip.length));await assert.rejects(()=>handoff('get',handoffFile));await assert.rejects(()=>handoff('put',{...handoffFile,bytes:zip}));contents.set(handoffId,zip);
downloadRedirect=true;await assert.rejects(()=>handoff('get',handoffFile));downloadRedirect=false;
assert.equal(mutations,beforeHandoff+1);
console.log('Native handoff package: verified exact private folder, hashes, bounded byte put/get, immutable replay, quota, ACL, corrupted bytes and cross-run denial.');
const large=new Uint8Array(1024*1024+123);large.fill(23);const artifactArgs={folderId:second,containerId:layout.videos,kind:'videos',name:'output.mp4',mime:'video/mp4',size:large.length,sha256:hash(large,'sha256'),md5:hash(large,'md5'),publicSafe:true};
const artifact=(verb,more={})=>serverStorageArtifact(env,scope,verb,{...args,...more},fetcher);
await assert.rejects(()=>artifact('reserve',artifactArgs));assert.equal(sessionSeq,0);env.SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED='1';
await assert.rejects(()=>artifact('reserve',{...artifactArgs,containerId:layout.temporary}));
const artifactId=(await artifact('reserve',artifactArgs)).fileId;
hostileLocation=true;await assert.rejects(()=>artifact('start',{...artifactArgs,fileId:artifactId}));hostileLocation=false;
const start=await artifact('start',{...artifactArgs,fileId:artifactId});assert.equal(start.fileId,artifactId);assert.equal(start.offset,0);assert.ok(start.expiresAt>Date.now());assert.ok(!JSON.stringify(start).includes('googleapis.com'));assert.match(start.receipt,/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
const receipt=start.receipt;await assert.rejects(()=>artifact('chunk',{receipt,offset:0,bytes:new Uint8Array(1024*1024+1)}));await assert.rejects(()=>artifact('chunk',{receipt,offset:0,bytes:new Uint8Array(1)}));await assert.rejects(()=>artifact('chunk',{receipt,offset:0,bytes:large.slice(0,1024*1024),extra:true}));assert.equal(uploadedChunks,0);
await assert.rejects(()=>artifact('inspect',{receipt:receipt.slice(0,-3)+'AAA'}));await assert.rejects(()=>serverStorageArtifact(env,{...scope,run:'different'},'inspect',{...args,receipt},fetcher));
assert.deepEqual(await artifact('inspect',{receipt}),{identity:identity.identity,fileId:artifactId,state:'pending',offset:0});
assert.equal((await artifact('chunk',{receipt,offset:0,bytes:large.slice(0,1024*1024)})).offset,1024*1024);assert.equal(uploadedChunks,1);
assert.equal((await artifact('chunk',{receipt,offset:0,bytes:large.slice(0,1024*1024)})).offset,1024*1024);assert.equal(uploadedChunks,1);
await assert.rejects(()=>artifact('finalize',{receipt}));
assert.equal((await artifact('chunk',{receipt,offset:1024*1024,bytes:large.slice(1024*1024)})).state,'complete');assert.equal(uploadedChunks,2);
const finalized=await artifact('finalize',{receipt});assert.equal(finalized.state,'ready');assert.equal(finalized.viewLink,'https://drive.google.com/open?id='+artifactId);assert.equal((await artifact('finalize',{receipt})).viewLink,finalized.viewLink);assert.equal(files.get(layout.videos).shared,false);
await assert.rejects(()=>artifact('reserve',{...artifactArgs,size:512*1024*1024+1}));await assert.rejects(()=>artifact('reserve',{...artifactArgs,kind:'temporary',containerId:layout.temporary}));
console.log('Private native resumable transport, strict Location, encrypted receipt, bounded chunks, status resume and exact viewer ACL verified synthetically.');
// Node fixture models FixedLengthStream; actual Workers RPC/fetch transport
// must still pass an independently authorized live canary before enabling.
globalThis.FixedLengthStream=class{constructor(size){let count=0;const t=new TransformStream({transform(v,c){count+=v.byteLength;if(count>size)throw Error('overflow');c.enqueue(v)},flush(){if(count!==size)throw Error('underflow')}});this.readable=t.readable;this.writable=t.writable;}};
const relay=(verb,more={},stream=null)=>serverStorageRelay(env,scope,verb,{...args,...more},stream,fetcher);
const relayArgs={...artifactArgs,publicSafe:false},streamOf=(...chunks)=>new ReadableStream({start(c){for(const chunk of chunks)c.enqueue(chunk);c.close();}});
await assert.rejects(()=>relay('reserve',relayArgs));env.SERVER_DRIVE_RELAY_PRIVATE_ENABLED='1';
await assert.rejects(()=>relay('reserve',relayArgs));env.SERVER_DRIVE_COMPOSIO_STAGING_HOST=r2Host;signedHost=r2Host;
await assert.rejects(()=>relay('reserve',artifactArgs));await assert.rejects(()=>relay('reserve',{...relayArgs,size:32*1024*1024+1}));
const relayId=(await relay('reserve',relayArgs)).fileId,relayStageArgs={...relayArgs,fileId:relayId},beforeRelay=mutations;
await assert.rejects(()=>relay('stage',relayStageArgs,streamOf(large.slice(0,-1))));
await assert.rejects(()=>relay('stage',relayStageArgs,streamOf(large,new Uint8Array(1))));
await assert.rejects(()=>relay('stage',relayStageArgs,streamOf(new Uint8Array(large.length))));
await assert.rejects(()=>relay('stage',{...relayStageArgs,md5:'0'.repeat(32)},streamOf(large)));
signedHost=otherR2;await assert.rejects(()=>relay('stage',relayStageArgs,streamOf(large)));signedHost='bucket.s3.amazonaws.com';await assert.rejects(()=>relay('stage',relayStageArgs,streamOf(large)));signedHost=r2Host;
stageRedirect=true;await assert.rejects(()=>relay('stage',relayStageArgs,streamOf(large)));stageRedirect=false;
assert.equal(mutations,beforeRelay);
const relayReceipt=await relay('stage',relayStageArgs,streamOf(large.slice(0,123),large.slice(123)));assert.equal(relayReceipt.identity,identity.identity);assert.equal(relayReceipt.fileId,relayId);assert.ok(relayReceipt.expiresAt>Date.now()&&relayReceipt.expiresAt<=Date.now()+3600000);assert.ok(!JSON.stringify(relayReceipt).includes('cloudflarestorage.com'));assert.equal(mutations,beforeRelay);
const ra={receipt:relayReceipt.receipt};assert.equal((await relay('inspect',ra)).state,'missing');
await assert.rejects(()=>relay('commit',{receipt:receipt}));await assert.rejects(()=>relay('commit',{receipt:ra.receipt.slice(0,-4)+'AAAA'}));
await assert.rejects(()=>serverStorageRelay(env,{...scope,run:'other'},'commit',{...args,...ra},null,fetcher));
env.SERVER_DRIVE_COMPOSIO_STAGING_HOST=otherR2;await assert.rejects(()=>relay('commit',ra));env.SERVER_DRIVE_COMPOSIO_STAGING_HOST=r2Host;
assert.equal(mutations,beforeRelay);const rel=await relay('commit',ra);assert.equal(rel.state,'ready');assert.equal(rel.fileId,relayId);assert.equal(rel.viewLink,undefined);assert.equal(files.get(relayId).shared,false);assert.equal(mutations,beforeRelay+1);
assert.deepEqual(await relay('inspect',ra),rel);assert.equal(mutations,beforeRelay+1);
console.log('Default-off trusted relay exact scope/host, length and two streamed hashes, sealed stage receipt, one private commit and read-only reconciliation verified synthetically.');

// Transport consolidation retains exactly the old receipt identity only on the
// new exact current provider route and existing physical namespace.
const legacy={project:env.SERVER_DRIVE_COMPOSIO_PROJECT_ID,auth:env.SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID,account:env.SERVER_DRIVE_COMPOSIO_CONNECTION_ID,user:env.SERVER_DRIVE_COMPOSIO_USER_ID};
const active={project:'pr_consolidated',auth:'ac_storage',account:'ca_storage',user:'new-transport'};
const physical={owner:'owner',root:'top',run:'runs',assets:'assets',temp:'temps'};
const pin={version:1,legacy,active,physical,legacyIdentity:identity.identity,bootstrapBindingHash:'1'.repeat(64)};
assert.equal(pin.legacyIdentity,hash(JSON.stringify(['pidailey-server-drive-v1',legacy.project,legacy.auth,legacy.account,legacy.user,physical.owner,physical.root,physical.run,physical.assets,physical.temp]),'sha256'));
let journal={state:'ready',binding_hash:pin.bootstrapBindingHash,my_root_id:'myroot',root_id:'top',run_id:'runs',assets_id:'assets',temp_id:'temps',lease_token:null,lease_until:0},journalReads=0;
Object.assign(env,{SERVER_DRIVE_COMPOSIO_PROJECT_ID:active.project,SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID:active.auth,SERVER_DRIVE_COMPOSIO_CONNECTION_ID:active.account,SERVER_DRIVE_COMPOSIO_USER_ID:active.user,SERVER_DRIVE_COMPOSIO_API_KEY:'new-distinct-storage-key-only',WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID:active.project,WORKFLOW_COMPOSIO_PROJECT_ID:active.project,WORKFLOW_DRIVE_COMPOSIO_API_KEY:'new-distinct-membership-key',WORKFLOW_COMPOSIO_API_KEY:'new-distinct-gmail-key-only',WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID:'ac_members',WORKFLOW_GMAIL_CONNECTION_ID:'ca_mail',WORKFLOW_DB:{prepare(sql){assert.match(sql,/^SELECT state,binding_hash,my_root_id,root_id,run_id,assets_id,temp_id,lease_token,lease_until FROM server_drive_bootstrap WHERE id=1$/);return {first:async()=>{journalReads++;return journal}}}}});
const beforeLineage=mutations,denyBefore=async()=>{const before=providerCalls;assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});assert.equal(providerCalls,before,'invalid pins rejected before provider calls');};
await denyBefore(); // No operator pin: ordinary project-isolation guard.
const setPin=x=>{env.SERVER_DRIVE_IDENTITY_LINEAGE=JSON.stringify(x);};
setPin(pin);
assert.equal((await serverStorageIdentity(env,fetcher)).identity,identity.identity);
assert.equal(journalReads,1);
assert.equal((await run('inspect',{folderId:second})).state,'ready','old run receipt still resolves');
assert.equal((await profile('inspect',{folderId})).state,'ready','old profile receipt still resolves');
assert.deepEqual((await profile('get-object',{...obj,fileId})).bytes,bytes,'old content still resolves');
const newStorageIdentity=hash(JSON.stringify(['pidailey-server-drive-v1',active.project,active.auth,active.account,active.user,physical.owner,physical.root,physical.run,physical.assets,physical.temp]),'sha256');
await assert.rejects(()=>run('inspect',{folderId:second,expectedIdentity:newStorageIdentity}));
// Never try the old credential or decode a previous sealed session/relay
// through the relocated binding: old encryption is intentionally unsupported.
const uploadedBefore=uploadedChunks,sessionsBefore=sessionSeq,presignedBefore=presignedCalls;
await assert.rejects(()=>artifact('inspect',{receipt}));
await assert.rejects(()=>relay('commit',ra));
assert.equal(uploadedChunks,uploadedBefore);assert.equal(sessionSeq,sessionsBefore);assert.equal(presignedCalls,presignedBefore);
assert.equal(mutations,beforeLineage);
for(const bad of [
 {...pin,legacyIdentity:'0'.repeat(64)}, {...pin,legacy:{...legacy,project:'pr_typo'}}, {...pin,legacy:{...legacy,user:'another'}}, {...pin,active:{...active,auth:'ac_wrong'}}, {...pin,physical:{...physical,root:'wrong'}}, {...pin,physical:{...physical,owner:'wrong'}}, {...pin,legacy:active}, {...pin,override:identity.identity}, {...pin,active:{...active,secret:'not-a-pin'}}, {...pin,version:2}
]){setPin(bad);await denyBefore();}
setPin(pin);
for(const [key,value] of [
 ['WORKFLOW_DRIVE_COMPOSIO_API_KEY',env.SERVER_DRIVE_COMPOSIO_API_KEY],['WORKFLOW_COMPOSIO_API_KEY',env.SERVER_DRIVE_COMPOSIO_API_KEY],['WORKFLOW_COMPOSIO_API_KEY',env.WORKFLOW_DRIVE_COMPOSIO_API_KEY],['WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID',active.auth],['WORKFLOW_DRIVE_COMPOSIO_CONNECTION_ID',active.account],['WORKFLOW_GMAIL_CONNECTION_ID',active.account],['WORKFLOW_GMAIL_AUTH_CONFIG_ID',active.auth],['WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID','pr_wrong'],['WORKFLOW_COMPOSIO_PROJECT_ID',undefined],['WORKFLOW_DB',undefined],['SERVER_DRIVE_BOOTSTRAP_ENABLED','true']
]){const old=env[key];env[key]=value;await denyBefore();if(old===undefined)delete env[key];else env[key]=old;}
for(const bad of [null,'',{},'{"legacyIdentity":"'+identity.identity+'"}']){env.SERVER_DRIVE_IDENTITY_LINEAGE=bad;await denyBefore();}
setPin(pin);
const goodJournal=journal;
for(const bad of [null,{...journal,state:'pending'},{...journal,binding_hash:'2'.repeat(64)},{...journal,my_root_id:'other'},{...journal,run_id:'other'},{...journal,lease_token:'leased',lease_until:1}]){journal=bad;assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});}
journal=goodJournal;
for(const bad of ['DROPPED','INITIATED']){accountStatus=bad;assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});}
accountStatus='ACTIVE';accountWrong=true;assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});accountWrong=false;
owner='wrong';assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});owner='owner';
extraACL=true;assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});extraACL=false;
files.get('assets').description='replacement';assert.deepEqual(await serverStorageIdentity(env,fetcher),{ready:false});files.get('assets').description=rootMarker('user_assets');
assert.equal(mutations,beforeLineage);
assert.equal((await serverStorageIdentity(env,fetcher)).identity,identity.identity);
// Ordinary isolated-project mode still derives its own active digest; an
// unrelated raw digest env var is not an identity override.
delete env.SERVER_DRIVE_IDENTITY_LINEAGE;delete env.WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID;delete env.WORKFLOW_COMPOSIO_PROJECT_ID;env.SERVER_DRIVE_STORAGE_IDENTITY_OVERRIDE=identity.identity;
assert.equal((await serverStorageIdentity(env,fetcher)).identity,newStorageIdentity);
console.log('PASS pinned transport lineage: exact legacy-derived identity, active route only, old run/profile content, read-only completed bootstrap, no old encrypted receipt replay, invalid pins/alias/provider/ACL denied.');
