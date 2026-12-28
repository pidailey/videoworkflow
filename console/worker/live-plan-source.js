// Read-only exact saved canonical display source. Never requests a sync, probes
// a provider, grants a native assignment, or exports private report content.
import {projectRunCreative} from './creative-projection.js';
import {statusFor} from './studio.js';
import {manualAssignment,manualReady} from './manual-assignment.js';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const head=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const validRev=v=>Number.isSafeInteger(v)&&v>=1;
const known=new Set(['Gemini','ChatGPT','Claude','Muse/Subhajit']);
const states=new Set(['pending','claimed','blocked','done','skipped','failed','cancelled']);
export const DISPLAY_MAX_AGE=70*60;
export async function readLivePlanSource(db,run,now=Math.floor(Date.now()/1000)){
 if(!id(run)||/^draft-(short|video|clip)$/.test(run))return null;
 if(!db?.batch)return null; // legacy private orchestrator plan path
 const out=await db.batch([
  db.prepare("SELECT payload FROM workspace WHERE id='workflow' AND length(payload)<=500000"),
  db.prepare("SELECT payload FROM workspace WHERE id='github_observation' AND length(payload)<=500000"),
  db.prepare("SELECT generation,active FROM run_lifecycle WHERE run=?").bind(run),
  db.prepare("SELECT payload FROM workspace WHERE id='github_action_observation'"),
  db.prepare("SELECT id FROM sync_inbox WHERE status='processing' LIMIT 1")
 ]);
 const w=JSON.parse(out[0]?.results?.[0]?.payload||'null'),raw=Array.isArray(w?.runs)&&w.runs.find(x=>x?.run===run);
 if(!raw)throw Error('Canonical run unavailable');
 if(raw.version!==5)return null;
 const o=JSON.parse(out[1]?.results?.[0]?.payload||'null'),life=out[2]?.results?.[0],stamp=Date.parse(o?.observedAt||'');
 const action=JSON.parse(out[3]?.results?.[0]?.payload||'null'),processing=!!out[4]?.results?.length;
 // Exact full observed run/revision set, authoritative life generation and
 // validated native v5 projection. No stale coordinator enrichment accepted.
 if(!head(o?.sha)||!['native','webhook','coordinator','action'].includes(o.source)||!Number.isFinite(stamp)||stamp>(now+5)*1000||!validRev(raw.revision)||!Array.isArray(o.runs)||o.runs.length!==w.runs.length||new Set(o.runs.map(x=>x?.run)).size!==o.runs.length||new Set(w.runs.map(x=>x?.run)).size!==w.runs.length||!w.runs.every(x=>o.runs.some(y=>y?.run===x?.run&&y.revision===x.revision))||o.source==='action'&&(!action||action.head!==o.sha||action.observedAt!==o.observedAt)||processing||life?.active!==1||!validRev(life.generation)||(w.eventEpochs?.[run]||1)!==life.generation)throw Error('Unverified canonical plan source');
 const r=projectRunCreative(raw),view=statusFor(r);
 const steps=view.steps.map(s=>{
  if(!states.has(s.state)||typeof s.id!=='string'||!/^\d\d-[a-z0-9-]{1,40}$/.test(s.id)||!Array.isArray(s.deps))throw Error('Invalid canonical step');
  const record=manualAssignment(r,s.id),canonical_agent=known.has(record?.agent)?record.agent:null;
  // A record is informational. A display plan never issues or refreshes proof.
  return {step_id:s.id,state:s.state,canonical_agent,effective_agent:canonical_agent&&record?.mode!=='manual_external'&&manualReady(r,s.id,now)?canonical_agent:null,deps:[...s.deps]};
 });
 // The actual v5 graph comes from the same statusFor used by the Console.
 return {run_id:run,source_head:o.sha,source_revision:r.revision,generation:life.generation,observed_at:stamp,steps};
}
export function sameLiveSource(a,b){
 // Ignore changes in observation time or expiry-derived effective display:
 // single run revision, generation, canonical content and exact head are fenced.
 if(!a||!b)return a===b;
 const fence=x=>({run_id:x.run_id,source_head:x.source_head,source_revision:x.source_revision,generation:x.generation,steps:x.steps.map(({effective_agent,...s})=>s)});
 return JSON.stringify(fence(a))===JSON.stringify(fence(b));
}
