// Internal publication intent/lease/CAS journal. No HTTP handlers, provider
// writes, arbitrary URL loading or automatic retries. Callers must use a
// verified creator session, current canonical media approval and independently
// verified OAuth evidence before reservation and before every provider call.
import {createHash} from 'node:crypto';
import {validateYouTubeSession} from './social-youtube.js';

const SCOPE=['account_id','account_revision','owner_ref','platform','project','config','connection','user_id','subject','target','link_receipt','run','creation_instance','source_head','source_revision','final_review_sha256','approval_scope_sha256','storage_identity','artifact_id','file_id','artifact_generation','artifact_sha256','artifact_size','mime_type','metadata_sha256','mode'];
const MODES={youtube:['private','unlisted','public'],tiktok:['draft'],instagram:['published'],facebook:['draft','published']};
const TERMINAL=new Set(['published','failed','cancelled']);
const WORK=new Set(['reserved','ready','uploading']);
const RECONCILE=new Set(['uncertain','uploading','processing','submitted','draft','inbox-delivered']);
const ERRORS=new Set(['interrupted_write','provider_unconfirmed','provider_rejected','session_expired','source_changed','consent_expired','cancelled']);
const NEXT={
 reserved:['ready','writing','cancelled','failed'],
 ready:['writing','cancelled','failed','uncertain'],
 writing:['uploading','processing','ready','uncertain','submitted','draft','inbox-delivered','published','failed'],
 uploading:['uploading','writing','processing','uncertain','submitted','published','failed'],
 processing:['processing','ready','writing','uncertain','submitted','draft','inbox-delivered','published','failed'],
 uncertain:['uncertain','uploading','submitted','draft','inbox-delivered','published','failed'],
 submitted:['submitted','published','failed','uncertain'],
 draft:['draft','published','failed','uncertain'],
 'inbox-delivered':['inbox-delivered','published','failed','uncertain']
};
const MAX=512*1024*1024;
const MAX_CONSENT=24*60*60;
const LEASE_SECONDS=120;
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>obj(x)&&Object.keys(x).sort().join(',')===[...keys].sort().join(',');
const re=(x,r)=>typeof x==='string'&&r.test(x);
const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x)&&!/^0+$/.test(x);
const sha=x=>hex(x,64);
const id=x=>re(x,/^[A-Za-z0-9_-]{1,180}$/);
const account=x=>re(x,/^[A-Za-z0-9_-]{22}$/);
const providerId=x=>re(x,/^[A-Za-z0-9_~.:-]{1,180}$/);
const integer=(x,min=1,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const need=(ok,code='social_upload_unavailable')=>{if(!ok)throw Object.assign(Error(code),{code});};
const select=(o,ks)=>Object.fromEntries(ks.map(k=>[k,o[k]]));
const digest=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
const changes=r=>r?.success===true&&r?.meta?.changes===1;

function scopeValue(x){
 need(exact(x,SCOPE)&&account(x.account_id)&&integer(x.account_revision)&&sha(x.owner_ref)&&Object.hasOwn(MODES,x.platform)&&MODES[x.platform].includes(x.mode)&&re(x.project,/^pr_[A-Za-z0-9_-]{1,180}$/)&&re(x.config,/^ac_[A-Za-z0-9_-]{1,180}$/)&&re(x.connection,/^ca_[A-Za-z0-9_-]{1,180}$/)&&x.user_id==='pidailey-upload-'+x.account_id&&id(x.subject)&&id(x.target)&&sha(x.link_receipt)&&re(x.run,/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/)&&!['constructor','prototype','__proto__'].includes(x.run)&&!x.run.startsWith('draft-')&&hex(x.creation_instance,32)&&hex(x.source_head,40)&&integer(x.source_revision)&&['final_review_sha256','approval_scope_sha256','storage_identity','artifact_id','artifact_sha256','metadata_sha256'].every(k=>sha(x[k]))&&id(x.file_id)&&id(x.artifact_generation)&&integer(x.artifact_size,1,MAX)&&x.mime_type==='video/mp4');
 need(x.platform!=='youtube'||re(x.target,/^UC[A-Za-z0-9_-]{22}$/));
 need(!['instagram','facebook'].includes(x.platform)||re(x.subject,/^\d{1,30}$/)&&re(x.target,/^\d{1,30}$/));
 return select(x,SCOPE);
}
// Stable across a provider reconnect, account recreation or metadata edit.
// Deliberately disallow implicit re-upload of the exact same run artifact to
// the same target. An intentional duplicate needs separate future review UX.
export function prepareSocialPublication(scope){
 const s=scopeValue(scope);
 const job_id=digest(['pidailey-social-dedupe-v1',s.owner_ref,s.platform,s.target,s.run,s.creation_instance,s.artifact_sha256]);
 const scope_hash=digest(['pidailey-social-scope-v1',s]);
 const consent_hash=digest(['pidailey-social-consent-v1',job_id,scope_hash,s.metadata_sha256]);
 return {job_id,scope_hash,consent_hash,scope:s};
}
function consentValue(c,p,now){
 need(exact(c,['confirmed','digest','confirmed_at','expires'])&&c.confirmed===true&&c.digest===p.consent_hash&&integer(c.confirmed_at)&&integer(c.expires)&&c.confirmed_at<=now&&c.expires>now&&c.expires-c.confirmed_at<=MAX_CONSENT,'social_upload_consent_required');
 return c;
}
const sessionValue=x=>need(sha(x),'social_upload_session_required');
const timeValue=x=>need(integer(x));
const selector=(jobId,scopeHash)=>need(sha(jobId)&&sha(scopeHash));
function authPredicate(){
 return "EXISTS (SELECT 1 FROM portal_key_accounts a JOIN portal_key_sessions s ON s.account_id=a.id JOIN portal_social_links l ON l.account_id=a.id AND l.platform=j.platform WHERE a.id=j.account_id AND a.owner_ref=j.owner_ref AND a.revision=j.account_revision AND a.status='approved' AND a.access='full' AND s.id=? AND s.expires>? AND l.owner_ref=j.owner_ref AND l.account_revision=j.account_revision AND l.callback_receipt=j.link_receipt AND l.project=j.project AND l.config=j.config AND l.connection=j.connection AND l.user_id=j.user_id AND l.subject=j.subject AND l.target=j.target AND (j.platform IN ('tiktok','instagram') OR l.email_matched=1))";
}
async function get(db,jobId,scopeHash,sessionHash,now){
 selector(jobId,scopeHash);sessionValue(sessionHash);timeValue(now);
 const row=await db.prepare('SELECT j.* FROM portal_social_upload_jobs j WHERE j.job_id=? AND j.scope_hash=? AND '+authPredicate()).bind(jobId,scopeHash,sessionHash,now).first();
 need(obj(row),'social_upload_scope_changed');
 const proof=prepareSocialPublication(select(row,SCOPE));
 need(proof.job_id===row.job_id&&proof.scope_hash===row.scope_hash&&proof.consent_hash===row.consent_hash,'social_upload_scope_changed');return row;
}
// Evidence and consent supplied by trusted server, never browser/client input.
// Live session and linked account are rechecked in the same atomic INSERT.
// If a conflicting immutable reservation already exists, it cannot be reset.
export async function reserveSocialPublication(db,{scope,consent,sessionHash,now}){
 timeValue(now);sessionValue(sessionHash);
 const p=prepareSocialPublication(scope),c=consentValue(consent,p,now),s=p.scope;
 const cols=['job_id','scope_hash',...SCOPE,'consent_hash','consent_at','consent_expires','created','updated'];
 const vals=[p.job_id,p.scope_hash,...SCOPE.map(k=>s[k]),p.consent_hash,c.confirmed_at,c.expires,now,now];
 const condition="EXISTS (SELECT 1 FROM portal_key_accounts a JOIN portal_key_sessions se ON se.account_id=a.id JOIN portal_social_links l ON l.account_id=a.id AND l.platform=? WHERE a.id=? AND a.owner_ref=? AND a.revision=? AND a.status='approved' AND a.access='full' AND se.id=? AND se.expires>? AND l.owner_ref=? AND l.account_revision=? AND l.callback_receipt=? AND l.project=? AND l.config=? AND l.connection=? AND l.user_id=? AND l.subject=? AND l.target=? AND (? IN ('tiktok','instagram') OR l.email_matched=1))";
 const r=await db.prepare('INSERT INTO portal_social_upload_jobs ('+cols.join(',')+') SELECT '+cols.map(()=>'?').join(',')+' WHERE '+condition+' ON CONFLICT DO NOTHING').bind(...vals,s.platform,s.account_id,s.owner_ref,s.account_revision,sessionHash,now,s.owner_ref,s.account_revision,s.link_receipt,s.project,s.config,s.connection,s.user_id,s.subject,s.target,s.platform).run();
 need(r?.success===true);
 const job=await get(db,p.job_id,p.scope_hash,sessionHash,now);
 return {created:changes(r),job};
}
export async function readSocialPublication(db,{jobId,scopeHash,sessionHash,now}){
 const j=await get(db,jobId,scopeHash,sessionHash,now);
 // Safe for user-facing read model. Never expose internal provider identifiers,
 // linked account, encrypted session, token hashes or private storage pointers.
 return {job_id:j.job_id,phase:j.phase,offset:j.offset,size:j.artifact_size,updated:j.updated,attention:j.phase==='uncertain'};
}
function leaseParams(x){
 need(obj(x)&&sha(x.jobId)&&sha(x.scopeHash)&&sha(x.sessionHash)&&sha(x.leaseTokenHash)&&integer(x.now),'social_upload_lease_invalid');
 return x;
}
const held=(j,x)=>j.lease_token_hash===x.leaseTokenHash&&j.lease_until>x.now&&j.lease_epoch===x.leaseEpoch&&j.version===x.expectedVersion;
const whereLease='j.job_id=? AND j.scope_hash=? AND j.lease_token_hash=? AND j.lease_epoch=? AND j.version=? AND j.lease_until>? AND '+authPredicate();
const leaseArgs=x=>[x.jobId,x.scopeHash,x.leaseTokenHash,x.leaseEpoch,x.expectedVersion,x.now,x.sessionHash,x.now];
export async function acquireSocialPublicationLease(db,input){
 const x=leaseParams(input);need(['work','reconcile'].includes(x.mode));
 // Never acquire an expired non-idempotent provider write as new work.
 // Preserve any known receipt/session for read-only reconciliation.
 const interrupted=await db.prepare("UPDATE portal_social_upload_jobs AS j SET phase='uncertain',last_error='interrupted_write',lease_token_hash=NULL,lease_mode=NULL,lease_until=0,version=version+1,updated=? WHERE j.job_id=? AND j.scope_hash=? AND j.phase='writing' AND j.lease_until<=? AND "+authPredicate()).bind(x.now,x.jobId,x.scopeHash,x.now,x.sessionHash,x.now).run();
 need(interrupted?.success===true);
 const allowed=[...(x.mode==='work'?WORK:RECONCILE)],known=x.mode==='reconcile'?" AND (j.provider_operation_id IS NOT NULL OR j.provider_media_id IS NOT NULL OR j.encrypted_session IS NOT NULL)":" AND j.consent_expires>? AND (j.phase!='uploading' OR (j.platform='youtube' AND j.encrypted_session IS NOT NULL)) AND (j.provider_operation_id IS NULL AND j.provider_media_id IS NULL OR (j.platform='instagram' AND j.phase='ready' AND j.provider_operation_id IS NOT NULL AND j.provider_media_id IS NULL))";
 const result=await db.prepare("UPDATE portal_social_upload_jobs AS j SET lease_token_hash=?,lease_mode=?,lease_until=?,lease_epoch=lease_epoch+1,version=version+1,updated=? WHERE j.job_id=? AND j.scope_hash=? AND j.lease_until<=? AND j.phase IN ("+allowed.map(()=>'?').join(',')+")"+known+" AND "+authPredicate()).bind(x.leaseTokenHash,x.mode,x.now+LEASE_SECONDS,x.now,x.jobId,x.scopeHash,x.now,...allowed,...(x.mode==='work'?[x.now]:[]),x.sessionHash,x.now).run();
 need(changes(result),'social_upload_lease_unavailable');
 const j=await get(db,x.jobId,x.scopeHash,x.sessionHash,x.now);
 need(j.lease_token_hash===x.leaseTokenHash&&j.lease_until>x.now&&j.lease_mode===x.mode,'social_upload_lease_unavailable');
 return j;
}
// Final durable fence before outbound provider action; caller independently
// revalidates current immutable source and active OAuth identity. Work consent
// must not be expired. Read-only reconciliation never grants write permission.
export async function assertSocialPublicationLease(db,input){
 const x=leaseParams(input);need(integer(x.leaseEpoch)&&integer(x.expectedVersion));
 const j=await get(db,x.jobId,x.scopeHash,x.sessionHash,x.now);
 need(held(j,x)&&(x.write===true?j.lease_mode==='work'&&j.phase==='writing'&&j.consent_expires>x.now:x.write===false),'social_upload_lease_unavailable');
 return j;
}
function keyBytes(k){need(sha(k),'social_upload_encryption_unavailable');return new Uint8Array(Buffer.from(k,'hex'))}
const enc=new TextEncoder();
function aad(j){need(sha(j?.job_id)&&sha(j?.scope_hash)&&j.platform==='youtube');return enc.encode('pidailey-social-youtube-session-v1:'+j.job_id+':'+j.scope_hash)}
// Session URLs are bearer-like secrets. Only encrypted, authenticated
// envelopes enter the DB; never return an envelope or plaintext via a route.
export async function sealSocialPublicationSession(key,j,url){
 const raw=validateYouTubeSession(url),iv=crypto.getRandomValues(new Uint8Array(12)),secret=await crypto.subtle.importKey('raw',keyBytes(key),{name:'AES-GCM'},false,['encrypt']);
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(j)},secret,enc.encode(raw));
 return 'v1.'+Buffer.from(iv).toString('base64url')+'.'+Buffer.from(cipher).toString('base64url');
}
export async function openSocialPublicationSession(key,j,envelope){
 need(typeof envelope==='string'&&/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,4960}$/.test(envelope)&&envelope.length<=5000,'social_upload_session_invalid');
 try{
  const [,iv,cipher]=envelope.split('.'),secret=await crypto.subtle.importKey('raw',keyBytes(key),{name:'AES-GCM'},false,['decrypt']);
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(iv,'base64url'),additionalData:aad(j)},secret,Buffer.from(cipher,'base64url'));
  return validateYouTubeSession(new TextDecoder('utf-8',{fatal:true}).decode(data));
 }catch{need(false,'social_upload_session_invalid')}
}
export async function checkpointSocialPublication(db,input){
 const x=leaseParams(input);need(integer(x.leaseEpoch)&&integer(x.expectedVersion)&&obj(x.patch));
 const j=await get(db,x.jobId,x.scopeHash,x.sessionHash,x.now),p=x.patch;
 need(held(j,x)&&Object.keys(p).every(k=>['phase','offset','provider_operation_id','provider_media_id','encrypted_session','last_error','release'].includes(k))&&typeof p.phase==='string'&&typeof p.release==='boolean','social_upload_checkpoint_invalid');
 need(!TERMINAL.has(j.phase)&&(NEXT[j.phase]||[]).includes(p.phase),'social_upload_phase_invalid');
 // A non-idempotent operation must be durably marked writing; read-only
 // reconciliation may record observed outcomes but cannot enter writing.
 if(p.phase==='writing'){
  need(j.lease_mode==='work'&&j.consent_expires>x.now&&!p.release&&WORK.has(j.phase),'social_upload_consent_required');
  // Only an Instagram ready container can authorize a second non-idempotent
  // operation (publish). TikTok/Facebook cannot repeat a known draft/write.
  need(j.provider_operation_id===null&&j.provider_media_id===null||j.platform==='instagram'&&j.phase==='ready'&&j.provider_operation_id!==null&&j.provider_media_id===null,'social_upload_phase_invalid');
 }
 if(j.lease_mode==='reconcile')need(RECONCILE.has(j.phase),'social_upload_phase_invalid');
 if(j.phase==='uncertain'&&p.phase==='uploading')need(j.platform==='youtube'&&j.encrypted_session!==null&&j.lease_mode==='reconcile','social_upload_phase_invalid');
 const offset=p.offset??j.offset,operation=p.provider_operation_id??j.provider_operation_id,media=p.provider_media_id??j.provider_media_id;
 let envelope=Object.hasOwn(p,'encrypted_session')?p.encrypted_session:j.encrypted_session,error=Object.hasOwn(p,'last_error')?p.last_error:j.last_error;
 need(integer(offset,j.offset,j.artifact_size)&&(operation===null||providerId(operation))&&(media===null||providerId(media))&&(j.provider_operation_id===null||operation===j.provider_operation_id)&&(j.provider_media_id===null||media===j.provider_media_id)&&(error===null||ERRORS.has(error)),'social_upload_checkpoint_invalid');
 // Provider identifiers cannot be injected into a pre-send reservation. A
 // submitted/published state must carry an actual provider result from a
 // trusted adapter; metadata or user-supplied booleans are not evidence.
 if(j.phase!=='writing'&&j.lease_mode!=='reconcile')need(operation===j.provider_operation_id&&media===j.provider_media_id,'social_upload_checkpoint_invalid');
 if(['submitted','draft','inbox-delivered','published'].includes(p.phase))need(operation!==null||media!==null,'social_upload_receipt_missing');
 if(j.phase==='writing'&&['ready','processing'].includes(p.phase))need(operation!==null||media!==null,'social_upload_receipt_missing');
 if(j.platform==='youtube'){
  // A known resumable session is immutable until finished/expired; replacing
  // it by another initiation could duplicate an accepted upload.
  if(j.encrypted_session!==null&&envelope!==null)need(envelope===j.encrypted_session,'social_upload_session_invalid');
  if(media!==null)need(re(media,/^[A-Za-z0-9_-]{11}$/),'social_upload_checkpoint_invalid');
  if(['submitted','published'].includes(p.phase))need(media!==null&&offset===j.artifact_size,'social_upload_receipt_missing');
  if(p.phase==='uploading')need(envelope!==null,'social_upload_session_invalid');
 }
 if(['instagram','facebook'].includes(j.platform))need((operation===null||re(operation,/^\d{1,30}$/))&&(media===null||re(media,/^\d{1,30}$/)),'social_upload_checkpoint_invalid');
 if(j.platform==='tiktok'&&operation!==null)need(re(operation,/^[A-Za-z0-9_~.:-]{1,64}$/),'social_upload_checkpoint_invalid');
 if(j.platform==='tiktok')need(p.phase!=='submitted'&&(p.phase!=='ready'||j.phase==='reserved')&&p.phase!=='uploading'&&(p.phase!=='published'||j.lease_mode==='reconcile'),'social_upload_phase_invalid');
 // Known Instagram container publication cannot roll back to ready/processing
 // after the write fence; loss leaves uncertain, never another publish.
 if(j.platform==='instagram'&&j.phase==='writing'&&j.provider_operation_id!==null)need(!['ready','processing'].includes(p.phase),'social_upload_phase_invalid');
 if(j.platform==='facebook'&&j.mode==='draft')need(!['submitted','published'].includes(p.phase)||j.lease_mode==='reconcile','social_upload_phase_invalid');
 if(envelope!==null){
  need(j.platform==='youtube','social_upload_session_invalid');
  if(envelope!==j.encrypted_session){
   need(j.phase==='writing'&&j.lease_mode==='work','social_upload_session_invalid');
   await openSocialPublicationSession(x.encryptionKey,j,envelope);
  }
 }
 const finished=TERMINAL.has(p.phase)||['submitted','draft','inbox-delivered'].includes(p.phase);
 if(finished)envelope=null;
 else if(j.encrypted_session!==null&&envelope===null)need(p.phase==='uncertain'&&error==='session_expired','social_upload_session_invalid');
 if(p.phase==='writing')need(!finished);
 const release=p.release||finished||p.phase==='uncertain';
 const params=[p.phase,offset,operation,media,envelope,error,release?null:j.lease_token_hash,release?null:j.lease_mode,release?0:j.lease_until,x.now,...leaseArgs(x)];
 const r=await db.prepare('UPDATE portal_social_upload_jobs AS j SET phase=?,offset=?,provider_operation_id=?,provider_media_id=?,encrypted_session=?,last_error=?,lease_token_hash=?,lease_mode=?,lease_until=?,updated=?,version=version+1 WHERE '+whereLease+(p.phase==='writing'?' AND j.consent_expires>?':'')).bind(...params,...(p.phase==='writing'?[x.now]:[])).run();
 need(changes(r),'social_upload_checkpoint_conflict');
 return get(db,x.jobId,x.scopeHash,x.sessionHash,x.now);
}
export async function releaseSocialPublicationLease(db,input){
 const x=leaseParams(input);need(integer(x.leaseEpoch)&&integer(x.expectedVersion));
 // A write with no confirmed result is ambiguous, not retryable.
 const r=await db.prepare("UPDATE portal_social_upload_jobs AS j SET phase=CASE WHEN phase='writing' THEN 'uncertain' ELSE phase END,last_error=CASE WHEN phase='writing' THEN 'interrupted_write' ELSE last_error END,lease_token_hash=NULL,lease_mode=NULL,lease_until=0,updated=?,version=version+1 WHERE "+whereLease).bind(x.now,...leaseArgs(x)).run();
 need(changes(r),'social_upload_lease_unavailable');
 return get(db,x.jobId,x.scopeHash,x.sessionHash,x.now);
}
