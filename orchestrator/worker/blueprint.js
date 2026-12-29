// Pinned canonical workflow, immutable private draft metadata only.
export const BLUEPRINT_GRAPH_VERSION=6;
export const SHORT_BLUEPRINT_GRAPH_BLOB="234b1f106e7b2cc684b056e244c1e7514408bb62";
export const BLUEPRINT_GRAPH_BLOB="fed01adf7979c9cbed2a424da63cc12fe67fec3a";
const graph={"short":[{"step_id":"01-reference","deps":[],"gate":null},{"step_id":"02-research","deps":["01-reference"],"gate":null},{"step_id":"03-hooks","deps":["02-research"],"gate":"topic"},{"step_id":"04-script","deps":["03-hooks"],"gate":null},{"step_id":"05-critic","deps":["04-script"],"gate":null},{"step_id":"06-art","deps":["05-critic","01-reference"],"gate":"storyline"},{"step_id":"07-voice","deps":["06-art"],"gate":"storyline"},{"step_id":"08-motion","deps":["07-voice"],"gate":null},{"step_id":"09-render-qa","deps":["08-motion"],"gate":"render"},{"step_id":"10-package","deps":["09-render-qa"],"gate":"storyline"},{"step_id":"11-quality-check","deps":["10-package"],"gate":null},{"step_id":"12-upload","deps":["11-quality-check"],"gate":"final"}],"clip":[{"step_id":"01-reference","deps":[],"gate":null},{"step_id":"02-research","deps":["01-reference"],"gate":null},{"step_id":"04-script","deps":["02-research"],"gate":"topic"},{"step_id":"09-render-qa","deps":["04-script"],"gate":null},{"step_id":"10-package","deps":["09-render-qa"],"gate":"storyline"},{"step_id":"11-quality-check","deps":["10-package"],"gate":null},{"step_id":"12-upload","deps":["11-quality-check"],"gate":"final"}],"video":[{"step_id":"01-reference","deps":[],"gate":null},{"step_id":"02-research","deps":["01-reference"],"gate":null},{"step_id":"03-hooks","deps":["02-research"],"gate":"topic"},{"step_id":"04-script","deps":["03-hooks"],"gate":null},{"step_id":"05-critic","deps":["04-script"],"gate":null},{"step_id":"06-art","deps":["05-critic","01-reference"],"gate":"storyline"},{"step_id":"07-voice","deps":["06-art"],"gate":"storyline"},{"step_id":"08-motion","deps":["07-voice"],"gate":null},{"step_id":"09-render-qa","deps":["08-motion"],"gate":"render"},{"step_id":"10-package","deps":["09-render-qa"],"gate":"storyline"},{"step_id":"11-quality-check","deps":["10-package"],"gate":null},{"step_id":"12-upload","deps":["11-quality-check"],"gate":"final"}]};
// Set the trusted deployment binding to the exact Git commit whose workflow.json
// has BLUEPRINT_GRAPH_BLOB. Retain this pin across subsequent deployments.
const shortCycle=[{step_id:'01-reference',deps:[],gate:null,agent:'ChatGPT'},{step_id:'02-voiceover',deps:['01-reference'],gate:'storyline',agent:'Gemini'},{step_id:'03-production',deps:['02-voiceover'],gate:'render',agent:'ChatGPT'},{step_id:'04-upload',deps:['03-production'],gate:'final',agent:'Claude'}];
export const shortAgent=id=>shortCycle.find(x=>x.step_id===id)?.agent??null;
export function blueprintGraph(format,version=6){const rows=version===7&&format==='short'?shortCycle:version===6?graph[format]:null;return rows?.map(({step_id,deps,gate})=>({step_id,deps:[...deps],gate}))||null}
const roster=["ChatGPT","Claude","Gemini","Muse"];
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');
export function validBlueprintHead(head){return /^[a-f0-9]{40}$/.test(head||'')&&!/^0+$/.test(head)}
export async function buildBlueprint(format,head,t,{sourceHead}={}){
 const shortV7=format==='short-v7',version=shortV7?7:BLUEPRINT_GRAPH_VERSION,blob=shortV7?SHORT_BLUEPRINT_GRAPH_BLOB:BLUEPRINT_GRAPH_BLOB,rows=shortV7?blueprintGraph('short',7):graph[format];
 if(typeof format!=='string'||!rows||!blob||!Number.isSafeInteger(t)||t<0||head!==sourceHead||!validBlueprintHead(sourceHead))throw Error('invalid blueprint');
 const steps=await Promise.all(rows.map(async s=>({
  step_id:s.step_id,agent:null,canonical_agent:null,selection_revision:null,selection_authorized:false,
  state:'pending',deps:[...s.deps],gate_state:s.gate?'pending':'not_required',evidence_verified:false,ready:false,
  blocked_reason:'unassigned',input_digest:await hash(JSON.stringify([version,blob,format,s.step_id,s.deps,s.gate]))
 })));
 const state_digest=await hash(JSON.stringify([sourceHead,blob,version,format,steps]));
 return {run_id:'draft-current-'+format,head,revision:0,state_digest,observed_at:t,agents:roster.map(agent_id=>({agent_id,availability:'unknown'})),steps};
}
