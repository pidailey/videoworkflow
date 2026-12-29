// Private shadow collaboration service. Never writes Git, production status or approval.
const MAX_BYTES=512*1024*1024, CHUNK_BYTES=1024*1024, MAX_ITEMS=100;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const head=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const mime=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9.+-]{0,63}\/[a-z0-9][a-z0-9.+-]{0,63}$/.test(x);
const opaque=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{16,200}$/.test(x);
const int=(x,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const path=x=>typeof x==='string'&&x.length<=240&&!x.startsWith('/')&&x.split('/').every(p=>/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,95}$/.test(p)&&p!=='.'&&p!=='..'&&!/\.(?:subhajitkey|pem|key)$/i.test(p)&&!/^\.env/i.test(p)&&!/^key\.txt$/i.test(p));
const err=(code)=>{throw new Error(code)};
const canonical=value=>JSON.stringify(value); // exclusively fixed-order validated schemas constructed below
const bytes=x=>x instanceof Uint8Array?x:err('invalid chunk bytes');
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof x==='string'?new TextEncoder().encode(x):x)),v=>v.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>a.job_id===b.job_id&&a.account_id===b.account_id&&a.run_id===b.run_id&&a.step_id===b.step_id&&a.generation===b.generation&&a.lease_epoch===b.lease_epoch&&a.agent===b.agent&&a.input_digest===b.input_digest;
const uniqIds=x=>Array.isArray(x)&&x.length<=MAX_ITEMS&&x.every(sha)&&new Set(x).size===x.length?[...x].sort():err('invalid artifact list');
function identity(job){
 if(!object(job)||!id(job.job_id)||!id(job.run_id)||!id(job.step_id)||!int(job.generation,1)||!int(job.lease_epoch,1)||!sha(job.input_digest))err('invalid job identity');
 return job;
}
const publicManifest=r=>({artifact_id:r.artifact_id,run_id:r.run_id,step_id:r.step_id,generation:r.generation,lease_epoch:r.lease_epoch,sha256:r.sha256,size_bytes:r.size_bytes,mime_type:r.mime_type,provenance:{source_artifact_ids:JSON.parse(r.source_artifact_ids),source_revision:r.source_revision,source_head:r.source_head,created_by:r.agent},shadow:true});
const receipt=r=>({transfer_id:r.transfer_id,chunk_index:r.chunk_index,sha256:r.sha256,size_bytes:r.size_bytes});
const contextView=r=>({context_id:r.context_id,run_id:r.run_id,step_id:r.step_id,generation:r.generation,lease_epoch:r.lease_epoch,source_head:r.source_head,source_revision:r.source_revision,base_context_id:r.base_context_id,files:JSON.parse(r.files_json),artifact_ids:JSON.parse(r.artifact_ids),shadow:true});
const proposalView=r=>({proposal_id:r.proposal_id,context_id:r.context_id,source_head:r.source_head,source_revision:r.source_revision,changes:JSON.parse(r.changes_json),shadow:true,applied:false});
const fields='job_id,account_id,run_id,step_id,generation,lease_epoch,agent,input_digest';
const placeholders=n=>Array(n).fill('?').join(',');
const cols=at=>[at.job_id,at.account_id,at.run_id,at.step_id,at.generation,at.lease_epoch,at.agent,at.input_digest];
const storageScope=at=>Object.fromEntries(fields.split(',').map(k=>[k,at[k]]));
// leaseFence is trusted code, never request-provided SQL. It must atomically check current lease, actor,
// step generation, current readiness/evidence and source freshness; check again after external broker I/O.
// Broker is private injected service; putChunk must be immutable/idempotent by transfer+index+digest;
// verifyAndSeal must independently stream/check full bytes (not trust supplied digest), seal immutably,
// and return an opaque reference. No default storage/provider or URL access.
export function createCollaboration({db,broker,leaseFence,authorizePath=()=>false,verifyFile=()=>false,authorizeArtifact=()=>false,clock=()=>Math.floor(Date.now()/1000),pointerFlush}={}){
 if(!db||typeof leaseFence!=='function')err('private collaboration unavailable');
 const stmt=(sql,args)=>db.prepare(sql).bind(...args);
 const first=(sql,args)=>stmt(sql,args).first();
 const all=async(sql,args)=>(await stmt(sql,args).all()).results;
 async function fence(actor,job){identity(job);const gate=await leaseFence(job,actor,clock());if(!gate||typeof gate.sql!=='string'||!Array.isArray(gate.params))err('lease unavailable');return gate}
 async function current(actor,job){
  const g=await fence(actor,job);
  const r=await first("SELECT "+fields+",source_head,source_revision FROM orch_jobs WHERE job_id=? AND ("+g.sql+")",[job.job_id,...g.params]);
  if(!r||!id(r.account_id)||r.account_id!==actor?.account_id||r.run_id!==job.run_id||r.step_id!==job.step_id||r.generation!==job.generation||r.lease_epoch!==job.lease_epoch||r.input_digest!==job.input_digest||!head(r.source_head)||!int(r.source_revision,0))err('lease unavailable');
  return r;
 }
 async function insert(actor,job,table,columns,values,extra='1',params=[]){
  const g=await fence(actor,job);
  return stmt("INSERT INTO "+table+"("+columns+") SELECT "+placeholders(values.length)+" WHERE ("+g.sql+") AND ("+extra+") ON CONFLICT DO NOTHING",[...values,...g.params,...params]).run();
 }
 async function transfer(actor,job,tid){
  if(!sha(tid))err('invalid transfer');
  const j=await current(actor,job),t=await first('SELECT * FROM orch_transfers WHERE transfer_id=?',[tid]);
  if(!t||!same(j,t)||j.source_head!==t.source_head||j.source_revision!==t.source_revision)err('transfer unavailable');
  return {j,t};
 }
 async function validateSources(j,sourceIds){
  for(const aid of sourceIds){const a=await first('SELECT account_id,run_id,generation FROM orch_artifact_manifests WHERE artifact_id=?',[aid]);if(!a||a.account_id!==j.account_id||a.run_id!==j.run_id||await authorizeArtifact(j,aid)!==true)err('source artifact unavailable')}
 }
 function requireBroker(){if(!broker||typeof broker.putChunk!=='function'||typeof broker.verifyAndSeal!=='function')err('private artifact broker unavailable')}
 async function beginTransfer(actor,job,meta){
  requireBroker();const j=await current(actor,job);
  if(!object(meta)||!sha(meta.sha256)||!int(meta.size_bytes,1,MAX_BYTES)||!mime(meta.mime_type)||Object.keys(meta).some(k=>!['sha256','size_bytes','mime_type','source_artifact_ids'].includes(k)))err('invalid artifact');
  const sources=uniqIds(meta.source_artifact_ids??[]);await validateSources(j,sources);
  const spec={sha256:meta.sha256,size_bytes:meta.size_bytes,mime_type:meta.mime_type,source_artifact_ids:sources};
  const tid=await digest(canonical([cols(j),j.source_head,j.source_revision,spec]));
  await insert(actor,job,'orch_transfers',fields+',transfer_id,sha256,size_bytes,mime_type,chunk_size,source_head,source_revision,source_artifact_ids,created_at',
    [...cols(j),tid,spec.sha256,spec.size_bytes,spec.mime_type,CHUNK_BYTES,j.source_head,j.source_revision,canonical(sources),clock()], '(SELECT count(*) FROM orch_transfers WHERE job_id=? AND lease_epoch=?)<32',[j.job_id,j.lease_epoch]);
  const {t}=await transfer(actor,job,tid);
  return {transfer_id:tid,chunk_size:t.chunk_size,chunk_count:Math.ceil(t.size_bytes/t.chunk_size),size_bytes:t.size_bytes,sha256:t.sha256,shadow:true};
 }
 async function resumeTransfer(actor,job,tid){
  const {t}=await transfer(actor,job,tid);
  const rows=await all('SELECT * FROM orch_transfer_chunks WHERE transfer_id=? ORDER BY chunk_index',[tid]);
  const done=await first('SELECT artifact_id FROM orch_artifact_manifests WHERE transfer_id=?',[tid]);
  await current(actor,job);
  return {transfer_id:tid,chunk_size:t.chunk_size,chunk_count:Math.ceil(t.size_bytes/t.chunk_size),received:rows.map(receipt),artifact_id:done?.artifact_id??null,shadow:true};
 }
 async function recordChunk(actor,job,tid,index,raw){
  requireBroker();const {t}=await transfer(actor,job,tid);const chunk=bytes(raw).slice();
  const count=Math.ceil(t.size_bytes/t.chunk_size);
  if(!int(index,0,count-1)||chunk.length!==Math.min(t.chunk_size,t.size_bytes-index*t.chunk_size))err('invalid chunk length/index');
  const checksum=await digest(chunk);
  let row=await first('SELECT * FROM orch_transfer_chunks WHERE transfer_id=? AND chunk_index=?',[tid,index]);
  if(row){await current(actor,job);if(row.sha256!==checksum||row.size_bytes!==chunk.length)err('chunk conflict');return receipt(row)}
  const sealed=await first('SELECT artifact_id FROM orch_artifact_manifests WHERE transfer_id=?',[tid]);if(sealed)err('transfer finalized');
  const result=await broker.putChunk({scope:storageScope(t),transfer_id:tid,index,sha256:checksum,bytes:chunk});
  if(!result||result.sha256!==checksum||result.size_bytes!==chunk.length||!opaque(result.storage_ref))err('broker receipt invalid');
  await insert(actor,job,'orch_transfer_chunks','transfer_id,chunk_index,sha256,size_bytes,storage_ref,created_at',[tid,index,checksum,chunk.length,result.storage_ref,clock()],
   'NOT EXISTS (SELECT 1 FROM orch_artifact_manifests WHERE transfer_id=?)',[tid]);
  await current(actor,job);row=await first('SELECT * FROM orch_transfer_chunks WHERE transfer_id=? AND chunk_index=?',[tid,index]);
  if(!row||row.sha256!==checksum||row.size_bytes!==chunk.length)err('chunk conflict or lease unavailable');
  return receipt(row);
 }
 async function finalizeTransfer(actor,job,tid){
  requireBroker();const {j,t}=await transfer(actor,job,tid);
  let existing=await first('SELECT * FROM orch_artifact_manifests WHERE transfer_id=?',[tid]);if(existing)return publicManifest(existing);
  const rows=await all('SELECT * FROM orch_transfer_chunks WHERE transfer_id=? ORDER BY chunk_index',[tid]);
  if(rows.length!==Math.ceil(t.size_bytes/t.chunk_size)||rows.some((r,i)=>r.chunk_index!==i||r.size_bytes!==Math.min(t.chunk_size,t.size_bytes-i*t.chunk_size)||!sha(r.sha256)||!opaque(r.storage_ref)))err('transfer incomplete');
  const result=await broker.verifyAndSeal({scope:storageScope(t),transfer_id:tid,chunks:rows.map(r=>({index:r.chunk_index,sha256:r.sha256,size_bytes:r.size_bytes,storage_ref:r.storage_ref})),sha256:t.sha256,size_bytes:t.size_bytes});
  if(!result||result.sha256!==t.sha256||result.size_bytes!==t.size_bytes||!opaque(result.storage_ref))err('artifact integrity failed');
  const aid=await digest(canonical(['manifest-v1',tid,t.sha256,t.size_bytes]));
  await insert(actor,job,'orch_artifact_manifests',fields+',artifact_id,transfer_id,sha256,size_bytes,mime_type,storage_ref,source_head,source_revision,source_artifact_ids,created_at',
   [...cols(j),aid,tid,t.sha256,t.size_bytes,t.mime_type,result.storage_ref,t.source_head,t.source_revision,t.source_artifact_ids,clock()],
   '(SELECT count(*) FROM orch_transfer_chunks WHERE transfer_id=?)=?',[tid,rows.length]);
  await current(actor,job);existing=await first('SELECT * FROM orch_artifact_manifests WHERE artifact_id=?',[aid]);if(!existing||!same(j,existing))err('manifest unavailable');
  if(typeof pointerFlush==='function')try{await pointerFlush()}catch{}
  await current(actor,job);return publicManifest(existing);
 }
 async function readableManifest(actor,job,aid){
  if(!sha(aid))err('invalid artifact');
  const j=await current(actor,job),a=await first('SELECT * FROM orch_artifact_manifests WHERE artifact_id=?',[aid]);
  if(!a||a.account_id!==j.account_id||a.run_id!==j.run_id||!same(j,a)&&await authorizeArtifact(j,aid)!==true)err('manifest unavailable');
  await current(actor,job);return a;
 }
 async function getManifest(actor,job,aid){return publicManifest(await readableManifest(actor,job,aid))}
 // Verified read by chunk index permits resumable downloads without trusting a
 // mutable link or exposing private storage references to callers.
 async function readArtifactChunk(actor,job,aid,index){
  if(!broker||typeof broker.readSealedChunk!=='function')err('private artifact broker unavailable');
  const a=await readableManifest(actor,job,aid);
  const t=await first('SELECT chunk_size FROM orch_transfers WHERE transfer_id=?',[a.transfer_id]);const count=t?Math.ceil(a.size_bytes/t.chunk_size):0;
  if(!int(index,0,count-1)||!opaque(a.storage_ref))err('invalid chunk index');
  const r=await first('SELECT sha256,size_bytes FROM orch_transfer_chunks WHERE transfer_id=? AND chunk_index=?',[a.transfer_id,index]);
  if(!r||!sha(r.sha256)||r.size_bytes!==Math.min(t.chunk_size,a.size_bytes-index*t.chunk_size))err('artifact receipt unavailable');
  const chunk=bytes(await broker.readSealedChunk({scope:storageScope(a),transfer_id:a.transfer_id,storage_ref:a.storage_ref,index,offset:index*t.chunk_size,size_bytes:r.size_bytes})).slice();
  if(chunk.length!==r.size_bytes||await digest(chunk)!==r.sha256)err('artifact integrity failed');
  await readableManifest(actor,job,aid);return {artifact_id:aid,chunk_index:index,sha256:r.sha256,size_bytes:r.size_bytes,bytes:chunk};
 }
 async function context(actor,job,cid){
  if(!sha(cid))err('invalid context');
  const j=await current(actor,job),c=await first('SELECT * FROM orch_context_packets WHERE context_id=?',[cid]);
  if(!c||!same(j,c))err('context unavailable');return {j,c};
 }
 function fileList(files){
  if(!Array.isArray(files)||files.length>MAX_ITEMS)err('invalid files');
  const seen=new Set(),listed=[];
  for(const f of files){
   if(!object(f)||Object.keys(f).sort().join(',')!=='mode,path,sha256'||!path(f.path)||!sha(f.sha256)||!['full','handoff','policy','skill','artifact'].includes(f.mode)||seen.has(f.path))err('invalid file provenance');
   seen.add(f.path);listed.push({path:f.path,sha256:f.sha256,mode:f.mode});
  }
  return listed.sort((a,b)=>a.path.localeCompare(b.path,'en'));
 }
 async function createContext(actor,job,spec){
  const j=await current(actor,job);
  if(!object(spec)||Object.keys(spec).some(k=>!['files','artifact_ids','base_context_id'].includes(k)))err('invalid context');
  const files=fileList(spec.files);for(const f of files)if(await verifyFile(j,f)!==true)err('context file provenance unverified');const sources=uniqIds(spec.artifact_ids??[]);await validateSources(j,sources);
  const base=spec.base_context_id??null;
  if(base!==null){if(!sha(base))err('invalid base context');const prior=await first('SELECT account_id,run_id,step_id,agent,source_revision FROM orch_context_packets WHERE context_id=?',[base]);if(!prior||prior.account_id!==j.account_id||prior.run_id!==j.run_id||prior.step_id!==j.step_id||prior.agent!==j.agent||prior.source_revision>j.source_revision)err('base context unavailable')}
  const cid=await digest(canonical(['context-v1',cols(j),j.source_head,j.source_revision,base,files,sources]));
  await insert(actor,job,'orch_context_packets',fields+',context_id,source_head,source_revision,base_context_id,files_json,artifact_ids,created_at',[...cols(j),cid,j.source_head,j.source_revision,base,canonical(files),canonical(sources),clock()], '(SELECT count(*) FROM orch_context_packets WHERE job_id=? AND lease_epoch=?)<64',[j.job_id,j.lease_epoch]);
  return contextView((await context(actor,job,cid)).c);
 }
 async function contextDelta(actor,job,cid){
  const {j,c}=await context(actor,job,cid);const now=JSON.parse(c.files_json);
  if(!c.base_context_id){await current(actor,job);return {base_context_id:null,context_id:cid,added:now,removed:[],changed:[],shadow:true}}
  const before=await first('SELECT * FROM orch_context_packets WHERE context_id=?',[c.base_context_id]);
  if(!before||before.account_id!==j.account_id||before.run_id!==j.run_id||before.step_id!==j.step_id||before.agent!==j.agent||before.source_revision>j.source_revision)err('base context unavailable');
  const prior=JSON.parse(before.files_json),left=new Map(prior.map(f=>[f.path,f])),right=new Map(now.map(f=>[f.path,f]));
  const added=now.filter(f=>!left.has(f.path)),removed=prior.filter(f=>!right.has(f.path)),changed=now.filter(f=>left.has(f.path)&&canonical(left.get(f.path))!==canonical(f)).map(f=>({path:f.path,before:left.get(f.path),after:f}));
  await current(actor,job);return {base_context_id:before.context_id,context_id:cid,added,removed,changed,shadow:true};
 }
 async function proposeFiles(actor,job,cid,changes){
  const {j,c}=await context(actor,job,cid);
  if(!Array.isArray(changes)||changes.length<1||changes.length>MAX_ITEMS)err('invalid changes');
  const original=new Map(JSON.parse(c.files_json).map(f=>[f.path,f.sha256])),seen=new Set(),safe=[];
  for(const f of changes){
   if(!object(f)||Object.keys(f).sort().join(',')!=='after_artifact_id,before_sha256,path'||!path(f.path)||!f.path.startsWith('runs/'+j.run_id+'/')||seen.has(f.path)||!(f.before_sha256===null||sha(f.before_sha256))||!sha(f.after_artifact_id)||await authorizePath(j,f.path)!==true)err('proposal path unavailable');
   if((original.get(f.path)??null)!==f.before_sha256)err('proposal base conflict');
   // A proposal is only an immutable suggestion for the controller, never a write.
   const a=await first('SELECT * FROM orch_artifact_manifests WHERE artifact_id=?',[f.after_artifact_id]);
   if(!a||!same(j,a)||a.source_head!==c.source_head||a.source_revision!==c.source_revision)err('proposal artifact unavailable');
   seen.add(f.path);safe.push({path:f.path,before_sha256:f.before_sha256,after_sha256:a.sha256,after_artifact_id:a.artifact_id});
  }
  safe.sort((a,b)=>a.path.localeCompare(b.path,'en'));
  const pid=await digest(canonical(['proposal-v1',cid,safe]));
  await insert(actor,job,'orch_file_proposals',fields+',proposal_id,context_id,source_head,source_revision,changes_json,created_at',[...cols(j),pid,cid,c.source_head,c.source_revision,canonical(safe),clock()], '(SELECT count(*) FROM orch_file_proposals WHERE job_id=? AND lease_epoch=?)<64',[j.job_id,j.lease_epoch]);
  await current(actor,job);const stored=await first('SELECT * FROM orch_file_proposals WHERE proposal_id=?',[pid]);if(!stored||!same(j,stored))err('proposal unavailable');
  return proposalView(stored);
 }
 // A fresh authoritative hash callback is mandatory; this returns review evidence only.
 // No apply function exists. The actual controller must recheck current state and approvals before any Git CAS.
 async function checkProposal(actor,job,pid,readCanonical){
  if(!sha(pid)||typeof readCanonical!=='function')err('invalid proposal');
  const j=await current(actor,job),p=await first('SELECT * FROM orch_file_proposals WHERE proposal_id=?',[pid]);if(!p||!same(j,p))err('proposal unavailable');
  const conflicts=[];for(const f of JSON.parse(p.changes_json)){const observed=await readCanonical(f.path);if(!observed||observed.head!==p.source_head||observed.revision!==p.source_revision||observed.sha256!==f.before_sha256)conflicts.push(f.path)}
  await current(actor,job);return {proposal_id:pid,base_matches:conflicts.length===0,conflicts,shadow:true,applied:false};
 }
 return {beginTransfer,resumeTransfer,recordChunk,finalizeTransfer,getManifest,readArtifactChunk,createContext,contextDelta,proposeFiles,checkProposal};
}
