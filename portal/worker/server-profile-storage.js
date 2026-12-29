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
// Every user mutation has a single account-scoped CAS publication; no
// ambiguous external operation is replayed. Only verified readback can
// resume a previous attempt. Old unreferenced blobs remain private.
export async function writeServerProfile(env,a,change,recheck,session,dep){
 if(!serverProfileEnabled(env)||!accountID.test(a?.id||'')||!positive(a.revision)||!hex(session)||typeof a.key_created!=='string'||!a.key_created||a.key_created.length>100||typeof recheck!=='function'||!await recheck())throw invalid();
 const db=env.WORKFLOW_DB,account=a.id,api=storage(env,dep),lease=crypto.randomUUID(),begin=epoch();
 const matches=()=>"EXISTS(SELECT 1 FROM portal_key_accounts a JOIN portal_key_sessions s ON s.account_id=a.id WHERE a.id=? AND a.revision=? AND a.status=? AND s.id=? AND s.key_created=? AND s.expires>?)";
 const guard=()=>[account,a.revision,a.status,session,a.key_created,epoch()];
 await db.prepare("INSERT OR IGNORE INTO portal_server_profiles(account_id,updated) SELECT ?,? WHERE "+matches()).bind(account,begin,...guard()).run();
 const locked=await db.prepare("UPDATE portal_server_profiles SET lease_token=?,lease_until=? WHERE account_id=? AND lease_until<=? AND "+matches()+" RETURNING account_id").bind(lease,begin+180,account,begin,...guard()).first();
 if(!locked)throw invalid();
 const current=async()=>{
  if(!await recheck())throw invalid();
  const r=await serverProfileRow(db,account);
  if(!r||r.lease_token!==lease||r.lease_until<=epoch())throw invalid();
  return r;
 };
 const set=async(sql,values)=>{await current();const q=await db.prepare("UPDATE portal_server_profiles SET "+sql+" WHERE account_id=? AND lease_token=? AND lease_until>? AND "+matches()+" RETURNING account_id").bind(...values,account,lease,epoch(),...guard()).first();if(!q)throw invalid()};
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
  if(prior&&!changed)return {username:prior.username,hasAvatar:!!prior.avatar_id};
  const revision=prior?prior.profile_revision+1:legacy?legacy.profile_revision+Number(changed):1;
  const avatarRevision=prior?prior.avatar_revision+Number(photoChanged):legacy?legacy.avatar_revision+Number(photoChanged):1;
  if(!positive(revision)||!positive(avatarRevision))throw invalid();
  const identity=await api.serverStorageIdentity();if(identity?.ready!==true||!hex(identity.identity)||!Number.isSafeInteger(identity.availableBytes)||identity.availableBytes<0||row.storage_identity&&row.storage_identity!==identity.identity)throw invalid();
  const expectedIdentity=identity.identity,scope={accountId:account};
  if(!row.storage_identity)await set('storage_identity=?',[expectedIdentity]);
  const invoke=async(verb,args={})=>{const r=await current();if(r.storage_identity!==expectedIdentity)throw invalid();const v=await api.serverStorageProfile(scope,verb,{...args,expectedIdentity});if(v?.identity!==expectedIdentity)throw invalid();return v};
  row=await current();let folderId=row.folder_id;
  if(!folderId){
   const ready=await invoke('prepare');if(ready.state!=='missing'||ready.folderId!==undefined)throw invalid();
   const reserved=await invoke('reserve');if(!id(reserved.folderId))throw invalid();
   folderId=reserved.folderId;await set('folder_id=?',[folderId]);
  }
  row=await current();const observed=await invoke('inspect',{folderId});
  if(observed?.state!=='ready'||observed.folderId!==folderId){
   if(observed.state!=='missing'||observed.folderId!==undefined&&observed.folderId!==folderId||row.folder_attempted||identity.availableBytes===0)throw invalid();
   await set('folder_attempted=1',[]);
   const made=await invoke('create',{folderId});if(made.state!=='ready'||made.folderId!==folderId)throw invalid();
   const seen=await invoke('inspect',{folderId});if(seen.state!=='ready'||seen.folderId!==folderId)throw invalid();
  }
  async function immutable(kind,rev,mime,bytes){
   const sha256=await digest(bytes),size=bytes.length,base={folderId,kind,revision:rev,sha256,size,mime};
   const params=[account,kind,rev,sha256],sql='SELECT * FROM portal_server_profile_objects WHERE account_id=? AND kind=? AND revision=? AND sha256=?';
   let o=await db.prepare(sql).bind(...params).first();
   if(!o){
    if(identity.availableBytes<size)throw invalid();
    const reserved=await invoke('reserve-object',base);if(!id(reserved.fileId))throw invalid();
    await current();
    const q=await db.prepare("INSERT INTO portal_server_profile_objects(account_id,kind,revision,sha256,size,mime,file_id) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=? AND lease_token=? AND lease_until>?) AND "+matches()+" RETURNING file_id").bind(...params,size,mime,reserved.fileId,account,lease,epoch(),...guard()).first();
    if(!q)throw invalid();o=await db.prepare(sql).bind(...params).first();
   }
   if(!o||!id(o.file_id)||o.size!==size||o.mime!==mime)throw invalid();
   const args={...base,fileId:o.file_id};
   if(!o.attempted){
    await current();
    const q=await db.prepare("UPDATE portal_server_profile_objects SET attempted=1 WHERE account_id=? AND kind=? AND revision=? AND sha256=? AND attempted=0 AND EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=? AND lease_token=? AND lease_until>?) AND "+matches()+" RETURNING file_id").bind(...params,account,lease,epoch(),...guard()).first();if(!q)throw invalid();
    const put=await invoke('put-object',{...args,bytes});if(put.state!=='ready'||put.fileId!==o.file_id)throw invalid();
   }
   const read=await invoke('get-object',args),back=storedBytes(read.bytes);
   if(read.fileId!==o.file_id||!back||back.length!==size||await digest(back)!==sha256||!sameBytes(back,bytes))throw invalid();
   await current();
   const check=await db.prepare("UPDATE portal_server_profile_objects SET verified=1 WHERE account_id=? AND kind=? AND revision=? AND sha256=? AND file_id=? AND EXISTS(SELECT 1 FROM portal_server_profiles WHERE account_id=? AND lease_token=? AND lease_until>?) AND "+matches()+" RETURNING file_id").bind(...params,o.file_id,account,lease,epoch(),...guard()).first();if(!check)throw invalid();
   return {fileId:o.file_id,revision:rev,sha256,size,mime};
  }
  let avatar=oldAvatar;
  if(wantsPhoto&&nextPhoto===null)avatar=null;
  else if(nextPhoto&&(!prior||photoChanged))avatar=await immutable('avatar',avatarRevision,nextPhoto.mime,nextPhoto.bytes);
  else if(prior&&wantsPhoto&&!photoChanged)avatar=oldAvatar;
  const manifest=textBytes(JSON.stringify({schema:1,accountId:account,profileRevision:revision,avatarRevision,username:nextUsername,avatar})+'\n');
  const saved=await immutable('profile',revision,'application/json',manifest);
  await current();
  const previous=prior?.profile_revision??null,legacyRev=legacyRow?.profile_revision??0;
  // Current grant, exact previous central and legacy versions, live lease;
  // one guarded publication, with no BLOB or external identifiers in response.
  const q=await db.prepare("UPDATE portal_server_profiles SET username=?,profile_revision=?,avatar_revision=?,manifest_id=?,manifest_sha256=?,manifest_size=?,avatar_id=?,avatar_sha256=?,avatar_size=?,avatar_mime=?,updated=? WHERE account_id=? AND lease_token=? AND lease_until>? AND profile_revision IS ? AND COALESCE((SELECT profile_revision FROM portal_key_account_profiles WHERE account_id=?),0)=? AND "+matches()+" RETURNING account_id").bind(nextUsername,revision,avatarRevision,saved.fileId,saved.sha256,saved.size,avatar?.fileId??null,avatar?.sha256??null,avatar?.size??null,avatar?.mime??null,epoch(),account,lease,epoch(),previous,account,legacyRev,...guard()).first();
  if(!q||!await recheck())throw invalid();
  await flushPointerOutbox(env,db,'portal');
  if(!await recheck())throw invalid();
  return {username:nextUsername,hasAvatar:!!avatar};
 }finally{await db.prepare('UPDATE portal_server_profiles SET lease_token=NULL,lease_until=0 WHERE account_id=? AND lease_token=?').bind(account,lease).run()}
}
