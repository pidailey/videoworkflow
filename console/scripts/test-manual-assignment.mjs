import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {statusFor} from '../worker/studio.js';
import {projectSharedRuns} from '../worker/workflow-portal.js';
import {workflowGraph,fixedStepAgent} from '../worker/creative-projection.js';
import {currentRun} from './current-run-fixture.mjs';
const now=Math.floor(Date.now()/1000),at=new Date().toISOString(),hex='a'.repeat(64);
for(const [format,version,route] of [['short',7,null],['video',8,'topic'],['video',8,'reference'],['clip',9,null]]){
 const graph=workflowGraph(format,version,route),ids=graph.map(x=>x.id),native={format,version,...(route?{route}:{}),revision:3,topic:'Authorized topic',draft_handoff:'not_required',steps:Object.fromEntries([...ids].reverse().map(id=>[id,{state:'pending'}])),manual_assignments:Object.fromEntries(ids.map(id=>[id,null])),assignment_log:[],approvals:{topic:'approved',storyline:'approved',render:'approved',final:'approved'},intake:{version:2,topic_confirmed:true,direction_authorized:true,source_kind:route||'topic'}};
 let view=statusFor(native);assert.deepEqual(view.steps.map(x=>x.id),ids);assert.equal(view.next.id,ids[0]);assert.equal(view.next.ready,false);assert.deepEqual(view.steps[1].deps,[ids[0]]);
 for(const id of ids.slice(0,2)){const agent=fixedStepAgent(version,id,route),quote='Full Access confirmed manual handoff of '+id+' to '+agent+' at revision 1';const a={agent,source_head:'b'.repeat(40),source_revision:1,selection_revision:1,input_digest:hex,receipt_sha256:hex,owner_quote_sha256:createHash('sha256').update(quote).digest('hex'),iat:now-100,exp:now-1,at,mode:'manual_external'};native.manual_assignments[id]=a;native.assignment_log.push({step:id,to:agent,at,policy:'manual-external-v5',source_revision:1,receipt_sha256:hex,quote});}
 view=statusFor(native);assert.equal(view.steps[0].ready,true);assert.equal(view.steps[1].ready,false);
 native.steps[ids[0]].state='done';assert.equal(statusFor(native).steps[1].ready,true);
 native.intake.topic_confirmed=false;assert.equal(statusFor(native).steps[1].ready,false);
 native.intake.topic_confirmed=true;native.steps[ids[0]].state='skipped';assert.equal(statusFor(native).steps[1].ready,false);
}
const native=currentRun({run:'fixture',format:'clip',revision:2});
assert.equal(projectSharedRuns(JSON.stringify({runs:[native]})).runs[0].steps[0].agent,'Muse');
const invalid={...native,assignment_log:[]};assert.equal(statusFor(invalid).steps[0].ready,false);assert.equal(projectSharedRuns(JSON.stringify({runs:[invalid]})),null);
for(const version of [undefined,1,2,3,4,5,6,7,8]){assert.equal(statusFor({...native,version}).steps.length,0);assert.equal(projectSharedRuns(JSON.stringify({runs:[{...native,version}]})),null)}
// Resuming a blocked claim preserves claimed_at for handoff identity but
// should not appear immediately stale in the current run dashboard.
const {id:claimId}=workflowGraph(native.format,native.version,native.route)[0];
const oldClaim=new Date(Date.now()-7*3600000).toISOString(),recent=new Date(Date.now()-5000).toISOString();
const withClaim=updated=>({...native,steps:{...native.steps,[claimId]:{...native.steps[claimId],state:'claimed',claimed_at:oldClaim,updated}}});
assert.equal(statusFor(withClaim(recent)).stale.length,0);
assert.equal(statusFor(withClaim(recent)).steps[0].claimed_at,oldClaim);
assert.equal(statusFor(withClaim(oldClaim)).stale.length,1);
assert.equal(statusFor(withClaim(undefined)).stale.length,1);
assert.equal(statusFor(withClaim('invalid')).stale.length,1);
console.log('PASS current four route dependency order, fixed signed roles, missing log, retired versions denied and resumed claim age');
