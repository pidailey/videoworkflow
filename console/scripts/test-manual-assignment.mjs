import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {statusFor} from '../worker/studio.js';
import {projectSharedRuns} from '../worker/workflow-portal.js';
const now=Math.floor(Date.now()/1000),at=new Date().toISOString(),hex='a'.repeat(64);
const makeBase=(fmt,ids)=>({version:6,format:fmt,revision:2,steps:Object.fromEntries(ids.map(id=>[id,{state:'pending'}])),manual_assignments:Object.fromEntries(ids.map(id=>[id,null])),assignment_log:[],approvals:{topic:'pending',storyline:'pending',render:'pending',final:'pending'}});
const a={agent:'Muse/Subhajit',source_head:'b'.repeat(40),source_revision:1,selection_revision:1,input_digest:hex,receipt_sha256:hex,owner_quote_sha256:hex,iat:now-100,exp:now-1,at,mode:'manual_external'};
const m={manual_assignments:{'01-reference':a},assignment_log:[{step:'01-reference',from:null,to:a.agent,at,policy:'manual-external-v5',source_revision:1,receipt_sha256:hex}]};
// Canonical stage numbering is independent of JSON enumeration order.
const full6=['01-reference','02-research','03-hooks','04-script','05-critic','06-art','07-voice','08-motion','09-render-qa','10-package','11-quality-check','12-upload'],clip6=['01-reference','02-research','04-script','09-render-qa','10-package','11-quality-check','12-upload'];
for(const fmt of ['short','video','clip']){
 const ids=fmt==='clip'?clip6:full6;
 const native={...makeBase(fmt,[...ids].reverse()),version:6,topic:'Authorized topic',intake:{version:2,topic_confirmed:true,direction_authorized:true,source_kind:'topic'}};
 let v=statusFor(native);
 assert.deepEqual(v.steps.map(x=>x.id),ids);assert.equal(v.next.id,'01-reference');assert.equal(v.next.label,'Reference');assert.equal(v.next.ready,false);assert.equal(v.next.state,'pending');assert.deepEqual(v.steps[1].deps,['01-reference']);
 assert.equal(v.steps[1].ready,false);assert.equal(v.steps[1].label,'Research');
 if(fmt!=='clip')assert.deepEqual(v.steps.find(x=>x.id==='06-art').deps,['05-critic','01-reference']);
 const record={...m.manual_assignments['01-reference']};delete record.capability_digest;
 native.revision=3;
 for(const id of ['01-reference','02-research']){
  const quote='Full Access confirmed manual handoff of '+id+' to '+record.agent+' at revision 1';
  native.manual_assignments[id]={...record,owner_quote_sha256:createHash('sha256').update(quote).digest('hex')};
  native.assignment_log.push({...m.assignment_log[0],step:id,quote});
 }
 v=statusFor(native);assert.equal(v.steps[0].ready,true);assert.equal(v.steps[1].ready,false);
 native.steps['01-reference'].state='done';assert.equal(statusFor(native).steps[1].ready,true);
 native.intake.topic_confirmed=false;assert.equal(statusFor(native).steps[1].ready,false);
 native.steps['01-reference'].state='skipped';native.intake.topic_confirmed=true;assert.equal(statusFor(native).steps[1].ready,false,'A skipped intake never satisfies intake dependency');
}
console.log('PASS current real dependency order and no readiness before assigned 01 completes/topic confirmed');

const ids=clip6,native={...makeBase('clip',ids),run:'fixture',topic:'Synthetic clip',intake:{version:2,topic_confirmed:true,direction_authorized:'Synthetic authorization',source_kind:'topic'},artifacts:[]};
const quote='Full Access confirmed manual handoff of 01-reference to Muse/Subhajit at revision 1';
native.manual_assignments['01-reference']={...a,owner_quote_sha256:createHash('sha256').update(quote).digest('hex')};
native.assignment_log=[{...m.assignment_log[0],quote}];
const view=statusFor(native);assert.equal(view.steps[0].ready,true);assert.equal(projectSharedRuns(JSON.stringify({runs:[native]})).runs[0].steps[0].agent,a.agent);
native.assignment_log=[];assert.equal(statusFor(native).steps[0].ready,false);assert.equal(projectSharedRuns(JSON.stringify({runs:[native]})),null);
for(const version of [undefined,1,2,3,4,5,7]){assert.equal(statusFor({...native,version}).steps.length,0);assert.equal(projectSharedRuns(JSON.stringify({runs:[{...native,version}]})),null)}
console.log('PASS standalone missing log fails closed, no default or historical graph accepted');
