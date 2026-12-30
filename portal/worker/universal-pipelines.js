import {currentAccount,readCookie,sessionHash} from './auth.js';
const json=(x,s)=>Response.json(x,{status:s,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export async function portalPipelines(req,env){
 try{
  const u=new URL(req.url),write=req.method==='POST',handoff=u.pathname==='/api/run-handoff';if(handoff&&!write||!['GET','POST'].includes(req.method)||!env.WORKFLOW_ORIGIN||u.origin!==env.WORKFLOW_ORIGIN||u.search||u.hash||req.headers.has('origin')&&req.headers.get('origin')!==u.origin||write&&req.headers.get('origin')!==u.origin)return json({error:'Access denied.'},403);
  const a=await currentAccount(req,env),cookie=readCookie(req);
  if(!a||!cookie)return json({error:'Sign in required.'},401);
  if(a.status!=='approved'||!(write?a.access==='full':['full','read_only'].includes(a.access)))return json({error:'Access denied.'},403);
  let body=null;if(write){const contentType=req.headers.get('content-type');if(!(handoff?contentType?.split(';')[0].trim().toLowerCase()==='application/json':contentType?.startsWith('application/json')))return json({error:'Invalid request.'},400);const reader=req.body?.getReader();if(!reader)return json({error:'Invalid request.'},400);let n=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>(handoff?1400000:131072)){await reader.cancel();return json({error:'Request too large.'},413)}parts.push(value)}const all=new Uint8Array(n);let at=0;for(const p of parts){all.set(p,at);at+=p.length}try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all))}catch{return json({error:'Invalid request.'},400)}}
  const lifecycle=u.pathname==='/api/run-lifecycle',auth={id:a.id,revision:a.revision,sessionHash:sessionHash(env,cookie)};
  if(typeof env.CONSOLE_SHARED?.[handoff?'handoffRequest':lifecycle?'lifecycleRequest':'pipelineRequest']!=='function')return json({error:'Pipeline unavailable.'},503);
  const r=handoff?await env.CONSOLE_SHARED.handoffRequest(body,auth):lifecycle?await env.CONSOLE_SHARED.lifecycleRequest(req.method,body,auth):await env.CONSOLE_SHARED.pipelineRequest(u.pathname,req.method,body,auth);
  const b=await currentAccount(req,env);if(!b||b.id!==a.id||b.revision!==a.revision||b.status!==a.status||b.access!==a.access)return json({error:'Access denied.'},403);
  if(!r||!(handoff?[200,202,400,403,404,409,503]:[200,400,403,404,409,503]).includes(r.status)||!r.body||typeof r.body!=='object')return json({error:'Pipeline unavailable.'},503);
  return json(r.body,r.status)
 }catch{return json({error:'Pipeline unavailable or write outcome unconfirmed; refresh before retry.'},503)}
}
