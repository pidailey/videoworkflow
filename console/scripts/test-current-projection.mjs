import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {projectRunCreative} from '../worker/creative-projection.js';
import {manualAssignment,manualReady} from '../worker/manual-assignment.js';
const sha=v=>createHash('sha256').update(v).digest('hex'),canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
const stamp='2026-01-01T00:00:00+00:00',privateQuote='PRIVATE synthetic owner quote',report='b'.repeat(64);
const rec={agent:'Muse/Subhajit',source_head:'a'.repeat(40),source_revision:1,selection_revision:1,input_digest:'c'.repeat(64),capability_digest:'d'.repeat(64),receipt_sha256:'e'.repeat(64),owner_quote_sha256:sha(privateQuote),iat:1,exp:300,at:stamp};
const styleSha='1'.repeat(64),motionSha='2'.repeat(64);
const controls={mode:'reference',presets:{style:'style-'+styleSha.slice(0,16),motion:'motion-'+motionSha.slice(0,16)},captionPreset:'brand',palette:['#000000','#FFFFFF'],caption:null,beatSeconds:1,zoom:0,pan:[0,0],transitions:{cut:1},composition:{}};
const core={version:1,revision:'a'.repeat(40),catalog_sha256:'c'.repeat(64),records:{style:{id:controls.presets.style,path:'codevideo/styles/learned/'+controls.presets.style+'.json',sha256:styleSha},motion:{id:controls.presets.motion,path:'codevideo/motion/learned/'+controls.presets.motion+'.json',sha256:motionSha}},reference_report_sha256:report};
const base={run:'synthetic-retired',topic:'',format:'short',version:5,revision:2,approvals:{topic:'pending'},steps:{'05-reference':{state:'pending'},'01-research':{state:'pending'}},manual_assignments:{'05-reference':null,'01-research':null},intake:{version:1,topic_confirmed:false,direction_authorized:privateQuote},creative:{mode:'reference'},artifacts:[]};
for(const version of [undefined,1,2,3,4,5,7])assert.throws(()=>projectRunCreative({...base,version}),/Invalid creative run projection/);
const extQuote='Full Access confirmed manual handoff of 05-reference to Gemini at revision 1';
const {capability_digest,...rest}=rec;const external={...rest,agent:'Gemini',mode:'manual_external',owner_quote_sha256:sha(extQuote)};
const ext={assignment_log:[{step:'05-reference',from:null,to:'Gemini',quote:extQuote,at:stamp,policy:'manual-external-v5',source_revision:1,receipt_sha256:external.receipt_sha256}]};
const selected={assignment_log:[{step:'05-reference',from:null,to:rec.agent,quote:privateQuote,at:stamp,policy:'manual-v5',source_revision:1,receipt_sha256:rec.receipt_sha256}]};
// v6 keeps receipt schema/policy strings but binds the new canonical intake ID.
// Historical v5 projection above remains byte-for-byte compatible.
const v6IDs=['01-reference','02-research','03-hooks','04-script','05-critic','06-art','07-voice','08-motion','09-render-qa','10-package','11-quality-check','12-upload'];
const clip6IDs=['01-reference','02-research','04-script','09-render-qa','10-package','11-quality-check','12-upload'];
const v6Base=(format='short',source_kind='topic')=>{
 const ids=format==='clip'?clip6IDs:v6IDs;
 return {run:'synthetic-v6-'+format,topic:source_kind==='topic'?'Authorized synthetic topic':'',format,version:6,revision:2,
 steps:Object.fromEntries(ids.map(x=>[x,{state:'pending'}])),manual_assignments:Object.fromEntries(ids.map(x=>[x,null])),
 approvals:{topic:'pending',storyline:'pending',...(format!=='clip'?{render:'pending'}:{}),final:'pending'},
 intake:{version:2,source_kind,topic_confirmed:source_kind==='topic',direction_authorized:privateQuote,...(source_kind==='topic'?{topic_quote:privateQuote}:{})},
 ...(format==='clip'?{}:{creative:source_kind==='reference'?{mode:'reference'}:{...controls,mode:'default'}}),artifacts:[]};
};
for(const [format,source] of [['short','topic'],['video','reference'],['clip','topic'],['clip','clip_source']]){
 const s=v6Base(format,source),p=projectRunCreative(s);
 assert.equal(p.version,6);assert.equal(p.intake.version,2);assert.equal(p.intake.source_kind,source);assert.equal(p.steps['01-reference'].state,'pending');assert(!('05-reference' in p.steps));assert(!JSON.stringify(p).includes('PRIVATE'));assert.deepEqual(projectRunCreative(p),p);
}
const v6Ref=v6Base('video','reference'),v6Quote='Full Access confirmed manual handoff of 01-reference to Gemini at revision 1';
v6Ref.manual_assignments['01-reference']={...external,owner_quote_sha256:sha(v6Quote)};
v6Ref.assignment_log=[{...ext.assignment_log[0],step:'01-reference',quote:v6Quote}];
v6Ref.steps['01-reference']={state:'done',agent:'Gemini',updated:stamp,report_sha256:report};
v6Ref.creative={...controls,style_manifest:{...core,digest:sha(canonical(core))}};
const v6RefProjected=projectRunCreative(v6Ref);
assert.equal(v6RefProjected.creative.style_manifest.reference_report_sha256,report);assert.equal(manualReady(v6RefProjected,'01-reference',999999),true);assert.deepEqual(projectRunCreative(v6RefProjected),v6RefProjected);
for(const change of [
 r=>r.steps['01-reference'].state='skipped',r=>delete r.steps['03-hooks'],r=>r.steps['05-reference']={state:'pending'},r=>r.intake.version=1,r=>delete r.intake,
 r=>r.intake.source_kind='clip_source',r=>delete r.creative.style_manifest,r=>r.steps['01-reference'].report_sha256='f'.repeat(64),
 r=>r.assignment_log[0].step='05-reference',r=>r.manual_assignments['01-reference'].owner_quote_sha256=sha(extQuote),
 r=>{r.steps['02-research']={state:'claimed',agent:'Gemini'};r.manual_assignments['02-research']={...rec,agent:'Gemini',owner_quote_sha256:sha(privateQuote)};r.assignment_log.push({...selected.assignment_log[0],step:'02-research',to:'Gemini'})}
]){const v=structuredClone(v6Ref);change(v);assert.throws(()=>projectRunCreative(v),/Invalid creative run projection/)}
const missingTopic=v6Base();missingTopic.topic='';missingTopic.intake.topic_confirmed=false;delete missingTopic.intake.topic_quote;
missingTopic.manual_assignments['01-reference']=v6Ref.manual_assignments['01-reference'];missingTopic.assignment_log=v6Ref.assignment_log;missingTopic.steps['01-reference']=v6Ref.steps['01-reference'];
assert.throws(()=>projectRunCreative(missingTopic),/Invalid creative run projection/);
console.log('PASS standalone exact graph and required intake across topic/reference/clip, manifest bound to 01 and manual receipt bound to actual ID, old ID/missing stage/skip/malformed intake rejected');

const capability=structuredClone(v6Ref);capability.manual_assignments['01-reference']=rec;capability.assignment_log=[{...selected.assignment_log[0],step:'01-reference'}];capability.steps['01-reference'].agent='Muse';
const cp=projectRunCreative(capability);assert.equal(cp.steps['01-reference'].agent,'Muse/Subhajit');assert.equal(cp.assignment_log[0].quote,undefined);assert.equal(cp.manual_assignments['01-reference'].capability_digest,capability_digest);assert.equal(manualReady(cp,'01-reference',999999),false);
for(const change of [r=>r.assignment_log[0].quote='mismatched',r=>r.creative.style_manifest.digest='9'.repeat(64),r=>r.creative.style_manifest.records.style.path='PRIVATE',r=>r.manual_assignments['01-reference']=null,r=>r.manual_assignments['01-reference'].exp=999,r=>r.steps['01-reference'].agent='Claude',r=>r.manual_assignments['extra']=null]){
 const r=structuredClone(capability);change(r);assert.throws(()=>projectRunCreative(r),/Invalid creative run projection/);
}
console.log('PASS standalone receipts preserve exact HMAC-bound semantics, expired capability vs durable manual independence, malformed and private fields rejected');

// New Short only: four actual locks, no automatic agent selection or fabricated evidence.
const v7Ids=['01-reference','02-voiceover','03-production','04-upload'];
const v7={...v6Base(),version:7,topic:'Synthetic approved topic',steps:Object.fromEntries(v7Ids.map(id=>[id,{state:'pending'}])),manual_assignments:Object.fromEntries(v7Ids.map(id=>[id,null])),short_review:{}};
assert.equal(projectRunCreative(v7).version,7);
assert.deepEqual(Object.keys(projectRunCreative(v7).steps),v7Ids);
assert.deepEqual(projectRunCreative(projectRunCreative(v7)),projectRunCreative(v7));
for(const mutate of [r=>r.format='video',r=>delete r.short_review,r=>r.steps['02-research']={state:'pending'},r=>{r.manual_assignments['01-reference']={...rec,agent:'Gemini'}},r=>{r.steps['02-voiceover']={state:'done',agent:'Gemini'}},r=>{r.short_review={reference:{report_sha256:'a'.repeat(64),analysis_sha256:'b'.repeat(64)}}}]){
 const bad=structuredClone(v7);mutate(bad);assert.throws(()=>projectRunCreative(bad),/Invalid creative run projection/);
}
console.log('PASS Short V7 exact four locks, legacy formats frozen, malformed evidence and wrong agent rejected');
const v7done=structuredClone(v7);v7done.revision=5;v7done.assignment_log=[];
const hashes={draft:'1'.repeat(64),script:'2'.repeat(64),voice:'3'.repeat(64),align:'4'.repeat(64),video:'5'.repeat(64)};
v7done.short_review={voice:{audio_sha256:hashes.voice,alignment_sha256:hashes.align,report_sha256:'d'.repeat(64),reviewer:'ChatGPT',revision:3,at:stamp},reference:{report_sha256:report,analysis_sha256:null},draft:{schema:1,draft_sha256:hashes.draft,files:{'script.md':hashes.script,'voice-direction.md':'6'.repeat(64),'beat-sheet.json':'7'.repeat(64),'gemini-prompt.md':'8'.repeat(64)},language:'en',word_count:90,target_duration_seconds:40,estimated_duration_seconds:40,beat_count:4,timing_status:'estimated'},qa:{report_sha256:'9'.repeat(64),scope_sha256:'a'.repeat(64),reviewer:'Claude',at:stamp,revision:4,quote_sha256:sha('PRIVATE synthetic QA attestation')}};
const voiceProof={schema:1,draft_sha256:hashes.draft,script_sha256:hashes.script,audio_sha256:hashes.voice,alignment_sha256:hashes.align,actual_duration_seconds:40,codec:"pcm_s16le",sample_rate_hz:48000,channels:1,word_count:90,beat_count:4,decoded_rms_dbfs:-20,decoded_peak_dbfs:-3,clipping_samples:0,silence_seconds:1,leading_silence_seconds:0,trailing_silence_seconds:0,alignment_status:"audio-derived",listening_review:"attested",timing_status:"measured"};
v7done.artifacts=[{type:'narration',verified:true,short_contract:voiceProof},{type:'thumbnail',verified:true},{type:'timestamps',verified:true,short_contract:voiceProof},{type:'final_video',verified:true,short_contract:{...voiceProof,video_sha256:hashes.video,width:1080,height:1920,actual_video_duration_seconds:40,video_codec:"h264",video_audio_codec:"aac",technical_timing_status:"measured",visual_playback_review:"required"}}];
v7done.approvals={topic:'approved',storyline:'approved',render:'approved',final:'pending'};
for(const [id,agent] of v7Ids.slice(0,3).map((id,i)=>[id,['ChatGPT','Gemini','ChatGPT'][i]])){
 const a={...rec,agent,owner_quote_sha256:sha(privateQuote)};v7done.manual_assignments[id]=a;v7done.assignment_log.push({step:id,policy:'manual-v5',to:agent,source_revision:1,receipt_sha256:a.receipt_sha256,at:stamp,quote:privateQuote});v7done.steps[id]={state:'done',agent,report_sha256:report};
}
const v7p=projectRunCreative(v7done);assert(!JSON.stringify(v7p).includes('PRIVATE'));assert.deepEqual(projectRunCreative(v7p),v7p);
for(const mutate of [r=>delete r.short_review.qa,r=>delete r.short_review.voice,r=>r.artifacts[0].short_contract.actual_duration_seconds=29,r=>r.artifacts[2].short_contract.alignment_sha256='b'.repeat(64),r=>r.artifacts[3].short_contract.height=1080,r=>r.artifacts[0].short_contract.draft_sha256='c'.repeat(64)]){const bad=structuredClone(v7done);mutate(bad);assert.throws(()=>projectRunCreative(bad),/Invalid creative run projection/)}
console.log('PASS V7 completed production requires bound narration/timestamps/final video and independent QA; private quote omitted');
const {spawnSync}=await import('node:child_process');
const py=spawnSync('python3',['-c',`import sys,json;sys.path.insert(0,sys.argv[1]);from exact_snapshot import project_creative_run;print(json.dumps(project_creative_run(json.load(sys.stdin))))`,new URL('.',import.meta.url).pathname],{input:JSON.stringify(v7done),encoding:'utf8'});
assert.equal(py.status,0,py.stderr);assert.deepEqual(JSON.parse(py.stdout),v7p);
console.log('PASS actual full V7 Python signed/native JS projection parity');
