// Dedicated server Drive only. No public routes, auth-roster enrollment, raw
// provider credentials, arbitrary tool execution, or caller-supplied URLs.
import {pipelineLabels} from './pipeline-navigation.js';
import {createHash} from 'node:crypto';
import {projectSavedStyleControls} from './visual-quality-projection.js';
const ORIGIN='https://backend.composio.dev';
const GOOGLE='https://www.googleapis.com/drive/v3';
const FOLDER='application/vnd.google-apps.folder';
const ID=/^[-_A-Za-z0-9]{1,180}$/;
const CONFIG=/^ac_[A-Za-z0-9_-]{1,180}$/;
const CONNECTION=/^ca_[A-Za-z0-9_-]{1,180}$/;
const PROJECT=/^pr_[A-Za-z0-9_-]{1,180}$/;
const R2_STAGING_HOST=/^temp\.[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/;
const PIPELINE=/^[a-z0-9][a-z0-9-]{0,63}$/;
const VIDEO_RUN=/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const INSTANCE=/^[a-f0-9]{32}$/;
const FIELDS='id,name,mimeType,parents,ownedByMe,shared,trashed,description';
const PERMS='nextPageToken,permissions(id,type,role,allowFileDiscovery)';
const OBJECT_FIELDS=FIELDS+',size,sha256Checksum,md5Checksum';
const SHA=/^[a-f0-9]{64}$/;
const MD5=/^[a-f0-9]{32}$/;
const MIME=/^[a-z0-9][a-z0-9+.-]{0,63}\/[a-z0-9][a-z0-9+.-]{0,95}$/;
const SAFE_NAME=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/;
const ACCOUNT=/^[A-Za-z0-9_-]{22}$/;
const LAYOUT=['thumbnails','captions','packages','videos','temporary','manifest'];
const CHUNK=1024*1024,ALIGN=256*1024,MAX_ARTIFACT=512*1024*1024;
const MAX_RELAY=32*1024*1024;
const SESSION_TTL=24*60*60*1000;
const MAX_FREE_BYTES=15_000_000_000;
const HEADROOM=256*1024*1024;
const denied=()=>Error('Dedicated server storage unavailable or operation outside scope.');
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(o,k)=>object(o)&&Object.keys(o).sort().join(',')===k;
const isId=x=>typeof x==='string'&&ID.test(x);
const clean=(v,max=200)=>typeof v==='string'&&v.length>0&&v.length<=max&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v);
const num=v=>typeof v==='string'&&/^\d{1,20}$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),v=>v.toString(16).padStart(2,'0')).join('');
const routeFields=['project','auth','account','user'];
const physicalFields=['owner','root','run','assets','temp'];
const routeValid=r=>exact(r,'account,auth,project,user')&&typeof r.project==='string'&&PROJECT.test(r.project)&&typeof r.auth==='string'&&CONFIG.test(r.auth)&&typeof r.account==='string'&&CONNECTION.test(r.account)&&clean(r.user);
const sameFields=(a,b,fields)=>fields.every(k=>a[k]===b[k]);
const identityFor=(route,physical)=>digest(['pidailey-server-drive-v1',...routeFields.map(k=>route[k]),...physicalFields.map(k=>physical[k])]);
// The only project-sharing exception is an operator-pinned relocation of the
// existing namespace. Credentials and tool calls still use the active route.
function lineage(e,c){
 const raw=e.SERVER_DRIVE_IDENTITY_LINEAGE;
 if(raw===undefined)return null;
 if(typeof raw!=='string'||raw.length>4096||e.SERVER_DRIVE_BOOTSTRAP_ENABLED==='true'||!e.WORKFLOW_DB)throw denied();
 let l;try{l=JSON.parse(raw)}catch{throw denied()}
 if(!exact(l,'active,bootstrapBindingHash,legacy,legacyIdentity,physical,version')||l.version!==1||!routeValid(l.active)||!routeValid(l.legacy)||!sameFields(l.active,c,routeFields)||l.active.project===l.legacy.project||l.active.auth===l.legacy.auth||l.active.account===l.legacy.account||!exact(l.physical,'assets,owner,root,run,temp')||!sameFields(l.physical,c,physicalFields)||typeof l.legacyIdentity!=='string'||!SHA.test(l.legacyIdentity)||typeof l.bootstrapBindingHash!=='string'||!SHA.test(l.bootstrapBindingHash))throw denied();
 // In the consolidated project, prove role-specific credentials/configs rather
 // than merely removing the previous project separation guard. Shared user IDs
 // are possible at Composio, but membership and storage must not share a config,
 // connection or credential. Do not activate lineage with only legacy fallback
 // aliases or missing role pins.
 const memberKey=e.WORKFLOW_DRIVE_COMPOSIO_API_KEY,mailKey=e.WORKFLOW_COMPOSIO_API_KEY,memberAuth=e.WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID,mailAccount=e.WORKFLOW_GMAIL_CONNECTION_ID;
 if(e.WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID!==c.project||e.WORKFLOW_COMPOSIO_PROJECT_ID!==c.project||!clean(memberKey,1000)||memberKey.length<=16||!clean(mailKey,1000)||mailKey.length<=16||new Set([c.key,memberKey,mailKey]).size!==3||typeof memberAuth!=='string'||!CONFIG.test(memberAuth)||typeof mailAccount!=='string'||!CONNECTION.test(mailAccount)||[memberAuth,e.WORKFLOW_GMAIL_AUTH_CONFIG_ID,e.WORKFLOW_COMPOSIO_AUTH_CONFIG_ID].includes(c.auth)||[mailAccount,e.WORKFLOW_DRIVE_COMPOSIO_CONNECTION_ID,e.COMPOSIO_DRIVE_CONNECTION_ID,e.DRIVE_COMPOSIO_CONNECTION_ID].includes(c.account))throw denied();
 return l;
}
function config(e){
 const c={key:e.SERVER_DRIVE_COMPOSIO_API_KEY,user:e.SERVER_DRIVE_COMPOSIO_USER_ID,project:e.SERVER_DRIVE_COMPOSIO_PROJECT_ID,auth:e.SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID,account:e.SERVER_DRIVE_COMPOSIO_CONNECTION_ID,owner:e.SERVER_DRIVE_OWNER_PERMISSION_ID,root:e.SERVER_DRIVE_ROOT_ID,run:e.SERVER_DRIVE_RUN_ROOT_ID,assets:e.SERVER_DRIVE_USER_ASSETS_ROOT_ID,temp:e.SERVER_DRIVE_TEMP_ROOT_ID,stagingHost:e.SERVER_DRIVE_COMPOSIO_STAGING_HOST};
 if(!clean(c.key,1000)||c.key.length<=16||!clean(c.user)||typeof c.project!=='string'||!PROJECT.test(c.project)||typeof c.auth!=='string'||!CONFIG.test(c.auth)||typeof c.account!=='string'||!CONNECTION.test(c.account)||!isId(c.owner)||[c.root,c.run,c.assets,c.temp].some(x=>!isId(x))||new Set([c.root,c.run,c.assets,c.temp]).size!==4)throw denied();
 // Composio Files can return an S3-compatible R2 presigned URL. Only the
 // exact operator-pinned host is accepted; never trust a generic R2 suffix.
 if(c.stagingHost!==undefined&&(typeof c.stagingHost!=='string'||!R2_STAGING_HOST.test(c.stagingHost)))throw denied();
 // Credential and config aliases remain forbidden even in lineage mode.
 if([e.WORKFLOW_DRIVE_COMPOSIO_API_KEY,e.WORKFLOW_COMPOSIO_API_KEY,e.COMPOSIO_DRIVE_API_KEY,e.COMPOSIO_API_KEY].includes(c.key)||[e.WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID,e.COMPOSIO_DRIVE_AUTH_CONFIG_ID,e.DRIVE_COMPOSIO_AUTH_CONFIG_ID].includes(c.auth))throw denied();
 c.lineage=lineage(e,c);
 if(!c.lineage&&[e.WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID,e.WORKFLOW_COMPOSIO_PROJECT_ID].includes(c.project))throw denied();
 c.db=c.lineage?e.WORKFLOW_DB:null;
 return c;
}
function runScope(s){
 if(!exact(s,'creation_instance,pipeline,run')||Object.values(s).some(x=>typeof x!=='string')||!PIPELINE.test(s.pipeline)||s.pipeline!=='video'&&!Object.hasOwn(pipelineLabels,s.pipeline)||!(s.pipeline==='video'?VIDEO_RUN:PIPELINE).test(s.run)||!INSTANCE.test(s.creation_instance))throw denied();
 return {name:s.pipeline+'--'+s.run+'--'+s.creation_instance,marker:'Pidailey server run '+s.pipeline+'/'+s.run+' '+s.creation_instance};
}
async function json(c,path,opts,fetcher){
 let r;
 try{r=await fetcher(ORIGIN+path,{...opts,headers:{...opts.headers,'x-api-key':c.key},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});}catch{throw denied()}
 if(!r.ok)throw denied();
 let body;try{const reader=r.body?.getReader();if(!reader)throw denied();let size=0,raw='';const decoder=new TextDecoder('utf-8',{fatal:true});try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>256000)throw denied();raw+=decoder.decode(value,{stream:true});}}finally{await reader.cancel().catch(()=>{});}body=JSON.parse(raw+decoder.decode());}catch{throw denied()}
 if(!object(body))throw denied();return body;
}
async function upstream(c,method,path,body,fetcher,statuses=[200]){
 // This is intentionally private and called exclusively by the fixed methods
 // below. Composio injects OAuth; no OAuth credential is accessed.
 const res=await json(c,'/api/v3.1/tools/execute/proxy',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({connected_account_id:c.account,user_id:c.user,endpoint:GOOGLE+path,method,...(body?{body}:{})})},fetcher);
 if(!statuses.includes(res.status)||!object(res.data))throw denied();return res;
}
async function tool(c,slug,args,fetcher){
 const res=await json(c,'/api/v3.1/tools/execute/'+slug,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({connected_account_id:c.account,user_id:c.user,arguments:args})},fetcher);
 if(res.successful!==true||res.error||!object(res.data))throw denied();return res.data;
}
const q=x=>'?'+new URLSearchParams(x);
async function account(c,fetcher){
 const data=await json(c,'/api/v3/connected_accounts'+q({toolkit_slugs:'googledrive',user_ids:c.user,auth_config_ids:c.auth,account_type:'PRIVATE',limit:'100'}),{},fetcher);
 if(data.next_cursor||!Array.isArray(data.items)||data.items.length!==1)throw denied();
 const a=data.items[0];
 if(a.id!==c.account||a.user_id!==c.user||a.auth_config?.id!==c.auth||a.toolkit?.slug!=='googledrive'||String(a.status).toLowerCase()!=='active'||a.is_disabled||[a.account_type,a.experimental?.account_type].some(x=>x!==undefined&&String(x).toUpperCase()!=='PRIVATE')||[data.project_id,a.project_id,a.auth_config?.project_id].some(x=>x!==undefined&&x!==null&&x!==c.project))throw denied();
 const about=(await upstream(c,'GET','/about'+q({fields:'user(permissionId),storageQuota(limit,usage)'}),null,fetcher)).data;
 if(about.user?.permissionId!==c.owner)throw denied();
 const limit=num(about.storageQuota?.limit),usage=num(about.storageQuota?.usage);
 if(limit===null||usage===null||limit<=0)throw denied();
 const ceiling=Math.min(limit,MAX_FREE_BYTES);
 return {limitBytes:ceiling,usageBytes:usage,availableBytes:Math.max(0,ceiling-usage-HEADROOM)};
}
async function metadata(c,id,fetcher){return (await upstream(c,'GET','/files/'+id+q({fields:FIELDS}),null,fetcher,[200,404]));}
async function privateACL(c,id,fetcher){
 const data=(await upstream(c,'GET','/files/'+id+'/permissions'+q({fields:PERMS,pageSize:'100'}),null,fetcher)).data;
 if(data.nextPageToken||!Array.isArray(data.permissions)||data.permissions.length!==1)throw denied();
 const p=data.permissions[0];if(p.id!==c.owner||p.type!=='user'||p.role!=='owner')throw denied();
}
function folder(m,id,name,parent,description,trashed=false){
 if(m?.id!==id||m.name!==name||m.mimeType!==FOLDER||m.ownedByMe!==true||m.shared!==false||m.trashed!==trashed||!Array.isArray(m.parents)||m.parents.length!==1||m.parents[0]!==parent||description!==null&&m.description!==description)throw denied();
}
async function roots(c,fetcher){
 const my=(await upstream(c,'GET','/files/root'+q({fields:'id,mimeType,ownedByMe,shared,trashed'}),null,fetcher)).data;
 if(!isId(my.id)||[c.root,c.run,c.assets,c.temp].includes(my.id)||my.mimeType!==FOLDER||my.ownedByMe!==true||my.shared!==false||my.trashed!==false)throw denied();await privateACL(c,my.id,fetcher);
 for(const [id,name,parent] of [[c.root,'pidailey-server',my.id],[c.run,'run',c.root],[c.assets,'user_assets',c.root],[c.temp,'temporary',c.root]]){
  const m=await metadata(c,id,fetcher);if(m.status!==200)throw denied();folder(m.data,id,name,parent,'Pidailey dedicated server storage v1: '+name);await privateACL(c,id,fetcher);
 }
 if(c.lineage){
  // The old completed bootstrap journal establishes physical lineage; it must
  // not be reset, rebound, recreated or modified during transport consolidation.
  const r=await c.db.prepare('SELECT state,binding_hash,my_root_id,root_id,run_id,assets_id,temp_id,lease_token,lease_until FROM server_drive_bootstrap WHERE id=1').first();
  if(!r||r.state!=='ready'||r.binding_hash!==c.lineage.bootstrapBindingHash||r.my_root_id!==my.id||r.root_id!==c.root||r.run_id!==c.run||r.assets_id!==c.assets||r.temp_id!==c.temp||r.lease_token!==null||r.lease_until!==0)throw denied();
 }
}
async function verified(c,fetcher){
 // An operator pin is a consistency check, not a caller-controlled identity
 // override. Derive it from the historical tuple and pinned physical namespace.
 const identity=await identityFor(c.lineage?c.lineage.legacy:c,c);
 if(c.lineage&&identity!==c.lineage.legacyIdentity)throw denied();
 const a=await account(c,fetcher);await roots(c,fetcher);return {identity,...a};
}
export async function serverStorageIdentity(env,fetcher=fetch){
 try{return {ready:true,...await verified(config(env),fetcher)}}catch{return {ready:false}}
}
const forbidden=(c,id)=>!isId(id)||[c.root,c.run,c.assets,c.temp].includes(id);
async function inspect(c,s,id,fetcher,allowMissing=false,allowTrashed=false){
 if(forbidden(c,id))throw denied();const m=await metadata(c,id,fetcher);
 if(m.status===404&&allowMissing)return null;if(m.status!==200)throw denied();
 const trashed=allowTrashed&&m.data.trashed===true;folder(m.data,id,s.name,c.run,s.marker,trashed);await privateACL(c,id,fetcher);return trashed?'trashed':'ready';
}
async function generated(c,count,fetcher){
 const r=(await upstream(c,'GET','/files/generateIds'+q({count:String(count),space:'drive',type:'files'}),null,fetcher)).data;
 if(!Array.isArray(r.ids)||r.ids.length!==count||r.ids.some(x=>forbidden(c,x))||new Set(r.ids).size!==count)throw denied();return r.ids;
}
async function child(c,id,name,parent,marker,fetcher,create=false){
 if(forbidden(c,id)||id===parent)throw denied();let m=await metadata(c,id,fetcher);
 if(m.status===404){if(!create)return false;await upstream(c,'POST','/files'+q({fields:'id'}),{id,name,mimeType:FOLDER,parents:[parent],description:marker},fetcher,[200,201,409]);m=await metadata(c,id,fetcher);}
 if(m.status!==200)throw denied();folder(m.data,id,name,parent,marker);await privateACL(c,id,fetcher);return true;
}
function hashes(bytes){
 if(!(bytes instanceof Uint8Array))throw denied();
 return {sha256:createHash('sha256').update(bytes).digest('hex'),md5:createHash('md5').update(bytes).digest('hex')};
}
function signedObjectURL(c,raw){
 if(typeof raw!=='string'||raw.length>3500)throw denied();let u;try{u=new URL(raw)}catch{throw denied()}
 const s3=/^(?:[a-z0-9][a-z0-9.-]*\.)?s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/;
 const pinnedR2=typeof c.stagingHost==='string'&&R2_STAGING_HOST.test(c.stagingHost)&&u.hostname===c.stagingHost;
 if(u.protocol!=='https:'||!(s3.test(u.hostname)||pinnedR2)||u.username||u.password||u.port||u.hash||!u.pathname||u.pathname==='/')throw denied();
 const date=u.searchParams.get('X-Amz-Date'),seconds=Number(u.searchParams.get('X-Amz-Expires'));
 if(!/^\d{8}T\d{6}Z$/.test(date||'')||!Number.isInteger(seconds)||seconds<=0||seconds>3600||!u.searchParams.get('X-Amz-Signature'))throw denied();
 const iso=date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8)+'T'+date.slice(9,11)+':'+date.slice(11,13)+':'+date.slice(13,15)+'Z';
 const expires=Date.parse(iso)+seconds*1000;if(!Number.isFinite(expires)||expires<=Date.now())throw denied();return {url:u.href,expires};
}
async function stage(c,name,mime,md5,fetcher){
 const d=await json(c,'/api/v3.1/files/upload/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({toolkit_slug:'googledrive',tool_slug:'GOOGLEDRIVE_RESUMABLE_UPLOAD',filename:name,mimetype:mime,md5})},fetcher);
 const key=d.key;if(!clean(key,600)||key.includes('..')||d.metadata?.storage_backend!=='s3'||d.type!=='new')throw denied();
 const signed=signedObjectURL(c,d.newPresignedUrl||d.new_presigned_url);if(!decodeURIComponent(new URL(signed.url).pathname).endsWith('/'+key))throw denied();
 return {key,...signed};
}
async function putSmall(c,o,bytes,fetcher){
 const already=await objectReadback(c,o,fetcher,false,true);if(already)return;
 const h=hashes(bytes);if(bytes.length!==o.size||h.sha256!==o.sha256||h.md5!==o.md5)throw denied();
 const st=await stage(c,o.name,o.mime,o.md5,fetcher);let put;try{put=await fetcher(st.url,{method:'PUT',headers:{'content-type':o.mime},body:bytes,redirect:'error',signal:AbortSignal.timeout(30000)})}catch{throw denied()}if(!put.ok)throw denied();
 await finishObject(c,o,st.key,fetcher);
}
async function objectReadback(c,o,fetcher,publicView=false,allowMissing=false){
 if(forbidden(c,o.id)||o.id===o.parent)throw denied();const m=await upstream(c,'GET','/files/'+o.id+q({fields:OBJECT_FIELDS}),null,fetcher,[200,404]);
 if(m.status===404&&allowMissing)return false;
 const f=m.data;if(m.status!==200||f.id!==o.id||f.name!==o.name||f.mimeType!==o.mime||f.description!==o.marker||f.ownedByMe!==true||f.trashed!==false||f.shared!==publicView||!Array.isArray(f.parents)||f.parents.length!==1||f.parents[0]!==o.parent||num(f.size)!==o.size||f.sha256Checksum!==o.sha256||o.md5&&f.md5Checksum!==o.md5)throw denied();
 if(!publicView)await privateACL(c,o.id,fetcher);else{
  const a=(await upstream(c,'GET','/files/'+o.id+'/permissions'+q({fields:PERMS,pageSize:'100'}),null,fetcher)).data;
  if(a.nextPageToken||!Array.isArray(a.permissions)||a.permissions.length!==2||!a.permissions.some(p=>p.id===c.owner&&p.role==='owner'&&p.type==='user')||!a.permissions.some(p=>p.type==='anyone'&&p.role==='reader'&&p.allowFileDiscovery===false))throw denied();
 }
 return true;
}
async function finishObject(c,o,key,fetcher){
 await tool(c,'GOOGLEDRIVE_RESUMABLE_UPLOAD',{file_to_upload:{name:o.name,mimetype:o.mime,s3key:key},metadata:{id:o.id,name:o.name,parents:[o.parent],description:o.marker,mimeType:o.mime},chunkSize:256*1024},fetcher);
 await objectReadback(c,o,fetcher);
}
function manifestObject(raw,s,folderId,id){
 const bytes=new TextEncoder().encode(JSON.stringify({schema:1,pipeline:raw.pipeline,run:raw.run,creation_instance:raw.creation_instance,state_ref:'workflow-authoritative-run'})+'\n');
 return {bytes,o:{id,name:'run-details.json',parent:folderId,marker:s.marker+' manifest',mime:'application/json',size:bytes.length,...hashes(bytes)}};
}
async function layoutRun(c,raw,s,verb,args,identity,availableBytes,fetcher){
 const folderId=args.folderId;if(await inspect(c,s,folderId,fetcher)!=='ready')throw denied();
 if(verb==='reserveLayout'){const ids=await generated(c,LAYOUT.length,fetcher);if(ids.includes(folderId))throw denied();return {identity,folderId,layout:Object.fromEntries(LAYOUT.map((k,i)=>[k,ids[i]]))};}
 const layout=args.layout;if(!exact(layout,[...LAYOUT].sort().join(','))||Object.values(layout).some(x=>forbidden(c,x)||x===folderId)||new Set(Object.values(layout)).size!==LAYOUT.length)throw denied();
 // Keep each invocation within the Workers Free external request budget.
 // Verify the exact fixed IDs before any create; never allocate replacements.
 let done=0,created=0;
 for(const k of LAYOUT.slice(0,-1)){
  if(await child(c,layout[k],k,folderId,s.marker+' '+k,fetcher,false)){done++;continue}
  if(verb==='createLayout'&&created<2){if(availableBytes<=0)throw denied();await child(c,layout[k],k,folderId,s.marker+' '+k,fetcher,true);created++;done++}
 }
 const {bytes,o}=manifestObject(raw,s,folderId,layout.manifest);
 if(await objectReadback(c,o,fetcher,false,true))done++;
 else if(verb==='createLayout'&&done===LAYOUT.length-1&&created===0){if(availableBytes<bytes.length)throw denied();await putSmall(c,o,bytes,fetcher);done++}
 return {identity,folderId,layout,state:done===LAYOUT.length?'ready':done?'partial':'missing'};
}
async function readSmall(c,o,fetcher){
 await objectReadback(c,o,fetcher);
 const res=await json(c,'/api/v3.1/tools/execute/proxy',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({connected_account_id:c.account,user_id:c.user,endpoint:GOOGLE+'/files/'+o.id+q({alt:'media'}),method:'GET'})},fetcher);
 if(res.status!==200)throw denied();
 // Composio may parse an authenticated JSON media response instead of
 // returning its binary descriptor. Only recover exact canonical bytes.
 if(o.mime==='application/json'&&!Object.hasOwn(res,'binary_data')&&res.data&&Object.getPrototypeOf(res.data)===Object.prototype){
  const bytes=new TextEncoder().encode(JSON.stringify(res.data)+'\n');
  if(bytes.length!==o.size||hashes(bytes).sha256!==o.sha256)throw denied();return bytes;
 }
 if(num(res.binary_data?.size)!==o.size)throw denied();
 const st=signedObjectURL(c,res.binary_data?.url);let r;try{r=await fetcher(st.url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})}catch{throw denied()}if(!r.ok||!r.body)throw denied();
 const reader=r.body.getReader(),bytes=new Uint8Array(o.size);let offset=0;try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>bytes.length)throw denied();bytes.set(value,offset);offset+=value.length;}}finally{await reader.cancel().catch(()=>{});}
 if(offset!==o.size||hashes(bytes).sha256!==o.sha256)throw denied();return bytes;
}
function profileObject(scope,args){
 if(!['profile','avatar'].includes(args.kind)||!Number.isSafeInteger(args.revision)||args.revision<1||typeof args.sha256!=='string'||!SHA.test(args.sha256)||!Number.isSafeInteger(args.size)||args.size<1||args.size>(args.kind==='profile'?4096:1048576)||args.kind==='profile'&&args.mime!=='application/json'||args.kind==='avatar'&&!['image/jpeg','image/png','image/webp'].includes(args.mime))throw denied();
 const ext=args.kind==='profile'?'json':{'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[args.mime];
 return {id:args.fileId,parent:args.folderId,name:args.kind+'-'+args.revision+'-'+args.sha256+'.'+ext,marker:'Pidailey server user '+scope.accountId+' '+args.kind+' '+args.revision+' '+args.sha256,mime:args.mime,size:args.size,sha256:args.sha256};
}
export async function serverStorageProfile(env,scope,verb,args,fetcher=fetch){
 if(!exact(scope,'accountId')||typeof scope.accountId!=='string'||!ACCOUNT.test(scope.accountId))throw denied();
 const c=config(env),s={name:scope.accountId,marker:'Pidailey server user '+scope.accountId};
 const objectVerb=['reserve-object','put-object','get-object','inspect-object'].includes(verb);
 if(!objectVerb&&!['prepare','reserve','create','inspect'].includes(verb))throw denied();
 const keys=objectVerb?'expectedIdentity,folderId,kind,mime,revision,sha256,size'+(verb==='reserve-object'?'':',fileId')+(verb==='put-object'?',bytes':''):'expectedIdentity'+(['create','inspect'].includes(verb)?',folderId':'');
 if(!exact(args,keys.split(',').sort().join(',')))throw denied();
 if(Object.hasOwn(args,'folderId')&&forbidden(c,args.folderId)||Object.hasOwn(args,'fileId')&&(forbidden(c,args.fileId)||args.folderId===args.fileId))throw denied();
 const a=await verified(c,fetcher),identity=a.identity;if(args.expectedIdentity!==identity)throw denied();
 if(verb==='prepare'){
  const result=(await upstream(c,'GET','/files'+q({q:`trashed = false and mimeType = '${FOLDER}' and '${c.assets}' in parents and name = '${s.name}'`,fields:'nextPageToken,incompleteSearch,files('+FIELDS+')',pageSize:'100',corpora:'user'}),null,fetcher)).data;
  if(result.incompleteSearch||result.nextPageToken||!Array.isArray(result.files)||result.files.length>1)throw denied();if(!result.files.length)return {identity,state:'missing'};
  const folderId=result.files[0].id;if(!await child(c,folderId,s.name,c.assets,s.marker,fetcher))throw denied();return {identity,folderId,state:'ready'};
 }
 if(verb==='reserve'){if(a.availableBytes<=0)throw denied();return {identity,folderId:(await generated(c,1,fetcher))[0]};}
 const folderId=args.folderId;
 if(verb==='create'||verb==='inspect'){if(verb==='create'&&a.availableBytes<=0)throw denied();return {identity,folderId,state:await child(c,folderId,s.name,c.assets,s.marker,fetcher,verb==='create')?'ready':'missing'};}
 if(!await child(c,folderId,s.name,c.assets,s.marker,fetcher))throw denied();
 const o=profileObject(scope,args);
 if(verb==='reserve-object'){if(a.availableBytes<o.size)throw denied();const [fileId]=await generated(c,1,fetcher);if(fileId===folderId)throw denied();return {identity,fileId};}
 if(verb==='inspect-object')return {identity,fileId:o.id,state:await objectReadback(c,o,fetcher,false,true)?'ready':'missing'};
 if(verb==='get-object')return {identity,fileId:o.id,bytes:await readSmall(c,o,fetcher)};
 if(!(args.bytes instanceof Uint8Array)||args.bytes.length!==o.size)throw denied();const h=hashes(args.bytes);if(h.sha256!==o.sha256)throw denied();o.md5=h.md5;
 if(!await objectReadback(c,o,fetcher,false,true)){if(a.availableBytes<o.size)throw denied();await putSmall(c,o,args.bytes,fetcher);}
 return {identity,fileId:o.id,state:'ready'};
}
// Private reusable style snapshots are independent of every run incarnation.
// The trusted broker owns exact creator authentication, canonical source
// validation and the reservation journal. No arbitrary Drive locators,
// public links, source footage or caller-chosen filename can be supplied.
const styleCanonical=v=>Array.isArray(v)?'['+v.map(styleCanonical).join(',')+']':object(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+styleCanonical(v[k])).join(',')+'}':JSON.stringify(v);
function styleBytes(scope,bytes,size,expectedSha,expectedMd5){
 if(!(bytes instanceof Uint8Array)||bytes.length!==size)throw denied();
 const h=hashes(bytes);if(h.sha256!==expectedSha||h.md5!==expectedMd5)throw denied();
 let raw,value;try{raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);value=JSON.parse(raw)}catch{throw denied()}
 if(raw!==JSON.stringify(value)+'\n'||!exact(value,'account_id,controls,name,schema,source,style_id')||value.schema!=='pidailey.saved_style.v1'||value.account_id!==scope.accountId||value.style_id!==scope.styleId||!clean(value.name,70)||new TextEncoder().encode(value.name).length>70)throw denied();
 const s=value.source;
 if(!exact(s,'creation_instance,head,reference_report_sha256,revision,run,style_manifest_sha256')||typeof s.run!=='string'||!VIDEO_RUN.test(s.run)||['constructor','prototype','__proto__'].includes(s.run)||typeof s.creation_instance!=='string'||!INSTANCE.test(s.creation_instance)||/^0+$/.test(s.creation_instance)||typeof s.head!=='string'||!/[a-f0-9]{40}/.test(s.head)||s.head.length!==40||/^0+$/.test(s.head)||!Number.isSafeInteger(s.revision)||s.revision<1||!['reference_report_sha256','style_manifest_sha256'].every(k=>typeof s[k]==='string'&&SHA.test(s[k])&&!/^0+$/.test(s[k])))throw denied();
 let controls;try{controls=projectSavedStyleControls(value.controls)}catch{throw denied()}
 if(!controls||controls.mode!=='default'||styleCanonical(controls)!==styleCanonical(value.controls))throw denied();
 return value;
}
export async function serverStorageStyle(env,scope,verb,args,fetcher=fetch){
 if(!exact(scope,'accountId,styleId')||typeof scope.accountId!=='string'||!SHA.test(scope.accountId)||/^0+$/.test(scope.accountId)||typeof scope.styleId!=='string'||!INSTANCE.test(scope.styleId)||/^0+$/.test(scope.styleId))throw denied();
 const c=config(env),keys=verb==='reserve'?'expectedIdentity,md5,sha256,size':verb==='put'?'bytes,expectedIdentity,fileId,md5,sha256,size':verb==='get'?'expectedIdentity,fileId,md5,sha256,size':null;
 if(!keys||!exact(args,keys)||typeof args.expectedIdentity!=='string'||!SHA.test(args.expectedIdentity)||typeof args.sha256!=='string'||!SHA.test(args.sha256)||typeof args.md5!=='string'||!MD5.test(args.md5)||!Number.isSafeInteger(args.size)||args.size<1||args.size>65536||verb!=='reserve'&&forbidden(c,args.fileId))throw denied();
 if(verb==='put')styleBytes(scope,args.bytes,args.size,args.sha256,args.md5);
 const a=await verified(c,fetcher),identity=a.identity;if(args.expectedIdentity!==identity)throw denied();
 const value={identity,sha256:args.sha256,size:args.size};
 if(verb==='reserve'){
  if(a.availableBytes<args.size)throw denied();const [fileId]=await generated(c,1,fetcher);
  return {...value,fileId,state:'reserved'};
 }
 // user_assets is independently verified owner-only storage. The file has
 // exact account and style marker and is never affected by a run deletion.
 const o={id:args.fileId,parent:c.assets,name:'style--'+scope.accountId+'--'+scope.styleId+'.json',marker:'Pidailey server visual style v1 '+scope.accountId+' '+scope.styleId+' '+args.sha256,mime:'application/json',size:args.size,sha256:args.sha256,md5:args.md5};
 if(verb==='put'&&!await objectReadback(c,o,fetcher,false,true)){
  if(a.availableBytes<o.size)throw denied();
  await putSmall(c,o,args.bytes,fetcher);
 }
 const bytes=await readSmall(c,o,fetcher);styleBytes(scope,bytes,o.size,o.sha256,o.md5);
 return {...value,fileId:o.id,state:'ready',...(verb==='get'?{bytes}:{})};
}
// Native resumable transport remains opt-in pending a controlled provider
// canary. The raw Google upload URI is never returned to an agent/client.
// Only the private broker may hold the authenticated encrypted receipt.
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0));
async function receiptKey(c,identity){
 const material=await crypto.subtle.importKey('raw',enc.encode(c.key),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('pidailey-server-resumable-v1'),info:enc.encode(identity)},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function sealUpload(c,identity,payload){
 const iv=crypto.getRandomValues(new Uint8Array(12)),key=await receiptKey(c,identity),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(identity)},key,enc.encode(JSON.stringify(payload)));
 return b64(iv)+'.'+b64(cipher);
}
async function openUpload(c,identity,receipt){
 if(typeof receipt!=='string'||receipt.length<50||receipt.length>8192||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(receipt))throw denied();
 try{const parts=receipt.split('.');if(parts.length!==2)throw denied();const iv=unb64(parts[0]);if(iv.length!==12)throw denied();const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:enc.encode(identity)},await receiptKey(c,identity),unb64(parts[1]));return JSON.parse(dec.decode(plain));}catch{throw denied()}
}
function uploadSession(raw){
 if(typeof raw!=='string'||raw.length>3000)throw denied();let u;try{u=new URL(raw)}catch{throw denied()}
 if(u.origin!=='https://www.googleapis.com'||u.username||u.password||u.port||u.hash||u.pathname!=='/upload/drive/v3/files')throw denied();
 const keys=[...u.searchParams.keys()].sort().join(',');if(keys!=='uploadType,upload_id'||u.searchParams.get('uploadType')!=='resumable'||!/^[-._~A-Za-z0-9]{8,2048}$/.test(u.searchParams.get('upload_id')||''))throw denied();return u.href;
}
function artifactObject(raw,s,args,id){
 if(!LAYOUT.slice(0,-1).includes(args.kind)||typeof args.name!=='string'||!SAFE_NAME.test(args.name)||args.name.includes('..')||args.name==='auth.subhajitkey'||typeof args.mime!=='string'||!MIME.test(args.mime)||!Number.isSafeInteger(args.size)||args.size<1||args.size>MAX_ARTIFACT||typeof args.sha256!=='string'||!SHA.test(args.sha256)||typeof args.md5!=='string'||!MD5.test(args.md5)||typeof args.publicSafe!=='boolean'||args.kind==='temporary'&&args.publicSafe)throw denied();
 return {id,parent:args.containerId,name:args.name,marker:s.marker+' artifact '+args.kind+' '+args.sha256,mime:args.mime,size:args.size,sha256:args.sha256,md5:args.md5};
}
// Private trusted relay, separate from the native session transport. The
// broker owns durable reservation/one-shot commit CAS and current run grant.
// A staged object is temporary provider storage only; no Drive write until
// both independent streamed hashes have matched and the broker reauthorizes.
async function relayStage(c,o,stream,fetcher){
 if(!(stream instanceof ReadableStream)||stream.locked||typeof FixedLengthStream!=='function'||!c.stagingHost)throw denied();
 const st=await stage(c,o.name,o.mime,o.md5,fetcher);
 if(new URL(st.url).hostname!==c.stagingHost)throw denied();
 const {readable,writable}=new FixedLengthStream(o.size),reader=stream.getReader(),writer=writable.getWriter();
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);
 const abort=()=>{controller.abort();reader.cancel().catch(()=>{});writer.abort().catch(()=>{});};
 controller.signal.addEventListener('abort',abort,{once:true});
 try{
  const pump=async()=>{
   const sha=createHash('sha256'),md5=createHash('md5');let count=0;
   while(true){const {done,value}=await reader.read();if(done)break;
    if(controller.signal.aborted||!(value instanceof Uint8Array)||value.byteLength===0||count+value.byteLength>o.size)throw denied();
    count+=value.byteLength;sha.update(value);md5.update(value);await writer.write(value);
   }
   if(controller.signal.aborted||count!==o.size||sha.digest('hex')!==o.sha256||md5.digest('hex')!==o.md5)throw denied();
   await writer.close();
  };
  const put=async()=>{const r=await fetcher(st.url,{method:'PUT',headers:{'content-type':o.mime},body:readable,redirect:'error',cache:'no-store',signal:controller.signal});if(!r.ok)throw denied();if(r.body)await r.body.cancel();};
  await Promise.all([pump(),put()]);if(controller.signal.aborted||st.expires<=Date.now())throw denied();return {key:st.key,expiresAt:st.expires};
 }catch{abort();throw denied()}finally{clearTimeout(timer);controller.signal.removeEventListener('abort',abort);}
}
export async function serverStorageRelay(env,raw,verb,args,stream=null,fetcher=fetch){
 if(env.SERVER_DRIVE_RELAY_PRIVATE_ENABLED!=='1')throw denied();
 const s=runScope(raw),c=config(env);if(!c.stagingHost)throw denied();
 const initial=verb==='reserve'||verb==='stage',base='containerId,expectedIdentity,folderId,kind,md5,mime,name,publicSafe,sha256,size';
 const keys=initial?(base+(verb==='stage'?',fileId':'')).split(',').sort().join(','):['commit','inspect'].includes(verb)?'expectedIdentity,receipt':null;
 if(!keys||!exact(args,keys)||verb!=='stage'&&stream!==null||verb==='stage'&&(!(stream instanceof ReadableStream)||stream.locked))throw denied();
 const a=await verified(c,fetcher),identity=a.identity;if(args.expectedIdentity!==identity)throw denied();
 if(initial){
  const o=artifactObject(raw,s,args,args.fileId);if(o.size>MAX_RELAY||args.publicSafe!==false||a.availableBytes<o.size)throw denied();await checkArtifactContainer(c,s,args,fetcher);
  if(verb==='reserve'){const [fileId]=await generated(c,1,fetcher);if([args.folderId,args.containerId].includes(fileId))throw denied();return {identity,fileId};}
  if(forbidden(c,o.id)||[args.folderId,args.containerId].includes(o.id)||await objectReadback(c,o,fetcher,false,true))throw denied();
  const {key,expiresAt}=await relayStage(c,o,stream,fetcher);
  const payload={transport:'trusted-relay-v1',scope:raw,folderId:args.folderId,containerId:args.containerId,kind:args.kind,name:args.name,mime:args.mime,size:args.size,sha256:args.sha256,md5:args.md5,publicSafe:false,fileId:o.id,key,expiresAt,stagingHost:c.stagingHost};
  return {identity,fileId:o.id,receipt:await sealUpload(c,identity,payload),expiresAt};
 }
 const p=await openUpload(c,identity,args.receipt);
 if(!exact(p,'containerId,expiresAt,fileId,folderId,key,kind,md5,mime,name,publicSafe,scope,sha256,size,stagingHost,transport')||p.transport!=='trusted-relay-v1'||p.stagingHost!==c.stagingHost||!clean(p.key,600)||p.key.includes('..')||p.publicSafe!==false||!exact(p.scope,'creation_instance,pipeline,run')||p.scope.pipeline!==raw.pipeline||p.scope.run!==raw.run||p.scope.creation_instance!==raw.creation_instance||!Number.isSafeInteger(p.expiresAt)||p.expiresAt>Date.now()+3600000||verb==='commit'&&p.expiresAt<=Date.now())throw denied();
 const o=artifactObject(raw,s,p,p.fileId);if(o.size>MAX_RELAY||forbidden(c,o.id)||[p.folderId,p.containerId].includes(o.id))throw denied();await checkArtifactContainer(c,s,p,fetcher);
 const exists=await objectReadback(c,o,fetcher,false,true);
 if(verb==='commit'&&!exists){if(a.availableBytes<o.size)throw denied();await finishObject(c,o,p.key,fetcher);}
 // Inspect is read-only, and absent is never proof an ambiguous commit failed.
 return {identity,folderId:p.folderId,fileId:o.id,state:exists||verb==='commit'?'ready':'missing',size:o.size,sha256:o.sha256};
}
async function checkArtifactContainer(c,s,args,fetcher){
 if(forbidden(c,args.folderId)||forbidden(c,args.containerId)||args.folderId===args.containerId||await inspect(c,s,args.folderId,fetcher)!=='ready'||!await child(c,args.containerId,args.kind,args.folderId,s.marker+' '+args.kind,fetcher))throw denied();
}
// Small immutable native handoff packages. This named RPC is reachable only
// through a trusted broker that independently checks live account, run and
// assignment authorization and journals the reserved ID before put. No raw
// file locator or caller-controlled name, marker, MIME, URL or ACL is exposed.
export async function serverStorageHandoff(env,raw,verb,args,fetcher=fetch){
 const s=runScope(raw),c=config(env);
 const base='containerId,expectedIdentity,folderId,md5,sha256,size';
 const keys=verb==='reserve'?base:verb==='put'?'bytes,containerId,expectedIdentity,fileId,folderId,md5,sha256,size':verb==='get'?'containerId,expectedIdentity,fileId,folderId,md5,sha256,size':null;
 if(raw.pipeline!=='video'||!keys||!exact(args,keys)||typeof args.expectedIdentity!=='string'||!SHA.test(args.expectedIdentity)||typeof args.sha256!=='string'||!SHA.test(args.sha256)||typeof args.md5!=='string'||!MD5.test(args.md5)||!Number.isSafeInteger(args.size)||args.size<1||args.size>CHUNK||forbidden(c,args.folderId)||forbidden(c,args.containerId)||args.folderId===args.containerId||verb!=='reserve'&&(forbidden(c,args.fileId)||[args.folderId,args.containerId].includes(args.fileId)))throw denied();
 if(verb==='put'){
  if(!(args.bytes instanceof Uint8Array)||args.bytes.length!==args.size)throw denied();
  const h=hashes(args.bytes);if(h.sha256!==args.sha256||h.md5!==args.md5)throw denied();
 }
 const a=await verified(c,fetcher),identity=a.identity;
 if(args.expectedIdentity!==identity)throw denied();
 await checkArtifactContainer(c,s,{folderId:args.folderId,containerId:args.containerId,kind:'packages'},fetcher);
 const value={identity,sha256:args.sha256,size:args.size};
 if(verb==='reserve'){
  if(a.availableBytes<args.size)throw denied();
  const [fileId]=await generated(c,1,fetcher);if([args.folderId,args.containerId].includes(fileId))throw denied();
  return {...value,fileId,state:'reserved'};
 }
 const o={id:args.fileId,parent:args.containerId,name:'handoff-'+args.sha256+'.zip',marker:s.marker+' handoff '+args.sha256,mime:'application/zip',size:args.size,sha256:args.sha256,md5:args.md5};
 if(verb==='put'&&!await objectReadback(c,o,fetcher,false,true)){
  if(a.availableBytes<o.size)throw denied();
  await putSmall(c,o,args.bytes,fetcher);
 }
 const bytes=await readSmall(c,o,fetcher);
 if(hashes(bytes).md5!==o.md5)throw denied();
 return {...value,fileId:o.id,state:'ready',...(verb==='get'?{bytes}:{})};
}
async function initiateArtifact(c,o,fetcher){
 const res=await json(c,'/api/v3.1/tools/execute/proxy',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({connected_account_id:c.account,user_id:c.user,endpoint:'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',method:'POST',body:{id:o.id,name:o.name,parents:[o.parent],description:o.marker,mimeType:o.mime},parameters:[{name:'Content-Type',value:'application/json; charset=UTF-8',type:'header'},{name:'X-Upload-Content-Type',value:o.mime,type:'header'},{name:'X-Upload-Content-Length',value:String(o.size),type:'header'}]})},fetcher);
 if(res.status!==200||!object(res.headers))throw denied();const locations=Object.entries(res.headers).filter(([name])=>name.toLowerCase()==='location');if(locations.length!==1)throw denied();return uploadSession(locations[0][1]);
}
async function putSession(url,headers,body,fetcher){
 let r;try{r=await fetcher(uploadSession(url),{method:'PUT',headers,body,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(30000)})}catch{throw denied()}
 if(r.headers.has('location'))throw denied();return r;
}
function readRange(r,size){
 if(r.status!==308)throw denied();const range=r.headers.get('range');if(!range)return 0;
 const m=/^bytes=0-(\d{1,10})$/.exec(range);if(!m)throw denied();const n=Number(m[1])+1;if(!Number.isSafeInteger(n)||n<=0||n>=size)throw denied();return n;
}
async function checkUploaded(c,o,fetcher){
 // Read current sharing state before applying exact two-permission checks.
 const m=await upstream(c,'GET','/files/'+o.id+q({fields:'id,shared'}),null,fetcher,[200,404]);
 if(m.status!==200||m.data.id!==o.id||typeof m.data.shared!=='boolean')throw denied();
 await objectReadback(c,o,fetcher,m.data.shared);return m.data.shared;
}
async function sessionStatus(c,p,o,fetcher){
 const r=await putSession(p.url,{'Content-Length':'0','Content-Range':'bytes */'+o.size},new Uint8Array(),fetcher);
 if(r.status===308)return {state:'pending',offset:readRange(r,o.size)};
 if([200,201].includes(r.status)){if(await checkUploaded(c,o,fetcher)&&!p.publicSafe)throw denied();return {state:'complete',offset:o.size};}
 if(r.status===404){const m=await upstream(c,'GET','/files/'+o.id+q({fields:'id,shared'}),null,fetcher,[200,404]);if(m.status===404)return {state:'expired',offset:0};if(await checkUploaded(c,o,fetcher)&&!p.publicSafe)throw denied();return {state:'complete',offset:o.size};}throw denied();
}
export async function serverStorageArtifact(env,raw,verb,args,fetcher=fetch){
 if(env.SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED!=='1')throw denied();
 const s=runScope(raw),c=config(env);
 const initial=['reserve','start'].includes(verb),base='containerId,expectedIdentity,folderId,kind,md5,mime,name,publicSafe,sha256,size';
 const keys=initial?(base+(verb==='start'?',fileId':'')).split(',').sort().join(','):verb==='chunk'?'bytes,expectedIdentity,offset,receipt':['inspect','finalize'].includes(verb)?'expectedIdentity,receipt':null;
 if(!keys||!exact(args,keys))throw denied();const a=await verified(c,fetcher),identity=a.identity;if(args.expectedIdentity!==identity)throw denied();
 if(initial){
  const o=artifactObject(raw,s,args,args.fileId);await checkArtifactContainer(c,s,args,fetcher);if(a.availableBytes<o.size)throw denied();
  if(verb==='reserve'){const [fileId]=await generated(c,1,fetcher);if([args.folderId,args.containerId].includes(fileId))throw denied();return {identity,fileId};}
  if(forbidden(c,o.id)||[args.folderId,args.containerId].includes(o.id)||await objectReadback(c,o,fetcher,false,true))throw denied();
  // Broker must already have the exact generated ID and bytes reservation
  // durably journaled. No automatic repeat after an ambiguous start.
  const url=await initiateArtifact(c,o,fetcher),expiresAt=Date.now()+SESSION_TTL;
  const payload={scope:raw,folderId:args.folderId,containerId:args.containerId,kind:args.kind,name:args.name,mime:args.mime,size:args.size,sha256:args.sha256,md5:args.md5,publicSafe:args.publicSafe,fileId:o.id,url,expiresAt};
  return {identity,fileId:o.id,receipt:await sealUpload(c,identity,payload),offset:0,expiresAt};
 }
 const p=await openUpload(c,identity,args.receipt);
 if(!exact(p,'containerId,expiresAt,fileId,folderId,kind,md5,mime,name,publicSafe,scope,sha256,size,url')||!exact(p.scope,'creation_instance,pipeline,run')||p.scope.pipeline!==raw.pipeline||p.scope.run!==raw.run||p.scope.creation_instance!==raw.creation_instance||!Number.isSafeInteger(p.expiresAt)||p.expiresAt<=Date.now()||p.expiresAt>Date.now()+SESSION_TTL)throw denied();
 const o=artifactObject(raw,s,p,p.fileId);uploadSession(p.url);await checkArtifactContainer(c,s,p,fetcher);
 if(verb==='finalize'){
  let shared=await checkUploaded(c,o,fetcher);if(shared&&!p.publicSafe)throw denied();
  if(p.publicSafe&&!shared){await upstream(c,'POST','/files/'+o.id+'/permissions'+q({fields:'id,type,role,allowFileDiscovery'}),{type:'anyone',role:'reader',allowFileDiscovery:false},fetcher);shared=await checkUploaded(c,o,fetcher);if(!shared)throw denied();}
  return {identity,folderId:p.folderId,fileId:o.id,state:'ready',size:o.size,sha256:o.sha256,...(shared?{viewLink:'https://drive.google.com/open?id='+o.id}:{})};
 }
 if(verb==='chunk'&&(!(args.bytes instanceof Uint8Array)||args.bytes.length<1||args.bytes.length>CHUNK||!Number.isSafeInteger(args.offset)||args.offset<0||args.offset>=o.size||args.offset+args.bytes.length>o.size||args.offset+args.bytes.length<o.size&&args.bytes.length%ALIGN!==0))throw denied();
 const before=await sessionStatus(c,p,o,fetcher);if(verb==='inspect'||before.state!=='pending'||before.offset!==args.offset)return {identity,fileId:o.id,...before};
 const end=args.offset+args.bytes.length-1;
 const r=await putSession(p.url,{'Content-Type':o.mime,'Content-Length':String(args.bytes.length),'Content-Range':`bytes ${args.offset}-${end}/${o.size}`},args.bytes,fetcher);
 if([200,201].includes(r.status)){if(end+1!==o.size)throw denied();if(await checkUploaded(c,o,fetcher)&&!p.publicSafe)throw denied();return {identity,fileId:o.id,state:'complete',offset:o.size};}
 if(r.status===308){const offset=readRange(r,o.size);if(offset<args.offset||offset>end+1)throw denied();return {identity,fileId:o.id,state:'pending',offset};}
 // No guess about accepted data; the next private caller first probes Range.
 throw denied();
}
// Creator-only manual viewing of an approved final output. No native upload
// ledger is inferred. Search one exact private videos folder and exact safe
// canonical filename, then verify the unique actual Drive object, checksum,
// size, MIME, parent, owner and download settings before any locator returns.
const VIEW_FIELDS='id,name,mimeType,parents,ownedByMe,shared,trashed,description,size,sha256Checksum,copyRequiresWriterPermission,capabilities(canDownload),downloadRestrictions';
const VIEW_PERMS='nextPageToken,permissions(id,type,role,emailAddress,allowFileDiscovery,deleted,expirationTime,pendingOwner)';
const viewEmail=v=>typeof v==='string'&&v.length<=254&&v===v.toLowerCase()&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)&&!/[\x00-\x1f\x7f]/.test(v);
const viewFileName=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,115}\.mp4$/i.test(v)&&!v.includes('..');
async function uploadViewAuthorization(env,raw,args){
 const auth=args.authorization;if(!exact(auth,'creation_commit,creator_id,expected_head,expected_revision,grant_id,grant_token,id,revision,sessionHash')||typeof auth.id!=='string'||!ACCOUNT.test(auth.id)||!Number.isSafeInteger(auth.revision)||auth.revision<1||typeof auth.sessionHash!=='string'||!SHA.test(auth.sessionHash)||typeof auth.creator_id!=='string'||!SHA.test(auth.creator_id)||typeof auth.creation_commit!=='string'||!/^[a-f0-9]{40}$/.test(auth.creation_commit)||typeof auth.expected_head!=='string'||!/^[a-f0-9]{40}$/.test(auth.expected_head)||!Number.isSafeInteger(auth.expected_revision)||auth.expected_revision<1||typeof auth.grant_id!=='string'||!SHA.test(auth.grant_id)||typeof auth.grant_token!=='string'||!INSTANCE.test(auth.grant_token)||!env.WORKFLOW_DB||typeof env.CONSOLE_SHARED?.workflowKeyGrant!=='function'||typeof env.CONSOLE_SHARED?.uploadDriveMediaGrantFence!=='function')throw denied();
 const session=()=>env.WORKFLOW_DB.prepare("SELECT a.id,a.email,a.drive_profile,a.owner_ref,a.revision,s.key_created FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>? AND a.id=? AND a.revision=? AND a.email=? AND a.owner_ref=? AND a.status='approved' AND a.access='full' AND EXISTS(SELECT 1 FROM run_ownership o WHERE o.pipeline='video' AND o.run=? AND o.creation_instance=? AND o.creator_id=a.owner_ref AND o.creation_commit=? AND o.status='verified' AND NOT EXISTS(SELECT 1 FROM run_ownership_deletions d WHERE d.pipeline=o.pipeline AND d.run=o.run AND d.creation_instance=o.creation_instance))").bind(auth.sessionHash,Math.floor(Date.now()/1000),auth.id,auth.revision,args.email,auth.creator_id,raw.run,raw.creation_instance,auth.creation_commit).first();
 const a=await session();if(!a||a.owner_ref!==auth.creator_id||a.email!==args.email||!clean(a.key_created,100))throw denied();
 const g=await env.CONSOLE_SHARED.workflowKeyGrant({profile:a.drive_profile,email:a.email,keyCreated:a.key_created});
 if(g?.ownerRef!==a.owner_ref||g.email!==a.email||g.profile!==a.drive_profile||g.keyCreated!==a.key_created||g.access!=='full')throw denied();
 const live=await session();if(!live||!sameFields(live,a,['id','email','drive_profile','owner_ref','revision','key_created']))throw denied();
 // Console callbacks are private service bindings, not browser assertions.
 // Revalidate the durable one-use grant lease and exact current canonical
 // source/approval after provider reads, immediately before the write.
 if(await env.CONSOLE_SHARED.uploadDriveMediaGrantFence(raw,args)!==true)throw denied();
}
function viewFile(c,v,args){
 if(!object(v)||forbidden(c,v.id)||[args.folderId,args.containerId].includes(v.id)||v.name!==args.filename||v.mimeType!=='video/mp4'||v.ownedByMe!==true||v.trashed!==false||typeof v.shared!=='boolean'||v.description!==undefined&&typeof v.description!=='string'||!Array.isArray(v.parents)||v.parents.length!==1||v.parents[0]!==args.containerId||num(v.size)!==args.size||v.sha256Checksum!==args.sha256||v.copyRequiresWriterPermission!==false||v.capabilities?.canDownload!==true)throw denied();
 if(v.downloadRestrictions!==undefined){
  if(!object(v.downloadRestrictions))throw denied();
  for(const k of ['itemDownloadRestriction','effectiveDownloadRestrictionWithContext']){const x=v.downloadRestrictions[k];if(x!==undefined&&(!object(x)||Object.keys(x).some(f=>!['restrictedForReaders','restrictedForWriters'].includes(f))||Object.values(x).some(v=>v!==false)))throw denied()}
 }
}
function viewPermission(p){return object(p)&&isId(p.id)&&p.type==='user'&&typeof p.emailAddress==='string'&&viewEmail(p.emailAddress.toLowerCase())&&[p.deleted,p.pendingOwner,p.allowFileDiscovery].every(v=>v===undefined||v===false)&&(p.expirationTime===undefined||typeof p.expirationTime==='string'&&Date.parse(p.expirationTime)>Date.now()+300000)}
async function viewAccess(c,file,args,fetcher){
 const a=(await upstream(c,'GET','/files/'+file.id+'/permissions'+q({fields:VIEW_PERMS,pageSize:'100'}),null,fetcher)).data;
 if(a.nextPageToken||!Array.isArray(a.permissions)||!a.permissions.length||a.permissions.length>2||!a.permissions.every(viewPermission)||new Set(a.permissions.map(v=>v.id)).size!==a.permissions.length)throw denied();
 const owners=a.permissions.filter(v=>v.id===c.owner&&v.role==='owner'),readers=a.permissions.filter(v=>v.id!==c.owner&&v.role==='reader'&&v.emailAddress.toLowerCase()===args.email);
 if(owners.length!==1||file.shared!==(a.permissions.length===2)||owners.length+readers.length!==a.permissions.length)throw denied();
 if(owners[0].emailAddress.toLowerCase()===args.email){if(a.permissions.length!==1)throw denied();return 'owner'}
 return readers.length===1?'reader':'none';
}
async function exactUploadView(c,args,fetcher){
 const list=(await upstream(c,'GET','/files'+q({q:"trashed = false and '"+args.containerId+"' in parents and name = '"+args.filename+"'",fields:'nextPageToken,incompleteSearch,files('+VIEW_FIELDS+')',pageSize:'32'}),null,fetcher)).data;
 if(list.nextPageToken||list.incompleteSearch===true||list.incompleteSearch!==undefined&&list.incompleteSearch!==false||!Array.isArray(list.files)||list.files.length>1)throw denied();
 if(!list.files.length)return null;
 viewFile(c,list.files[0],args);
 const f=(await upstream(c,'GET','/files/'+list.files[0].id+q({fields:VIEW_FIELDS}),null,fetcher)).data;
 viewFile(c,f,args);if(f.id!==list.files[0].id||f.shared!==list.files[0].shared||f.description!==list.files[0].description)throw denied();
 const access=await viewAccess(c,f,args,fetcher);
 // Native artifact receipts rely on the reserved marker and an owner-only
 // ACL. Manual viewing must not silently break future native transport;
 // a native object is linkable only to its already verified exact owner.
 const nativeProtected=typeof f.description==='string'&&/^Pidailey server run(?:\s|$)/.test(f.description);
 if(nativeProtected&&access!=='owner')throw denied();
 return {fileId:f.id,access};
}
// Private named RPC only; trusted Console independently resolves current
// canonical creator, artifact tuple, run/head/revision and permission journal.
// Grant is a single explicit, exact-user reader permission; never a public
// link, root/folder permission, arbitrary file selection or automatic retry.
export async function serverStorageUploadView(env,raw,verb,args,fetcher=fetch){
 const s=runScope(raw),c=config(env),base='containerId,email,expectedIdentity,filename,folderId,sha256,size';
 const grant=verb==='grant-reader';
 if(raw.pipeline!=='video'||!['inspect','grant-reader'].includes(verb)||!exact(args,grant?'authorization,confirmed,containerId,email,expectedFileId,expectedIdentity,filename,folderId,sha256,size':base)||typeof args.expectedIdentity!=='string'||!SHA.test(args.expectedIdentity)||typeof args.sha256!=='string'||!SHA.test(args.sha256)||!viewEmail(args.email)||!viewFileName(args.filename)||!Number.isSafeInteger(args.size)||args.size<1||args.size>MAX_FREE_BYTES||forbidden(c,args.folderId)||forbidden(c,args.containerId)||args.folderId===args.containerId||grant&&(args.confirmed!==true||forbidden(c,args.expectedFileId)||[args.folderId,args.containerId].includes(args.expectedFileId)))throw denied();
 const current=async()=>{
  const a=await verified(c,fetcher);if(a.identity!==args.expectedIdentity)throw denied();
  await checkArtifactContainer(c,s,{folderId:args.folderId,containerId:args.containerId,kind:'videos'},fetcher);
  return exactUploadView(c,args,fetcher);
 };
 const value={identity:args.expectedIdentity,sha256:args.sha256,size:args.size};
 const project=f=>f?{...value,fileId:f.fileId,access:f.access,state:f.access==='none'?'grant_required':'ready'}:{...value,access:'none',state:'missing'};
 const present=await current();
 if(!grant)return project(present);
 if(!present||present.fileId!==args.expectedFileId)throw denied();
 // The caller's durable grant latch serializes explicit operations. Independently
 // verify live registered creator/session/role just before the one provider write.
 await uploadViewAuthorization(env,raw,args);
 if(present.access!=='none')return project(present); // already exact owner or reader; no write
 const p=(await upstream(c,'POST','/files/'+present.fileId+'/permissions'+q({fields:'id,type,role,emailAddress',sendNotificationEmail:'false'}),{type:'user',role:'reader',emailAddress:args.email},fetcher,[200,201])).data;
 if(!isId(p.id)||p.id===c.owner||p.type!=='user'||p.role!=='reader'||p.emailAddress?.toLowerCase()!==args.email)throw denied();
 // A missing acknowledgement does not authorize replay. The caller can only
 // inspect exact ACL again; post-readback checks all roots and file identity.
 const after=await current();if(after?.fileId!==present.fileId||after.access!=='reader')throw denied();
 await uploadViewAuthorization(env,raw,args);
 return project(after);
}

// Unregistered, default-off private social media reader. Only a trusted
// in-process broker with independently verified native upload journal,
// approval/current creator and exact source may call this adapter. The
// separate social-media-source module validates each returned chunk digest.
// Never return the signed transport URL or widen the Drive ACL.
export async function openServerStorageFinalMedia(env,scope,receipt,fetcher=fetch){
 if(env.SERVER_DRIVE_SOCIAL_MEDIA_READ_ENABLED!=='1'||env.SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED!=='1')throw denied();
 const raw={pipeline:scope?.pipeline,run:scope?.run,creation_instance:scope?.creation_instance},s=runScope(raw),c=config(env),r=receipt;
 if(raw.pipeline!=='video'||!c.stagingHost||scope.owner_permission_id!==c.owner||!object(r)||r.status!=='ready'||r.transport!=='native'||r.public_safe!==0||r.offset!==r.size_bytes||r.source_revision>scope.source_revision||r.kind!=='videos'||r.mime_type!=='video/mp4'||typeof r.filename!=='string'||!r.filename.toLowerCase().endsWith('.mp4')||r.run_id!==raw.run||!sameFields(r,scope,['creation_instance','creator_id','storage_identity','folder_id','container_id'])||r.filename!==scope.artifact_filename||r.sha256!==scope.artifact_sha256||r.size_bytes!==scope.artifact_size||!SHA.test(r.storage_identity||'')||forbidden(c,r.file_id)||[r.folder_id,r.container_id].includes(r.file_id))throw denied();
 const o=artifactObject(raw,s,{containerId:r.container_id,kind:'videos',name:r.filename,mime:r.mime_type,size:r.size_bytes,sha256:r.sha256,md5:r.md5,publicSafe:false},r.file_id);
 const current=async()=>{
  const a=await verified(c,fetcher);if(a.identity!==r.storage_identity)throw denied();
  await checkArtifactContainer(c,s,{folderId:r.folder_id,containerId:r.container_id,kind:'videos'},fetcher);await objectReadback(c,o,fetcher);
  return {identity:a.identity,owner_permission_id:c.owner,folder_id:r.folder_id,parent_id:o.parent,file_id:o.id,filename:o.name,mime_type:o.mime,description:o.marker,size_bytes:o.size,sha256:o.sha256,md5:o.md5,owned_by_me:true,owner_only:true,trashed:false};
 };
 const meta=await current();
 // The Composio proxy may stage a large binary descriptor internally. Only
 // the same operator-pinned R2 hostname already used for private storage is
 // accepted, never a generic S3/other tenant URL, parsed JSON or caller URL.
 const res=await json(c,'/api/v3.1/tools/execute/proxy',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({connected_account_id:c.account,user_id:c.user,endpoint:GOOGLE+'/files/'+o.id+q({alt:'media'}),method:'GET'})},fetcher);
 if(res.status!==200||num(res.binary_data?.size)!==o.size||typeof res.binary_data?.url!=='string')throw denied();
 const st=signedObjectURL(c,res.binary_data.url);if(new URL(st.url).hostname!==c.stagingHost)throw denied();
 let reads=0,closed=false;
 const readRange=async(start,end)=>{
  if(closed||reads>=2||st.expires<=Date.now()||!Number.isSafeInteger(start)||start<0||start>=o.size||start%CHUNK!==0||end!==Math.min(o.size-1,start+CHUNK-1))throw denied();
  reads++;let x;
  try{x=await fetcher(st.url,{method:'GET',headers:{Range:'bytes='+start+'-'+end},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})}catch{throw denied()}
  if(x.status!==206||x.redirected||x.headers.has('location')||x.headers.has('content-encoding')||x.headers.get('content-range')!==`bytes ${start}-${end}/${o.size}`||x.headers.get('content-length')!==String(end-start+1)||!x.body){await x.body?.cancel().catch(()=>{});throw denied()}
  return x;
 };
 // The caller must verify current creator/approval separately and invoke this
 // fresh provider proof after byte verification prior to returning any slice.
 return {metadata:meta,readRange,recheck:async()=>{if(closed)throw denied();closed=true;return current()}};
}

export async function serverStorageRun(env,raw,verb,args={},fetcher=fetch){
 const s=runScope(raw),c=config(env);
 if(!['prepare','reserve','create','inspect','trash','reserveLayout','createLayout','inspectLayout'].includes(verb))throw denied();
 const layout=['createLayout','inspectLayout'].includes(verb);
 if(verb==='prepare'?!(exact(args,'expectedIdentity')||exact(args,'expectedIdentity,folderId')&&!forbidden(c,args.folderId)):verb==='reserve'?!exact(args,'expectedIdentity'):!exact(args,layout?'expectedIdentity,folderId,layout':'expectedIdentity,folderId')||forbidden(c,args.folderId))throw denied();
 const a=await verified(c,fetcher),identity=a.identity;
 if(args.expectedIdentity!==identity)throw denied();
 if(layout||verb==='reserveLayout'){if(verb==='reserveLayout'&&a.availableBytes<=0)throw denied();return layoutRun(c,raw,s,verb,args,identity,a.availableBytes,fetcher);}
 if(verb==='prepare'){
  if(Object.hasOwn(args,'folderId')){const folderId=args.folderId,state=await inspect(c,s,folderId,fetcher,true);return {state:state||'missing',identity,folderId};}
  const result=(await upstream(c,'GET','/files'+q({q:`trashed = false and mimeType = '${FOLDER}' and '${c.run}' in parents and name = '${s.name}'`,fields:'nextPageToken,incompleteSearch,files('+FIELDS+')',pageSize:'100',corpora:'user'}),null,fetcher)).data;
  if(result.incompleteSearch||result.nextPageToken||!Array.isArray(result.files)||result.files.length>1)throw denied();
  if(!result.files.length)return {state:'missing',identity};
  const folderId=result.files[0].id;if(await inspect(c,s,folderId,fetcher)!=='ready')throw denied();return {state:'ready',identity,folderId};
 }
 if(verb==='reserve'){
  if(a.availableBytes<=0)throw denied();
  const result=(await upstream(c,'GET','/files/generateIds'+q({count:'1',space:'drive',type:'files'}),null,fetcher)).data;
  if(!Array.isArray(result.ids)||result.ids.length!==1||forbidden(c,result.ids[0]))throw denied();return {identity,folderId:result.ids[0]};
 }
 const folderId=args.folderId;
 if(verb==='inspect')return {state:await inspect(c,s,folderId,fetcher,true,true)||'missing',identity,folderId};
 if(verb==='create'){
  const existing=await inspect(c,s,folderId,fetcher,true);
  if(existing==='ready')return {state:'ready',identity,folderId};
  if(a.availableBytes<=0)throw denied();
  // Caller must durably journal the generated ID before this request; even a
  // lost acknowledgement is recoverable by that ID and never a new create.
  await upstream(c,'POST','/files'+q({fields:'id'}),{id:folderId,name:s.name,mimeType:FOLDER,parents:[c.run],description:s.marker},fetcher,[200,201,409]);
  if(await inspect(c,s,folderId,fetcher)!=='ready')throw denied();return {state:'ready',identity,folderId};
 }
 // Caller has already verified the precise creator deletion receipt. Do not
 // permanently delete, touch auth files, or infer deletion from missing data.
 const state=await inspect(c,s,folderId,fetcher,false,true);
 if(state!=='trashed')await upstream(c,'PATCH','/files/'+folderId+q({fields:'id,trashed'}),{trashed:true},fetcher);
 if(await inspect(c,s,folderId,fetcher,false,true)!=='trashed')throw denied();
 return {state:'trashed',identity,folderId};
}
