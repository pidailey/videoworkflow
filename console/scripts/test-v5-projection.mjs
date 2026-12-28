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
const base={run:'synthetic-v5',topic:'',format:'short',version:5,revision:2,approvals:{topic:'pending'},steps:{'05-reference':{state:'pending',note:'PRIVATE reference note'},'01-research':{state:'pending'}},manual_assignments:{'05-reference':null,'01-research':null},intake:{version:1,topic_confirmed:false,direction_authorized:privateQuote},reference:'https://example.test/private-reference',creative:{mode:'reference'},artifacts:[{type:'final_video',file:'PRIVATE.mp4',location:'https://example.test/private-file',verified:false}]};
let p=projectRunCreative(base);assert.equal(p.version,5);assert.equal(p.topic,'');assert.equal(p.manual_assignments['05-reference'],null);assert.deepEqual(p.assignment_log,[]);assert(!JSON.stringify(p).includes('PRIVATE'));assert(!JSON.stringify(p).includes('example.test'));assert.deepEqual(projectRunCreative(p),p);
const selected=structuredClone(base);selected.manual_assignments['05-reference']=rec;selected.assignment_log=[{step:'05-reference',from:null,to:rec.agent,quote:privateQuote,at:stamp,policy:'manual-v5',source_revision:1,receipt_sha256:rec.receipt_sha256}];selected.steps['05-reference']={state:'done',agent:'Muse',updated:stamp,report_sha256:report};selected.creative={...controls,style_manifest:{...core,digest:sha(canonical(core))}};
p=projectRunCreative(selected);assert.equal(p.steps['05-reference'].agent,'Muse/Subhajit');assert.equal(p.creative.style_manifest.digest,selected.creative.style_manifest.digest);assert.equal(p.assignment_log[0].quote,undefined);assert.deepEqual(projectRunCreative(p),p);
for(const change of [r=>r.assignment_log[0].quote='mismatched',r=>r.creative.style_manifest.digest='9'.repeat(64),r=>r.creative.style_manifest.records.style.path='PRIVATE',r=>delete r.creative.style_manifest,r=>r.steps['05-reference'].report_sha256='f'.repeat(64),r=>r.manual_assignments['05-reference']=null,r=>r.manual_assignments['05-reference'].exp=999,r=>r.steps['05-reference'].agent='Claude',r=>r.manual_assignments['extra']=null]){
 const r=structuredClone(selected);change(r);assert.throws(()=>projectRunCreative(r),/Invalid creative run projection/);
}
// The distinct external mode is durable after the signing window, never
// contains a capability claim, and still requires a matching authorization.
const ext=structuredClone(base),extQuote='Full Access confirmed manual handoff of 05-reference to Gemini at revision 1';
const {capability_digest,...rest}=rec;const external={...rest,agent:'Gemini',mode:'manual_external',owner_quote_sha256:sha(extQuote)};
ext.manual_assignments['05-reference']=external;
ext.assignment_log=[{step:'05-reference',from:null,to:'Gemini',quote:extQuote,at:stamp,policy:'manual-external-v5',source_revision:1,receipt_sha256:external.receipt_sha256}];
const ep=projectRunCreative(ext);
assert.equal(ep.manual_assignments['05-reference'].mode,'manual_external');
assert.equal(ep.manual_assignments['05-reference'].capability_digest,undefined);
assert.equal(ep.assignment_log[0].quote,undefined);
assert.equal(ep.steps['05-reference'].state,'pending');
assert.equal(manualAssignment(ep,'05-reference').agent,'Gemini');
assert.equal(manualReady(ep,'05-reference',999999),true);
assert.deepEqual(projectRunCreative(ep),ep);
for(const change of [r=>r.assignment_log[0].policy='manual-v5',r=>r.manual_assignments['05-reference'].capability_digest=capability_digest,
 r=>r.manual_assignments['05-reference'].mode='unknown',r=>r.assignment_log[0].quote='Wrong',r=>r.manual_assignments['05-reference'].exp=999]){
 const r=structuredClone(ext);change(r);assert.throws(()=>projectRunCreative(r),/Invalid creative run projection/);
}
const v4={...base,version:4,creative:{mode:'reference'}};assert.deepEqual(projectRunCreative(v4).creative,{mode:'reference'});
console.log('PASS v5 safe projection: all unassigned, private field redaction, exact manual authorization+style digest, alias, idempotence, malformed rejection, legacy v4');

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
console.log('PASS v6 exact graph and required intake across topic/reference/clip, manifest bound to 01 and manual receipt bound to actual ID, old ID/missing stage/skip/malformed intake rejected');
