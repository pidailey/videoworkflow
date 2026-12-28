// Pinned canonical workflow, immutable private draft metadata only.
export const BLUEPRINT_GRAPH_VERSION=6;
export const BLUEPRINT_GRAPH_BLOB="4d53c04926447e7e84a0da8880c674940f738615";
const graph={"short":[{"step_id":"01-reference","deps":[],"gate":null},{"step_id":"02-research","deps":["01-reference"],"gate":null},{"step_id":"03-hooks","deps":["02-research"],"gate":"topic"},{"step_id":"04-script","deps":["03-hooks"],"gate":null},{"step_id":"05-critic","deps":["04-script"],"gate":null},{"step_id":"06-art","deps":["05-critic","01-reference"],"gate":"storyline"},{"step_id":"07-voice","deps":["06-art"],"gate":"storyline"},{"step_id":"08-motion","deps":["07-voice"],"gate":null},{"step_id":"09-render-qa","deps":["08-motion"],"gate":"render"},{"step_id":"10-package","deps":["09-render-qa"],"gate":"storyline"},{"step_id":"11-quality-check","deps":["10-package"],"gate":null},{"step_id":"12-upload","deps":["11-quality-check"],"gate":"final"}],"clip":[{"step_id":"01-reference","deps":[],"gate":null},{"step_id":"02-research","deps":["01-reference"],"gate":null},{"step_id":"04-script","deps":["02-research"],"gate":"topic"},{"step_id":"09-render-qa","deps":["04-script"],"gate":null},{"step_id":"10-package","deps":["09-render-qa"],"gate":"storyline"},{"step_id":"11-quality-check","deps":["10-package"],"gate":null},{"step_id":"12-upload","deps":["11-quality-check"],"gate":"final"}],"video":[{"step_id":"01-reference","deps":[],"gate":null},{"step_id":"02-research","deps":["01-reference"],"gate":null},{"step_id":"03-hooks","deps":["02-research"],"gate":"topic"},{"step_id":"04-script","deps":["03-hooks"],"gate":null},{"step_id":"05-critic","deps":["04-script"],"gate":null},{"step_id":"06-art","deps":["05-critic","01-reference"],"gate":"storyline"},{"step_id":"07-voice","deps":["06-art"],"gate":"storyline"},{"step_id":"08-motion","deps":["07-voice"],"gate":null},{"step_id":"09-render-qa","deps":["08-motion"],"gate":"render"},{"step_id":"10-package","deps":["09-render-qa"],"gate":"storyline"},{"step_id":"11-quality-check","deps":["10-package"],"gate":null},{"step_id":"12-upload","deps":["11-quality-check"],"gate":"final"}]};
// Set the trusted deployment binding to the exact Git commit whose workflow.json
// has BLUEPRINT_GRAPH_BLOB. Retain this pin across subsequent deployments.
export function blueprintGraph(format){return graph[format]?.map(s=>({...s,deps:[...s.deps]}))||null}
const roster=["ChatGPT","Claude","Gemini","Muse/Subhajit"];
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');
export function validBlueprintHead(head){return /^[a-f0-9]{40}$/.test(head||'')&&!/^0+$/.test(head)}
export async function buildBlueprint(format,head,t,{sourceHead}={}){
 if(typeof format!=='string'||!Object.hasOwn(graph,format)||!Number.isSafeInteger(t)||t<0||head!==sourceHead||!validBlueprintHead(sourceHead))throw Error('invalid blueprint');
 const steps=await Promise.all(graph[format].map(async s=>({
  step_id:s.step_id,agent:null,canonical_agent:null,selection_revision:null,selection_authorized:false,
  state:'pending',deps:[...s.deps],gate_state:s.gate?'pending':'not_required',evidence_verified:false,ready:false,
  blocked_reason:'unassigned',input_digest:await hash(JSON.stringify([BLUEPRINT_GRAPH_VERSION,BLUEPRINT_GRAPH_BLOB,format,s.step_id,s.deps,s.gate]))
 })));
 const state_digest=await hash(JSON.stringify([sourceHead,BLUEPRINT_GRAPH_BLOB,BLUEPRINT_GRAPH_VERSION,format,steps]));
 return {run_id:'draft-current-'+format,head,revision:0,state_digest,observed_at:t,agents:roster.map(agent_id=>({agent_id,availability:'unknown'})),steps};
}
