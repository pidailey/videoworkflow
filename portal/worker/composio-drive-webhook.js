const ENCODER=new TextEncoder(), MAX_BODY=256*1024, MAX_SKEW=300, RETENTION=86400, MAX_ATTEMPTS=5, LEASE=600;
export const EVENT='composio.connected_account.activated';
export const HOOK_PATH='/hooks/composio-drive';
export const HOOK_URL='https://workflow.pidailey.workers.dev'+HOOK_PATH;
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const prefixed=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]{1,180}$').test(v);
const epoch=ms=>Math.floor(ms/1000);
const ok=()=>new Response(null,{status:204,headers:{'cache-control':'no-store'}});
const reject=status=>new Response(null,{status,headers:{'cache-control':'no-store'}});
const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',ENCODER.encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
const decode=s=>{if(!/^[A-Za-z0-9+/]{43}=$/.test(s))return null;try{return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}catch{return null}};
async function boundedBody(req){
 const declared=req.headers.get('content-length');if(declared!==null&&(!/^\d{1,9}$/.test(declared)||Number(declared)>MAX_BODY))return null;
 const reader=req.body?.getReader();if(!reader)return null;
 let size=0;const chunks=[];
 while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BODY){try{await reader.cancel()}catch{}return null}chunks.push(value)}
 const all=new Uint8Array(size);let offset=0;for(const c of chunks){all.set(c,offset);offset+=c.byteLength}return all;
}
export function configuredWebhook(config){return object(config)&&prefixed(config.projectId,'pr')&&prefixed(config.authConfig,'ac')&&typeof config.userId==='string'&&config.userId.length>0&&config.userId.length<=200&&typeof config.secret==='string'&&config.secret.length>=16&&config.secret.length<=2048}
export async function projectActivation(req,config,ms=Date.now()){
 if(new URL(req.url).origin!==new URL(HOOK_URL).origin||new URL(req.url).pathname!==HOOK_PATH||new URL(req.url).search||req.method!=='POST')return {status:404};
 if(!configuredWebhook(config))return {status:503};
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return {status:400};
 const id=req.headers.get('webhook-id'),timestamp=req.headers.get('webhook-timestamp'),signature=req.headers.get('webhook-signature'),version=req.headers.get('x-composio-webhook-version');
 if(!prefixed(id,'msg')||typeof timestamp!=='string'||!/^\d{1,12}$/.test(timestamp)||!Number.isSafeInteger(+timestamp)||Math.abs(epoch(ms)-Number(timestamp))>MAX_SKEW||version!=='V3'||typeof signature!=='string'||signature.length>512)return {status:403};
 // Composio documents one `v1,<base64>` signature over exact UTF-8 body.
 const match=/^v1,([A-Za-z0-9+/]{43}=)$/.exec(signature),sig=match&&decode(match[1]);if(!sig)return {status:403};
 let body;try{body=await boundedBody(req)}catch{return {status:400}}if(!body)return {status:413};
 const prefix=ENCODER.encode(id+'.'+timestamp+'.'),signed=new Uint8Array(prefix.length+body.length);signed.set(prefix);signed.set(body,prefix.length);
 try{const key=await crypto.subtle.importKey('raw',ENCODER.encode(config.secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);if(!await crypto.subtle.verify('HMAC',key,sig,signed))return {status:403}}catch{return {status:403}}
 let event;try{event=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body))}catch{return {status:400}}
 // Never retain/echo event.state, event.data.data, event.data.params, headers or credentials.
 if(!object(event)||event.id!==id||!object(event.metadata)||event.metadata.project_id!==config.projectId)return {status:403};
 if(event.type!==EVENT)return {status:204}; // deliberately unrelated signed event
 const created=Date.parse(event.timestamp);if(typeof event.timestamp!=='string'||!Number.isFinite(created)||created>ms+MAX_SKEW*1000||created<ms-RETENTION*1000)return {status:400};
 const d=event.data;if(!object(d)||!object(d.toolkit)||!object(d.auth_config)||!prefixed(d.id,'ca'))return {status:400};
 if(d.toolkit.slug!=='googledrive'||d.auth_config.id!==config.authConfig||d.status!=='ACTIVE'||d.is_disabled!==false||d.auth_config.is_disabled!==false||(Object.hasOwn(d,'user_id')&&d.user_id!==config.userId)||[d.account_type,d.experimental?.account_type].some(x=>x!==undefined&&String(x).toUpperCase()!=='PRIVATE'))return {status:204};
 return {status:202,receipt:await digest('workflow-drive-webhook:v1:'+config.projectId+':'+id),target:await digest('workflow-drive-connection:v1:'+d.id)};
}
export async function receiveDriveActivation(req,env,ctx,{config,kick,markVerified,bindingHash,clock=Date.now}){
 const result=await projectActivation(req,config,clock());if(result.status!==202)return result.status===204?ok():reject(result.status);
 if(typeof bindingHash!=='string'||!/^[a-f0-9]{64}$/.test(bindingHash))return reject(503);
 // Durable receipt before responding; only opaque hashes and timing retained.
 let row,due=false;const t=epoch(clock());try{row=await env.WORKFLOW_DB.prepare("INSERT OR IGNORE INTO workflow_drive_wakes(id,target,binding_hash,created,next_attempt,status) SELECT ?,?,?,?,?,'pending' WHERE (SELECT COUNT(*) FROM workflow_drive_wakes WHERE status IN ('pending','working'))<200").bind(result.receipt,result.target,bindingHash,t,t).run();if(row.meta?.changes!==1){const prior=await env.WORKFLOW_DB.prepare('SELECT target,binding_hash,status,attempts,created,next_attempt,lease_until FROM workflow_drive_wakes WHERE id=?').bind(result.receipt).first();if(prior?.target!==result.target||prior?.binding_hash!==bindingHash)return reject(503);due=prior.attempts<MAX_ATTEMPTS&&prior.created>t-RETENTION&&(prior.status==='pending'&&prior.next_attempt<=t||prior.status==='working'&&prior.lease_until<=t)}if(typeof markVerified==='function'&&!await markVerified(result.receipt))return reject(503)}catch{return reject(503)}
 // The caller passes the same leased reconcile function used by cron. Never
 // fall back to awaiting provider work in the three-second HTTP acknowledgement.
 if((row.meta?.changes===1||due)&&typeof ctx?.waitUntil==='function'&&typeof kick==='function'){try{ctx.waitUntil(Promise.resolve().then(()=>kick(result.receipt)).catch(()=>{}))}catch{}}
 return ok();
}
const leaseToken=()=>crypto.randomUUID().replaceAll('-','');
export async function drainDriveWake(db,reconcile,clock=Date.now,receipt=null,bindingHash){
 if(typeof bindingHash!=='string'||!/^[a-f0-9]{64}$/.test(bindingHash))return {status:'blocked'};
 // Portal queue claims one receipt; private Console RPC acquires the shared sync lease.
 const t=epoch(clock()),lease=leaseToken();
  await db.prepare("UPDATE workflow_drive_wakes SET status=CASE WHEN attempts>=? OR created<=? THEN 'failed' ELSE 'pending' END,lease=NULL,lease_until=0,next_attempt=? WHERE status='working' AND lease_until<=? AND binding_hash=?").bind(MAX_ATTEMPTS,t-RETENTION,t,t,bindingHash).run();
  const row=await db.prepare("UPDATE workflow_drive_wakes SET status='working',attempts=attempts+1,lease=?,lease_until=? WHERE id=(SELECT id FROM workflow_drive_wakes WHERE status='pending' AND binding_hash=? AND attempts<? AND created>? AND next_attempt<=? AND (? IS NULL OR id=?) ORDER BY created,id LIMIT 1) AND status='pending' RETURNING id,target,attempts,created").bind(lease,t+LEASE,bindingHash,MAX_ATTEMPTS,t-RETENTION,t,receipt,receipt).first();
  if(!row)return {status:'idle'};
  let done=false;try{done=await reconcile(row.target)===true}catch{}
  const end=epoch(clock()),status=done?'done':row.attempts>=MAX_ATTEMPTS||row.created<=end-RETENTION?'failed':'pending';
  await db.prepare("UPDATE workflow_drive_wakes SET status=?,lease=NULL,lease_until=0,next_attempt=? WHERE id=? AND status='working' AND lease=?").bind(status,status==='pending'?end+Math.min(120*2**(row.attempts-1),1800):end,row.id,lease).run();return {status};
}
export async function pruneDriveWakes(db,clock=Date.now){const t=epoch(clock());await db.prepare("DELETE FROM workflow_drive_wakes WHERE id IN (SELECT id FROM workflow_drive_wakes WHERE created<=? AND (status IN ('done','failed','pending') OR lease_until<=?) LIMIT 200)").bind(t-RETENTION,t).run()}
export const connectionDigest=ca=>digest('workflow-drive-connection:v1:'+ca);
