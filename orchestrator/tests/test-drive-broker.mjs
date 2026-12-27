import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createDriveArtifactBroker} from '../worker/drive-broker.js';
import {createCollaboration} from '../worker/collaboration.js';
const raw=new DatabaseSync(':memory:');
raw.exec("CREATE TABLE orch_jobs(job_id TEXT PRIMARY KEY,account_id TEXT,run_id TEXT,step_id TEXT,generation INTEGER,lease_epoch INTEGER,agent TEXT,input_digest TEXT,source_head TEXT,source_revision INTEGER,state TEXT,lease_expires_at INTEGER)");
for(const f of ['0002_collaboration.sql','0003_drive_broker.sql'])raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const db={prepare(sql){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>raw.prepare(sql).get(...params)||null,all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return make()}};
const sha=x=>createHash('sha256').update(x).digest('hex'),clock=()=>1500,agent='Gemini',actor={account_id:'account-a',agent},other={account_id:'account-b',agent},job={job_id:'job1',run_id:'demo',step_id:'01-research',generation:1,lease_epoch:1,input_digest:sha('input')},otherJob={...job,job_id:'job2'};
for(const [j,a] of [[job,actor],[otherJob,other]])raw.prepare('INSERT INTO orch_jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(j.job_id,a.account_id,j.run_id,j.step_id,1,1,a.agent,j.input_digest,'b'.repeat(40),2,'leased',2000);
const leaseFence=(j,a,t)=>({sql:"EXISTS(SELECT 1 FROM orch_jobs x WHERE x.job_id=? AND x.account_id=? AND x.run_id=? AND x.step_id=? AND x.generation=? AND x.lease_epoch=? AND x.input_digest=? AND x.agent=? AND x.state='leased' AND x.lease_expires_at>?)",params:[j.job_id,a.account_id,j.run_id,j.step_id,j.generation,j.lease_epoch,j.input_digest,a.agent,t]});
const accounts=new Map(),files=new Map();
for(const account_id of ['account-a','account-b']){
 const k=account_id.slice(-1),ownerEmail=k+'@example.test',accessToken='fixture-private-token-'+k,rootFolderId='flowroot'+k,runFolderId='runfolder'+k,brokerFolderId='brokerfolder'+k,myRoot='myroot'+k;
 accounts.set(account_id,{authorized:true,account_id,run_id:'demo',ownerEmail,accessToken,rootFolderId,runFolderId,brokerFolderId,myRoot,mappingRevision:1,expiresAt:4000,oauthScope:'https://www.googleapis.com/auth/drive.file'});
 for(const [id,name,parent] of [[rootFolderId,'subhajit-workflow',myRoot],[runFolderId,'demo',rootFolderId],[brokerFolderId,'workflow-private-artifacts',runFolderId]])files.set(id,{ownerEmail,id,name,mimeType:'application/vnd.google-apps.folder',parents:[parent],ownedByMe:true,shared:false,trashed:false});
}
let seq=0,uploads=0,loseResponse=false,wrongOwner=false,sharedFolder=false,requests=0;
const J=(v,status=200)=>Response.json(v,{status});
async function fetcher(url,opts){
 requests++;const u=new URL(url);assert.equal(u.origin,'https://www.googleapis.com');assert.equal(opts.redirect,'error');assert(!u.search.includes('fixture-private-token'));const a=[...accounts.values()].find(x=>'Bearer '+x.accessToken===opts.headers.authorization);assert(a);
 if(u.pathname==='/drive/v3/about')return J({user:{emailAddress:wrongOwner?'wrong@example.test':a.ownerEmail}});
 if(u.pathname==='/drive/v3/files/root')return J({id:a.myRoot});
 if(u.pathname==='/drive/v3/files/generateIds')return J({ids:['generated_file_'+(++seq)]});
 if(u.pathname==='/upload/drive/v3/files'){
  assert.equal(opts.method,'POST');assert.equal(u.searchParams.get('uploadType'),'multipart');assert.equal(u.searchParams.get('ignoreDefaultVisibility'),'true');
  const raw=Buffer.from(opts.body),header=opts.headers['content-type'],boundary=header.split('boundary=')[1],sep=Buffer.from('\r\n\r\n'),h1=raw.indexOf(sep),d1=raw.indexOf(Buffer.from('\r\n--'+boundary),h1+4),metadata=JSON.parse(raw.subarray(h1+4,d1)),h2=raw.indexOf(sep,d1),d2=raw.lastIndexOf(Buffer.from('\r\n--'+boundary+'--')),bytes=raw.subarray(h2+4,d2);
  assert.equal(metadata.parents[0],a.brokerFolderId);assert.match(metadata.name,/^chunk-[a-f0-9]+-\d+-[a-f0-9]+\.bin$/);assert(!('permissions' in metadata));assert.equal(metadata.mimeType,'application/octet-stream');
  if(files.has(metadata.id))return J({},409);
  uploads++;files.set(metadata.id,{...metadata,ownerEmail:a.ownerEmail,ownedByMe:true,shared:false,trashed:false,size:String(bytes.length),bytes:Buffer.from(bytes)});
  if(loseResponse){loseResponse=false;throw Error('synthetic transport lost')}
  return J({id:metadata.id});
 }
 const match=u.pathname.match(/^\/drive\/v3\/files\/([^/]+)(\/permissions)?$/);assert(match);const id=decodeURIComponent(match[1]),f=files.get(id);
 if(!f||f.ownerEmail!==a.ownerEmail)return J({},404);
 if(match[2])return J({permissions:[{type:'user',role:'owner',emailAddress:a.ownerEmail},...(sharedFolder&&id===a.brokerFolderId?[{type:'anyone',role:'reader'}]:[])]});
 if(u.searchParams.get('alt')==='media'){assert(f.bytes);return new Response(f.bytes,{headers:{'content-length':String(f.bytes.length)}})}
 const {bytes,ownerEmail,...meta}=f;return J(meta);
}
const resolver=async ({account_id,run_id})=>{const a=accounts.get(account_id);return a&&a.run_id===run_id?{...a}:null};
const digestFactory=()=>{const h=createHash('sha256');return {write:async b=>h.update(b),finish:async()=>h.digest('hex')}};
const broker=createDriveArtifactBroker({db,resolveStorage:resolver,fetcher,clock,digestFactory,maxSealChunks:8});
const svc=createCollaboration({db,broker,leaseFence,clock});
const payload=new Uint8Array(1024*1024+7).fill(42),a=payload.slice(0,1024*1024),b=payload.slice(a.length);
const spec={sha256:sha(payload),size_bytes:payload.length,mime_type:'application/octet-stream'};
const t=await svc.beginTransfer(actor,job,spec);
assert.equal(t.chunk_count,2);assert.equal(requests,0,'beginTransfer alone must not browse Drive');
const scope=raw.prepare('SELECT * FROM orch_transfers WHERE transfer_id=?').get(t.transfer_id);
await assert.rejects(broker.putChunk({scope:{...scope,account_id:'account-b'},transfer_id:t.transfer_id,index:0,sha256:sha(a),bytes:a}),/scope/);assert.equal(requests,0);
wrongOwner=true;await assert.rejects(svc.recordChunk(actor,job,t.transfer_id,0,a),/identity/);wrongOwner=false;assert.equal(uploads,0);
sharedFolder=true;await assert.rejects(svc.recordChunk(actor,job,t.transfer_id,0,a),/ACL/);sharedFolder=false;assert.equal(uploads,0);
loseResponse=true;await assert.rejects(svc.recordChunk(actor,job,t.transfer_id,0,a),/request failed/);assert.equal(uploads,1);
assert.deepEqual((await svc.resumeTransfer(actor,job,t.transfer_id)).received,[]);
await svc.recordChunk(actor,job,t.transfer_id,0,a);assert.equal(uploads,1,'retry finds reserved provider ID, no duplicate');
await svc.recordChunk(actor,job,t.transfer_id,1,b);assert.equal(uploads,2);
assert.equal((await svc.resumeTransfer(actor,job,t.transfer_id)).received.length,2);
await svc.recordChunk(actor,job,t.transfer_id,1,b);assert.equal(uploads,2);
await assert.rejects(svc.recordChunk(actor,job,t.transfer_id,1,new Uint8Array(7)),/conflict/);
const rawChunks=raw.prepare('SELECT * FROM orch_drive_chunks ORDER BY chunk_index').all();
assert(rawChunks.every(x=>!x.storage_ref.includes('generated_file')&&!x.binding_digest.includes('@')));
const bad=files.get(rawChunks[0].drive_id),old=Buffer.from(bad.bytes);bad.bytes[0]=17;
await assert.rejects(svc.finalizeTransfer(actor,job,t.transfer_id),/integrity/);assert.equal(raw.prepare('SELECT count(*) n FROM orch_artifact_manifests').get().n,0);
bad.bytes=old;
const limited=createCollaboration({db,broker:createDriveArtifactBroker({db,resolveStorage:resolver,fetcher,clock,digestFactory,maxSealChunks:1}),leaseFence,clock});
await assert.rejects(limited.finalizeTransfer(actor,job,t.transfer_id),/capacity/);
const manifest=await svc.finalizeTransfer(actor,job,t.transfer_id);assert.equal(manifest.sha256,spec.sha256);assert(!('storage_ref' in manifest));assert.equal(manifest.shadow,true);
assert.deepEqual((await svc.readArtifactChunk(actor,job,manifest.artifact_id,1)).bytes,b);
assert.deepEqual(await svc.finalizeTransfer(actor,job,t.transfer_id),manifest);
await assert.rejects(svc.readArtifactChunk(other,otherJob,manifest.artifact_id,0),/manifest unavailable/);
bad.bytes[0]=18;await assert.rejects(svc.readArtifactChunk(actor,job,manifest.artifact_id,0),/integrity/);bad.bytes=Buffer.from(a);
accounts.get('account-a').mappingRevision=2;await assert.rejects(svc.readArtifactChunk(actor,job,manifest.artifact_id,0),/sealed reference unavailable/);accounts.get('account-a').mappingRevision=1;
assert.throws(()=>raw.exec("UPDATE orch_drive_chunks SET drive_id='other'"),/immutable/);
assert.throws(()=>raw.exec("DELETE FROM orch_drive_seals"),/immutable/);
console.log('PASS optional private Drive broker: exact scope/identity/owner-only ACL, generated-ID retry, chunk/full digest, corrupt bytes denied, private refs, bounded capacity and mapping revocation; mocked transport only');
