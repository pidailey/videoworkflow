// Synthetic current-graph snapshots for isolated in-memory tests only.
// No real capability, signing key, GitHub write, or production assignment.
import {createHash} from 'node:crypto';
import {projectRunCreative} from '../worker/creative-projection.js';
const publicDigest=x=>createHash('sha256').update(x).digest('hex');
import {workflowGraph,fixedStepAgent} from '../worker/creative-projection.js';
const h=n=>publicDigest('fixture:'+n);
const shortDraft={schema:1,draft_sha256:h('draft'),files:{'script.md':h('script'),'voice-direction.md':h('direction'),'beat-sheet.json':h('beat'),'gemini-prompt.md':h('prompt')},language:'en',word_count:90,target_duration_seconds:40,estimated_duration_seconds:40,beat_count:4,timing_status:'estimated'};
const voiceProof={schema:1,draft_sha256:shortDraft.draft_sha256,script_sha256:shortDraft.files['script.md'],audio_sha256:h('voice'),alignment_sha256:h('align'),actual_duration_seconds:40,codec:'pcm_s16le',sample_rate_hz:48000,channels:1,word_count:90,beat_count:4,decoded_rms_dbfs:-20,decoded_peak_dbfs:-3,clipping_samples:0,silence_seconds:1,leading_silence_seconds:0,trailing_silence_seconds:0,alignment_status:'audio-derived',listening_review:'attested',timing_status:'measured'};
export const fixtureCreative=Object.freeze({
 mode:'saved',presets:{motion:'motion-0708975ed38fb9b0',style:'style-8eac53b09642abad'},captionPreset:'brand',
 palette:['#101010','#F0F0F0'],caption:null,beatSeconds:1.967,zoom:.0655,pan:[-.0361,-.0297],
 transitions:{jump:4,cut:20},composition:{edgeY:.5,edgeX:.4,edgeDensity:.03,saturation:.2,contrast:.4,luma:.5}
});
const at=new Date().toISOString(),iat=Math.floor(Date.now()/1000)-1,quote='Synthetic test assignment only';
export function currentRun({run='example',topic='Synthetic fixture',format='short',route,revision=1,doneThrough,
 assigned=true,states={},approvals={},creative=fixtureCreative,render_backend,artifacts=[]}={}){
 if(format==='video'&&route===undefined)route='topic';
 const version={short:7,video:8,clip:9}[format],graph=workflowGraph(format,version,version===8?route:undefined),ids=graph.map(x=>x.id);if(doneThrough!==undefined&&!ids.includes(doneThrough))throw Error('Unknown fixture step '+doneThrough);const spec={run,topic,format,version,...(version===8?{route}:{}),revision,steps:{},approvals:version===9?{topic:'pending',final:'pending'}:{topic:'pending',storyline:'pending',render:'pending',final:'pending'},
  manual_assignments:{},assignment_log:[],draft_handoff:'not_required',intake:{version:2,topic_confirmed:!!topic.trim(),direction_authorized:true,source_kind:creative?.mode==='reference'?'reference':'topic'},artifacts};
 if(format!=='clip')spec.creative=structuredClone(creative);
 if(render_backend!==undefined)spec.render_backend=render_backend;
 const doneIndex=doneThrough===undefined?-1:ids.indexOf(doneThrough);
 for(const node of graph)if(node.gate)spec.approvals[node.gate]='pending';
 for(const [n,id] of ids.entries()){
  const state=states[id]||(n<=doneIndex?'done':'pending'),has=assigned||state!=='pending';
  const node=graph.find(x=>x.id===id);
  if((state==='done'||state==='claimed')&&node.gate)spec.approvals[node.gate]='approved';
  const row={state};
  if(has){
   const agent=fixedStepAgent(version,id,route),rec={agent,source_head:'a'.repeat(40),source_revision:1,selection_revision:1,input_digest:'b'.repeat(64),capability_digest:'c'.repeat(64),receipt_sha256:publicDigest(id),owner_quote_sha256:publicDigest(quote),iat,exp:iat+300,at};
   spec.manual_assignments[id]=rec;
   spec.assignment_log.push({step:id,policy:'manual-v5',to:agent,source_revision:1,receipt_sha256:rec.receipt_sha256,at,quote});
   row.agent=agent;
   if(state==='claimed')row.claimed_at=at;
  }else spec.manual_assignments[id]=null;
  if(state==='done')row.report_sha256=publicDigest('fixture '+id);
  spec.steps[id]=row;
 }
 const started=id=>['claimed','done'].includes(spec.steps[id]?.state);
 if(version===7){
  spec.short_review={};if(spec.steps['01-reference'].state==='done')spec.short_review.reference={report_sha256:spec.steps['01-reference'].report_sha256,analysis_sha256:spec.intake.source_kind==='reference'?h('analysis'):null};
  if(started('02-voiceover'))spec.short_review.draft=shortDraft;
  if(spec.steps['02-voiceover'].state==='done'||started('03-production'))spec.artifacts=[{type:'narration',verified:true,short_contract:voiceProof},...artifacts];
  if(spec.steps['03-production'].state==='done'||started('04-upload')){
   if(revision<2)throw Error('Synthetic reviewed production requires revision >=2');
   spec.short_review.voice={audio_sha256:voiceProof.audio_sha256,alignment_sha256:voiceProof.alignment_sha256,report_sha256:h('voice-review'),reviewer:'ChatGPT',revision:revision-1,at};
   spec.short_review.qa={report_sha256:h('qa'),scope_sha256:h('qa-scope'),quote_sha256:h('qa-quote'),reviewer:'Claude',revision:revision-1,at};
   spec.artifacts.push({type:'thumbnail',verified:true},{type:'timestamps',verified:true,short_contract:voiceProof},{type:'final_video',verified:true,short_contract:{...voiceProof,video_sha256:h('video'),width:1080,height:1920,actual_video_duration_seconds:40,video_codec:'h264',video_audio_codec:'aac',technical_timing_status:'measured',visual_playback_review:'required'}})
  }
 }else{
  spec.format_review={};
  if(version===9&&spec.steps['01-autoclip'].state==='done'){
   if(revision<2)throw Error('Synthetic reviewed clip requires revision >=2');
   spec.approvals.topic='approved';
   const source={schema:1,source_receipt_sha256:h('source-receipt'),source_sha256:h('source'),source_duration_seconds:90,source_start_seconds:5,source_end_seconds:55,skill_sha256:h('skill'),rights_status:'attested'};
   spec.format_review={source,qa:{report_sha256:h('qa'),private_review_sha256:h('private'),scope_sha256:h('scope'),quote_sha256:h('quote'),reviewer:'Claude',revision:revision-1,at}};
   spec.artifacts.push({type:'final_video',verified:true,format_contract:{...source,video_sha256:h('clip-video'),width:1080,height:1920,frame_rate:'30',actual_video_duration_seconds:45,video_codec:'h264',video_audio_codec:'aac',technical_timing_status:'measured',qa_sha256:h('qa-report'),visual_playback_review:'attested'}});
  }
 }
 Object.assign(spec.approvals,approvals);
 if(spec.approvals.render==='approved'&&render_backend===undefined)spec.render_backend='internal';
 return projectRunCreative(spec);
}
