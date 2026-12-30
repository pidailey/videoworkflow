import {currentAccount,json,limit,portalReady,readCookie,sessionHash} from './auth.js';
import {MAX_AVATAR,validAvatar,avatarValidation,storedBytes} from './profile-image.js';
import {serverProfileEnabled,serverProfileRow,readOwnProfileRecord,readServerProfileAvatar,writeServerProfile} from './server-profile-storage.js';
export {validAvatar} from './profile-image.js';

const MAX_PROFILE_BYTES = 1024;
const AVATAR_BUDGET = 32 * 1024 * 1024;
const TYPES = new Set(['image/jpeg','image/png','image/webp']);
const ownHeaders = {'cross-origin-resource-policy':'same-origin','cache-control':'private, no-store'};
const reply = (body,status=200,extra={}) => json(body,status,{...ownHeaders,...extra});
const now = () => Math.floor(Date.now()/1000);
const unavailable = () => reply({error:'Account profiles are temporarily unavailable.'},503);
const changed = () => reply({error:'Account access changed.'},403);
const validUsername = value => value===null || (typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(value));
const sameAccount = (a,b) => !!b && a.id===b.id && a.revision===b.revision && a.status===b.status && a.access===b.access;
// Fence legacy D1 profile mutations at the database write itself. Account
// revision alone does not change on logout, so a last-moment logout would
// otherwise allow an old authenticated request to change a private profile.
const sessionGuard = "EXISTS(SELECT 1 FROM portal_key_sessions s WHERE s.id=? AND s.account_id=? AND s.key_created=? AND s.expires>unixepoch())";
const sessionArgs=(req,env,a)=>[sessionHash(env,readCookie(req)),a.id,a.key_created];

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
const AVATAR_ERRORS={
 avatar_format:[400,'Choose a JPEG, PNG or WebP image.'],
 avatar_dimensions:[400,'Profile image dimensions must be at most 2048 × 2048 pixels.'],
 avatar_invalid:[400,'Choose a valid still JPEG, PNG or WebP image.'],
 avatar_size:[413,'Profile image must be at most 1 MiB.'],
 avatar_storage:[409,'Profile image storage limit reached. Try a smaller picture.']
};
function avatarError(code){
 const [status,error]=AVATAR_ERRORS[code]??AVATAR_ERRORS.avatar_invalid;
 return reply({error,code:Object.hasOwn(AVATAR_ERRORS,code)?code:'avatar_invalid'},status)
}

async function summary(db,id){
 const row=await readOwnProfileRecord(db,id);
 if(!row)return {username:null,hasAvatar:false};
 if(!validUsername(row.username))return null;
 return {username:row.username,hasAvatar:row.hasAvatar};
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

const continuationHeader=req=>req.headers.get('x-pidailey-profile-continuation');
const validContinuation=req=>continuationHeader(req)===null||/^[a-f0-9]{64}$/.test(continuationHeader(req));
async function centralWrite(req,env,a,change){
 const enabled=serverProfileEnabled(env),journal=await serverProfileRow(env.WORKFLOW_DB,a.id),continuation=continuationHeader(req);
 if(!enabled&&!journal)return continuation===null?null:reply({error:'Profile continuation changed.'},409);
 if(!enabled)return unavailable();
 // Central provider operations must retain the exact verified key/session
 // generation and private creator binding, not just the effective role.
 const check=async()=>{const b=await currentAccount(req,env);return sameAccount(a,b)&&['key_created','owner_ref','drive_profile','email'].every(k=>a[k]===b[k])};
 try{const result=await writeServerProfile(env,a,change,check,sessionHash(env,readCookie(req)),undefined,continuation);return result?.status==='pending'?reply(result,202):checkedSummary(req,env,a)}catch(e){return !await check()?changed():e?.code==='PROFILE_CONTINUATION_CONFLICT'?reply({error:'Profile continuation changed.'},409):unavailable()}
}
// The account identity is always taken from the existing private session.
// Pending and None can manage only their own profile; no role/grant is changed.
export async function profile(req,env){
 if(!portalReady(env))return unavailable();
 const m=req.method;
 if(m!=='GET'&&(new URL(req.url).origin!==env.WORKFLOW_ORIGIN||req.headers.get('origin')!==env.WORKFLOW_ORIGIN))return reply({error:'Forbidden.'},403);
 const a=await currentAccount(req,env);if(!a)return reply({error:'Sign in required.'},401);
 if(m==='GET')return checkedSummary(req,env,a);
 if(m!=='POST')return reply({error:'Not found.'},404);
 if(!validContinuation(req))return bodyError(400);
 if(continuationHeader(req)===null&&!await allowWrite(env,a,'username',12))return limited();
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return bodyError(400);
 const body=await boundedBody(req,MAX_PROFILE_BYTES);if(body.status)return bodyError(body.status);
 let value;
 try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body.bytes))}catch{return bodyError(400)}
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'username')||!validUsername(value.username))return bodyError(400);
 if(!sameAccount(a,await currentAccount(req,env)))return changed();
 const central=await centralWrite(req,env,a,{username:value.username});if(central)return central;
 const result=await env.WORKFLOW_DB.prepare(
  "INSERT INTO portal_key_account_profiles(account_id,username,updated) SELECT id,?,? FROM portal_key_accounts WHERE id=? AND revision=? AND status IN ('pending','approved') AND NOT EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=?) AND "+sessionGuard+" ON CONFLICT(account_id) DO UPDATE SET username=excluded.username,updated=excluded.updated"
 ).bind(value.username,now(),a.id,a.revision,a.id,...sessionArgs(req,env,a)).run();
 if(result.meta?.changes!==1)return await serverProfileRow(env.WORKFLOW_DB,a.id)?unavailable():changed();
 return checkedSummary(req,env,a);
}
export async function avatar(req,env){
 if(!portalReady(env))return unavailable();
 const m=req.method;
 if(m!=='GET'&&(new URL(req.url).origin!==env.WORKFLOW_ORIGIN||req.headers.get('origin')!==env.WORKFLOW_ORIGIN))return reply({error:'Forbidden.'},403);
 const a=await currentAccount(req,env);if(!a)return reply({error:'Sign in required.'},401);
 const db=env.WORKFLOW_DB;
 if(m==='GET'){
  const row=await readOwnProfileRecord(db,a.id,true);
  if(!sameAccount(a,await currentAccount(req,env)))return changed();
  if(!row||!row.hasAvatar)return reply({error:'No profile picture.'},404);
  let bytes,mime;
  if(row.central){
   try{const photo=await readServerProfileAvatar(env,row.central);bytes=photo?.bytes;mime=photo?.mime}catch{return unavailable()}
   const latest=await readOwnProfileRecord(db,a.id);
   if(!sameAccount(a,await currentAccount(req,env)))return changed();
   if(!latest?.central||latest.central.manifest_id!==row.central.manifest_id||latest.central.avatar_revision!==row.central.avatar_revision)return changed();
  }else{bytes=storedBytes(row.legacyBytes);mime=row.legacyMime;const latest=await readOwnProfileRecord(db,a.id);if(!sameAccount(a,await currentAccount(req,env)))return changed();if(latest?.central||latest?.legacyProfileRevision!==row.legacyProfileRevision||latest?.legacyAvatarRevision!==row.legacyAvatarRevision)return changed();}
  if(!bytes||!validAvatar(mime,bytes))return unavailable();
  return new Response(bytes,{headers:{...ownHeaders,'content-type':mime,'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"sandbox; default-src 'none'",'x-frame-options':'DENY'}});
 }
 if(m!=='POST'&&m!=='DELETE')return reply({error:'Not found.'},404);
 if(!validContinuation(req))return bodyError(400);
 if(continuationHeader(req)===null&&!await allowWrite(env,a,'avatar',6))return limited();
 if(m==='DELETE'){
  if(req.body)return bodyError(400);
  if(!sameAccount(a,await currentAccount(req,env)))return changed();
  const central=await centralWrite(req,env,a,{avatar:null});if(central)return central;
  await db.prepare(
   "UPDATE portal_key_account_profiles SET avatar_mime=NULL,avatar_bytes=NULL,updated=? WHERE account_id=? AND EXISTS(SELECT 1 FROM portal_key_accounts WHERE id=? AND revision=? AND status IN ('pending','approved')) AND NOT EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=?) AND "+sessionGuard
  ).bind(now(),a.id,a.id,a.revision,a.id,...sessionArgs(req,env,a)).run();
  if(await serverProfileRow(db,a.id))return unavailable();
  return checkedSummary(req,env,a);
 }
 const mime=(req.headers.get('content-type')||'').trim().toLowerCase();
 if(!TYPES.has(mime))return avatarError('avatar_format');
 const body=await boundedBody(req,MAX_AVATAR);if(body.status)return avatarError(body.status===413?'avatar_size':'avatar_invalid');
 const validation=avatarValidation(mime,body.bytes);if(validation!==null)return avatarError(validation);
 if(!sameAccount(a,await currentAccount(req,env)))return changed();
 const central=await centralWrite(req,env,a,{avatar:{mime,bytes:body.bytes}});if(central)return central;
 // Atomic quota and account revision guard; one private BLOB per account.
 const result=await db.prepare(
  "INSERT INTO portal_key_account_profiles(account_id,avatar_mime,avatar_bytes,updated) SELECT id,?,?,? FROM portal_key_accounts WHERE id=? AND revision=? AND status IN ('pending','approved') AND NOT EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=?) AND "+sessionGuard+" AND (SELECT COALESCE(SUM(length(avatar_bytes)),0) FROM portal_key_account_profiles WHERE account_id<>?)+?<=? ON CONFLICT(account_id) DO UPDATE SET avatar_mime=excluded.avatar_mime,avatar_bytes=excluded.avatar_bytes,updated=excluded.updated"
 ).bind(mime,body.bytes,now(),a.id,a.revision,a.id,...sessionArgs(req,env,a),a.id,body.bytes.length,AVATAR_BUDGET).run();
 if(result.meta?.changes!==1){
  if(!sameAccount(a,await currentAccount(req,env)))return changed();
  if(await serverProfileRow(db,a.id))return unavailable();
  return avatarError('avatar_storage');
 }
 return checkedSummary(req,env,a);
}
