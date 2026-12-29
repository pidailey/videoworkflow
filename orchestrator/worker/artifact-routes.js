// Default-disabled authenticated shadow artifact transport. No token issuer,
// agent dispatch, Git publication, ownership changes, provider generic executor,
// or human create/delete routes. Only a current assigned lease can transfer.
import {createCentralArtifactBroker} from './central-artifact-broker.js';
import {createCollaboration} from './collaboration.js';
import {leaseFence,QueueError} from './queue.js';
import {createNativeArtifactUpload,validNativeUpload,validRelayUpload,relayMax} from './native-artifact-upload.js';
import {flushPointerOutbox} from './pointer-outbox.js';

const root=/^\/v1\/jobs\/([a-f0-9]{32})\/artifacts(?:\/(.*))?$/;
const unit=1024*1024;
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'"}});
const err=(status,code)=>json({ok:false,error:code},status);
export const artifactRoute=p=>root.test(p);

async function bounded(req,limit,type){
 if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==type||Number(req.headers.get('content-length')||0)>limit||!req.body)throw new QueueError(400,'invalid_request');
 const reader=req.body.getReader();let n=0,parts=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(!(value instanceof Uint8Array)||(n+=value.length)>limit){await reader.cancel();throw new QueueError(413,'request_too_large')}parts.push(value)}}finally{reader.releaseLock()}
 const out=new Uint8Array(n);let i=0;for(const p of parts){out.set(p,i);i+=p.length}return out;
}
async function metadata(req){
 try{const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(req,16384,'application/json')));
  if(!v||typeof v!=='object'||Array.isArray(v)||v.public_safe!==true||Object.keys(v).some(k=>!['public_safe','sha256','size_bytes','mime_type','source_artifact_ids'].includes(k)))throw Error();
  const {public_safe,...meta}=v;return meta;
 }catch(e){if(e instanceof QueueError)throw e;throw new QueueError(400,'invalid_request')}
}

export async function handleArtifactRoute(req,env,actor,clock){
 if(env.CENTRAL_ARTIFACT_MODE!=='enabled' || !env.CENTRAL_ARTIFACT_STORAGE)return err(503,'artifact_storage_unavailable');
 if(actor?.role!=='agent')return err(403,'forbidden');
 const m=root.exec(new URL(req.url).pathname);if(!m)return err(404,'not_found');
 const [,jobId,tail='']=m,method=req.method,db=env.ORCHESTRATION_DB;
 const t=req.headers.get('x-pidailey-lease-token'),epoch=req.headers.get('x-pidailey-lease-epoch');
 if(!/^[A-Za-z0-9_-]{43}$/.test(t||'')||!/^([1-9][0-9]{0,14})$/.test(epoch||'')||!Number.isSafeInteger(Number(epoch)))return err(403,'forbidden');
 if(!Number.isSafeInteger(actor.exp)||clock()>=actor.exp)return err(403,'forbidden');
 const j=await db.prepare('SELECT job_id,account_id,run_id,step_id,agent,generation,selection_revision,input_digest FROM orch_jobs WHERE job_id=? AND account_id=? AND run_id=? AND agent=?').bind(jobId,actor.account_id,actor.run_id,actor.agent).first();
 if(!j)return err(403,'forbidden');
 const lease={...j,lease_epoch:Number(epoch),lease_token:t};
 // Verify current signed actor on every pre/post I/O fence; expiry during seal
 // must never grant new receipt even if the provider operation already finished.
 const fence=(job,a,now)=>{if(now>=a.exp)throw new QueueError(403,'forbidden');return leaseFence(job,a,now)};
 const g=await fence(lease,actor,clock());
 if(!await db.prepare('SELECT 1 AS ok WHERE ('+g.sql+')').bind(...g.params).first())return err(403,'forbidden');
 if(tail==='relay-uploads'||tail.startsWith('relay-uploads/')){
  if(env.CENTRAL_RELAY_UPLOAD_MODE!=='enabled'||!env.WORKFLOW_DRIVE_PROVIDER)return err(503,'artifact_storage_unavailable');
  const relay=createNativeArtifactUpload({db,resolver:env.CENTRAL_ARTIFACT_STORAGE,provider:env.WORKFLOW_DRIVE_PROVIDER,lease,actor,fence,clock,transport:'relay',pointerFlush:()=>flushPointerOutbox(env,db,'orchestrator')});
  if(tail==='relay-uploads'&&method==='POST'){
   let v;try{v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(req,16384,'application/json')))}catch(e){if(e instanceof QueueError)throw e;return err(400,'invalid_request')}
   if(!validRelayUpload(v))return err(400,'invalid_request');
   return json(await relay.start(v),201);
  }
  const q=/^relay-uploads\/([a-f0-9]{64})(?:\/(finalize|content))?$/.exec(tail);
  if(q&&method==='GET'&&!q[2]&&!req.body)return json(await relay.inspect(q[1]));
  if(q&&method==='POST'&&q[2]==='finalize'&&!req.body)return json(await relay.finalize(q[1]));
  if(q&&method==='PUT'&&q[2]==='content'){
   const length=req.headers.get('content-length');
   if(!/^[1-9][0-9]{0,7}$/.test(length||'')||Number(length)>relayMax||req.headers.get('content-type')!=='application/octet-stream'||req.headers.has('content-encoding')||!req.body)return err(400,'invalid_request');
   return json(await relay.stage(q[1],req.body,Number(length)));
  }
  return err(404,'not_found');
 }
 if(tail==='native-uploads'||tail.startsWith('native-uploads/')){
  if(env.CENTRAL_NATIVE_UPLOAD_MODE!=='enabled'||!env.WORKFLOW_DRIVE_PROVIDER)return err(503,'artifact_storage_unavailable');
  const native=createNativeArtifactUpload({db,resolver:env.CENTRAL_ARTIFACT_STORAGE,provider:env.WORKFLOW_DRIVE_PROVIDER,lease,actor,fence,clock,pointerFlush:()=>flushPointerOutbox(env,db,'orchestrator')});
  if(tail==='native-uploads'&&method==='POST'){
   let v;try{v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(req,16384,'application/json')))}catch(e){if(e instanceof QueueError)throw e;return err(400,'invalid_request')}
   if(!validNativeUpload(v))return err(400,'invalid_request');
   return json(await native.start(v),201);
  }
  const m=/^native-uploads\/([a-f0-9]{64})(?:\/(finalize|chunks\/([0-9]{1,3})))?$/.exec(tail);
  if(m&&method==='GET'&&!m[2]&&!req.body)return json(await native.inspect(m[1]));
  if(m&&method==='POST'&&m[2]==='finalize'&&!req.body)return json(await native.finalize(m[1]));
  if(m&&method==='PUT'&&m[3]!==undefined)return json(await native.chunk(m[1],Number(m[3]),await bounded(req,unit,'application/octet-stream')));
  return err(404,'not_found');
 }
 const transfer=/^transfers\/([a-f0-9]{64})(?:\/(seal|chunks\/([0-9]{1,3})))?$/;
 const artifact=/^manifests\/([a-f0-9]{64})(?:\/(view|chunks\/([0-9]{1,3})))?$/;
 if(!(tail==='transfers'&&method==='POST')&&!transfer.test(tail)&&!artifact.test(tail))return err(404,'not_found');
 const broker=createCentralArtifactBroker({db,service:env.CENTRAL_ARTIFACT_STORAGE});
 const svc=createCollaboration({db,broker,leaseFence:fence,clock,pointerFlush:()=>flushPointerOutbox(env,db,'orchestrator')});
 if(tail==='transfers'&&method==='POST')return json(await svc.beginTransfer(actor,lease,await metadata(req)),201);
 let q=transfer.exec(tail);
 if(q){
  const [,id,op,index]=q;
  if(!op&&method==='GET'&&!req.body)return json(await svc.resumeTransfer(actor,lease,id));
  if(op==='seal'&&method==='POST'&&!req.body)return json(await svc.finalizeTransfer(actor,lease,id));
  if(index!==undefined&&method==='PUT')return json(await svc.recordChunk(actor,lease,id,Number(index),await bounded(req,unit,'application/octet-stream')));
 }
 q=artifact.exec(tail);
 if(q&&method==='GET'&&!req.body){
  const [,id,op,index]=q;
  if(!op)return json(await svc.getManifest(actor,lease,id));
  // Legacy shadow metadata has no owner-approved artifact class. Keep
  // authenticated byte reads, never issue an anyone-reader link from it.
  if(op==='view')return err(403,'forbidden');
  if(index!==undefined){const r=await svc.readArtifactChunk(actor,lease,id,Number(index));return new Response(r.bytes,{headers:{'content-type':'application/octet-stream','cache-control':'no-store','content-disposition':'attachment','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-content-sha256':r.sha256}})}
 }
 return err(404,'not_found');
}
