import {projectCreative,projectVisualQuality} from './visual-quality-projection.js';
export {projectSavedStyleControls,projectVisualQuality} from './visual-quality-projection.js';
// Public digest validation only: no credentials, HMAC or execution authority.
// Synchronous so the same immutable projection also validates stored D1 data.
const SHA256_K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
const rr=(x,n)=>(x>>>n)|(x<<(32-n));
export function publicDigest(text){
 const src=new TextEncoder().encode(text);if(src.length>500000)fail();
 const bytes=new Uint8Array(Math.ceil((src.length+9)/64)*64);bytes.set(src);bytes[src.length]=128;
 const dv=new DataView(bytes.buffer);dv.setUint32(bytes.length-4,src.length*8);
 const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],w=new Uint32Array(64);
 for(let i=0;i<bytes.length;i+=64){
  for(let j=0;j<16;j++)w[j]=dv.getUint32(i+j*4);
  for(let j=16;j<64;j++){const a=w[j-15],b=w[j-2];w[j]=(w[j-16]+(rr(a,7)^rr(a,18)^(a>>>3))+w[j-7]+(rr(b,17)^rr(b,19)^(b>>>10)))>>>0}
  let [a,b,c,d,e,f,g,k]=h;
  for(let j=0;j<64;j++){const t1=(k+(rr(e,6)^rr(e,11)^rr(e,25))+((e&f)^(~e&g))+SHA256_K[j]+w[j])>>>0,t2=((rr(a,2)^rr(a,13)^rr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;[a,b,c,d,e,f,g,k]=[(t1+t2)>>>0,a,b,c,(d+t1)>>>0,e,f,g]}
  for(const [j,v] of [a,b,c,d,e,f,g,k].entries())h[j]=(h[j]+v)>>>0;
 }
 return h.map(x=>x.toString(16).padStart(8,'0')).join('');
}
const canon=v=>Array.isArray(v)?'['+v.map(canon).join(',')+']':plain(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v);
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const nonzero=(v,n)=>hex(v,n)&&!/^0+$/.test(v);
const integer=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const timestamp=s=>typeof s==='string'&&s.length<=40&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(s)&&Number.isFinite(Date.parse(s));
const agents=new Set(['Gemini','ChatGPT','Claude','Muse','Muse/Subhajit']);
const handoffAgents=new Set(['Gemini','ChatGPT','Claude','Muse']);
export const canonicalHandoffAgent=a=>handoffAgents.has(a);
const states=new Set(['pending','claimed','done','blocked']);
const stepPattern=/^(?:0[1-9]|1[0-2])-[a-z][a-z0-9-]{0,40}$/;
const recFields=['agent','source_head','source_revision','selection_revision','input_digest','capability_digest','receipt_sha256','owner_quote_sha256','iat','exp','at'];
const manualRecFields=[...recFields.filter(k=>k!=='capability_digest'),'mode'];
const logFields=['step','policy','to','source_revision','receipt_sha256','at'];
function pinnedManifest(v,presets,step){
 if(!exact(v,['version','revision','catalog_sha256','records','reference_report_sha256','digest'])||v.version!==1||!nonzero(v.revision,40)||!['catalog_sha256','reference_report_sha256','digest'].every(k=>nonzero(v[k],64))||step?.state!=='done'||step.report_sha256!==v.reference_report_sha256||!exact(v.records,['style','motion']))fail();
 const records={};
 for(const kind of ['style','motion']){
  const r=v.records[kind],id=presets[kind],path='codevideo/'+(kind==='style'?'styles':'motion')+'/learned/'+id+'.json';
  if(!exact(r,['id','path','sha256'])||r.id!==id||r.path!==path||!nonzero(r.sha256,64)||id!==kind+'-'+r.sha256.slice(0,16))fail();
  records[kind]={id,path,sha256:r.sha256};
 }
 const core={version:1,revision:v.revision,catalog_sha256:v.catalog_sha256,records,reference_report_sha256:v.reference_report_sha256};
 if(publicDigest(canon(core))!==v.digest)fail();return {...core,digest:v.digest};
}
// Single canonical workflow; mandatory intake precedes all production.
const shortCycle=Object.freeze([['01-reference','ChatGPT',null],['02-voiceover','Gemini','storyline'],['03-production','ChatGPT','render'],['04-upload','Claude','final']]);
const videoTopic=Object.freeze([['01-research','Gemini',null],['02-storyboard','ChatGPT','topic'],['03-voiceover','Gemini','storyline'],['04-assembly','ChatGPT',null],['05-render','ChatGPT','render'],['06-upload','Claude','final']]);
const clipCycle=Object.freeze([['01-autoclip','Muse',null],['02-upload','Claude','final']]);
const cycle=(version,route)=>version===7?shortCycle:version===8?(route==='topic'?videoTopic:route==='reference'?shortCycle:null):version===9?clipCycle:null;
// Existing graph recommendation retained for compatibility; a confirmed
// manual_external handoff may choose any known canonical agent.
export function fixedStepAgent(version,id,route){return cycle(version,route)?.find(x=>x[0]===id)?.[1]??null}
export function assignmentAgentAllowed(version,id,route,agent,external=false){const recommended=fixedStepAgent(version,id,route);return recommended!==null&&(external?canonicalHandoffAgent(agent):agent===recommended)}
export function supportedWorkflow(run){return run?.version===7&&run.format==='short'&&run.route==null||run?.version===8&&run.format==='video'&&['topic','reference'].includes(run.route)||run?.version===9&&run.format==='clip'&&run.route==null}
export function workflowStepIds(format,version,route){return supportedWorkflow({version,format,route})?cycle(version,route).map(x=>x[0]):[]}
export function workflowGraph(format,version,route){
 const c=supportedWorkflow({format,version,route})?cycle(version,route):null;
 return c?c.map(([id,agent,gate],i)=>({id,deps:i?[c[i-1][0]]:[],gate})):[];
}
// Safe V7 evidence summaries, never private script/audio/QA quote bytes.
function reviewShort(run,out){
 const q=run.short_review;if(!plain(q)||Object.keys(q).some(k=>!['reference','draft','voice','qa'].includes(k)))fail();
 const review={};
 if(q.reference!==undefined){const r=q.reference;if(!exact(r,['report_sha256','analysis_sha256'])||!nonzero(r.report_sha256,64)||!(out.intake.source_kind==='reference'?nonzero(r.analysis_sha256,64):r.analysis_sha256===null))fail();review.reference={...r}}
 if(q.draft!==undefined){const d=q.draft,files=['script.md','voice-direction.md','beat-sheet.json','gemini-prompt.md'];if(!exact(d,['schema','draft_sha256','files','language','word_count','target_duration_seconds','estimated_duration_seconds','beat_count','timing_status'])||d.schema!==1||!nonzero(d.draft_sha256,64)||!exact(d.files,files)||!files.every(k=>nonzero(d.files[k],64))||typeof d.language!=='string'||!d.language.trim()||d.language.length>64||!integer(d.word_count,1)||!integer(d.beat_count,1)||!range(d.target_duration_seconds,30,45)||!range(d.estimated_duration_seconds,30,45)||d.timing_status!=='estimated')fail();review.draft={...d,files:Object.fromEntries(files.map(k=>[k,d.files[k]]))}}
 if(q.voice!==undefined){const v=q.voice;if(!exact(v,['audio_sha256','alignment_sha256','report_sha256','reviewer','revision','at'])||!['audio_sha256','alignment_sha256','report_sha256'].every(k=>nonzero(v[k],64))||!canonicalHandoffAgent(v.reviewer)||v.reviewer!==out.steps['03-production']?.agent||v.reviewer===out.steps['02-voiceover']?.agent||!integer(v.revision,1)||v.revision>=run.revision||!timestamp(v.at))fail();review.voice={...v}}
 if(q.qa!==undefined){const a=q.qa,fields=['report_sha256','scope_sha256','quote_sha256','reviewer','at','revision'];if(!exact(a,fields)||!nonzero(a.report_sha256,64)||!nonzero(a.scope_sha256,64)||!nonzero(a.quote_sha256,64)||!['Owner','Claude'].includes(a.reviewer)||a.reviewer==='Claude'&&out.steps['03-production']?.agent==='Claude'||!timestamp(a.at)||!integer(a.revision,1)||a.revision>=run.revision)fail();review.qa=Object.fromEntries(fields.map(k=>[k,a[k]]))}
 if(out.steps['01-reference'].state==='done'&&review.reference?.report_sha256!==out.steps['01-reference'].report_sha256)fail();
 const started=id=>['claimed','done'].includes(out.steps[id].state);
 if(started('02-voiceover')&&(!review.reference||!review.draft))fail();
 const verified=(type)=>out.artifacts.filter(a=>a.type===type&&a.verified===true);
 const voice=verified('narration'),video=verified('final_video'),times=verified('timestamps');
 if((out.steps['02-voiceover'].state==='done'||started('03-production'))&&(voice.length!==1||!voice[0].short_contract))fail();
 if(out.steps['03-production'].state==='done'||started('04-upload')){if(!review.qa||!review.voice||review.voice.audio_sha256!==voice[0]?.short_contract?.audio_sha256||review.voice.alignment_sha256!==voice[0]?.short_contract?.alignment_sha256||video.length!==1||times.length!==1||verified('thumbnail').length!==1||!video[0].short_contract||!times[0].short_contract||!voice[0]?.short_contract||[video[0],times[0]].some(a=>a.short_contract.audio_sha256!==voice[0].short_contract.audio_sha256||a.short_contract.alignment_sha256!==voice[0].short_contract.alignment_sha256))fail()}
 for(const a of out.artifacts)if(a.short_contract&&(!review.draft||a.short_contract.draft_sha256!==review.draft.draft_sha256||a.short_contract.script_sha256!==review.draft.files['script.md']))fail();
 return review;
}
function shortArtifact(a){
 const c=a.short_contract,keys=['schema','draft_sha256','script_sha256','audio_sha256','alignment_sha256','actual_duration_seconds','codec','sample_rate_hz','channels','word_count','beat_count','decoded_rms_dbfs','decoded_peak_dbfs','clipping_samples','silence_seconds','leading_silence_seconds','trailing_silence_seconds','alignment_status','listening_review','timing_status'];
 if(!plain(c)||c.schema!==1||!keys.slice(1,5).every(k=>nonzero(c[k],64))||!range(c.actual_duration_seconds,30,45)||typeof c.codec!=='string'||!/^[a-zA-Z0-9_+-]{1,64}$/.test(c.codec)||!integer(c.sample_rate_hz,1)||!integer(c.channels,1)||!integer(c.word_count,1)||!integer(c.beat_count,1)||!range(c.decoded_rms_dbfs,-120,0)||!range(c.decoded_peak_dbfs,-120,0)||c.clipping_samples!==0||!range(c.silence_seconds,0,c.actual_duration_seconds)||!range(c.leading_silence_seconds,0,.5)||!range(c.trailing_silence_seconds,0,.75)||c.alignment_status!=='audio-derived'||c.listening_review!=='attested'||c.timing_status!=='measured')fail();
 if(a.type==='final_video'){if(!nonzero(c.video_sha256,64)||c.width!==1080||c.height!==1920||!range(c.actual_video_duration_seconds,30,45)||Math.abs(c.actual_video_duration_seconds-c.actual_duration_seconds)>.25)fail();if(!['video_codec','video_audio_codec'].every(k=>typeof c[k]==='string'&&/^[a-zA-Z0-9_+-]{1,64}$/.test(c[k]))||c.technical_timing_status!=='measured'||c.visual_playback_review!=='required')fail();keys.push('video_sha256','width','height','actual_video_duration_seconds','video_codec','video_audio_codec','technical_timing_status','visual_playback_review')}
 else if(!['narration','timestamps'].includes(a.type))fail();
 if(!exact(c,keys))fail();return Object.fromEntries(keys.map(k=>[k,c[k]]));
}
// Long and Clip proof summaries retain measured scalars/opaque hashes only.
const mediaFields=['video_sha256','width','height','frame_rate','actual_video_duration_seconds','video_codec','video_audio_codec','technical_timing_status'];
const takesFields=['schema','draft_sha256','script_sha256','takes_manifest_sha256','take_count','chapter_count','actual_total_duration_seconds'];
const longVoiceFields=[...takesFields,'audio_sha256','actual_duration_seconds','sample_rate_hz','channels','codec','decoded_peak_dbfs','decoded_rms_dbfs','leading_silence_seconds','trailing_silence_seconds','silence_seconds','alignment_sha256','word_count','beat_count','alignment_status','audio_review','timing_status'];
const sourceFields=['schema','source_receipt_sha256','source_sha256','source_duration_seconds','source_start_seconds','source_end_seconds','skill_sha256','rights_status'];
const codec=v=>typeof v==='string'&&/^[a-zA-Z0-9_+-]{1,64}$/.test(v);
const seconds=(x,max=1500)=>range(x,.001,max);
function mediaProof(c,w,h,min,max){if(!nonzero(c.video_sha256,64)||c.width!==w||c.height!==h||!range(c.actual_video_duration_seconds,min,max)||!codec(c.video_codec)||!codec(c.video_audio_codec)||c.technical_timing_status!=='measured'||typeof c.frame_rate!=='string'||!/^\d{1,10}(?:\/\d{1,10})?$/.test(c.frame_rate))fail();const [a,b=1]=c.frame_rate.split('/').map(Number);if(!(b>0&&a/b>0&&a/b<=120))fail()}
function sourceProof(c){const fields=own(c||{},'source_url_sha256')?[...sourceFields,'source_url_sha256']:sourceFields;if(!exact(c,fields)||own(c,'source_url_sha256')&&!nonzero(c.source_url_sha256,64)||c.schema!==1||!['source_receipt_sha256','source_sha256','skill_sha256'].every(k=>nonzero(c[k],64))||!seconds(c.source_duration_seconds,86400)||!range(c.source_start_seconds,0,c.source_duration_seconds)||!range(c.source_end_seconds,c.source_start_seconds,c.source_duration_seconds)||c.source_end_seconds-c.source_start_seconds<30||c.rights_status!=='attested')fail();return Object.fromEntries(fields.map(k=>[k,c[k]]))}
function formatArtifact(a,version){const c=a.format_contract;if(!plain(c)||c.schema!==1)fail();
 if(version===9){const srcKeys=own(c,'source_url_sha256')?[...sourceFields,'source_url_sha256']:sourceFields,fields=[...srcKeys,...mediaFields,'qa_sha256','visual_playback_review'];if(a.type!=='final_video'||!exact(c,fields)||!nonzero(c.qa_sha256,64)||c.visual_playback_review!=='attested')fail();sourceProof(Object.fromEntries(srcKeys.map(k=>[k,c[k]])));mediaProof(c,1080,1920,30,50);if(c.source_sha256===c.video_sha256)fail();return Object.fromEntries(fields.map(k=>[k,c[k]]))}
 let fields;if(a.type==='narration_takes')fields=takesFields;else if(['narration','timestamps'].includes(a.type))fields=longVoiceFields;else if(a.type==='final_video')fields=[...longVoiceFields,...mediaFields,'captions_sha256','chapter_times_sha256','qa_sha256','visual_playback_review'];else fail();
 if(!(exact(c,fields)||exact(c,[...fields,'take_sha256s'])&&Array.isArray(c.take_sha256s)&&c.take_sha256s.length===c.take_count&&c.take_sha256s.every(x=>nonzero(x,64)))||!['draft_sha256','script_sha256','takes_manifest_sha256'].every(k=>nonzero(c[k],64))||!integer(c.take_count,1)||c.take_count>5000||!integer(c.chapter_count,1)||c.chapter_count>c.take_count||!seconds(c.actual_total_duration_seconds))fail();
 if(a.type!=='narration_takes'&&(!['audio_sha256','alignment_sha256'].every(k=>nonzero(c[k],64))||!seconds(c.actual_duration_seconds)||!integer(c.sample_rate_hz,1)||!integer(c.channels,1)||!codec(c.codec)||!range(c.decoded_peak_dbfs,-120,0)||!range(c.decoded_rms_dbfs,-120,0)||!['leading_silence_seconds','trailing_silence_seconds','silence_seconds'].every(k=>range(c[k],0,c.actual_duration_seconds))||!integer(c.word_count,1)||!integer(c.beat_count,1)||c.alignment_status!=='audio-derived'||c.audio_review!=='attested'||c.timing_status!=='measured'))fail();
 if(a.type==='final_video'){mediaProof(c,1920,1080,.001,1500);if(!['captions_sha256','chapter_times_sha256','qa_sha256'].every(k=>nonzero(c[k],64))||c.visual_playback_review!=='attested'||c.actual_video_duration_seconds+.25<c.actual_duration_seconds)fail()}
 return Object.fromEntries(fields.map(k=>[k,c[k]]));
}
function reviewFormat(run,out){
 const q=run.format_review;if(!plain(q)||Object.keys(q).some(k=>!(run.version===9?['source','qa']:run.route==='topic'?['research','draft','voice','qa']:['reference','draft','voice','qa']).includes(k)))fail();
 const review={},first=workflowStepIds(run.format,run.version,run.route)[0],started=id=>['claimed','done'].includes(out.steps[id]?.state),done=id=>out.steps[id]?.state==='done',verified=kind=>out.artifacts.filter(a=>a.type===kind&&a.verified===true);
 if(q.source!==undefined){review.source=sourceProof(q.source);if(out.intake.source_kind==='clip_source'&&(!review.source.source_url_sha256||typeof run.reference==='string'&&publicDigest(run.reference)!==review.source.source_url_sha256))fail()}
 for(const k of ['research','reference'])if(q[k]!==undefined){const r=q[k];if(!exact(r,['report_sha256','analysis_sha256'])||!nonzero(r.report_sha256,64)||!nonzero(r.analysis_sha256,64))fail();review[k]={...r}}
 if(q.draft!==undefined){const d=q.draft,files=['script.md','chapters.json','voice-direction.md','beat-sheet.json','gemini-prompt.md'];if(!exact(d,['schema','draft_sha256','files','language','word_count','chapter_count','beat_count','target_duration_seconds','estimated_duration_seconds','timing_status'])||d.schema!==1||!nonzero(d.draft_sha256,64)||!exact(d.files,files)||!files.every(k=>nonzero(d.files[k],64))||typeof d.language!=='string'||!d.language.trim()||d.language.length>64||!['word_count','chapter_count','beat_count'].every(k=>integer(d[k],1))||!seconds(d.target_duration_seconds)||!seconds(d.estimated_duration_seconds)||d.timing_status!=='estimated')fail();review.draft={...d,files:Object.fromEntries(files.map(k=>[k,d.files[k]]))}}
 if(q.voice!==undefined){const a=q.voice,fields=['audio_sha256','alignment_sha256','takes_manifest_sha256','draft_sha256','proof_sha256','reviewer','revision','at'];if(!exact(a,fields)||!fields.slice(0,5).every(k=>nonzero(a[k],64))||!canonicalHandoffAgent(a.reviewer)||a.reviewer!==out.steps[run.route==='topic'?'04-assembly':'03-production']?.agent||a.reviewer===out.steps[run.route==='topic'?'03-voiceover':'02-voiceover']?.agent||!integer(a.revision,1)||a.revision>=run.revision||!timestamp(a.at))fail();review.voice=Object.fromEntries(fields.map(k=>[k,a[k]]))}
 if(q.qa!==undefined){const a=q.qa,fields=['report_sha256','private_review_sha256','scope_sha256','quote_sha256','reviewer','revision','at'];if(!exact(a,fields)||!fields.slice(0,4).every(k=>nonzero(a[k],64))||!['Owner','Claude'].includes(a.reviewer)||a.reviewer==='Claude'&&out.steps[run.version===9?'01-autoclip':run.route==='topic'?'05-render':'03-production']?.agent==='Claude'||!integer(a.revision,1)||a.revision>=run.revision||!timestamp(a.at))fail();review.qa=Object.fromEntries(fields.map(k=>[k,a[k]]))}
 if(run.version===9){if((done(first)||started('02-upload'))&&(!review.source||out.approvals.topic!=='approved'||!out.intake.topic_confirmed))fail();if(done(first)||started('02-upload')){const v=verified('final_video');if(v.length!==1||!v[0].format_contract||!review.qa||[...sourceFields,'source_url_sha256'].some(k=>v[0].format_contract[k]!==review.source?.[k]))fail()}return review}
 const branch=run.route==='topic',head=branch?'research':'reference',vstep=branch?'03-voiceover':'02-voiceover',assembly=branch?'04-assembly':'03-production',render=branch?'05-render':'03-production',upload=branch?'06-upload':'04-upload';
 if(done(first)&&review[head]?.report_sha256!==out.steps[first].report_sha256)fail();
 if(workflowStepIds(run.format,run.version,run.route).slice(1).some(id=>started(id))&&out.approvals.topic!=='approved')fail();
 if(done(branch?'02-storyboard':'01-reference')&&(!review.draft||out.approvals.topic!=='approved'||out.approvals.storyline!=='approved'))fail();
 if(started(vstep)&&out.approvals.storyline!=='approved')fail();
 if(started(vstep)&&(!review[head]||!review.draft))fail();
 const takes=verified('narration_takes'),voice=verified('narration'),times=verified('timestamps'),video=verified('final_video');
 if(done(vstep)||started(assembly)){if(takes.length!==1||!takes[0].format_contract)fail()}
 for(const a of out.artifacts)if(a.format_contract&&(!review.draft||a.format_contract.draft_sha256!==review.draft.draft_sha256||a.format_contract.script_sha256!==review.draft.files['script.md']||takes.length===1&&a.format_contract.takes_manifest_sha256!==takes[0].format_contract?.takes_manifest_sha256))fail();
 if(done(assembly)||branch&&started(render)||started(upload)){if(!review.voice||voice.length!==1||times.length!==1||!voice[0].format_contract||!times[0].format_contract||['audio_sha256','alignment_sha256','takes_manifest_sha256','draft_sha256'].some(k=>review.voice[k]!==voice[0].format_contract[k]||times[0].format_contract[k]!==voice[0].format_contract[k]))fail()}
 if(done(render)||started(upload)){if(!review.qa||video.length!==1||!video[0].format_contract||verified('thumbnail').length!==1||['audio_sha256','alignment_sha256','takes_manifest_sha256','draft_sha256'].some(k=>video[0].format_contract[k]!==voice[0]?.format_contract?.[k]))fail()}
 return review;
}
// Only the enum crosses the public projection boundary. This verifies
// canonical registration and approved draft hashes, never physical Drive
// bytes, links, names or receipts. Legacy detached runs are not subject to
// the controller's owned-native private handoff requirement.
export function draftHandoffProjection(state,registry){
 if(state?.format==='clip'||!Object.hasOwn(state||{},'creation_instance'))return 'not_required';
 const ci=state.creation_instance,producer=state.format==='video'&&state.route==='topic'?'02-storyboard':'01-reference';
 const required=state[state.format==='short'?'short_review':'format_review']?.draft?.files,rows=registry?.handoff_packages??[];
 if(!hex(ci,32)||!['claimed','blocked','done'].includes(state.steps?.[producer]?.state)||!plain(required)||!Object.keys(required).length||!Object.values(required).every(v=>hex(v,64))||!Array.isArray(rows)||rows.length>128)return 'missing';
 const name=v=>typeof v==='string'&&v.length>0&&v.length<=160&&v.split('/').every(part=>validID(part,/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/)&&!part.includes('..')&&!part.endsWith('.')&&part.toLowerCase()!=='auth.subhajitkey'&&!/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i.test(part)&&!/(?:auth[._-]?(?:key|token)|secret|credential|password|\.key$|\.pem$|\.env$)/i.test(part));
 const seen=new Set(),byDigest=new Map();let matches=false;
 const legacy=['pipeline','run','creation_instance','step','sha256','md5','size','files'];
 for(const row of rows){
  if(!(exact(row,legacy)||exact(row,[...legacy,'claimed_at','receipt_version']))||row.pipeline!=='video'||row.run!==state.run||row.creation_instance!==ci||typeof row.step!=='string'||!Object.hasOwn(state.steps||{},row.step)||!hex(row.sha256,64)||!hex(row.md5,32)||!Number.isSafeInteger(row.size)||row.size<4||row.size>1048576||!plain(row.files)||!Object.keys(row.files).length||Object.keys(row.files).length>128||!Object.entries(row.files).every(([k,v])=>name(k)&&hex(v,64)))return 'missing';
  if(own(row,'claimed_at')&&(row.receipt_version!==2||typeof row.claimed_at!=='string'||!row.claimed_at||row.claimed_at!==state.steps[row.step]?.claimed_at))return 'missing';
  const names=Object.keys(row.files).map(k=>k.toLowerCase()),folded=new Set(names);
  if(folded.size!==names.length||names.some(k=>k.split('/').some((_,i,parts)=>i>0&&folded.has(parts.slice(0,i).join('/')))))return 'missing';
  const key=row.step+':'+row.sha256,content=canon([row.md5,row.size,row.files]);
  if(seen.has(key)||byDigest.has(row.sha256)&&byDigest.get(row.sha256)!==content)return 'missing';
  seen.add(key);byDigest.set(row.sha256,content);
  if(row.step===producer&&Object.entries(required).every(([k,v])=>row.files[k]===v))matches=true;
 }
 return matches?'registered':'missing';
}
// The display-only projection cannot certify source bytes, provider delivery or
// publishing authorization. The real uploader independently reads the exact
// canonical private receipt and current storage object before any action.
const reviewKeys=['schema','creation_instance','reviewed_head','reviewed_revision','claim_epoch','media_sha256','media_size','qa_scope_sha256','approval_scope_sha256','evidence_sha256','metadata_sha256','metadata_package_sha256','report_sha256','upstream_reports_sha256','reviewer','at','verdict'];
export function publicationProjection(state,registry){
 const graph=workflowStepIds(state?.format,state?.version,state?.route),last=graph.at(-1),render=graph.at(-2),v=state?.steps?.[last];
 if(!last||!plain(v))fail();
 const mode=state.publication,review=exact(mode,['mode'])&&mode.mode==='review';
 if(mode?.mode==='review'&&!review)fail();
 if(!review){
  // Modern unstarted final stages require owner approval for review, not an
  // agent upload. Existing historical claims/receipts retain their legacy labels.
  return hex(state.creation_instance,32)&&['pending','blocked'].includes(v.state)&&!own(v,'claimed_at')?{final_review:'pending'}:{};
 }
 const out={publication:{mode:'review'},final_review:'unverified'};
 if(v.state!=='done')return {...out,final_review:own(state,'final_review')?'unverified':'pending'};
 const q=state.final_review,ci=state.creation_instance,rows=registry?.artifacts,logs=state.approval_log,packages=registry?.handoff_packages;
 if(!hex(ci,32)||!exact(q,reviewKeys)||q.schema!==1||q.verdict!=='verified'||q.creation_instance!==ci||!nonzero(q.reviewed_head,40)||!integer(q.reviewed_revision,1)||q.reviewed_revision+1!==state.revision||!reviewKeys.filter(k=>k.endsWith('_sha256')).every(k=>nonzero(q[k],64))||!integer(q.media_size,1)||!timestamp(q.claim_epoch)||!timestamp(q.at)||q.claim_epoch!==v.claimed_at||q.at!==v.updated||q.report_sha256!==v.report_sha256||q.reviewer!==state.manual_assignments?.[last]?.agent||q.reviewer===state.manual_assignments?.[render]?.agent||!canonicalHandoffAgent(q.reviewer)||state.approvals?.final!=='approved')return out;
 if(!Array.isArray(rows)||rows.length>250||!Array.isArray(logs)||logs.length>1000||!Array.isArray(packages)||packages.length>128)return out;
 const media=rows.filter(x=>x?.type==='final_video'&&x.verified===true),qa=state[state.format==='short'?'short_review':'format_review']?.qa,approval=logs.findLast(x=>x?.gate==='final');
 const reports=Object.fromEntries(graph.slice(0,-1).map(id=>[id,state.steps?.[id]?.report_sha256]));
 if(media.length!==1||media[0].sha256!==q.media_sha256||media[0].size!==q.media_size||(media[0][state.format==='short'?'short_contract':'format_contract']?.video_sha256)!==q.media_sha256||qa?.scope_sha256!==q.qa_scope_sha256||approval?.scope_sha256!==q.approval_scope_sha256||!graph.slice(0,-1).every(id=>state.steps[id]?.state==='done'&&nonzero(reports[id],64))||publicDigest(canon(reports))!==q.upstream_reports_sha256)return out;
 const legacy=['pipeline','run','creation_instance','step','sha256','md5','size','files','claimed_at','receipt_version'];
 const receipt=packages.filter(x=>exact(x,legacy)&&x.receipt_version===2&&x.pipeline==='video'&&x.run===state.run&&x.creation_instance===ci&&x.step===last&&x.sha256===q.metadata_package_sha256&&nonzero(x.md5,32)&&integer(x.size,4)&&x.size<=1048576&&x.claimed_at===q.claim_epoch&&exact(x.files,['upload-metadata.json'])&&x.files['upload-metadata.json']===q.metadata_sha256);
 if(receipt.length!==1)return out;
 return {...out,final_review:'verified'};
}
function projectManual(run){
 const referenceId=workflowStepIds(run.format,run.version,run.route)[0];
 if(!plain(run.steps)||!plain(run.manual_assignments)||!exact(run.manual_assignments,Object.keys(run.steps))||!Object.keys(run.steps).length||Object.keys(run.steps).length>12||!integer(run.revision,1)||!['short','video','clip'].includes(run.format)||typeof run.run!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(run.run)||typeof run.topic!=='string'||[...run.topic].length>10000||!plain(run.approvals)||!Array.isArray(run.artifacts)||run.artifacts.length>250)fail();
 if(!exact(run.steps,workflowStepIds(run.format,run.version,run.route))||!plain(run.intake))fail();
 const logs=run.assignment_log===undefined?[]:run.assignment_log;if(!Array.isArray(logs)||logs.length>1000||logs.some(x=>!plain(x)))fail();
 const out={run:run.run,topic:run.topic,format:run.format,version:run.version,...(run.version===8?{route:run.route}:{})};
 if(run.minutes!==undefined){if(run.minutes!==null&&!range(run.minutes,0,run.version===8?25:20))fail();out.minutes=run.minutes}
 out.revision=run.revision;out.steps={};out.approvals={};out.manual_assignments={};out.assignment_log=[];
 if(run.visual_quality!==undefined)out.visual_quality=projectVisualQuality(run.visual_quality,run.format);
 if(run.publication!==undefined){if(!exact(run.publication,['mode'])||run.publication.mode!=='review'||run.final_review===undefined)fail();out.publication={mode:'review'}}
 if(run.final_review!==undefined){const last=workflowStepIds(run.format,run.version,run.route).at(-1),v=run.steps[last];if(!['pending','verified','unverified'].includes(run.final_review)||run.final_review==='verified'&&(!out.publication||v.state!=='done'||run.approvals.final!=='approved')||run.final_review==='unverified'&&!out.publication||run.final_review==='pending'&&v.state==='done'||!out.publication&&(run.final_review!=='pending'||!['pending','blocked'].includes(v.state)||own(v,'claimed_at')))fail();out.final_review=run.final_review}
 if(run.draft_handoff!==undefined){if(!['registered','missing','not_required'].includes(run.draft_handoff)||run.format==='clip'&&run.draft_handoff!=='not_required'||run.draft_handoff==='registered'&&!['claimed','blocked','done'].includes(run.steps[run.format==='video'&&run.route==='topic'?'02-storyboard':'01-reference']?.state))fail();out.draft_handoff=run.draft_handoff}
 for(const [k,v] of Object.entries(run.approvals)){if(!['topic','storyline','render','final'].includes(k)||!['pending','approved'].includes(v))fail();out.approvals[k]=v}
 if(run.version===9&&(run.render_backend!==undefined||!exact(run.approvals,['topic','final'])))fail();
 if(run.version===8&&!exact(run.approvals,['topic','storyline','render','final']))fail();
 if(run.approvals.render==='approved'&&run.render_backend!=='internal')fail();
 if(run.render_backend!==undefined){if(run.render_backend!=='internal')fail();out.render_backend=run.render_backend}
 for(const [id,s] of Object.entries(run.steps)){
  if(!validID(id,stepPattern)||!plain(s)||!states.has(s.state))fail();
  const a=run.manual_assignments[id],step={state:s.state};
  if(a!==null){
   const external=a?.mode==='manual_external',fields=external?manualRecFields:recFields,digests=['input_digest','receipt_sha256','owner_quote_sha256',...(external?[]:['capability_digest'])];
   if(!exact(a,fields)||!agents.has(a.agent)||run.version>=7&&!assignmentAgentAllowed(run.version,id,run.route,a.agent,external)||!hex(a.source_head,40)||!digests.every(k=>hex(a[k],64))||!integer(a.source_revision,1)||a.source_revision>run.revision||!integer(a.selection_revision,1)||!integer(a.iat)||!integer(a.exp)||a.exp<=a.iat||a.exp-a.iat>300||!timestamp(a.at))fail();
   const confirmation='Full Access confirmed manual handoff of '+id+' to '+a.agent+' at revision '+a.source_revision;
   if(external&&(a.source_revision>=run.revision||publicDigest(confirmation)!==a.owner_quote_sha256))fail();
   const log=logs.findLast(x=>x.step===id);
   if(!log||log.policy!==(external?'manual-external-v5':'manual-v5')||log.to!==a.agent||log.source_revision!==a.source_revision||log.receipt_sha256!==a.receipt_sha256||log.at!==a.at)fail();
   if(own(log,'quote')){if(typeof log.quote!=='string'||!log.quote.trim()||publicDigest(log.quote)!==a.owner_quote_sha256||(external&&log.quote!==confirmation))fail()}else if(!exact(log,logFields))fail();
   out.manual_assignments[id]=Object.fromEntries(fields.map(k=>[k,a[k]]));
   out.assignment_log.push(Object.fromEntries(logFields.map(k=>[k,log[k]])));
  }else out.manual_assignments[id]=null;
  if(['claimed','done','blocked'].includes(s.state)&&a===null)fail();
  if(['claimed','done'].includes(s.state)&&(typeof s.agent!=='string'||![a.agent,...a.agent.split('/')].some(name=>name.toLowerCase()===s.agent.trim().toLowerCase())))fail();
  if(a!==null)step.agent=a.agent;
  for(const key of ['claimed_at','updated'])if(own(s,key)){if(!timestamp(s[key]))fail();step[key]=s[key]}
  if(own(s,'report_sha256')){if(!hex(s.report_sha256,64))fail();step.report_sha256=s.report_sha256}
  out.steps[id]=step;
 }
 if(run.intake!==undefined){
  const i=run.intake;
  if(!plain(i)||i.version!==2||typeof i.topic_confirmed!=='boolean'||i.topic_confirmed!==!!run.topic.trim()||!(i.direction_authorized===true||typeof i.direction_authorized==='string'&&i.direction_authorized.trim()))fail();
  if(own(i,'topic_quote')&&(typeof i.topic_quote!=='string'||!i.topic_quote.trim()))fail();
  if(!['topic','reference','clip_source'].includes(i.source_kind)||i.source_kind==='reference'&&run.format==='clip'||i.source_kind==='clip_source'&&run.format!=='clip')fail();
  if(run.version===8&&i.source_kind!==run.route||run.version===9&&!['clip_source','topic'].includes(i.source_kind))fail();
  out.intake={version:i.version,topic_confirmed:i.topic_confirmed,direction_authorized:true,source_kind:i.source_kind};
 }
 if(run.creative!==undefined){
  if(!['short','video'].includes(run.format)||!plain(run.creative))fail();
  const {style_manifest,...controls}=run.creative;
  const c=projectCreative(controls),ref=out.steps[referenceId];
  if(Object.keys(c).length===1&&ref?.state==='done')fail();
  if(style_manifest!==undefined){if(c.mode!=='reference'||!c.presets||!out.intake)fail();c.style_manifest=pinnedManifest(style_manifest,c.presets,ref)}
  else if(out.intake&&c.mode==='reference'&&ref?.state==='done')fail();
  out.creative=c;
 }
 {
  const intake=out.intake,ref=out.steps[referenceId];
  if(run.format==='clip'&&out.creative!==undefined||run.format!=='clip'&&(!out.creative||(intake.source_kind==='reference')!==(out.creative.mode==='reference')))fail();
  if(ref.state==='done'&&(!ref.report_sha256||intake.source_kind==='topic'&&!intake.topic_confirmed))fail();
  for(const node of workflowGraph(run.format,run.version,run.route))if(node.id!==referenceId&&['claimed','done'].includes(out.steps[node.id].state)&&(!intake.topic_confirmed||node.deps.some(d=>out.steps[d].state!=='done')||node.gate&&out.approvals[node.gate]!=='approved'))fail();
 }
 out.artifacts=run.artifacts.map(a=>{
  if(!plain(a)||typeof a.type!=='string'||!/^[a-z][a-z0-9_]{0,63}$/.test(a.type))fail();
  const x={type:a.type};if(a.verified!==undefined){if(typeof a.verified!=='boolean')fail();x.verified=a.verified}if(a.duration!==undefined){if(a.duration!==null&&!range(a.duration,0,Number.MAX_SAFE_INTEGER))fail();x.duration=a.duration}if(run.version===7&&a.short_contract!==undefined)x.short_contract=shortArtifact(a);if(run.version>=8&&a.format_contract!==undefined)x.format_contract=formatArtifact(a,run.version);return x;
 });
 if(run.version===7)out.short_review=reviewShort(run,out);
 if(run.version>=8)out.format_review=reviewFormat(run,out);
 return out;
}

// Only public, bounded renderer controls may cross into the shared run view.
// Any new input shape must be deliberately added here and in exact_snapshot.py.
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>own(v,k));
const range=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const fail=()=>{throw Error('Invalid creative run projection')};
const validID=(v,re)=>typeof v==='string'&&re.exec(v)?.[0]===v;
export function projectRunCreative(run){
 if(!supportedWorkflow(run))fail();
 return projectManual(run);
}
