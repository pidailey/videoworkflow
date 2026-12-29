// Named private RPC only: broker supplies its verified agent actor's account
// scope, never client folder IDs. No public browser route or provider executor.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {readLivePlanSource} from './live-plan-source.js';
import {verifiedNativeArtifactSource} from './run-lifecycle.js';
import {workflowEmailGrant} from './workflow-key-auth.js';
const sha=(n,x)=>typeof x==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(x);
const run=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(x)&&!x.startsWith('draft-')&&!['constructor','__proto__','prototype'].includes(x);
const layoutKeys=['thumbnails','captions','packages','videos','temporary','manifest'];
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const fail=()=>{throw Error('Artifact run unavailable')};
const exact=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===fields;

async function authorizedAccount(env,aid,grant=workflowEmailGrant){
 const portal=/^portal-([A-Za-z0-9_-]{22})$/.exec(aid);
 if(portal){
  // Recheck current registered membership and effective Full access. No
  // session token is transported: the private orchestration binding already
  // verified a short-lived signed agent token and active assigned lease.
  const p=await env.WORKFLOW_DB.prepare("SELECT id,drive_profile,email,owner_ref,revision FROM portal_key_accounts WHERE id=? AND status='approved' AND access='full'").bind(portal[1]).first();
  if(!p||p.id!==portal[1]||typeof p.email!=='string'||!sha(64,p.owner_ref)||!Number.isSafeInteger(p.revision))return null;
  const g=await grant(env,p.email);
  if(!g||g.profile!==p.drive_profile||g.ownerRef!==p.owner_ref||g.access!=='full')return null;
  return {principal:aid,revision:p.revision,ownerRef:g.ownerRef,generation:g.keyCreated};
 }
 if(!/^console-drive-[a-f0-9]{64}$/.test(aid))return null; // master has no registered account identity
 const rows=(await env.DB.prepare("SELECT k.profile,k.email,k.created FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email JOIN monitor_permissions m ON m.profile=k.profile AND m.email=k.email AND m.mode='full' ORDER BY k.profile LIMIT 13").all()).results;
 if(!Array.isArray(rows)||rows.length>12)return null;
 const matches=[];for(const p of rows)if(typeof p.profile==='string'&&typeof p.email==='string'&&aid==='console-drive-'+await hash(p.profile+'\0'+p.email))matches.push(p);
 if(matches.length!==1)return null;
 const p=matches[0],g=await grant(env,p.email);
 if(!g||g.profile!==p.profile||g.keyCreated!==p.created||g.access!=='full'||!sha(64,g.ownerRef))return null;
 return {principal:aid,ownerRef:g.ownerRef,generation:g.keyCreated};
}

// Cache only verified immutable content identity, never account grants, raw
// reports, provider IDs, current head, or storage ACL. Dynamic source/account/
// tombstone/active storage are always independently checked before returning.
const proofs=new Map();
async function immutableProof(env,q,verify){
 const k=JSON.stringify([q.run,q.source_head,q.source_revision]);
 let p=proofs.get(k);
 if(!p){p=await verify(env,q.run,q.source_head,q.source_revision);if(!p||!sha(32,p.creation_instance)||!sha(64,p.creator_id)||!sha(40,p.creation_commit)||!sha(64,p.state_sha256))fail();proofs.set(k,p);if(proofs.size>32)proofs.delete(proofs.keys().next().value)}
 return p;
}
async function activeStorage(env,q,p){
 const owned=await env.WORKFLOW_DB.prepare("SELECT creation_commit,state_sha256,creator_id FROM run_ownership WHERE pipeline='video' AND run=? AND creation_instance=? AND status='verified' AND NOT EXISTS(SELECT 1 FROM run_ownership_deletions d WHERE d.pipeline='video' AND d.run=run_ownership.run AND d.creation_instance=run_ownership.creation_instance)").bind(q.run,p.creation_instance).first();
 if(owned?.creator_id!==p.creator_id||owned.creation_commit!==p.creation_commit||owned.state_sha256!==p.state_sha256)fail();
 const r=await env.DB.prepare("SELECT folder_id,layout_json,storage_identity FROM server_run_drive WHERE pipeline='video' AND run=? AND creation_instance=? AND creator_id=? AND source_head=? AND status='active'").bind(q.run,p.creation_instance,p.creator_id,p.creation_commit).first();
 if(!id(r?.folder_id)||!sha(64,r.storage_identity)||typeof r.layout_json!=='string'||r.layout_json.length>2048)fail();
 let layout;try{layout=JSON.parse(r.layout_json)}catch{fail()}
 if(!exact(layout,[...layoutKeys].sort().join(','))||layoutKeys.some(k=>!id(layout[k])||layout[k]===r.folder_id)||new Set(layoutKeys.map(k=>layout[k])).size!==layoutKeys.length)fail();
 return {folder_id:r.folder_id,layout:Object.fromEntries(layoutKeys.map(k=>[k,layout[k]])),storage_identity:r.storage_identity};
}
function validCurrent(src,q,now){return src?.run_id===q.run&&src.source_head===q.source_head&&src.source_revision===q.source_revision&&Number.isFinite(src.observed_at)&&src.observed_at<=now+5000&&src.observed_at>=now-300000}
export async function resolveArtifactRun(env,q,{source=readLivePlanSource,verify=verifiedNativeArtifactSource,grant=workflowEmailGrant,time=()=>Date.now()}={}){
 if(env.SERVER_ARTIFACT_RESOLVER_ENABLED!=='1'||!env.DB||!env.WORKFLOW_DB||!exact(q,'account_id,pipeline,run,source_head,source_revision')||q.pipeline!=='video'||!run(q.run)||!sha(40,q.source_head)||!Number.isSafeInteger(q.source_revision)||q.source_revision<1||typeof q.account_id!=='string')fail();
 const a=await authorizedAccount(env,q.account_id,grant);if(!a)fail();
 const s=await source(env.DB,q.run,Math.floor(time()/1000));if(!validCurrent(s,q,time()))fail();
 const p=await immutableProof(env,q,verify),storage=await activeStorage(env,q,p);
 // Account/registered roles, current active source, lifecycle receipt and
 // storage are rechecked after any immutable Git I/O. Shared Full account can
 // transfer assigned stage output without becoming owner/deletion authority.
 const aa=await authorizedAccount(env,q.account_id,grant),ss=await source(env.DB,q.run,Math.floor(time()/1000)),again=await activeStorage(env,q,p);
 if(JSON.stringify(a)!==JSON.stringify(aa)||!validCurrent(ss,q,time())||s.generation!==ss.generation||JSON.stringify(storage)!==JSON.stringify(again))fail();
 return {...q,active:true,creation_instance:p.creation_instance,creator_id:p.creator_id,...storage};
}
export class ArtifactRunResolver extends WorkerEntrypoint {
 async resolveArtifactRun(q){return resolveArtifactRun(this.env,q)}
 // Current canonical plans contain render/final approval, not explicit
 // per-output public-share approval. Do not reinterpret those approvals
 // or an agent's flag as permission to share source assets with anyone.
 async authorizeArtifactShare(_q){return false}
}
