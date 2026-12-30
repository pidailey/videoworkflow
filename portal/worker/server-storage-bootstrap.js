// Owner-armed private one-time server Drive root setup. Never mount as public
// HTTP route or schedule automatic creation. No auth-roster, key, quota pooling,
// public permission, deletion or arbitrary provider tool operation exists here.
import {createHmac,randomBytes} from 'node:crypto';
import {serverStorageIdentity} from './server-storage-provider.js';
const ORIGIN='https://backend.composio.dev',GOOGLE='https://www.googleapis.com/drive/v3',FOLDER='application/vnd.google-apps.folder';
const ID=/^[-_A-Za-z0-9]{1,180}$/,AC=/^ac_[A-Za-z0-9_-]{1,180}$/,CA=/^ca_[A-Za-z0-9_-]{1,180}$/,PR=/^pr_[A-Za-z0-9_-]{1,180}$/;
const FIELDS='id,name,mimeType,parents,ownedByMe,shared,trashed,description';
const PERMS='nextPageToken,permissions(id,type,role,allowFileDiscovery)';
const rootKeys=['SERVER_DRIVE_ROOT_ID','SERVER_DRIVE_RUN_ROOT_ID','SERVER_DRIVE_USER_ASSETS_ROOT_ID','SERVER_DRIVE_TEMP_ROOT_ID'];
const names=['pidailey-server','run','user_assets','temporary'];
const cols=['root_id','run_id','assets_id','temp_id'];
const marker=name=>'Pidailey dedicated server storage v1: '+name;
const isId=v=>typeof v==='string'&&ID.test(v),obj=v=>v&&typeof v==='object'&&!Array.isArray(v),clean=(v,n=200)=>typeof v==='string'&&v.length>0&&v.length<=n&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v);
const epoch=()=>Math.floor(Date.now()/1000),q=x=>'?'+new URLSearchParams(x);
class Conflict extends Error{constructor(){super('Dedicated storage root conflict')}}
const denied=()=>Error('Dedicated storage root setup unavailable.');
// Preserve headroom under the Workers Free 50 external-subrequest limit.
// The phased path normally needs at most 32, including final identity.
const boundedFetch=fetcher=>{let count=0;return (...args)=>{if(++count>40)throw denied();return fetcher(...args)}};
function config(e,probe=false){
 const c={key:e.SERVER_DRIVE_COMPOSIO_API_KEY,user:e.SERVER_DRIVE_COMPOSIO_USER_ID,auth:e.SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID,account:e.SERVER_DRIVE_COMPOSIO_CONNECTION_ID,owner:e.SERVER_DRIVE_OWNER_PERMISSION_ID,project:e.SERVER_DRIVE_COMPOSIO_PROJECT_ID};
 if(!clean(c.key,1000)||c.key.length<=16||!clean(c.user)||!AC.test(c.auth||'')||!CA.test(c.account||'')||!PR.test(c.project||'')||(!probe||c.owner!==undefined&&c.owner!==null&&c.owner!=='')&&!isId(c.owner))throw denied();
 // The existing auth/Gmail bindings must never be used for central storage.
 if([e.WORKFLOW_DRIVE_COMPOSIO_API_KEY,e.WORKFLOW_COMPOSIO_API_KEY,e.COMPOSIO_DRIVE_API_KEY,e.COMPOSIO_API_KEY].includes(c.key)||[e.WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID,e.COMPOSIO_DRIVE_AUTH_CONFIG_ID,e.DRIVE_COMPOSIO_AUTH_CONFIG_ID].includes(c.auth)||[e.WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID,e.WORKFLOW_COMPOSIO_PROJECT_ID].includes(c.project))throw denied();
 const roots=rootKeys.map(k=>e[k]);if(roots.some(x=>x!==undefined&&x!==null&&x!=='')&&!roots.every(isId))throw denied();
 return {...c,configured:roots.every(isId)?roots:null};
}
const binding=(c,my)=>createHmac('sha256',c.key).update(JSON.stringify(['server-drive-bootstrap-v1',c.project,c.user,c.auth,c.account,c.owner,my])).digest('hex');
async function request(c,path,method,body,fetcher){
 const r=await fetcher(ORIGIN+path,{method,headers:{'x-api-key':c.key,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw denied();const reader=r.body?.getReader();if(!reader)throw denied();let total=0,s='';const dec=new TextDecoder('utf-8',{fatal:true});
 while(true){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>256000){await reader.cancel();throw denied()}s+=dec.decode(value,{stream:true})}
 const out=JSON.parse(s+dec.decode());if(!obj(out))throw denied();return out;
}
async function drive(c,method,path,body,fetcher,status=[200]){
 const r=await request(c,'/api/v3.1/tools/execute/proxy','POST',{connected_account_id:c.account,user_id:c.user,endpoint:GOOGLE+path,method,...(body?{body}:{})},fetcher);
 if(!status.includes(r.status)||!obj(r.data))throw denied();return r;
}
function validQuota(q){const n=v=>typeof v==='string'&&/^\d{1,20}$/.test(v)?Number(v):typeof v==='number'?v:NaN,limit=n(q?.limit),used=n(q?.usage);return Number.isSafeInteger(limit)&&Number.isSafeInteger(used)&&limit>0&&used>=0&&Math.min(limit,15_000_000_000)-used>256*1024*1024}
async function acl(c,id,f){const p=(await drive(c,'GET','/files/'+id+'/permissions'+q({fields:PERMS,pageSize:'100'}),null,f)).data;return !p.nextPageToken&&Array.isArray(p.permissions)&&p.permissions.length===1&&p.permissions[0].id===c.owner&&p.permissions[0].type==='user'&&p.permissions[0].role==='owner'}
async function verifyAccount(c,f){
 const r=await request(c,'/api/v3/connected_accounts'+q({toolkit_slugs:'googledrive',user_ids:c.user,auth_config_ids:c.auth,account_type:'PRIVATE',limit:'100'}),'GET',null,f);
 if(r.next_cursor||!Array.isArray(r.items)||r.items.length!==1)throw denied();const a=r.items[0];
 if(a.id!==c.account||a.user_id!==c.user||a.auth_config?.id!==c.auth||a.toolkit?.slug!=='googledrive'||String(a.status).toLowerCase()!=='active'||a.is_disabled||[a.account_type,a.experimental?.account_type].some(v=>v!==undefined&&String(v).toUpperCase()!=='PRIVATE')||[r.project_id,a.project_id,a.auth_config?.project_id].some(v=>v!==undefined&&v!==null&&v!==c.project))throw denied();
}
async function preflight(c,f){
 await verifyAccount(c,f);
 const about=(await drive(c,'GET','/about'+q({fields:'user(permissionId),storageQuota(limit,usage)'}),null,f)).data;
 if(about.user?.permissionId!==c.owner||!validQuota(about.storageQuota))throw denied();
 const my=(await drive(c,'GET','/files/root'+q({fields:'id,mimeType,ownedByMe,shared,trashed'}),null,f)).data;
 if(!isId(my.id)||my.mimeType!==FOLDER||my.ownedByMe!==true||my.shared!==false||my.trashed!==false||!await acl(c,my.id,f))throw denied();return my.id;
}
// Operator discovery is read-only and intentionally does not infer an owner
// from the Portal auth roster. Verify independent account scope first, then
// return only the exact Google identity and quota for private operator review.
export async function probeServerStorageIdentity(env,fetcher=fetch){
 if(env?.SERVER_DRIVE_IDENTITY_LINEAGE!==undefined||env?.SERVER_DRIVE_BOOTSTRAP_ENABLED!=='true'||!env.WORKFLOW_DB)return {status:'disabled'};
 try{
  fetcher=boundedFetch(fetcher);const c=config(env,true);await verifyAccount(c,fetcher);
  const about=(await drive(c,'GET','/about'+q({fields:'user(emailAddress,permissionId),storageQuota(limit,usage)'}),null,fetcher)).data;
  const owner=about.user?.permissionId,email=about.user?.emailAddress?.trim().toLowerCase();
  if(!isId(owner)||c.owner&&c.owner!==owner||typeof email!=='string'||email.length>254||!/^[-a-z0-9._%+]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email)||!validQuota(about.storageQuota))throw denied();
  return {status:'verified',ownerPermissionId:owner,email,quota:{limit:Number(about.storageQuota.limit),usage:Number(about.storageQuota.usage)}};
 }catch{return {status:'pending'}}
}
async function lookup(c,parent,name,f){
 const x=(await drive(c,'GET','/files'+q({q:"'"+parent+"' in parents and name = '"+name+"' and trashed = false",fields:'nextPageToken,incompleteSearch,files('+FIELDS+')',pageSize:'100',spaces:'drive'}),null,f)).data;
 if(x.nextPageToken||x.incompleteSearch===true||!Array.isArray(x.files)||x.files.length>1)throw new Conflict();
 if(x.files.some(v=>!isId(v?.id)||v.name!==name||v.trashed!==false||!Array.isArray(v.parents)||v.parents.length!==1||v.parents[0]!==parent))throw new Conflict();return x.files[0]||null;
}
const exactFolder=(m,id,name,parent)=>m?.id===id&&m.name===name&&m.mimeType===FOLDER&&m.ownedByMe===true&&m.shared===false&&m.trashed===false&&Array.isArray(m.parents)&&m.parents.length===1&&m.parents[0]===parent&&m.description===marker(name);
const rows=r=>cols.map(k=>r?.[k]);
const complete=(a,my)=>a.every(isId)&&new Set(a).size===4&&!a.includes(my);
const rootConfig=ids=>Object.fromEntries(rootKeys.map((k,i)=>[k,ids[i]]));
export async function bootstrapServerStorage(env,fetcher=fetch){
 // Explicit operator setup intent is required even for the first read. No
 // scheduled action and no public endpoint calls this function.
 if(env?.SERVER_DRIVE_IDENTITY_LINEAGE!==undefined||env?.SERVER_DRIVE_BOOTSTRAP_ENABLED!=='true'||!env.WORKFLOW_DB)return {status:'disabled'};
 let c,my,hash,lease,db=env.WORKFLOW_DB;
 try{
  fetcher=boundedFetch(fetcher);
  c=config(env);my=await preflight(c,fetcher);hash=binding(c,my);
  const existing=await db.prepare('SELECT * FROM server_drive_bootstrap WHERE id=1').first();
  // Pre-existing configured roots are never adopted or replaced by bootstrap.
  if(c.configured&&!existing)return {status:'blocked'};
  if(existing&&(existing.binding_hash!==hash||existing.my_root_id!==my||existing.state==='conflict'))return {status:'conflict'};
  if(existing&&c.configured&&(!complete(rows(existing),my)||rows(existing).some((v,i)=>v!==c.configured[i])))return {status:'conflict'};
  const t=epoch();await db.prepare("INSERT OR IGNORE INTO server_drive_bootstrap(id,binding_hash,my_root_id,state,created,updated) VALUES(1,?,?,'pending',?,?)").bind(hash,my,t,t).run();
  lease=randomBytes(16).toString('hex');const claim=await db.prepare("UPDATE server_drive_bootstrap SET lease_token=?,lease_until=?,attempts=CASE WHEN state='ready' THEN attempts ELSE attempts+1 END,updated=? WHERE id=1 AND binding_hash=? AND my_root_id=? AND state IN ('pending','ready') AND (state='ready' OR attempts<10) AND lease_until<=?").bind(lease,t+600,t,hash,my,t).run();
  if(claim.meta?.changes!==1)return {status:'pending'};
  const current=async()=>{const r=await db.prepare("SELECT * FROM server_drive_bootstrap WHERE id=1 AND binding_hash=? AND my_root_id=? AND lease_token=? AND lease_until>?").bind(hash,my,lease,epoch()).first();if(!r||env.SERVER_DRIVE_BOOTSTRAP_ENABLED!=='true'||binding(config(env),my)!==hash)throw denied();return r};
  let row=await current(),ids=rows(row),ready=row.state==='ready';
  if(ids.every(x=>x===null)){
   if(ready||await lookup(c,my,names[0],fetcher))throw new Conflict();
   const r=(await drive(c,'GET','/files/generateIds'+q({count:'4',space:'drive',type:'files'}),null,fetcher)).data;
   if(!Array.isArray(r.ids)||r.ids.length!==4||!complete(r.ids,my))throw denied();ids=r.ids;await current();
   const saved=await db.prepare('UPDATE server_drive_bootstrap SET root_id=?,run_id=?,assets_id=?,temp_id=?,updated=? WHERE id=1 AND binding_hash=? AND lease_token=? AND lease_until>? AND root_id IS NULL AND run_id IS NULL AND assets_id IS NULL AND temp_id IS NULL').bind(...ids,epoch(),hash,lease,epoch()).run();if(saved.meta?.changes!==1)throw denied();
  }
  if(!complete(ids,my))throw new Conflict();
  for(let i=0;i<4;i++){
   const id=ids[i],name=names[i],parent=i===0?my:ids[0];await current();
   const found=await lookup(c,parent,name,fetcher);if(found&&found.id!==id)throw new Conflict();
   let object=await drive(c,'GET','/files/'+id+q({fields:FIELDS}),null,fetcher,[200,404]);
   const created=object.status===404;
   if(created){
    if(found||ready)throw new Conflict();
    // Recheck live provider identity and parent ACL just before each empty
    // folder create; a disconnected/rebound account or newly shared parent
    // must not receive a new central namespace. No permissions are altered.
    if(await preflight(c,fetcher)!==my)throw new Conflict();
    if(parent!==my){const p=await drive(c,'GET','/files/'+parent+q({fields:FIELDS}),null,fetcher,[200,404]);if(p.status!==200||!exactFolder(p.data,parent,names[0],my)||!await acl(c,parent,fetcher))throw new Conflict()}
    await current();
    // A lost acknowledgement is recoverable on manual retry using this exact
    // durable Google-generated ID; Google returns 409 rather than duplicates.
    await drive(c,'POST','/files'+q({fields:'id'}),{id,name,mimeType:FOLDER,parents:[parent],description:marker(name)},fetcher,[200,201,409]);
    object=await drive(c,'GET','/files/'+id+q({fields:FIELDS}),null,fetcher,[200,404]);
   }
   if(object.status!==200)throw denied();if(!exactFolder(object.data,id,name,parent)||!await acl(c,id,fetcher))throw new Conflict();
   const after=await lookup(c,parent,name,fetcher);if(!after)throw denied();if(after.id!==id||!exactFolder(after,id,name,parent))throw new Conflict();
   // One newly created folder per owner-authorized invocation. All prior
   // folders have been independently read back in order; no new IDs are
   // allocated on the next call. Final verification is a read-only phase.
   if(created){await current();return {status:'pending',phase:'continue',verifiedFolders:i+1,reservedRoots:rootConfig(ids)}}
  }
  // The production provider's *same* exact account/root/ACL validation must
  // accept the complete set before returning active integration bindings.
  const verified=await serverStorageIdentity({...env,...rootConfig(ids)},fetcher);if(!verified.ready)throw denied();await current();
  const done=await db.prepare("UPDATE server_drive_bootstrap SET state='ready',updated=? WHERE id=1 AND binding_hash=? AND lease_token=? AND lease_until>? AND root_id=? AND run_id=? AND assets_id=? AND temp_id=?").bind(epoch(),hash,lease,epoch(),...ids).run();if(done.meta?.changes!==1)throw denied();
  return {status:'ready',roots:rootConfig(ids),identity:verified.identity};
 }catch(e){if(lease&&hash&&e instanceof Conflict){try{await db.prepare("UPDATE server_drive_bootstrap SET state='conflict',updated=? WHERE id=1 AND binding_hash=? AND lease_token=? AND lease_until>?").bind(epoch(),hash,lease,epoch()).run()}catch{}}return {status:e instanceof Conflict?'conflict':'pending'}}finally{
  if(lease&&hash)try{await db.prepare('UPDATE server_drive_bootstrap SET lease_token=NULL,lease_until=0 WHERE id=1 AND binding_hash=? AND lease_token=?').bind(hash,lease).run()}catch{}
 }
}
