// Generated from pinned canonical workflow.json v4; mirrors Run.use for new creative
// short/video and active clip graph. Immutable draft metadata only; no live evidence.
export const BLUEPRINT_SOURCE_HEAD="f59e792a28c28fc76d7bdb40e415764ef5ec3251";
export const BLUEPRINT_GRAPH_BLOB="a48a4fbcaec5cc854422971a9f955be541fa9560";
export const BLUEPRINT_GRAPH_VERSION=4;
const graph={"short":[{"step_id":"01-research","deps":["05-reference"],"gate":null},{"step_id":"02-hooks","deps":["01-research"],"gate":"topic"},{"step_id":"03-script","deps":["02-hooks"],"gate":null},{"step_id":"04-critic","deps":["03-script"],"gate":null},{"step_id":"05-reference","deps":[],"gate":null},{"step_id":"06-art","deps":["04-critic","05-reference"],"gate":"storyline"},{"step_id":"07-voice","deps":["06-art"],"gate":"storyline"},{"step_id":"08-motion","deps":["07-voice"],"gate":null},{"step_id":"09-render-qa","deps":["08-motion"],"gate":"render"},{"step_id":"10-package","deps":["09-render-qa"],"gate":"storyline"},{"step_id":"11-quality-check","deps":["10-package"],"gate":null},{"step_id":"12-upload","deps":["11-quality-check"],"gate":"final"}],"video":[{"step_id":"01-research","deps":["05-reference"],"gate":null},{"step_id":"02-hooks","deps":["01-research"],"gate":"topic"},{"step_id":"03-script","deps":["02-hooks"],"gate":null},{"step_id":"04-critic","deps":["03-script"],"gate":null},{"step_id":"05-reference","deps":[],"gate":null},{"step_id":"06-art","deps":["04-critic","05-reference"],"gate":"storyline"},{"step_id":"07-voice","deps":["06-art"],"gate":"storyline"},{"step_id":"08-motion","deps":["07-voice"],"gate":null},{"step_id":"09-render-qa","deps":["08-motion"],"gate":"render"},{"step_id":"10-package","deps":["09-render-qa"],"gate":"storyline"},{"step_id":"11-quality-check","deps":["10-package"],"gate":null},{"step_id":"12-upload","deps":["11-quality-check"],"gate":"final"}],"clip":[{"step_id":"01-research","deps":[],"gate":null},{"step_id":"03-script","deps":["01-research"],"gate":"topic"},{"step_id":"09-render-qa","deps":["03-script"],"gate":null},{"step_id":"10-package","deps":["09-render-qa"],"gate":"storyline"},{"step_id":"11-quality-check","deps":["10-package"],"gate":null},{"step_id":"12-upload","deps":["11-quality-check"],"gate":"final"}]};
const roster=["ChatGPT","Claude","Gemini","Muse/Subhajit"];
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');
// Pass only the pinned head from trusted router configuration. Every format
// starts from a private account-partitioned draft, not a real canonical run.
// Git source head is provenance; neither an observed production state nor a grant.
export async function buildBlueprint(format,head,t){
 if(typeof format!=='string'||!Object.hasOwn(graph,format)||head!==BLUEPRINT_SOURCE_HEAD||!Number.isSafeInteger(t)||t<0)throw Error('invalid blueprint');
 const steps=await Promise.all(graph[format].map(async s=>({
  step_id:s.step_id,agent:null,canonical_agent:null,selection_revision:null,selection_authorized:false,
  state:'pending',deps:[...s.deps],gate_state:s.gate?'pending':'not_required',evidence_verified:false,ready:false,
  blocked_reason:'unassigned',input_digest:await hash(JSON.stringify([BLUEPRINT_GRAPH_VERSION,BLUEPRINT_GRAPH_BLOB,format,s.step_id,s.deps,s.gate]))
 })));
 const state_digest=await hash(JSON.stringify([BLUEPRINT_SOURCE_HEAD,BLUEPRINT_GRAPH_BLOB,BLUEPRINT_GRAPH_VERSION,format,steps]));
 return {run_id:'draft-'+format,head,revision:0,state_digest,observed_at:t,agents:roster.map(agent_id=>({agent_id,availability:'unknown'})),steps};
}
