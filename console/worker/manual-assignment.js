// Read-only projection verifier for native manual assignments. Never grants execution.
import {publicDigest,supportedWorkflow,assignmentAgentAllowed} from './creative-projection.js';
const configured=new Set(['Gemini','ChatGPT','Claude','Muse','Muse/Subhajit']);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const fields=['agent','source_head','source_revision','selection_revision','input_digest','capability_digest','receipt_sha256','owner_quote_sha256','iat','exp','at'];
const manualFields=[...fields.filter(k=>k!=='capability_digest'),'mode'];
const exact=(a,keys)=>a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).length===keys.length&&keys.every(k=>Object.hasOwn(a,k));
export const displayAgent=a=>a==='Muse/Subhajit'?'Muse':a;
export const externalAssignment=a=>a?.mode==='manual_external';
export const currentWorkflow=state=>supportedWorkflow(state);
export function manualAssignment(state,id){
 if(!currentWorkflow(state)||typeof id!=='string'||!Object.hasOwn(state.manual_assignments||{},id))return null;
 const a=state.manual_assignments[id];
 const external=externalAssignment(a),digests=['input_digest','receipt_sha256','owner_quote_sha256',...(external?[]:['capability_digest'])];
 if(!exact(a,external?manualFields:fields)||!configured.has(a.agent)||state.version>=7&&!assignmentAgentAllowed(state.version,id,state.route,a.agent,external)||!/^[a-f0-9]{40}$/.test(a.source_head||'')||!rev(a.source_revision)||a.source_revision<1||!rev(a.selection_revision)||a.selection_revision<1||!digests.every(k=>digest(a[k]))||!rev(a.iat)||!rev(a.exp)||a.exp<=a.iat||a.exp-a.iat>300||typeof a.at!=='string'||!Number.isFinite(Date.parse(a.at))||!Array.isArray(state.assignment_log))return null;
 const confirmation='Full Access confirmed manual handoff of '+id+' to '+a.agent+' at revision '+a.source_revision;
 if(external&&(a.source_revision>=state.revision||publicDigest(confirmation)!==a.owner_quote_sha256))return null;
 const log=state.assignment_log.findLast(x=>x?.step===id);
 if(!log||log.policy!==(external?'manual-external-v5':'manual-v5')||log.to!==a.agent||log.source_revision!==a.source_revision||log.receipt_sha256!==a.receipt_sha256||log.at!==a.at||(external&&Object.hasOwn(log,'quote')&&log.quote!==confirmation))return null;
 return a;
}
export function manualReady(state,id,now=Math.floor(Date.now()/1000)){const a=manualAssignment(state,id);return !!a&&(externalAssignment(a)||a.iat<=now&&a.exp>now)}
