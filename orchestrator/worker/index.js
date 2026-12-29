import {verifyToken,secretReady,safeRun} from './auth.js';
import {MODE,QueueError,retiredDraft,ingestSnapshot,claimJob,heartbeat,completeJob,failJob,getRun} from './queue.js';
import {getPlan,savePlanChoice,getSelectionReceipts} from './planner.js';
import {buildBlueprint,validBlueprintHead} from './blueprint.js';
import {displayPlan} from './display-plan.js';
import {artifactRoute,handleArtifactRoute} from './artifact-routes.js';

const headers={'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':"default-src 'none'"};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers});
const unavailable=()=>json({ok:false,error:'shadow_orchestration_unavailable'},503);
const fail=(error,status)=>json({ok:false,error},status);
const clock=()=>Math.floor(Date.now()/1000);
const validOrigin=o=>typeof o==='string'&&/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/.test(o);
const maxBody=65536;
async function body(req){
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')||Number(req.headers.get('content-length')||0)>maxBody)throw new QueueError(400,'invalid_request');
 const stream=req.body?.getReader();if(!stream)throw new QueueError(400,'invalid_request');
 let size=0,parts=[];
 while(true){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;if(size>maxBody){await stream.cancel();throw new QueueError(413,'request_too_large')}parts.push(value)}
 try{const bytes=new Uint8Array(size);let i=0;for(const p of parts){bytes.set(p,i);i+=p.byteLength}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{throw new QueueError(400,'invalid_request')}
}
export function createWorker({time=clock}={}){
 return {async fetch(req,env){
  // No environment setting enables production. This service has no dispatch,
  // Git write, provider execution, publication or approval-granting code.
  if(env.ORCHESTRATION_MODE!==MODE||!env.ORCHESTRATION_DB||!validOrigin(env.ORCHESTRATION_ORIGIN)||!secretReady(env.ORCHESTRATION_AUTH_SECRET))return unavailable();
  const u=new URL(req.url),method=req.method;
  if(u.origin!==env.ORCHESTRATION_ORIGIN||u.search||u.hash)return fail('not_found',404);
  // No browser credentials/session cookies or public portal grants are accepted.
  if(req.headers.has('cookie'))return fail('forbidden',403);
  const origin=req.headers.get('origin');if(origin!==null&&origin!==env.ORCHESTRATION_ORIGIN)return fail('forbidden',403);
  const t=time();const actor=await verifyToken(req,env.ORCHESTRATION_AUTH_SECRET,t,env.ORCHESTRATION_PORTAL_AUTH_SECRET);
  if(!actor)return fail('authentication_required',401);
  const db=env.ORCHESTRATION_DB,p=u.pathname;
  try{
   if(method==='GET'&&p==='/v1/readiness')return json({ok:true,mode:MODE,production_execution:false});
   if(artifactRoute(p))return await handleArtifactRoute(req,env,actor,time);
   if(method==='POST'&&p==='/v1/runs/snapshot')return json(await ingestSnapshot(db,actor,await body(req),t));
   const draft=/^\/v1\/blueprints\/current-(short-v7|video-v8-topic|video-v8-reference|clip-v9)$/.exec(p);
   if(method==='POST'&&draft){
    const format=draft[1],run='draft-current-'+format,v=await body(req);
    if(!['owner','planner'].includes(actor.role)||actor.run_id!==run)return fail('forbidden',403);
    if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length)return fail('invalid_request',400);
    // Only server-generated, all-unassigned graph metadata enters this reserved
    // account-scoped namespace. No real run or provider job is created.
    const head=env.FORMATS_BLUEPRINT_SOURCE_HEAD;
    if(!validBlueprintHead(head))return unavailable();
    const snapshot=await buildBlueprint(format,head,t,{sourceHead:head});
    await ingestSnapshot(db,{...actor,role:'coordinator'},snapshot,t,{blueprint:true});
    return json(await getPlan(db,actor,run,t))
   }
   const display=/^\/v1\/runs\/([A-Za-z0-9_-]{1,100})\/display-plan$/.exec(p);
   if(method==='POST'&&display)return json(await displayPlan(db,actor,display[1],await body(req),t));
   if(method==='POST'&&p==='/v1/jobs/claim')return json(await claimJob(db,actor,await body(req),t));
   let m=/^\/v1\/runs\/([A-Za-z0-9_-]{1,100})(\/plan|\/selection-receipts)?$/.exec(p);
   if(m&&safeRun(m[1])){
    if(retiredDraft(m[1]))return fail('not_found',404);
    if(m[2]==='/selection-receipts'&&method==='GET')return json(await getSelectionReceipts(db,actor,m[1],t,env.ORCHESTRATION_AUTH_SECRET));
    if(m[2]==='/plan'&&method==='GET')return json(await getPlan(db,actor,m[1],t));
    if(m[2]==='/plan'&&method==='POST')return json(await savePlanChoice(db,actor,m[1],await body(req),t));
    if(!m[2]&&method==='GET')return json(await getRun(db,actor,m[1],t));
   }
   m=/^\/v1\/jobs\/([0-9a-f]{32})\/(heartbeat|complete|fail)$/.exec(p);
   if(method==='POST'&&m){
    const v=await body(req),fn={heartbeat,complete:completeJob,fail:failJob}[m[2]];
    return json(await fn(db,actor,m[1],v,t))
   }
   return fail('not_found',404)
  }catch(e){if(e instanceof QueueError)return fail(e.code,e.status);return unavailable()}
 }}
}
export default createWorker();
