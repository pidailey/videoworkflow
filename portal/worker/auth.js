import {randomToken,randomSalt,sixDigitCode,validToken,validId,safeEqual,secretReady,mac,hashPassword,normalizeEmail,validPassword} from './crypto.js';
import {mailReady,sendCode} from './mail.js';
const COOKIE='__Host-pidailey_workflow';
export const TTL=7*86400;
const CODE_TTL=600, MAX_ATTEMPTS=5;
const headers={'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
export const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{...headers,...extra}});
const invalid=()=>json({error:'The code is invalid or expired. Start again if necessary.'},400);
const unavailable=()=>json({error:'Workflow authentication is temporarily unavailable.'},503);
const now=()=>Math.floor(Date.now()/1000);
export const cookie=(t,age=TTL)=>COOKIE+'='+t+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age;
function readCookie(req){let list=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));if(list.length!==1)return null;const t=list[0].slice(COOKIE.length+1);return validToken(t)?t:null}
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
export function addr(req){return (req.headers.get('CF-Connecting-IP')||'unknown').slice(0,80)}
const challengeHash=(env,id)=>mac(env.WORKFLOW_AUTH_SECRET,'challenge',id);
const otpHash=(env,id,purpose,code)=>mac(env.WORKFLOW_AUTH_SECRET,'otp',id+':'+purpose+':'+code);
export const sessionHash=(env,id)=>mac(env.WORKFLOW_AUTH_SECRET,'session',id);
const generic=challenge=>json({ok:true,challenge,message:'If the details are valid and email delivery is available, check your inbox for a six-digit code.'},202);
export function portalReady(env){return !!env.WORKFLOW_DB&&secretReady(env.WORKFLOW_AUTH_SECRET)&&typeof env.WORKFLOW_ORIGIN==='string'&&/^https:\/\/[a-z0-9.-]+$/.test(env.WORKFLOW_ORIGIN)}
export async function currentAccount(req,env){
 if(!portalReady(env))return null;const t=readCookie(req);if(!t)return null;
 return env.WORKFLOW_DB.prepare("SELECT a.id,a.email,a.status,a.revision FROM portal_sessions s JOIN portal_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.status IN ('pending','approved')").bind(sessionHash(env,t),now()).first();
}
export async function begin(req,env,purpose,ctx,send=sendCode){
 if(!portalReady(env)||!mailReady(env)||env.WORKFLOW_EMAIL_AUTH_ENABLED!=='true')return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);
 const b=await body(req,'email,password'),email=normalizeEmail(b?.email),password=b?.password;
 if(!email||!validPassword(password))return json({error:'Enter a valid email and a password of at least 12 characters.'},400);
 const db=env.WORKFLOW_DB,t=now(),ip=mac(env.WORKFLOW_AUTH_SECRET,'ip',addr(req)),mail=mac(env.WORKFLOW_AUTH_SECRET,'email',email);
 if(!await limit(db,'start-ip:'+ip,600,8,t)||!await limit(db,'start-email:'+mail,900,3,t))return json({error:'Too many attempts. Try again later.'},429,{'retry-after':'600'});
 const challenge=randomToken(),id=challengeHash(env,challenge);
 const account=await db.prepare('SELECT id,salt,password_hash,status FROM portal_accounts WHERE email=?').bind(email).first();
 // The same expensive password operation occurs for invalid login and duplicate
 // signup; there is no account-existence signal in the response.
 const salt=purpose==='login'?(account?.salt||'00000000000000000000000000000000'):randomSalt();
 const hashed=await hashPassword(password,salt,env.WORKFLOW_AUTH_SECRET);
 if(purpose==='login'&&(!account||account.status==='revoked'||!safeEqual(hashed,account.password_hash))||purpose==='signup'&&account)return generic(challenge);
 // Limit public email volume regardless of account/IP rotation: 30/day UTC.
 // This is a hard cap, not a target or a billing guarantee.
 if(!await limit(db,'global-mail',86400,30,t))return generic(challenge);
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
 const t=now(),db=env.WORKFLOW_DB,ip=mac(env.WORKFLOW_AUTH_SECRET,'ip',addr(req));if(!await limit(db,'verify-ip:'+ip,600,30,t))return json({error:'Too many attempts. Try again later.'},429,{'retry-after':'600'});
 const id=challengeHash(env,b.challenge),row=await db.prepare('SELECT purpose,code_hash,status,attempts,consumed_nonce,expires FROM portal_challenges WHERE id=?').bind(id).first();
 if(!row||row.status!=='sent'||row.attempts>=MAX_ATTEMPTS||row.consumed_nonce||row.expires<=t)return invalid();
 const supplied=otpHash(env,id,row.purpose,b.code);
 if(!safeEqual(supplied,row.code_hash)){await db.prepare("UPDATE portal_challenges SET attempts=attempts+1 WHERE id=? AND status='sent' AND consumed_nonce IS NULL AND attempts<? AND expires>?").bind(id,MAX_ATTEMPTS,t).run();return invalid()}
 const nonce=randomToken(16),session=randomToken();
 // A unique non-secret claim nonce and one DB transaction bind creation and
 // login to precisely one consumed, unexpired challenge. Another verifier
 // cannot create a session or replace an existing account by racing it.
 const result=await db.batch([
  db.prepare("UPDATE portal_challenges SET consumed_nonce=? WHERE id=? AND status='sent' AND code_hash=? AND expires>? AND attempts<? AND consumed_nonce IS NULL").bind(nonce,id,supplied,t,MAX_ATTEMPTS),
  db.prepare("INSERT INTO portal_accounts(id,email,salt,password_hash,status,revision,created,updated) SELECT account_id,email,salt,password_hash,'pending',1,?,? FROM portal_challenges WHERE id=? AND consumed_nonce=? AND purpose='signup' ON CONFLICT(email) DO NOTHING").bind(t,t,id,nonce),
  db.prepare("INSERT INTO portal_sessions(id,account_id,expires,created) SELECT ?,a.id,?,? FROM portal_challenges c JOIN portal_accounts a ON a.id=c.account_id AND a.email=c.email WHERE c.id=? AND c.consumed_nonce=? AND a.status IN ('pending','approved')").bind(sessionHash(env,session),t+TTL,t,id,nonce),
  db.prepare('UPDATE portal_challenges SET salt=NULL,password_hash=NULL WHERE id=? AND consumed_nonce=?').bind(id,nonce)
 ]);
 if(result[0]?.meta?.changes!==1||result[2]?.meta?.changes!==1)return invalid();
 return json({ok:true},200,{'set-cookie':cookie(session)});
}
export async function logout(req,env){if(!portalReady(env))return unavailable();if(!validOrigin(req,env))return json({error:'Forbidden'},403);const token=readCookie(req);if(token)await env.WORKFLOW_DB.prepare('DELETE FROM portal_sessions WHERE id=?').bind(sessionHash(env,token)).run();return json({ok:true},200,{'set-cookie':cookie('',0)})}
export async function workspace(req,env){
 const a=await currentAccount(req,env);if(!a)return json({error:'Sign in required'},401);
 if(a.status!=='approved')return json({status:'pending',email:a.email,runs:[]});
 if(!env.CONSOLE_SHARED||typeof env.CONSOLE_SHARED.listSharedRuns!=='function')return json({error:'Shared workflow data is temporarily unavailable'},503);
 const runs=await env.CONSOLE_SHARED.listSharedRuns();
 const latest=await currentAccount(req,env);if(!latest||latest.id!==a.id||latest.status!=='approved'||latest.revision!==a.revision)return json({error:'Account access changed'},403);
 if(!runs||!Array.isArray(runs.runs)||runs.runs.length>100)return json({error:'Shared workflow data is temporarily unavailable'},503);
 // A second projection on portal output ensures no raw Console record escapes.
 const states=new Set(['pending','ready','claimed','done','completed','skipped','blocked','approved','cancelled','failed']);
 const safe=[];for(const r of runs.runs){if(!r||typeof r.name!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(r.name)||!Array.isArray(r.steps))continue;safe.push({name:r.name,format:['short','video','clip'].includes(r.format)?r.format:'workflow',steps:r.steps.slice(0,30).filter(s=>s&&typeof s.id==='string'&&/^[a-z0-9-]{1,50}$/.test(s.id)&&states.has(s.state)).map(s=>({id:s.id,state:s.state}))})}
 return json({status:'approved',email:a.email,runs:safe});
}
export async function prune(env){if(!env.WORKFLOW_DB)return;const t=now();await env.WORKFLOW_DB.batch([env.WORKFLOW_DB.prepare('DELETE FROM portal_challenges WHERE id IN (SELECT id FROM portal_challenges WHERE expires<? LIMIT 500)').bind(t),env.WORKFLOW_DB.prepare('DELETE FROM portal_sessions WHERE id IN (SELECT id FROM portal_sessions WHERE expires<? LIMIT 500)').bind(t),env.WORKFLOW_DB.prepare('DELETE FROM portal_limits WHERE rowid IN (SELECT rowid FROM portal_limits WHERE window<? LIMIT 500)').bind(t-172800)])}
