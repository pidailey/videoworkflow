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
 const retired=v6Base(format,source);assert.throws(()=>projectRunCreative(retired),/Invalid creative run projection/);assert.equal(manualAssignment(retired,'01-reference'),null);
}
console.log('PASS retired native V6 never accepted as current projection or assignment');
// New Short only: four actual locks, no automatic agent selection or fabricated evidence.
const v7Ids=['01-reference','02-voiceover','03-production','04-upload'];
const v7={...v6Base(),version:7,topic:'Synthetic approved topic',steps:Object.fromEntries(v7Ids.map(id=>[id,{state:'pending'}])),manual_assignments:Object.fromEntries(v7Ids.map(id=>[id,null])),short_review:{}};
assert.equal(projectRunCreative(v7).version,7);
assert.deepEqual(Object.keys(projectRunCreative(v7).steps),v7Ids);
assert.deepEqual(projectRunCreative(projectRunCreative(v7)),projectRunCreative(v7));
for(const mutate of [r=>r.format='video',r=>r.render_backend='better_colab_mcp',r=>delete r.short_review,r=>r.steps['02-research']={state:'pending'},r=>{r.manual_assignments['01-reference']={...rec,agent:'Gemini'}},r=>{r.steps['02-voiceover']={state:'done',agent:'Gemini'}},r=>{r.short_review={reference:{report_sha256:'a'.repeat(64),analysis_sha256:'b'.repeat(64)}}}]){
 const bad=structuredClone(v7);mutate(bad);assert.throws(()=>projectRunCreative(bad),/Invalid creative run projection/);
}
console.log('PASS Short V7 exact four locks, retired formats rejected, malformed evidence and wrong agent rejected');
const v7done=structuredClone(v7);v7done.revision=5;v7done.assignment_log=[];
const hashes={draft:'1'.repeat(64),script:'2'.repeat(64),voice:'3'.repeat(64),align:'4'.repeat(64),video:'5'.repeat(64)};
v7done.short_review={voice:{audio_sha256:hashes.voice,alignment_sha256:hashes.align,report_sha256:'d'.repeat(64),reviewer:'ChatGPT',revision:3,at:stamp},reference:{report_sha256:report,analysis_sha256:null},draft:{schema:1,draft_sha256:hashes.draft,files:{'script.md':hashes.script,'voice-direction.md':'6'.repeat(64),'beat-sheet.json':'7'.repeat(64),'gemini-prompt.md':'8'.repeat(64)},language:'en',word_count:90,target_duration_seconds:40,estimated_duration_seconds:40,beat_count:4,timing_status:'estimated'},qa:{report_sha256:'9'.repeat(64),scope_sha256:'a'.repeat(64),reviewer:'Claude',at:stamp,revision:4,quote_sha256:sha('PRIVATE synthetic QA attestation')}};
const voiceProof={schema:1,draft_sha256:hashes.draft,script_sha256:hashes.script,audio_sha256:hashes.voice,alignment_sha256:hashes.align,actual_duration_seconds:40,codec:"pcm_s16le",sample_rate_hz:48000,channels:1,word_count:90,beat_count:4,decoded_rms_dbfs:-20,decoded_peak_dbfs:-3,clipping_samples:0,silence_seconds:1,leading_silence_seconds:0,trailing_silence_seconds:0,alignment_status:"audio-derived",listening_review:"attested",timing_status:"measured"};
v7done.artifacts=[{type:'narration',verified:true,short_contract:voiceProof},{type:'thumbnail',verified:true},{type:'timestamps',verified:true,short_contract:voiceProof},{type:'final_video',verified:true,short_contract:{...voiceProof,video_sha256:hashes.video,width:1080,height:1920,actual_video_duration_seconds:40,video_codec:"h264",video_audio_codec:"aac",technical_timing_status:"measured",visual_playback_review:"required"}}];
v7done.approvals={topic:'approved',storyline:'approved',render:'approved',final:'pending'};v7done.render_backend='internal';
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
// New format projections preserve route identity and strict review proofs.
const f8Ids=['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload'],f8Agents=['Gemini','ChatGPT','Gemini','ChatGPT','ChatGPT','Claude'];
const f8={...v6Base('video'),version:8,route:'topic',revision:10,minutes:25,steps:Object.fromEntries(f8Ids.map(id=>[id,{state:'pending'}])),manual_assignments:Object.fromEntries(f8Ids.map(id=>[id,null])),assignment_log:[],format_review:{}};
const hs=n=>String(n).repeat(64),files8={'script.md':hs(1),'chapters.json':hs(2),'voice-direction.md':hs(3),'beat-sheet.json':hs(4),'gemini-prompt.md':hs(5)};
const takes8={schema:1,draft_sha256:hs(6),script_sha256:files8['script.md'],takes_manifest_sha256:hs(7),take_count:2,chapter_count:2,actual_total_duration_seconds:120,take_sha256s:[hs(8),hs(9)]};
const voice8={...takes8,audio_sha256:hs(8),actual_duration_seconds:125,sample_rate_hz:48000,channels:1,codec:'pcm_s16le',decoded_peak_dbfs:-3,decoded_rms_dbfs:-20,leading_silence_seconds:0,trailing_silence_seconds:0,silence_seconds:1,alignment_sha256:hs(9),word_count:250,beat_count:4,alignment_status:'audio-derived',audio_review:'attested',timing_status:'measured'};
const video8={...voice8,video_sha256:'a'.repeat(64),width:1920,height:1080,frame_rate:'30',actual_video_duration_seconds:126,video_codec:'h264',video_audio_codec:'aac',technical_timing_status:'measured',captions_sha256:'b'.repeat(64),chapter_times_sha256:'c'.repeat(64),qa_sha256:'d'.repeat(64),visual_playback_review:'attested'};
const qa8={report_sha256:'e'.repeat(64),private_review_sha256:'f'.repeat(64),scope_sha256:hs(1),quote_sha256:hs(2),reviewer:'Claude',revision:9,at:stamp};
f8.format_review={research:{report_sha256:report,analysis_sha256:hs(3)},draft:{schema:1,draft_sha256:hs(6),files:files8,language:'en',word_count:250,chapter_count:2,beat_count:4,target_duration_seconds:125,estimated_duration_seconds:125,timing_status:'estimated'},voice:{audio_sha256:voice8.audio_sha256,alignment_sha256:voice8.alignment_sha256,takes_manifest_sha256:voice8.takes_manifest_sha256,draft_sha256:voice8.draft_sha256,proof_sha256:sha(canonical(voice8)),reviewer:'ChatGPT',revision:8,at:stamp},qa:qa8};
f8.artifacts=[{type:'narration_takes',verified:true,format_contract:takes8},{type:'narration',verified:true,format_contract:voice8},{type:'timestamps',verified:true,format_contract:voice8},{type:'thumbnail',verified:true},{type:'final_video',verified:true,format_contract:video8}];
f8.approvals={topic:'approved',storyline:'approved',render:'approved',final:'pending'};f8.render_backend='internal';
const assign=(r,id,agent)=>{const a={...rec,agent,owner_quote_sha256:sha(privateQuote)};r.manual_assignments[id]=a;r.assignment_log.push({step:id,policy:'manual-v5',to:agent,source_revision:1,receipt_sha256:a.receipt_sha256,at:stamp,quote:privateQuote});r.steps[id]={state:'done',agent,report_sha256:report}};
f8Ids.slice(0,5).forEach((id,i)=>assign(f8,id,f8Agents[i]));
const longProjection=projectRunCreative(f8);assert.equal(longProjection.route,'topic');assert.equal(longProjection.artifacts[0].format_contract.take_count,2);assert(!Object.hasOwn(longProjection.artifacts[0].format_contract,'take_sha256s'));assert.deepEqual(projectRunCreative(longProjection),longProjection);
for(const mutate of [r=>r.route='reference',r=>r.minutes=26,r=>delete r.format_review.voice,r=>delete r.format_review.qa,r=>r.artifacts[4].format_contract.actual_video_duration_seconds=1501,r=>r.artifacts[4].format_contract.width=1080,r=>r.artifacts[1].format_contract.takes_manifest_sha256='f'.repeat(64),r=>r.manual_assignments['03-voiceover'].agent='Muse']){const bad=structuredClone(f8);mutate(bad);assert.throws(()=>projectRunCreative(bad),/Invalid creative run projection/)}
const c9={...v6Base('clip','clip_source'),topic:'Authorized synthetic selection',version:9,revision:10,steps:{'01-autoclip':{state:'pending'},'02-upload':{state:'pending'}},manual_assignments:{'01-autoclip':null,'02-upload':null},assignment_log:[],format_review:{}};c9.intake.topic_confirmed=true;c9.approvals={topic:'approved',final:'pending'};
c9.reference="https://example.test/authorized-source";
const source9={source_url_sha256:sha(c9.reference),schema:1,source_receipt_sha256:hs(1),source_sha256:hs(2),source_duration_seconds:90,source_start_seconds:10,source_end_seconds:60,skill_sha256:hs(3),rights_status:'attested'};
c9.format_review={source:source9,qa:qa8};c9.artifacts=[{type:'final_video',verified:true,format_contract:{...source9,video_sha256:hs(4),width:1080,height:1920,frame_rate:'30000/1001',actual_video_duration_seconds:45,video_codec:'h264',video_audio_codec:'aac',technical_timing_status:'measured',qa_sha256:hs(5),visual_playback_review:'attested'}}];assign(c9,'01-autoclip','Muse');
const clipProjection=projectRunCreative(c9);assert.deepEqual(projectRunCreative(clipProjection),clipProjection);
for(const mutate of [r=>delete r.format_review.source,r=>r.approvals.topic='pending',r=>r.artifacts[0].format_contract.actual_video_duration_seconds=51,r=>r.artifacts[0].format_contract.actual_video_duration_seconds=29,r=>r.artifacts[0].format_contract.source_sha256='f'.repeat(64),r=>r.artifacts[0].format_contract.width=1920,r=>r.format_review.source.rights_status='unverified']){const bad=structuredClone(c9);mutate(bad);assert.throws(()=>projectRunCreative(bad),/Invalid creative run projection/)}
for(const raw of [f8,c9]){const p=spawnSync('python3',['-c',`import sys,json;sys.path.insert(0,sys.argv[1]);from exact_snapshot import project_creative_run;print(json.dumps(project_creative_run(json.load(sys.stdin))))`,new URL('.',import.meta.url).pathname],{input:JSON.stringify(raw),encoding:'utf8'});assert.equal(p.status,0,p.stderr);assert.deepEqual(JSON.parse(p.stdout),projectRunCreative(raw))}
console.log('PASS actual completed Long/Clip synthetic proof projection parity, 25-minute/30–50s bounds, source/QA/role gates, no raw private content');

// A video-only route cannot be silently reinterpreted for a Short or AutoClip.
for(const raw of [v7done,c9]){
 for(const route of ['topic','reference','arbitrary',false]){
   const bad={...raw,route};assert.throws(()=>projectRunCreative(bad),/Invalid creative run projection/);
   const checked=spawnSync('python3',['-c',`import sys,json;sys.path.insert(0,sys.argv[1]);from exact_snapshot import project_creative_run;project_creative_run(json.load(sys.stdin))`,new URL('.',import.meta.url).pathname],{input:JSON.stringify(bad),encoding:'utf8'});
   assert.notEqual(checked.status,0);
 }
 assert.deepEqual(projectRunCreative({...raw,route:null}),projectRunCreative(raw));
}
console.log('PASS video-only route rejects unsupported values in Python and JS for Short/Clip; no-route parity');

// Current renderer is local Internal only. Old config strings never select a backend.
for(const raw of [v7done,f8]){
 assert.equal(projectRunCreative({...raw,render_backend:'internal'}).render_backend,'internal');
 for(const backend of ['colab','better_colab_mcp']){
  const bad={...raw,render_backend:backend};assert.throws(()=>projectRunCreative(bad),/Invalid creative run projection/);
  const checked=spawnSync('python3',['-c',`import sys,json;sys.path.insert(0,sys.argv[1]);from exact_snapshot import project_creative_run;project_creative_run(json.load(sys.stdin))`,new URL('.',import.meta.url).pathname],{input:JSON.stringify(bad),encoding:'utf8'});assert.notEqual(checked.status,0);
 }
}
assert.throws(()=>projectRunCreative({...c9,render_backend:'internal'}),/Invalid creative run projection/);
console.log('PASS Internal-only current Short/Long, retired Colab values rejected, Clip has no renderer backend');

for(const raw of [v7done,f8]){
 const bad=structuredClone(raw);delete bad.render_backend;assert.throws(()=>projectRunCreative(bad),/Invalid creative run projection/);
 const checked=spawnSync('python3',['-c',`import sys,json;sys.path.insert(0,sys.argv[1]);from exact_snapshot import project_creative_run;project_creative_run(json.load(sys.stdin))`,new URL('.',import.meta.url).pathname],{input:JSON.stringify(bad),encoding:'utf8'});
 assert.notEqual(checked.status,0);
}
console.log('PASS approved render gate requires recorded Internal backend in both native projections');

// Actual explicit manual choices unlock role order, not proof or capability gates.
function alternative(r,id,agent) {
 const q='Full Access confirmed manual handoff of '+id+' to '+agent+' at revision 1';
 r.manual_assignments[id]={...rest,agent,mode:'manual_external',owner_quote_sha256:sha(q)};
 (r.assignment_log ||= []).push({step:id,policy:'manual-external-v5',to:agent,source_revision:1,receipt_sha256:rest.receipt_sha256,at:stamp,quote:q});
 if(r.steps[id].state==='done') r.steps[id].agent=agent;
}
const pendingAlternate=structuredClone(v7);alternative(pendingAlternate,'01-reference','Claude');
assert.equal(projectRunCreative(pendingAlternate).steps['01-reference'].agent,'Claude');assert.equal(manualAssignment(pendingAlternate,'01-reference').mode,'manual_external');
const unboundAlternate=structuredClone(pendingAlternate);unboundAlternate.manual_assignments['01-reference']={...rec,agent:'Claude'};assert.throws(()=>projectRunCreative(unboundAlternate),/Invalid creative run projection/);assert.equal(manualAssignment(unboundAlternate,'01-reference'),null);
const shortAlternate=structuredClone(v7done);alternative(shortAlternate,'03-production','Claude');shortAlternate.short_review.voice.reviewer='Claude';shortAlternate.short_review.qa.reviewer='Owner';
assert.equal(projectRunCreative(shortAlternate).steps['03-production'].agent,'Claude');
const duplicateVoice=structuredClone(shortAlternate);alternative(duplicateVoice,'02-voiceover','Claude');assert.throws(()=>projectRunCreative(duplicateVoice),/Invalid creative run projection/);
const selfQA=structuredClone(shortAlternate);selfQA.short_review.qa.reviewer='Claude';assert.throws(()=>projectRunCreative(selfQA),/Invalid creative run projection/);
const differentReviewer=structuredClone(shortAlternate);differentReviewer.short_review.voice.reviewer='ChatGPT';assert.throws(()=>projectRunCreative(differentReviewer),/Invalid creative run projection/);
const longAlternate=structuredClone(f8);alternative(longAlternate,'04-assembly','Muse');longAlternate.format_review.voice.reviewer='Muse';alternative(longAlternate,'05-render','Claude');longAlternate.format_review.qa.reviewer='Owner';
assert.equal(projectRunCreative(longAlternate).steps['04-assembly'].agent,'Muse');
const longSelfReview=structuredClone(longAlternate);longSelfReview.format_review.qa.reviewer='Claude';assert.throws(()=>projectRunCreative(longSelfReview),/Invalid creative run projection/);
const longVoiceDuplicate=structuredClone(longAlternate);alternative(longVoiceDuplicate,'03-voiceover','Muse');assert.throws(()=>projectRunCreative(longVoiceDuplicate),/Invalid creative run projection/);
const clipAlternate=structuredClone(c9);alternative(clipAlternate,'01-autoclip','Claude');clipAlternate.format_review.qa.reviewer='Owner';
assert.equal(projectRunCreative(clipAlternate).steps['01-autoclip'].agent,'Claude');const clipSelfQA=structuredClone(clipAlternate);clipSelfQA.format_review.qa.reviewer='Claude';assert.throws(()=>projectRunCreative(clipSelfQA),/Invalid creative run projection/);
console.log('PASS alternative manual assignments only, actual voice reviewers, independent media QA preserved for current native formats');
