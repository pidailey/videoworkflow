// Private Composio file staging: official project-scoped presign API and one
// authenticated S3 PutObject. No HTTP route, browser input or generic URL
// access. No credentials or presigned URL persisted or returned.
import {createHash} from 'node:crypto';
import {assertSocialPublicationLease} from './social-upload-journal.js';
const API='https://backend.composio.dev/api/v3.1/files/upload/request';
const AUTH_CONFIG='https://backend.composio.dev/api/v3.1/auth_configs/';
const MAX=4*1024*1024,MAX_JSON=65536,MAX_SEC=3600,MAX_STAGE_MS=15*60*1000;
const TOOL=Object.freeze({instagram:'INSTAGRAM_POST_IG_USER_MEDIA',facebook:'FACEBOOK_PUBLISH_PAGE_REEL',tiktok:'TIKTOK_UPLOAD_VIDEO'});
const SOURCE=['run','creation_instance','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','artifact_id','file_id','artifact_generation','artifact_sha256','artifact_size','mime_type','metadata_sha256'];
const LINK=['account_id','account_revision','owner_ref','platform','project','config','connection','user_id','subject','target'];
const BIND=['job_id','scope_hash','consent_hash',...SOURCE,...LINK];
const allowedQuery=new Set(['X-Amz-Algorithm','X-Amz-Credential','X-Amz-Date','X-Amz-Expires','X-Amz-SignedHeaders','X-Amz-Signature','X-Amz-Security-Token','X-Amz-Content-Sha256','x-amz-checksum-sha256','x-amz-sdk-checksum-algorithm','x-id']);
const allowedHeaders=new Set(['host','content-type','content-md5','content-length','x-amz-content-sha256','x-amz-checksum-sha256','x-amz-sdk-checksum-algorithm','x-amz-expected-bucket-owner']);
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const same=(a,b,ks)=>obj(a)&&obj(b)&&ks.every(k=>Object.hasOwn(a,k)&&Object.hasOwn(b,k)&&a[k]===b[k]);
const re=(x,p)=>typeof x==='string'&&p.test(x);
const digest=(x,alg='sha256',encoding='hex')=>createHash(alg).update(x).digest(encoding);
const sha=x=>re(x,/^[0-9a-f]{64}$/)&&!/^0+$/.test(x);
const epoch=ms=>Math.floor(ms/1000);
const id=x=>re(x,/^[A-Za-z0-9_-]{3,180}$/);
const pathKey=x=>typeof x==='string'&&x.length<=512&&/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(x)&&!x.split('/').some(p=>p==='.'||p==='..');
const filename=x=>typeof x==='string'&&x.length<=120&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,115}\.mp4$/i.test(x)&&!x.includes('..');
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const fail=()=>Error('Verified private social staging unavailable.');
const need=x=>{if(!x)throw fail()};
const changed=x=>x?.success===true&&x.meta?.changes===1;
export const SOCIAL_STAGE_MAX_BYTES=MAX;
// Scope must come from operator-pinned server config, not an account alias or
// a user input. Only exact virtual-hosted S3 bucket and region are accepted.
// A fresh real provider storage-policy observation is separately required.
function scopeValue(s,j){
 need(obj(s)&&s.enabled===true&&s.project===j.project&&s.config===j.config&&typeof s.key==='string'&&/^[!-~]{17,1000}$/.test(s.key)&&re(s.region,/^[a-z]{2}(?:-[a-z0-9]+)+-\d$/)&&typeof s.storageHost==='string'&&s.storageHost.length<=253&&s.storageHost.endsWith('.s3.'+s.region+'.amazonaws.com')&&re(s.storageHost.slice(0,-('.s3.'+s.region+'.amazonaws.com').length),/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)&&typeof s.keyPrefix==='string'&&s.keyPrefix.length<=180&&s.keyPrefix.endsWith('/')&&pathKey(s.keyPrefix+'object')&&id(s.bucketOwner)&&re(s.bucketOwner,/^\d{12}$/));
 return {project:s.project,config:s.config,key:s.key,storageHost:s.storageHost,region:s.region,keyPrefix:s.keyPrefix,bucketOwner:s.bucketOwner};
}
async function boundedJson(r,url){
 need(r instanceof Response&&r.status===200&&!r.redirected&&(!r.url||r.url===url)&&r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'&&r.body);
 const declared=r.headers.get('content-length');need(declared===null||(/^\d{1,8}$/.test(declared)&&Number(declared)<=MAX_JSON));
 const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;need(value instanceof Uint8Array&&(n+=value.byteLength)<=MAX_JSON);text+=decoder.decode(value,{stream:true})}text+=decoder.decode();need(declared===null||r.headers.has('content-encoding')||n===Number(declared));const v=JSON.parse(text);need(obj(v));return v}catch{throw fail()}finally{await reader.cancel().catch(()=>{})}
}
function exactInstant(s){
 need(re(s,/^\d{8}T\d{6}Z$/));
 const t=Date.parse(s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8)+'T'+s.slice(9,11)+':'+s.slice(11,13)+':'+s.slice(13,15)+'Z');
 need(Number.isFinite(t)&&new Date(t).toISOString().replace(/[-:]/g,'').replace('.000Z','Z')===s);return t;
}
function presign(s,p,hashes,now){
 need(obj(p)&&id(p.id)&&pathKey(p.key)&&p.key.startsWith(s.keyPrefix)&&p.type==='new'&&p.metadata?.storage_backend==='s3'&&typeof p.new_presigned_url==='string'&&(!Object.hasOwn(p,'newPresignedUrl')||p.newPresignedUrl===p.new_presigned_url)&&p.new_presigned_url.length<=8192);
 let u;try{u=new URL(p.new_presigned_url)}catch{throw fail()}
 need(u.protocol==='https:'&&u.origin==='https://'+s.storageHost&&u.href===p.new_presigned_url&&!u.username&&!u.password&&!u.port&&!u.hash&&u.pathname==='/'+p.key);
 const q=u.searchParams,seen=new Set();for(const [k,v] of q){need(allowedQuery.has(k)&&!seen.has(k)&&v.length>0&&v.length<=4096);seen.add(k)}
 need(q.get('X-Amz-Algorithm')==='AWS4-HMAC-SHA256'&&re(q.get('X-Amz-Signature'),/^[a-fA-F0-9]{64}$/)&&re(q.get('X-Amz-Expires'),/^\d{1,4}$/));
 const at=exactInstant(q.get('X-Amz-Date')),seconds=Number(q.get('X-Amz-Expires')),expiry=at+seconds*1000;
 need(int(seconds,1,MAX_SEC)&&at<=now+30000&&at>=now-120000&&expiry>now+5000);
 const credential=q.get('X-Amz-Credential')?.split('/');
 need(credential?.length===5&&re(credential[0],/^[A-Z0-9]{16,128}$/)&&credential[1]===q.get('X-Amz-Date').slice(0,8)&&credential[2]===s.region&&credential[3]==='s3'&&credential[4]==='aws4_request');
 need(!q.has('x-id')||q.get('x-id')==='PutObject');
 const signed=q.get('X-Amz-SignedHeaders')?.split(';');
 need(signed?.length&&signed.includes('host')&&signed.includes('content-type')&&signed.every(x=>allowedHeaders.has(x))&&new Set(signed).size===signed.length&&signed.join(';')===[...signed].sort().join(';'));
 // A signed checksum binds this URL to the verified bytes. S3 validates
 // the supplied checksums; a mere host-only presign or free-form ACL header
 // is not sufficient. Hoisted checksum query is itself SigV4-bound.
 const shaQuery=q.get('x-amz-checksum-sha256'),algQuery=q.get('x-amz-sdk-checksum-algorithm'),payload=q.get('X-Amz-Content-Sha256');
 need(!shaQuery||shaQuery===hashes.sha64);need(!algQuery||algQuery==='SHA256');need(!payload||payload==='UNSIGNED-PAYLOAD'||payload===hashes.sha);
 const hasSha=signed.includes('x-amz-checksum-sha256')||shaQuery===hashes.sha64;
 const hasMd5=signed.includes('content-md5');
 need(hasSha||hasMd5);
 const headers={'content-type':'video/mp4'};
 if(hasMd5)headers['content-md5']=hashes.md564;
 if(signed.includes('x-amz-checksum-sha256'))headers['x-amz-checksum-sha256']=hashes.sha64;
 if(signed.includes('x-amz-sdk-checksum-algorithm')){need(hasSha);headers['x-amz-sdk-checksum-algorithm']='SHA256'}
 if(signed.includes('x-amz-expected-bucket-owner'))headers['x-amz-expected-bucket-owner']=s.bucketOwner;
 if(signed.includes('x-amz-content-sha256'))headers['x-amz-content-sha256']=payload||hashes.sha;
 // Content-Length is inferred from the exact in-memory Uint8Array body;
 // never manually override runtime transport's calculated size.
 return {url:u.href,id:p.id,key:p.key,expiry,headers,hasSha,hasMd5};
}
async function sourceBytes(job,source){
 need(same(job,source,BIND)&&source.verified===true&&source.private===true&&source.immutable===true&&source.sourceAclUnchanged===true&&source.deliveryApproved===true&&filename(source.filename)&&re(source.md5,/^[0-9a-f]{32}$/)&&int(source.duration_ms,1,600000)&&job.mime_type==='video/mp4'&&int(job.artifact_size,1,MAX)&&sha(job.artifact_sha256)&&source.body instanceof ReadableStream);
 const buffer=new Uint8Array(job.artifact_size),h=createHash('sha256'),m=createHash('md5'),reader=source.body.getReader();let n=0;
 let timer;const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(fail()),15000)});
 try{for(;;){const {done,value}=await Promise.race([reader.read(),timeout]);if(done)break;need(value instanceof Uint8Array&&value.byteLength>0&&n+value.byteLength<=buffer.length);buffer.set(value,n);n+=value.byteLength;h.update(value);m.update(value)}
  const a=h.digest('hex'),b=m.digest('hex');need(n===buffer.length&&a===job.artifact_sha256&&b===source.md5);return {buffer,filename:source.filename,duration_ms:source.duration_ms,sha:a,md5:b,sha64:Buffer.from(a,'hex').toString('base64'),md564:Buffer.from(b,'hex').toString('base64')}
 }catch{buffer.fill(0);throw fail()}finally{clearTimeout(timer);reader.cancel().catch(()=>{})}
}
const safePolicy=(p,s,j,t)=>obj(p)&&p.source==='verified_provider_storage_policy'&&p.storageMode==='composio-managed'&&p.project===j.project&&p.config===j.config&&p.storageHost===s.storageHost&&p.region===s.region&&p.keyPrefix===s.keyPrefix&&p.bucketOwner===s.bucketOwner&&p.private===true&&p.publicAccessBlocked===true&&p.toolTransportPrivate===true&&p.sourceAclUnchanged===true&&int(p.observedAt,t-300000,t)&&int(p.minimumRetentionMs,120000,86400000)&&p.verified===true;
const policyHash=(s,p)=>digest(JSON.stringify(['pidailey-social-stage-policy-v1',s.project,s.config,s.storageHost,s.region,s.keyPrefix,s.bucketOwner,p.minimumRetentionMs]));
const guardSql="EXISTS (SELECT 1 FROM portal_social_upload_jobs j JOIN portal_key_accounts a ON a.id=j.account_id JOIN portal_key_sessions se ON se.account_id=a.id JOIN portal_social_links l ON l.account_id=a.id AND l.platform=j.platform WHERE j.job_id=? AND j.scope_hash=? AND j.consent_hash=? AND j.lease_token_hash=? AND j.lease_epoch=? AND j.version=? AND j.lease_until>? AND j.lease_mode='work' AND j.phase='reserved' AND j.consent_expires>? AND a.owner_ref=j.owner_ref AND a.revision=j.account_revision AND a.status='approved' AND a.access='full' AND se.id=? AND se.expires>? AND l.owner_ref=j.owner_ref AND l.account_revision=j.account_revision AND l.callback_receipt=j.link_receipt AND l.project=j.project AND l.config=j.config AND l.connection=j.connection AND l.user_id=j.user_id AND l.subject=j.subject AND l.target=j.target AND (j.platform IN ('instagram','tiktok') OR l.email_matched=1))";
const guardArgs=(j,l,t)=>[j.job_id,j.scope_hash,j.consent_hash,l.leaseTokenHash,j.lease_epoch,j.version,t,t,l.sessionHash,t];
function projection(job,row,now){
 need(row?.state==='verified'&&row.job_id===job.job_id&&row.scope_hash===job.scope_hash&&row.consent_hash===job.consent_hash&&row.sha256===job.artifact_sha256&&row.size_bytes===job.artifact_size&&row.expires_ms>now&&row.expires_ms<=now+MAX_STAGE_MS&&row.tool_slug===TOOL[job.platform]&&filename(row.filename)&&pathKey(row.storage_key)&&['s3-sha256','s3-single-put-md5'].includes(row.integrity));
 return {...Object.fromEntries(BIND.map(k=>[k,job[k]])),verified:true,private:true,immutable:true,sourceAclUnchanged:true,deliveryApproved:true,transport:'composio_private_transfer',expiresAt:row.expires_ms,file:{name:row.filename,mimetype:job.mime_type,s3key:row.storage_key},
 // Legacy TikTok adapter consumes this same server-side projection. No
 // presign URL or raw key is ever included in a public response.
 staging:'composio-managed',projectId:job.project,ownerId:job.owner_ref,artifactId:job.artifact_id,creationInstance:job.creation_instance,mime:job.mime_type,size:job.artifact_size,sha256:job.artifact_sha256,s3key:row.storage_key,name:row.filename,durationSec:row.duration_ms/1000};
}
function verifyPut(r,p,h){
 need(r instanceof Response&&r.status===200&&!r.redirected&&(!r.url||r.url===p.url)&&!r.headers.has('x-amz-copy-source')&&!r.headers.has('content-range'));
 const checksum=r.headers.get('x-amz-checksum-sha256');
 if(checksum!==null){need(p.hasSha&&checksum===h.sha64&&(!r.headers.has('x-amz-checksum-type')||r.headers.get('x-amz-checksum-type')==='FULL_OBJECT'));return 's3-sha256'}
 // ETag by itself is NOT an integrity proof. Single PutObject with signed
 // Content-MD5 and S3's verified SSE-S3 encryption response explicitly makes
 // the MD5 ETag meaningful (not KMS, multipart, or arbitrary S3 clones).
 need(p.hasMd5&&r.headers.get('x-amz-server-side-encryption')==='AES256'&&r.headers.get('etag')==='"'+h.md5+'"');return 's3-single-put-md5';
}
export async function stagePrivateSocialMedia({db,lease,scope,readVerifiedSource,verifyStoragePolicy,recheckSource,verifyLinkedAccount,now=Date.now,fetcher=fetch}){
 need(db&&obj(lease)&&typeof now==='function'&&typeof fetcher==='function'&&typeof readVerifiedSource==='function'&&typeof verifyStoragePolicy==='function'&&typeof recheckSource==='function'&&typeof verifyLinkedAccount==='function');
 let j,s,policy,h,alloc,reserved=false;const l=Object.freeze({...lease});
 const tick=()=>{const t=now();need(int(t,1000,Number.MAX_SAFE_INTEGER));return t};
 const fence=async()=>{const current=await assertSocialPublicationLease(db,{...l,now:epoch(tick()),write:false});need(current.lease_mode==='work'&&current.phase==='reserved'&&current.provider_operation_id===null&&current.provider_media_id===null&&current.consent_expires>epoch(tick())&&Object.hasOwn(TOOL,current.platform)&&int(current.artifact_size,1,MAX));if(j)need(same(j,current,BIND));j=current;return j};
 const verifyCurrent=async()=>{await fence();const present=await recheckSource(j);need(same(j,present,BIND)&&present.verified===true&&present.private===true&&present.sourceAclUnchanged===true&&present.deliveryApproved===true);const link=await verifyLinkedAccount(j);
  need(link?.id===j.connection&&link.project_id===j.project&&link.user_id===j.user_id&&link.auth_config?.id===j.config&&link.auth_config.auth_scheme==='OAUTH2'&&link.auth_config.is_disabled===false&&link.toolkit?.slug===j.platform&&link.status==='ACTIVE'&&link.account_type==='PRIVATE'&&link.is_disabled===false);await fence()};
 const proveConfig=async()=>{await fence();const url=AUTH_CONFIG+j.config,r=await boundedJson(await fetcher(url,{method:'GET',headers:{accept:'application/json','x-api-key':s.key},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)}),url);
  need(r.id===j.config&&r.name===j.platform+'_users'&&r.toolkit?.slug===j.platform&&r.status==='ENABLED'&&r.auth_scheme==='OAUTH2'&&(r.is_disabled===undefined||r.is_disabled===false)&&(r.project_id===undefined||r.project_id===j.project));await fence()};
 const row=()=>db.prepare('SELECT * FROM portal_social_stage WHERE job_id=?').bind(j.job_id).first();
 const transition=async(from,to,patch={})=>{await fence();const fields=['state','updated',...Object.keys(patch)],t=epoch(tick()),values=[to,t,...Object.values(patch)];
  const r=await db.prepare('UPDATE portal_social_stage SET '+fields.map(f=>f+'=?').join(',')+' WHERE job_id=? AND state=? AND scope_hash=? AND consent_hash=? AND lease_epoch=? AND '+guardSql).bind(...values,j.job_id,from,j.scope_hash,j.consent_hash,j.lease_epoch,...guardArgs(j,l,t)).run();need(changed(r))};
 try{
  await fence();s=scopeValue(scope,j);await verifyCurrent();await proveConfig();
  policy=await verifyStoragePolicy(j,s);need(safePolicy(policy,s,j,tick()));
  const ph=policyHash(s,policy),existing=await row();
  if(existing){need(existing.policy_hash===ph&&existing.state==='verified'&&existing.storage_key.startsWith(s.keyPrefix));await verifyCurrent();return projection(j,existing,tick())}
  h=await sourceBytes(j,await readVerifiedSource(j));await verifyCurrent();
  const checkedPolicy=await verifyStoragePolicy(j,s);need(safePolicy(checkedPolicy,s,j,tick())&&policyHash(s,checkedPolicy)===ph);
  const t=epoch(tick()),tool=TOOL[j.platform];
  const r=await db.prepare("INSERT INTO portal_social_stage(job_id,scope_hash,consent_hash,policy_hash,tool_slug,filename,size_bytes,sha256,md5,duration_ms,state,lease_epoch,created,updated) SELECT ?,?,?,?,?,?,?,?,?,?,'reserved',?,?,? WHERE "+guardSql+' ON CONFLICT DO NOTHING').bind(j.job_id,j.scope_hash,j.consent_hash,ph,tool,h.filename,j.artifact_size,h.sha,h.md5,h.duration_ms,j.lease_epoch,t,t,...guardArgs(j,l,t)).run();
  need(changed(r));reserved=true;
  // A durable one-shot reservation precedes presign itself: the endpoint
  // creates a new provider file record on every request.
  await verifyCurrent();await proveConfig();
  const p=await boundedJson(await fetcher(API,{method:'POST',headers:{accept:'application/json','content-type':'application/json','x-api-key':s.key},body:JSON.stringify({toolkit_slug:j.platform,tool_slug:tool,filename:h.filename,mimetype:j.mime_type,md5:h.md5}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)}),API);
  alloc=presign(s,p,h,tick());
  const expires=Math.min(tick()+policy.minimumRetentionMs,tick()+MAX_STAGE_MS,j.consent_expires*1000);
  need(expires>tick()+30000);
  await transition('reserved','allocated',{provider_file_id:alloc.id,storage_key:alloc.key,expires_ms:expires});
  await verifyCurrent();need(alloc.expiry>tick()+5000);
  const freshPolicy=await verifyStoragePolicy(j,s);need(safePolicy(freshPolicy,s,j,tick())&&policyHash(s,freshPolicy)===ph);
  await transition('allocated','putting');
  await verifyCurrent();need(alloc.expiry>tick()+5000);
  // Exactly one PUT; no redirect, no provider API key, no ACL or public URL.
  // The operator observed the destination's private policy; no public object
  // sharing, S3 ACL mutation or Drive credential crosses this boundary.
  const response=await fetcher(alloc.url,{method:'PUT',headers:alloc.headers,body:h.buffer,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  let integrity;try{integrity=verifyPut(response,alloc,h)}finally{await response?.body?.cancel().catch(()=>{})}
  await verifyCurrent();await transition('putting','verified',{integrity});return projection(j,await row(),tick());
 }catch{
  // Lease/source revocation may prevent even a status write: reserved or
  // putting rows are still permanent interruption tombstones, never reused.
  if(reserved&&j){try{const prior=await row();if(['reserved','allocated','putting'].includes(prior?.state))await transition(prior.state,'uncertain')}catch{}}
  throw fail();
 }finally{h?.buffer?.fill(0)}
}
