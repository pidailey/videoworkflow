// Read-only projection verifier for native manual v5 assignments. Never grants execution.
const configured=new Set(['Gemini','ChatGPT','Claude','Muse/Subhajit']);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
export const manualV5=state=>Number(state?.version)>=5;
export function manualAssignment(state,id){
 if(!manualV5(state)||typeof id!=='string'||!Object.hasOwn(state.manual_assignments||{},id))return null;
 const a=state.manual_assignments[id];
 if(!a||!configured.has(a.agent)||!/^[a-f0-9]{40}$/.test(a.source_head||'')||!rev(a.source_revision)||!rev(a.selection_revision)||!['input_digest','capability_digest','receipt_sha256','owner_quote_sha256'].every(k=>digest(a[k]))||!rev(a.iat)||!rev(a.exp)||a.exp<=a.iat||typeof a.at!=='string'||!Number.isFinite(Date.parse(a.at))||!Array.isArray(state.assignment_log))return null;
 const log=state.assignment_log.findLast(x=>x?.step===id);
 if(!log||log.policy!=='manual-v5'||log.to!==a.agent||log.source_revision!==a.source_revision||log.receipt_sha256!==a.receipt_sha256||log.at!==a.at)return null;
 return a;
}
export function manualReady(state,id,now=Math.floor(Date.now()/1000)){const a=manualAssignment(state,id);return !!a&&a.iat<=now&&a.exp>now}
