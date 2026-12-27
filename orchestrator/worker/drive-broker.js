// Optional private Drive broker. No public route, credential retrieval, folder
// creation, sharing, overwrite, delete or production registry mutation.
const BYTES=1024*1024,MAX_CHUNKS=512,DRIVE='https://www.googleapis.com',FOLDER='application/vnd.google-apps.folder',MIME='application/octet-stream',CHILD='workflow-private-artifacts';
const SHA=/^[a-f0-9]{64}$/,ID=/^[A-Za-z0-9_-]{1,180}$/,RUN=/^[A-Za-z0-9_-]{1,100}$/;
const enc=new TextEncoder(),json=x=>JSON.stringify(x),err=x=>{throw Error(x)};
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const hash=async x=>hex(await crypto.subtle.digest('SHA-256',typeof x==='string'?enc.encode(x):x));
const lower=x=>typeof x==='string'?x.toLowerCase():'';
const scopeKeys=['job_id','account_id','run_id','step_id','generation','lease_epoch','agent','input_digest'];
const same=(a,b)=>scopeKeys.every(k=>a?.[k]===b?.[k]);
const blob=x=>x instanceof Uint8Array?x:err('invalid broker bytes');
const fields='id,name,mimeType,parents,ownedByMe,shared,trashed,driveId,size';
const validEmail=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
const authToken=x=>typeof x==='string'&&x.length>=12&&x.length<=4096&&!/[\s\x00-\x1f\x7f]/.test(x);
function defaultDigest(){
 if(typeof crypto.DigestStream!=='function')err('streaming digest unavailable');
 const stream=new crypto.DigestStream('SHA-256'),writer=stream.getWriter();
 return {write:b=>writer.write(b),finish:async()=>{await writer.close();return hex(await stream.digest)},abort:()=>writer.abort().catch(()=>{})};
}
const dirCheck=(m,id,name,parent)=>m?.id===id&&m.name===name&&m.mimeType===FOLDER&&m.ownedByMe===true&&m.shared===false&&m.trashed===false&&!m.driveId&&Array.isArray(m.parents)&&m.parents.length===1&&m.parents[0]===parent;
function concat(parts){const n=parts.reduce((a,p)=>a+p.length,0),out=new Uint8Array(n);let i=0;for(const p of parts){out.set(p,i);i+=p.length}return out}
// resolveStorage is trusted server-only code, not an agent or browser callback.
// It must verify current account/run ACL, explicitly authorized personal Drive
// identity, private approved folder mapping, scope and short-lived token; never
// infer authorization from email alone. No default credentials are accepted.
export function createDriveArtifactBroker({db,resolveStorage,fetcher=fetch,clock=()=>Math.floor(Date.now()/1000),digestFactory=defaultDigest,maxSealChunks=8}={}){
 if(!db||typeof resolveStorage!=='function'||typeof fetcher!=='function'||typeof digestFactory!=='function'||!integer(maxSealChunks,1,MAX_CHUNKS))err('private Drive broker unavailable');
 const first=(sql,args)=>db.prepare(sql).bind(...args).first(),run=(sql,args)=>db.prepare(sql).bind(...args).run();
 async function transfer(tid,scope){
  if(!SHA.test(tid||'')||!scope||!RUN.test(scope.account_id||'')||!RUN.test(scope.run_id||''))err('invalid broker scope');
  const t=await first('SELECT * FROM orch_transfers WHERE transfer_id=?',[tid]);
  if(!t||!same(t,scope)||!SHA.test(t.sha256)||!integer(t.size_bytes,1,MAX_CHUNKS*BYTES)||t.chunk_size!==BYTES)err('broker scope unavailable');
  return t;
 }
 async function request(m,path,{method='GET',body,contentType,allow404=false,allow409=false}={}){
  if(typeof path!=='string'||!/^\/(?:drive\/v3\/|upload\/drive\/v3\/)/.test(path)||path.includes('\\')||path.includes('://'))err('invalid Drive endpoint');
  let r;try{r=await fetcher(DRIVE+path,{method,headers:{authorization:'Bearer '+m.accessToken,...(contentType?{'content-type':contentType}:{})},...(body?{body}:{}),redirect:'error'})}catch{err('private Drive request failed')}
  if(allow404&&r.status===404)return null;if(allow409&&r.status===409)return r;
  if(!r.ok)err('private Drive request failed');return r;
 }
 async function responseJSON(r){
  if(!r)return null;try{const raw=await bounded(r,256*1024);return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))}catch{err('invalid private Drive metadata')}
 }
 async function bounded(r,n){
  if(Number(r.headers.get('content-length')||0)>n)err('Drive byte limit exceeded');
  const reader=r.body?.getReader();if(!reader)err('Drive content unavailable');let size=0,parts=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(!(value instanceof Uint8Array)||(size+=value.length)>n){await reader.cancel();err('Drive byte limit exceeded')}parts.push(value)}}finally{reader.releaseLock()}
  return concat(parts);
 }
 const meta=async(m,id,missing=false)=>responseJSON(await request(m,'/drive/v3/files/'+encodeURIComponent(id)+'?fields='+encodeURIComponent(fields),{allow404:missing}));
 async function privateACL(m,id){
  const r=await responseJSON(await request(m,'/drive/v3/files/'+encodeURIComponent(id)+'/permissions?pageSize=100&fields='+encodeURIComponent('nextPageToken,permissions(type,role,emailAddress)')));
  if(r?.nextPageToken||!Array.isArray(r?.permissions)||r.permissions.length!==1||r.permissions[0]?.type!=='user'||r.permissions[0]?.role!=='owner'||lower(r.permissions[0].emailAddress)!==m.ownerEmail)err('Drive artifact ACL unavailable');
 }
 async function mapping(t){
  let m;try{m=await resolveStorage({account_id:t.account_id,run_id:t.run_id})}catch{err('private Drive mapping unavailable')}
  const scope='https://www.googleapis.com/auth/drive.file',broad='https://www.googleapis.com/auth/drive';
  if(!m||m.authorized!==true||m.account_id!==t.account_id||m.run_id!==t.run_id||!integer(m.mappingRevision,1,Number.MAX_SAFE_INTEGER)||!validEmail(m.ownerEmail)||!ID.test(m.rootFolderId||'')||!ID.test(m.runFolderId||'')||!ID.test(m.brokerFolderId||'')||new Set([m.rootFolderId,m.runFolderId,m.brokerFolderId]).size!==3||!authToken(m.accessToken)||!integer(m.expiresAt,clock()+30,clock()+7200)||!(m.oauthScope===scope||m.oauthScope===broad&&m.broaderScopeAuthorized===true))err('private Drive mapping unavailable');
  const h={...m,ownerEmail:lower(m.ownerEmail)};
  const about=await responseJSON(await request(h,'/drive/v3/about?fields='+encodeURIComponent('user(emailAddress)')));
  if(lower(about?.user?.emailAddress)!==h.ownerEmail)err('Drive account identity changed');
  const root=await responseJSON(await request(h,'/drive/v3/files/root?fields=id'));
  if(!ID.test(root?.id||''))err('My Drive identity unavailable');
  for(const [id,name,parent] of [[h.rootFolderId,'subhajit-workflow',root.id],[h.runFolderId,t.run_id,h.rootFolderId],[h.brokerFolderId,CHILD,h.runFolderId]]){
   if(!dirCheck(await meta(h,id),id,name,parent))err('Drive folder mapping changed');
   await privateACL(h,id);
  }
  h.bindingDigest=await hash(json([h.ownerEmail,h.rootFolderId,h.runFolderId,h.brokerFolderId,h.mappingRevision]));
  return h;
 }
 const bound=(r,t,m)=>r?.account_id===t.account_id&&r.run_id===t.run_id&&r.mapping_revision===m.mappingRevision&&r.binding_digest===m.bindingDigest;
 const expectedSize=(t,i)=>Math.min(BYTES,t.size_bytes-i*BYTES);
 async function fileRead(m,row,allowMissing=false){
  if(!ID.test(row.drive_id||'')||!SHA.test(row.sha256||'')||!integer(row.size_bytes,1,BYTES))err('invalid private chunk record');
  const x=await meta(m,row.drive_id,allowMissing);if(!x)return null;
  const name=chunkName(row.transfer_id,row.chunk_index,row.sha256);
  if(x.id!==row.drive_id||x.name!==name||x.mimeType!==MIME||x.ownedByMe!==true||x.shared!==false||x.trashed!==false||x.driveId||!Array.isArray(x.parents)||x.parents.length!==1||x.parents[0]!==m.brokerFolderId||String(x.size)!==String(row.size_bytes))err('Drive chunk identity changed');
  await privateACL(m,row.drive_id);
  const b=await bounded(await request(m,'/drive/v3/files/'+encodeURIComponent(row.drive_id)+'?alt=media'),row.size_bytes);
  if(b.length!==row.size_bytes||await hash(b)!==row.sha256)err('Drive chunk integrity failed');return b;
 }
 function chunkName(tid,index,digest){return 'chunk-'+tid+'-'+index+'-'+digest+'.bin'}
 async function sameMapping(t,m){
  const next=await mapping(t);if(next.bindingDigest!==m.bindingDigest)err('Drive mapping changed');return next;
 }
 async function putChunk({scope,transfer_id,index,sha256,bytes}){
  const t=await transfer(transfer_id,scope),b=blob(bytes).slice(),count=Math.ceil(t.size_bytes/BYTES);
  if(!integer(index,0,count-1)||!SHA.test(sha256||'')||b.length!==expectedSize(t,index)||await hash(b)!==sha256)err('invalid Drive chunk');
  let m=await mapping(t),row=await first('SELECT * FROM orch_drive_chunks WHERE transfer_id=? AND chunk_index=?',[transfer_id,index]);
  if(!row){
   // Reserve one provider-generated ID before uploading. Retries reuse it;
   // Drive create with an already-used ID reports 409, never overwrites.
   const gen=await responseJSON(await request(m,'/drive/v3/files/generateIds?count=1&space=drive&type=files&fields=ids'));
   if(!Array.isArray(gen?.ids)||gen.ids.length!==1||!ID.test(gen.ids[0]))err('Drive ID reservation failed');
   const ref=await hash(json(['drive-chunk-v1',transfer_id,index,sha256,m.bindingDigest]));
   await run('INSERT INTO orch_drive_chunks(transfer_id,chunk_index,account_id,run_id,mapping_revision,binding_digest,sha256,size_bytes,drive_id,storage_ref,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(transfer_id,chunk_index) DO NOTHING',[transfer_id,index,t.account_id,t.run_id,m.mappingRevision,m.bindingDigest,sha256,b.length,gen.ids[0],ref,clock()]);
   row=await first('SELECT * FROM orch_drive_chunks WHERE transfer_id=? AND chunk_index=?',[transfer_id,index]);
  }
  if(!bound(row,t,m)||row.sha256!==sha256||row.size_bytes!==b.length)err('Drive chunk reservation conflict');
  const old=await fileRead(m,row,true);
  if(!old){
   m=await sameMapping(t,m);
   const boundary='pidailey-'+crypto.randomUUID();
   const metadata={id:row.drive_id,name:chunkName(transfer_id,index,sha256),mimeType:MIME,parents:[m.brokerFolderId]};
   const content=concat([enc.encode('--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+json(metadata)+'\r\n--'+boundary+'\r\nContent-Type: '+MIME+'\r\n\r\n'),b,enc.encode('\r\n--'+boundary+'--\r\n')]);
   await request(m,'/upload/drive/v3/files?uploadType=multipart&ignoreDefaultVisibility=true&useContentAsIndexableText=false&fields=id',{method:'POST',body:content,contentType:'multipart/related; boundary='+boundary,allow409:true});
   if(!await fileRead(m,row))err('Drive chunk verification failed');
  }
  await sameMapping(t,m);return {sha256,size_bytes:b.length,storage_ref:row.storage_ref};
 }
 async function verifyAndSeal({scope,transfer_id,chunks,sha256,size_bytes}){
  const t=await transfer(transfer_id,scope),count=Math.ceil(t.size_bytes/BYTES);
  if(count>maxSealChunks)err('private broker seal capacity unavailable');
  if(!Array.isArray(chunks)||chunks.length!==count||sha256!==t.sha256||size_bytes!==t.size_bytes)err('invalid seal request');
  const m=await mapping(t),digest=digestFactory(),receipts=[];let total=0,actual;
  try{
   for(let i=0;i<count;i++){
    const r=chunks[i],row=await first('SELECT * FROM orch_drive_chunks WHERE transfer_id=? AND chunk_index=?',[transfer_id,i]);
    const receipt=await first('SELECT sha256,size_bytes,storage_ref FROM orch_transfer_chunks WHERE transfer_id=? AND chunk_index=?',[transfer_id,i]);
    if(!bound(row,t,m)||!r||r.index!==i||!receipt||row.sha256!==r.sha256||row.size_bytes!==r.size_bytes||row.storage_ref!==r.storage_ref||row.sha256!==receipt.sha256||row.storage_ref!==receipt.storage_ref||row.size_bytes!==receipt.size_bytes||row.size_bytes!==expectedSize(t,i))err('Drive seal receipt conflict');
    const bytes=await fileRead(m,row);await digest.write(bytes);total+=bytes.length;receipts.push([i,row.sha256,row.size_bytes,row.storage_ref]);
   }
   actual=await digest.finish();
  }catch(e){try{await digest.abort?.()}catch{}throw e}
  if(actual!==sha256||total!==size_bytes)err('Drive sealed integrity failed');
  await sameMapping(t,m);
  const chunksDigest=await hash(json(receipts)),ref=await hash(json(['drive-seal-v1',transfer_id,sha256,size_bytes,m.bindingDigest,chunksDigest]));
  await run('INSERT INTO orch_drive_seals(storage_ref,transfer_id,account_id,run_id,mapping_revision,binding_digest,sha256,size_bytes,chunks_digest,created_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(transfer_id) DO NOTHING',[ref,transfer_id,t.account_id,t.run_id,m.mappingRevision,m.bindingDigest,sha256,size_bytes,chunksDigest,clock()]);
  const saved=await first('SELECT * FROM orch_drive_seals WHERE transfer_id=?',[transfer_id]);
  if(!bound(saved,t,m)||saved.storage_ref!==ref||saved.sha256!==sha256||saved.size_bytes!==size_bytes||saved.chunks_digest!==chunksDigest)err('Drive seal conflict');
  return {sha256,size_bytes,storage_ref:ref};
 }
 async function readSealedChunk({scope,transfer_id,storage_ref,index,offset,size_bytes}){
  const t=await transfer(transfer_id,scope),count=Math.ceil(t.size_bytes/BYTES);
  if(!SHA.test(storage_ref||'')||!integer(index,0,count-1)||offset!==index*BYTES||size_bytes!==expectedSize(t,index))err('invalid Drive read request');
  const m=await mapping(t),sealed=await first('SELECT * FROM orch_drive_seals WHERE storage_ref=? AND transfer_id=?',[storage_ref,transfer_id]),row=await first('SELECT * FROM orch_drive_chunks WHERE transfer_id=? AND chunk_index=?',[transfer_id,index]);
  const receipt=await first('SELECT sha256,size_bytes,storage_ref FROM orch_transfer_chunks WHERE transfer_id=? AND chunk_index=?',[transfer_id,index]);
  if(!bound(sealed,t,m)||sealed.sha256!==t.sha256||sealed.size_bytes!==t.size_bytes||!bound(row,t,m)||row.size_bytes!==size_bytes||!receipt||receipt.sha256!==row.sha256||receipt.storage_ref!==row.storage_ref||receipt.size_bytes!==row.size_bytes)err('Drive sealed reference unavailable');
  const b=await fileRead(m,row);await sameMapping(t,m);return b;
 }
 return {putChunk,verifyAndSeal,readSealedChunk};
}
