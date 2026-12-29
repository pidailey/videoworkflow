// Optional private, typed service binding. No provider credentials, folder IDs,
// arbitrary provider requests, or public route. Binding must independently
// authorize exact canonical run scope, enforce immutable write/ACL and verify bytes.
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const head=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const instance=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const opaque=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{16,200}$/.test(x);
const fail=()=>{throw Error('central artifact storage unavailable')};
const scopeKeys=['job_id','account_id','run_id','step_id','generation','lease_epoch','agent','input_digest'];
const same=(a,b)=>scopeKeys.every(k=>a?.[k]===b?.[k]);
const bindingKeys=['creation_instance','creator_id','storage_identity'];
const bound=(a,b)=>bindingKeys.every(k=>a?.[k]===b?.[k]);
const validBinding=x=>x?.active===true&&instance(x.creation_instance)&&sha(x.creator_id)&&sha(x.storage_identity);
const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
const unit=1024*1024,maxChunks=512;

export function createCentralArtifactBroker({db,service}={}){
 if(!db||!service||['resolveRun','putChunk','verifyAndSeal','readSealedChunk'].some(k=>typeof service[k]!=='function'))fail();
 const first=(q,...args)=>db.prepare(q).bind(...args).first();
 async function mapping(tid,scope,{reserve=false}={}){
  if(!sha(tid)||!scope)fail();
  const t=await first('SELECT * FROM orch_transfers WHERE transfer_id=?',tid);
  if(!t||!same(t,scope)||!sha(t.sha256)||!head(t.source_head)||!Number.isSafeInteger(t.source_revision)||t.source_revision<0||
     !Number.isSafeInteger(t.size_bytes)||t.size_bytes<1||t.size_bytes>maxChunks*unit||t.chunk_size!==unit)fail();
  const query={pipeline:'video',account_id:t.account_id,run:t.run_id,source_head:t.source_head,source_revision:t.source_revision};
  const m=await service.resolveRun(query);
  if(!validBinding(m)||m.pipeline!==query.pipeline||m.run!==query.run||m.source_head!==query.source_head||m.source_revision!==query.source_revision)fail();
  const exact=Object.fromEntries(bindingKeys.map(k=>[k,m[k]]));
  if(reserve)await db.prepare('INSERT INTO orch_central_transfer_scopes(transfer_id,creation_instance,creator_id,storage_identity) VALUES(?,?,?,?) ON CONFLICT(transfer_id) DO NOTHING').bind(tid,...bindingKeys.map(k=>exact[k])).run();
  if(!bound(await first('SELECT * FROM orch_central_transfer_scopes WHERE transfer_id=?',tid),exact))fail();
  return {t,query,exact,request:{...query,...exact,transfer_id:tid}};
 }
 const checkAfter=async(tid,scope,old)=>{const now=await mapping(tid,scope);if(!bound(now.exact,old.exact))fail()};
 const size=(t,i)=>Math.min(unit,t.size_bytes-i*unit);
 const validIndex=(t,i)=>Number.isSafeInteger(i)&&i>=0&&i<Math.ceil(t.size_bytes/unit);
 function receipt(r,h,n){if(r?.sha256!==h||r.size_bytes!==n||!opaque(r.storage_ref))fail();return {sha256:h,size_bytes:n,storage_ref:r.storage_ref}}
 async function putChunk({scope,transfer_id,index,sha256,bytes}){
  if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>unit||!sha(sha256)||await digest(bytes)!==sha256)fail();
  const m=await mapping(transfer_id,scope,{reserve:true});
  if(!validIndex(m.t,index)||bytes.length!==size(m.t,index))fail();
  const result=receipt(await service.putChunk({...m.request,index,sha256,bytes}),sha256,bytes.length);
  await checkAfter(transfer_id,scope,m);return result;
 }
 async function verifyAndSeal({scope,transfer_id,chunks,sha256,size_bytes}){
  const m=await mapping(transfer_id,scope),count=Math.ceil(m.t.size_bytes/unit);
  if(sha256!==m.t.sha256||size_bytes!==m.t.size_bytes||!Array.isArray(chunks)||chunks.length!==count)fail();
  const rows=(await db.prepare('SELECT chunk_index,sha256,size_bytes,storage_ref FROM orch_transfer_chunks WHERE transfer_id=? ORDER BY chunk_index LIMIT 513').bind(transfer_id).all()).results;
  if(!Array.isArray(rows)||rows.length!==count)fail();
  const clean=[];
  for(let i=0;i<count;i++){
   const row=rows[i],c=chunks[i];
   if(!row||row.chunk_index!==i||!c||c.index!==i||!sha(c.sha256)||c.size_bytes!==size(m.t,i)||!opaque(c.storage_ref)||row.sha256!==c.sha256||row.size_bytes!==c.size_bytes||row.storage_ref!==c.storage_ref)fail();
   clean.push({index:i,sha256:c.sha256,size_bytes:c.size_bytes,storage_ref:c.storage_ref});
  }
  // Provider must stream and verify the full sealed bytes and exact reader ACL;
  // aggregation of untrusted receipts is not integrity proof.
  const result=receipt(await service.verifyAndSeal({...m.request,chunks:clean,sha256,size_bytes}),sha256,size_bytes);
  await checkAfter(transfer_id,scope,m);return result;
 }
 async function readSealedChunk({scope,transfer_id,storage_ref,index,offset,size_bytes}){
  const m=await mapping(transfer_id,scope);
  if(!validIndex(m.t,index)||offset!==index*unit||size_bytes!==size(m.t,index)||!opaque(storage_ref))fail();
  const manifest=await first('SELECT storage_ref FROM orch_artifact_manifests WHERE transfer_id=?',transfer_id);
  const row=await first('SELECT sha256,size_bytes FROM orch_transfer_chunks WHERE transfer_id=? AND chunk_index=?',transfer_id,index);
  if(manifest?.storage_ref!==storage_ref||!row||row.size_bytes!==size_bytes||!sha(row.sha256))fail();
  const b=await service.readSealedChunk({...m.request,storage_ref,index,offset,size_bytes});
  if(!(b instanceof Uint8Array)||b.length!==size_bytes||await digest(b)!==row.sha256)fail();
  await checkAfter(transfer_id,scope,m);return b;
 }
 return {putChunk,verifyAndSeal,readSealedChunk};
}
