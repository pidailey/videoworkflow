// Private named Worker RPC. The Console owns authorization, source receipt,
// and exact run binding; this bridge only holds the existing provider secret.
// No public fetch route, arbitrary provider execution, file bytes or logs.
import {WorkerEntrypoint} from 'cloudflare:workers';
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
const configured=e=>typeof e?.WORKFLOW_COMPOSIO_API_KEY==='string'&&e.WORKFLOW_COMPOSIO_API_KEY.length>16&&typeof e.WORKFLOW_COMPOSIO_USER_ID==='string'&&e.WORKFLOW_COMPOSIO_USER_ID.trim().length>0;
const email=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&x===x.toLowerCase();
async function readJson(env,path,opts,fetcher){
 if(!configured(env))throw denied();
 const r=await fetcher(ORIGIN+path,{...opts,headers:{...opts.headers,'x-api-key':env.WORKFLOW_COMPOSIO_API_KEY},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw denied();
 const body=await r.text();if(body.length>256000)throw denied();
 try{return JSON.parse(body)}catch{throw denied()}
}
export async function listDriveAccounts(env,fetcher=fetch){
 let list=[],cursor=null;
 for(let page=0;page<3;page++){
  const q=new URLSearchParams({toolkit_slugs:'googledrive',user_ids:env.WORKFLOW_COMPOSIO_USER_ID,limit:'100',account_type:'PRIVATE'});if(cursor)q.set('cursor',cursor);
  const d=await readJson(env,'/api/v3/connected_accounts?'+q,{},fetcher);
  if(!Array.isArray(d?.items))throw denied();
  for(const a of d.items){
   if(a.user_id!==env.WORKFLOW_COMPOSIO_USER_ID||a.toolkit?.slug!=='googledrive'||(a.account_type!==undefined&&String(a.account_type).toUpperCase()!=='PRIVATE'))throw denied();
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
 const d=await readJson(env,'/api/v3.1/tools/execute/'+slug,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({user_id:env.WORKFLOW_COMPOSIO_USER_ID,connected_account_id:a.id,arguments:args})},fetcher);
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
export async function keyMetadata(env,registrations,fetcher=fetch){
 if(!Array.isArray(registrations)||registrations.length>12||new Set(registrations.map(r=>r?.profile)).size!==registrations.length||registrations.some(r=>!exact(r,'email,folder_id,key_file_id,profile')||!profile(r.profile)||!email(r.email)||!id(r.folder_id)||!id(r.key_file_id)||r.folder_id===r.key_file_id))throw denied();
 const accounts=await listDriveAccounts(env,fetcher);
 return Promise.all(registrations.map(async r=>{
  const a=accounts.find(x=>x.word_id===r.profile);if(!a)throw denied();
  const about=await invoke(env,a,'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher);
  if(String(about.user?.emailAddress||'').trim().toLowerCase()!==r.email)throw denied();
  const m=await invoke(env,a,'GOOGLEDRIVE_GET_FILE_METADATA',metaArgs(r.key_file_id,KEY_FIELDS),fetcher);
  if(m?.id!==r.key_file_id||!['auth.subhajitkey','key.subhajitkey'].includes(m.name)||!['application/octet-stream','text/plain'].includes(m.mimeType)||!Array.isArray(m.parents)||m.parents.length!==1||m.parents[0]!==r.folder_id||m.ownedByMe!==true||m.shared!==false||m.trashed!==false||!['43','44','45'].includes(String(m.size)))throw denied();
  const sha=typeof m.sha256Checksum==='string'&&/^[0-9a-f]{64}$/i.test(m.sha256Checksum)?m.sha256Checksum.toLowerCase():null;
  const md5=typeof m.md5Checksum==='string'&&/^[0-9a-f]{32}$/i.test(m.md5Checksum)?m.md5Checksum.toLowerCase():null;
  if(!sha&&!md5)throw denied();
  return {profile:r.profile,size:Number(m.size),sha,md5};
 }));
}
export class WorkflowDriveProvider extends WorkerEntrypoint {
 async providerStatus(){try{return {configured:configured(this.env),privateAccounts:(await listDriveAccounts(this.env)).length}}catch{return {configured:false,privateAccounts:0}}}
 async listDriveAccounts(){return listDriveAccounts(this.env)}
 async keyMetadata(registrations){return keyMetadata(this.env,registrations)}
 async driveOperation(account,slug,args){return driveOperation(this.env,account,slug,args)}
}
