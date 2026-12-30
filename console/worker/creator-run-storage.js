// Server-only creator-bound Drive operations. Never route arbitrary tools or
// expose credentials, root IDs, key IDs or private account inventory to clients.
import * as nativeSync from './native-sync.js';
import {workflowKeyGrant} from './workflow-key-auth.js';
const ID=/^[a-z0-9][a-z0-9-]{0,63}$/;
const NATIVE_RUN=/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const PID=/^googledrive_[A-Za-z0-9_-]{1,128}$/;
const DRIVE_ID=/^[-_A-Za-z0-9]{1,180}$/;
const HEX32=/^[a-f0-9]{32}$/;
const HEX64=/^[a-f0-9]{64}$/;
const HEX40=/^[a-f0-9]{40}$/;
const FOLDER='application/vnd.google-apps.folder';
const ORIGIN='https://backend.composio.dev/api/v3.1/tools/execute/';
const allowed=new Set(['GOOGLEDRIVE_GET_ABOUT','GOOGLEDRIVE_GET_FILE_METADATA','GOOGLEDRIVE_LIST_PERMISSIONS','GOOGLEDRIVE_FIND_FILE','GOOGLEDRIVE_CREATE_FILE','GOOGLEDRIVE_CREATE_PERMISSION','GOOGLEDRIVE_TRASH_FILE']);
import {flushPointerOutbox} from './pointer-outbox.js';
const digest=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(a)))),v=>v.toString(16).padStart(2,'0')).join('');
const leaseToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
const epoch=()=>Math.floor(Date.now()/1000);
const err=()=>Error('Creator Drive folder requires verified owner, scope and readback.');
function scope(s){
 if(!s||!ID.test(s.pipeline||'')||!(s.pipeline==='video'?NATIVE_RUN:ID).test(s.run||'')||!PID.test(s.profile||'')||!HEX32.test(s.creation_instance||'')||!HEX64.test(s.creator_id||'')||!HEX40.test(s.source_head||'')||typeof s.key_created!=='string'||!s.key_created||s.key_created.length>100)throw err();
 const folderName=s.pipeline==='video'?s.run:s.pipeline+'--'+s.run;
 return {...s,folderName,marker:'Pidailey managed run '+s.pipeline+'/'+s.run+' '+s.creation_instance};
}
const FILE_FIELDS='id,name,mimeType,ownedByMe,shared,trashed,parents,description';
const permsQuery=id=>({fileId:id,fields:'nextPageToken,permissions(id,type,role,emailAddress,allowFileDiscovery)',pageSize:100});
function ownerAndLink(p,email,link=false){
 if(p?.nextPageToken||!Array.isArray(p?.permissions))return false;
 const a=p.permissions,owner=a.filter(x=>x.type==='user'&&x.role==='owner'&&String(x.emailAddress).toLowerCase()===email);
 const shared=a.filter(x=>x.type==='anyone'&&x.role==='reader'&&x.allowFileDiscovery===false);
 return owner.length===1&&a.length===(link?2:1)&&(!link||shared.length===1);
}
function exactRoot(m,root){
 return m?.id===root&&m.name==='subhajit-workflow'&&m.mimeType===FOLDER&&m.ownedByMe===true&&m.shared===false&&m.trashed===false;
}
function exactFolder(m,s,folder,root,trashed=false){
 return DRIVE_ID.test(folder||'')&&folder!==root&&m?.id===folder&&m.name===s.folderName&&m.description===s.marker&&m.mimeType===FOLDER&&m.ownedByMe===true&&m.trashed===trashed&&Array.isArray(m.parents)&&m.parents.length===1&&m.parents[0]===root;
}
async function provider(env,account,slug,args,fetcher){
 if(!allowed.has(slug)||!account?.id)throw err();
 if(env.WORKFLOW_DRIVE_PROVIDER||!nativeSync.configured(env,'drive')){
  // The live Console does not hold Composio secrets. Use the private named
  // Portal Drive provider binding, never a public URL or raw secret transfer.
  if(typeof env.WORKFLOW_DRIVE_PROVIDER?.driveOperation!=='function')throw err();
  const value=await env.WORKFLOW_DRIVE_PROVIDER.driveOperation({id:account.id,word_id:account.word_id},slug,args);
  if(!value||typeof value!=='object')throw err();return value;
 }
 const d=await nativeSync.readJson(ORIGIN+slug,{method:'POST',headers:{'x-api-key':env.COMPOSIO_API_KEY,'content-type':'application/json'},body:JSON.stringify({connected_account_id:account.id,user_id:env.COMPOSIO_USER_ID,arguments:args})},fetcher);
 if(d?.successful!==true||!d.data)throw err();
 return d.data;
}
async function registration(env,s,trash=false){
 const row=await env.DB.prepare("SELECT k.email,k.folder_id,k.key_file_id,k.created FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email JOIN monitor_permissions m ON m.profile=k.profile AND m.email=k.email AND m.mode='full' WHERE k.profile=? AND (SELECT COUNT(*) FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=k.email)=1").bind(s.profile).first();
 if(!row||!DRIVE_ID.test(row.folder_id||'')||!DRIVE_ID.test(row.key_file_id||'')||row.folder_id===row.key_file_id||typeof row.email!=='string'||row.created!==s.key_created)throw err();
 const live=await workflowKeyGrant(env,{profile:s.profile,email:row.email.toLowerCase(),keyCreated:row.created});if(live?.access!=='full')throw err();
 const email=row.email.toLowerCase(),creator=await digest(['workflow-run-creator-v1',row.folder_id,email]);
 const proof=await env.WORKFLOW_DB.prepare("SELECT creator_id FROM run_ownership WHERE pipeline=? AND run=? AND creation_instance=? AND status='verified'").bind(s.pipeline,s.run,s.creation_instance).first();
 if(!HEX64.test(proof?.creator_id||'')||proof.creator_id!==creator||s.creator_id!==creator)throw err();
 const deletion=await env.WORKFLOW_DB.prepare("SELECT creator_id,deletion_commit FROM run_ownership_deletions WHERE pipeline=? AND run=? AND creation_instance=?").bind(s.pipeline,s.run,s.creation_instance).first();
 if(trash?(deletion?.creator_id!==creator||deletion.deletion_commit!==s.source_head):!!deletion)throw err();
 return {email,creator,root:row.folder_id,key:row.key_file_id};
}
const record=(db,s)=>db.prepare('SELECT * FROM creator_run_drive WHERE pipeline=? AND run=? AND creation_instance=?').bind(s.pipeline,s.run,s.creation_instance).first();
const same=(r,reg,s)=>r&&r.creator_id===reg.creator&&r.root_id===reg.root&&r.folder_name===s.folderName;
async function operate(env,raw,trash,fetcher=fetch,dependency={}){
 const s=scope(raw),reg=await registration(env,s,trash),db=env.DB;
 let account;
 if(dependency.registeredAccount||!dependency.accounts&&(env.WORKFLOW_DRIVE_PROVIDER||!nativeSync.configured(env,'drive'))){
  const regIdentity={profile:s.profile,email:reg.email,folder_id:reg.root,key_file_id:reg.key};
  if(!dependency.registeredAccount&&typeof env.WORKFLOW_DRIVE_PROVIDER?.registeredDriveAccount!=='function')throw err();
  account=await (dependency.registeredAccount?dependency.registeredAccount(env,regIdentity):env.WORKFLOW_DRIVE_PROVIDER.registeredDriveAccount(regIdentity));
  if(account?.registeredProfile!==s.profile||typeof account.id!=='string'||!account.id||account.id.length>200||!PID.test(account.word_id||''))throw err();
 }else{
  const accounts=await (dependency.accounts||nativeSync.privateDriveAccounts)(env,fetcher);
  const matches=accounts.filter(a=>a.word_id===s.profile);if(matches.length!==1)throw err();account=matches[0];
 }
 // The provider's new alias is transport-only. All receipt, current key,
 // permission and storage identity checks still use the registered profile.
 const invoke=(slug,args)=>(dependency.call||provider)(env,account,slug,args,fetcher);
 const about=await invoke('GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'});
 if(String(about?.user?.emailAddress||'').trim().toLowerCase()!==reg.email)throw err();
 const meta=id=>invoke('GOOGLEDRIVE_GET_FILE_METADATA',{fileId:id,fields:FILE_FIELDS});
 if(!exactRoot(await meta(reg.root),reg.root)||!ownerAndLink(await invoke('GOOGLEDRIVE_LIST_PERMISSIONS',permsQuery(reg.root)),reg.email))throw err();
 // Lease by exact run instance. Retry after expiry, never adopt a same-name
 // unmarked folder or create a second folder based on a failed provider read.
 await db.prepare("INSERT OR IGNORE INTO creator_run_drive(pipeline,run,creation_instance,creator_id,profile,root_id,folder_name,created,updated) VALUES(?,?,?,?,?,?,?,?,?)").bind(s.pipeline,s.run,s.creation_instance,reg.creator,s.profile,reg.root,s.folderName,epoch(),epoch()).run();
 let r=await record(db,s);
 if(!same(r,reg,s))throw err();
 if(r.status==='trashed'&&!trash)throw err();
 const lease=leaseToken(),now=epoch();
 const lock=await db.prepare("UPDATE creator_run_drive SET lease_token=?,lease_until=?,profile=?,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND creator_id=? AND (?=1 OR status!='trashed') AND lease_until<=? RETURNING creation_instance").bind(lease,now+180,s.profile,now,s.pipeline,s.run,s.creation_instance,reg.creator,trash?1:0,now).first();
 if(!lock)throw err();
 const assertCurrent=async()=>{const current=await registration(env,s,trash),x=await record(db,s);if(current.creator!==reg.creator||current.root!==reg.root||current.key!==reg.key||!same(x,reg,s)||x.lease_token!==lease||x.lease_until<=epoch())throw err();return x;};
 const persist=async(folder,status)=>{
  const x=await db.prepare("UPDATE creator_run_drive SET folder_id=?,status=?,create_attempted=0,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND creator_id=? AND lease_token=? AND root_id=? AND profile=? AND lease_until>? AND (folder_id IS NULL OR folder_id=?) RETURNING creation_instance").bind(folder,status,epoch(),s.pipeline,s.run,s.creation_instance,reg.creator,lease,reg.root,s.profile,epoch(),folder).first();
  if(!x)throw err();
 };
 let uncertainWrite=false;
 try{
  r=await assertCurrent();let folder=r.folder_id;
  if(!folder){
   // Name is safe because scope validates slugs, and root is an exact ID.
   const result=await invoke('GOOGLEDRIVE_FIND_FILE',{q:"trashed = false and mimeType = '"+FOLDER+"' and '"+reg.root+"' in parents and name = '"+s.folderName+"'",fields:'nextPageToken,incompleteSearch,files('+FILE_FIELDS+')',pageSize:100});
   if(result?.incompleteSearch||result?.nextPageToken||!Array.isArray(result?.files)||result.files.length>1)throw err();
   if(result.files.length){const f=result.files[0];if(f.id===reg.key||!exactFolder(f,s,f.id,reg.root))throw err();folder=f.id;}
   else if(trash){if(r.create_attempted)throw err();await assertCurrent();await persist(null,'trashed');return {trashed:true};}
   else{
    if(r.create_attempted)throw err(); // an unknown previous create cannot safely be repeated
    await assertCurrent();
    const reserved=await db.prepare("UPDATE creator_run_drive SET create_attempted=1,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND lease_token=? AND lease_until>? AND create_attempted=0 AND folder_id IS NULL RETURNING creation_instance").bind(epoch(),s.pipeline,s.run,s.creation_instance,lease,epoch()).first();
    if(!reserved)throw err();
    uncertainWrite=true;
    const created=await invoke('GOOGLEDRIVE_CREATE_FILE',{name:s.folderName,mimeType:FOLDER,parents:[reg.root],description:s.marker,fields:'id'});
    if(!DRIVE_ID.test(created?.id||'')||created.id===reg.key||created.id===reg.root)throw err();folder=created.id;
   }
   if(!exactFolder(await meta(folder),s,folder,reg.root))throw err();
   await assertCurrent();await persist(folder,'pending');uncertainWrite=false;
  }
  if(folder===reg.key)throw err();
  let item=await meta(folder);
  if(trash&&exactFolder(item,s,folder,reg.root,true)){await assertCurrent();await persist(folder,'trashed');if(s.pipeline==='video')await db.prepare("UPDATE managed_drive_run_folders SET status='trashed',updated=? WHERE profile=? AND run=? AND folder_id=? AND root_id=?").bind(new Date().toISOString(),s.profile,s.run,folder,reg.root).run();return {trashed:true};}
  if(!exactFolder(item,s,folder,reg.root))throw err();
  if(trash){
   await assertCurrent();uncertainWrite=true;await invoke('GOOGLEDRIVE_TRASH_FILE',{file_id:folder,fields:'id,trashed'});
   if(!exactFolder(await meta(folder),s,folder,reg.root,true))throw err();
   await assertCurrent();await persist(folder,'trashed');uncertainWrite=false;
   if(s.pipeline==='video')await db.prepare("UPDATE managed_drive_run_folders SET status='trashed',updated=? WHERE profile=? AND run=? AND folder_id=? AND root_id=?").bind(new Date().toISOString(),s.profile,s.run,folder,reg.root).run();
   return {trashed:true};
  }
  let permission=await invoke('GOOGLEDRIVE_LIST_PERMISSIONS',permsQuery(folder));
  if(!ownerAndLink(permission,reg.email,true)){
   if(!ownerAndLink(permission,reg.email))throw err();
   await assertCurrent();
   uncertainWrite=true;
   await invoke('GOOGLEDRIVE_CREATE_PERMISSION',{file_id:folder,type:'anyone',role:'reader',allow_file_discovery:false});
   permission=await invoke('GOOGLEDRIVE_LIST_PERMISSIONS',permsQuery(folder));
  }
  item=await meta(folder);
  if(!ownerAndLink(permission,reg.email,true)||!exactFolder(item,s,folder,reg.root)||item.shared!==true)throw err();
  await assertCurrent();await persist(folder,'active');uncertainWrite=false;
  // Only new native Video lineage is exposed in old inventory mapping. A
  // preexisting different mapping does not get overwritten.
  if(s.pipeline==='video'){
   const stamp=new Date().toISOString();
   await db.prepare("INSERT INTO managed_drive_run_folders(profile,run,folder_id,root_id,status,created,updated) VALUES(?,?,?,?,'active',?,?) ON CONFLICT(profile,run) DO UPDATE SET folder_id=excluded.folder_id,root_id=excluded.root_id,status='active',updated=excluded.updated WHERE managed_drive_run_folders.status='trashed' AND managed_drive_run_folders.root_id=excluded.root_id").bind(s.profile,s.run,folder,reg.root,stamp,stamp).run();
   const mapped=await db.prepare("SELECT folder_id,root_id,status FROM managed_drive_run_folders WHERE profile=? AND run=?").bind(s.profile,s.run).first();
   if(mapped?.folder_id!==folder||mapped.root_id!==reg.root||mapped.status!=='active')throw err();
  }
  return {ready:true,link:'https://drive.google.com/drive/folders/'+folder};
 }finally{
  // Only own lease; do not clear a concurrent repair.
  await db.prepare("UPDATE creator_run_drive SET lease_token=NULL,lease_until=? WHERE pipeline=? AND run=? AND creation_instance=? AND lease_token=?").bind(uncertainWrite?epoch()+180:0,s.pipeline,s.run,s.creation_instance,lease).run();
 }
}
// Choose a storage mode from durable evidence before any provider call.
// Historical creator-owned receipts stay explicitly legacy; an already
// reserved central generation is never silently recreated on a user account.
const centralEnabled=env=>env.SERVER_DRIVE_STORAGE_ENABLED==='true';
// This marker describes committed healthy progress, not authorization. Only
// the existing authenticated human lifecycle route may consume the exact
// repair body; every follow-up rechecks current head, revision and creator.
const healthyPending=()=>({ready:false,continuationRequired:true});
export function healthyDriveContinuation(q,pipeline,run,creation_instance,expected_head,expected_revision){
 if(q?.ready!==false||q.continuationRequired!==true||!ID.test(pipeline||'')||!(pipeline==='video'?NATIVE_RUN:ID).test(run||'')||!HEX32.test(creation_instance||'')||!HEX40.test(expected_head||'')||!Number.isSafeInteger(expected_revision)||expected_revision<1)return {};
 return {drive_pending_reason:'continuation_required',drive_continuation:{action:'repair-drive',pipeline,run,creation_instance,expected_head,expected_revision,confirmed:true,public_safe:true,quote:'Repair Drive '+pipeline+'/'+run}};
}
const layoutKeys=['thumbnails','captions','packages','videos','temporary','manifest'];
function exactLayout(value,folder){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==layoutKeys.length||!layoutKeys.every(k=>Object.hasOwn(value,k)&&DRIVE_ID.test(value[k]||'')&&value[k]!==folder)||new Set(Object.values(value)).size!==layoutKeys.length)return null;return Object.fromEntries(layoutKeys.map(k=>[k,value[k]]))}
const centralRecord=(db,s)=>db.prepare('SELECT * FROM server_run_drive WHERE pipeline=? AND run=? AND creation_instance=?').bind(s.pipeline,s.run,s.creation_instance).first();
async function storageReceipt(env,s){
 let central=null;try{central=await centralRecord(env.DB,s)}catch(e){if(centralEnabled(env)||!/no such table: server_run_drive/i.test(String(e?.message)))throw e;}
 const legacy=await record(env.DB,s);if(central&&legacy)throw err();
 return {central,legacy};
}
const unknownConnection=()=>({status:null,serverConnected:false,retryAfter:0});
const connectionKey=s=>JSON.stringify([s.pipeline,s.run,s.creation_instance]);
function connectionFor(env,s,central,legacy){
 if(central&&legacy)return unknownConnection();
 const r=central||legacy;
 if(r?.creator_id!==s.creator_id)return unknownConnection();
 let serverConnected=false;
 if(central&&centralEnabled(env)&&central.status==='active'&&HEX64.test(central.storage_identity||'')&&DRIVE_ID.test(central.folder_id||'')&&central.layout_attempted===1){
  try{serverConnected=!!exactLayout(JSON.parse(central.layout_json),central.folder_id)}catch{}
 }
 return {status:r.status,serverConnected,centralPending:!!central&&central.status==='pending'&&centralEnabled(env),retryAfter:Math.min(180,Math.max(0,(r.lease_until||0)-epoch()))};
}
export async function creatorRunStorageConnection(env,s){
 try{const {central,legacy}=await storageReceipt(env,s);return connectionFor(env,s,central,legacy)}catch{return unknownConnection()}
}
// The listing read is not an authorization or provider check. Reuse the
// identical exact-instance/creator projection, but bound database queries
// independently of the count of the caller's runs and deletion receipts.
export async function creatorRunStorageConnections(env,scopes){
 const out=new Map();
 if(!Array.isArray(scopes)||scopes.length>400)return out;
 const validScopes=scopes.filter(s=>s&&ID.test(s.pipeline||'')&&(s.pipeline==='video'?NATIVE_RUN:ID).test(s.run||'')&&HEX32.test(s.creation_instance||'')&&HEX64.test(s.creator_id||''));
 for(const s of validScopes)out.set(connectionKey(s),unknownConnection());
 if(!validScopes.length)return out;
 const selection=JSON.stringify(validScopes.map(s=>[s.pipeline,s.run,s.creation_instance]));
 const query=table=>"WITH wanted AS (SELECT DISTINCT json_extract(value,'$[0]') AS pipeline,json_extract(value,'$[1]') AS run,json_extract(value,'$[2]') AS creation_instance FROM json_each(?)) SELECT r.* FROM "+table+" r JOIN wanted w ON r.pipeline=w.pipeline AND r.run=w.run AND r.creation_instance=w.creation_instance";
 const rows=async table=>{
  const data=await env.DB.prepare(query(table)).bind(selection).all();
  if(!Array.isArray(data?.results))throw err();
  return new Map(data.results.map(r=>[connectionKey(r),r]));
 };
 try{
  let central;
  try{central=await rows('server_run_drive')}catch(e){if(centralEnabled(env)||!/no such table: server_run_drive/i.test(String(e?.message)))throw e;central=new Map()}
  const legacy=await rows('creator_run_drive');
  for(const s of validScopes){const k=connectionKey(s);out.set(k,connectionFor(env,s,central.get(k),legacy.get(k)))}
 }catch{} // Unknown is safer than treating an unavailable journal as ready.
 return out
}
export async function creatorRunStorageStatus(env,s){return (await creatorRunStorageConnection(env,s)).status}

// Pin the exact creation commit before publishing a verified ownership
// receipt. This is metadata only, independent of current provider/grant
// availability. A subsequent revocation cannot make repair choose legacy.
export async function pinCentralRunCreation(env,s){
 if(!centralEnabled(env))return;
 if(!s||!ID.test(s.pipeline||'')||!(s.pipeline==='video'?NATIVE_RUN:ID).test(s.run||'')||!HEX32.test(s.creation_instance||'')||!HEX64.test(s.creator_id||'')||!HEX40.test(s.source_head||''))throw err();
 const db=env.DB,params=[s.pipeline,s.run,s.creation_instance];
 await db.prepare("INSERT OR IGNORE INTO server_run_drive(pipeline,run,creation_instance,creator_id,source_head,created,updated) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM creator_run_drive WHERE pipeline=? AND run=? AND creation_instance=?)").bind(...params,s.creator_id,s.source_head,epoch(),epoch(),...params).run();
 const row=await centralRecord(db,s);
 if(!row||row.creator_id!==s.creator_id||row.source_head!==s.source_head||await record(db,s))throw err();
}
// Central-only fence: consolidate same-DB registration, journal and legacy
// exclusion into one read; separately retain the canonical live grant check
// and exact cross-DB creator/tombstone proof. Legacy path remains unchanged.
async function centralSnapshot(env,s,trash){
 const params=[s.pipeline,s.run,s.creation_instance];
 const r=await env.DB.prepare("SELECT k.email AS registered_email,k.folder_id AS registered_root,k.key_file_id AS registered_key,k.created AS registered_created,c.* FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email JOIN monitor_permissions m ON m.profile=k.profile AND m.email=k.email AND m.mode='full' LEFT JOIN server_run_drive c ON c.pipeline=? AND c.run=? AND c.creation_instance=? WHERE k.profile=? AND (SELECT COUNT(*) FROM drive_profiles q WHERE q.active=1 AND lower(q.email)=k.email)=1 AND NOT EXISTS(SELECT 1 FROM creator_run_drive l WHERE l.pipeline=? AND l.run=? AND l.creation_instance=?)").bind(...params,s.profile,...params).first();
 if(!r||!DRIVE_ID.test(r.registered_root||'')||!DRIVE_ID.test(r.registered_key||'')||r.registered_root===r.registered_key||typeof r.registered_email!=='string'||r.registered_created!==s.key_created)throw err();
 const email=r.registered_email.toLowerCase(),live=await workflowKeyGrant(env,{profile:s.profile,email,keyCreated:r.registered_created});if(live?.access!=='full')throw err();
 const creator=await digest(['workflow-run-creator-v1',r.registered_root,email]);
 if(live.ownerRef!==creator)throw err(); // reject root rebind between the two exact reads
 const proof=await env.WORKFLOW_DB.prepare("SELECT o.creator_id,o.creation_commit,d.creator_id AS deletion_creator,d.deletion_commit FROM run_ownership o LEFT JOIN run_ownership_deletions d ON d.pipeline=o.pipeline AND d.run=o.run AND d.creation_instance=o.creation_instance WHERE o.pipeline=? AND o.run=? AND o.creation_instance=? AND o.status='verified'").bind(...params).first();
 if(!HEX64.test(proof?.creator_id||'')||proof.creator_id!==creator||s.creator_id!==creator||!HEX40.test(proof.creation_commit||'')||(trash?(proof.deletion_creator!==creator||proof.deletion_commit!==s.source_head):proof.deletion_creator!==null))throw err();
 return {reg:{email,creator,root:r.registered_root,key:r.registered_key},source:proof.creation_commit,row:r.pipeline?r:null};
}
async function centralOperate(env,s,trash,dependency={}){
 const initial=await centralSnapshot(env,s,trash),{reg,source}=initial,db=env.DB;
 const params=[s.pipeline,s.run,s.creation_instance],remoteScope={pipeline:s.pipeline,run:s.run,creation_instance:s.creation_instance};
 // Reserve central mode even if the dedicated provider is temporarily down.
 // An alternate user folder must not be created on retry or rollback.
 if(!initial.row)await db.prepare("INSERT OR IGNORE INTO server_run_drive(pipeline,run,creation_instance,creator_id,source_head,created,updated) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM creator_run_drive WHERE pipeline=? AND run=? AND creation_instance=?)").bind(...params,reg.creator,source,epoch(),epoch(),...params).run();
 let row=initial.row;
 const same=r=>r&&r.creator_id===reg.creator&&r.source_head===source;
 if(row&&!same(row))throw err();
 if(row?.status==='trashed'){if(trash)return {trashed:true};throw err()}
 if(!centralEnabled(env))throw err();
 const rpc=dependency.serverStorage||env.WORKFLOW_DRIVE_PROVIDER;
 if(typeof rpc?.serverStorageIdentity!=='function'||typeof rpc?.serverStorageRun!=='function')throw err();
 const lease=leaseToken(),now=epoch(),lock=await db.prepare("UPDATE server_run_drive SET lease_token=?,lease_until=?,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND creator_id=? AND source_head=? AND lease_until<=? AND status<>'trashed' RETURNING creation_instance").bind(lease,now+180,now,...params,reg.creator,source,now).first();
 if(!lock)throw err();
 const current=async()=>{const x=await centralSnapshot(env,s,trash),live=x.reg,r=x.row;if(live.creator!==reg.creator||live.root!==reg.root||live.key!==reg.key||x.source!==source||!same(r)||r.lease_token!==lease||r.lease_until<=epoch())throw err();return r};
 let uncertain=false;
 try{
  // Once the immutable layout reservation exists, the provider verifies
  // account, lineage, roots, folder and every child itself. A second identity
  // probe and a separate layout inspection would exhaust the free-tier limit.
  const layoutPhase=!trash&&row?.layout_json&&HEX64.test(row.storage_identity||'');
  const pinned=HEX64.test(row?.storage_identity||'');
  const identity=pinned?{ready:true,identity:row.storage_identity}:await rpc.serverStorageIdentity();
  if(identity?.ready!==true||!HEX64.test(identity.identity||'')||!pinned&&(!Number.isSafeInteger(identity.availableBytes)||identity.availableBytes<0))throw err();
  const id=identity.identity;
  row=await current();if(row.storage_identity&&row.storage_identity!==id)throw err();
  if(!row.storage_identity){const q=await db.prepare("UPDATE server_run_drive SET storage_identity=?,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND lease_token=? AND lease_until>? AND storage_identity IS NULL RETURNING creation_instance").bind(id,epoch(),...params,lease,epoch()).first();if(!q)throw err()}
  const invoke=async(verb,args={})=>{const r=await current();if(r.storage_identity!==id)throw err();let value;try{value=await rpc.serverStorageRun(remoteScope,verb,{...args,expectedIdentity:id})}catch{console.warn('Server storage phase failed:',verb);throw err()}if(value?.identity!==id)throw err();return value};
  const ready=(v,state,folder)=>v?.state===state&&v.folderId===folder;
  const persist=async(status)=>{const r=await current();if(r.storage_identity!==id)throw err();const q=await db.prepare("UPDATE server_run_drive SET status=?,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND creator_id=? AND source_head=? AND storage_identity=? AND lease_token=? AND lease_until>? RETURNING creation_instance").bind(status,epoch(),...params,reg.creator,source,id,lease,epoch()).first();if(!q)throw err();if(r.status!==status)await flushPointerOutbox(env,db,'console')};
  // Exactly one bounded durable creation phase per invocation. The existing
  // lifecycle API exposes ready:false as Drive pending/explicit repair. No
  // new generated IDs are allocated on repair or unknown acknowledgement.
  let folder=row.folder_id;
  if(!folder){
   const seen=await invoke('prepare');if(seen?.state!=='missing'||seen.folderId!==undefined)throw err(); // no unsolicited adoption
   if(trash){if(row.create_attempted)throw err();await persist('trashed');return {trashed:true}}
   if(identity.availableBytes===0)throw err();
   const reserved=await invoke('reserve');if(!DRIVE_ID.test(reserved?.folderId||''))throw err();folder=reserved.folderId;
   await current();const q=await db.prepare("UPDATE server_run_drive SET folder_id=?,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND storage_identity=? AND lease_token=? AND lease_until>? AND folder_id IS NULL RETURNING creation_instance").bind(folder,epoch(),...params,id,lease,epoch()).first();if(!q)throw err();
   return healthyPending();
  }
  if(layoutPhase){
   const layout=exactLayout(JSON.parse(row.layout_json),folder);if(!layout)throw err();
   if(!row.layout_attempted){const q=await db.prepare("UPDATE server_run_drive SET layout_attempted=1,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND storage_identity=? AND folder_id=? AND lease_token=? AND lease_until>? AND layout_json=? AND layout_attempted=0 RETURNING creation_instance").bind(epoch(),...params,id,folder,lease,epoch(),JSON.stringify(layout)).first();if(!q)throw err()}
   uncertain=true;
   const result=await invoke('createLayout',{folderId:folder,layout});
   if(result?.folderId!==folder||JSON.stringify(exactLayout(result.layout,folder))!==JSON.stringify(layout)||!['ready','partial','missing'].includes(result.state))throw err();
   await current();uncertain=false;
   if(result.state==='ready'){await persist('active');return {ready:true}}
   return healthyPending();
  }
  const observed=await invoke('inspect',{folderId:folder});
  if(trash){
   if(ready(observed,'trashed',folder)){await persist('trashed');return {trashed:true}}
   if(observed?.state==='missing'&&(!observed.folderId||observed.folderId===folder)&&!row.create_attempted){await persist('trashed');return {trashed:true}}
   if(!ready(observed,'ready',folder))throw err();
   uncertain=true;const removed=await invoke('trash',{folderId:folder});if(!ready(removed,'trashed',folder))throw err();
   const confirmed=await invoke('inspect',{folderId:folder});if(!ready(confirmed,'trashed',folder))throw err();await persist('trashed');uncertain=false;return {trashed:true}
  }
  if(!ready(observed,'ready',folder)){
   if(observed?.state!=='missing'||observed.folderId!==undefined&&observed.folderId!==folder||identity.availableBytes===0)throw err();
   // Only an explicitly reviewed human repair may retry a missing folder with
   // the same immutable Google-generated ID after the prior lease expires.
   // Drive guarantees duplicate prevention for this ID (409 on an existing
   // file); the provider still checks the exact marker, parent and private ACL.
   // Never allocate another ID, automatically retry ambiguity, or replay a
   // legacy creator-account folder operation.
   if(row.create_attempted){if(dependency.explicitRepair!==true&&dependency.automaticConnection!==true)throw err();const checked=await current();if(checked.folder_id!==folder||checked.storage_identity!==id||checked.create_attempted!==1)throw err()}
   else{await current();const q=await db.prepare("UPDATE server_run_drive SET create_attempted=1,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND storage_identity=? AND folder_id=? AND lease_token=? AND lease_until>? AND create_attempted=0 RETURNING creation_instance").bind(epoch(),...params,id,folder,lease,epoch()).first();if(!q)throw err()}
   uncertain=true;const created=await invoke('create',{folderId:folder});if(!ready(created,'ready',folder))throw err();
   await current();uncertain=false;return healthyPending(); // exact provider readback already verified, next repair observes again
  }
  // Folder readback alone is insufficient: the fixed private artifact
  // layout and actual run-details manifest must have verified readback.
  let layout=row.layout_json?exactLayout(JSON.parse(row.layout_json),folder):null;
  if(row.layout_json&&!layout)throw err();
  if(!layout){
   if(identity.availableBytes===0)throw err();const reserved=await invoke('reserveLayout',{folderId:folder});
   if(reserved?.folderId!==folder||!(layout=exactLayout(reserved.layout,folder)))throw err();
   await current();const q=await db.prepare("UPDATE server_run_drive SET layout_json=?,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND storage_identity=? AND folder_id=? AND lease_token=? AND lease_until>? AND layout_json IS NULL RETURNING creation_instance").bind(JSON.stringify(layout),epoch(),...params,id,folder,lease,epoch()).first();if(!q)throw err();
   return healthyPending();
  }
  throw err(); // reserved layout requires an exact pinned identity
 }finally{await db.prepare("UPDATE server_run_drive SET lease_token=NULL,lease_until=? WHERE pipeline=? AND run=? AND creation_instance=? AND lease_token=?").bind(uncertain?epoch()+180:0,...params,lease).run()}
}
async function operateStorage(env,raw,trash,fetcher=fetch,dep={}){
 const s=scope(raw),{central,legacy}=await storageReceipt(env,s);
 if(central||!legacy&&centralEnabled(env))return centralOperate(env,s,trash,dep);
 return operate(env,s,trash,fetcher,dep)
}
export const ensureCreatorRunFolder=(env,s,fetcher=fetch,explicitRepair=false)=>operateStorage(env,s,false,fetcher,{explicitRepair:explicitRepair===true});
export const connectExistingServer=async(env,raw,fetcher=fetch)=>{const s=scope(raw),{central}=await storageReceipt(env,s);if(!central||central.creator_id!==s.creator_id)throw err();if(central.status==='active')return {ready:true};if(central.status!=='pending')throw err();return centralOperate(env,s,false,{automaticConnection:true})};
export const trashCreatorRunFolder=(env,s,fetcher=fetch)=>operateStorage(env,s,true,fetcher);
// Dependency injection is available only to module-level isolated tests.
export const creatorRunStorageTest=(env,s,trash,dep)=>operateStorage(env,s,trash,fetch,dep);
