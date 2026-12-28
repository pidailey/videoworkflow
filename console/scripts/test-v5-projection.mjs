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
