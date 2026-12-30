// Actual Portal Worker fetch entry point and currentAccount SQL/session checks.
// Named Console RPC is a synthetic boundary only; no Drive/upload/provider
// calls, credentials, run creations, or production records are used.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import portal from '../worker/index.js';
import {sessionHash} from '../worker/auth.js';
const origin='https://workflow.example.test',listPath='/api/upload',metaPath='/api/upload/metadata',mediaPath='/api/upload/media';
const db=new DatabaseSync(':memory:'),now=()=>Math.floor(Date.now()/1000),sha=x=>createHash('sha256').update(x).digest('hex');
db.exec(readFileSync(new URL('../migrations/0010_key_auth.sql',import.meta.url),'utf8'));
let writes=0,reads=0,network=0;
const binding={prepare(sql){const p=db.prepare(sql);const q=(a=[])=>({bind(...b){return q(b)},first:async()=>{reads++;return p.get(...a)??null},all:async()=>{reads++;return {results:p.all(...a)}},run:async()=>{writes++;return {meta:{changes:Number(p.run(...a).changes)}}}});return q()}};
const env={WORKFLOW_DB:binding,WORKFLOW_AUTH_SECRET:'a3'.repeat(32),WORKFLOW_ORIGIN:origin};
const user=(letter,status='approved',access='full',expires=now()+600)=>{
 const id=letter.repeat(22),token=letter.repeat(43),profile='googledrive_'+id,ownerRef=sha(profile),email=letter.toLowerCase()+'@example.test',sid=sessionHash(env,token),keyCreated='generation-'+letter;
 db.prepare('INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,?,?,1,?,?)').run(id,email,profile,ownerRef,status,access,now(),now());
 db.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sid,id,keyCreated,expires,now());
 return {id,token,profile,ownerRef,email,sid,keyCreated,cookie:'__Host-pidailey_workflow='+token,auth:{id,revision:1,sessionHash:sid}};
};
const owner=user('A'),other=user('B'),readonly=user('C','approved','read_only'),none=user('D','approved','none'),pending=user('E','pending','none'),expired=user('F','approved','full',now()-100),revoked=user('G','revoked','none');
const instance='a'.repeat(32),head='b'.repeat(40),reviewed={run:'synthetic-ready',format:'short',revision:12,creation_instance:instance,source_head:head,upload_step:'04-upload',state:'done',final_output_recorded:true,review_recorded:true,final_approval_recorded:true,review_verified:true,final_approved:true,media_available:false,preview_url:null,upload_available:false,reason:'approved_review_pending_media'};
const selection={run:reviewed.run,creation_instance:instance,expected_head:head,expected_revision:reviewed.revision};
const metadata={title:'A synthetic title',description:'A fixture only.\nNo real upload.',tags:['fixture','private'],summary:'Recorded review output'};
const projectedMetadata={run:reviewed.run,creation_instance:instance,source_head:head,revision:reviewed.revision,metadata};
const listResponse={status:200,body:{available:true,candidates:[{...reviewed,media_available:true,preview_url:'https://drive.example.test/PRIVATE_PREVIEW',upload_available:true,account_id:'SECRET_ACCOUNT',provider_file_id:'SECRET_FILE',credential:'SECRET_CREDENTIAL'}],providers:{youtube:{status:'verified',account_label:'SECRET_USER',access_token:'SECRET_TOKEN'}},payload:'SECRET_INTERNAL'}};
const metaResponse={status:200,body:{...projectedMetadata,metadata:{...metadata,source_notes:'SECRET_SOURCE',private_receipt:'SECRET_META_RECEIPT',provider_url:'https://drive.example.test/PRIVATE_METADATA'},provider_file_id:'SECRET_OBJECT',upload_available:true,preview_url:'https://drive.example.test/PRIVATE_PREVIEW'}};
const driveBase={run:reviewed.run,creation_instance:instance,source_head:head,revision:reviewed.revision,filename:'fixture.mp4'};
const driveLinks={view_url:'https://drive.google.com/file/d/fixture_file/view',preview_url:'https://drive.google.com/file/d/fixture_file/preview',download_url:'https://drive.google.com/uc?export=download&id=fixture_file'};
const projectedMedia={...driveBase,state:'ready',...driveLinks};
const mediaResponse={status:200,body:{...projectedMedia,echo_secret:'SECRET_PROVIDER',provider_email:'SECRET_EMAIL'}};
const inspect={...selection,action:'inspect'},grantReader={...selection,action:'grant-reader',confirmed:true};
const projectedList={available:true,candidates:[reviewed],providers:Object.fromEntries(['youtube','tiktok','instagram','facebook'].map(k=>[k,{status:'unavailable'}]))};
let calls=[],grants=[],grantAccess='full',grantFault=null,listReply=listResponse,metaReply=metaResponse,mediaReply=mediaResponse,onRPC=null;
env.CONSOLE_SHARED={workflowKeyGrant:async b=>{grants.push(b);if(grantFault==='throw')throw Error('SECRET_GRANT');return {...b,access:grantAccess,ownerRef:grantFault==='drift'?'f'.repeat(64):sha(b.profile)}},uploadCandidatesRequest:async auth=>{calls.push({method:'list',auth});onRPC?.();return auth.id===other.id?{status:200,body:{available:true,candidates:[]}}:listReply},uploadMetadataRequest:async (body,auth)=>{calls.push({method:'metadata',body,auth});onRPC?.();return auth.id===other.id?{status:403,body:{error:'SECRET_NOT_OWNER'}}:metaReply}};
env.CONSOLE_SHARED.uploadDriveMediaRequest=async (body,auth)=>{calls.push({method:'media',body,auth});onRPC?.();return auth.id===other.id?{status:403,body:{error:'SECRET_NOT_OWNER'}}:mediaReply};
const realFetch=globalThis.fetch;globalThis.fetch=async()=>{network++;throw Error('Unexpected network')};
const call=(o={})=>{const path=o.path??listPath,method=o.method??([metaPath,mediaPath].includes(path)?'POST':'GET'),headers={...(o.cookie===null?{}:{cookie:o.cookie??owner.cookie}),...(method==='POST'?{origin,'content-type':'application/json'}:{}),...o.headers};if(o.noOrigin)delete headers.origin;const body=method==='POST'?(o.body??JSON.stringify(path===mediaPath?inspect:selection)):undefined;return portal.fetch(new Request((o.origin??origin)+path,{method,headers,...(body!==undefined?{body,...(body instanceof ReadableStream?{duplex:'half'}:{})}:{})}),env)};
const denied=async(o,expected)=>{const r=await call(o);assert.equal(r.status,expected,JSON.stringify(o));const body=await r.text();assert(!/SECRET_|PRIVATE_|fixture only|synthetic title/.test(body),'denial leaked protected data');return r};
try{
 // All boundary denials occur before either named upload RPC.
 for(const [opts,status] of [
  [{cookie:null},401],[{cookie:expired.cookie},401],[{cookie:revoked.cookie},401],[{cookie:readonly.cookie},403],[{cookie:none.cookie},403],[{cookie:pending.cookie},403],
  [{cookie:owner.cookie+'; '+other.cookie},401],[{cookie:null,headers:{authorization:'Bearer '+owner.token,'oai-authenticated-user-id':owner.id}},401],
  [{headers:{origin:'https://outside.example.test'}},403],[{headers:{origin:''}},403],[{origin:'https://outside.example.test'},404],[{path:listPath+'?run=x'},404],[{path:listPath+'/'},404],[{method:'POST'},405],[{method:'PUT'},405],[{method:'HEAD'},405],
  [{path:metaPath,cookie:null},401],[{path:metaPath,cookie:readonly.cookie},403],[{path:metaPath,cookie:pending.cookie},403],[{path:metaPath,noOrigin:true},403],[{path:metaPath,headers:{origin:'https://outside.example.test'}},403],[{path:metaPath,method:'GET',headers:{origin}},405],[{path:metaPath,method:'PUT',headers:{origin}},405],[{path:metaPath+'?run=x',method:'POST'},404],
  [{path:metaPath,headers:{'content-type':'application/jsonp'}},400],[{path:metaPath,headers:{'content-type':'application/json-invalid'}},400],[{path:metaPath,headers:{'content-length':'2049'}},400],[{path:metaPath,headers:{'content-length':'bad'}},400],
  [{path:metaPath,body:new ReadableStream({start(c){c.enqueue(new Uint8Array(2049));c.close()}})},400],[{path:metaPath,body:new Uint8Array([0xc0,0xaf])},400],[{path:metaPath,body:'not-json'},400],[{path:metaPath,body:'[]'},400],
  ...[{...selection,account_id:other.id},{...selection,provider:'youtube'},{...selection,action:'publish'},{...selection,preview_url:'https://host.test/'},{...selection,run:'draft-unknown'},{...selection,run:'../x'},{...selection,run:'constructor'},{...selection,creation_instance:'0'.repeat(32)},{...selection,expected_head:'0'.repeat(40)},{...selection,expected_revision:0},{...selection,expected_revision:1.5},{...selection,expected_revision:'12'}].map(x=>[{path:metaPath,body:JSON.stringify(x)},400])
 ])await denied(opts,status);
 assert.equal(calls.length,0);assert.equal(writes,0);
 grantAccess='read_only';await denied({},403);await denied({path:metaPath},403);grantAccess='full';grantFault='drift';await denied({},401);grantFault='throw';await denied({path:metaPath},401);grantFault=null;assert.equal(calls.length,0);
 // Real authenticated route, exact scoped RPC transport and response allowlist.
 let r=await call();assert.equal(r.status,200);for(const [k,v] of Object.entries({'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}))assert.equal(r.headers.get(k),v);assert.deepEqual(await r.json(),projectedList);assert.deepEqual(calls.at(-1),{method:'list',auth:owner.auth});
 r=await call({path:metaPath,headers:{'content-type':'application/json; charset=utf-8'}});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.deepEqual(await r.json(),projectedMetadata);assert.deepEqual(calls.at(-1),{method:'metadata',body:selection,auth:owner.auth});
 r=await call({cookie:other.cookie});assert.equal(r.status,200);assert.deepEqual((await r.json()).candidates,[]);assert.deepEqual(calls.at(-1),{method:'list',auth:other.auth});await denied({path:metaPath,cookie:other.cookie},403);assert.deepEqual(calls.at(-1),{method:'metadata',body:selection,auth:other.auth});
 for(const b of [null,{available:false,candidates:[]},{available:true,candidates:[reviewed,reviewed]},{available:true,candidates:[{...reviewed,creation_instance:'0'.repeat(32)}]},{available:true,candidates:[{...reviewed,source_head:'not-a-head'}]},{available:true,candidates:[{...reviewed,state:'published'}]},{available:true,candidates:[{...reviewed,reason:'forged'}]},{available:true,candidates:[{...reviewed,review_verified:'true'}]},{available:true,candidates:[{...reviewed,format:'clip',upload_step:'06-upload'}]},{available:true,candidates:[{...reviewed,format:'short',upload_step:'02-upload'}]},{available:true,candidates:[reviewed,{...reviewed,creation_instance:'c'.repeat(32)}]},{available:true,candidates:[{...reviewed,review_recorded:false}]},{available:true,candidates:[{...reviewed,final_output_recorded:false}]},{available:true,candidates:[{...reviewed,final_approval_recorded:false}]},{available:true,candidates:[{...reviewed,review_verified:false}]},{available:true,candidates:[{...reviewed,state:'pending'}]},{available:true,candidates:Array.from({length:101},()=>reviewed)}]){
  listReply={status:200,body:b};await denied({},503);
 }listReply=listResponse;
 for(const [format,upload_step] of [['short','04-upload'],['video','04-upload'],['video','06-upload'],['clip','02-upload']]){listReply={status:200,body:{available:true,candidates:[{...reviewed,format,upload_step}]}};r=await call();assert.equal(r.status,200);assert.equal((await r.json()).candidates[0].upload_step,upload_step)}listReply=listResponse;
 for(const b of [null,{...projectedMetadata,run:'different'},{...projectedMetadata,creation_instance:'c'.repeat(32)},{...projectedMetadata,source_head:'c'.repeat(40)},{...projectedMetadata,revision:13},{...projectedMetadata,metadata:{...metadata,title:'x'.repeat(101)}},{...projectedMetadata,metadata:{...metadata,description:'control\x00char'}},{...projectedMetadata,metadata:{...metadata,tags:['x'.repeat(101)]}},{...projectedMetadata,metadata:{...metadata,tags:['duplicate','duplicate']}},{...projectedMetadata,metadata:{...metadata,summary:''}}]){
  metaReply={status:200,body:b};await denied({path:metaPath},503);
 }metaReply=metaResponse;
 for(const [upstream,expected] of [[400,400],[403,403],[409,409],[503,503],[404,503],[202,503],[500,503]]){
  listReply={status:upstream,body:{error:'SECRET_PROVIDER'}};metaReply=listReply;await denied({},expected);await denied({path:metaPath},expected);
 }listReply=listResponse;metaReply=metaResponse;
 const rpc=env.CONSOLE_SHARED.uploadMetadataRequest;delete env.CONSOLE_SHARED.uploadMetadataRequest;await denied({path:metaPath},503);env.CONSOLE_SHARED.uploadMetadataRequest=rpc;
 const original=env.CONSOLE_SHARED.uploadCandidatesRequest;env.CONSOLE_SHARED.uploadCandidatesRequest=async()=>{throw Error('SECRET_SERVICE_ERROR')};await denied({},503);env.CONSOLE_SHARED.uploadCandidatesRequest=original;
 assert.equal(network,0);assert.equal(writes,0,'Both upload endpoints must be read only.');
 // Manual preview/open/download require selected exact source and same-origin
 // authenticated request. No direct social publish or raw provider fields.
 let pre=await call({path:mediaPath});assert.equal(pre.status,200);assert.deepEqual(await pre.json(),projectedMedia);
 assert.deepEqual(calls.at(-1),{method:'media',body:inspect,auth:owner.auth});
 pre=await call({path:mediaPath,body:JSON.stringify(grantReader)});assert.equal(pre.status,200);assert.deepEqual(calls.at(-1),{method:'media',body:grantReader,auth:owner.auth});
 for(const [opt,status] of [[{cookie:null},401],[{cookie:readonly.cookie},403],[{noOrigin:true},403],[{headers:{origin:'https://outside.example.test'}},403],[{method:'GET',headers:{origin}},405],[{headers:{'content-type':'application/json-invalid'}},400],[{cookie:other.cookie},403]])await denied({path:mediaPath,...opt},status);
 for(const invalid of [{...inspect,email:'else@example.test'},{...inspect,fileId:'other'},{...inspect,confirmed:true},{...selection,action:'grant-reader'},{...grantReader,confirmed:false},{...selection,action:'publish'},{...selection,action:'grant-reader',confirmed:true,preview_url:'https://host.test/'}])await denied({path:mediaPath,body:JSON.stringify(invalid)},400);
 for(const state of ['reader_required','missing','unavailable']){
  mediaReply={status:200,body:{...projectedMedia,state,preview_url:'https://outside.example.test/',view_url:'https://outside.example.test/',download_url:'https://outside.example.test/',credential:'SECRET_CREDENTIAL'}};
  pre=await call({path:mediaPath});assert.equal(pre.status,200);assert.deepEqual(await pre.json(),{...driveBase,state});
 }
 for(const bad of [
  {...projectedMedia,view_url:'https://evil.example/file/d/fixture_file/view'},
  {...projectedMedia,preview_url:'https://drive.google.com/file/d/other/preview'},
  {...projectedMedia,view_url:'https://drive.google.com/file/d/fixture_file/view?x=1'},
  {...projectedMedia,download_url:'https://drive.google.com/uc?export=download&id=other'},
  {...projectedMedia,download_url:driveLinks.download_url+'&redirect=https://host.test/'},
  {...projectedMedia,filename:'../fixture.mp4'},
  {...projectedMedia,source_head:'c'.repeat(40)},
  {...projectedMedia,revision:13},
  {...projectedMedia,state:'published'}
 ]){mediaReply={status:200,body:bad};await denied({path:mediaPath},503)}
 mediaReply=mediaResponse;
 assert.equal(network,0);assert.equal(writes,0);
 // Race against the exact real SQL session and account/grant authorization.
 let races=0;
 const transitions=[
  [()=>db.prepare('UPDATE portal_key_accounts SET access=? WHERE id=?').run('read_only',owner.id),()=>db.prepare('UPDATE portal_key_accounts SET access=? WHERE id=?').run('full',owner.id)],
  [()=>db.prepare('UPDATE portal_key_accounts SET revision=revision+1 WHERE id=?').run(owner.id),()=>db.prepare('UPDATE portal_key_accounts SET revision=1 WHERE id=?').run(owner.id)],
  [()=>db.prepare('UPDATE portal_key_sessions SET expires=? WHERE id=?').run(now()-1,owner.sid),()=>db.prepare('UPDATE portal_key_sessions SET expires=? WHERE id=?').run(now()+600,owner.sid)],
  [()=>db.prepare('UPDATE portal_key_sessions SET key_created=? WHERE id=?').run('rotated',owner.sid),()=>db.prepare('UPDATE portal_key_sessions SET key_created=? WHERE id=?').run(owner.keyCreated,owner.sid)],
  [()=>db.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(owner.sid),()=>db.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(owner.sid,owner.id,owner.keyCreated,now()+600,now())],
  [()=>{grantAccess='none'},()=>{grantAccess='full'}],
  [()=>{grantFault='drift'},()=>{grantFault=null}],
  [()=>db.prepare('UPDATE portal_key_accounts SET status=? WHERE id=?').run('revoked',owner.id),()=>{db.prepare('UPDATE portal_key_accounts SET status=?,access=? WHERE id=?').run('approved','full',owner.id);db.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(owner.sid,owner.id,owner.keyCreated,now()+600,now())}]
 ];
 for(const [change,restore] of transitions)for(const path of [listPath,metaPath,mediaPath]){
  onRPC=change;await denied({path},403);races++;onRPC=null;restore();assert.equal((await call({path})).status,200);
 }
 assert.equal(races,24);assert.equal(writes,0);assert.equal(network,0);
 // Actual logout endpoint removes the matching SQL session and prevents replay.
 await denied({path:'/api/auth/logout',method:'POST',headers:{origin:'https://outside.example.test'}},403);assert.equal(writes,0);
 r=await call({path:'/api/auth/logout',method:'POST'});assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/Max-Age=0/);assert.equal(writes,1);assert(!db.prepare('SELECT id FROM portal_key_sessions WHERE id=?').get(owner.sid));
 const count=calls.length;await denied({},401);await denied({path:metaPath},401);await denied({path:mediaPath},401);assert.equal(calls.length,count);assert.equal((await call({cookie:other.cookie})).status,200);
 console.log('PASS actual Portal Upload routes: origin/session/verified Full role, bounded exact metadata request, creator-scoped hashed named RPC, preview/publish/credential redaction, mismatched source denial, 24 auth change races, verified manual Drive URL and explicit grant, logout, zero upload-route writes or network.');
}finally{globalThis.fetch=realFetch;db.close()}
