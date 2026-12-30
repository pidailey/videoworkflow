import {MONITOR_QUEUE_GUARD,monitorSessionBindings,technicalGuard,technicalBindings} from './monitor.js';
import {projectRunCreative} from './creative-projection.js';
// Independent, read-only source reconciliation. No arbitrary tool execution or browser credentials.
// Only explicit owner-scoped Composio credentials stored as Worker secrets enable these sources.
const accountID=env=>typeof env.CLOUDFLARE_ACCOUNT_ID==='string'&&/^[a-f0-9]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID)?env.CLOUDFLARE_ACCOUNT_ID:null;
const connectionID=env=>typeof env.CLOUDFLARE_CONNECTION_ID==='string'&&/^cloudflare_[A-Za-z0-9_-]{1,128}$/.test(env.CLOUDFLARE_CONNECTION_ID)?env.CLOUDFLARE_CONNECTION_ID:null;
const CF_ORIGIN='https://api.cloudflare.com/client/v4';
const ORIGIN='https://backend.composio.dev', GH='https://api.github.com/repos/pidailey/workflow';
const RUN=/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const PROFILE=/^googledrive_[A-Za-z0-9_-]{1,128}$/;
const STR=(v,n=250)=>typeof v==='string'?v.slice(0,n):'';
const date=()=>new Date().toISOString();
const sources=['github','drive','cloudflare'];
const hasScopedCloudflareToken=env=>typeof env.CLOUDFLARE_READ_TOKEN==='string'&&env.CLOUDFLARE_READ_TOKEN.length>=20;
const composioConfigured=env=>!!(typeof env.COMPOSIO_API_KEY==='string'&&env.COMPOSIO_API_KEY.length>16&&typeof env.COMPOSIO_USER_ID==='string'&&env.COMPOSIO_USER_ID.trim()&&connectionID(env));
export function configured(env,source){return source==='github'||(source==='cloudflare'&&!!accountID(env)&&(hasScopedCloudflareToken(env)||composioConfigured(env)))||(source==='drive'&&composioConfigured(env));}
export async function readJson(url,options={},fetcher=fetch,maxLength=1500000){
 const r=await fetcher(url,{...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});
 if(!r.ok){
  // GitHub primary or explicit secondary throttling. A bare permission
  // denial remains terminal; only a valid retry directive on GitHub can turn
  // a 403 into bounded backoff (never alternate access or credentials).
  const retry=r.headers.get('retry-after'),reset=Number(r.headers.get('x-ratelimit-reset'));
  const rawDelay=retry?(/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-Date.now()):NaN;
  const delay=Number.isFinite(rawDelay)&&rawDelay>0&&Number.isFinite(new Date(Date.now()+rawDelay).getTime())?rawDelay:0;
  const githubHost=['api.github.com','raw.githubusercontent.com'].includes(new URL(url).hostname);
  const limited=r.status===403&&(r.headers.get('x-ratelimit-remaining')==='0'||(githubHost&&delay>0));
  const err=Error('Provider returned HTTP '+(limited?429:r.status));
  if(delay)err.retryAfterMs=delay;
  if((limited||r.status===429)&&Number.isFinite(reset)&&reset*1000>Date.now())err.retryAfterMs=Math.max(err.retryAfterMs||0,reset*1000-Date.now());
  throw err;
 }
 // Reject oversized replies while streaming rather than buffering all of a
 // provider's advertised or chunked response. Limits are bytes, not UTF-16
 // code units (multi-byte input used to bypass the bound).
 const declared=r.headers.get('content-length');
 if(declared!==null&&/^\d+$/.test(declared)&&Number(declared)>maxLength){
  await r.body?.cancel().catch(()=>{});throw Error('Provider response exceeds safety limit');
 }
 const reader=r.body?.getReader();if(!reader)throw Error('Invalid provider response');
 const decoder=new TextDecoder('utf-8',{fatal:true});let body='',length=0;
 try{
  for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>maxLength)throw Error('Provider response exceeds safety limit');try{body+=decoder.decode(value,{stream:true})}catch{throw Error('Invalid provider response')}}
  try{return JSON.parse(body+decoder.decode())}catch{throw Error('Invalid provider response')}
 }finally{await reader.cancel().catch(()=>{})}
}
const GIT_SHA=/^[a-f0-9]{40}$/;
const gitSHA=s=>typeof s==='string'&&s.length===40&&GIT_SHA.test(s);
const validRunID=s=>typeof s==='string'&&RUN.exec(s)?.[0]===s;
const projectionDigest=async runs=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(runs)))),b=>b.toString(16).padStart(2,'0')).join('');
const regularBlob=e=>e.type==='blob'&&['100644','100755'].includes(e.mode);
const gitTree=e=>e.type==='tree'&&e.mode==='040000';
function checkedTree(value,sha){
 // Git tree modes distinguish regular files from untrusted symlinks/gitlinks;
 // Contents API directory listings cannot reliably distinguish every type.
 if(value?.sha!==sha||value.truncated!==false||!Array.isArray(value.tree)||value.tree.length>=1000)throw Error('GitHub tree unavailable or incomplete');
 const seen=new Set();
 for(const e of value.tree){
  if(!e||typeof e.path!=='string'||!e.path||e.path.includes('/')||['.','..'].includes(e.path)||!gitSHA(e.sha)||seen.has(e.path))throw Error('Invalid or duplicate GitHub tree entry');
  seen.add(e.path);
 }
 return value.tree;
}
async function matchesNativeEvidence(source,old,sha){
 if(!source||!gitSHA(sha)||source.sha!==sha||source.nativeEvidence?.schema!==1||source.nativeEvidence.creativeProjection!==4||!gitSHA(source.nativeEvidence.runsTree)||typeof source.nativeEvidence.projectionSha256!=='string'||!/^[a-f0-9]{64}$/.test(source.nativeEvidence.projectionSha256)||!Array.isArray(source.runs)||!Array.isArray(old?.runs)||old.runs.length!==source.runs.length||source.runs.length>15)return false;
 if(source.nativeEvidence.runTrees!==undefined&&(!Array.isArray(source.nativeEvidence.runTrees)||source.nativeEvidence.runTrees.length!==source.runs.length||new Set(source.nativeEvidence.runTrees.map(x=>x?.run)).size!==source.runs.length||source.nativeEvidence.runTrees.some(x=>!x||!gitSHA(x.sha)||!source.runs.some(r=>r.run===x.run))))return false;
 if(new Set(source.runs.map(x=>x?.run)).size!==source.runs.length||new Set(old.runs.map(x=>x?.run)).size!==old.runs.length)return false;
 try{if(old.runs.some(r=>r.format!=='clip'&&!Object.hasOwn(r,'draft_handoff'))||JSON.stringify(old.runs.map(projectRunCreative))!==JSON.stringify(old.runs))return false}catch{return false}
 return old.runs.every(r=>r&&validRunID(r.run)&&Number.isSafeInteger(r.revision)&&r.revision>0&&source.runs.some(x=>x?.run===r.run&&x.revision===r.revision))&&await projectionDigest(old.runs)===source.nativeEvidence.projectionSha256;
}
// Choose the configured transport exactly once per reconciliation. Never
// alternate credentials/endpoints on a provider denial or cooldown.
export function githubTransport(env,fetcher=fetch){
 // The dedicated read token has precedence; the explicitly configured
 // compatibility token is considered only when it is absent, never after
 // a failed read. Source-wide cooldown and queue retries remain unchanged.
 const preferred=env?.GITHUB_READ_TOKEN;
 const secret=preferred===undefined||preferred===''?env?.GITHUB_TOKEN:preferred;
 const authenticated=secret!==undefined&&secret!=='';
 if(authenticated&&(typeof secret!=='string'||!/^github_pat_[A-Za-z0-9_]{30,250}$/.test(secret)))throw Error('Provider credentials not configured');
 let resolution;
 const repository=options=>resolution??=(async()=>{
  const headers={'User-Agent':'Pidailey-Studio/1.0','Accept':'application/vnd.github+json'};
  if(authenticated){headers.Authorization='Bearer '+secret;headers['X-GitHub-Api-Version']='2022-11-28'}
  const r=await readJson('https://api.github.com/repositories/1510420184',{...options,method:'GET',headers},fetcher,200000);
  if(r?.id!==1510420184||r.owner?.id!==316597086||!['pidailey/videoworkflow','pidailey/workflow'].includes(r.full_name))throw Error('Unexpected GitHub repository identity');
  return r.full_name;
 })();
 return (url,options={})=>{
  const u=new URL(url);
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||(options.method!==undefined&&options.method!=='GET')||options.body!==undefined)throw Error('Unexpected GitHub source');
  // Never attach any caller-supplied authorization or send it to the raw host.
  const headers={};
  for(const [name,value] of new Headers(options.headers||{}))if(name!=='authorization')headers[name]=value;
  if(authenticated){headers.Authorization='Bearer '+secret;headers['X-GitHub-Api-Version']='2022-11-28'}
  const apiPath=/^\/repos\/pidailey\/(?:videoworkflow|workflow)\/git\/(?:ref\/heads\/main|(?:commits|trees)\/[a-f0-9]{40})$/;
  if(u.origin==='https://api.github.com'&&apiPath.test(u.pathname))return repository(options).then(name=>fetcher('https://api.github.com/repos/'+name+u.pathname.slice(u.pathname.indexOf('/git/')),{...options,method:'GET',headers,redirect:'error'}));
  const m=/^\/pidailey\/(?:videoworkflow|workflow)\/([a-f0-9]{40})\/runs\/([A-Za-z0-9][A-Za-z0-9._-]{0,119})\/(state|artifacts)\.json$/.exec(u.pathname);
  if(u.origin!=='https://raw.githubusercontent.com'||!m)throw Error('Unexpected GitHub source');
  if(!authenticated)return repository(options).then(name=>fetcher('https://raw.githubusercontent.com/'+name+'/'+m[1]+'/runs/'+m[2]+'/'+m[3]+'.json',{...options,method:'GET',headers,redirect:'error'}));
  delete headers.accept;
  return repository(options).then(name=>fetcher('https://api.github.com/repos/'+name+'/contents/runs/'+m[2]+'/'+m[3]+'.json?ref='+m[1],{...options,method:'GET',headers:{...headers,Accept:'application/vnd.github.raw+json'},redirect:'error'}));
 };
}
export async function githubReconcile(db,snapshot,fetcher=fetch){
 const observedAt=date(),headers={'User-Agent':'Pidailey-Studio/1.0','Accept':'application/vnd.github+json'};
 const ref=await readJson(GH+'/git/ref/heads/main',{headers},fetcher),sha=ref?.object?.sha;
 if(!gitSHA(sha)||ref?.object?.type!=='commit'||ref?.ref!=='refs/heads/main')throw Error('Invalid GitHub branch reference');
 // One coherent D1 statement instead of two broad workspace round trips.
 const prior=await db.prepare("SELECT (SELECT payload FROM workspace WHERE id='github_observation') AS observation,(SELECT payload FROM workspace WHERE id='workflow') AS workflow").first();
 let oldSource,old;try{oldSource=JSON.parse(prior?.observation||'{}');old=JSON.parse(prior?.workflow||'{}')}catch{}
 let data,runsTree,runTrees;const priorProof=await matchesNativeEvidence(oldSource,old,oldSource?.sha);const cached=priorProof&&oldSource.sha===sha;
 // A fresh branch check plus a previously validated exact immutable tree is
 // sufficient on unchanged HEAD. Require the same complete run/revision set.
 // Legacy, partial and mismatched observations never take this fast path.
 if(cached){
  runsTree=oldSource.nativeEvidence.runsTree;runTrees=oldSource.nativeEvidence.runTrees;
  data={runs:old.runs,qa:old.qa||{}};
 }else{
  const commit=await readJson(GH+'/git/commits/'+sha,{headers},fetcher);
  if(commit?.sha!==sha||!gitSHA(commit.tree?.sha))throw Error('Invalid immutable GitHub commit');
  const root=checkedTree(await readJson(GH+'/git/trees/'+commit.tree.sha,{headers},fetcher),commit.tree.sha);
  const entry=root.find(e=>e.path==='runs');
  if(!entry||!gitTree(entry))throw Error('Committed runs directory missing or not a tree');
  runsTree=entry.sha;
  // A different source commit may contain unrelated changes. An identical
  // runs tree is immutable; no duplicate raw state requests are necessary.
  if(priorProof&&runsTree===oldSource.nativeEvidence.runsTree){
   runTrees=oldSource.nativeEvidence.runTrees;data={runs:old.runs,qa:old.qa||{}};
  }else{
  const entries=checkedTree(await readJson(GH+'/git/trees/'+runsTree,{headers},fetcher),runsTree);
  const runs=[];runTrees=[];
  for(const e of entries){
   if(gitTree(e)){runs.push(e.path);runTrees.push({run:e.path,sha:e.sha})}
   else if(!regularBlob(e))throw Error('Unexpected nonregular entry in runs tree');
  }
  // Bound native subrequests (4 metadata + 2 per run <= 34). A trusted
  // coordinator can still submit a larger complete authoritative snapshot.
  if(runs.length>15||!runs.every(validRunID))throw Error('Unexpected or too large GitHub run listing');
  const priorTrees=priorProof&&Array.isArray(oldSource.nativeEvidence.runTrees)?oldSource.nativeEvidence.runTrees:[];
  const changed=runs.filter(run=>!priorTrees.some(t=>t.run===run&&t.sha===runTrees.find(x=>x.run===run)?.sha));
  if(!runs.length)data={runs:[],qa:{}};
  else{
   data=changed.length?await snapshot(db,{sha,runs:changed},fetcher):{runs:old.runs,qa:old.qa||{}};
   data.runs=data.runs.filter(x=>runs.includes(x.run));
   data.qa=Object.fromEntries(Object.entries(data.qa||{}).filter(([key])=>runs.includes(key)));
   if(data.runs.length!==runs.length||new Set(data.runs.map(x=>x.run)).size!==runs.length)throw Error('Incomplete immutable GitHub state');
  }
  }
 }
 // A deletion is irreversible in the dashboard's lifecycle projection.
 // Re-read main only when a previously verified run disappears, after all
 // immutable tree/blob reads; a moved branch cannot prove current removal.
 // This adds one bounded GET (at most 35 total) and respects the same source
 // cooldown; never infer deletion from a signed payload or a failed read.
 if(Array.isArray(old?.runs)&&old.runs.some(r=>!data.runs.some(x=>x.run===r.run))){
  const latest=await readJson(GH+'/git/ref/heads/main',{headers},fetcher);
  if(latest?.ref!=='refs/heads/main'||latest?.object?.type!=='commit'||latest.object.sha!==sha)throw Error('GitHub main changed during removal verification');
 }
 data.runs=data.runs.map(projectRunCreative);
 data.githubHead=sha;data.observedAt=observedAt;
 data.nativeEvidence={schema:1,creativeProjection:4,runsTree,projectionSha256:cached?oldSource.nativeEvidence.projectionSha256:await projectionDigest(data.runs),...(runTrees?{runTrees}:{})};
 data.syncNote='Cloudflare native GitHub reconciliation · '+sha.slice(0,8)+(data.runs.length?'':' · no active runs')+(cached?' · immutable cache reused':'');
 return data;
}
async function accounts(env,toolkit,fetcher){
 if(!configured(env,'drive'))throw Error('Provider credentials not configured');
 let items=[],cursor=null;
 // Restrict access to the explicit owner user ID; never enumerate other project users.
 for(let i=0;i<3;i++){
  const q=new URLSearchParams({toolkit_slugs:toolkit,user_ids:env.COMPOSIO_USER_ID,limit:'100',account_type:'PRIVATE'});if(cursor)q.set('cursor',cursor);
  const d=await readJson(ORIGIN+'/api/v3/connected_accounts?'+q,{headers:{'x-api-key':env.COMPOSIO_API_KEY}},fetcher);
  if(!Array.isArray(d.items))throw Error('Connected account listing unavailable');
  for(const x of d.items){if(x.user_id!==env.COMPOSIO_USER_ID||x.toolkit?.slug!==toolkit||(x.account_type!==undefined&&String(x.account_type).toUpperCase()!=='PRIVATE'))throw Error('Provider returned an unexpected account scope');if(String(x.status).toLowerCase()==='active'&&!x.is_disabled){if(typeof x.id!=='string'||typeof x.word_id!=='string')throw Error('Invalid connected account identity');items.push({id:x.id,word_id:x.word_id,alias:STR(x.alias,150)})}}
  cursor=d.next_cursor;if(!cursor)return items;
 }
 throw Error('Account listing exceeded safe pagination limit');
}
// Narrow owner-scoped lookup, reused by the private key and creator-folder
// services. No public account inventory or arbitrary provider-tool RPC.
export async function privateDriveAccounts(env,fetcher=fetch){
 const list=configured(env,'drive')?await accounts(env,'googledrive',fetcher):await env.WORKFLOW_DRIVE_PROVIDER?.listDriveAccounts();
 if(!Array.isArray(list)||list.length>12||list.some(x=>!x||!PROFILE.test(x.word_id)||typeof x.id!=='string'||!x.id||x.id.length>200)||new Set(list.map(x=>x.word_id)).size!==list.length||new Set(list.map(x=>x.id)).size!==list.length)throw Error('Invalid Drive roster');
 return list;
}
const ALLOWED=new Set(['GOOGLEDRIVE_GET_ABOUT','GOOGLEDRIVE_FIND_FILE','GOOGLEDRIVE_GET_FILE_METADATA','GOOGLEDRIVE_LIST_PERMISSIONS','CLOUDFLARE_QUERY_GRAPHQL_ANALYTICS','CLOUDFLARE_LIST_WORKERS','CLOUDFLARE_LIST_D1_DATABASES','CLOUDFLARE_GET_D1_DATABASE','CLOUDFLARE_LIST_WORKER_DEPLOYMENTS','CLOUDFLARE_MANAGE_WORKER_SCHEDULES','CLOUDFLARE_GET_ACCOUNT_BUILD_LIMITS']);
async function call(env,account,slug,args,fetcher){
 if(!ALLOWED.has(slug)||!account?.id)throw Error('Unsupported read-only provider operation');
 const d=await readJson(ORIGIN+'/api/v3.1/tools/execute/'+slug,{method:'POST',headers:{'x-api-key':env.COMPOSIO_API_KEY,'content-type':'application/json'},body:JSON.stringify({connected_account_id:account.id,user_id:env.COMPOSIO_USER_ID,arguments:args})},fetcher);
 if(d.successful!==true||!d.data)throw Error('Provider read failed: '+slug);return d.data;
}
// Read metadata ONLY for the exact registered key-file IDs, never key bytes.
// A checksum selects a salt; it is not an authentication verifier.
export async function readWorkflowKeyMetadata(env,registrations,fetcher=fetch){
 if(!Array.isArray(registrations)||registrations.length>12)throw Error('Registration bound exceeded');
 // One private RPC for the bounded login lookup when provider secrets live
 // on the Portal Worker. The existing direct native reconciliation is unchanged.
 if(env.WORKFLOW_DRIVE_PROVIDER||!configured(env,'drive')){
  if(typeof env.WORKFLOW_DRIVE_PROVIDER?.keyMetadata!=='function')throw Error('Private Drive provider unavailable');
  return env.WORKFLOW_DRIVE_PROVIDER.keyMetadata(registrations.map(({profile,email,folder_id,key_file_id})=>({profile,email,folder_id,key_file_id})));
 }
 const list=await privateDriveAccounts(env,fetcher);
 return Promise.all(registrations.map(async row=>{
  const ids=[row.key_file_id,row.folder_id];if(ids.some(v=>typeof v!=='string'||!/^[-_A-Za-z0-9]{1,180}$/.test(v)))throw Error('Invalid key registration');
  const account=list.find(a=>a.word_id===row.profile);if(!account)throw Error('Registered connection unavailable');
  const identity=await call(env,account,'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher);
  if(typeof identity.user?.emailAddress!=='string'||identity.user.emailAddress.trim().toLowerCase()!==row.email)throw Error('Registration identity changed');
  const m=await call(env,account,'GOOGLEDRIVE_GET_FILE_METADATA',{fileId:row.key_file_id,fields:'id,name,mimeType,parents,ownedByMe,shared,trashed,size,sha256Checksum,md5Checksum'},fetcher);
  if(m?.id!==row.key_file_id||!['auth.subhajitkey','key.subhajitkey'].includes(m.name)||!['application/octet-stream','text/plain'].includes(m.mimeType)||!Array.isArray(m.parents)||m.parents.length!==1||m.parents[0]!==row.folder_id||m.ownedByMe!==true||m.shared!==false||m.trashed!==false||!['43','44','45'].includes(String(m.size)))throw Error('Registered private key metadata changed');
  const sha=typeof m.sha256Checksum==='string'&&/^[0-9a-f]{64}$/i.test(m.sha256Checksum)?m.sha256Checksum.toLowerCase():null;
  const md5=typeof m.md5Checksum==='string'&&/^[0-9a-f]{32}$/i.test(m.md5Checksum)?m.md5Checksum.toLowerCase():null;
  if(!sha&&!md5)throw Error('Registered key checksum unavailable');
  return {profile:row.profile,size:Number(m.size),sha,md5};
 }));
}
const FIELDS='nextPageToken,incompleteSearch,files(id,name,mimeType,webViewLink,modifiedTime,size,parents)';
async function files(env,account,q,fetcher){
 let result=[],next;
 for(let i=0;i<3;i++){
  let d=await call(env,account,'GOOGLEDRIVE_FIND_FILE',{q,fields:FIELDS,pageSize:100,...(next?{pageToken:next}:{})},fetcher);
  if(!Array.isArray(d.files)||d.incompleteSearch)throw Error('Incomplete Drive inventory');result.push(...d.files);next=d.nextPageToken;if(!next)return result;
 }
 throw Error('Drive inventory exceeded safe pagination limit');
}
function safeFile(f){
 if(typeof f?.id!=='string'||!/^[-_A-Za-z0-9]{1,180}$/.test(f.id)||typeof f.name!=='string')return null;
 let url='';try{const u=new URL(f.webViewLink);if(u.protocol==='https:'&&['drive.google.com','docs.google.com'].includes(u.hostname)&&!u.username&&!u.password)url=u.href}catch{}
 return {id:f.id,name:STR(f.name,400),mimeType:STR(f.mimeType),webViewLink:url,modifiedTime:STR(f.modifiedTime,50),size:STR(f.size,40)};
}
export async function driveReconcile(env,runs,fetcher=fetch){
 const ownerAccounts=await accounts(env,'cloudflare',fetcher);
 if(!ownerAccounts.some(x=>x.word_id===connectionID(env)))throw Error('Expected owner connection not found; roster retained');
 const list=await accounts(env,'googledrive',fetcher);
 if(list.length>12||list.some(x=>!PROFILE.test(x.word_id))||new Set(list.map(x=>x.word_id)).size!==list.length||new Set(list.map(x=>x.id)).size!==list.length)throw Error('Invalid Drive roster; retained previous profiles');
 const prior=(await env.DB.prepare('SELECT id,email,label FROM drive_profiles WHERE active=1').all()).results;
 // A successful owner-scoped inventory is authoritative, including zero active connections.
 const roster=[],drives=[];let failed=0;
 const names=runs.map(x=>x.run).filter(x=>RUN.test(x));if(names.length>10)throw Error('Too many active runs for bounded Drive inventory');
 for(const account of list){
  const id=account.word_id,prev=prior.find(x=>x.id===id);let email;
  try{const about=await call(env,account,'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress,displayName)'},fetcher);email=about.user?.emailAddress;if(typeof email!=='string'||!email.includes('@'))throw Error('Google Drive identity unavailable');email=email.trim().toLowerCase()}
  catch{failed++;if(prev){roster.push({id,email:prev.email,label:account.alias||prev.label||id});continue}throw Error('New Drive identity could not be verified; retained previous roster')}
  const p={id,email:STR(email),label:account.alias||STR(email,150)||id};roster.push(p);
  try{
   // A profile is only allowed to enumerate its own registered managed run root.
   // No key reads, no broad account search or legacy directories.
   const root=await env.DB.prepare("SELECT folder_id FROM drive_access_keys WHERE profile=? AND lower(email)=?").bind(id,email.toLowerCase()).first();
   let inventory=[];
   if(!root&&names.length){failed++;continue}
   if(root&&names.length){
    if(typeof root.folder_id!=='string'||!/^[-_A-Za-z0-9]{1,180}$/.test(root.folder_id))throw Error('Invalid managed Drive root');
    const rootMeta=await call(env,account,'GOOGLEDRIVE_GET_FILE_METADATA',{fileId:root.folder_id,fields:'id,name,mimeType,ownedByMe,shared,trashed'},fetcher);
    if(rootMeta.id!==root.folder_id||rootMeta.name!=='subhajit-workflow'||rootMeta.mimeType!=='application/vnd.google-apps.folder'||rootMeta.ownedByMe!==true||rootMeta.shared!==false||rootMeta.trashed!==false)throw Error('Managed Drive root ownership not verified');
    const rootPerm=await call(env,account,'GOOGLEDRIVE_LIST_PERMISSIONS',{fileId:root.folder_id,fields:'nextPageToken,permissions(id,type,role,emailAddress)',pageSize:100},fetcher);
    const perms=rootPerm.permissions;
    if(rootPerm.nextPageToken||!Array.isArray(perms)||perms.length!==1||perms[0].type!=='user'||perms[0].role!=='owner'||String(perms[0].emailAddress).toLowerCase()!==email)throw Error('Managed Drive root is not owner-only');
    const dirs=await files(env,account,"trashed = false and mimeType = 'application/vnd.google-apps.folder' and '"+root.folder_id+"' in parents and ("+names.map(n=>"name = '"+n+"'").join(' or ')+")",fetcher);
    if(dirs.length>names.length||dirs.some(f=>!names.includes(f.name)||f.mimeType!=='application/vnd.google-apps.folder'||!Array.isArray(f.parents)||!f.parents.includes(root.folder_id)))throw Error('Unexpected managed Drive run folders');
    if(new Set(dirs.map(f=>f.name)).size!==dirs.length)throw Error('Duplicate managed Drive run folders');
    const mapped=(await env.DB.prepare("SELECT run,folder_id,root_id FROM managed_drive_run_folders WHERE profile=? AND status='active'").bind(id).all()).results;
    for(const f of dirs){
     if(!/^[-_A-Za-z0-9]{1,180}$/.test(f.id)||!mapped.some(m=>m.run===f.name&&m.folder_id===f.id&&m.root_id===root.folder_id))continue;
     const children=await files(env,account,"trashed = false and '"+f.id+"' in parents",fetcher);
     if(children.some(c=>!Array.isArray(c.parents)||!c.parents.includes(f.id)))throw Error('Drive inventory returned an unexpected parent');
     inventory.push(f,...children);
    }
   }
   const records=[...new Map(inventory.filter(f=>!(/^(?:key[.]txt|.*[.]subhajitkey)$/i.test(f.name||''))).map(f=>safeFile(f)).filter(Boolean).map(f=>[f.id,f])).values()];if(records.length>250)throw Error('Drive inventory exceeds record limit');
   drives.push({...p,status:'ok',files:records});
  }catch{failed++}
 }
 return {roster,drives,failed};
}
// Empty adaptive groups or missing fields are not measured zeroes. The
// same projection is used for direct metadata and the Composio fallback.
const observedMetric=v=>Number.isFinite(v)&&v>=0&&v<=1e15?v:null;
function observedCpu(v){const measured=observedMetric(v);return measured===null?null:measured/1000}
function agg(x){return {requests:observedMetric(x?.sum?.requests),errors:observedMetric(x?.sum?.errors),subrequests:observedMetric(x?.sum?.subrequests),cpuP50Ms:observedCpu(x?.quantiles?.cpuTimeP50),cpuP99Ms:observedCpu(x?.quantiles?.cpuTimeP99)}}
// A dedicated metadata-only token never needs the broad Composio Cloudflare login.
async function directCloudflareRead(env,slug,args,fetcher){
 const root='/accounts/'+accountID(env),script=root+'/workers/scripts/console';
 const headers={'Authorization':'Bearer '+env.CLOUDFLARE_READ_TOKEN,'Accept':'application/json'};
 let path,options={headers,method:'GET'};
 if(slug==='QUERY_GRAPHQL_ANALYTICS'){
  path='/graphql';options={method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({query:args.query,variables:args.variables})};
  if(args.variables?.a!==accountID(env))throw Error('Unrecognized Cloudflare analytics account');
 }else{
  if(args.account_id!==accountID(env))throw Error('Unrecognized Cloudflare inventory account');
  if(slug==='LIST_WORKERS')path=root+'/workers/workers?per_page=100';
  else if(slug==='LIST_D1_DATABASES')path=root+'/d1/database?per_page=100';
  else if(slug==='GET_D1_DATABASE'&&/^[0-9a-f-]{36}$/.test(args.database_id))path=root+'/d1/database/'+args.database_id;
  else if(slug==='LIST_WORKER_DEPLOYMENTS'&&args.script_name==='console')path=script+'/deployments?per_page=10';
  else if(slug==='MANAGE_WORKER_SCHEDULES'&&args.script_name==='console'&&!Object.hasOwn(args,'schedules'))path=script+'/schedules';
  else if(slug==='GET_ACCOUNT_BUILD_LIMITS')path=root+'/builds/account/limits';
  else throw Error('Unsupported Cloudflare metadata read');
 }
 const r=await readJson(CF_ORIGIN+path,options,fetcher);
 // GraphQL provider returns an unwrapped body. Other endpoints return REST envelopes.
 return r;
}
// Keep independent metadata observations useful when a narrowly scoped token
// cannot read optional endpoints. Never retry with another credential.
export async function cloudflareReconcile(env,fetcher=fetch){
 let read;
 if(hasScopedCloudflareToken(env))read=(slug,args)=>directCloudflareRead(env,slug,args,fetcher);
 else{
  const connected=await accounts(env,'cloudflare',fetcher),account=connected.find(x=>x.word_id===connectionID(env));if(!account)throw Error('Expected Cloudflare account not connected to this user');
  read=(slug,args)=>call(env,account,'CLOUDFLARE_'+slug,args,fetcher);
 }
 const a=accountID(env);if(!a)throw Error('Cloudflare account identity not configured');
 const end=date(),start=new Date(Date.parse(end)-864e5).toISOString(),today=end.slice(0,10)+'T00:00:00Z';
 const provider=hasScopedCloudflareToken(env)?'Direct scoped metadata API':'Composio read-only tools';
 // Pin retained observations to this exact account and transport. Old unpinned
 // snapshots are not eligible for per-section reuse after a partial refresh.
 const identity=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([a,provider,provider==='Composio read-only tools'?connectionID(env):null])))),b=>b.toString(16).padStart(2,'0')).join('');
 const oldRow=await env.DB.prepare("SELECT payload FROM workspace WHERE id='cloudflare_stats' AND length(payload)<=500000").first();
 let old;try{old=JSON.parse(oldRow?.payload)}catch{}
 if(old?.status!=='ok'||old.identity!==identity)old=null;
 const sections={};
 async function optional(name,operation,prior){
  try{const value=await operation();sections[name]={status:'ok',observedAt:end};return value}
  catch(error){
   const status=/^Provider returned HTTP (401|403)$/.exec(String(error?.message||''))?.[1];if(!status)throw error;
   const stamp=old?.sections?.[name]?.observedAt;
   const retained=prior!==undefined&&typeof stamp==='string'&&Number.isFinite(Date.parse(stamp))&&Date.parse(stamp)<=Date.parse(end);
   sections[name]={status:retained?'retained':'unavailable',observedAt:retained?stamp:null,httpStatus:Number(status)};
   return retained?prior:undefined;
  }
 }
 async function q(s,dimensions='',filter='',fields='sum{requests errors subrequests} quantiles{cpuTimeP50 cpuTimeP99}'){
  const r=await read('QUERY_GRAPHQL_ANALYTICS',{query:`query Q($a:string,$s:string,$e:string){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:100,filter:{datetime_geq:$s,datetime_leq:$e${filter}}){${fields} ${dimensions}}}}}`,variables:{a,s,e:end}});
  const data=r.data?.viewer?.accounts;if(r.errors?.length||!Array.isArray(data)||data.length!==1||!Array.isArray(data[0].workersInvocationsAdaptive))throw Error('Cloudflare analytics response invalid');return data[0].workersInvocationsAdaptive;
 }
 const unwrap=r=>{if(r.success!==true||!Object.hasOwn(r,'result'))throw Error('Cloudflare inventory response invalid');return r.result};
 // Authenticate against the required analytics endpoint before spending the
 // remaining read budget on inventories. A revoked token causes one failed read.
 const daily=await q(today);
 const [rolling,hourly,outcomes,studio,workerInventory,d1Inventory,d1days,deployments,cron,build]=await Promise.all([
  q(start),q(start,'dimensions{datetimeHour}'),q(start,'dimensions{status}',',scriptName:"console"','sum{requests errors}'),q(start,'',',scriptName:"console"'),
  optional('workerInventory',async()=>{
   const raw=await read('LIST_WORKERS',{account_id:a,per_page:100}),workers=unwrap(raw);
   if(!Array.isArray(workers)||raw.result_info?.total_count>workers.length)throw Error('Incomplete Cloudflare inventory');
   return {count:workers.length,items:workers.map(x=>({name:x.name,createdAt:x.created_on,deployedAt:x.deployed_on,url:x.subdomain?.url,publicEndpoint:x.subdomain?.enabled,previewsEnabled:x.subdomain?.previews_enabled,observability:x.observability?.enabled}))};
  },old?.workers?.items?{count:old.workers.count,items:old.workers.items}:undefined),
  optional('d1Inventory',async()=>{
   const raw=await read('LIST_D1_DATABASES',{account_id:a,per_page:100}),dbs=unwrap(raw);
   if(!Array.isArray(dbs)||raw.result_info?.total_count>dbs.length||dbs.length>10)throw Error('Incomplete Cloudflare inventory');
   const details=await Promise.all(dbs.map(d=>read('GET_D1_DATABASE',{account_id:a,database_id:d.uuid}).then(unwrap)));
   const sizes=details.map(x=>Number.isSafeInteger(x?.file_size)?observedMetric(x.file_size):null);
   return {count:details.length,items:details.map((x,i)=>({name:x.name,createdAt:x.created_at,storageBytes:sizes[i],region:x.running_in_region,tables:Number.isInteger(x.num_tables)?x.num_tables:null})),storageBytes:sizes.every(x=>x!==null)?sizes.reduce((sum,n)=>sum+n,0):null,names:Object.fromEntries(details.map(x=>[x.uuid,x.name]))};
  },old?.d1?.items?{count:old.d1.count,items:old.d1.items,storageBytes:old.d1.storageBytes}:undefined),
  optional('d1Analytics',async()=>{
   const raw=await read('QUERY_GRAPHQL_ANALYTICS',{query:'query D1($a:string!,$s:Date,$e:Date){viewer{accounts(filter:{accountTag:$a}){d1AnalyticsAdaptiveGroups(limit:100,filter:{date_geq:$s,date_leq:$e},orderBy:[date_DESC]){sum{readQueries writeQueries rowsRead rowsWritten} quantiles{queryBatchTimeMsP90} dimensions{date databaseId}}}}}',variables:{a,s:new Date(Date.parse(end)-6*864e5).toISOString().slice(0,10),e:end.slice(0,10)}});
   const accounts=raw.data?.viewer?.accounts,days=Array.isArray(accounts)&&accounts.length===1?accounts[0]?.d1AnalyticsAdaptiveGroups:null;
   if(!Array.isArray(days)||raw.errors?.length)throw Error('Incomplete Cloudflare inventory');
   return days.map(x=>({date:x.dimensions.date,databaseId:x.dimensions.databaseId,readQueries:observedMetric(x?.sum?.readQueries),writeQueries:observedMetric(x?.sum?.writeQueries),rowsRead:observedMetric(x?.sum?.rowsRead),rowsWritten:observedMetric(x?.sum?.rowsWritten),p90Ms:observedMetric(x?.quantiles?.queryBatchTimeMsP90)}));
  },old?.d1?.days),
  optional('deployments',async()=>unwrap(await read('LIST_WORKER_DEPLOYMENTS',{account_id:a,script_name:'console',per_page:10})).deployments.map(x=>({at:x.created_on,source:x.source,message:x.annotations?.['workers/message']||'Deployment',versions:x.versions.map(v=>({id:v.version_id.slice(0,8),percent:v.percentage}))})),old?.deployments),
  optional('cron',async()=>unwrap(await read('MANAGE_WORKER_SCHEDULES',{account_id:a,script_name:'console'})).schedules.map(x=>({schedule:x.cron,createdAt:x.created_on})),old?.cron),
  optional('build',async()=>{const b=unwrap(await read('GET_ACCOUNT_BUILD_LIMITS',{account_id:a}));return {has_reached_build_minutes_limit:b.has_reached_build_minutes_limit,build_minutes_refresh_on:b.build_minutes_refresh_on}},old?.build)
 ]);
 sections.workerAnalytics={status:'ok',observedAt:end};
 const {names,...d1}=d1Inventory||{};
 const days=sections.d1Analytics.status==='retained'?d1days:d1days?.map(({databaseId,...metrics})=>({...metrics,database:names?.[databaseId]||'Unknown database'}));
 return {status:'ok',checkedAt:end,identity,sections,partial:Object.values(sections).some(x=>x.status!=='ok'),window:{start,end,todayUTC:today.slice(0,10)},workers:{...workerInventory,today:agg(daily[0]),last24h:agg(rolling[0]),hourly:hourly.map(x=>({time:x.dimensions.datetimeHour,...agg(x)})).sort((x,y)=>x.time.localeCompare(y.time)),outcomes:outcomes.map(x=>({status:x.dimensions.status,requests:observedMetric(x?.sum?.requests),errors:observedMetric(x?.sum?.errors)})),studio:agg(studio[0])},d1:{...d1,days},deployments,cron,build,limits:{basis:'Published Workers Free tier reference; billing plan not independently verified.',requestsDaily:100000,workers:100,d1ReadsDaily:5000000,d1WritesDaily:100000,d1StorageBytes:5000000000,d1Databases:10,d1SingleBytes:500000000,cronTriggers:5,cpuMs:10},sources:{provider,workers:'Cloudflare GraphQL Analytics API (adaptive sampling; rolling 24h and UTC day)',d1:'Cloudflare GraphQL D1 analytics and REST inventory',deployments:'Cloudflare Workers deployments and Cron REST APIs'}};
}
// All jobs for one source share the provider's retry horizon, including
// terminal rate-limit failures and signed GitHub webhook reads. Old v4
// terminal transient records lacked a horizon; give those a conservative
// half-hour cooldown, without pretending to know the provider's reset time.
export async function providerCooldown(db,source){
 if(!sources.includes(source))return null;
 // The longest valid horizon may belong to an older transient record.
 // Aggregate in D1, not a recent-row window; match the atomic queue guard.
 const row=await db.prepare("SELECT strftime('%Y-%m-%dT%H:%M:%fZ',MAX(COALESCE(julianday(next_attempt),CASE WHEN status='failed' THEN julianday(updated,'+30 minutes') END))) AS until FROM sync_inbox WHERE (id LIKE ? OR id LIKE ?) AND (failure_kind='transient' OR (id LIKE 'native:cloudflare:%' AND failure_kind='permission')) AND status IN ('pending','failed')").bind('native:'+source+':%',source==='github'?'github:%':'').first();
 const end=Date.parse(row?.until||'');
 return Number.isFinite(end)&&end>Date.now()?new Date(end).toISOString():null;
}
// The preflight lookups are advisory only: another cron/manual request may
// enqueue or defer the source between SELECT and INSERT. Keep the authoritative
// same-source and cooldown predicates in the actual D1 write transaction.
const NATIVE_INSERT_GUARD="NOT EXISTS(SELECT 1 FROM sync_inbox WHERE id LIKE ? AND status IN ('pending','processing')) AND NOT EXISTS(SELECT 1 FROM sync_inbox WHERE (id LIKE ? OR id LIKE ?) AND (failure_kind='transient' OR (id LIKE 'native:cloudflare:%' AND failure_kind='permission')) AND status IN ('pending','failed') AND (julianday(next_attempt)>julianday('now') OR (status='failed' AND julianday(next_attempt) IS NULL AND julianday(updated,'+30 minutes')>julianday('now'))))";
export async function queueNative(env,requested=sources,slot=Math.floor(Date.now()/120000),monitorGrant=null){
 const out=[];for(const source of requested){if(!sources.includes(source))throw Error('Invalid sync source');if(!configured(env,source)){out.push({source,status:'needs_setup'});continue}
  const pattern='native:'+source+':%',webhook=source==='github'?'github:%':'';
  const until=await providerCooldown(env.DB,source);if(until){out.push({source,status:'deferred_backoff',nextAttempt:until});continue}
  const existing=await env.DB.prepare("SELECT id,status FROM sync_inbox WHERE id LIKE ? AND status IN ('pending','processing') ORDER BY created DESC LIMIT 1").bind(pattern).first();
  if(existing){out.push({source,status:existing.status});continue}
  const t=date(),id='native:'+source+':'+slot;
  if(monitorGrant&&!monitorGrant.actor&&source!=='cloudflare')throw Error('Monitor source not allowed');
  const grantGuard=monitorGrant?(monitorGrant.actor?technicalGuard(monitorGrant.actor,true):MONITOR_QUEUE_GUARD):null;
  const grantBindings=monitorGrant?(monitorGrant.actor?technicalBindings(monitorGrant.actor,monitorGrant.bounds()):monitorSessionBindings(monitorGrant.id,monitorGrant.bounds())):[];
  const result=await env.DB.prepare("INSERT OR IGNORE INTO sync_inbox(id,payload,status,created,updated) SELECT ?,?,'pending',?,? WHERE "+NATIVE_INSERT_GUARD+(grantGuard?' AND '+grantGuard:'')).bind(id,JSON.stringify({native:source}),t,t,pattern,pattern,webhook,...grantBindings).run();
  if(result.meta?.changes){out.push({source,status:'queued'});continue}
  // A rejected conditional write is not automatically an accepted duplicate.
  // Recheck permission before returning any fresh source state to a delegate.
  if(grantGuard&&!await env.DB.prepare('SELECT 1 WHERE '+grantGuard).bind(...grantBindings).first()){out.push({source,status:'not_queued'});continue}
  const cooled=await providerCooldown(env.DB,source);if(cooled){out.push({source,status:'deferred_backoff',nextAttempt:cooled});continue}
  const active=await env.DB.prepare("SELECT id,status FROM sync_inbox WHERE id LIKE ? AND status IN ('pending','processing') ORDER BY created DESC LIMIT 1").bind(pattern).first();
  if(active){out.push({source,status:active.status});continue}
  const duplicate=await env.DB.prepare("SELECT id FROM sync_inbox WHERE id=?").bind(id).first();
  out.push({source,status:duplicate?'already_requested':'not_queued'});
 }return out;
}
export async function nativeStatus(env,requested=sources){
 const status=[];
 for(const source of requested){if(!sources.includes(source))throw Error('Invalid sync source');const j=await env.DB.prepare("SELECT status,updated,result,next_attempt,attempts,failure_kind FROM sync_inbox WHERE id LIKE ? ORDER BY created DESC LIMIT 1").bind('native:'+source+':%').first();let r={};try{r=JSON.parse(j?.result||'{}')}catch{}
  const last=await env.DB.prepare("SELECT updated FROM sync_inbox WHERE id LIKE ? AND status='done' AND (CASE WHEN json_valid(result) THEN COALESCE(json_extract(result,'$.partial'),0) ELSE 0 END)=0 ORDER BY updated DESC LIMIT 1").bind('native:'+source+':%').first();
  const lastSuccessAt=last?.updated||null;
  status.push({source,configured:configured(env,source),status:!configured(env,source)?'needs_setup':j?.status||'not_yet_synced',updated:j?.updated||null,message:STR(r.message||r.error,220),lastSuccessAt,stale:!lastSuccessAt||Date.now()-Date.parse(lastSuccessAt)>70*60000,nextAttempt:j?.next_attempt||null,cooldownUntil:await providerCooldown(env.DB,source),failureKind:j?.failure_kind||null,attempts:j?.attempts||0,partial:!!r.partial});
 }return {sources:status,intervalMinutes:30};
}

// A saved workspace timestamp can be refreshed by a coordinator enrichment
// without a new GitHub read. Match the exact observed run/revision set.
export async function runFreshness(db,runs,snapshot=null){
 // One current, coherent read; no provider request or cached authorization.
 // Both flags are derived from the same SQLite snapshot as the observation.
 const row=await db.prepare(`SELECT
 (SELECT payload FROM workspace WHERE id='github_observation') AS payload,
 EXISTS(SELECT 1 FROM workspace w JOIN workspace o ON o.id='github_observation' AND o.updated=w.updated WHERE w.id='workflow' AND w.payload=? AND w.updated=?) AS coherent,
 EXISTS(SELECT 1 FROM sync_inbox WHERE status IN ('pending','processing') AND (id LIKE 'snapshot:%' OR id LIKE 'github:%' OR id LIKE 'native:github:%')) AS pending,
 (SELECT strftime('%Y-%m-%dT%H:%M:%fZ',MAX(COALESCE(julianday(next_attempt),CASE WHEN status='failed' THEN julianday(updated,'+30 minutes') END))) FROM sync_inbox WHERE (id LIKE 'native:github:%' OR id LIKE 'github:%') AND failure_kind='transient' AND status IN ('pending','failed')) AS until`).bind(snapshot?.payload??null,snapshot?.updated??null).first();
 let o;try{o=JSON.parse(row?.payload||'null')}catch{}
 const t=Date.now(),when=Date.parse(o?.observedAt||''),source=['native','webhook','coordinator','action'].includes(o?.source)?o.source:null;
 const valid=source&&gitSHA(o?.sha)&&Number.isFinite(when)&&when<=t+5000&&Array.isArray(runs)&&Array.isArray(o?.runs)&&o.runs.length===runs.length&&new Set(o.runs.map(r=>r?.run)).size===runs.length&&runs.every(r=>o.runs.some(x=>x?.run===r?.run&&x.revision===r.revision));
 const end=Date.parse(row?.until||'');
 return {observedAt:valid?new Date(when).toISOString():null,source:valid?source:null,...(valid&&row?.coherent===1?{source_head:o.sha}:{}),pending:!!row?.pending,cooldownUntil:Number.isFinite(end)&&end>t?new Date(end).toISOString():null,stale:!valid||t-when>70*60000};
}

// A native time-slot request is only a short-lived scheduling receipt;
// signed GitHub deliveries, action-removal dedupe IDs, coordinator snapshots,
// canonical generations and all other tables are not part of this retention.
// Keep all ties of the newest source request and latest successful full
// observation, matching nativeStatus's ordering/legacy partial semantics.
// An unknown timestamp or retry horizon fails closed rather than pruning.
export const NATIVE_RETENTION_SELECT = `WITH native AS (
 SELECT id,status,created,updated,next_attempt,
 CASE WHEN id GLOB 'native:github:?*' THEN 'github'
      WHEN id GLOB 'native:drive:?*' THEN 'drive'
      WHEN id GLOB 'native:cloudflare:?*' THEN 'cloudflare' END AS source,
 CASE WHEN status='done' AND CASE WHEN json_valid(result) THEN COALESCE(json_extract(result,'$.partial'),0) ELSE 0 END=0 THEN 1 ELSE 0 END AS full_success
 FROM sync_inbox
 WHERE id GLOB 'native:github:?*' OR id GLOB 'native:drive:?*' OR id GLOB 'native:cloudflare:?*'
), newest AS (
 SELECT source,MAX(julianday(created)) AS latest_created,MAX(created) AS latest_created_text,
 MAX(CASE WHEN full_success=1 THEN julianday(updated) END) AS latest_success,
 MAX(CASE WHEN full_success=1 THEN updated END) AS latest_success_text FROM native GROUP BY source
)
SELECT n.id FROM native n JOIN newest m ON m.source=n.source
 WHERE n.status IN ('done','failed')
 AND substr(n.id,length('native:'||n.source||':')+1) NOT GLOB '*[^0-9]*'
 AND julianday(n.created)<julianday(?) AND julianday(n.updated)<julianday(?)
 AND (n.next_attempt IS NULL OR julianday(n.next_attempt)<=julianday(?))
 AND julianday(n.created)<m.latest_created AND n.created<>m.latest_created_text
 AND (n.full_success=0 OR (julianday(n.updated)<m.latest_success AND n.updated<>m.latest_success_text))
 ORDER BY julianday(n.updated),n.id LIMIT ?`;
export async function pruneNativeSyncHistory(db,at=Date.now()){
 if(!Number.isFinite(at)||!Number.isFinite(new Date(at-864e5).getTime())||!Number.isFinite(new Date(at).getTime()))throw Error('Invalid retention timestamp');
 const cutoff=new Date(at-864e5).toISOString(),now=new Date(at).toISOString();
 const result=await db.prepare("DELETE FROM sync_inbox WHERE id IN ("+NATIVE_RETENTION_SELECT+")").bind(cutoff,cutoff,now,384).run();
 return result.meta?.changes||0
}
