// Synthetic current-graph snapshots for isolated in-memory tests only.
// No real capability, signing key, GitHub write, or production assignment.
import {createHash} from 'node:crypto';
import {projectRunCreative} from '../worker/creative-projection.js';
const publicDigest=x=>createHash('sha256').update(x).digest('hex');
const full=['01-reference','02-research','03-hooks','04-script','05-critic','06-art','07-voice','08-motion','09-render-qa','10-package','11-quality-check','12-upload'];
const clip=['01-reference','02-research','04-script','09-render-qa','10-package','11-quality-check','12-upload'];
const workflowStepIds=fmt=>fmt==='clip'?clip:full;
const fullGates={'03-hooks':'topic','06-art':'storyline','07-voice':'storyline','09-render-qa':'render','10-package':'storyline','12-upload':'final'},clipGates={'04-script':'topic','10-package':'storyline','12-upload':'final'};
const workflowGraph=fmt=>workflowStepIds(fmt).map(id=>({id,gate:(fmt==='clip'?clipGates:fullGates)[id]}));
export const fixtureCreative=Object.freeze({
 mode:'saved',presets:{motion:'motion-0708975ed38fb9b0',style:'style-8eac53b09642abad'},captionPreset:'brand',
 palette:['#101010','#F0F0F0'],caption:null,beatSeconds:1.967,zoom:.0655,pan:[-.0361,-.0297],
 transitions:{jump:4,cut:20},composition:{edgeY:.5,edgeX:.4,edgeDensity:.03,saturation:.2,contrast:.4,luma:.5}
});
const at=new Date().toISOString(),iat=Math.floor(Date.now()/1000)-1,quote='Synthetic test assignment only';
export function currentRun({run='example',topic='Synthetic fixture',format='short',revision=1,doneThrough,
 assigned=true,states={},approvals={},creative=fixtureCreative,render_backend,artifacts=[]}={}){
 const ids=workflowStepIds(format),spec={run,topic,format,version:6,revision,steps:{},approvals:{},
  manual_assignments:{},assignment_log:[],intake:{version:2,topic_confirmed:!!topic.trim(),direction_authorized:true,source_kind:creative?.mode==='reference'?'reference':'topic'},artifacts};
 if(format!=='clip')spec.creative=structuredClone(creative);
 if(render_backend!==undefined)spec.render_backend=render_backend;
 const doneIndex=doneThrough===undefined?-1:ids.indexOf(doneThrough);
 for(const node of workflowGraph(format))if(node.gate)spec.approvals[node.gate]='pending';
 for(const [n,id] of ids.entries()){
  const state=states[id]||(n<=doneIndex?'done':'pending'),has=assigned||state!=='pending';
  const node=workflowGraph(format).find(x=>x.id===id);
  if((state==='done'||state==='claimed')&&node.gate)spec.approvals[node.gate]='approved';
  const row={state};
  if(has){
   const agent='Gemini',rec={agent,source_head:'a'.repeat(40),source_revision:1,selection_revision:1,input_digest:'b'.repeat(64),capability_digest:'c'.repeat(64),receipt_sha256:publicDigest(id),owner_quote_sha256:publicDigest(quote),iat,exp:iat+300,at};
   spec.manual_assignments[id]=rec;
   spec.assignment_log.push({step:id,policy:'manual-v5',to:agent,source_revision:1,receipt_sha256:rec.receipt_sha256,at,quote});
   row.agent=agent;
   if(state==='claimed')row.claimed_at=at;
  }else spec.manual_assignments[id]=null;
  if(state==='done')row.report_sha256=publicDigest('fixture '+id);
  spec.steps[id]=row;
 }
 Object.assign(spec.approvals,approvals);
 return projectRunCreative(spec);
}
