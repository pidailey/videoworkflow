// Pinned canonical workflow, immutable private draft metadata only.
export const FORMATS_BLUEPRINT_GRAPH_BLOB="a24528959052000847627b9d20f3c9bf295b9896";
const shortCycle=[{step_id:'01-reference',deps:[],gate:null,agent:'ChatGPT'},{step_id:'02-voiceover',deps:['01-reference'],gate:'storyline',agent:'Gemini'},{step_id:'03-production',deps:['02-voiceover'],gate:'render',agent:'ChatGPT'},{step_id:'04-upload',deps:['03-production'],gate:'final',agent:'Claude'}];
const videoTopic=[{step_id:'01-research',deps:[],gate:null,agent:'Gemini'},{step_id:'02-storyboard',deps:['01-research'],gate:'topic',agent:'ChatGPT'},{step_id:'03-voiceover',deps:['02-storyboard'],gate:'storyline',agent:'Gemini'},{step_id:'04-assembly',deps:['03-voiceover'],gate:null,agent:'ChatGPT'},{step_id:'05-render',deps:['04-assembly'],gate:'render',agent:'ChatGPT'},{step_id:'06-upload',deps:['05-render'],gate:'final',agent:'Claude'}];
const clipV9=[{step_id:'01-autoclip',deps:[],gate:null,agent:'Muse'},{step_id:'02-upload',deps:['01-autoclip'],gate:'final',agent:'Claude'}];
const cycle=(version,route)=>version===7?shortCycle:version===8?(route==='topic'?videoTopic:route==='reference'?shortCycle:null):version===9?clipV9:null;
export const requiredAgent=(v,id,route)=>cycle(v,route)?.find(x=>x.step_id===id)?.agent??null;
export const shortAgent=id=>requiredAgent(7,id);
export function draftFormat(id){return ({'draft-current-short-v7':{version:7,format:'short'},'draft-current-video-v8-topic':{version:8,format:'video',route:'topic'},'draft-current-video-v8-reference':{version:8,format:'video',route:'reference'},'draft-current-clip-v9':{version:9,format:'clip'}})[id]??null}
export function blueprintGraph(format,version,route){const rows=version===7&&format==='short'||version===8&&format==='video'||version===9&&format==='clip'?cycle(version,route):null;return rows?.map(({step_id,deps,gate})=>({step_id,deps:[...deps],gate}))||null}
const roster=["ChatGPT","Claude","Gemini","Muse"];
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');
export function validBlueprintHead(head){return /^[a-f0-9]{40}$/.test(head||'')&&!/^0+$/.test(head)}
export async function buildBlueprint(format,head,t,{sourceHead}={}){
 const meta=draftFormat('draft-current-'+format),version=meta?.version,blob=FORMATS_BLUEPRINT_GRAPH_BLOB,rows=meta?blueprintGraph(meta.format,version,meta.route):null;
 if(typeof format!=='string'||!rows||!blob||!Number.isSafeInteger(t)||t<0||head!==sourceHead||!validBlueprintHead(sourceHead))throw Error('invalid blueprint');
 const steps=await Promise.all(rows.map(async s=>({
  step_id:s.step_id,agent:null,canonical_agent:null,selection_revision:null,selection_authorized:false,
  state:'pending',deps:[...s.deps],gate_state:s.gate?'pending':'not_required',evidence_verified:false,ready:false,
  blocked_reason:'unassigned',input_digest:await hash(JSON.stringify([version,blob,format,s.step_id,s.deps,s.gate]))
 })));
 const state_digest=await hash(JSON.stringify([sourceHead,blob,version,format,steps]));
 return {run_id:'draft-current-'+format,head,revision:0,state_digest,observed_at:t,agents:roster.map(agent_id=>({agent_id,availability:'unknown'})),steps};
}
