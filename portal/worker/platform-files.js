// Authenticated human Files, separate from Video's assigned artifact transport.
import {createHash} from 'node:crypto';
import {currentAccount,limit,readCookie,sessionHash} from './auth.js';
import {mac} from './crypto.js';
import {serverStoragePlatformFile} from './server-storage-provider.js';

const MAX=1048576, OWNER_FILES=256, TOTAL_FILES=2048, PAGE=25, SCAN=100, OWNER_SCAN=16, CURSOR_TTL=900, MAX_GRANTS=24;
const hex32=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id22=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x);
const privateId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const uuid=()=>crypto.randomUUID().replaceAll('-','');
const now=()=>Math.floor(Date.now()/1000);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys;
const eligible=a=>a?.status==='approved'&&['read_only','full'].includes(a.access)&&id22(a.id)&&hex64(a.owner_ref);
const same=(a,b)=>eligible(a)&&eligible(b)&&['id','revision','access','email','drive_profile','key_created','owner_ref'].every(k=>a[k]===b[k]);
const gate=env=>env.PLATFORM_FILES_STORAGE_ENABLED==='true'&&hex64(env.PLATFORM_FILES_STORAGE_IDENTITY);
const headers={'cache-control':'private, no-store','referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox"};
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{...headers,'content-type':'application/json; charset=utf-8'}});
class Problem extends Error{constructor(status,code){super(code);this.status=status;this.code=code}}
function deny(status,code){throw new Problem(status,code)}
const unavailable=()=>deny(503,'storage_unavailable');
const missing=()=>deny(404,'file_not_found');
const conflict=()=>deny(409,'file_changed');
const invalid=()=>deny(400,'invalid_file_request');
const clean=(v,min,max)=>typeof v==='string'&&Array.from(v).length>=min&&Array.from(v).length<=max&&v===v.trim()&&v===v.normalize('NFC')&&!/[\\/\p{C}]/u.test(v)&&v!=='.'&&v!=='..';
const mime=v=>typeof v==='string'&&v.length<=127&&/^[a-z0-9][a-z0-9+.-]*\/[a-z0-9][a-z0-9+.-]*$/.test(v);
const email=v=>typeof v==='string'&&v.length<=254&&v===v.trim()&&!v.includes('..')&&/^[a-z0-9][a-z0-9._+%-]*@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/i.test(v)?v.toLowerCase():null;
const revision=x=>Number.isSafeInteger(x)&&x>=1;
const shape=(r,a)=>({id:r.id,name:r.name,collection:r.collection,mime_type:r.mime_type,size_bytes:r.size_bytes,sha256:r.sha256,revision:r.revision,owned:r.owner_id===a.id,state:r.state});
const select=`SELECT f.*,p.folder_id,p.storage_identity,owner.email AS owner_email,owner.drive_profile AS owner_profile
 FROM platform_files f JOIN platform_file_spaces p ON p.owner_id=f.owner_id AND p.owner_ref=f.owner_ref
 JOIN portal_key_accounts owner ON owner.id=f.owner_id AND owner.owner_ref=f.owner_ref AND owner.status='approved' AND owner.access IN ('full','read_only')`;
const visible=`((f.owner_id=? AND f.owner_ref=?) OR (f.state='ready' AND EXISTS(SELECT 1 FROM platform_file_grants g WHERE g.file_id=f.id AND g.recipient_id=? AND g.recipient_ref=?)))`;
const ids=a=>[a.id,a.owner_ref,a.id,a.owner_ref];
const cursorAAD=a=>new TextEncoder().encode(JSON.stringify([a.id,a.owner_ref,a.revision,a.key_created,a.access]));
const cursorKey=env=>crypto.subtle.importKey('raw',Buffer.from(mac(env.WORKFLOW_AUTH_SECRET,'files-cursor-key','v1'),'hex'),{name:'AES-GCM'},false,['encrypt','decrypt']);
async function sealCursor(env,a,id){
 if(!hex32(id))invalid();const nonce=crypto.getRandomValues(new Uint8Array(12)),plain=Buffer.alloc(20);Buffer.from(id,'hex').copy(plain);plain.writeUInt32BE(now()+CURSOR_TTL,16);
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:cursorAAD(a)},await cursorKey(env),plain);
 return 'v1.'+Buffer.concat([Buffer.from(nonce),Buffer.from(ciphertext)]).toString('base64url');
}
async function openCursor(env,a,token){
 if(token===null)return '';
 if(!/^v1\.[A-Za-z0-9_-]{64}$/.test(token))invalid();
 try{const data=Buffer.from(token.slice(3),'base64url');if(data.length!==48||data.toString('base64url')!==token.slice(3))invalid();const plain=Buffer.from(await crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12),additionalData:cursorAAD(a)},await cursorKey(env),data.subarray(12)));if(plain.length!==20||plain.readUInt32BE(16)<=now())invalid();return plain.subarray(0,16).toString('hex')}catch{invalid()}
}

const readRow=(db,a,id)=>db.prepare(select+' WHERE f.id=? AND '+visible).bind(id,...ids(a)).first();
const safeHeaders=f=>({...headers,'content-type':'application/octet-stream','content-length':String(f.size_bytes),'x-content-sha256':f.sha256,'content-disposition':"attachment; filename=\"download\"; filename*=UTF-8''"+encodeURIComponent(f.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())});
function sameVerifiedOwner(g,r){return !!g&&['read_only','full'].includes(g.access)&&g.ownerRef===r.owner_ref&&g.profile===r.owner_profile&&g.email===r.owner_email}
async function bounded(req,max){
 const s=req.headers.get('content-length');if(s!==null&&(!/^\d+$/.test(s)||!Number.isSafeInteger(+s)||+s<1))invalid();
 if(s!==null&&+s>max)deny(413,'file_too_large');
 if(!req.body||req.headers.has('content-encoding'))invalid();
 const reader=req.body.getReader(), chunks=[];let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(!(value instanceof Uint8Array)||(n+=value.length)>max){await reader.cancel().catch(()=>{});deny(413,'file_too_large')}chunks.push(value)}}finally{reader.releaseLock()}
 if(!n||s!==null&&+s!==n)invalid();const bytes=new Uint8Array(n);let off=0;for(const c of chunks){bytes.set(c,off);off+=c.length}return bytes;
}
async function meta(req,keys){if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))invalid();const b=await bounded(req,4096);let v;try{v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))}catch{invalid()}if(!exact(v,keys))invalid();return v}
function authenticatedGuard(req,env,a){
 const token=readCookie(req);if(!token)deny(401,'sign_in_required');
 return {sql:`EXISTS(SELECT 1 FROM portal_key_accounts a JOIN portal_key_sessions s ON s.account_id=a.id
 WHERE a.id=? AND a.revision=? AND a.owner_ref=? AND a.drive_profile=? AND a.status='approved' AND a.access='full'
 AND s.id=? AND s.key_created=? AND s.expires>unixepoch())`,
 args:[a.id,a.revision,a.owner_ref,a.drive_profile,sessionHash(env,token),a.key_created]};
}
async function process(req,env,ctx,provider){
 const url=new URL(req.url),prefix='/api/platform/files',tail=url.pathname.slice(prefix.length),method=req.method,mutating=method!=='GET';
 if(!env.WORKFLOW_DB||!env.WORKFLOW_ORIGIN)unavailable();
 if(url.origin!==env.WORKFLOW_ORIGIN||mutating&&req.headers.get('origin')!==env.WORKFLOW_ORIGIN||req.headers.get('sec-fetch-site')==='cross-site')deny(403,'forbidden');
 const a=ctx?.account??await currentAccount(req,env);if(!a)deny(401,'sign_in_required');if(!eligible(a))deny(403,'forbidden');
 if(!url.pathname.startsWith(prefix)||(tail!==''&&!tail.startsWith('/')))missing();
 const db=env.WORKFLOW_DB;
 const fresh=async()=>{if(!same(a,await currentAccount(req,env)))deny(403,'account_changed')};
 // Keep D1-only metadata available through a transport outage. No metadata
 // record is ever treated as evidence of live bytes, permission or capacity.
 const membership=async r=>{
  if(r.owner_id===a.id&&r.owner_ref===a.owner_ref)return true;
  try{return sameVerifiedOwner(await env.CONSOLE_SHARED?.workflowEmailGrant(r.owner_email),r)}catch{return false}
 };
 const owned=async id=>{const r=await readRow(db,a,id);if(!r||r.owner_id!==a.id||r.owner_ref!==a.owner_ref)missing();return r};
 const sameFile=(x,y)=>!!x&&!!y&&['id','revision','state','owner_id','owner_ref','owner_email','owner_profile','folder_id','object_id','storage_identity'].every(k=>x[k]===y[k]);
 const get=async id=>{const r=await readRow(db,a,id);if(!r||!await membership(r))missing();return r};
 const checked=async(id,expected=null)=>{
  // External ownership and membership are checked *after* slow provider or
  // recipient session operations. A final D1 read fences any intervening
  // membership revocation, recipient grant revocation, rename or owner change.
  await fresh();const verified=await get(id),row=await readRow(db,a,id);
  if(!sameFile(verified,row)||expected&&!sameFile(expected,row))missing();return row;
 };
 const write=async()=>{if(a.access!=='full')deny(403,'read_only');await fresh();if(!await limit(db,'platform-files-write:'+a.id,600,120,now()))deny(429,'too_many_changes');return authenticatedGuard(req,env,a)};
 const providerCall=async(ownerId,ownerRef,verb,args)=>{
  if(!gate(env))unavailable();try{const v=await provider(env,{accountId:ownerId,ownerRef},verb,args);if(v?.identity!==env.PLATFORM_FILES_STORAGE_IDENTITY)unavailable();return v}catch{unavailable()}
 };
 const available=async()=>{if(a.access!=='full'||!gate(env))return false;try{return (await providerCall(a.id,a.owner_ref,'probe',{})).available===true}catch{return false}};
 if(!tail&&method==='GET'){
  const cursor=url.searchParams.get('cursor');if([...url.searchParams.keys()].some(k=>k!=='cursor')||url.searchParams.getAll('cursor').length>1)invalid();
  const start=await openCursor(env,a,cursor),query=()=>db.prepare(select+' WHERE f.id>? AND '+visible+' ORDER BY f.id LIMIT ?').bind(start,...ids(a),SCAN+1).all();
  const can=await available();await fresh();
  const initial=(await query()).results,candidates=[],owners=new Map();
  const ownerKey=r=>JSON.stringify([r.owner_id,r.owner_ref,r.owner_email,r.owner_profile]);
  for(const r of initial.slice(0,SCAN)){const key=ownerKey(r);if(!owners.has(key)){if(owners.size>=OWNER_SCAN)break;owners.set(key,membership(r))}candidates.push(r)}
  await Promise.all(owners.values());
  const finalRows=(await query()).results,latest=new Map(finalRows.map(r=>[r.id,r])),out=[];let examined=0,last=null;
  for(const snapshot of candidates){examined++;last=snapshot.id;const r=latest.get(snapshot.id);if(sameFile(snapshot,r)&&await owners.get(ownerKey(snapshot)))out.push(r);if(out.length===PAGE)break}
  const more=last!==null&&(initial.length>examined||finalRows.some(r=>r.id>last));
  const next=more?await sealCursor(env,a,last):null;
  // The continuation contains only authenticated encrypted ordering state,
  // never an inaccessible file ID or an authorization grant.
  return json({files:out.map(r=>shape(r,a)),next_cursor:next,uploads_available:can,max_file_bytes:MAX});
 }
 if(url.search)invalid();
 if(tail==='/uploads'&&method==='POST'){
  if(!gate(env))unavailable();const guard=await write(),v=await meta(req,'collection,mime_type,name,request_id,sha256,size_bytes');
  if(!hex32(v.request_id)||!clean(v.name,1,120)||!clean(v.collection,0,80)||!mime(v.mime_type)||!Number.isSafeInteger(v.size_bytes)||v.size_bytes<1||!hex64(v.sha256))invalid();
  if(v.size_bytes>MAX)deny(413,'file_too_large');
  const digest=hash(JSON.stringify([v.name,v.collection,v.mime_type,v.size_bytes,v.sha256]));
  // Expire only this user's unstarted reservations: a generated provider ID
  // by itself is not an object. Preserve any possibly written private bytes.
  await db.prepare("DELETE FROM platform_files WHERE owner_id=? AND owner_ref=? AND state='pending' AND attempted=0 AND created<unixepoch()-86400 AND "+guard.sql).bind(a.id,a.owner_ref,...guard.args).run();
  const prior=()=>db.prepare('SELECT * FROM platform_files WHERE owner_id=? AND owner_ref=? AND request_id=?').bind(a.id,a.owner_ref,v.request_id).first();
  let row=await prior();if(row){if(row.request_digest!==digest)conflict();await fresh();return json({file:shape(row,a)})}
  const space=await db.prepare('SELECT * FROM platform_file_spaces WHERE owner_id=?').bind(a.id).first();
  if(space&&(space.owner_ref!==a.owner_ref||space.storage_identity!==env.PLATFORM_FILES_STORAGE_IDENTITY))unavailable();
  const cap=await db.prepare('SELECT (SELECT COUNT(*) FROM platform_files WHERE owner_id=?) AS mine,(SELECT COUNT(*) FROM platform_files) AS total').bind(a.id).first();
  if(!cap||cap.mine>=OWNER_FILES||cap.total>=TOTAL_FILES)deny(409,'file_limit_reached');
  const reservation=await providerCall(a.id,a.owner_ref,'reserve',{folderId:space?.folder_id??null,size:v.size_bytes});
  if(!privateId(reservation.folderId)||!privateId(reservation.fileId)||reservation.folderId===reservation.fileId)unavailable();
  await fresh();await db.prepare('INSERT INTO platform_file_spaces(owner_id,owner_ref,storage_identity,folder_id) SELECT ?,?,?,? WHERE '+guard.sql+' ON CONFLICT(owner_id) DO NOTHING').bind(a.id,a.owner_ref,reservation.identity,reservation.folderId,...guard.args).run();
  // Source the winning folder from the durable row, not a concurrently losing reservation.
  const out=await db.prepare(`INSERT INTO platform_files (id,owner_id,owner_ref,request_id,request_digest,name,collection,mime_type,size_bytes,sha256,object_id,state,revision,created,updated)
   SELECT ?,p.owner_id,p.owner_ref,?,?,?,?,?,?,?,?,'pending',1,unixepoch(),unixepoch() FROM platform_file_spaces p WHERE p.owner_id=? AND p.owner_ref=? AND p.storage_identity=? AND p.folder_id!=?
   AND (SELECT COUNT(*) FROM platform_files WHERE owner_id=p.owner_id)<? AND (SELECT COUNT(*) FROM platform_files)<? AND `+guard.sql+
   ' ON CONFLICT(owner_id,request_id) DO NOTHING').bind(uuid(),v.request_id,digest,v.name,v.collection,v.mime_type,v.size_bytes,v.sha256,reservation.fileId,a.id,a.owner_ref,reservation.identity,reservation.fileId,OWNER_FILES,TOTAL_FILES,...guard.args).run();
  await fresh();row=await prior();if(!row||row.request_digest!==digest)conflict();return json({file:shape(row,a)},out.meta?.changes===1?201:200);
 }
 const match=/^\/([a-f0-9]{32})(?:\/(content|shares))?$/.exec(tail);if(!match)missing();
 const [,id,op]=match;
 if(!op&&method==='GET')return json({file:shape(await checked(id),a)});
 if(!op&&method==='PATCH'){
  const guard=await write(),v=await meta(req,'collection,name,revision');if(!revision(v.revision)||!clean(v.name,1,120)||!clean(v.collection,0,80))invalid();
  await owned(id);const hit=await db.prepare('UPDATE platform_files SET name=?,collection=?,revision=revision+1,updated=unixepoch() WHERE id=? AND owner_id=? AND owner_ref=? AND revision=? AND '+guard.sql).bind(v.name,v.collection,id,a.id,a.owner_ref,v.revision,...guard.args).run();
  if(hit.meta?.changes!==1)conflict();await fresh();return json({file:shape(await owned(id),a)});
 }
 if(op==='content'&&method==='GET'){
  const r=await get(id);if(r.state!=='ready')deny(409,'file_not_ready');
  if(!gate(env)||r.storage_identity!==env.PLATFORM_FILES_STORAGE_IDENTITY)unavailable();
  if(!await limit(db,'platform-files-download:'+a.id,60,30,now()))deny(429,'too_many_downloads');
  const got=await providerCall(r.owner_id,r.owner_ref,'get',params(r));
  if(got.fileId!==r.object_id||got.size!==r.size_bytes||got.sha256!==r.sha256||!(got.bytes instanceof Uint8Array)||got.bytes.length!==r.size_bytes||hash(got.bytes)!==r.sha256)unavailable();
  const again=await checked(id,r);if(again.state!=='ready')missing();
  return new Response(got.bytes,{headers:safeHeaders(again)});
 }
 if(op==='content'&&method==='PUT'){
  const guard=await write(),r=await owned(id);
  if(!gate(env)||r.storage_identity!==env.PLATFORM_FILES_STORAGE_IDENTITY)unavailable();
  if(req.headers.get('content-type')?.toLowerCase()!=='application/octet-stream')invalid();
  const b=await bounded(req,r.size_bytes);if(b.length!==r.size_bytes||hash(b)!==r.sha256)deny(422,'file_digest_mismatch');
  if(r.state==='ready'){
   const got=await providerCall(r.owner_id,r.owner_ref,'get',params(r));
   if(got.fileId!==r.object_id||got.size!==r.size_bytes||got.sha256!==r.sha256||!(got.bytes instanceof Uint8Array)||got.bytes.length!==r.size_bytes||hash(got.bytes)!==r.sha256)unavailable();
   await fresh();return json({file:shape(await owned(id),a)});
  }
  const token=uuid(),t=now(),q=await db.prepare("UPDATE platform_files SET attempted=1,lease_token=?,lease_until=? WHERE id=? AND owner_id=? AND owner_ref=? AND state='pending' AND (lease_token IS NULL OR lease_until<=?) AND "+guard.sql).bind(token,t+180,id,a.id,a.owner_ref,t,...guard.args).run();
  if(q.meta?.changes!==1)deny(409,'upload_busy');
  try{
   await fresh();const receipt=await providerCall(a.id,a.owner_ref,'put',{...params(r),bytes:b});
   if(receipt.fileId!==r.object_id||receipt.size!==r.size_bytes||receipt.sha256!==r.sha256)unavailable();
   await fresh();const hit=await db.prepare("UPDATE platform_files SET state='ready',lease_token=NULL,lease_until=NULL,revision=revision+1,updated=unixepoch() WHERE id=? AND owner_id=? AND owner_ref=? AND state='pending' AND lease_token=? AND lease_until>unixepoch() AND "+guard.sql).bind(id,a.id,a.owner_ref,token,...guard.args).run();
   if(hit.meta?.changes!==1)conflict();
  }finally{await db.prepare("UPDATE platform_files SET lease_token=NULL,lease_until=NULL WHERE id=? AND state='pending' AND lease_token=?").bind(id,token).run()}
  await fresh();return json({file:shape(await owned(id),a)});
 }
 if(op==='shares'&&method==='GET'){
  const r=await owned(id),rows=await db.prepare('SELECT a.email FROM platform_file_grants g JOIN portal_key_accounts a ON a.id=g.recipient_id AND a.owner_ref=g.recipient_ref WHERE g.file_id=? ORDER BY a.email LIMIT ?').bind(id,MAX_GRANTS).all();
  await fresh();if((await owned(id)).revision!==r.revision)conflict();return json({revision:r.revision,recipients:rows.results.map(x=>x.email)});
 }
 if(op==='shares'&&['POST','DELETE'].includes(method)){
  const guard=await write(),r=await owned(id),v=await meta(req,'recipient_email,revision'),target=email(v.recipient_email);
  if(!revision(v.revision)||!target)invalid();if(r.state!=='ready')deny(409,'file_not_ready');if(r.revision!==v.revision)conflict();
  const recipient=await db.prepare('SELECT id,email,owner_ref,drive_profile,status,access,revision FROM portal_key_accounts WHERE email=?').bind(target).first();
  if(!recipient||recipient.id===a.id)deny(404,'recipient_unavailable');
  let q;
  if(method==='POST'){
   if(!eligible(recipient)||!await membership({owner_id:recipient.id,owner_ref:recipient.owner_ref,owner_profile:recipient.drive_profile,owner_email:recipient.email}))deny(404,'recipient_unavailable');
   await fresh();q=await db.prepare(`INSERT INTO platform_file_grants(file_id,recipient_id,recipient_ref,created) SELECT f.id,r.id,r.owner_ref,unixepoch() FROM platform_files f JOIN portal_key_accounts r ON r.id=?
    WHERE r.id!=f.owner_id AND r.owner_ref=? AND r.revision=? AND r.status='approved' AND r.access IN ('full','read_only') AND f.id=? AND f.owner_id=? AND f.owner_ref=? AND f.revision=? AND f.state='ready'
    AND (SELECT COUNT(*) FROM platform_file_grants WHERE file_id=f.id)<? AND `+guard.sql+' ON CONFLICT(file_id,recipient_id) DO NOTHING').bind(recipient.id,recipient.owner_ref,recipient.revision,id,a.id,a.owner_ref,v.revision,MAX_GRANTS,...guard.args).run();
  }else{
   q=await db.prepare('DELETE FROM platform_file_grants WHERE file_id=? AND recipient_id=? AND EXISTS(SELECT 1 FROM platform_files f WHERE f.id=? AND f.owner_id=? AND f.owner_ref=? AND f.revision=?) AND '+guard.sql).bind(id,recipient.id,id,a.id,a.owner_ref,v.revision,...guard.args).run();
  }if(q.meta?.changes!==1)conflict();await fresh();return json({file:shape(await owned(id),a)});
 }
 missing();
}
const params=r=>({id:r.id,fileId:r.object_id,folderId:r.folder_id,size:r.size_bytes,sha256:r.sha256});
// The injected provider is for synthetic/offline contract tests only; these
// callbacks are never parsed from client headers, body, recipient or query.
export function makePlatformFilesHandler(provider=serverStoragePlatformFile){
 return async(req,env,ctx={})=>{try{return await process(req,env,ctx,provider)}catch(e){return e instanceof Problem?json({error:e.code},e.status):json({error:'storage_unavailable'},503)}};
}
export const handlePlatformFiles=makePlatformFilesHandler();
