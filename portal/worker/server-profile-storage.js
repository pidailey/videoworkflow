// Private user-assets journal. D1 publishes only verified immutable IDs &
// minimal metadata; old legacy rows remain intact for explicit migration.
import * as provider from './server-storage-provider.js';
import {MAX_AVATAR,storedBytes,validAvatar} from './profile-image.js';
import {flushPointerOutbox} from './pointer-index.js';
const ID=/^[-_A-Za-z0-9]{1,180}$/;
const HEX=/^[a-f0-9]{64}$/;
const accountID=/^[A-Za-z0-9_-]{22}$/;
const positive=x=>Number.isSafeInteger(x)&&x>0;
const epoch=()=>Math.floor(Date.now()/1000);
const invalid=()=>Error('Private profile storage unavailable.');
const conflict=()=>Object.assign(Error('Profile continuation changed.'),{code:'PROFILE_CONTINUATION_CONFLICT'});
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const username=x=>x===null||typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(x);
const photoMime=x=>['image/png','image/jpeg','image/webp'].includes(x);
export const serverProfileEnabled=env=>env.SERVER_DRIVE_PROFILE_STORAGE_ENABLED==='true';
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
const textBytes=x=>new TextEncoder().encode(x);
const sameBytes=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const id=x=>typeof x==='string'&&ID.test(x);
const hex=x=>typeof x==='string'&&HEX.test(x);
const storage=(env,dep)=>dep??{serverStorageIdentity:()=>provider.serverStorageIdentity(env),serverStorageProfile:(s,v,a)=>provider.serverStorageProfile(env,s,v,a)};
export const serverProfileRow=(db,account)=>db.prepare('SELECT * FROM portal_server_profiles WHERE account_id=?').bind(account).first();
const legacyProfile=(db,account)=>db.prepare('SELECT username,avatar_mime,avatar_bytes,profile_revision,avatar_revision FROM portal_key_account_profiles WHERE account_id=?').bind(account).first();
export function committedProfile(r){
 if(!r?.manifest_id)return null;
 if(!accountID.test(r.account_id||'')||!hex(r.storage_identity)||!id(r.folder_id)||!id(r.manifest_id)||!hex(r.manifest_sha256)||!positive(r.manifest_size)||r.manifest_size>4096||!positive(r.profile_revision)||!positive(r.avatar_revision)||!username(r.username))throw invalid();
 if(r.avatar_id!==null&&(!id(r.avatar_id)||!hex(r.avatar_sha256)||!positive(r.avatar_size)||r.avatar_size>MAX_AVATAR||!photoMime(r.avatar_mime)))throw invalid();
 if(r.avatar_id===null&&(r.avatar_sha256!==null||r.avatar_size!==null||r.avatar_mime!==null))throw invalid();
 return r;
}
const photoPointer=r=>r?.avatar_id?{fileId:r.avatar_id,sha256:r.avatar_sha256,size:r.avatar_size,mime:r.avatar_mime,revision:r.avatar_revision}:null;
export async function readOwnProfileRecord(db,account,bytes=false){
 const row=await db.prepare("SELECT s.account_id,s.storage_identity,s.folder_id,s.manifest_id,s.manifest_sha256,s.manifest_size,s.username,s.profile_revision,s.avatar_revision,s.avatar_id,s.avatar_sha256,s.avatar_size,s.avatar_mime,p.username AS legacy_username,p.avatar_mime AS legacy_avatar_mime,p.profile_revision AS legacy_profile_revision,p.avatar_revision AS legacy_avatar_revision,p.avatar_mime IS NOT NULL AND p.avatar_bytes IS NOT NULL AS legacy_has_avatar"+(bytes?",CASE WHEN s.manifest_id IS NULL THEN p.avatar_bytes END AS legacy_avatar_bytes":"")+" FROM portal_key_accounts a LEFT JOIN portal_server_profiles s ON a.id=s.account_id LEFT JOIN portal_key_account_profiles p ON a.id=p.account_id WHERE a.id=?").bind(account).first();
 if(!row)return null;
 return {central:committedProfile(row),username:row.manifest_id?row.username:row.legacy_username??null,hasAvatar:row.manifest_id?!!row.avatar_id:!!row.legacy_has_avatar,legacyMime:row.legacy_avatar_mime,legacyBytes:row.legacy_avatar_bytes,legacyProfileRevision:row.legacy_profile_revision,legacyAvatarRevision:row.legacy_avatar_revision};
}
export async function readServerProfileAvatar(env,r,dep){
 const p=committedProfile(r),a=photoPointer(p);if(!a)return null;
 const api=storage(env,dep),s={accountId:p.account_id};
 const v=await api.serverStorageProfile(s,'get-object',{expectedIdentity:p.storage_identity,folderId:p.folder_id,kind:'avatar',...a});
 const bytes=storedBytes(v?.bytes);
 if(v?.identity!==p.storage_identity||v?.fileId!==a.fileId||!bytes||bytes.length!==a.size||await digest(bytes)!==a.sha256||!validAvatar(a.mime,bytes))throw invalid();
 return {mime:a.mime,bytes};
}
// Every user mutation has a single account-scoped CAS publication. Exact
// generated-ID readback permits recovery of an uncommitted reservation; an
// explicit matching retry may create the same ID only after proven absence.
// Committed objects never get recreated. Old unreferenced blobs stay private.
export async function writeServerProfile(env,a,change,recheck,session,dep,continuation=null){
 if(!serverProfileEnabled(env)||!accountID.test(a?.id||'')||!positive(a.revision)||typeof a.email!=='string'||typeof a.drive_profile!=='string'||!hex(a.owner_ref)||!hex(session)||typeof a.key_created!=='string'||!a.key_created||a.key_created.length>100||typeof recheck!=='function'||continuation!==null&&!hex(continuation)||!await recheck())throw invalid();
 const db=env.WORKFLOW_DB,account=a.id,api=storage(env,dep),lease=crypto.randomUUID(),begin=epoch();
 const matches=()=>"EXISTS(SELECT 1 FROM portal_key_accounts a JOIN portal_key_sessions s ON s.account_id=a.id WHERE a.id=? AND a.revision=? AND a.status=? AND a.email=? AND a.drive_profile=? AND a.owner_ref=? AND s.id=? AND s.key_created=? AND s.expires>?)";
 const guard=()=>[account,a.revision,a.status,a.email,a.drive_profile,a.owner_ref,session,a.key_created,epoch()];
 // Invalid or cross-account continuations must not create a fresh central
 // journal (which would disable the previous legacy write fallback).
 if(continuation!==null){
  const existing=await serverProfileRow(db,account);
  if(!existing||existing.operation_expires<=epoch()||existing.operation_token_hash!==await digest(textBytes(continuation)))throw conflict();
 }else await db.prepare("INSERT OR IGNORE INTO portal_server_profiles(account_id,updated) SELECT ?,? WHERE "+matches()).bind(account,begin,...guard()).run();
 const locked=await db.prepare("UPDATE portal_server_profiles SET lease_token=?,lease_until=? WHERE account_id=? AND lease_until<=? AND "+matches()+" RETURNING account_id").bind(lease,begin+180,account,begin,...guard()).first();
 if(!locked)throw conflict();
 const current=async()=>{
  if(!await recheck())throw invalid();
  const r=await serverProfileRow(db,account);
  if(!r||r.lease_token!==lease||r.lease_until<=epoch())throw invalid();
  return r;
 };
 const set=async(sql,values)=>{await current();const q=await db.prepare("UPDATE portal_server_profiles SET "+sql+" WHERE account_id=? AND lease_token=? AND lease_until>? AND "+matches()+" RETURNING account_id").bind(...values,account,lease,epoch(),...guard()).first();if(!q)throw invalid()};
 let operationStarted=false;
 try{
  let row=await current(),prior=committedProfile(row),legacyRow=prior?await db.prepare('SELECT profile_revision FROM portal_key_account_profiles WHERE account_id=?').bind(account).first():await legacyProfile(db,account),legacy=prior?null:legacyRow;
  if(legacy&&(!positive(legacy.profile_revision)||!positive(legacy.avatar_revision)||!username(legacy.username)))throw invalid();
  const oldUsername=prior?prior.username:legacy?.username??null;
  const oldAvatar=photoPointer(prior);
  const oldBytes=legacy?.avatar_bytes?storedBytes(legacy.avatar_bytes):null;
  if(legacy&&(legacy.avatar_mime===null)!==(legacy.avatar_bytes===null)||legacy?.avatar_mime&&!oldBytes||oldBytes&&!validAvatar(legacy.avatar_mime,oldBytes))throw invalid();
  const wantsUsername=Object.hasOwn(change,'username'),wantsPhoto=Object.hasOwn(change,'avatar');
  if(wantsUsername===wantsPhoto||wantsUsername&&!username(change.username)||wantsPhoto&&change.avatar!==null&&(!photoMime(change.avatar?.mime)||!validAvatar(change.avatar.mime,change.avatar.bytes)))throw invalid();
  const nextUsername=wantsUsername?change.username:oldUsername;
  const nextPhoto=wantsPhoto?change.avatar:oldBytes?{mime:legacy.avatar_mime,bytes:oldBytes}:null;
  const oldDigest=oldAvatar?.sha256??(oldBytes?await digest(oldBytes):null);
  const newDigest=wantsPhoto?(nextPhoto?await digest(nextPhoto.bytes):null):oldDigest;
  const photoChanged=wantsPhoto&&(newDigest!==oldDigest||(nextPhoto?.mime??null)!==(oldAvatar?.mime??legacy?.avatar_mime??null));
  const changed=nextUsername!==oldUsername||photoChanged;
  const revision=prior?prior.profile_revision+1:legacy?legacy.profile_revision+Number(changed):1;
  const avatarRevision=prior?prior.avatar_revision+Number(photoChanged):legacy?legacy.avatar_revision+Number(photoChanged):1;
  if(!positive(revision)||!positive(avatarRevision))throw invalid();

  const previous=prior?.profile_revision??null,legacyRev=legacyRow?.profile_revision??0;
  // Bind the exact user intent, session, role/grant and original committed state.
  // No raw token or pending image bytes are persisted.
  const opHash=await digest(textBytes(JSON.stringify(['profile-operation-v1',account,session,a.key_created,a.revision,a.status,a.access,a.email,a.drive_profile,a.owner_ref,previous,legacyRev,wantsUsername?'username':'avatar',wantsUsername?nextUsername:newDigest,wantsPhoto?nextPhoto?.mime??null:null])));
  const active=!!row.operation_token_hash&&row.operation_expires>epoch();
  if(continuation!==null&&(!active||row.operation_hash!==opHash||row.operation_token_hash!==await digest(textBytes(continuation))))throw conflict();
  if(continuation===null&&active&&row.operation_hash!==opHash)throw conflict();
  if(prior&&!changed&&!active){if(continuation!==null)throw conflict();return {username:prior.username,hasAvatar:!!prior.avatar_id}}
  // A phase is resumed only by an explicit matching action or the one-use
  // continuation of a proven healthy response. A failed/unknown mutation
  // is never retried automatically. Journal flags fence external writes.
  let phase=active?row.operation_phase:!row.storage_identity?'identity':row.folder_id?'folder-inspect':'folder-prepare';
  const expires=active?row.operation_expires:epoch()+600;
  const pending=async(next,sql='',values=[])=>{
   if(expires<=epoch())throw conflict();
   const nextToken=token(),hash=await digest(textBytes(nextToken));
   await set((sql?sql+',':'')+'operation_token_hash=?,operation_hash=?,operation_phase=?,operation_expires=?',[...values,hash,opHash,next,expires]);
   if(!await recheck())throw invalid();
   return {status:'pending',continuation:nextToken};
  };
  operationStarted=true;
  if(phase==='identity'){
   const identity=await api.serverStorageIdentity();if(identity?.ready!==true||!hex(identity.identity)||!Number.isSafeInteger(identity.availableBytes)||identity.availableBytes<0||row.storage_identity&&row.storage_identity!==identity.identity)throw invalid();
   return await pending(row.folder_id?'folder-inspect':'folder-prepare','storage_identity=?',[identity.identity]);
  }
  const expectedIdentity=row.storage_identity,scope={accountId:account};
  if(!hex(expectedIdentity))throw invalid();
  const invoke=async(verb,args={})=>{const r=await current();if(r.storage_identity!==expectedIdentity)throw invalid();const v=await api.serverStorageProfile(scope,verb,{...args,expectedIdentity});if(v?.identity!==expectedIdentity)throw invalid();return v};
  const folderId=row.folder_id;
  const needsAvatar=!!nextPhoto&&(!prior||photoChanged);
  const nextObject=needsAvatar?'avatar-select':'profile-select';
  if(phase==='folder-prepare'){
   if(folderId)throw invalid();const ready=await invoke('prepare');
   if(ready.state==='ready'&&id(ready.folderId))return await pending('folder-inspect','folder_id=?,folder_attempted=1',[ready.folderId]);
   if(ready.state!=='missing'||ready.folderId!==undefined)throw invalid();return await pending('folder-reserve');
  }
  if(phase==='folder-reserve'){
   if(folderId)throw invalid();const reserved=await invoke('reserve');if(!id(reserved.folderId))throw invalid();return await pending('folder-inspect','folder_id=?',[reserved.folderId]);
  }
  if(!id(folderId))throw invalid();
  if(phase==='folder-inspect'||phase==='folder-verify'){
   const observed=await invoke('inspect',{folderId});
   if(observed.state==='ready'&&observed.folderId===folderId)return await pending(nextObject);
   if(phase==='folder-verify'||observed.state!=='missing'||observed.folderId!==undefined&&observed.folderId!==folderId||prior)throw invalid();
   return await pending('folder-create');
  }
  if(phase==='folder-create'){
   if(prior)throw invalid();
   if(!row.folder_attempted)await set('folder_attempted=1',[]);
   const made=await invoke('create',{folderId});if(made.state!=='ready'||made.folderId!==folderId)throw invalid();
   return await pending('folder-verify');
  }
  const objectPlan=async(kind,rev,mime,bytes)=>{
   const sha256=await digest(bytes),size=bytes.length,base={folderId,kind,revision:rev,sha256,size,mime},params=[account,kind,rev,sha256];
   const o=await db.prepare('SELECT * FROM portal_server_profile_objects WHERE account_id=? AND kind=? AND revision=? AND sha256=?').bind(...params).first();
   if(o&&(!id(o.file_id)||o.size!==size||o.mime!==mime))throw invalid();
   return {base,params,o,bytes};
  };
  const pointer=({base,o})=>{if(!o?.verified)throw invalid();return {fileId:o.file_id,revision:base.revision,sha256:base.sha256,size:base.size,mime:base.mime}};
  async function objectPhase(kind,plan,next){
   const {base,params,o,bytes}=plan;
   if(phase===kind+'-select'){
    // A new explicit intent can replace obsolete, never-attempted ID
    // reservations for this same uncommitted revision. No external object
    // could have been created under these flags; attempted/verified rows and
    // different revisions remain untouched. The account lease fences peers.
    await current();
    await db.prepare("DELETE FROM portal_server_profile_objects WHERE file_id IN (SELECT file_id FROM portal_server_profile_objects WHERE account_id=? AND kind=? AND revision=? AND sha256<>? AND attempted=0 AND verified=0 LIMIT 32) AND EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=? AND lease_token=? AND lease_until>?) AND "+matches()).bind(...params,account,lease,epoch(),...guard()).run();
    if(o){
     if(o.verified)return await pending(kind+'-read');
     if(!o.attempted)return await pending(kind+'-put');
     const observed=await invoke('inspect-object',{...base,fileId:o.file_id});
     if(observed.fileId!==o.file_id||!['ready','missing'].includes(observed.state))throw invalid();
     return await pending(kind+(observed.state==='ready'?'-read':'-put'));
    }
    const reserved=await invoke('reserve-object',base);if(!id(reserved.fileId))throw invalid();
    await current();
    const q=await db.prepare("INSERT INTO portal_server_profile_objects(account_id,kind,revision,sha256,size,mime,file_id) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=? AND lease_token=? AND lease_until>?) AND "+matches()+" RETURNING file_id").bind(...params,base.size,base.mime,reserved.fileId,account,lease,epoch(),...guard()).first();
    if(!q)throw invalid();return await pending(kind+'-put');
   }
   if(!o)throw invalid();const args={...base,fileId:o.file_id};
   if(phase===kind+'-put'){
    if(o.verified)throw invalid();
    await current();
    const q=await db.prepare("UPDATE portal_server_profile_objects SET attempted=1 WHERE account_id=? AND kind=? AND revision=? AND sha256=? AND verified=0 AND EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=? AND lease_token=? AND lease_until>?) AND "+matches()+" RETURNING file_id").bind(...params,account,lease,epoch(),...guard()).first();if(!q)throw invalid();
    const put=await invoke('put-object',{...args,bytes});if(put.state!=='ready'||put.fileId!==o.file_id)throw invalid();
    return await pending(kind+'-read');
   }
   if(phase!==kind+'-read'||!o.attempted)throw invalid();
   const read=await invoke('get-object',args),back=storedBytes(read.bytes);
   if(read.fileId!==o.file_id||!back||back.length!==base.size||await digest(back)!==base.sha256||!sameBytes(back,bytes))throw invalid();
   await current();
   const check=await db.prepare("UPDATE portal_server_profile_objects SET verified=1 WHERE account_id=? AND kind=? AND revision=? AND sha256=? AND file_id=? AND EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=? AND lease_token=? AND lease_until>?) AND "+matches()+" RETURNING file_id").bind(...params,o.file_id,account,lease,epoch(),...guard()).first();if(!check)throw invalid();
   return await pending(next);
  }
  let avatar=oldAvatar;
  if(wantsPhoto&&nextPhoto===null)avatar=null;
  else if(needsAvatar){
   const plan=await objectPlan('avatar',avatarRevision,nextPhoto.mime,nextPhoto.bytes);
   if(phase.startsWith('avatar-'))return await objectPhase('avatar',plan,'profile-select');
   avatar=pointer(plan);
  }
  const manifest=textBytes(JSON.stringify({schema:1,accountId:account,profileRevision:revision,avatarRevision,username:nextUsername,avatar})+'\n');
  const plan=await objectPlan('profile',revision,'application/json',manifest);
  if(phase.startsWith('profile-'))return await objectPhase('profile',plan,'publish');
  if(phase!=='publish')throw invalid();
  const saved=pointer(plan);
  // Reverify the manifest bytes/ACL immediately before the publication CAS;
  // the avatar was hash-verified in its own healthy phase. No more writes.
  const read=await invoke('get-object',{...plan.base,fileId:saved.fileId}),back=storedBytes(read.bytes);
  if(read.fileId!==saved.fileId||!back||!sameBytes(back,manifest)||await digest(back)!==saved.sha256)throw invalid();
  if(avatar){
   // Reverify exact avatar bytes/ACL immediately before final publication, too.
   const v=await invoke('get-object',{folderId,kind:'avatar',...avatar}),bytes=storedBytes(v.bytes);
   if(v.fileId!==avatar.fileId||!bytes||bytes.length!==avatar.size||await digest(bytes)!==avatar.sha256||!validAvatar(avatar.mime,bytes))throw invalid();
  }
  await current();if(expires<=epoch())throw conflict();
  // Current grant, exact previous central and legacy versions, live lease;
  // one guarded publication, with no BLOB or external identifiers in response.
  const q=await db.prepare("UPDATE portal_server_profiles SET username=?,profile_revision=?,avatar_revision=?,manifest_id=?,manifest_sha256=?,manifest_size=?,avatar_id=?,avatar_sha256=?,avatar_size=?,avatar_mime=?,updated=?,operation_token_hash=NULL,operation_hash=NULL,operation_phase=NULL,operation_expires=0 WHERE account_id=? AND lease_token=? AND lease_until>? AND profile_revision IS ? AND COALESCE((SELECT profile_revision FROM portal_key_account_profiles WHERE account_id=?),0)=? AND "+matches()+" RETURNING account_id").bind(nextUsername,revision,avatarRevision,saved.fileId,saved.sha256,saved.size,avatar?.fileId??null,avatar?.sha256??null,avatar?.size??null,avatar?.mime??null,epoch(),account,lease,epoch(),previous,account,legacyRev,...guard()).first();
  if(!q||!await recheck())throw invalid();
  await flushPointerOutbox(env,db,'portal');
  if(!await recheck())throw invalid();
  return {username:nextUsername,hasAvatar:!!avatar};
 }catch(e){
  // Explicit restart rechecks the exact reservation, not another action. An
  // uncommitted generated ID can be retried only after exact absence.
  if(operationStarted)await db.prepare('UPDATE portal_server_profiles SET operation_token_hash=NULL,operation_hash=NULL,operation_phase=NULL,operation_expires=0 WHERE account_id=? AND lease_token=?').bind(account,lease).run();
  throw e;
 }finally{await db.prepare('UPDATE portal_server_profiles SET lease_token=NULL,lease_until=0 WHERE account_id=? AND lease_token=?').bind(account,lease).run()}
}
