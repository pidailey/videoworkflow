// Private named Worker RPC. The Console owns authorization, source receipt,
// and exact run binding; this bridge only holds the existing provider secret.
// No public fetch route, arbitrary provider execution, file bytes or logs.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {createHash,randomBytes} from 'node:crypto';
import {driveProviderCredentials} from './drive-provider-config.js';
import {workflowOwnerEmail} from './portal-user-admin.js';
import {connectionDigest} from './composio-drive-webhook.js';
import {driveHookStatus,bootstrapDriveHook,runDriveWake} from './drive-hook-runtime.js';
import {pushPointerBatch} from './pointer-index.js';
import {serverStorageIdentity,serverStorageRun,serverStorageProfile,serverStorageArtifact,serverStorageRelay,serverStorageHandoff,serverStorageStyle,serverStorageUploadView} from './server-storage-provider.js';
const ORIGIN='https://backend.composio.dev';
const PID=/^googledrive_[A-Za-z0-9_-]{1,128}$/;
const DRIVE_ID=/^[-_A-Za-z0-9]{1,180}$/;
const FOLDER='application/vnd.google-apps.folder';
const FILE_FIELDS='id,name,mimeType,ownedByMe,shared,trashed,parents,description';
const KEY_FIELDS='id,name,mimeType,parents,ownedByMe,shared,trashed,size,sha256Checksum,md5Checksum';
const PERM_FIELDS='nextPageToken,permissions(id,type,role,emailAddress,allowFileDiscovery)';
const FIND_FIELDS='nextPageToken,incompleteSearch,files('+FILE_FIELDS+')';
const id=x=>typeof x==='string'&&DRIVE_ID.test(x);
const profile=x=>typeof x==='string'&&PID.test(x);
const str=(v,n)=>typeof v==='string'&&v.length<=n?v:null;
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).sort().join(',')===keys;
const denied=()=>Error('Private Drive provider unavailable or operation outside scope.');
const configured=e=>driveProviderCredentials(e)!==null;
const email=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&x===x.toLowerCase();
async function readJson(env,path,opts,fetcher){
 const creds=driveProviderCredentials(env);if(!creds)throw denied();
 const r=await fetcher(ORIGIN+path,{...opts,headers:{...opts.headers,'x-api-key':creds.key},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw denied();
 const body=await r.text();if(body.length>256000)throw denied();
 try{return JSON.parse(body)}catch{throw denied()}
}
export async function listDriveAccounts(env,fetcher=fetch){
 const creds=driveProviderCredentials(env);if(!creds)throw denied();
 let list=[],cursor=null;
 for(let page=0;page<3;page++){
  const q=new URLSearchParams({toolkit_slugs:'googledrive',user_ids:creds.user,limit:'100',account_type:'PRIVATE',...(creds.dedicated?{auth_config_ids:creds.config}:{})});if(cursor)q.set('cursor',cursor);
  const d=await readJson(env,'/api/v3/connected_accounts?'+q,{},fetcher);
  if(!Array.isArray(d?.items))throw denied();
  for(const a of d.items){
   if(a.user_id!==creds.user||a.toolkit?.slug!=='googledrive'||creds.dedicated&&(a.auth_config?.id!==creds.config||Object.hasOwn(a.auth_config,'is_disabled')&&a.auth_config.is_disabled!==false)||[a.account_type,a.experimental?.account_type].some(type=>type!==undefined&&String(type).toUpperCase()!=='PRIVATE'))throw denied();
   if(String(a.status).toLowerCase()!=='active'||a.is_disabled)continue;
   if(!profile(a.word_id)||typeof a.id!=='string'||a.id.length<1||a.id.length>200)throw denied();
   list.push({id:a.id,word_id:a.word_id,alias:str(a.alias,150)||''});if(list.length>12)throw denied();
  }
  if(!d.next_cursor){
   if(new Set(list.map(a=>a.id)).size!==list.length||new Set(list.map(a=>a.word_id)).size!==list.length)throw denied();return list
  }
  if(typeof d.next_cursor!=='string'||d.next_cursor.length>500||d.next_cursor===cursor)throw denied();cursor=d.next_cursor;
 }
 throw denied();
}
async function invoke(env,a,slug,args,fetcher){
 const creds=driveProviderCredentials(env);if(!creds)throw denied();
 const d=await readJson(env,'/api/v3.1/tools/execute/'+slug,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({user_id:creds.user,connected_account_id:a.id,arguments:args})},fetcher);
 if(d?.successful!==true||d.error||!object(d.data))throw denied();return d.data;
}
const metaArgs=(fileId,fields=FILE_FIELDS)=>({fileId,fields});
const permsArgs=fileId=>({fileId,fields:PERM_FIELDS,pageSize:100});
const root=m=>m?.name==='subhajit-workflow'&&id(m.id)&&m.mimeType===FOLDER&&m.ownedByMe===true&&m.shared===false&&m.trashed===false;
const managed=(m,folderId)=>m?.id===folderId&&m.mimeType===FOLDER&&m.ownedByMe===true&&m.trashed===false&&Array.isArray(m.parents)&&m.parents.length===1&&id(m.parents[0])&&m.parents[0]!==folderId&&validMarker(m.name,m.description);
function validMarker(name,description){
 const match=/^Pidailey managed run ([a-z0-9][a-z0-9-]{0,63})\/([A-Za-z0-9][A-Za-z0-9_-]{0,99}) ([a-f0-9]{32})$/.exec(description||'');
 return !!match&&name===(match[1]==='video'?match[2]:match[1]+'--'+match[2])&&(match[1]==='video'||/^[a-z0-9][a-z0-9-]{0,63}$/.test(match[2]));
}
function validOperation(slug,args){
 if(!object(args))return false;
 if(slug==='GOOGLEDRIVE_GET_ABOUT')return exact(args,'fields')&&args.fields==='user(emailAddress)';
 if(slug==='GOOGLEDRIVE_GET_FILE_METADATA')return exact(args,'fields,fileId')&&id(args.fileId)&&[FILE_FIELDS,KEY_FIELDS].includes(args.fields);
 if(slug==='GOOGLEDRIVE_LIST_PERMISSIONS')return exact(args,'fields,fileId,pageSize')&&id(args.fileId)&&args.fields===PERM_FIELDS&&args.pageSize===100;
 if(slug==='GOOGLEDRIVE_FIND_FILE')return exact(args,'fields,pageSize,q')&&args.fields===FIND_FIELDS&&args.pageSize===100&&typeof args.q==='string'&&/^trashed = false and mimeType = 'application\/vnd\.google-apps\.folder' and '[-_A-Za-z0-9]{1,180}' in parents and name = '[A-Za-z0-9][A-Za-z0-9_-]{0,164}'$/.test(args.q);
 if(slug==='GOOGLEDRIVE_CREATE_FILE')return exact(args,'description,fields,mimeType,name,parents')&&args.mimeType===FOLDER&&args.fields==='id'&&Array.isArray(args.parents)&&args.parents.length===1&&id(args.parents[0])&&validMarker(args.name,args.description);
 if(slug==='GOOGLEDRIVE_CREATE_PERMISSION')return exact(args,'allow_file_discovery,file_id,role,type')&&id(args.file_id)&&args.type==='anyone'&&args.role==='reader'&&args.allow_file_discovery===false;
 if(slug==='GOOGLEDRIVE_TRASH_FILE')return exact(args,'fields,file_id')&&id(args.file_id)&&args.fields==='id,trashed';
 return false;
}
function projectMetadata(m,fields){
 if(!object(m))throw denied();
 const allowed=(fields===KEY_FIELDS?KEY_FIELDS:FILE_FIELDS).split(',');
 return Object.fromEntries(allowed.filter(k=>Object.hasOwn(m,k)).map(k=>{
  const v=m[k];
  if(k==='parents'){if(!Array.isArray(v)||v.length>20||v.some(x=>!id(x)))throw denied()}
  else if(k==='size'){if(typeof v!=='number'&&typeof v!=='string'||!/^\d{1,20}$/.test(String(v)))throw denied()}
  else if(['ownedByMe','shared','trashed'].includes(k)){if(typeof v!=='boolean')throw denied()}
  else if(typeof v!=='string'||v.length>240)throw denied();
  return [k,v]
 }));
}
function pageToken(data){
 if(data.nextPageToken===undefined||data.nextPageToken===null||data.nextPageToken==='')return {};
 if(typeof data.nextPageToken!=='string'||data.nextPageToken.length>500)throw denied();
 return {nextPageToken:data.nextPageToken};
}
function projectPermissions(data){
 if(!Array.isArray(data.permissions)||data.permissions.length>100)throw denied();
 return {permissions:data.permissions.map(x=>{
  if(!object(x))throw denied();const out={};for(const k of ['id','type','role','emailAddress','allowFileDiscovery'])if(Object.hasOwn(x,k)){
   const v=x[k];if(k==='allowFileDiscovery'?typeof v!=='boolean':typeof v!=='string'||v.length>300)throw denied();out[k]=v;
  }return out;
 }),...pageToken(data)};
}
async function verifyManagedRoot(env,a,folder,fetcher){
 const m=await invoke(env,a,'GOOGLEDRIVE_GET_FILE_METADATA',metaArgs(folder),fetcher);
 if(!root(m)||m.id!==folder)throw denied();
 const about=await invoke(env,a,'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher),mail=String(about.user?.emailAddress||'').trim().toLowerCase();
 if(!email(mail))throw denied();
 const perms=await invoke(env,a,'GOOGLEDRIVE_LIST_PERMISSIONS',permsArgs(folder),fetcher);
 if(perms.nextPageToken||!Array.isArray(perms.permissions)||perms.permissions.length!==1||!perms.permissions.some(p=>p.type==='user'&&p.role==='owner'&&String(p.emailAddress).toLowerCase()===mail))throw denied();
}
export async function driveOperation(env,account,slug,args,fetcher=fetch){
 if(!exact(account,'id,word_id')||typeof account.id!=='string'||!profile(account.word_id)||!validOperation(slug,args))throw denied();
 const matches=(await listDriveAccounts(env,fetcher)).filter(a=>a.id===account.id&&a.word_id===account.word_id);
 if(matches.length!==1)throw denied();const a=matches[0];
 // Never create outside the exact owned private root or grant/trash arbitrary
 // user files. The Console also enforces current registered ownership and
 // immutable run receipt immediately before calling this private boundary.
 if(slug==='GOOGLEDRIVE_CREATE_FILE')await verifyManagedRoot(env,a,args.parents[0],fetcher);
 if(['GOOGLEDRIVE_CREATE_PERMISSION','GOOGLEDRIVE_TRASH_FILE'].includes(slug)){
  const m=await invoke(env,a,'GOOGLEDRIVE_GET_FILE_METADATA',metaArgs(args.file_id),fetcher);
  if(!managed(m,args.file_id))throw denied();
  await verifyManagedRoot(env,a,m.parents[0],fetcher);
 }
 const d=await invoke(env,a,slug,args,fetcher);
 if(slug==='GOOGLEDRIVE_GET_ABOUT'){const mail=String(d.user?.emailAddress||'').trim().toLowerCase();if(!email(mail))throw denied();return {user:{emailAddress:mail}}}
 if(slug==='GOOGLEDRIVE_GET_FILE_METADATA')return projectMetadata(d,args.fields);
 if(slug==='GOOGLEDRIVE_LIST_PERMISSIONS')return projectPermissions(d);
 if(slug==='GOOGLEDRIVE_FIND_FILE'){
  if(!Array.isArray(d.files)||d.files.length>100||d.incompleteSearch!==undefined&&typeof d.incompleteSearch!=='boolean')throw denied();
  return {files:d.files.map(x=>projectMetadata(x,FILE_FIELDS)),incompleteSearch:d.incompleteSearch===true,...pageToken(d)};
 }
 if(slug==='GOOGLEDRIVE_CREATE_FILE'){if(!id(d.id))throw denied();return {id:d.id}}
 if(slug==='GOOGLEDRIVE_TRASH_FILE')return {id:id(d.id)?d.id:args.file_id,trashed:d.trashed===true};
 // Permission response is not approval; the caller independently reads the
 // exact metadata and ACL back. Never return raw provider messages.
 return {ok:true};
}
// Logical Console ids are stable across provider project migrations. The
// new private provider alias is a transport identity, NOT an account grant.
// Resolve only an exact unique verified Drive email and the same registered
// private root + key file + owner-only ACL; do not read file contents.
function privateOwner(permissions,ownerEmail){
 return !permissions?.nextPageToken&&Array.isArray(permissions?.permissions)&&permissions.permissions.length===1&&permissions.permissions[0].type==='user'&&permissions.permissions[0].role==='owner'&&String(permissions.permissions[0].emailAddress||'').toLowerCase()===ownerEmail;
}
function validRegistrations(registrations){
 return Array.isArray(registrations)&&registrations.length<=12&&new Set(registrations.map(r=>r?.profile)).size===registrations.length&&new Set(registrations.map(r=>r?.email)).size===registrations.length&&new Set(registrations.map(r=>r?.folder_id)).size===registrations.length&&new Set(registrations.map(r=>r?.key_file_id)).size===registrations.length&&registrations.every(r=>exact(r,'email,folder_id,key_file_id,profile')&&profile(r.profile)&&email(r.email)&&id(r.folder_id)&&id(r.key_file_id)&&r.folder_id!==r.key_file_id);
}
async function verifiedRegistrations(env,registrations,fetcher){
 if(!validRegistrations(registrations))throw denied();
 if(!registrations.length)return [];
 const creds=driveProviderCredentials(env);if(!creds)throw denied();
 const accounts=await listDriveAccounts(env,fetcher);
 // At most three private-list pages and one about per candidate, then four
 // metadata/ACL reads per registration. Leave room within Free Workers'
 // per-invocation provider request budget; fail closed instead of truncating.
 const verified=await Promise.all(accounts.map(async a=>{
  const about=await invoke(env,a,'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher);
  const mail=String(about.user?.emailAddress||'').trim().toLowerCase();if(!email(mail))throw denied();
  return {a,mail};
 }));
 const mapped=[];
 for(const r of registrations){
  const exactAlias=verified.find(x=>x.a.word_id===r.profile);
  if(exactAlias&&exactAlias.mail!==r.email)throw denied();
  const matches=verified.filter(x=>x.mail===r.email);
  // A disconnected old registry entry remains in Console and retains its
  // stored grant, but it cannot resolve a token without an active provider
  // identity. Do not let an unrelated inactive entry block current users.
  if(!matches.length)continue;
  if(matches.length!==1||!creds.dedicated&&!exactAlias)throw denied();
  mapped.push({r,a:matches[0].a});
 }
 if(3+accounts.length+4*mapped.length>45)throw denied();
 return Promise.all(mapped.map(async ({r,a})=>{
  const [rootMeta,keyMeta,rootAcl,keyAcl]=await Promise.all([
   invoke(env,a,'GOOGLEDRIVE_GET_FILE_METADATA',metaArgs(r.folder_id),fetcher),
   invoke(env,a,'GOOGLEDRIVE_GET_FILE_METADATA',metaArgs(r.key_file_id,KEY_FIELDS),fetcher),
   invoke(env,a,'GOOGLEDRIVE_LIST_PERMISSIONS',permsArgs(r.folder_id),fetcher),
   invoke(env,a,'GOOGLEDRIVE_LIST_PERMISSIONS',permsArgs(r.key_file_id),fetcher)
  ]);
  if(!root(rootMeta)||rootMeta.id!==r.folder_id||!privateOwner(rootAcl,r.email)||!privateOwner(keyAcl,r.email))throw denied();
  const m=keyMeta;
  if(m?.id!==r.key_file_id||!['auth.subhajitkey','key.subhajitkey'].includes(m.name)||!['application/octet-stream','text/plain'].includes(m.mimeType)||!Array.isArray(m.parents)||m.parents.length!==1||m.parents[0]!==r.folder_id||m.ownedByMe!==true||m.shared!==false||m.trashed!==false||!['43','44','45'].includes(String(m.size)))throw denied();
  const sha=typeof m.sha256Checksum==='string'&&/^[0-9a-f]{64}$/i.test(m.sha256Checksum)?m.sha256Checksum.toLowerCase():null;
  const md5=typeof m.md5Checksum==='string'&&/^[0-9a-f]{32}$/i.test(m.md5Checksum)?m.md5Checksum.toLowerCase():null;
  if(!sha&&!md5)throw denied();
  return {account:{id:a.id,word_id:a.word_id,registeredProfile:r.profile},metadata:{profile:r.profile,size:Number(m.size),sha,md5}};
 }));
}
export async function keyMetadata(env,registrations,fetcher=fetch){
 return (await verifiedRegistrations(env,registrations,fetcher)).map(r=>r.metadata);
}
export async function registeredDriveAccount(env,registration,fetcher=fetch){
 const matches=await verifiedRegistrations(env,[registration],fetcher);if(matches.length!==1)throw denied();return matches[0].account;
}
// Discover the exact approved private Auth Config roster for pending
// enrollment. The logical Console registry is not rewritten here.
export async function discoverDriveIdentities(env,fetcher=fetch){
 const creds=driveProviderCredentials(env);if(!creds?.dedicated)return {configured:false,identities:[]};
 const list=await listDriveAccounts(env,fetcher),identities=await Promise.all(list.map(async a=>{
  const about=await invoke(env,a,'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher);
  const verified=String(about.user?.emailAddress||'').trim().toLowerCase();
  if(!email(verified))throw denied();return {profile:a.word_id,email:verified}
 }));
 if(new Set(identities.map(x=>x.email)).size!==identities.length)throw denied();
 return {configured:true,authConfig:creds.config,identities};
}
// New 256-bit tokens only use the explicitly versioned high-entropy proof;
// the existing 600k PBKDF2 verifier is never regenerated or weakened.
const provisionScheme='sha256-token-v2',epoch=()=>Math.floor(Date.now()/1000);
const digest=(algorithm,value)=>createHash(algorithm).update(value).digest('hex');
function tokenMaterial(ownerEmail){
 const raw=randomBytes(32).toString('base64url'),salt=digest('sha256','Pidailey Drive key v1:'+ownerEmail);
 const proof=createHash('sha256').update('Pidailey Drive token v2:'+salt+'\0'+raw).digest('base64url');
 return {raw,verifier:digest('sha256',proof),
  sha43:digest('sha256',raw),sha44:digest('sha256',raw+'\n'),sha45:digest('sha256',raw+'\r\n'),
  md543:digest('md5',raw),md544:digest('md5',raw+'\n'),md545:digest('md5',raw+'\r\n')};
}
const enrollmentId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x);
const configOwner=workflowOwnerEmail;
async function exactFind(env,a,parent,name,fetcher){
 if(!id(parent)||!['subhajit-workflow','auth.subhajitkey','key.subhajitkey'].includes(name))throw denied();
 const data=await invoke(env,a,'GOOGLEDRIVE_FIND_FILE',{q:"trashed = false and name = '"+name+"' and '"+parent+"' in parents",fields:'nextPageToken,incompleteSearch,files(id,name,mimeType,parents,ownedByMe,shared,trashed,size,sha256Checksum,md5Checksum,description)',pageSize:100,corpora:'user'},fetcher);
 if(data.nextPageToken||data.incompleteSearch||!Array.isArray(data.files)||data.files.length>1)throw denied();
 return data.files[0]||null;
}
async function verifyPrivateRoot(env,a,rootId,parent,ownerEmail,fetcher){
 const [m,p]=await Promise.all([invoke(env,a,'GOOGLEDRIVE_GET_FILE_METADATA',metaArgs(rootId),fetcher),invoke(env,a,'GOOGLEDRIVE_LIST_PERMISSIONS',permsArgs(rootId),fetcher)]);
 if(!root(m)||m.id!==rootId||!Array.isArray(m.parents)||m.parents.length!==1||m.parents[0]!==parent||!privateOwner(p,ownerEmail))throw denied();return m;
}
async function verifyNewKey(env,a,fileId,rootId,ownerEmail,journal,fetcher){
 const [m,p]=await Promise.all([invoke(env,a,'GOOGLEDRIVE_GET_FILE_METADATA',metaArgs(fileId,KEY_FIELDS),fetcher),invoke(env,a,'GOOGLEDRIVE_LIST_PERMISSIONS',permsArgs(fileId),fetcher)]);
 const size=String(m?.size),sha=typeof m?.sha256Checksum==='string'?m.sha256Checksum.toLowerCase():null,md5=typeof m?.md5Checksum==='string'?m.md5Checksum.toLowerCase():null;
 if(m?.id!==fileId||m.name!=='auth.subhajitkey'||!['application/octet-stream','text/plain'].includes(m.mimeType)||!Array.isArray(m.parents)||m.parents.length!==1||m.parents[0]!==rootId||m.ownedByMe!==true||m.shared!==false||m.trashed!==false||!privateOwner(p,ownerEmail)||!['43','44','45'].includes(size)||!journal.verifier||!(sha?/^[0-9a-f]{64}$/.test(sha)&&sha===journal['sha'+size]:/^[0-9a-f]{32}$/.test(md5||'')&&md5===journal['md5'+size]))throw denied();
 return m;
}
// Named private enrollment operation. The Console verifies no old registry
// or revoked generation exists before calling; this Worker separately
// proves connection/owner authorization, live exact Auth Config identity,
// private folder/file ACL and one durable lease, before any mutation.
export async function provisionDriveEnrollment(env,requestedId,fetcher=fetch){
 const creds=driveProviderCredentials(env),owner=configOwner(env),db=env.WORKFLOW_DB;
 if(!db||!owner||!creds?.dedicated||!enrollmentId(requestedId))throw denied();
 const now=epoch(),enrollment=await db.prepare("SELECT id,email,provider_profile,auth_config_id,revision FROM portal_drive_enrollments WHERE id=? AND status='accepted' AND last_seen>=? AND key_ready_at IS NULL").bind(requestedId,now-40*60).first();
 if(!enrollment||enrollment.email===owner||!email(enrollment.email)||enrollment.auth_config_id!==creds.config||!profile(enrollment.provider_profile))throw denied();
 const accounts=await listDriveAccounts(env,fetcher),verified=await Promise.all(accounts.map(async a=>{
  const about=await invoke(env,a,'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher),mail=String(about.user?.emailAddress||'').trim().toLowerCase();if(!email(mail))throw denied();return {a,mail};
 }));
 const matches=verified.filter(x=>x.mail===enrollment.email);
 if(matches.length!==1||matches[0].a.word_id!==enrollment.provider_profile)throw denied();
 const a=matches[0].a,lease=randomBytes(16).toString('hex');
 await db.prepare('INSERT OR IGNORE INTO portal_drive_provisioning(enrollment_id,email,auth_config_id,updated) VALUES(?,?,?,?)').bind(enrollment.id,enrollment.email,enrollment.auth_config_id,now).run();
 const locked=await db.prepare("UPDATE portal_drive_provisioning SET lease_token=?,lease_until=?,updated=? WHERE enrollment_id=? AND email=? AND auth_config_id=? AND lease_until<=? AND EXISTS(SELECT 1 FROM portal_drive_enrollments e WHERE e.id=? AND e.revision=? AND e.status='accepted' AND e.key_ready_at IS NULL) RETURNING enrollment_id").bind(lease,now+180,now,enrollment.id,enrollment.email,enrollment.auth_config_id,now,enrollment.id,enrollment.revision).first();
 if(!locked)throw denied();
 let uncertain=false;
 const current=async()=>{
  const row=await db.prepare("SELECT j.* FROM portal_drive_provisioning j JOIN portal_drive_enrollments e ON e.id=j.enrollment_id AND e.email=j.email AND e.auth_config_id=j.auth_config_id WHERE j.enrollment_id=? AND j.lease_token=? AND j.lease_until>? AND e.revision=? AND e.status='accepted' AND e.provider_profile=? AND e.key_ready_at IS NULL").bind(enrollment.id,lease,epoch(),enrollment.revision,enrollment.provider_profile).first();
  if(!row)throw denied();return row;
 };
 const update=async(sql,args)=>{
  await current();
  const r=await db.prepare(sql+" WHERE enrollment_id=? AND lease_token=? AND lease_until>? AND EXISTS(SELECT 1 FROM portal_drive_enrollments e WHERE e.id=? AND e.status='accepted' AND e.revision=? AND e.key_ready_at IS NULL)").bind(...args,enrollment.id,lease,epoch(),enrollment.id,enrollment.revision).run();
  if(r.meta?.changes!==1)throw denied();
 };
 try{
  let journal=await current();
  const myRoot=await invoke(env,a,'GOOGLEDRIVE_GET_FILE_METADATA',metaArgs('root','id,name,mimeType,ownedByMe,shared,trashed,parents,description'),fetcher);
  if(!id(myRoot?.id)||myRoot.mimeType!==FOLDER||myRoot.ownedByMe!==true||myRoot.trashed!==false)throw denied();
  const marker='Pidailey private workflow root '+enrollment.id;
  let r=await exactFind(env,a,myRoot.id,'subhajit-workflow',fetcher);
  if(!r){
   if(journal.root_intent||journal.root_id)throw denied(); // ambiguous previous create, reconcile only
   await update('UPDATE portal_drive_provisioning SET root_intent=1,updated=?',[epoch()]);
   uncertain=true;
   await invoke(env,a,'GOOGLEDRIVE_CREATE_FILE',{name:'subhajit-workflow',mimeType:FOLDER,parents:[myRoot.id],description:marker,fields:'id'},fetcher);
   r=await exactFind(env,a,myRoot.id,'subhajit-workflow',fetcher);if(!r)throw denied();
  }
  if(!id(r.id)||journal.root_id&&journal.root_id!==r.id)throw denied();
  const rootMeta=await verifyPrivateRoot(env,a,r.id,myRoot.id,enrollment.email,fetcher);
  if((journal.root_intent||uncertain)&&!journal.root_id&&rootMeta.description!==marker)throw denied();
  if(!journal.root_id)await update('UPDATE portal_drive_provisioning SET root_id=?,updated=?',[r.id,epoch()]);
  uncertain=false;journal=await current();
  let file=await exactFind(env,a,r.id,'auth.subhajitkey',fetcher);
  if(await exactFind(env,a,r.id,'key.subhajitkey',fetcher))throw denied();
  if(!file){
   if(journal.key_intent||journal.key_file_id)throw denied(); // do not generate again after unknown send
   const regular=await invoke(env,a,'GOOGLEDRIVE_FIND_FILE',{q:"trashed = false and mimeType != '"+FOLDER+"' and '"+r.id+"' in parents",fields:'nextPageToken,incompleteSearch,files(id)',pageSize:100,corpora:'user'},fetcher);
   if(regular.nextPageToken||regular.incompleteSearch||!Array.isArray(regular.files)||regular.files.length)throw denied();
   const material=tokenMaterial(enrollment.email);
   try{
    const created=new Date().toISOString();
    await update('UPDATE portal_drive_provisioning SET key_intent=1,key_created=?,verifier=?,sha43=?,sha44=?,sha45=?,md543=?,md544=?,md545=?,updated=?',[created,material.verifier,material.sha43,material.sha44,material.sha45,material.md543,material.md544,material.md545,epoch()]);
    await current();uncertain=true;
    await invoke(env,a,'GOOGLEDRIVE_CREATE_FILE_FROM_TEXT',{file_name:'auth.subhajitkey',text_content:material.raw,mime_type:'application/octet-stream',parent_id:r.id},fetcher);
   }finally{material.raw=undefined}
   file=await exactFind(env,a,r.id,'auth.subhajitkey',fetcher);if(!file)throw denied();
  }
  journal=await current();
  if(!journal.key_intent||!id(file.id)||journal.key_file_id&&journal.key_file_id!==file.id)throw denied(); // never adopt unknown pre-existing token
  await verifyPrivateRoot(env,a,r.id,myRoot.id,enrollment.email,fetcher);
  await verifyNewKey(env,a,file.id,r.id,enrollment.email,journal,fetcher);
  await update("UPDATE portal_drive_provisioning SET key_file_id=?,status='verified',updated=?",[file.id,epoch()]);
  uncertain=false;journal=await current();
  return {enrollmentId:enrollment.id,revision:enrollment.revision,email:enrollment.email,providerProfile:enrollment.provider_profile,authConfig:enrollment.auth_config_id,folder_id:r.id,key_file_id:file.id,key_created:journal.key_created,verifier:journal.verifier,scheme:provisionScheme};
 }finally{
  await db.prepare('UPDATE portal_drive_provisioning SET lease_token=NULL,lease_until=? WHERE enrollment_id=? AND lease_token=?').bind(uncertain?epoch()+180:0,enrollment.id,lease).run();
 }
}
// The signed hook only carries an opaque target. Re-read the complete exact
// dedicated private active roster before identifying an independently verified
// email. Missing target in a successful complete roster is terminal.
export async function discoverDriveHookTarget(env,target,fetcher=fetch){
 const creds=driveProviderCredentials(env);
 if(!creds?.dedicated||typeof target!=='string'||!/^[a-f0-9]{64}$/.test(target)||!(await driveHookStatus(env)).ready)throw denied();
 const accounts=await listDriveAccounts(env,fetcher);
 const matching=(await Promise.all(accounts.map(async a=>({a,digest:await connectionDigest(a.id)})))).filter(x=>x.digest===target);
 if(matching.length>1)throw denied();
 if(!matching.length)return {configured:true,authConfig:creds.config,identities:[]};
 // Preserve the existing duplicate-email fail-closed contract against all
 // active accounts, not merely the matching transport alias.
 const verified=await Promise.all(accounts.map(async a=>{const about=await invoke(env,a,'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher),mail=String(about.user?.emailAddress||'').trim().toLowerCase();if(!email(mail))throw denied();return {profile:a.word_id,email:mail}}));
 if(new Set(verified.map(x=>x.email)).size!==verified.length)throw denied();
 const identities=verified.filter(x=>x.profile===matching[0].a.word_id);
 if(identities.length!==1)throw denied();
 return {configured:true,authConfig:creds.config,identities};
}
// The live dedicated project must independently resolve its existing private
// owner before any subscription creation or recovery. A mismatched API key,
// config or provider user cannot authorize a webhook registration.
export async function bootstrapDriveEnrollmentHook(env,fetcher=fetch){
 return bootstrapDriveHook(env,fetcher,async config=>{
  const owner=workflowOwnerEmail(env);if(!owner)return false;
  const roster=await discoverDriveIdentities(env,fetcher);
  return roster.configured===true&&roster.authConfig===config.authConfig&&roster.identities.filter(x=>x.email===owner).length===1;
 });
}
export class WorkflowDriveProvider extends WorkerEntrypoint {
 async serverStorageIdentity(){return serverStorageIdentity(this.env)}
 async serverStorageRun(scope,verb,args){return serverStorageRun(this.env,scope,verb,args)}
 // Private service binding only, no public routes or caller-provided SQL.
 async serverStoragePointers(namespace,values){return ['console','orchestrator'].includes(namespace)?pushPointerBatch(this.env,namespace,values):{status:'unavailable',accepted:[]}}
 async serverStorageProfile(scope,verb,args){return serverStorageProfile(this.env,scope,verb,args)}
 async serverStorageArtifact(scope,verb,args){return serverStorageArtifact(this.env,scope,verb,args)}
 async serverStorageRelay(scope,verb,args,stream=null){return serverStorageRelay(this.env,scope,verb,args,stream)}
 async serverStorageHandoff(scope,verb,args){return serverStorageHandoff(this.env,scope,verb,args)}
 async serverStorageUploadView(scope,verb,args){return serverStorageUploadView(this.env,scope,verb,args)}
 async serverStorageStyle(scope,verb,args){return serverStorageStyle(this.env,scope,verb,args)}
 async driveHookStatus(){return driveHookStatus(this.env)}
 async bootstrapDriveHook(){return bootstrapDriveEnrollmentHook(this.env)}
 async drainDriveWake(){return runDriveWake(this.env)}
 async discoverDriveHookTarget(target){return discoverDriveHookTarget(this.env,target)}
 async providerStatus(){try{return {configured:configured(this.env),privateAccounts:(await listDriveAccounts(this.env)).length}}catch{return {configured:false,privateAccounts:0}}}
 async listDriveAccounts(){return listDriveAccounts(this.env)}
 async discoverDriveIdentities(){return discoverDriveIdentities(this.env)}
 async provisionDriveEnrollment(id){return provisionDriveEnrollment(this.env,id)}
 async keyMetadata(registrations){return keyMetadata(this.env,registrations)}
 async registeredDriveAccount(registration){return registeredDriveAccount(this.env,registration)}
 async driveOperation(account,slug,args){return driveOperation(this.env,account,slug,args)}
}
