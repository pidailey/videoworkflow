import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import portal from '../worker/index.js';
import {sessionHash} from '../worker/auth.js';

const origin='https://workflow.example.test',path='/api/visual-quality';
const db=new DatabaseSync(':memory:'),now=()=>Math.floor(Date.now()/1000);
db.exec(readFileSync(new URL('../migrations/0010_key_auth.sql',import.meta.url),'utf8'));
const binding={prepare(sql){const q=(params=[])=>({bind(...p){return q(p)},first:async()=>db.prepare(sql).get(...params)??null});return q()}};
const ownerRef=p=>createHash('sha256').update(p).digest('hex'),env={WORKFLOW_DB:binding,WORKFLOW_AUTH_SECRET:'a3'.repeat(32),WORKFLOW_ORIGIN:origin};
const id='A'.repeat(22),cookie='__Host-pidailey_workflow='+ 'A'.repeat(43),sid=sessionHash(env,'A'.repeat(43));
const add=(i,status,access,expiry)=>{const id=i.repeat(22),token=i.repeat(43);db.prepare('INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,?,?,1,?,?)').run(id,i.toLowerCase()+'@example.test','googledrive_'+id,ownerRef('googledrive_'+id),status,access,now(),now());db.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash(env,token),id,'g1',expiry,now());return '__Host-pidailey_workflow='+token};
add('A','approved','full',now()+600);
const readonly=add('B','approved','read_only',now()+600),none=add('C','approved','none',now()+600),pending=add('D','pending','none',now()+600),expired=add('E','approved','full',now()-1),other=add('F','approved','full',now()+600);
const valid={action:'save-style',confirmed:true,creation_instance:'a'.repeat(32),expected_head:'b'.repeat(40),expected_revision:9,name:'Rea style',run:'clip-1'};
const fixture={style_id:'a'.repeat(32),name:'Rea style',style_sha256:'b'.repeat(64),createdAt:'2026-12-30T11:00:00.000Z'};
const fixturePrivate={...fixture,provider_file_id:'INTERNAL_PROVIDER_FILE',account:'INTERNAL_ACCOUNT',storage_pointer:'INTERNAL_POINTER',secret:'INTERNAL_SECRET'};
let calls=[],inFlight=null,grant='full',reply=null;
env.CONSOLE_SHARED={workflowKeyGrant:async b=>({...b,ownerRef:ownerRef(b.profile),access:grant}),visualQualityRequest:async(method,body,auth)=>{calls.push({method,body,auth});inFlight?.();return reply??{status:200,body:method==='GET'?{styles:[fixturePrivate],available:true,provider:'INTERNAL_PROVIDER'}:fixturePrivate}}};
const call=(opts={})=>{const method=opts.method??'GET',headers={...(opts.cookie===null?{}:{cookie:opts.cookie??cookie}),...(method==='POST'?{'content-type':'application/json',origin}:{}),...opts.headers};if(opts.noOrigin)delete headers.origin;return portal.fetch(new Request(origin+(opts.path??path),{method,headers,...(method==='POST'?{body:opts.body??JSON.stringify(valid),...(opts.body instanceof ReadableStream?{duplex:'half'}:{})}:{})}),env)};

for(const [opts,status] of [[{cookie:null},401],[{cookie:expired},401],[{cookie:readonly},403],[{cookie:none},403],[{cookie:pending},403],[{method:'POST',cookie:readonly},403],[{method:'POST',cookie:null},401],[{method:'POST',noOrigin:true},403],[{method:'POST',headers:{origin:'https://outside.example.test'}},403],[{headers:{origin:'https://outside.example.test'}},403],[{method:'PUT'},405],[{path:path+'?account_id=abc'},404],[{path:path+'/'},404],[{method:'POST',headers:{'content-type':'application/json-fake'}},400],[{method:'POST',headers:{'content-length':'4097'}},413],[{method:'POST',body:JSON.stringify({...valid,owner_id:id})},400],[{method:'POST',body:JSON.stringify({...valid,confirmed:false})},400],[{method:'POST',body:JSON.stringify({...valid,name:'🙂'.repeat(30)})},400],[{method:'POST',body:JSON.stringify({...valid,run:'draft-unknown'})},400],[{method:'POST',body:JSON.stringify({...valid,expected_revision:0})},400],[{method:'POST',body:new ReadableStream({start(c){c.enqueue(new Uint8Array(5000));c.close()}})},413],[{method:'POST',body:new Uint8Array([0xC0,0xAF])},400]]){
 assert.equal((await call(opts)).status,status,JSON.stringify(opts));
}
assert.equal(calls.length,0);
grant='read_only';assert.equal((await call()).status,403);grant='full';
let r=await call();assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.deepEqual(await r.json(),{styles:[fixture],available:true});
assert.deepEqual(calls.at(-1),{method:'GET',body:null,auth:{id,revision:1,sessionHash:sid}});
r=await call({method:'POST',headers:{'content-type':'application/json; charset=utf-8'}});assert.equal(r.status,200);assert.deepEqual(await r.json(),fixture);
assert.deepEqual(calls.at(-1),{method:'POST',body:valid,auth:{id,revision:1,sessionHash:sid}});
r=await call({cookie:other});assert.equal(r.status,200);assert.deepEqual(calls.at(-1).auth,{id:'F'.repeat(22),revision:1,sessionHash:sessionHash(env,'F'.repeat(43))});
reply={status:202,body:{pending:true,retry_after_seconds:1,private:'INTERNAL_SECRET'}};r=await call({method:'POST'});assert.equal(r.status,202);assert.deepEqual(await r.json(),{pending:true,retry_after_seconds:1});assert.equal((await call()).status,503);
reply={status:409,body:{error:'INTERNAL_PROVIDER_FILE'}};r=await call({method:'POST'});assert.equal(r.status,409);assert(!JSON.stringify(await r.json()).includes('INTERNAL'));
for(const malformed of [{styles:[fixture,fixture],available:true},{styles:[{...fixture,style_id:'googledrive_INTERNAL_PROVIDER'}],available:true},{styles:[fixture],available:false},{styles:Array.from({length:101},()=>fixture),available:true}]){
 reply={status:200,body:malformed};assert.equal((await call()).status,503)
}
reply=null;
// The Workspace's second projection accepts only the same canonical bounded
// renderer preference and a valid source eligibility signal. No raw fields pass.
const sourceRun={name:'source-run',format:'short',version:7,revision:9,steps:[
 {id:'01-reference',state:'done',agent:'ChatGPT',required_agent:'ChatGPT',deps:[]},
 {id:'02-voiceover',state:'pending',agent:'Gemini',required_agent:'Gemini',deps:['01-reference']},
 {id:'03-production',state:'pending',agent:'ChatGPT',required_agent:'ChatGPT',deps:['02-voiceover']},
 {id:'04-upload',state:'pending',agent:'Claude',required_agent:'Claude',deps:['03-production']}
]};
let sharedRun={...sourceRun,visual_quality:{mode:'effort',level:'high'},visual_style_eligible:true,provider_file_id:'PRIVATE_ID'};
env.CONSOLE_SHARED.listSharedRuns=async()=>({runs:[sharedRun]});
r=await call({path:'/api/workspace'});assert.equal(r.status,200);const projected=(await r.json()).runs[0];
assert.deepEqual(projected.visual_quality,{mode:'effort',level:'high'});assert.equal(projected.visual_style_eligible,true);assert(!JSON.stringify(projected).includes('PRIVATE_ID'));
sharedRun={...sourceRun,visual_style_eligible:false};r=await call({path:'/api/workspace'});assert.equal(r.status,200);assert(!Object.hasOwn((await r.json()).runs[0],'visual_style_eligible'));
sharedRun={...sourceRun,visual_quality:{mode:'effort',level:'high',provider:'PRIVATE_ID'}};assert.equal((await call({path:'/api/workspace'})).status,503);
sharedRun={...sourceRun,visual_style_eligible:'true'};assert.equal((await call({path:'/api/workspace'})).status,503);
sharedRun={...sourceRun,visual_style_eligible:true,steps:sourceRun.steps.map(s=>({...s,state:'pending'}))};assert.equal((await call({path:'/api/workspace'})).status,503);
// Only the documented draft registry status may cross the Portal RPC boundary.
for(const status of ['registered','missing','not_required']){
 sharedRun={...sourceRun,draft_handoff:status,handoff_packages:[{provider_file_id:'SECRET_FILE',path:'PRIVATE_PATH',sha256:'a'.repeat(64)}]};
 r=await call({path:'/api/workspace'});assert.equal(r.status,200);
 const projected=(await r.json()).runs[0];assert.equal(projected.draft_handoff,status);assert(!JSON.stringify(projected).includes('SECRET_FILE'));assert(!JSON.stringify(projected).includes('PRIVATE_PATH'));assert(!Object.hasOwn(projected,'handoff_packages'));
}
sharedRun={...sourceRun};r=await call({path:'/api/workspace'});assert.equal(r.status,200);assert(!Object.hasOwn((await r.json()).runs[0],'draft_handoff'));
for(const bad of [true,'ready',null,{status:'registered',provider_file_id:'SECRET'}]){
 sharedRun={...sourceRun,draft_handoff:bad};assert.equal((await call({path:'/api/workspace'})).status,503);
}
sharedRun={...sourceRun,draft_handoff:'registered',steps:sourceRun.steps.map(s=>({...s,state:'pending'}))};assert.equal((await call({path:'/api/workspace'})).status,503);
const clip={name:'clip-source',format:'clip',version:9,revision:9,steps:[
 {id:'01-autoclip',state:'done',agent:'Muse',required_agent:'Muse',deps:[]},
 {id:'02-upload',state:'pending',agent:'Claude',required_agent:'Claude',deps:['01-autoclip']}
]};
sharedRun={...clip,draft_handoff:'missing'};assert.equal((await call({path:'/api/workspace'})).status,503);
sharedRun={...clip,draft_handoff:'not_required'};r=await call({path:'/api/workspace'});assert.equal(r.status,200);assert.equal((await r.json()).runs[0].draft_handoff,'not_required');

inFlight=()=>db.prepare('UPDATE portal_key_accounts SET access=? WHERE id=?').run('read_only',id);assert.equal((await call()).status,403,'role changed during RPC');
db.prepare('UPDATE portal_key_accounts SET access=? WHERE id=?').run('full',id);
inFlight=()=>db.prepare('UPDATE portal_key_accounts SET revision=revision+1 WHERE id=?').run(id);assert.equal((await call({method:'POST'})).status,403,'revision changed during RPC');
db.prepare('UPDATE portal_key_accounts SET revision=1 WHERE id=?').run(id);
inFlight=()=>db.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(sid);assert.equal((await call()).status,403,'session revoked during RPC');
console.log('PASS: Visual Quality Portal route: bounded exact requests, full current role, account/session scoped named RPC, redacted output/error, invalid responses fail closed, logout/role/revision race denied.');
