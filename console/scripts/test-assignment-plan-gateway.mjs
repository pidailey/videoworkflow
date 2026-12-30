import assert from 'node:assert/strict';import {createHmac,createHash} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import {createWorker} from '../../orchestrator/worker/index.js';import {assignmentPlanGateway} from '../worker/assignment-plan-gateway.js';
const origin='https://console.example.test',serviceOrigin='https://planner.example.test',secret='ab'.repeat(32),actor={scope:'owner',role:'full',profile:null,id:'fixture-session'};
let captures=[],rechecks=0,ok=true;
const projection={ok:true,mode:'shadow',run_id:'draft-current-short-v7',workflow_version:7,source_revision:1,plan_revision:0,source_head:'a'.repeat(40),fresh:true,account_id:'private-fixture',debug:'PRIVATE',layers:[{layer_id:'layer-00',assignments:[{assignment_id:'01-reference',step_id:'01-reference',effective_agent:null,canonical_agent:null,required_agent:'ChatGPT',planned_agent:null,state:'pending',deps:[],selection_revision:null,selection_state:'unassigned',requires_canonical_review:false,shadow_state:null,eligible_agents:[{agent_id:'ChatGPT',availability:'unknown',capability_status:'unknown',selectable:true,private_key:'DO_NOT_SHOW'}]}]}]};
const original=projection.layers[0].assignments[0];for(const [id,dep,agent] of [['02-voiceover','01-reference','Gemini'],['03-production','02-voiceover','ChatGPT'],['04-upload','03-production','Claude']])projection.layers.push({layer_id:'layer-'+id.slice(0,2),assignments:[{...original,assignment_id:id,step_id:id,deps:[dep],required_agent:agent,eligible_agents:[{...original.eligible_agents[0],agent_id:agent}]}]});
const service={fetch:async req=>{const token=req.headers.get('authorization').slice(7),[payload,sig]=token.split('.');assert.equal(sig,createHmac('sha256',Buffer.from(secret,'hex')).update(payload).digest('base64url'));const c=JSON.parse(Buffer.from(payload,'base64url'));assert.equal(c.aud,'pidailey-orchestration-shadow-v1');assert(['planner','viewer'].includes(c.role));assert.equal(c.sub,c.account_id);assert.equal(c.run_id,'draft-current-short-v7');assert(c.exp-c.iat<=90);assert.equal(new URL(req.url).origin,serviceOrigin);assert.equal(new URL(req.url).pathname,'/v1/runs/draft-current-short-v7/plan');assert.equal(req.headers.get('cookie'),null);captures.push(c);return Response.json(projection)}};
const env={ORCHESTRATION_AUTH_SECRET:secret,ORCHESTRATION_SERVICE:service,ORCHESTRATION_ORIGIN:serviceOrigin,ORCHESTRATION_OWNER_ACCOUNT_ID:'account-A'};
const check=async()=>{rechecks++;return ok};
const get=()=>new Request(origin+'/api/assignment-plan?run=draft-current-short-v7',{headers:{cookie:'private-browser-cookie'}});
let res=await assignmentPlanGateway(get(),env,actor,null,check);assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');let j=await res.json();assert.equal(j.layers[0].assignments[0].planned_agent,null);assert.equal(j.layers[0].assignments[0].effective_agent,null);assert(!JSON.stringify(j).includes('PRIVATE')&&!JSON.stringify(j).includes('DO_NOT_SHOW')&&!JSON.stringify(j).includes('private-fixture'));const hex=v=>createHash('sha256').update(v).digest('hex');assert.equal(captures[0].account_id,'console-master-'+hex('account-A'));
res=await assignmentPlanGateway(get(),{...env,ORCHESTRATION_OWNER_ACCOUNT_ID:'account-B'},actor,null,check);assert.equal(res.status,200);assert.equal(captures[1].account_id,'console-master-'+hex('account-B'));assert.notEqual(captures[0].sub,captures[1].sub);
res=await assignmentPlanGateway(get(),{...env,ORCHESTRATION_OWNER_ACCOUNT_ID:undefined},actor,null,check);assert.equal(res.status,503);assert.equal(captures.length,2);
res=await assignmentPlanGateway(get(),env,{...actor,scope:'drive'},null,check);assert.equal(res.status,403);
const body={assignment_id:'01-reference',agent_id:'ChatGPT',expected_plan_revision:0,expected_source_revision:1,confirmed:true};
// Missing and ambiguous query identifiers must fail before the private planner
// boundary (URLSearchParams.get() yields null when no run is provided).
for(const q of ['', '?other=anything', '?run=', '?run=draft-current-short-v7&run=draft-current-short-v7', '?run=draft-legacy&extra=1']){
 const bad=await assignmentPlanGateway(new Request(origin+'/api/assignment-plan'+q),env,actor,null,check);
 assert.equal(bad.status,400);assert.equal((await bad.json()).error,'Invalid run');
}
assert.equal(captures.length,2,'invalid requests must not reach the planner');

const post=o=>new Request(origin+'/api/assignment-plan?run=draft-current-short-v7',{method:'POST',headers:{origin:o}});
assert.equal((await assignmentPlanGateway(post('https://evil.example.test'),env,actor,body,check)).status,400);
assert.equal((await assignmentPlanGateway(post(origin),env,actor,{...body,account_id:'account-B'},check)).status,400);
assert.equal((await assignmentPlanGateway(post(origin),env,actor,{...body,expected_plan_revision:'0'},check)).status,400);
assert.equal(captures.length,2);
res=await assignmentPlanGateway(post(origin),env,actor,body,check);assert.equal(res.status,200);assert.equal(captures.length,3);
let count=0;res=await assignmentPlanGateway(get(),env,actor,null,async()=>++count<3);assert.equal(res.status,403);
const badService={fetch:async()=>Response.json({...projection,run_id:'other'})};
assert.equal((await assignmentPlanGateway(get(),{...env,ORCHESTRATION_SERVICE:badService},actor,null,check)).status,503);
const drive={scope:'drive',id:'session',role:'full',profile:'googledrive_fixture',keyCreated:1,roleUpdated:'stamp'};let driveEmail='first@example.test',driveRole='full';const driveEnv={...env,DB:{prepare(){return {bind(){return {first:async()=>({profile:drive.profile,email:driveEmail,keyCreated:drive.keyCreated,roleUpdated:drive.roleUpdated,role:driveRole})}}}}}};res=await assignmentPlanGateway(get(),driveEnv,drive,null,check);assert.equal(res.status,200);assert.equal(captures.at(-1).role,'planner');assert.equal(captures.at(-1).account_id,'console-drive-'+hex(drive.profile+'\0'+driveEmail));res=await assignmentPlanGateway(post(origin),driveEnv,drive,body,check);assert.equal(res.status,200);driveRole='read_only';const viewer={...drive,role:'read_only'};res=await assignmentPlanGateway(get(),driveEnv,viewer,null,check);assert.equal(res.status,200);assert.equal(captures.at(-1).role,'viewer');assert.equal((await assignmentPlanGateway(post(origin),driveEnv,viewer,body,check)).status,403);assert.equal((await assignmentPlanGateway(get(),driveEnv,{...drive,role:'none'},null,check)).status,403);assert.equal((await assignmentPlanGateway(get(),driveEnv,drive,null,check)).status,403);driveEmail='second@example.test';res=await assignmentPlanGateway(get(),driveEnv,viewer,null,check);assert.equal(res.status,200);assert.equal(captures.at(-1).account_id,'console-drive-'+hex(drive.profile+'\0'+driveEmail));assert(rechecks>=3);console.log('Full/Read-only private planner bridge: account-scoped HMAC, binding fail-closed, strict body/CSRF, no cookie/token forwarding, projected secrets stripped, session recheck passed');

// Exercise the real private signer, router and D1 shadow state, not just a mocked response.
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;');
sql.exec(readFileSync(new URL('../../orchestrator/migrations/0001_orchestration.sql',import.meta.url),'utf8'));
class Statement{
 constructor(text,params=[]){this.text=text;this.params=params}
 bind(...params){return new Statement(this.text,params)}
 result(){const r=sql.prepare(this.text).all(...this.params);return {results:r,meta:{changes:sql.prepare('SELECT changes() n').get().n}}}
 async all(){return this.result()}
 async first(){return sql.prepare(this.text).get(...this.params)||null}
}
const db={prepare:s=>new Statement(s),async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const results=stmts.map(s=>s.result());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}};
const worker=createWorker({time:()=>Math.floor(Date.now()/1000)}),wenv={ORCHESTRATION_MODE:'shadow',ORCHESTRATION_ORIGIN:serviceOrigin,ORCHESTRATION_AUTH_SECRET:secret,ORCHESTRATION_PORTAL_AUTH_SECRET:'cd'.repeat(32),ORCHESTRATION_DB:db,FORMATS_BLUEPRINT_SOURCE_HEAD:'b'.repeat(40)};
const actualEnv={...env,ORCHESTRATION_SERVICE:{fetch:req=>worker.fetch(req,wenv)}};
const draftGet=()=>new Request(origin+'/api/assignment-plan?run=draft-current-short-v7');
const draftPost=(format='current-short-v7',requestOrigin=origin)=>new Request(origin+'/api/assignment-blueprint?format='+format,{method:'POST',headers:{origin:requestOrigin}});
const confirmed={confirmed:true};
assert.equal((await assignmentPlanGateway(draftGet(),actualEnv,actor,null,check)).status,404);
assert.equal((await assignmentPlanGateway(draftPost('bogus'),actualEnv,actor,confirmed,check)).status,400);
assert.equal((await assignmentPlanGateway(draftPost('current-short-v7','https://evil.example.test'),actualEnv,actor,confirmed,check)).status,400);
assert.equal((await assignmentPlanGateway(draftPost(),actualEnv,actor,{confirmed:true,account_id:'other'},check)).status,400);
assert.equal((await assignmentPlanGateway(new Request(origin+'/api/assignment-blueprint?format=current-short-v7'),actualEnv,actor,null,check)).status,405);
let result=await assignmentPlanGateway(draftPost(),actualEnv,actor,confirmed,check);
assert.equal(result.status,200);let draft=await result.json();assert(draft.layers.length>0);
assert(draft.layers.flatMap(l=>l.assignments).every(a=>a.planned_agent===null&&a.effective_agent===null));
let assignment=draft.layers.flatMap(l=>l.assignments).find(a=>a.eligible_agents.some(x=>x.selectable));
const choice={assignment_id:assignment.assignment_id,agent_id:assignment.eligible_agents.find(x=>x.selectable).agent_id,expected_plan_revision:draft.plan_revision,expected_source_revision:draft.source_revision,confirmed:true};
const saveDraft=()=>new Request(origin+'/api/assignment-plan?run=draft-current-short-v7',{method:'POST',headers:{origin}});
result=await assignmentPlanGateway(saveDraft(),actualEnv,actor,choice,check);
assert.equal(result.status,200);const chosen=await result.json();assert.equal(chosen.layers.flatMap(l=>l.assignments).find(a=>a.assignment_id===choice.assignment_id).planned_agent,choice.agent_id);assert(chosen.layers.flatMap(l=>l.assignments).every(a=>a.effective_agent===null));
assert.equal((await assignmentPlanGateway(saveDraft(),actualEnv,actor,choice,check)).status,409);
result=await assignmentPlanGateway(draftPost(),actualEnv,actor,confirmed,check);assert.equal(result.status,200);assert.equal((await result.json()).layers.flatMap(l=>l.assignments).find(a=>a.assignment_id===choice.assignment_id).planned_agent,choice.agent_id,'create is idempotent; no reset');
driveRole='full';driveEmail='first@example.test';
const actualDrive={...driveEnv,ORCHESTRATION_SERVICE:actualEnv.ORCHESTRATION_SERVICE};
assert.equal((await assignmentPlanGateway(draftGet(),actualDrive,drive,null,check)).status,404);
result=await assignmentPlanGateway(draftPost(),actualDrive,drive,confirmed,check);assert.equal(result.status,200);assert((await result.json()).layers.flatMap(l=>l.assignments).every(a=>a.planned_agent===null&&a.effective_agent===null));
driveRole='read_only';assert.equal((await assignmentPlanGateway(draftGet(),actualDrive,viewer,null,check)).status,200);assert.equal((await assignmentPlanGateway(draftPost(),actualDrive,viewer,confirmed,check)).status,403);assert.equal((await assignmentPlanGateway(saveDraft(),actualDrive,viewer,choice,check)).status,403);
assert.equal((await assignmentPlanGateway(draftGet(),actualDrive,{...drive,role:'none'},null,check)).status,403);
driveEmail='second@example.test';assert.equal((await assignmentPlanGateway(draftGet(),actualDrive,viewer,null,check)).status,404);
for(const format of ['current-video-v8-topic','current-clip-v9']){result=await assignmentPlanGateway(draftPost(format),actualEnv,actor,confirmed,check);assert.equal(result.status,200);assert((await result.json()).layers.flatMap(l=>l.assignments).every(a=>a.effective_agent===null&&a.planned_agent===null))}
for(const oldFormat of ['short','v6-short'])assert.equal((await assignmentPlanGateway(draftPost(oldFormat),actualEnv,actor,confirmed,check)).status,400);
for(const oldRun of ['draft-short','draft-v6-short'])assert.equal((await assignmentPlanGateway(new Request(origin+'/api/assignment-plan?run='+oldRun),actualEnv,actor,null,check)).status,404);
console.log('Actual Console gateway and private Worker: first-use drafts, separate actor scopes, idempotent create, all Unassigned, manual CAS, viewer/None restrictions, no effective dispatch passed');
