// Private scheduled cross-D1 cleanup only. An event is inserted by terminal
// verified rotation/revocation, never inferred from a missing/stale roster.
const eligible="NOT EXISTS(SELECT 1 FROM drive_access_keys k WHERE k.email=q.email AND k.folder_id=q.folder_id AND k.created=q.key_created)";
const rotationProof="(q.source='revocation' OR EXISTS(SELECT 1 FROM drive_key_rotations r WHERE r.id=q.receipt_id AND r.profile=q.profile AND r.email=q.email AND r.folder_id=q.folder_id AND r.key_created=q.key_created AND r.next_created=q.replacement_created AND r.status='completed'))";
const select="SELECT q.source,q.receipt_id,q.profile,q.email,q.folder_id,q.key_created,q.replacement_created FROM workflow_retired_generations q WHERE "+eligible+" AND "+rotationProof;
const ownerRef=async q=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['workflow-run-creator-v1',q.folder_id,q.email])))),b=>b.toString(16).padStart(2,'0')).join('');
const safe=q=>q&&['rotation','revocation'].includes(q.source)&&typeof q.receipt_id==='string'&&q.receipt_id.length<=160&&typeof q.profile==='string'&&q.profile.length<=160&&typeof q.email==='string'&&q.email===q.email.toLowerCase()&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.email)&&/^[A-Za-z0-9_-]{1,160}$/.test(q.folder_id)&&typeof q.key_created==='string'&&q.key_created.length>0&&q.key_created.length<=100;
const sessionWhere="s.key_created=? AND s.account_id IN (SELECT a.id FROM portal_key_accounts a WHERE a.owner_ref=? AND a.email=?)";
const temporaryWhere="key_created=? AND owner_ref=? AND email=?";
// Cut each table by exact retired generation and stable server-derived owner.
// A successful event acknowledgement asserts no remaining matching rows. If
// either DB is temporarily unavailable, leave the queue entry for later retry.
export async function pruneRetiredWorkflowGenerations(db,workflow){
 if(!db||!workflow)return 0;
 let rows;
 try{rows=(await db.prepare(select+" ORDER BY q.recorded,q.source,q.receipt_id LIMIT 20").all()).results}catch{return 0}
 if(!Array.isArray(rows))return 0;
 let retired=0;
 for(const q of rows){
  if(!safe(q))continue;
  const args=[q.source,q.receipt_id];
  try{
   // Re-read the exact authoritative event and guard directly before the
   // cross-D1 batch. Reconnected aliases don't change the registered root ID.
   const current=await db.prepare(select+" AND q.source=? AND q.receipt_id=?").bind(...args).first();
   if(!current||JSON.stringify(current)!==JSON.stringify(q))continue;
   const key=[q.key_created,await ownerRef(q),q.email];
   const result=await workflow.batch([
    workflow.prepare("DELETE FROM portal_key_sessions WHERE id IN (SELECT s.id FROM portal_key_sessions s WHERE "+sessionWhere+" LIMIT 500)").bind(...key),
    workflow.prepare("DELETE FROM portal_key_resolutions WHERE id IN (SELECT id FROM portal_key_resolutions WHERE "+temporaryWhere+" LIMIT 500)").bind(...key),
    workflow.prepare("DELETE FROM portal_key_challenges WHERE id IN (SELECT id FROM portal_key_challenges WHERE "+temporaryWhere+" LIMIT 500)").bind(...key)
   ]);
   if(!Array.isArray(result)||result.length!==3||result.some(r=>r?.success!==true))continue;
   const left=await workflow.prepare("SELECT (EXISTS(SELECT 1 FROM portal_key_sessions s WHERE "+sessionWhere+") OR EXISTS(SELECT 1 FROM portal_key_resolutions WHERE "+temporaryWhere+") OR EXISTS(SELECT 1 FROM portal_key_challenges WHERE "+temporaryWhere+")) AS remaining").bind(...key,...key,...key).first();
   if(left?.remaining!==0)continue;
   // Never remove receipt/queue on a transient kill or old-generation
   // registration still being active. The source audit survives completion.
   const removed=await db.prepare("DELETE FROM workflow_retired_generations WHERE (source,receipt_id) IN (SELECT q.source,q.receipt_id FROM workflow_retired_generations q WHERE "+eligible+" AND "+rotationProof+" AND q.source=? AND q.receipt_id=?)").bind(...args).run();
   if(removed?.success===true&&removed.meta?.changes===1)retired++;
  }catch{/* no raw credentials, identities, or provider errors in logs */}
 }
 return retired;
}
