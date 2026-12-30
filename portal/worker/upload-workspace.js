// Creator-only approved outputs. Manual Drive links are selected and
// independently verified; any reader grant requires explicit confirmation.
// This does not activate direct social publishing.
import {currentAccount,readCookie,sessionHash} from './auth.js';
import {socialLinkConfigured} from './social-link-workspace.js';
const path='/api/upload',metadataPath='/api/upload/metadata',mediaPath='/api/upload/media';
const response=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
const error=status=>response({error:status===400?'Invalid output selection.':status===401?'Sign in required.':status===403?'Verified creator access required.':status===409?'Current output changed; refresh.':status===405?'Method not allowed.':status===404?'Not found.':'Upload workspace unavailable.'},status);
const ready=a=>a?.status==='approved'&&a.access==='full'&&/^[A-Za-z0-9_-]{22}$/.test(a.id||'')&&Number.isSafeInteger(a.revision)&&a.revision>0;
const formats=new Set(['short','video','clip']);
const states=new Set(['pending','claimed','done','blocked','skipped']);
const reasons=new Set(['final_output_missing','independent_review_required','final_approval_required','upload_review_required','verified_media_receipt_missing','upload_in_progress','already_published','review_in_progress','approved_review_pending_media']);
const fields=['final_output_recorded','review_recorded','final_approval_recorded','review_verified','final_approved'];
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s)&&!/^0+$/.test(s);
export function projectUploadWorkspace(value){
 if(value?.available!==true||!Array.isArray(value.candidates)||value.candidates.length>100)throw Error('Invalid candidate list');
 const candidates=value.candidates.map(c=>{
  if(!c||typeof c.run!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(c.run)||c.run.startsWith('draft-')||['constructor','prototype','__proto__'].includes(c.run)||!formats.has(c.format)||!hex(c.creation_instance,32)||!hex(c.source_head,40)||!Number.isSafeInteger(c.revision)||c.revision<1||!({short:['04-upload'],video:['04-upload','06-upload'],clip:['02-upload']}[c.format]||[]).includes(c.upload_step)||!states.has(c.state)||!reasons.has(c.reason)||fields.some(f=>typeof c[f]!=='boolean')||c.review_verified&&(!c.review_recorded||!c.final_output_recorded)||c.final_approved&&(!c.final_approval_recorded||!c.review_verified)||c.review_verified&&c.state!=='done')throw Error('Invalid candidate');
  // Never trust arbitrary service-returned URLs or availability claims.
  return {run:c.run,format:c.format,revision:c.revision,creation_instance:c.creation_instance,source_head:c.source_head,upload_step:c.upload_step,state:c.state,...Object.fromEntries(fields.map(f=>[f,c[f]])),media_available:false,preview_url:null,upload_available:false,reason:c.reason}
 });
 if(new Set(candidates.map(c=>c.run)).size!==candidates.length)throw Error('Duplicate candidate');
 const providers=Object.fromEntries(['youtube','tiktok','instagram','facebook'].map(p=>[p,{status:'unavailable'}]));
 return {available:true,candidates:candidates.filter(c=>c.state==='done'&&fields.every(f=>c[f]===true)),providers}
}
const object=o=>o&&typeof o==='object'&&!Array.isArray(o);
function selection(b){
 if(!object(b)||Object.keys(b).sort().join(',')!=='creation_instance,expected_head,expected_revision,run'||typeof b.run!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(b.run)||b.run.startsWith('draft-')||['constructor','prototype','__proto__'].includes(b.run)||!hex(b.creation_instance,32)||!hex(b.expected_head,40)||!Number.isSafeInteger(b.expected_revision)||b.expected_revision<1)throw Error('Invalid selection');
 return b
}
function mediaSelection(b){
 if(!object(b)||!['inspect','grant-reader'].includes(b.action))throw Error('Invalid action');
 const {action,confirmed,...rest}=b;selection(rest);
 if(action==='grant-reader'){if(confirmed!==true||Object.keys(b).sort().join(',')!=='action,confirmed,creation_instance,expected_head,expected_revision,run')throw Error('Confirmation required')}
 else if(confirmed!==undefined||Object.hasOwn(b,'confirmed')||Object.keys(b).sort().join(',')!=='action,creation_instance,expected_head,expected_revision,run')throw Error('Invalid selection');
 return b
}
async function readSelection(req,media=false){
 if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Invalid content');
 const declared=req.headers.get('content-length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>2048))throw Error('Selection too large');
 const r=req.body?.getReader();if(!r)throw Error('Missing body');let size=0,parts=[];
 try{for(;;){const {done,value}=await r.read();if(done)break;if((size+=value.length)>2048)throw Error('Selection too large');parts.push(value)}
 const bytes=new Uint8Array(size);let at=0;for(const p of parts){bytes.set(p,at);at+=p.length}
 const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 return media?mediaSelection(parsed):selection(parsed);
 }finally{await r.cancel().catch(()=>{})}
}
export function projectUploadMetadata(v,b){
 if(!object(v)||v.run!==b.run||v.creation_instance!==b.creation_instance||v.source_head!==b.expected_head||v.revision!==b.expected_revision||!object(v.metadata))throw Error('Metadata unavailable');
 const m=v.metadata;
 const clean=(x,n)=>typeof x==='string'&&x.trim()&&x.length<=n&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x);
 if(!clean(m.title,100)||!clean(m.description,5000)||!clean(m.summary,4000)||!Array.isArray(m.tags)||m.tags.length>40||m.tags.some(t=>!clean(t,100))||new Set(m.tags).size!==m.tags.length)throw Error('Metadata unavailable');
 return {run:v.run,creation_instance:v.creation_instance,source_head:v.source_head,revision:v.revision,metadata:{title:m.title,description:m.description,tags:m.tags,summary:m.summary}}
}
// Only canonical HTTPS Drive links for the same verified creator output.
// No query, redirector, provider-supplied arbitrary host, sharing capability,
// Drive object ID from client, or page embedding for unresolved metadata.
export function projectUploadDriveMedia(v,b){
 if(!object(v)||v.run!==b.run||v.creation_instance!==b.creation_instance||v.source_head!==b.expected_head||v.revision!==b.expected_revision||!['ready','reader_required','missing','unavailable'].includes(v.state))throw Error('Media unavailable');
 const filename=v.filename;
 if(filename!==undefined&&(typeof filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_. -]{0,115}\.mp4$/i.test(filename)||filename.includes('..')))throw Error('Media unavailable');
 const base={run:v.run,creation_instance:v.creation_instance,source_head:v.source_head,revision:v.revision,state:v.state,...(filename?{filename}:{})};
 if(v.state!=='ready')return base;
 if(!filename||typeof v.view_url!=='string'||typeof v.preview_url!=='string'||typeof v.download_url!=='string')throw Error('Media unavailable');
 const match=/^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{1,180})\/view$/.exec(v.view_url);
 if(!match||v.preview_url!=='https://drive.google.com/file/d/'+match[1]+'/preview')throw Error('Media unavailable');
 const canonical='https://drive.google.com/uc?export=download&id='+match[1];
 if(v.download_url!==canonical&&v.download_url!=='https://drive.google.com/uc?id='+match[1]+'&export=download')throw Error('Media unavailable');
 return {...base,view_url:v.view_url,preview_url:v.preview_url,download_url:canonical}
}
export async function uploadWorkspace(req,env){
 try{
  const u=new URL(req.url),metadata=u.pathname===metadataPath,media=u.pathname===mediaPath,selected=metadata||media;
  if(![path,metadataPath,mediaPath].includes(u.pathname)||u.search||u.hash||req.url!==u.origin+u.pathname)return error(404);
  if(!env.WORKFLOW_ORIGIN||u.origin!==env.WORKFLOW_ORIGIN||req.headers.has('origin')&&req.headers.get('origin')!==u.origin||selected&&req.headers.get('origin')!==u.origin)return error(403);
  if(req.method!==(selected?'POST':'GET'))return error(405);
  const a=await currentAccount(req,env),token=readCookie(req);
  if(!a||!token)return error(401);
  if(!ready(a))return error(403);
  let body;if(selected)try{body=await readSelection(req,media)}catch{return error(400)}
  const auth={id:a.id,revision:a.revision,sessionHash:sessionHash(env,token)};
  const method=media?'uploadDriveMediaRequest':metadata?'uploadMetadataRequest':'uploadCandidatesRequest';
  if(typeof env.CONSOLE_SHARED?.[method]!=='function')return error(503);
  const r=selected?await env.CONSOLE_SHARED[method](body,auth):await env.CONSOLE_SHARED.uploadCandidatesRequest(auth);
  const b=await currentAccount(req,env);
  if(!ready(b)||['id','revision','email','drive_profile','owner_ref','key_created'].some(k=>a[k]!==b[k]))return error(403);
  if(r?.status!==200)return error([400,403,409,503].includes(r?.status)?r.status:503);
  return response(media?projectUploadDriveMedia(r.body,body):metadata?projectUploadMetadata(r.body,body):{...projectUploadWorkspace(r.body),...(socialLinkConfigured(env)?{social_link_enabled:true}:{})})
 }catch{return error(503)}
}
