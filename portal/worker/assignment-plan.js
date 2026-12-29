// Portal account-scoped shadow plan bridge. No browser token or provider dispatch.
import {currentAccount,readCookie,sessionHash} from './auth.js';
const enc=new TextEncoder(), dec=new TextDecoder();
const BOUNDS=131072;
const scopeId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s);
const assignmentId=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(s);
const agentId=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}$/.test(s);
const validRev=s=>Number.isSafeInteger(s)&&s>=0;
const reviewToken=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const choiceKeys=b=>Object.keys(b).sort().join(',')==='agent_id,assignment_id,confirmed,expected_plan_revision,expected_source_revision'||Object.keys(b).sort().join(',')==='agent_id,assignment_id,confirmed,expected_plan_revision,expected_source_review,expected_source_revision'&&reviewToken(b.expected_source_review);
const status=(code,body)=>Response.json(body,{status:code,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const err=(code,message)=>status(code,{ok:false,error:message});
const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
async function sign(secret,run,account,subject,role,time){
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(secret.match(/../g),x=>parseInt(x,16)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const raw=b64url(enc.encode(JSON.stringify({account_id:account,aud:'pidailey-orchestration-shadow-v1',sub:subject,role,run_id:run,iat:time,exp:time+90})));
 return raw+'.'+b64url(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(raw))));
}
async function limitedJson(response,max=BOUNDS){
 const reader=response.body?.getReader();if(!reader)throw Error('empty response');let size=0,parts=[];try{while(true){let {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw Error('response too large');parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 const bytes=new Uint8Array(size);let at=0;for(let p of parts){bytes.set(p,at);at+=p.byteLength}return JSON.parse(dec.decode(bytes))
}
function safeProjection(j,run){
 if(!j||j.ok!==true||j.mode!=='shadow'||j.run_id!==run||!validRev(j.plan_revision)||!validRev(j.source_revision)||typeof j.fresh!=='boolean'||j.fresh&&!/^[a-f0-9]{40}$/.test(j.source_head||'')||!Array.isArray(j.layers)||j.layers.length>64)throw Error('invalid plan');
 if(![7,8,9].includes(j.workflow_version)||j.workflow_version===8&&!['topic','reference'].includes(j.workflow_route)||j.workflow_version!==8&&j.workflow_route!==undefined)throw Error('invalid plan version');
 const v=j.workflow_version,route=j.workflow_route,fixed=v>=7,draft=run.startsWith('draft-'),roster=new Set(['Gemini','ChatGPT','Claude','Muse']),required=v===9?{'01-autoclip':'Muse','02-upload':'Claude'}:v===8&&route==='topic'?{'01-research':'Gemini','02-storyboard':'ChatGPT','03-voiceover':'Gemini','04-assembly':'ChatGPT','05-render':'ChatGPT','06-upload':'Claude'}:{'01-reference':'ChatGPT','02-voiceover':'Gemini','03-production':'ChatGPT','04-upload':'Claude'};
 const seen=new Set(),layers=j.layers.map(l=>{
  if(!l||!scopeId(l.layer_id)||!Array.isArray(l.assignments)||l.assignments.length>64)throw Error('invalid layer');
  const assignments=l.assignments.map(a=>{
   if(!a||!assignmentId(a.assignment_id)||seen.has(a.assignment_id)||!assignmentId(a.step_id)||!(a.effective_agent===null||agentId(a.effective_agent))||!(a.planned_agent===null||agentId(a.planned_agent))||!['pending','claimed','blocked','done','skipped','failed','cancelled'].includes(a.state)||!Array.isArray(a.deps)||a.deps.length>64||!a.deps.every(assignmentId)||!(a.selection_revision===null||Number.isSafeInteger(a.selection_revision)&&a.selection_revision>=0)||!['unassigned','planned','authorized','needs_review'].includes(a.selection_state)||typeof a.requires_canonical_review!=='boolean'||!Array.isArray(a.eligible_agents)||a.eligible_agents.length>32)throw Error('invalid assignment');
   if(fixed&&(!Object.hasOwn(required,a.step_id)||a.required_agent!==required[a.step_id]||JSON.stringify(a.deps)!==JSON.stringify(Object.keys(required).indexOf(a.step_id)?[Object.keys(required)[Object.keys(required).indexOf(a.step_id)-1]]:[])||a.assignment_id!==a.step_id||[a.effective_agent,a.canonical_agent,a.planned_agent].some(x=>x!==null&&(draft?x!==a.required_agent:!roster.has(x)))||a.eligible_agents.some(x=>draft?x?.agent_id!==a.required_agent:!roster.has(x?.agent_id))||new Set(a.eligible_agents.map(x=>x?.agent_id)).size!==a.eligible_agents.length))throw Error('invalid Short plan');
   seen.add(a.assignment_id);return {assignment_id:a.assignment_id,step_id:a.step_id,effective_agent:a.effective_agent,canonical_agent:agentId(a.canonical_agent)?a.canonical_agent:null,...(fixed?{required_agent:a.required_agent}:{}),planned_agent:a.planned_agent,state:a.state,shadow_state:['queued','leased','retry_wait','shadow_done','dead','superseded'].includes(a.shadow_state)?a.shadow_state:null,deps:a.deps,selection_revision:a.selection_revision,selection_state:a.selection_state,requires_canonical_review:a.requires_canonical_review,eligible_agents:a.eligible_agents.map(x=>{
    if(!x||!agentId(x.agent_id)||!['verified','unknown','unavailable'].includes(x.availability)||!['verified','unknown','incompatible'].includes(x.capability_status)||typeof x.selectable!=='boolean')throw Error('invalid agent');
    return {agent_id:x.agent_id,availability:x.availability,capability_status:x.capability_status,selectable:x.selectable}
   })}
  });return {layer_id:l.layer_id,assignments};
 });
 if(fixed&&(seen.size!==Object.keys(required).length||Object.keys(required).some(x=>!seen.has(x))))throw Error('invalid Short graph');
 if(seen.size>128)throw Error('too many assignments');
 return {ok:true,mode:'shadow',run_id:run,...(fixed?{workflow_version:v,...(v===8?{workflow_route:route}:{})}:{}),plan_revision:j.plan_revision,source_revision:j.source_revision,source_head:typeof j.source_head==='string'&&/^[a-f0-9]{40}$/.test(j.source_head)?j.source_head:null,...(reviewToken(j.source_review)?{source_review:j.source_review}:{}),fresh:j.fresh,layers}
}

const formats=new Set(['current-short-v7','current-video-v8-topic','current-video-v8-reference','current-clip-v9']),draftId=run=>/^draft-current-(short-v7|video-v8-topic|video-v8-reference|clip-v9)$/.test(run);
function sameLiveSource(a,b){
 if(!a||!b)return a===b;
 const fence=x=>({run_id:x.run_id,workflow_version:x.workflow_version,...(x.workflow_version===8?{workflow_route:x.workflow_route}:{}),source_head:x.source_head,source_revision:x.source_revision,generation:x.generation,steps:x.steps.map(({effective_agent,...s})=>s)});
 return JSON.stringify(fence(a))===JSON.stringify(fence(b));
}
async function liveReview(env,run){
 if(draftId(run))return {source:null,manual_available:null};
 const binding=env.CONSOLE_SHARED;
 if(typeof binding?.livePlanReview==='function'){
  const r=await binding.livePlanReview(run);
  if(!r||typeof r.manual_available!=='boolean'||!Object.hasOwn(r,'source'))throw Error('Invalid source review');
  return {source:r.source,manual_available:r.manual_available}
 }
 // During independent worker deployments the existing private RPC remains
 // compatible. Never downgrade on an invalid combined response.
 return {source:typeof binding?.livePlanSource==='function'?await binding.livePlanSource(run):null,manual_available:null}
}
function approved(a,write=false){return a?.status==='approved'&&/^[A-Za-z0-9_-]{22}$/.test(a.id)&&Number.isSafeInteger(a.revision)&&(write?a.access==='full':['full','read_only'].includes(a.access))}
function sameAccount(a,b,write){return approved(b,write)&&a.id===b.id&&a.revision===b.revision&&a.status===b.status&&a.access===b.access}
async function authorizedRun(env,run){
 if(draftId(run))return true;
 if(!env.CONSOLE_SHARED||typeof env.CONSOLE_SHARED.listSharedRuns!=='function')return false;
 try{const shared=await env.CONSOLE_SHARED.listSharedRuns();return Array.isArray(shared?.runs)&&shared.runs.length<=100&&shared.runs.some(r=>r?.name===run)}catch{return false}
}
export function createAssignmentPlanHandler(resolve=currentAccount){
 return async function assignmentPlan(req,env){
  const url=new URL(req.url),blueprint=url.pathname==='/api/assignment-blueprint',write=req.method==='POST';
  if(!['/api/assignment-plan','/api/assignment-blueprint'].includes(url.pathname))return err(404,'Not found');
  if(!env.WORKFLOW_ORIGIN||url.origin!==env.WORKFLOW_ORIGIN||req.headers.has('origin')&&req.headers.get('origin')!==url.origin)return err(403,'Access denied');
  if(!['GET','POST'].includes(req.method)||blueprint&&!write)return err(405,'Method not allowed');
  if(write&&req.headers.get('origin')!==url.origin)return err(403,'Access denied');
  if(url.hash)return err(400,'Invalid request');
  const parameter=blueprint?'format':'run',input=url.searchParams.get(parameter);
  if(url.searchParams.getAll(parameter).length!==1||[...url.searchParams.keys()].some(x=>x!==parameter)||(blueprint?!formats.has(input):!scopeId(input)))return err(400,'Invalid request');
  const run=blueprint?'draft-'+input:input;
  if(!blueprint&&run.startsWith('draft-')&&!/^draft-current-(short-v7|video-v8-topic|video-v8-reference|clip-v9)$/.test(run))return err(404,'Plan unavailable');
  let account;try{account=await resolve(req,env)}catch{return err(503,'Assignment planning unavailable')}
  if(!account)return err(401,'Sign in required');
  if(!approved(account,write))return err(403,'Assignment access denied');
  let body=null;
  if(write){
   if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return err(400,'Invalid request');
   try{body=await limitedJson(req,2048)}catch{return err(400,'Invalid request')}
   if(!body||typeof body!=='object'||Array.isArray(body)||body.confirmed!==true)return err(400,'Invalid request');
   if(blueprint){if(Object.keys(body).join(',')!=='confirmed')return err(400,'Invalid draft request');body={}}
   else if(!choiceKeys(body)||!assignmentId(body.assignment_id)||!(body.agent_id===null||agentId(body.agent_id))||!validRev(body.expected_plan_revision)||!validRev(body.expected_source_revision))return err(400,'Invalid selection request')
  }
  const secret=env.ORCHESTRATION_PORTAL_AUTH_SECRET,service=env.ORCHESTRATION_SERVICE,configuredOrigin=env.ORCHESTRATION_ORIGIN;
  let origin;try{origin=new URL(configuredOrigin);if(origin.protocol!=='https:'||origin.origin!==configuredOrigin||origin.username||origin.password||origin.search||origin.hash)throw Error('origin')}catch{return err(503,'Assignment planning unavailable')}
  if(typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret)||!service||typeof service.fetch!=='function')return err(503,'Assignment planning unavailable');
  const recheck=async()=>sameAccount(account,await resolve(req,env),write);
  try{
   // The named Console binding's exact native v5 source already checks the
   // complete saved observation, active lifecycle and current run/revision.
   // Do not fetch the entire shared-run dashboard twice for a scoped plan.
   // Missing/invalid source still fails closed; legacy retains listing auth.
   let source;try{source=blueprint?null:(await liveReview(env,run)).source}catch{
    if(!await authorizedRun(env,run))return err(404,'Plan unavailable for this run');
    return err(503,'Assignment planning unavailable')
   }
   if(source&&source.run_id!==run)return err(503,'Assignment source unavailable');
   if(!source&&!blueprint&&!draftId(run))return await authorizedRun(env,run)?err(503,'Canonical assignment source unavailable'):err(404,'Plan unavailable for this run');
   if(!source&&!await authorizedRun(env,run))return err(404,'Plan unavailable for this run');
   if(write&&!blueprint&&(!!source!==Object.hasOwn(body,'expected_source_review')))return err(400,'Invalid source review');
   const accountId='portal-'+account.id,subject='portal-account-'+account.id,role=account.access==='full'?'planner':'viewer';
   const bearer=await sign(secret,run,accountId,subject,role,Math.floor(Date.now()/1000));
   if(!await recheck())return err(403,'Access denied');
   const method=source?'POST':req.method,path=blueprint?'/v1/blueprints/'+input:'/v1/runs/'+encodeURIComponent(run)+(source?'/display-plan':'/plan');
   const payload=source?{source,choice:write?body:null}:body;
   const upstream=await service.fetch(new Request(new URL(path,origin),{method,redirect:'error',headers:{authorization:'Bearer '+bearer,...(method==='POST'?{'content-type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(payload)}:{})}));
   if(!await recheck())return err(403,'Access denied');
   if(!upstream.ok){const allowed=[400,403,404,409,503].includes(upstream.status)?upstream.status:503;return err(allowed,allowed===409?'Plan changed. Refresh and review.':allowed===404?'Plan unavailable.':'Assignment planning unavailable')}
   const projected=safeProjection(await limitedJson(upstream),run);
   const draftMeta={'draft-current-short-v7':[7,null],'draft-current-video-v8-topic':[8,'topic'],'draft-current-video-v8-reference':[8,'reference'],'draft-current-clip-v9':[9,null]}[run],expected=source?[source.workflow_version,source.workflow_route??null]:draftMeta;
  if(!expected||projected.workflow_version!==expected[0]||(projected.workflow_route??null)!==expected[1])return err(503,'Assignment source unavailable');
   if(source&&!reviewToken(projected.source_review))return err(503,'Assignment source unavailable');
   if(!await recheck())return err(403,'Access denied');
   let ready=null;
   if(source){
    let latest;try{const review=await liveReview(env,run);latest=review.source;ready=review.manual_available}catch{
     if(!await authorizedRun(env,run))return err(403,'Access denied');
     return err(503,'Assignment planning unavailable')
    }
    if(!sameLiveSource(source,latest))return err(409,'Plan source changed. Refresh and review.');
   }else if(!await authorizedRun(env,run))return err(403,'Access denied');
   let manual_available=false;if(source&&account.access==='full'){if(ready!==null)manual_available=ready===true;else if(typeof env.CONSOLE_SHARED?.manualAssignmentStatus==='function'){try{manual_available=(await env.CONSOLE_SHARED.manualAssignmentStatus())?.available===true}catch{}}}
   if(!await recheck())return err(403,'Access denied');
   return status(200,{...projected,...(source?{manual_available}:{})});
  }catch{return err(503,'Assignment planning unavailable')}
 }
}
export const assignmentPlan=createAssignmentPlanHandler();

export async function portalManualAssignment(req,env){
 const u=new URL(req.url),run=u.searchParams.get('run');
 if(req.method!=='POST'||u.origin!==env.WORKFLOW_ORIGIN||req.headers.get('origin')!==u.origin||!scopeId(run)||draftId(run)||u.searchParams.getAll('run').length!==1||[...u.searchParams.keys()].some(k=>k!=='run')||req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return err(400,'Invalid manual assignment');
 let body;try{body=await limitedJson(req,2048)}catch{return err(400,'Invalid manual assignment')}
 const batch=Array.isArray(body?.changes),shape=body&&Object.keys(body).sort().join(',');
 const choices=batch?body.changes:[{assignment_id:body?.assignment_id,agent_id:body?.agent_id}];
 if(!body||shape!==(batch?'changes,confirmed,expected_source_review,expected_source_revision':'agent_id,assignment_id,confirmed,expected_source_review,expected_source_revision')||body.confirmed!==true||!validRev(body.expected_source_revision)||!reviewToken(body.expected_source_review)||choices.length<1||choices.length>12||new Set(choices.map(c=>c?.assignment_id)).size!==choices.length||!choices.every(c=>c&&Object.keys(c).sort().join(',')==='agent_id,assignment_id'&&assignmentId(c.assignment_id)&&(c.agent_id===null||agentId(c.agent_id))))return err(400,'Invalid manual assignment');
 try{
  const account=await currentAccount(req,env),cookie=readCookie(req);
  if(!account||!cookie)return err(401,'Sign in required');if(!approved(account,true))return err(403,'Access denied');
  const recheck=async()=>sameAccount(account,await currentAccount(req,env),true);
  if(!await authorizedRun(env,run)||!await recheck())return err(403,'Access denied');
  if(typeof env.CONSOLE_SHARED?.publishManualAssignment!=='function')return err(503,'Manual assignment unavailable');
  // Private service rechecks exact current account and session in its own
  // trusted binding immediately before the one guarded canonical Git write.
  const r=await env.CONSOLE_SHARED.publishManualAssignment(run,body,{id:account.id,revision:account.revision,sessionHash:sessionHash(env,cookie)});
  if(!await recheck())return err(403,'Access denied');
  if(!r||![200,400,403,409,503].includes(r.status))return err(503,'Manual assignment unavailable');
  if(r.status!==200)return err(r.status,r.status===409?'Exact source changed. Refresh and review.':r.status===403?'Access denied.':r.status===400?'Invalid manual assignment.':'Manual assignment unavailable or outcome unconfirmed. Refresh before another attempt.');
  const j=r.body;
  if(!j||j.ok!==true||!['committed','unchanged'].includes(j.publication)||(batch?(!Array.isArray(j.changes)||j.changes.length!==choices.length||!choices.every((c,i)=>j.changes[i]?.assignment_id===c.assignment_id&&j.changes[i]?.canonical_agent===c.agent_id)):j.assignment_id!==body.assignment_id||j.canonical_agent!==body.agent_id)||!/^([a-f0-9]{40})$/.test(j.source_head||'')||j.execution_authorized!==false||j.source_revision!==body.expected_source_revision+(j.publication==='committed'?1:0))return err(503,'Manual assignment outcome unconfirmed');
  return status(200,{ok:true,publication:j.publication,...(batch?{changes:choices.map(c=>({assignment_id:c.assignment_id,canonical_agent:c.agent_id}))}:{assignment_id:j.assignment_id,canonical_agent:j.canonical_agent}),source_head:j.source_head,source_revision:j.source_revision,execution_authorized:false})
 }catch{return err(503,'Manual assignment unavailable or outcome unconfirmed. Refresh before another attempt.')}
}
