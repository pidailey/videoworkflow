import {storedBytes,sharedAvatarBytes} from './profile-image.js';
const slug=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(x)&&!['constructor','__proto__'].includes(x);
const instance=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const version=x=>Number.isSafeInteger(x)&&x>0;
const username=x=>x===null||typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(x);
const kinds=new Set(['portal','console_master','console_drive']);
const admitted=m=>m&&slug(m.pipeline)&&slug(m.run)&&instance(m.creation_instance)&&sha(m.state_sha256);
export const creatorAvatarRoute=p=>p.startsWith('/api/run-creator/');
export function creatorAvatarScope(path,search){
 if(typeof path!=='string'||typeof search!=='string')return null;
 const m=/^\/api\/run-creator\/([a-z0-9-]+)\/([a-z0-9-]+)\/([a-f0-9]{32})\/avatar$/.exec(path);
 if(!m||!slug(m[1])||!slug(m[2])||!/^\?v=[1-9][0-9]{0,15}$/.test(search))return null;
 const v=Number(search.slice(3));if(!version(v)||String(v)!==search.slice(3))return null;
 return {pipeline:m[1],run:m[2],creation_instance:m[3],version:v}
}
const avatarPath=(m,v)=>'/api/run-creator/'+m.pipeline+'/'+m.run+'/'+m.creation_instance+'/avatar?v='+v;
function sameMember(a,b){return admitted(a)&&admitted(b)&&a.pipeline===b.pipeline&&a.run===b.run&&a.creation_instance===b.creation_instance&&a.state_sha256===b.state_sha256}
function requested(m,s){return admitted(m)&&m.pipeline===s.pipeline&&m.run===s.run&&m.creation_instance===s.creation_instance}

// Exact canonical instance AND genesis digest, never a run slug alone. Only
// verified ledger entries; historical, unconfirmed and revoked remain unknown.
// A private source ID/revision may be compared internally, never returned.
const select=(bytes=false)=>"SELECT c.actor_kind,c.account_id,a.revision AS creator_grant_revision,p.username,p.profile_revision,p.avatar_revision,p.avatar_mime IS NOT NULL AND p.avatar_bytes IS NOT NULL AS has_avatar"+(bytes?",p.avatar_mime,p.avatar_bytes":"")+" FROM portal_run_creators c LEFT JOIN portal_key_accounts a ON c.account_id=a.id LEFT JOIN portal_key_account_profiles p ON a.id=p.account_id WHERE c.pipeline=? AND c.run=? AND c.creation_instance=? AND c.state_sha256=? AND c.status='verified' AND (c.actor_kind IN ('console_master','console_drive') OR (c.actor_kind='portal' AND a.status='approved' AND a.access IN ('full','read_only')))";
async function row(db,m,bytes=false){return db.prepare(select(bytes)).bind(m.pipeline,m.run,m.creation_instance,m.state_sha256).first()}
export async function projectRunCreator(db,m){
 if(!db)return undefined;
 if(!admitted(m))return null;
 try{
  const r=await row(db,m);if(!r||!kinds.has(r.actor_kind))return null;
  if(r.actor_kind!=='portal')return {kind:r.actor_kind,username:null,avatar_url:null,profile_revision:null};
  if(!username(r.username??null)||r.profile_revision!==null&&!version(r.profile_revision))return null;
  return {kind:'portal',username:r.username??null,avatar_url:(r.has_avatar===1||r.has_avatar===true)&&version(r.avatar_revision)?avatarPath(m,r.avatar_revision):null,profile_revision:r.profile_revision??null}
 }catch{return undefined}
}

// A bounded candidate inventory prevents external Git reads for historical
// unknown runs. Names are private lookup candidates, never identity evidence.
export async function creatorCandidatePaths(db){
 if(!db)return {paths:new Set(),partial:false};
 try{
  const {results}=await db.prepare("SELECT DISTINCT pipeline,run FROM portal_run_creators WHERE status='verified' ORDER BY pipeline,run LIMIT 1001").all();
  if(!Array.isArray(results)||results.length>1001)return {paths:new Set(),partial:true};
  return {paths:new Set(results.slice(0,1000).filter(r=>slug(r.pipeline)&&slug(r.run)).map(r=>r.pipeline+'/'+r.run)),partial:results.length>1000}
 }catch{return {paths:new Set(),partial:true}}
}
const samePhoto=(a,b)=>!!b&&b.actor_kind==='portal'&&a.account_id===b.account_id&&a.creator_grant_revision===b.creator_grant_revision&&a.profile_revision===b.profile_revision&&a.avatar_revision===b.avatar_revision&&(b.has_avatar===1||b.has_avatar===true);
const nope=status=>({status});
export async function readRunCreatorAvatar(db,scope,recheck,verifyMember){
 try{
  if(typeof recheck!=='function'||typeof verifyMember!=='function'||!await recheck())return nope(403);
  if(!db||!scope||!version(scope.version))return nope(404);
  const member=await verifyMember(scope.pipeline,scope.run);
  if(!requested(member,scope))return nope(404);
  const r=await row(db,member,true);
  if(!r||r.actor_kind!=='portal'||r.avatar_revision!==scope.version||!version(r.profile_revision)||!r.avatar_mime||!r.avatar_bytes)return nope(404);
  const raw=storedBytes(r.avatar_bytes),bytes=raw&&sharedAvatarBytes(r.avatar_mime,raw);
  if(!bytes)return nope(404);
  // Current authoritative source membership, profile version/grant and viewer
  // authorization are rechecked after the private bytes have been read.
  if(!sameMember(member,await verifyMember(scope.pipeline,scope.run)))return nope(404);
  if(!samePhoto(r,await row(db,member)))return nope(404);
  if(!await recheck())return nope(403);
  return {status:200,mime:r.avatar_mime,bytes}
 }catch{return nope(503)}
}
export const creatorImageHeaders=mime=>({'content-type':mime,'cache-control':'private, no-store','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"sandbox; default-src 'none'",'x-frame-options':'DENY'});
export function creatorAvatarResponse(r){
 return r?.status===200?new Response(r.bytes,{headers:creatorImageHeaders(r.mime)}):Response.json({error:r?.status===403?'Access denied.':r?.status===503?'Creator photo unavailable.':'No creator photo.'},{status:[403,404,503].includes(r?.status)?r.status:503,headers:{'cache-control':'private, no-store','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff'}});
}
