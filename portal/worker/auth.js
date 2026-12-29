import {randomToken,randomSalt,sixDigitCode,validToken,safeEqual,secretReady,mac,hashPassword,normalizeEmail,validPassword} from './crypto.js';
import {mailReady,sendCode} from './mail.js';
const COOKIE='__Host-pidailey_workflow';
export const TTL=7*86400;
const CODE_TTL=600, SIGNUP_ATTEMPTS=10, LOGIN_ATTEMPTS=5;
const codeAttempts=purpose=>purpose==='signup'?SIGNUP_ATTEMPTS:LOGIN_ATTEMPTS;
const headers={'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
export const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{...headers,...extra}});
const invalid=()=>json({error:'The code is invalid or expired. Reload the page to request a new code.'},400);
const limited=()=>json({error:'Too many attempts. Try again later.'},429,{'retry-after':'600'});
const unavailable=()=>json({error:'Workflow authentication is temporarily unavailable.'},503);
const now=()=>Math.floor(Date.now()/1000);
export const cookie=(t,age=TTL)=>COOKIE+'='+t+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age;
export function readCookie(req){let list=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));if(list.length!==1)return null;const t=list[0].slice(COOKIE.length+1);return validToken(t)?t:null}
function validOrigin(req,env){return new URL(req.url).origin===env.WORKFLOW_ORIGIN&&req.headers.get('origin')===env.WORKFLOW_ORIGIN}
async function body(req,keys){
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')||Number(req.headers.get('content-length')||0)>4096)return null;
 const stream=req.body?.getReader();if(!stream)return null;let size=0,parts=[];
 while(true){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;if(size>4096){await stream.cancel();return null}parts.push(value)}
 try{const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));return data&&typeof data==='object'&&!Array.isArray(data)&&Object.keys(data).sort().join(',')===keys?data:null}catch{return null}
}
export async function limit(db,bucket,seconds,max,t){
 const window=Math.floor(t/seconds)*seconds;
 const r=await db.prepare('INSERT INTO portal_limits(bucket,window,count) VALUES(?,?,1) ON CONFLICT(bucket,window) DO UPDATE SET count=count+1 WHERE count<?').bind(bucket,window,max).run();return r.meta?.changes===1;
}
// All well-formed challenge tokens, including synthetic and expired tokens,
// share this opaque per-token guard. Anchor the window to its first attempt
// so a live ten-minute OTP cannot gain a fresh quota at a clock boundary.
async function limitChallenge(db,id,t){
 const bucket='verify-challenge:'+id;
 const r=await db.prepare('INSERT INTO portal_limits(bucket,window,count) VALUES(?,COALESCE((SELECT MAX(window) FROM portal_limits WHERE bucket=? AND window>?),?),1) ON CONFLICT(bucket,window) DO UPDATE SET count=count+1 WHERE count<?').bind(bucket,bucket,t-CODE_TTL,t,SIGNUP_ATTEMPTS).run();
 return r.meta?.changes===1;
}
export function addr(req){return (req.headers.get('CF-Connecting-IP')||'unknown').slice(0,80)}
const challengeHash=(env,id)=>mac(env.WORKFLOW_AUTH_SECRET,'challenge',id);
const otpHash=(env,id,purpose,code)=>mac(env.WORKFLOW_AUTH_SECRET,'otp',id+':'+purpose+':'+code);
export const sessionHash=(env,id)=>mac(env.WORKFLOW_AUTH_SECRET,'session',id);
const generic=challenge=>json({ok:true,challenge,message:'Check your mail inbox for a six digit code.'},202);
export function portalReady(env){return !!env.WORKFLOW_DB&&secretReady(env.WORKFLOW_AUTH_SECRET)&&typeof env.WORKFLOW_ORIGIN==='string'&&/^https:\/\/[a-z0-9.-]+$/.test(env.WORKFLOW_ORIGIN)}
export async function currentAccount(req,env){
 if(!portalReady(env))return null;const t=readCookie(req);if(!t)return null;
 return env.WORKFLOW_DB.prepare("SELECT a.id,a.email,a.status,a.access,a.revision FROM portal_sessions s JOIN portal_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.status IN ('pending','approved')").bind(sessionHash(env,t),now()).first();
}
export async function begin(req,env,purpose,ctx,send=sendCode){
 if(!portalReady(env)||!mailReady(env)||env.WORKFLOW_EMAIL_AUTH_ENABLED!=='true')return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);
 const b=await body(req,'email,password'),email=normalizeEmail(b?.email),password=b?.password;
 if(!email||!validPassword(password))return json({error:'Enter a valid email and a password of at least 12 characters.'},400);
 const db=env.WORKFLOW_DB,t=now(),ip=mac(env.WORKFLOW_AUTH_SECRET,'ip',addr(req)),mail=mac(env.WORKFLOW_AUTH_SECRET,'email',email);
 // Signup and login retain shared IP/email buckets. Legitimate signup gets
 // ten attempts; password login keeps its stricter existing thresholds.
 const signup=purpose==='signup';
 if(!await limit(db,'start-ip:'+ip,600,signup?SIGNUP_ATTEMPTS:8,t)||!await limit(db,'start-email:'+mail,900,signup?SIGNUP_ATTEMPTS:3,t))return limited();
 const strictLogin=purpose==='login'&&req.headers.get('x-pidailey-login-mode')==='strict';
 const challenge=randomToken(),id=challengeHash(env,challenge);
 const account=await db.prepare('SELECT id,salt,password_hash,status FROM portal_accounts WHERE email=?').bind(email).first();
 // The same expensive password operation occurs for invalid login and duplicate
 // signup. Legacy browser requests receive indistinguishable challenges. The
 // strict CLI response uses fixed credential error codes only after hashing.
 const salt=purpose==='login'?(account?.salt||'00000000000000000000000000000000'):randomSalt();
 const hashed=await hashPassword(password,salt,env.WORKFLOW_AUTH_SECRET);
 const matches=safeEqual(hashed,account?.password_hash||'0'.repeat(hashed.length));
 if(purpose==='login'&&(!account||!['pending','approved'].includes(account.status)||!matches)){
  if(!strictLogin)return generic(challenge);
  const error=!account?'EMAIL_NOT_REGISTERED':!['pending','approved'].includes(account.status)?'INVALID_CREDENTIALS':'INCORRECT_PASSWORD';
  return json({error},401);
 }
 if(purpose==='signup'&&account)return generic(challenge);
 // Limit public email volume regardless of account/IP rotation: 30/day UTC.
 // This is a hard cap, not a target or a billing guarantee.
 if(!await limit(db,'global-mail',86400,30,t))return strictLogin?limited():generic(challenge);
 const accountId=purpose==='signup'?randomToken(16):account.id,code=sixDigitCode();
 await db.prepare("INSERT INTO portal_challenges(id,account_id,email,purpose,salt,password_hash,code_hash,status,expires,created) VALUES(?,?,?,?,?,?,?,'sending',?,?)").bind(id,accountId,email,purpose,purpose==='signup'?salt:null,purpose==='signup'?hashed:null,otpHash(env,id,purpose,code),t+CODE_TTL,t).run();
 const deliver=async()=>{try{await send(env,email,code,purpose);await db.prepare("UPDATE portal_challenges SET status='sent' WHERE id=? AND status='sending' AND expires>?").bind(id,now()).run()}
 catch{await db.prepare("UPDATE portal_challenges SET status='failed',password_hash=NULL,salt=NULL WHERE id=? AND status='sending'").bind(id).run()}};
 // Do not expose the email-provider response or its network latency through
 // the public authentication response. Only acknowledged challenges can be used.
 if(typeof ctx?.waitUntil==='function')ctx.waitUntil(deliver().catch(()=>{}));else await deliver();
 return generic(challenge);
}
export async function verify(req,env){
 if(!portalReady(env))return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);
 const b=await body(req,'challenge,code');if(!validToken(b?.challenge)||typeof b?.code!=='string'||!/^\d{6}$/.test(b.code))return invalid();
 const t=now(),db=env.WORKFLOW_DB,ip=mac(env.WORKFLOW_AUTH_SECRET,'ip',addr(req));if(!await limit(db,'verify-ip:'+ip,600,30,t))return limited();
 const id=challengeHash(env,b.challenge);if(!await limitChallenge(db,id,t))return limited();
 const row=await db.prepare('SELECT purpose,code_hash,status,attempts,consumed_nonce,expires FROM portal_challenges WHERE id=?').bind(id).first(),maxAttempts=codeAttempts(row?.purpose);
 if(!row||row.status!=='sent'||row.attempts>=maxAttempts||row.consumed_nonce||row.expires<=t)return invalid();
 const supplied=otpHash(env,id,row.purpose,b.code);
 if(!safeEqual(supplied,row.code_hash)){await db.prepare("UPDATE portal_challenges SET attempts=attempts+1 WHERE id=? AND status='sent' AND consumed_nonce IS NULL AND attempts<? AND expires>?").bind(id,maxAttempts,t).run();return invalid()}
 const nonce=randomToken(16),session=randomToken();
 // A unique non-secret claim nonce and one DB transaction bind creation and
 // login to precisely one consumed, unexpired challenge. Another verifier
 // cannot create a session or replace an existing account by racing it.
 const result=await db.batch([
  db.prepare("UPDATE portal_challenges SET consumed_nonce=? WHERE id=? AND status='sent' AND code_hash=? AND expires>? AND attempts<? AND consumed_nonce IS NULL").bind(nonce,id,supplied,t,maxAttempts),
  db.prepare("INSERT INTO portal_accounts(id,email,salt,password_hash,status,revision,created,updated) SELECT account_id,email,salt,password_hash,'pending',1,?,? FROM portal_challenges WHERE id=? AND consumed_nonce=? AND purpose='signup' ON CONFLICT(email) DO NOTHING").bind(t,t,id,nonce),
  db.prepare("INSERT INTO portal_sessions(id,account_id,expires,created) SELECT ?,a.id,?,? FROM portal_challenges c JOIN portal_accounts a ON a.id=c.account_id AND a.email=c.email WHERE c.id=? AND c.consumed_nonce=? AND a.status IN ('pending','approved')").bind(sessionHash(env,session),t+TTL,t,id,nonce),
  db.prepare('UPDATE portal_challenges SET salt=NULL,password_hash=NULL WHERE id=? AND consumed_nonce=?').bind(id,nonce)
 ]);
 if(result[0]?.meta?.changes!==1||result[2]?.meta?.changes!==1)return invalid();
 return json({ok:true},200,{'set-cookie':cookie(session)});
}
export async function logout(req,env){if(!portalReady(env))return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);const token=readCookie(req);if(token)await env.WORKFLOW_DB.prepare('DELETE FROM portal_sessions WHERE id=?').bind(sessionHash(env,token)).run();return json({ok:true},200,{'set-cookie':cookie('',0)})}
const effectiveAccess=a=>a?.status==='approved'&&['read_only','full'].includes(a.access)?a.access:'none';
const currentGrant=(a,b)=>!!b&&b.id===a.id&&b.status==='approved'&&b.revision===a.revision&&effectiveAccess(b)===effectiveAccess(a);
// Memory-only validators scoped to exact authenticated session, grant revision,
// and response bytes. No shared/browser cache is authorized.
function workspaceResponse(req,env,a,data){
 const body=JSON.stringify(data),tag='"'+mac(env.WORKFLOW_AUTH_SECRET,'workspace-etag',JSON.stringify([sessionHash(env,readCookie(req)),a.revision,body]))+'"';
 const h={...headers,etag:tag};
 return req.headers.get('if-none-match')===tag?new Response(null,{status:304,headers:h}):new Response(body,{headers:h});
}
export async function workspace(req,env){
 const a=await currentAccount(req,env);if(!a)return json({error:'Sign in required'},401);
 const access=effectiveAccess(a);if(access==='none')return workspaceResponse(req,env,a,{status:a.status,email:a.email,access,runs:[]});
 if(!env.CONSOLE_SHARED||typeof env.CONSOLE_SHARED.listSharedRuns!=='function')return json({error:'Shared workflow data is temporarily unavailable'},503);
 const runs=await env.CONSOLE_SHARED.listSharedRuns();
 const latest=await currentAccount(req,env);if(!currentGrant(a,latest))return json({error:'Account access changed'},403);
 if(!runs||!Array.isArray(runs.runs)||runs.runs.length>100)return json({error:'Shared workflow data is temporarily unavailable'},503);
 // A second projection on portal output ensures no raw Console record escapes.
 const states=new Set(['pending','ready','claimed','done','completed','skipped','blocked','approved','cancelled','failed']);
 // The versioned graph is fixed; a mismatched or omitted required stage
 // means the binding did not supply a canonical run.
 const shortV7=['01-reference','02-voiceover','03-production','04-upload'],shortAgents=['ChatGPT','Gemini','ChatGPT','Claude'];
 const topicV8=['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload'],topicAgents=['Gemini','ChatGPT','Gemini','ChatGPT','ChatGPT','Claude'],clipV9=['01-autoclip','02-upload'],clipAgents=['Muse','Claude'];
 const currentStates=new Set(['pending','claimed','done','blocked']);
 for(const r of runs.runs){
  if(!(r?.version===7&&r.format==='short'&&r.route==null)&&!(r?.version===8&&r.format==='video'&&['topic','reference'].includes(r.route))&&!(r?.version===9&&r.format==='clip'&&r.route==null))return json({error:'Shared workflow data is temporarily unavailable'},503);
  const ids=r.version===9?clipV9:r.version===8&&r.route==='topic'?topicV8:shortV7;
  if(!ids.length||!Array.isArray(r.steps)||r.steps.length!==ids.length||new Set(r.steps.map(s=>s?.id)).size!==ids.length||!r.steps.every(s=>ids.includes(s?.id)&&currentStates.has(s.state)&&(s.required_agent===(r.version===9?clipAgents:r.version===8&&r.route==='topic'?topicAgents:shortAgents)[ids.indexOf(s.id)]&&[s.required_agent,'Unassigned',null,undefined].includes(s.agent)&&JSON.stringify(s.deps)===JSON.stringify(ids.indexOf(s.id)?[ids[ids.indexOf(s.id)-1]]:[]))))return json({error:'Shared workflow data is temporarily unavailable'},503);
 }
 const safe=[];for(const r of runs.runs){if(!r||typeof r.name!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(r.name)||!Array.isArray(r.steps))continue;safe.push({name:r.name,format:['short','video','clip'].includes(r.format)?r.format:'workflow',version:r.version,...(r.version===8?{route:r.route}:{}),...(Number.isSafeInteger(r.revision)&&r.revision>=1?{revision:r.revision}:{}),steps:r.steps.slice(0,30).filter(s=>s&&typeof s.id==='string'&&/^[a-z0-9-]{1,50}$/.test(s.id)&&states.has(s.state)).map(s=>({id:s.id,state:s.state,...(r.version>=7?{required_agent:s.required_agent,deps:[...s.deps]}:{}),...(['Gemini','ChatGPT','Muse','Muse/Subhajit','Claude','Unassigned'].includes(s.agent)?{agent:s.agent==='Muse/Subhajit'?'Muse':s.agent}:{}),...(['Gemini','ChatGPT','Muse','Muse/Subhajit','Claude'].includes(s.agent)&&s.assignment_mode==='manual_external'?{assignment_mode:'manual_external'}:{})}))})}
 // Only public freshness scalars, never provider or GitHub identity data.
 const f=runs.runFreshness;const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&v.length<=32?new Date(v).toISOString():null;
 const runFreshness={observedAt:stamp(f?.observedAt),source:['native','webhook','coordinator','action'].includes(f?.source)?f.source:null,pending:f?.pending===true,cooldownUntil:stamp(f?.cooldownUntil),stale:f?.stale!==false||!stamp(f?.observedAt)};
 return workspaceResponse(req,env,a,{status:'approved',email:a.email,access,runs:safe,runFreshness});
}
// Reconstruct only the documented scalar aggregate schema, even at this trusted binding boundary.
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const numeric=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1e15?x:null;
const timestamp=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z)?$/.test(x)&&Number.isFinite(Date.parse(x))?x:null;
const fields=(x,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>[k,numeric(x[k])]));
const workerFields=['requests','errors','subrequests','cpuP50Ms','cpuP99Ms'];
export function safeResources(m){
 if(!record(m)||!['pending','ok'].includes(m.status))return null;
 if(m.status==='pending')return {status:'pending'};
 const out={status:'ok',checkedAt:timestamp(m.checkedAt),syncedAt:timestamp(m.syncedAt)};
 if(record(m.window))out.window={start:timestamp(m.window.start),end:timestamp(m.window.end),todayUTC:timestamp(m.window.todayUTC)};
 if(record(m.workers)){out.workers=fields(m.workers,['count']);for(const key of ['today','last24h'])if(record(m.workers[key]))out.workers[key]=fields(m.workers[key],workerFields)}
 if(record(m.d1))out.d1=fields(m.d1,['count','storageBytes']);
 if(Array.isArray(m.deployments)&&m.deployments.length<=10)out.deployments=m.deployments.filter(record).map(x=>({at:timestamp(x.at),source:['api','dashboard','wrangler','upload','rollback','deploy','version'].includes(x.source)?x.source:'Deployment'}));
 if(record(m.cron)&&Number.isInteger(m.cron.count)&&m.cron.count>=0&&m.cron.count<=20)out.cron={count:m.cron.count};
 if(record(m.build))out.build={has_reached_build_minutes_limit:typeof m.build.has_reached_build_minutes_limit==='boolean'?m.build.has_reached_build_minutes_limit:null,build_minutes_refresh_on:timestamp(m.build.build_minutes_refresh_on)};
 if(record(m.limits))out.limits={basis:'Published Workers Free tier reference; billing plan not independently verified.',...fields(m.limits,['requestsDaily','workers','d1ReadsDaily','d1WritesDaily','d1StorageBytes','d1Databases','d1SingleBytes','cronTriggers','cpuMs'])};
 return out;
}
export async function resources(req,env){
 const a=await currentAccount(req,env);if(!a)return json({error:'Sign in required'},401);
 if(effectiveAccess(a)!=='full')return json({error:'Full access required'},403);
 if(!env.CONSOLE_SHARED||typeof env.CONSOLE_SHARED.sharedResources!=='function')return json({error:'Shared workflow data is temporarily unavailable'},503);
 const snapshot=await env.CONSOLE_SHARED.sharedResources(),latest=await currentAccount(req,env);
 if(!currentGrant(a,latest))return json({error:'Account access changed'},403);
 const data=safeResources(snapshot);return data?json(data):json({error:'Shared workflow data is temporarily unavailable'},503);
}
export async function prune(env){if(!env.WORKFLOW_DB)return;const t=now();await env.WORKFLOW_DB.batch([env.WORKFLOW_DB.prepare('DELETE FROM portal_challenges WHERE id IN (SELECT id FROM portal_challenges WHERE expires<? LIMIT 500)').bind(t),env.WORKFLOW_DB.prepare('DELETE FROM portal_sessions WHERE id IN (SELECT id FROM portal_sessions WHERE expires<? LIMIT 500)').bind(t),env.WORKFLOW_DB.prepare('DELETE FROM portal_limits WHERE rowid IN (SELECT rowid FROM portal_limits WHERE window<? LIMIT 500)').bind(t-172800)])}
