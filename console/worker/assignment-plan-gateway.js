// Same-origin Console three-role private plan bridge. No public fallback.
import {fixedStepAgent,workflowGraph} from './creative-projection.js';
import {MONITOR_SESSION_FROM,MONITOR_SESSION_WHERE,monitorSessionBindings,driveRosterBounds} from './monitor.js';
import {readLivePlanSource,sameLiveSource} from './live-plan-source.js';
import {canonicalManualAssign,manualAssignmentAvailable} from './canonical-manual-assignment.js';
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
const hashHex=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
export async function planPrincipal(env,actor){
 if(actor?.scope==='owner'&&actor.role==='full'&&actor.profile===null){
  if(!scopeId(env.ORCHESTRATION_OWNER_ACCOUNT_ID))return null;
  const account='console-master-'+await hashHex(env.ORCHESTRATION_OWNER_ACCOUNT_ID);return {account,role:'planner'}
 }
 if(actor?.scope!=='drive'||!['full','read_only'].includes(actor.role)||!env.DB||typeof actor.profile!=='string'||!/^googledrive_[A-Za-z0-9_-]{1,128}$/.test(actor.profile))return null;
 const row=await env.DB.prepare("SELECT s.profile,s.email,s.key_created AS keyCreated,m.updated AS roleUpdated,COALESCE(m.mode,'none') AS role "+MONITOR_SESSION_FROM+' '+MONITOR_SESSION_WHERE).bind(...monitorSessionBindings(actor.id,driveRosterBounds())).first();
 if(!row||row.profile!==actor.profile||row.role!==actor.role||row.keyCreated!==actor.keyCreated||row.roleUpdated!==actor.roleUpdated||typeof row.email!=='string'||row.email.length>250||row.email!==row.email.toLowerCase()||!row.email.includes('@'))return null;
 const account='console-drive-'+await hashHex(row.profile+'\0'+row.email);return {account,role:actor.role==='full'?'planner':'viewer'}
}
async function sign(secret,run,principal,time){
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(secret.match(/../g),x=>parseInt(x,16)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const raw=b64url(enc.encode(JSON.stringify({account_id:principal.account,aud:'pidailey-orchestration-shadow-v1',sub:principal.account,role:principal.role,run_id:run,iat:time,exp:time+90})));
 return raw+'.'+b64url(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(raw))));
}
async function limitedJson(response){
 const reader=response.body?.getReader();if(!reader)throw Error('empty response');let size=0,parts=[];try{while(true){let {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>BOUNDS)throw Error('response too large');parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 const bytes=new Uint8Array(size);let at=0;for(let p of parts){bytes.set(p,at);at+=p.byteLength}return JSON.parse(dec.decode(bytes))
}
function safeProjection(j,run){
 if(!j||j.ok!==true||j.mode!=='shadow'||j.run_id!==run||!validRev(j.plan_revision)||!validRev(j.source_revision)||typeof j.fresh!=='boolean'||j.fresh&&!/^[a-f0-9]{40}$/.test(j.source_head||'')||!Array.isArray(j.layers)||j.layers.length>64)throw Error('invalid plan');
 if(![7,8,9].includes(j.workflow_version)||j.workflow_version===8&&!['topic','reference'].includes(j.workflow_route)||j.workflow_version!==8&&j.workflow_route!==undefined)throw Error('invalid plan version');
 const fixed=j.workflow_version>=7,draft=run.startsWith('draft-'),roster=new Set(['Gemini','ChatGPT','Claude','Muse']),v=j.workflow_version,route=j.workflow_route,fmt=v===7?'short':v===8?'video':'clip',graph=fixed?workflowGraph(fmt,v,route):[];
 const seen=new Set(),layers=j.layers.map(l=>{
  if(!l||!scopeId(l.layer_id)||!Array.isArray(l.assignments)||l.assignments.length>64)throw Error('invalid layer');
  const assignments=l.assignments.map(a=>{
   if(!a||!assignmentId(a.assignment_id)||seen.has(a.assignment_id)||!assignmentId(a.step_id)||!(a.effective_agent===null||agentId(a.effective_agent))||!(a.planned_agent===null||agentId(a.planned_agent))||!['pending','claimed','blocked','done','skipped','failed','cancelled'].includes(a.state)||!Array.isArray(a.deps)||a.deps.length>64||!a.deps.every(assignmentId)||!(a.selection_revision===null||Number.isSafeInteger(a.selection_revision)&&a.selection_revision>=0)||!['unassigned','planned','authorized','needs_review'].includes(a.selection_state)||typeof a.requires_canonical_review!=='boolean'||!Array.isArray(a.eligible_agents)||a.eligible_agents.length>32)throw Error('invalid assignment');
   if(fixed&&(!fixedStepAgent(v,a.step_id,route)||a.required_agent!==fixedStepAgent(v,a.step_id,route)||JSON.stringify(a.deps)!==JSON.stringify(graph.find(x=>x.id===a.step_id)?.deps)||a.assignment_id!==a.step_id||[a.effective_agent,a.canonical_agent,a.planned_agent].some(x=>x!==null&&(draft?x!==a.required_agent:!roster.has(x)))||a.eligible_agents.some(x=>draft?x?.agent_id!==a.required_agent:!roster.has(x?.agent_id))||new Set(a.eligible_agents.map(x=>x?.agent_id)).size!==a.eligible_agents.length))throw Error('invalid Short assignment');
   seen.add(a.assignment_id);return {assignment_id:a.assignment_id,step_id:a.step_id,effective_agent:a.effective_agent,canonical_agent:agentId(a.canonical_agent)?a.canonical_agent:null,...(fixed?{required_agent:a.required_agent}:{}),planned_agent:a.planned_agent,state:a.state,shadow_state:['queued','leased','retry_wait','shadow_done','dead','superseded'].includes(a.shadow_state)?a.shadow_state:null,deps:a.deps,selection_revision:a.selection_revision,selection_state:a.selection_state,requires_canonical_review:a.requires_canonical_review,eligible_agents:a.eligible_agents.map(x=>{
    if(!x||!agentId(x.agent_id)||!['verified','unknown','unavailable'].includes(x.availability)||!['verified','unknown','incompatible'].includes(x.capability_status)||typeof x.selectable!=='boolean')throw Error('invalid agent');
    return {agent_id:x.agent_id,availability:x.availability,capability_status:x.capability_status,selectable:x.selectable}
   })}
  });return {layer_id:l.layer_id,assignments};
 });
 if(fixed&&(seen.size!==graph.length||graph.some(x=>!seen.has(x.id))))throw Error('invalid Short plan graph');
 if(seen.size>128)throw Error('too many assignments');
 return {ok:true,mode:'shadow',run_id:run,...(fixed?{workflow_version:v,...(v===8?{workflow_route:route}:{})}:{}),plan_revision:j.plan_revision,source_revision:j.source_revision,source_head:typeof j.source_head==='string'&&/^[a-f0-9]{40}$/.test(j.source_head)?j.source_head:null,...(reviewToken(j.source_review)?{source_review:j.source_review}:{}),fresh:j.fresh,layers}
}
export async function assignmentPlanGateway(req,env,actor,body,recheck){
 const url=new URL(req.url),blueprint=url.pathname==='/api/assignment-blueprint',parameter=blueprint?'format':'run',input=url.searchParams.get(parameter),run=blueprint?'draft-'+input:input;
 if(!actor||!['owner','drive'].includes(actor.scope)||!['full','read_only'].includes(actor.role)||req.method==='POST'&&actor.role!=='full'||typeof recheck!=='function'||!await recheck())return err(403,'Access denied');
 if(!['GET','POST'].includes(req.method)||blueprint&&req.method!=='POST')return err(405,'Method not allowed');
 if(!blueprint&&run.startsWith('draft-')&&!/^draft-current-(short-v7|video-v8-topic|video-v8-reference|clip-v9)$/.test(run))return err(404,'Plan unavailable');
 if((blueprint?!['current-short-v7','current-video-v8-topic','current-video-v8-reference','current-clip-v9'].includes(input):!scopeId(run))||url.searchParams.getAll(parameter).length!==1||[...url.searchParams.keys()].some(k=>k!==parameter))return err(400,'Invalid run');
 if(req.method==='POST'&&(req.headers.get('origin')!==url.origin||!body||typeof body!=='object'||Array.isArray(body)||body.confirmed!==true||(blueprint?Object.keys(body).join(',')!=='confirmed':!choiceKeys(body)||!assignmentId(body.assignment_id)||!(body.agent_id===null||agentId(body.agent_id))||!validRev(body.expected_plan_revision)||!validRev(body.expected_source_revision))))return err(400,'Invalid selection request');
 const secret=env.ORCHESTRATION_AUTH_SECRET,service=env.ORCHESTRATION_SERVICE,configuredOrigin=env.ORCHESTRATION_ORIGIN;
 let origin;try{origin=new URL(configuredOrigin);if(origin.protocol!=='https:'||origin.origin!==configuredOrigin||origin.username||origin.password||origin.search||origin.hash)throw Error('origin')}catch{return err(503,'Assignment planning unavailable')}
 if(typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret)||!service||typeof service.fetch!=='function')return err(503,'Assignment planning unavailable');
 try{
  // After the initial role check, identity resolution and independent
  // read-only source observation can run together; the actor is rechecked
  // before the private service receives its scoped token.
  const [identity,observation]=await Promise.allSettled([planPrincipal(env,actor),blueprint||/^draft-current-(short-v7|video-v8-topic|video-v8-reference|clip-v9)$/.test(run)?null:readLivePlanSource(env.DB,run)]);
  if(identity.status==='rejected')throw identity.reason;
  const principal=identity.value;if(!principal)return err(actor.scope==='drive'?403:503,'Assignment planning unavailable');
  if(observation.status==='rejected')throw observation.reason;
  const source=observation.value;
  if(!blueprint&&!/^draft-current-(short-v7|video-v8-topic|video-v8-reference|clip-v9)$/.test(run)&&!source)return err(503,'Canonical assignment source unavailable');
  if(req.method==='POST'&&!blueprint&&(!!source!==Object.hasOwn(body,'expected_source_review')))return err(400,'Invalid source review');
  const jwt=await sign(secret,run,principal,Math.floor(Date.now()/1000));
  if(!await recheck())return err(403,'Access denied');
  const method=source?'POST':req.method,path=blueprint?'/v1/blueprints/'+input:'/v1/runs/'+encodeURIComponent(run)+(source?'/display-plan':'/plan');
  const payload=source?{source,choice:req.method==='POST'?body:null}:blueprint?{}:body;
  const upstream=await service.fetch(new Request(new URL(path,origin),{method,redirect:'error',headers:{authorization:'Bearer '+jwt,...(method==='POST'?{'content-type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(payload)}:{})}));
  if(!await recheck())return err(403,'Access denied');
  if(!upstream.ok){const allowed=[400,403,404,409,503].includes(upstream.status)?upstream.status:503;return err(allowed,allowed===409?'Plan changed. Refresh and review.':allowed===404?'Plan unavailable for this run.':'Assignment planning unavailable')}
  const projected=safeProjection(await limitedJson(upstream),run);
  const draftMeta={'draft-current-short-v7':[7,null],'draft-current-video-v8-topic':[8,'topic'],'draft-current-video-v8-reference':[8,'reference'],'draft-current-clip-v9':[9,null]}[run],expected=source?[source.workflow_version,source.workflow_route??null]:draftMeta;
  if(!expected||projected.workflow_version!==expected[0]||(projected.workflow_route??null)!==expected[1])return err(503,'Assignment source unavailable');
  if(source&&!reviewToken(projected.source_review))return err(503,'Assignment source unavailable');
  if(!await recheck())return err(403,'Access denied');
  if(source&&!sameLiveSource(source,await readLivePlanSource(env.DB,run)))return err(409,'Plan source changed. Refresh and review.');
  return status(200,{...projected,...(source?{manual_available:actor.role==='full'&&manualAssignmentAvailable(env)}:{})});
 }catch{return err(503,'Assignment planning unavailable')}
}

export async function consoleManualAssignment(req,env,actor,body,recheck){
 const u=new URL(req.url),run=u.searchParams.get('run');
 if(req.method!=='POST'||req.headers.get('origin')!==u.origin||!scopeId(run)||u.searchParams.getAll('run').length!==1||[...u.searchParams.keys()].some(k=>k!=='run'))return err(400,'Invalid manual assignment');
 if(!actor||actor.role!=='full'||!['owner','drive'].includes(actor.scope)||typeof recheck!=='function'||!await recheck())return err(403,'Access denied');
 const principal=await planPrincipal(env,actor);if(!principal||principal.role!=='planner')return err(403,'Access denied');
 return canonicalManualAssign(env,run,body,{accountId:principal.account,recheck})
}
