// Server-only attribution writer. No profile names, emails, credentials or
// account IDs enter canonical Git. Pending records are never display evidence.
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s);
const id=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(s)&&!['constructor','__proto__'].includes(s);
const portalId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{22}$/.test(s);
export const newCreationInstance=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
export const portalCreationPrincipal=auth=>({kind:'portal',accountId:auth.id,actorRef:null,revision:auth.revision,sessionHash:auth.sessionHash});
export async function consoleCreationPrincipal(actor){
 if(actor?.scope==='owner'&&actor.role==='full'&&actor.profile===null)return {kind:'console_master',accountId:null,actorRef:null};
 if(actor?.scope!=='drive'||actor.role!=='full'||typeof actor.profile!=='string'||!actor.profile||actor.profile.length>160||typeof actor.keyCreated!=='string'||!actor.keyCreated||actor.keyCreated.length>100)return null;
 // This is a private credential-generation reference to the actor already
 // resolved and rechecked by the Console gateway, never a Portal identity.
 const actorRef=await sha(JSON.stringify(['run-creator-console-drive-v1',actor.profile,actor.keyCreated]));
 return {kind:'console_drive',accountId:null,actorRef};
}
function validReceipt(r){return !!r&&id(r.pipeline)&&id(r.run)&&hex(r.instance,32)&&hex(r.baseHead,40)&&hex(r.stateDigest,64)}
export async function reserveRunCreator(db,r,p){
 if(!db||!validReceipt(r)||!p)throw Error('Creator receipt unavailable');
 let guard='1',args=[];
 if(p.kind==='portal'){
  if(!portalId(p.accountId)||p.actorRef!==null||!Number.isSafeInteger(p.revision)||p.revision<1||!hex(p.sessionHash,64))return false;
  // Same private D1 as the Portal session, exact grant checked atomically
  // with reservation. Session verifier is a SQL parameter, never stored.
  guard="EXISTS(SELECT 1 FROM portal_sessions s JOIN portal_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>unixepoch() AND a.id=? AND a.status='approved' AND a.access='full' AND a.revision=?)";
  args=[p.sessionHash,p.accountId,p.revision];
 }else if(p.kind==='console_master'){
  if(p.accountId!==null||p.actorRef!==null)return false;
 }else if(p.kind==='console_drive'){
  if(p.accountId!==null||!hex(p.actorRef,64))return false;
 }else return false;
 const row=await db.prepare("INSERT INTO portal_run_creators(pipeline,run,creation_instance,actor_kind,account_id,actor_ref,base_head,state_sha256,created) SELECT ?,?,?,?,?,?,?,?,unixepoch() WHERE "+guard+" RETURNING creation_instance").bind(r.pipeline,r.run,r.instance,p.kind,p.accountId,p.actorRef,r.baseHead,r.stateDigest,...args).first();
 return row?.creation_instance===r.instance;
}
export async function finalizeRunCreator(db,r,commit){
 // The caller must have verified exact Git CAS response, parent and full
 // immutable creation blob. Never finalize from a later matching payload.
 if(!db||!validReceipt(r)||!hex(commit,40)||commit===r.baseHead)throw Error('Invalid creator receipt');
 const row=await db.prepare("UPDATE portal_run_creators SET status='verified',creation_commit=?,verified=unixepoch() WHERE pipeline=? AND run=? AND creation_instance=? AND base_head=? AND state_sha256=? AND status='pending' RETURNING creation_instance").bind(commit,r.pipeline,r.run,r.instance,r.baseHead,r.stateDigest).first();
 return row?.creation_instance===r.instance;
}
