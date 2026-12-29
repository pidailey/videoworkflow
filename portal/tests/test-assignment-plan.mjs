import assert from 'node:assert/strict';import {createHmac} from 'node:crypto';import {createAssignmentPlanHandler} from '../worker/assignment-plan.js';
const origin='https://workflow.example.test',serviceOrigin='https://planner.example.test',secret='cd'.repeat(32),ownerSecret='ab'.repeat(32);
let account={id:'a'.repeat(22),status:'approved',access:'full',revision:1};
const captures=[],plans=new Map();
const onePlan=(run,head='a'.repeat(40))=>({ok:true,mode:'shadow',run_id:run,workflow_version:7,source_head:head,source_revision:0,plan_revision:0,fresh:true,private_debug:'DO_NOT_SHOW',layers:[{layer_id:'layer-00',assignments:[{assignment_id:'01-reference',step_id:'01-reference',effective_agent:null,canonical_agent:null,required_agent:'ChatGPT',planned_agent:null,state:'pending',deps:[],shadow_state:null,selection_revision:null,selection_state:'unassigned',requires_canonical_review:false,eligible_agents:[{agent_id:'ChatGPT',availability:'unknown',capability_status:'unknown',selectable:true}]}]}]});
function makePlan(run){const p=onePlan(run),original=p.layers[0].assignments[0];for(const [id,dep,agent] of [['02-voiceover','01-reference','Gemini'],['03-production','02-voiceover','ChatGPT'],['04-upload','03-production','Claude']])p.layers.push({layer_id:'layer-'+id.slice(0,2),assignments:[{...original,assignment_id:id,step_id:id,deps:[dep],required_agent:agent,eligible_agents:[{...original.eligible_agents[0],agent_id:agent}]}]});return p}

const service={fetch:async req=>{const [encoded,signature]=req.headers.get('authorization').slice(7).split('.');assert.equal(signature,createHmac('sha256',Buffer.from(secret,'hex')).update(encoded).digest('base64url'));assert.notEqual(signature,createHmac('sha256',Buffer.from(ownerSecret,'hex')).update(encoded).digest('base64url'));const c=JSON.parse(Buffer.from(encoded,'base64url'));assert.equal(c.account_id,'portal-'+account.id);assert.equal(c.sub,'portal-account-'+account.id);assert.equal(c.role,account.access==='full'?'planner':'viewer');assert.equal(req.headers.get('cookie'),null);assert.equal(new URL(req.url).origin,serviceOrigin);assert(c.exp-c.iat<=90);const key=c.account_id+':'+c.run_id;captures.push([c,req.method,new URL(req.url).pathname]);
 if(req.url.includes('/v1/blueprints/')){assert.equal(c.run_id,'draft-current-short-v7');assert.deepEqual(await req.json(),{});if(!plans.has(key))plans.set(key,makePlan(c.run_id));return Response.json(plans.get(key))}
 if(!plans.has(key))return Response.json({error:'not found'},{status:404});
 if(req.method==='POST'){const b=await req.json(),p=plans.get(key);if(b.expected_plan_revision!==p.plan_revision)return Response.json({error:'conflict'},{status:409});p.plan_revision++;p.layers[0].assignments[0].planned_agent=b.agent_id;p.layers[0].assignments[0].selection_state='planned';}
 return Response.json(plans.get(key));
}};
const env={WORKFLOW_ORIGIN:origin,ORCHESTRATION_PORTAL_AUTH_SECRET:secret,ORCHESTRATION_AUTH_SECRET:ownerSecret,ORCHESTRATION_SERVICE:service,ORCHESTRATION_ORIGIN:serviceOrigin,CONSOLE_SHARED:{listSharedRuns:async()=>({runs:[{name:'shared'}]})}};
let handler=createAssignmentPlanHandler(async()=>account);
const get=(run='draft-current-short-v7',o)=>new Request(origin+'/api/assignment-plan?run='+run,{headers:{cookie:'browser-secret',...(o?{origin:o}:{})}});
const post=(path,b={confirmed:true},o=origin)=>new Request(origin+path,{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify(b)});
const blueprint=()=>post('/api/assignment-blueprint?format=current-short-v7');
const body={assignment_id:'01-reference',agent_id:'ChatGPT',expected_plan_revision:0,expected_source_revision:0,confirmed:true};
assert.equal((await handler(get(),env)).status,404);
let r=await handler(blueprint(),env);assert.equal(r.status,200);let j=await r.json();assert.equal(j.layers[0].assignments[0].planned_agent,null);assert.equal(j.layers[0].assignments[0].effective_agent,null);assert(!JSON.stringify(j).includes('DO_NOT_SHOW'));assert.equal(r.headers.get('cache-control'),'no-store');
r=await handler(post('/api/assignment-plan?run=draft-current-short-v7',body),env);assert.equal(r.status,200);assert.equal((await r.json()).layers[0].assignments[0].planned_agent,'ChatGPT');assert.equal((await handler(post('/api/assignment-plan?run=draft-current-short-v7',body),env)).status,409);
account={id:'b'.repeat(22),status:'approved',access:'full',revision:1};assert.equal((await handler(get(),env)).status,404);r=await handler(blueprint(),env);assert.equal(r.status,200);assert.equal((await r.json()).layers[0].assignments[0].planned_agent,null);
account.access='read_only';assert.equal((await handler(get(),env)).status,200);let n=captures.length;assert.equal((await handler(blueprint(),env)).status,403);assert.equal((await handler(post('/api/assignment-plan?run=draft-current-short-v7',body),env)).status,403);assert.equal(captures.length,n);
account.access='none';assert.equal((await handler(get(),env)).status,403);account.access='full';account.status='pending';assert.equal((await handler(get(),env)).status,403);account.status='revoked';assert.equal((await handler(get(),env)).status,403);account.status='approved';assert.equal((await handler(get('secret-run'),env)).status,404);assert.equal((await handler(get('draft-current-short-v7','https://evil.example.test'),env)).status,403);assert.equal((await handler(post('/api/assignment-blueprint?format=current-short-v7',{confirmed:true,account_id:'attacker'}),env)).status,400);assert.equal((await handler(post('/api/assignment-plan?run=draft-current-short-v7',{...body,account_id:'attacker'}),env)).status,400);assert.equal((await handler(get(),{...env,ORCHESTRATION_PORTAL_AUTH_SECRET:undefined})).status,503);
// Legacy private plan still requires the shared run listing both before and
// after upstream work; a missing/malformed native source cannot grant scope.
let legacyLists=0;const legacyEnv={...env,CONSOLE_SHARED:{listSharedRuns:async()=>{legacyLists++;return {runs:[{name:'shared'}]}}}};
plans.set('portal-'+account.id+':shared',makePlan('shared'));
assert.equal((await handler(get('shared'),legacyEnv)).status,503);assert.equal(legacyLists,1);
let oldCaptures=captures.length;
assert.equal((await handler(get('missing'),legacyEnv)).status,404);assert.equal(captures.length,oldCaptures);
const wrongSource={...legacyEnv,CONSOLE_SHARED:{...legacyEnv.CONSOLE_SHARED,livePlanSource:async()=>({run_id:'other'})}};
assert.equal((await handler(get('shared'),wrongSource)).status,503);assert.equal(captures.length,oldCaptures);
for(const format of ['short','v6-short'])assert.equal((await handler(post('/api/assignment-blueprint?format='+format),env)).status,400);
for(const old of ['draft-short','draft-v6-short'])assert.equal((await handler(get(old),env)).status,404);
handler=createAssignmentPlanHandler(async()=>null);assert.equal((await handler(get(),env)).status,401);
let rechecks=0;handler=createAssignmentPlanHandler(async()=>++rechecks<3?account:null);assert.equal((await handler(get(),env)).status,403);
assert(captures.some(([c])=>c.role==='viewer'));console.log('Portal private blueprint/plan: independent account defaults, signed planner/viewer scope, role/revision isolation, unconfigured-key fail-closed, CSRF and session recheck passed');
