// Read-only exact saved canonical display source. Never requests a sync, probes
// a provider, grants a native assignment, or exports private report content.
import {projectRunCreative,supportedWorkflow} from './creative-projection.js';
import {statusFor} from './studio.js';
import {manualAssignment,manualReady} from './manual-assignment.js';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const head=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const validRev=v=>Number.isSafeInteger(v)&&v>=1;
const known=new Set(['Gemini','ChatGPT','Claude','Muse','Muse/Subhajit']);
const states=new Set(['pending','claimed','blocked','done','skipped','failed','cancelled']);
export async function readLivePlanSource(db,run,now=Math.floor(Date.now()/1000)){
 if(!id(run)||run.startsWith('draft-'))return null;
 if(!db?.batch)throw Error('Canonical source unavailable');
 // One atomic, scoped SQLite observation. Transfer only the compact complete
 // ID/revision set and the selected run, so unrelated QA/analytics never cross the
 // database binding just to review one assignment. No auth/source caching.
 const row=await db.prepare(`WITH
   w AS (SELECT payload FROM workspace WHERE id='workflow' AND length(payload)<=500000 AND json_valid(payload)),
   o AS (SELECT payload FROM workspace WHERE id='github_observation' AND length(payload)<=500000 AND json_valid(payload)),
   wr AS (SELECT j.value AS value FROM w,json_each(w.payload,'$.runs') j WHERE json_type(w.payload,'$.runs')='array')
 SELECT
   (SELECT value FROM wr WHERE json_extract(value,'$.run')=? LIMIT 1) AS raw,
   (SELECT j.value FROM w,json_each(w.payload,'$.eventEpochs') j WHERE j.key=? LIMIT 1) AS epoch,
   (SELECT json_extract(payload,'$.sha') FROM o) AS sha,
   (SELECT json_extract(payload,'$.observedAt') FROM o) AS observedAt,
   (SELECT json_extract(payload,'$.source') FROM o) AS source,
   (SELECT CASE WHEN json_type(payload,'$.runs')='array' THEN
     (SELECT json_group_array(json_object('run',json_extract(value,'$.run'),'revision',json_extract(value,'$.revision'))) FROM wr)
     ELSE NULL END FROM w) AS workflowRuns,
   (SELECT CASE WHEN json_type(payload,'$.runs')='array' THEN json_extract(payload,'$.runs') ELSE NULL END FROM o) AS observedRuns,
   (SELECT generation FROM run_lifecycle WHERE run=?) AS generation,
   (SELECT active FROM run_lifecycle WHERE run=?) AS active,
   (SELECT json_extract(payload,'$.head') FROM workspace WHERE id='github_action_observation' AND json_valid(payload)) AS actionHead,
   (SELECT json_extract(payload,'$.observedAt') FROM workspace WHERE id='github_action_observation' AND json_valid(payload)) AS actionAt,
   EXISTS(SELECT 1 FROM sync_inbox WHERE status='processing') AS processing`).bind(run,run,run,run).first();
 const raw=JSON.parse(row?.raw||'null');
 if(!raw)throw Error('Canonical run unavailable');
 if(!supportedWorkflow(raw))throw Error('Unsupported canonical run');
 const stamp=Date.parse(row.observedAt||''),runs=JSON.parse(row.workflowRuns||'null'),observed=JSON.parse(row.observedRuns||'null');
 // Exact full run/revision set, the signed action marker and active
 // lifecycle must agree. A concurrent sync cannot expose a mixed snapshot.
 if(!head(row.sha)||!['native','webhook','coordinator','action'].includes(row.source)||!Number.isFinite(stamp)||stamp>(now+5)*1000||!validRev(raw.revision)||!Array.isArray(runs)||!Array.isArray(observed)||runs.length!==observed.length||new Set(runs.map(x=>x?.run)).size!==runs.length||new Set(observed.map(x=>x?.run)).size!==observed.length||!runs.every(x=>observed.some(y=>y?.run===x?.run&&y.revision===x.revision))||row.source==='action'&&(row.actionHead!==row.sha||row.actionAt!==row.observedAt)||row.processing||row.active!==1||!validRev(row.generation)||(row.epoch||1)!==row.generation)throw Error('Unverified canonical plan source');
 const r=projectRunCreative(raw),view=statusFor(r);
 const steps=view.steps.map(s=>{
  if(!states.has(r.steps?.[s.id]?.state)||typeof s.id!=='string'||!/^\d\d-[a-z0-9-]{1,40}$/.test(s.id)||!Array.isArray(s.deps))throw Error('Invalid canonical step');
  const record=manualAssignment(r,s.id),canonical_agent=known.has(record?.agent)?record.agent:null;
  // A record is informational. A display plan never issues or refreshes proof.
  return {step_id:s.id,state:r.steps[s.id].state,canonical_agent,effective_agent:canonical_agent&&record?.mode!=='manual_external'&&manualReady(r,s.id,now)?canonical_agent:null,deps:[...s.deps]};
 });
 // The canonical graph comes from the same statusFor used by the Console.
 return {run_id:run,workflow_version:r.version,...(r.version===8?{workflow_route:r.route}:{}),source_head:row.sha,source_revision:r.revision,generation:row.generation,observed_at:stamp,steps};
}
export function sameLiveSource(a,b){
 // Ignore changes in observation time or expiry-derived effective display:
 // single run revision, generation, canonical content and exact head are fenced.
 if(!a||!b)return a===b;
 const fence=x=>({run_id:x.run_id,workflow_version:x.workflow_version,...(x.workflow_version===8?{workflow_route:x.workflow_route}:{}),source_head:x.source_head,source_revision:x.source_revision,generation:x.generation,steps:x.steps.map(({effective_agent,...s})=>s)});
 return JSON.stringify(fence(a))===JSON.stringify(fence(b));
}
