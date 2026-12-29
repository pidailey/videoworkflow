import {currentAccount,readCookie,sessionHash,portalReady,json} from './auth.js';
import {validAvatar,storedBytes} from './profile-image.js';
const imageHeaders=mime=>({'content-type':mime,'cache-control':'private, no-store','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"sandbox; default-src 'none'",'x-frame-options':'DENY'});
const reply=(status,error)=>json({error},status,{'cache-control':'private, no-store','cross-origin-resource-policy':'same-origin'});
const allowed=a=>a?.status==='approved'&&['full','read_only'].includes(a.access);
export async function portalCreatorAvatar(req,env){
 try{
  const u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==env.WORKFLOW_ORIGIN||u.hash||req.headers.has('origin')&&req.headers.get('origin')!==u.origin)return reply(404,'No creator photo.');
  const m=/^\/api\/run-creator\/([a-z0-9][a-z0-9-]{0,63})\/([A-Za-z0-9][A-Za-z0-9_-]{0,99})\/([a-f0-9]{32})\/avatar$/.exec(u.pathname);
  if(!m||m.slice(1,3).some(x=>['constructor','prototype','__proto__'].includes(x))||!/^\?v=[1-9][0-9]{0,15}$/.test(u.search)||!Number.isSafeInteger(Number(u.search.slice(3))))return reply(404,'No creator photo.');
  if(m[1]==='video'?m[2].startsWith('draft-'):!(/^[a-z0-9][a-z0-9-]{0,63}$/).test(m[2]))return reply(404,'No creator photo.');
  if(!portalReady(env))return reply(503,'Creator photo unavailable.');
  const a=await currentAccount(req,env),cookie=readCookie(req);
  if(!a||!cookie)return reply(401,'Sign in required.');
  if(!allowed(a))return reply(403,'Access denied.');
  if(typeof env.CONSOLE_SHARED?.creatorAvatar!=='function')return reply(503,'Creator photo unavailable.');
  const r=await env.CONSOLE_SHARED.creatorAvatar(u.pathname,u.search,{id:a.id,revision:a.revision,sessionHash:sessionHash(env,cookie)});
  const b=await currentAccount(req,env);
  if(!allowed(b)||b.id!==a.id||b.revision!==a.revision||b.access!==a.access)return reply(403,'Access denied.');
  if(r?.status!==200)return r?.status===404?reply(404,'No creator photo.'):r?.status===403?reply(403,'Access denied.'):reply(503,'Creator photo unavailable.');
  const bytes=storedBytes(r.bytes);if(!bytes||!validAvatar(r.mime,bytes))return reply(503,'Creator photo unavailable.');
  return new Response(bytes,{headers:imageHeaders(r.mime)})
 }catch{return reply(503,'Creator photo unavailable.')}
}
