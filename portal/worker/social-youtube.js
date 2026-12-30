// Isolated YouTube upload protocol. This is deliberately not registered as a
// Worker route. A trusted coordinator must own the account/asset receipts,
// exclusive job lease, encrypted session checkpoint and recorded human consent.
import {createHash} from 'node:crypto';
import {normalizeEmail} from './crypto.js';

const SHA=/^[a-f0-9]{64}$/;
const ID=/^[a-zA-Z0-9_-]{1,180}$/;
const CH=/^UC[a-zA-Z0-9_-]{22}$/;
const VIDEO=/^[a-zA-Z0-9_-]{11}$/;
const ALIGN=256*1024;
export const YOUTUBE_CHUNK_BYTES=1024*1024;
export const YOUTUBE_MAX_BYTES=512*1024*1024;
const INIT='https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet%2Cstatus&fields=id%2Csnippet%28channelId%29%2Cstatus%28privacyStatus%29';
const MIME=new Set(['video/mp4','video/quicktime','video/webm']);
const ORIGIN='https://backend.composio.dev';
const HOSTS=new Set(['www.googleapis.com','youtube.googleapis.com']);
const MAX_CONSENT_AGE=24*60*60*1000;
const err=(code='youtube_upload_invalid')=>Object.assign(new Error(code),{code});
const need=(x,code)=>{if(!x)throw err(code)};
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>obj(x)&&Object.keys(x).sort().join(',')===keys.slice().sort().join(',');
const id=x=>typeof x==='string'&&ID.test(x);
const re=(x,pattern)=>typeof x==='string'&&pattern.test(x);
const accountId=x=>re(x,/^[A-Za-z0-9_-]{22}$/);
const sha=x=>typeof x==='string'&&SHA.test(x)&&!/^0+$/.test(x);
const text=(x,max)=>typeof x==='string'&&x.length>0&&x===x.trim()&&x.length<=max&&!/[\u0000-\u001f\u007f]/.test(x);
const fields=(x,keys)=>Object.fromEntries(keys.map(k=>[k,x[k]]));
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');

const LINK=['ownerId','email','projectId','authConfigId','connectionId','connectionUserId','providerSubject','channelId'];
const ASSET=['ownerId','runId','creationInstance','storageIdentity','artifactId','fileId','generation','sha256','size','mime'];
const META=['title','description','tags','categoryId','privacyStatus','madeForKids','containsSyntheticMedia'];
const equalFields=(a,b,keys)=>obj(a)&&obj(b)&&keys.every(k=>a[k]===b[k]);

function linkValue(x){
 need(obj(x)&&LINK.every(k=>Object.hasOwn(x,k)),'youtube_link_invalid');
 need(accountId(x.ownerId)&&normalizeEmail(x.email)===x.email&&x.email&&re(x.projectId,/^pr_[A-Za-z0-9_-]{1,180}$/)&&re(x.authConfigId,/^ac_[A-Za-z0-9_-]{1,180}$/)&&re(x.connectionId,/^ca_[A-Za-z0-9_-]{1,180}$/)&&x.connectionUserId==='pidailey-upload-'+x.ownerId&&id(x.providerSubject)&&re(x.channelId,CH),'youtube_link_invalid');
 return fields(x,LINK);
}
function artifactValue(x){
 need(obj(x)&&ASSET.every(k=>Object.hasOwn(x,k))&&accountId(x.ownerId)&&id(x.runId)&&re(x.creationInstance,/^[a-f0-9]{32}$/)&&!/^0+$/.test(x.creationInstance)&&sha(x.storageIdentity)&&id(x.artifactId)&&id(x.fileId)&&id(x.generation)&&sha(x.sha256)&&Number.isSafeInteger(x.size)&&x.size>0&&x.size<=YOUTUBE_MAX_BYTES&&MIME.has(x.mime),'youtube_artifact_invalid');
 return fields(x,ASSET);
}
function metadataValue(x){
 need(exact(x,META)&&text(x.title,100)&&!/[<>]/.test(x.title)&&typeof x.description==='string'&&Buffer.byteLength(x.description,'utf8')<=5000&&!/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x.description)&&Array.isArray(x.tags)&&x.tags.length<=64&&x.tags.every(t=>text(t,100)&&!/[<>]/.test(t))&&new Set(x.tags).size===x.tags.length&&x.tags.reduce((n,t)=>n+t.length+3,0)<=500&&typeof x.categoryId==='string'&&/^[1-9]\d{0,3}$/.test(x.categoryId)&&['private','unlisted','public'].includes(x.privacyStatus)&&typeof x.madeForKids==='boolean'&&typeof x.containsSyntheticMedia==='boolean','youtube_metadata_invalid');
 return {...fields(x,META),tags:[...x.tags]};
}
export const youtubePublicationMetadataHash=metadata=>digest(['youtube-publication-metadata-v1',metadataValue(metadata)]);
// Deterministic, explicit payload fingerprint. Approval must be recorded by a
// trusted coordinator after showing the exact channel, artifact and metadata.
export function prepareYouTubeUpload({link,artifact,metadata}){
 const l=linkValue(link),a=artifactValue(artifact),m=metadataValue(metadata);
 need(l.ownerId===a.ownerId,'youtube_owner_mismatch');
 const payload={version:1,platform:'youtube',link:l,artifact:a,metadata:m};
 return {...payload,fingerprint:digest(payload)};
}

function header(h,k){
 need(obj(h),'youtube_upstream_invalid');
 const matches=Object.keys(h).filter(n=>n.toLowerCase()===k);
 need(matches.length<=1,'youtube_upstream_invalid');
 return matches.length?h[matches[0]]:undefined;
}
// The session Location is a bearer-like capability: never log or expose it.
// Restrict host, path, query and redirects, and never accept a browser URL.
export function validateYouTubeSession(raw){
 need(typeof raw==='string'&&raw.length<=3000,'youtube_session_invalid');
 let u;try{u=new URL(raw)}catch{throw err('youtube_session_invalid')}
 need(u.protocol==='https:'&&HOSTS.has(u.hostname)&&!u.username&&!u.password&&!u.port&&!u.hash&&u.pathname==='/upload/youtube/v3/videos','youtube_session_invalid');
 const params=[...u.searchParams.keys()];
 need(new Set(params).size===params.length&&params.includes('upload_id')&&params.every(k=>['upload_id','uploadType','part','fields'].includes(k))&&/^[-._~A-Za-z0-9]{8,2048}$/.test(u.searchParams.get('upload_id')||'')&&(!u.searchParams.has('uploadType')||u.searchParams.get('uploadType')==='resumable')&&(!u.searchParams.has('part')||u.searchParams.get('part')==='snippet,status')&&(!u.searchParams.has('fields')||u.searchParams.get('fields')==='id,snippet(channelId),status(privacyStatus)'),'youtube_session_invalid');
 return u.href;
}
const providerPayload=(m)=>({snippet:{title:m.title,description:m.description,tags:m.tags,categoryId:m.categoryId},status:{privacyStatus:m.privacyStatus,selfDeclaredMadeForKids:m.madeForKids,containsSyntheticMedia:m.containsSyntheticMedia}});
function verifyConsent(c,p,j,now){
 need(exact(c,['jobId','ownerId','fingerprint','confirmed','confirmedAt','expiresAt'])&&c.confirmed===true&&c.jobId===j.id&&c.ownerId===p.link.ownerId&&c.fingerprint===p.fingerprint&&Number.isSafeInteger(c.confirmedAt)&&Number.isSafeInteger(c.expiresAt)&&c.confirmedAt<=now&&c.expiresAt>now&&c.expiresAt-c.confirmedAt<=MAX_CONSENT_AGE,'youtube_consent_required');
}
function verifyIdentity(i,l,write=true){
 // Trusted server resolver must check exact active, private Platform account and
 // same-token Google OIDC email_verified + stable subject + channels.list(mine).
 need(equalFields(i,l,LINK)&&i.active===true&&i.private===true&&i.emailVerified===true&&i.provider==='youtube'&&(!write||i.oauthScopesVerified===true),'youtube_identity_unverified');
}
function verifyArtifact(a,p){
 // Reader is not a URL loader. Trusted coordinator must pin Drive's immutable
 // revision, exact private ACL, owner/run receipt and whole-file verified hash.
 need(equalFields(a,p,ASSET)&&a.immutable===true&&a.private===true&&a.verified===true,'youtube_artifact_unverified');
}
function stateValue(j,p){
 need(exact(j,['id','fingerprint','state','offset','session','videoId'])&&id(j.id)&&j.fingerprint===p.fingerprint&&['ready','initializing','uploading','complete'].includes(j.state)&&Number.isSafeInteger(j.offset)&&j.offset>=0&&j.offset<=p.artifact.size,'youtube_state_invalid');
 if(j.state==='ready'||j.state==='initializing')need(j.session===null&&j.offset===0&&j.videoId===null,'youtube_state_invalid');
 if(j.state==='uploading')need(j.videoId===null&&j.offset<p.artifact.size&&(j.offset%ALIGN===0||j.offset===0)&&validateYouTubeSession(j.session)===j.session,'youtube_state_invalid');
 if(j.state==='complete')need(j.session===null&&j.offset===p.artifact.size&&typeof j.videoId==='string'&&VIDEO.test(j.videoId),'youtube_state_invalid');
 return {...j};
}
function resultState(r,j,p,maximum){
 need(obj(r)&&Number.isInteger(r.status),'youtube_upstream_invalid');
 if(r.status===200||r.status===201){
  need(obj(r.data)&&typeof r.data.id==='string'&&VIDEO.test(r.data.id)&&r.data.snippet?.channelId===p.link.channelId&&r.data.status?.privacyStatus===p.metadata.privacyStatus,'youtube_receipt_unverified');
  need(maximum===p.artifact.size,'youtube_receipt_unverified');
  return {...j,state:'complete',offset:p.artifact.size,session:null,videoId:r.data.id};
 }
 if(r.status===308){
  const range=header(r.headers??{},'range');
  let offset=0;
  if(range!==undefined){const m=typeof range==='string'&&/^bytes=0-(\d{1,12})$/.exec(range);need(m,'youtube_offset_invalid');offset=Number(m[1])+1}
  need(Number.isSafeInteger(offset)&&offset>=j.offset&&offset<=maximum&&offset<p.artifact.size&&offset%ALIGN===0,'youtube_offset_invalid');
  return {...j,offset};
 }
 // An expired session/ambiguous rejection must NEVER start another upload
 // automatically; it may already have created a remote video.
 throw err(r.status===404||r.status===410?'youtube_session_expired':'youtube_retryable_or_review');
}
// One bounded step. There is no background scheduling or network in this
// module unless the caller invokes this function with trusted dependencies.
// checkpoint(previous,next) MUST CAS under an exclusive durable lease and
// return true only if committed; callers never receive the session via HTTP.
export async function youtubeUploadStep({prepared,job,consent,resolveIdentity,verifySource,readChunk,transport,checkpoint,now=Date.now()}){
 const p=prepareYouTubeUpload(prepared),j=stateValue(job,p);
 need(prepared.fingerprint===p.fingerprint,'youtube_payload_changed');
 need(Number.isSafeInteger(now)&&typeof resolveIdentity==='function'&&typeof verifySource==='function'&&typeof readChunk==='function'&&typeof transport==='function'&&typeof checkpoint==='function','youtube_not_configured');
 verifyConsent(consent,p,j,now);
 if(j.state==='complete')return {state:'complete',offset:j.offset,videoId:j.videoId};
 // If the init request was ambiguous, the durable state requires human review.
 need(j.state!=='initializing','youtube_initialization_uncertain');
 verifyIdentity(await resolveIdentity(p.link),p.link);
 verifyArtifact(await verifySource(p.artifact),p.artifact);
 const commit=async(from,to)=>{need(await checkpoint(from,to)===true,'youtube_checkpoint_conflict');return to};
 const summary=x=>({state:x.state,offset:x.offset,...(x.videoId?{videoId:x.videoId}:{})});
 if(j.state==='ready'){
  const initializing=await commit(j,{...j,state:'initializing'});
  const res=await transport({op:'init',link:p.link,endpoint:INIT,headers:{'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':p.artifact.mime,'X-Upload-Content-Length':String(p.artifact.size)},body:providerPayload(p.metadata)});
  need(obj(res)&&res.status===200,'youtube_initialization_uncertain');
  const session=validateYouTubeSession(header(res.headers,'location'));
  return summary(await commit(initializing,{...initializing,state:'uploading',session}));
 }
 const probe=await transport({op:'probe',link:p.link,endpoint:validateYouTubeSession(j.session),headers:{'Content-Length':'0','Content-Range':'bytes */'+p.artifact.size},bytes:new Uint8Array()});
 const current=resultState(probe,j,p,p.artifact.size);
 if(current.state==='complete')return summary(await commit(j,current));
 // Persist the provider-confirmed offset before reading or transmitting bytes.
 const resumed=current.offset===j.offset?j:await commit(j,current);
 const end=Math.min(p.artifact.size,resumed.offset+YOUTUBE_CHUNK_BYTES);
 const chunk=await readChunk(p.artifact,resumed.offset,end);
 need(obj(chunk)&&chunk.start===resumed.offset&&chunk.end===end&&chunk.generation===p.artifact.generation&&chunk.bytes instanceof Uint8Array&&chunk.bytes.length===end-resumed.offset,'youtube_chunk_invalid');
 // Recheck the same account, immutable source and consent after the read. This
 // catches link/ownership changes during a long private Drive range download.
 verifyIdentity(await resolveIdentity(p.link),p.link);
 verifyArtifact(await verifySource(p.artifact),p.artifact);
 verifyConsent(consent,p,j,Math.max(now,Date.now()));
 await commit(resumed,{...resumed});
 const res=await transport({op:'chunk',link:p.link,endpoint:validateYouTubeSession(resumed.session),headers:{'Content-Type':p.artifact.mime,'Content-Length':String(chunk.bytes.length),'Content-Range':`bytes ${resumed.offset}-${end-1}/${p.artifact.size}`},bytes:chunk.bytes});
 const next=resultState(res,resumed,p,end);
 return summary(await commit(resumed,next));
}
// Explicit read-only resumable status reconciliation. Never initializes or
// sends media bytes; a lost write can be resolved only by this exact known
// session. Consent expiry does not itself authorize a new write.
export async function youtubeUploadProbe({prepared,job,resolveIdentity,verifySource,transport}){
 const p=prepareYouTubeUpload(prepared),j=stateValue(job,p);
 need(prepared.fingerprint===p.fingerprint&&j.state==='uploading'&&typeof resolveIdentity==='function'&&typeof verifySource==='function'&&typeof transport==='function','youtube_state_invalid');
 verifyIdentity(await resolveIdentity(p.link),p.link,false);
 verifyArtifact(await verifySource(p.artifact),p.artifact);
 const probe=await transport({op:'probe',link:p.link,endpoint:validateYouTubeSession(j.session),headers:{'Content-Length':'0','Content-Range':'bytes */'+p.artifact.size},bytes:new Uint8Array()});
 return resultState(probe,j,p,p.artifact.size);
}
// Optional narrow transport. It cannot execute arbitrary tools, domains or
// connected accounts. The provider contract still needs a real controlled
// upload canary before enabled=true is ever accepted in production.
export function createYouTubeProxyTransport({enabled,apiKey,link,fetcher=fetch}){
 need(enabled===true&&typeof apiKey==='string'&&/^[!-~]{17,1000}$/.test(apiKey)&&typeof fetcher==='function','youtube_not_configured');
 const pinned=linkValue(link);
 return async r=>{
  need(equalFields(r?.link,pinned,LINK)&&['init','probe','chunk'].includes(r.op),'youtube_route_mismatch');
  const init=r.op==='init';
  need(init?r.endpoint===INIT:validateYouTubeSession(r.endpoint)===r.endpoint,'youtube_route_mismatch');
  if(init){
   need(exact(r.headers,['Content-Type','X-Upload-Content-Type','X-Upload-Content-Length'])&&r.headers['Content-Type']==='application/json; charset=UTF-8'&&MIME.has(r.headers['X-Upload-Content-Type'])&&/^[1-9]\d{0,9}$/.test(r.headers['X-Upload-Content-Length'])&&Number(r.headers['X-Upload-Content-Length'])<=YOUTUBE_MAX_BYTES&&exact(r.body,['snippet','status']),'youtube_route_mismatch');
   const m=metadataValue({...r.body.snippet,privacyStatus:r.body.status?.privacyStatus,madeForKids:r.body.status?.selfDeclaredMadeForKids,containsSyntheticMedia:r.body.status?.containsSyntheticMedia});
   need(JSON.stringify(r.body)===JSON.stringify(providerPayload(m)),'youtube_route_mismatch');
  }else{
   need(r.bytes instanceof Uint8Array&&r.bytes.length<=YOUTUBE_CHUNK_BYTES&&(r.op==='probe'?r.bytes.length===0:r.bytes.length>0),'youtube_chunk_invalid');
   if(r.op==='probe'){
    need(exact(r.headers,['Content-Length','Content-Range'])&&r.headers['Content-Length']==='0'&&/^bytes \*\/[1-9]\d{0,9}$/.test(r.headers['Content-Range'])&&Number(r.headers['Content-Range'].split('/')[1])<=YOUTUBE_MAX_BYTES,'youtube_route_mismatch');
   }else{
    const range=exact(r.headers,['Content-Type','Content-Length','Content-Range'])&&/^bytes (\d{1,10})-(\d{1,10})\/([1-9]\d{0,9})$/.exec(r.headers['Content-Range']);
    need(range&&MIME.has(r.headers['Content-Type'])&&r.headers['Content-Length']===String(r.bytes.length)&&Number(range[1])%ALIGN===0&&Number(range[2])-Number(range[1])+1===r.bytes.length&&Number(range[3])<=YOUTUBE_MAX_BYTES&&Number(range[2])<Number(range[3])&&(Number(range[2])+1===Number(range[3])||r.bytes.length%ALIGN===0),'youtube_route_mismatch');
   }
  }
  const parameters=Object.entries(r.headers).map(([name,value])=>({type:'header',name,value}));
  const request={connected_account_id:pinned.connectionId,user_id:pinned.connectionUserId,method:init?'POST':'PUT',endpoint:r.endpoint,parameters,...(init?{body:r.body}:{binary_body:{base64:Buffer.from(r.bytes).toString('base64'),content_type:r.headers['Content-Type']||'application/octet-stream'}})};
  let response;try{response=await fetcher(ORIGIN+'/api/v3.1/tools/execute/proxy',{method:'POST',headers:{'accept':'application/json','content-type':'application/json','x-api-key':apiKey},body:JSON.stringify(request),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)})}catch{throw err('youtube_transport_uncertain')}
  need(response instanceof Response&&response.status===200&&!response.redirected&&(!response.url||response.url===ORIGIN+'/api/v3.1/tools/execute/proxy')&&response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'&&response.body,'youtube_transport_uncertain');
  const length=response.headers.get('content-length');need(length===null||/^\d{1,9}$/.test(length)&&Number(length)<=256000,'youtube_upstream_invalid');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=256000,'youtube_upstream_invalid');text+=decoder.decode(value,{stream:true})}text+=decoder.decode();need(length===null||response.headers.has('content-encoding')||size===Number(length),'youtube_upstream_invalid')}catch{throw err('youtube_upstream_invalid')}finally{await reader.cancel().catch(()=>{})}
  let data;try{data=JSON.parse(text)}catch{throw err('youtube_upstream_invalid')}
  need(obj(data)&&Number.isInteger(data.status)&&data.status>=100&&data.status<=599&&!data.error&&(data.binary_data===undefined||data.binary_data===null),'youtube_upstream_invalid');return {status:data.status,headers:data.headers,data:data.data};
 };
}
