import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {statusFor} from '../worker/studio.js';
import {projectSharedRuns} from '../worker/workflow-portal.js';
const now=Math.floor(Date.now()/1000),at=new Date().toISOString(),hex='a'.repeat(64);
const v5={run:'manual-v5',version:5,revision:2,format:'short',steps:{'01-research':{state:'pending',agent:'Gemini'}},agent_overrides:{'01-research':'ChatGPT'},manual_assignments:{'01-research':null},assignment_log:[]};
const view=s=>statusFor(s).steps[0],shared=s=>projectSharedRuns(JSON.stringify({runs:[s]})).runs[0].steps[0];
assert.equal(view(v5).agent,'Unassigned');assert.equal(view(v5).ready,false);assert.equal(shared(v5).agent,'Unassigned');
assert.equal(view({...v5,version:4}).agent,'Gemini');assert.equal(shared({...v5,version:4}).agent,'Gemini');
const a={agent:'Muse/Subhajit',source_head:'b'.repeat(40),source_revision:1,selection_revision:1,input_digest:hex,capability_digest:hex,receipt_sha256:hex,owner_quote_sha256:hex,iat:now-5,exp:now+60,at};
v5.manual_assignments['01-research']=a;
assert.equal(view(v5).agent,'Unassigned','without matching audit event projection fails closed');
v5.assignment_log.push({step:'01-research',from:null,to:a.agent,quote:'PRIVATE_OWNER_QUOTE',at,policy:'manual-v5',source_revision:1,receipt_sha256:hex});
assert.equal(view(v5).agent,'Muse/Subhajit');assert.equal(view(v5).ready,true);assert.equal(shared(v5).agent,'Muse/Subhajit');assert(!JSON.stringify(shared(v5)).includes('PRIVATE_OWNER_QUOTE')&&!JSON.stringify(shared(v5)).includes(hex));
a.exp=now-1;assert.equal(view(v5).ready,false);assert.equal(view(v5).agent,'Muse/Subhajit');v5.steps['01-research'].state='ready';assert.equal(shared(v5).state,'pending');
const m=structuredClone(v5);
m.steps['01-research'].state='pending';m.manual_assignments['01-research']={...a,mode:'manual_external'};
delete m.manual_assignments['01-research'].capability_digest;
m.assignment_log[0].policy='manual-external-v5';
m.assignment_log[0].quote='Full Access confirmed manual handoff of 01-research to Muse/Subhajit at revision 1';
m.manual_assignments['01-research'].owner_quote_sha256=createHash('sha256').update(m.assignment_log[0].quote).digest('hex');
assert.equal(view(m).agent,'Muse/Subhajit');assert.equal(view(m).ready,true,'manual handoff durable beyond receipt consumption TTL');
assert.equal(shared(m).agent,'Muse/Subhajit');assert.equal(shared(m).state,'pending');
m.manual_assignments['01-research'].capability_digest=hex;
assert.equal(view(m).agent,'Unassigned','mixed manual and capability record rejected');
a.agent='unknown-agent';assert.equal(view(v5).agent,'Unassigned');assert.equal(shared(v5).agent,'Unassigned');
// A freshly initialized reference run is entirely Unassigned: the next
// visible frontier is still Reference, not numerically earlier Research.
const fullIDs=['01-research','02-hooks','03-script','04-critic','05-reference','06-art','07-voice','08-motion','09-render-qa','10-package','11-quality-check','12-upload'];
const referenceFirst=['05-reference',...fullIDs.filter(id=>id!=='05-reference')];
const baseFor=(format,ids=fullIDs)=>({version:5,format,revision:1,steps:Object.fromEntries(ids.map(id=>[id,{state:'pending'}])),
 manual_assignments:Object.fromEntries(ids.map(id=>[id,null])),assignment_log:[],approvals:{topic:'pending',storyline:'pending',render:'pending',final:'pending'}});
for(const format of ['short','video']){
 for(const reference of [true,false]){
  const s={...baseFor(format),topic:reference?'':'Synthetic topic',creative:{mode:reference?'reference':'default'},intake:{version:1,topic_confirmed:!reference}};
  if(!reference)s.steps['05-reference'].state='skipped';
  const before=JSON.stringify(s),v=statusFor(s);
  assert.deepEqual(v.steps.map(x=>x.id),referenceFirst);
  assert.equal(v.next.id,reference?'05-reference':'01-research','unassigned dependency frontier, not a claim');
  assert(v.steps.every(x=>x.agent==='Unassigned'&&!x.ready));
  assert.equal(v.steps[0].state,reference?'pending':'skipped');
  assert.deepEqual(v.steps[1].deps,['05-reference']);
  assert.equal(v.steps[1].unmet.includes('05-reference'),reference);
  assert.equal(v.steps.find(x=>x.id==='06-art').gate,'storyline');
  assert.equal(JSON.stringify(s),before,'projection is read-only');
 }
}
// The old noncreative v5 branch remains a genuine parallel dependency DAG,
// not forcibly transformed into the newer reference-first intake.
const old=statusFor(baseFor('short'));
assert.deepEqual(old.steps.slice(0,4).map(x=>x.id),['01-research','02-hooks','05-reference','03-script']);
assert.deepEqual(old.steps.find(x=>x.id==='05-reference').deps,['01-research']);
assert.equal(old.next.id,'01-research');
const clipIDs=['01-research','03-script','09-render-qa','10-package','11-quality-check','12-upload'];
const clip=statusFor(baseFor('clip',[...clipIDs].reverse()));
assert.deepEqual(clip.steps.map(x=>x.id),clipIDs);
assert.equal(clip.steps.find(x=>x.id==='09-render-qa').gate,null);
assert.equal(clip.next.id,'01-research');
const legacy=statusFor({...baseFor('short'),version:3});
assert.deepEqual(legacy.steps.map(x=>x.id),fullIDs,'legacy display order unchanged');
assert.deepEqual(legacy.steps.find(x=>x.id==='05-reference').deps,['04-critic']);
assert.equal(legacy.steps.find(x=>x.id==='05-reference').gate,'storyline');
console.log('PASS: native v5 reference-first and skip-aware dependency order, actual unassigned next frontier, historical parallel branch and six-step clip unchanged');
console.log('Native v5 projection: no legacy defaults, verified manual record and log, expired readiness blocked, legacy v4 unchanged, portal audit data redacted');

// Real v6 stage numbering is independent of JSON enumeration order.
const full6=['01-reference','02-research','03-hooks','04-script','05-critic',...fullIDs.slice(5)],clip6=['01-reference','02-research','04-script',...clipIDs.slice(2)];
for(const fmt of ['short','video','clip']){
 const ids=fmt==='clip'?clip6:full6;
 const native={...baseFor(fmt,[...ids].reverse()),version:6,topic:'Authorized topic',intake:{version:2,topic_confirmed:true,direction_authorized:true,source_kind:'topic'}};
 let v=statusFor(native);
 assert.deepEqual(v.steps.map(x=>x.id),ids);assert.equal(v.next.id,'01-reference');assert.equal(v.next.label,'Reference');assert.equal(v.next.ready,false);assert.equal(v.next.state,'pending');assert.deepEqual(v.steps[1].deps,['01-reference']);
 assert.equal(v.steps[1].ready,false);assert.equal(v.steps[1].label,'Research');
 if(fmt!=='clip')assert.deepEqual(v.steps.find(x=>x.id==='06-art').deps,['05-critic','01-reference']);
 const record={...m.manual_assignments['01-research']};delete record.capability_digest;
 native.revision=3;
 for(const id of ['01-reference','02-research']){
  const quote='Full Access confirmed manual handoff of '+id+' to '+record.agent+' at revision 1';
  native.manual_assignments[id]={...record,owner_quote_sha256:createHash('sha256').update(quote).digest('hex')};
  native.assignment_log.push({...m.assignment_log[0],step:id,quote});
 }
 v=statusFor(native);assert.equal(v.steps[0].ready,true);assert.equal(v.steps[1].ready,false);
 native.steps['01-reference'].state='done';assert.equal(statusFor(native).steps[1].ready,true);
 native.intake.topic_confirmed=false;assert.equal(statusFor(native).steps[1].ready,false);
 native.steps['01-reference'].state='skipped';native.intake.topic_confirmed=true;assert.equal(statusFor(native).steps[1].ready,false,'v6 skip never satisfies intake dependency');
}
console.log('PASS v6 real dependency order and no readiness before assigned 01 completes/topic confirmed');
