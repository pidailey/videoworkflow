import {currentAccount,readCookie,sessionHash,json} from './auth.js';
import {auditActor,portalUserAdmin,workflowOwnerEmail} from './portal-user-admin.js';
async function requestBody(req){
 if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||Number(req.headers.get('content-length')||0)>1024)return null;
 const reader=req.body?.getReader();if(!reader)return null;
 let size=0,parts=[];for(;;){const {done,value}=await reader.read();if(done)break;if((size+=value.byteLength)>1024){await reader.cancel();return null}parts.push(value)}
 try{const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{return null}
}
export async function accountAdmin(req,env){
 const u=new URL(req.url);if(u.origin!==env.WORKFLOW_ORIGIN||u.hash)return json({error:'Not found'},404);
 if(req.headers.get('origin')&&req.headers.get('origin')!==u.origin||req.method==='POST'&&req.headers.get('origin')!==u.origin)return json({error:'Forbidden'},403);
 const a=await currentAccount(req,env);if(!a)return json({error:'Sign in required'},401);
 const ownerEmail=workflowOwnerEmail(env);
 if(!ownerEmail||a.email!==ownerEmail||a.status!=='approved'||a.access!=='full')return json({error:'Workflow owner approval authority required'},403);
 const t=readCookie(req);if(!t)return json({error:'Sign in required'},401);
 const current=async()=>{const b=await currentAccount(req,env);return !!b&&b.id===a.id&&workflowOwnerEmail(env)===ownerEmail&&b.email===ownerEmail&&b.owner_ref===a.owner_ref&&b.status==='approved'&&b.access==='full'&&b.revision===a.revision};
 return portalUserAdmin(req,env.WORKFLOW_DB,{current,ownerEmail,selfId:a.id,audit:await auditActor('portal',a.id),atomic:{
  sql:"EXISTS(SELECT 1 FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>unixepoch() AND a.id=? AND a.email=? AND a.owner_ref=? AND a.status='approved' AND a.access='full' AND a.revision=?)",
  params:[sessionHash(env,t),a.id,ownerEmail,a.owner_ref,a.revision]
 }},req.method==='POST'?await requestBody(req):null);
}
