import {storedBytes,sharedAvatarBytes} from './profile-image.js';
import {workflowKeyGrant} from './workflow-key-auth.js';
const slug=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(x)&&!['constructor','prototype','__proto__'].includes(x);
const validRun=(p,r)=>p==='video'?typeof r==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(r)&&!r.startsWith('draft-')&&!['constructor','prototype','__proto__'].includes(r):slug(r);
const instance=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const version=x=>Number.isSafeInteger(x)&&x>0;
const username=x=>x===null||typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(x);
const kinds=new Set(['portal','console_master','console_drive']);
const admitted=m=>m&&slug(m.pipeline)&&validRun(m.pipeline,m.run)&&instance(m.creation_instance)&&sha(m.state_sha256);
export const creatorAvatarRoute=p=>p.startsWith('/api/run-creator/');
export function creatorAvatarScope(path,search){
 if(typeof path!=='string'||typeof search!=='string')return null;
 const m=/^\/api\/run-creator\/([a-z0-9-]+)\/([A-Za-z0-9_-]+)\/([a-f0-9]{32})\/avatar$/.exec(path);
 if(!m||!slug(m[1])||!validRun(m[1],m[2])||!/^\?v=[1-9][0-9]{0,15}$/.test(search))return null;
 const v=Number(search.slice(3));if(!version(v)||String(v)!==search.slice(3))return null;
 return {pipeline:m[1],run:m[2],creation_instance:m[3],version:v}
}
const avatarPath=(m,v)=>'/api/run-creator/'+m.pipeline+'/'+m.run+'/'+m.creation_instance+'/avatar?v='+v;
function sameMember(a,b){return admitted(a)&&admitted(b)&&a.pipeline===b.pipeline&&a.run===b.run&&a.creation_instance===b.creation_instance&&a.state_sha256===b.state_sha256&&(a.creator_id??null)===(b.creator_id??null)&&(a.creation_commit??null)===(b.creation_commit??null)}
function requested(m,s){return admitted(m)&&m.pipeline===s.pipeline&&m.run===s.run&&m.creation_instance===s.creation_instance}

// Exact canonical instance AND genesis digest, never a run slug alone. Only
// verified ledger entries; historical, unconfirmed and revoked remain unknown.
// A private source ID/revision may be compared internally, never returned.
const select=(bytes=false)=>"SELECT c.actor_kind,c.account_id,a.revision AS creator_grant_revision,CASE WHEN s.manifest_id IS NOT NULL THEN s.username ELSE p.username END AS username,CASE WHEN s.manifest_id IS NOT NULL THEN s.profile_revision ELSE p.profile_revision END AS profile_revision,CASE WHEN s.manifest_id IS NOT NULL THEN s.avatar_revision ELSE p.avatar_revision END AS avatar_revision,CASE WHEN s.manifest_id IS NOT NULL THEN s.avatar_id IS NOT NULL ELSE p.avatar_mime IS NOT NULL AND p.avatar_bytes IS NOT NULL END AS has_avatar,s.manifest_id,s.storage_identity,s.folder_id,s.avatar_id,s.avatar_sha256,s.avatar_size"+(bytes?",CASE WHEN s.manifest_id IS NOT NULL THEN s.avatar_mime ELSE p.avatar_mime END AS avatar_mime,CASE WHEN s.manifest_id IS NULL THEN p.avatar_bytes END AS avatar_bytes":"")+" FROM portal_run_creators c LEFT JOIN portal_key_accounts a ON c.account_id=a.id LEFT JOIN portal_key_account_profiles p ON a.id=p.account_id LEFT JOIN portal_server_profiles s ON a.id=s.account_id WHERE c.pipeline=? AND c.run=? AND c.creation_instance=? AND c.state_sha256=? AND c.status='verified' AND NOT EXISTS(SELECT 1 FROM run_ownership ro WHERE ro.pipeline=c.pipeline AND ro.run=c.run) AND (c.actor_kind IN ('console_master','console_drive') OR (c.actor_kind='portal' AND a.status='approved' AND a.access IN ('full','read_only')))";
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

// Only a caller's verified canonical lifecycle member may reach this lookup.
// Stable owner_ref matches the exact creation receipt; live registered grant
// checks current membership and identity after reconnect, revocation or rotation.
export async function ownershipCreatorRow(env,m,bytes=false){
 if(!env.DB||!env.WORKFLOW_DB||!admitted(m)||!sha(m.creator_id)||!(/^[a-f0-9]{40}$/).test(m.creation_commit||''))return null;
 const extra=bytes?',CASE WHEN s.manifest_id IS NOT NULL THEN s.avatar_mime ELSE p.avatar_mime END AS avatar_mime,CASE WHEN s.manifest_id IS NULL THEN p.avatar_bytes END AS avatar_bytes':'';
 const r=await env.WORKFLOW_DB.prepare("SELECT 'portal' AS actor_kind,a.id AS account_id,a.owner_ref,a.email,a.drive_profile,a.revision AS creator_grant_revision,CASE WHEN s.manifest_id IS NOT NULL THEN s.username ELSE p.username END AS username,CASE WHEN s.manifest_id IS NOT NULL THEN s.profile_revision ELSE p.profile_revision END AS profile_revision,CASE WHEN s.manifest_id IS NOT NULL THEN s.avatar_revision ELSE p.avatar_revision END AS avatar_revision,CASE WHEN s.manifest_id IS NOT NULL THEN s.avatar_id IS NOT NULL ELSE p.avatar_mime IS NOT NULL AND p.avatar_bytes IS NOT NULL END AS has_avatar,s.manifest_id,s.storage_identity,s.folder_id,s.avatar_id,s.avatar_sha256,s.avatar_size"+extra+" FROM portal_key_accounts a LEFT JOIN portal_key_account_profiles p ON a.id=p.account_id LEFT JOIN portal_server_profiles s ON a.id=s.account_id WHERE a.owner_ref=? AND a.status='approved' AND a.access IN ('full','read_only')").bind(m.creator_id).first();
 if(!r||r.owner_ref!==m.creator_id||!portalId(r.account_id)||typeof r.email!=='string')return null;
 const key=await env.DB.prepare('SELECT created FROM drive_access_keys WHERE profile=? AND email=?').bind(r.drive_profile,r.email).first();
 if(!key||typeof key.created!=='string')return null;
 const g=await workflowKeyGrant(env,{profile:r.drive_profile,email:r.email,keyCreated:key.created});
 if(!g||g.ownerRef!==m.creator_id||g.profile!==r.drive_profile||g.email!==r.email||!['full','read_only'].includes(g.access))return null;
 return r;
}
export function projectOwnershipCreator(m,r){
 if(!r||!admitted(m)||!username(r.username??null)||!version(r.profile_revision))return null;
 return {kind:'portal',username:r.username??null,avatar_url:(r.has_avatar===1||r.has_avatar===true)&&version(r.avatar_revision)?avatarPath(m,r.avatar_revision):null,profile_revision:r.profile_revision};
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
const samePhoto=(a,b)=>!!b&&b.actor_kind==='portal'&&a.account_id===b.account_id&&a.creator_grant_revision===b.creator_grant_revision&&a.profile_revision===b.profile_revision&&a.avatar_revision===b.avatar_revision&&a.manifest_id===b.manifest_id&&a.storage_identity===b.storage_identity&&a.folder_id===b.folder_id&&a.avatar_id===b.avatar_id&&a.avatar_sha256===b.avatar_sha256&&a.avatar_size===b.avatar_size&&(b.has_avatar===1||b.has_avatar===true);
const nope=status=>({status});
const driveId=x=>typeof x==='string'&&/^[-_A-Za-z0-9]{1,180}$/.test(x);
const portalId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x);
export async function readRunCreatorAvatar(db,scope,recheck,verifyMember,provider,resolveRow=(m,bytes)=>row(db,m,bytes)){
 try{
  if(typeof recheck!=='function'||typeof verifyMember!=='function'||!await recheck())return nope(403);
  if(!db||!scope||!version(scope.version))return nope(404);
  const member=await verifyMember(scope.pipeline,scope.run);
  if(!requested(member,scope))return nope(404);
  const r=await resolveRow(member,true);
  if(!r||r.actor_kind!=='portal'||r.avatar_revision!==scope.version||!version(r.profile_revision)||!r.avatar_mime)return nope(404);
  let raw;
  if(r.manifest_id){
   if(!portalId(r.account_id)||!driveId(r.manifest_id)||!driveId(r.folder_id)||!driveId(r.avatar_id)||!sha(r.storage_identity)||!sha(r.avatar_sha256)||!version(r.avatar_size)||r.avatar_size>1048576||typeof provider?.serverStorageProfile!=='function')return nope(503);
   // Fixed private RPC: viewer cannot choose an account, file ID, path or URL.
   const value=await provider.serverStorageProfile({accountId:r.account_id},'get-object',{expectedIdentity:r.storage_identity,folderId:r.folder_id,kind:'avatar',revision:r.avatar_revision,fileId:r.avatar_id,sha256:r.avatar_sha256,size:r.avatar_size,mime:r.avatar_mime});
   raw=storedBytes(value?.bytes);
   if(value?.identity!==r.storage_identity||value?.fileId!==r.avatar_id||!raw||raw.length!==r.avatar_size)return nope(503);
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),v=>v.toString(16).padStart(2,'0')).join('');
   if(digest!==r.avatar_sha256)return nope(503);
  }else raw=storedBytes(r.avatar_bytes);
  const bytes=raw&&sharedAvatarBytes(r.avatar_mime,raw);
  if(!bytes)return nope(404);
  // Current authoritative source membership, profile version/grant and viewer
  // authorization are rechecked after the private bytes have been read.
  if(!sameMember(member,await verifyMember(scope.pipeline,scope.run)))return nope(404);
  if(!samePhoto(r,await resolveRow(member,false)))return nope(404);
  if(!await recheck())return nope(403);
  return {status:200,mime:r.avatar_mime,bytes}
 }catch{return nope(503)}
}
export const creatorImageHeaders=mime=>({'content-type':mime,'cache-control':'private, no-store','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"sandbox; default-src 'none'",'x-frame-options':'DENY'});
export function creatorAvatarResponse(r){
 return r?.status===200?new Response(r.bytes,{headers:creatorImageHeaders(r.mime)}):Response.json({error:r?.status===403?'Access denied.':r?.status===503?'Creator photo unavailable.':'No creator photo.'},{status:[403,404,503].includes(r?.status)?r.status:503,headers:{'cache-control':'private, no-store','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff'}});
}
