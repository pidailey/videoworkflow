import {currentAccount,json,limit,portalReady} from './auth.js';
import {validAvatar,storedBytes} from './profile-image.js';
export {validAvatar} from './profile-image.js';

const MAX_AVATAR = 512 * 1024, MAX_PROFILE_BYTES = 1024;
const AVATAR_BUDGET = 32 * 1024 * 1024;
const TYPES = new Set(['image/jpeg','image/png','image/webp']);
const ownHeaders = {'cross-origin-resource-policy':'same-origin','cache-control':'private, no-store'};
const reply = (body,status=200,extra={}) => json(body,status,{...ownHeaders,...extra});
const now = () => Math.floor(Date.now()/1000);
const unavailable = () => reply({error:'Account profiles are temporarily unavailable.'},503);
const changed = () => reply({error:'Account access changed.'},403);
const validUsername = value => value===null || (typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(value));
const sameAccount = (a,b) => !!b && a.id===b.id && a.revision===b.revision && a.status===b.status && a.access===b.access;

// Stream and bound bytes regardless of Content-Length.
async function boundedBody(req,max){
 const declared=req.headers.get('content-length');
 if(declared!==null){
  if(!/^\d+$/.test(declared))return {status:400};
  if(Number(declared)>max)return {status:413};
 }
 const reader=req.body?.getReader();
 if(!reader)return {status:400};
 let size=0,parts=[];
 while(true){
  const {done,value}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>max){await reader.cancel();return {status:413}}
  parts.push(value);
 }
 if(size===0)return {status:400};
 const bytes=new Uint8Array(size);
 let offset=0;for(const value of parts){bytes.set(value,offset);offset+=value.byteLength}
 return {bytes};
}
const bodyError = status => reply({error:status===413?'The profile upload is too large.':'Invalid profile input.'},status);
async function summary(db,id){
 const row=await db.prepare('SELECT username, avatar_mime IS NOT NULL AND avatar_bytes IS NOT NULL AS hasAvatar FROM portal_key_account_profiles WHERE account_id=?').bind(id).first();
 if(!row)return {username:null,hasAvatar:false};
 if(!validUsername(row.username))return null;
 return {username:row.username,hasAvatar:row.hasAvatar===1||row.hasAvatar===true};
}
async function checkedSummary(req,env,a){
 const data=await summary(env.WORKFLOW_DB,a.id);
 if(!sameAccount(a,await currentAccount(req,env)))return changed();
 return data?reply(data):unavailable();
}
async function allowWrite(env,a,bucket,max){
 return await limit(env.WORKFLOW_DB,'profile-'+bucket+':'+a.id,600,max,now());
}
const limited = () => reply({error:'Too many profile changes. Try again later.'},429,{'retry-after':'600'});

// The account identity is always taken from the existing private session.
// Pending and None can manage only their own profile; no role/grant is changed.
export async function profile(req,env){
 if(!portalReady(env))return unavailable();
 const m=req.method;
 if(m!=='GET'&&(new URL(req.url).origin!==env.WORKFLOW_ORIGIN||req.headers.get('origin')!==env.WORKFLOW_ORIGIN))return reply({error:'Forbidden.'},403);
 const a=await currentAccount(req,env);if(!a)return reply({error:'Sign in required.'},401);
 if(m==='GET')return checkedSummary(req,env,a);
 if(m!=='POST')return reply({error:'Not found.'},404);
 if(!await allowWrite(env,a,'username',12))return limited();
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return bodyError(400);
 const body=await boundedBody(req,MAX_PROFILE_BYTES);if(body.status)return bodyError(body.status);
 let value;
 try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body.bytes))}catch{return bodyError(400)}
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'username')||!validUsername(value.username))return bodyError(400);
 if(!sameAccount(a,await currentAccount(req,env)))return changed();
 const result=await env.WORKFLOW_DB.prepare(
  "INSERT INTO portal_key_account_profiles(account_id,username,updated) SELECT id,?,? FROM portal_key_accounts WHERE id=? AND revision=? AND status IN ('pending','approved') ON CONFLICT(account_id) DO UPDATE SET username=excluded.username,updated=excluded.updated"
 ).bind(value.username,now(),a.id,a.revision).run();
 if(result.meta?.changes!==1)return changed();
 return checkedSummary(req,env,a);
}
export async function avatar(req,env){
 if(!portalReady(env))return unavailable();
 const m=req.method;
 if(m!=='GET'&&(new URL(req.url).origin!==env.WORKFLOW_ORIGIN||req.headers.get('origin')!==env.WORKFLOW_ORIGIN))return reply({error:'Forbidden.'},403);
 const a=await currentAccount(req,env);if(!a)return reply({error:'Sign in required.'},401);
 const db=env.WORKFLOW_DB;
 if(m==='GET'){
  const row=await db.prepare('SELECT avatar_mime,avatar_bytes FROM portal_key_account_profiles WHERE account_id=?').bind(a.id).first();
  if(!sameAccount(a,await currentAccount(req,env)))return changed();
  if(!row||!row.avatar_mime||!row.avatar_bytes)return reply({error:'No profile picture.'},404);
  const bytes=storedBytes(row.avatar_bytes);
  if(!bytes||!validAvatar(row.avatar_mime,bytes))return unavailable();
  return new Response(bytes,{headers:{...ownHeaders,'content-type':row.avatar_mime,'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"sandbox; default-src 'none'",'x-frame-options':'DENY'}});
 }
 if(m!=='POST'&&m!=='DELETE')return reply({error:'Not found.'},404);
 if(!await allowWrite(env,a,'avatar',6))return limited();
 if(m==='DELETE'){
  if(req.body)return bodyError(400);
  if(!sameAccount(a,await currentAccount(req,env)))return changed();
  await db.prepare(
   "UPDATE portal_key_account_profiles SET avatar_mime=NULL,avatar_bytes=NULL,updated=? WHERE account_id=? AND EXISTS(SELECT 1 FROM portal_key_accounts WHERE id=? AND revision=? AND status IN ('pending','approved'))"
  ).bind(now(),a.id,a.id,a.revision).run();
  return checkedSummary(req,env,a);
 }
 const mime=(req.headers.get('content-type')||'').trim().toLowerCase();
 if(!TYPES.has(mime))return bodyError(400);
 const body=await boundedBody(req,MAX_AVATAR);if(body.status)return bodyError(body.status);
 if(!validAvatar(mime,body.bytes))return bodyError(400);
 if(!sameAccount(a,await currentAccount(req,env)))return changed();
 // Atomic quota and account revision guard; one private BLOB per account.
 const result=await db.prepare(
  "INSERT INTO portal_key_account_profiles(account_id,avatar_mime,avatar_bytes,updated) SELECT id,?,?,? FROM portal_key_accounts WHERE id=? AND revision=? AND status IN ('pending','approved') AND (SELECT COALESCE(SUM(length(avatar_bytes)),0) FROM portal_key_account_profiles WHERE account_id<>?)+?<=? ON CONFLICT(account_id) DO UPDATE SET avatar_mime=excluded.avatar_mime,avatar_bytes=excluded.avatar_bytes,updated=excluded.updated"
 ).bind(mime,body.bytes,now(),a.id,a.revision,a.id,body.bytes.length,AVATAR_BUDGET).run();
 if(result.meta?.changes!==1){
  if(!sameAccount(a,await currentAccount(req,env)))return changed();
  return reply({error:'Profile image storage limit reached. Try a smaller picture.'},409);
 }
 return checkedSummary(req,env,a);
}
