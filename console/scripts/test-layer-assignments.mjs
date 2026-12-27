import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const app=fs.readFileSync(new URL('../worker/studio-client.js',import.meta.url),'utf8');
const graph=app.slice(app.indexOf('const GRAPH_IDS='),app.indexOf('let drafts=new Map()'));
const assignment=app.slice(app.indexOf('const COVER='),app.indexOf('function recovery()'));
const row=(id,label,agent,state,deps)=>({id,label,agent,state,deps});
const run={run:'sample',revision:42,creative:true,view:{done:0,total:4,steps:[row('01-research','Research','Gemini','pending',['05-reference']),row('05-reference','Reference','Muse','pending',[]),row('06-art','Art','Claude','pending',['01-research']),row('08-motion','Motion','Muse/Subhajit','claimed',['01-research'])]}};
let write=true,read=true,reqs=[],saved=[],rendered=0;
const fixture={ok:true,mode:'shadow',run_id:'sample',plan_revision:0,source_revision:42,fresh:true,layers:[{layer_id:'l0',assignments:run.view.steps.map(x=>({assignment_id:x.id,step_id:x.id,effective_agent:null,planned_agent:null,state:x.state,selection_state:'unassigned',requires_canonical_review:false,eligible_agents:[{agent_id:'Muse',availability:'unknown',capability_status:'unknown',selectable:true},{agent_id:'Claude',availability:'unavailable',capability_status:'verified',selectable:false}]}))}]};
let result=fixture;
const ctx=vm.createContext({data:{access:'owner',actorProfile:null,workspace:{runs:[run]}},accessMode:'owner',tab:'assignments',assignmentRunId:'',activeRun:()=>run,technicalWrite:()=>write,technicalRead:()=>read,canPoll:()=>true,render:()=>rendered++,confirm:()=>true,toast(){},request:(...x)=>reqs.push(x),esc:x=>String(x??''),card:(t,b)=>t+b,pill:(a,b)=>b,requests:()=>'',statusLabel:x=>x.state,
 fetch:async(path,opts)=>{saved.push([path,opts]);if(opts.method==='POST'){const b=JSON.parse(opts.body);result=structuredClone(result);result.plan_revision++;result.layers[0].assignments.find(a=>a.assignment_id===b.assignment_id).planned_agent=b.agent_id;}return{ok:true,json:async()=>result}}});
vm.runInContext(graph+'\n'+assignment,ctx);
const exec=x=>vm.runInContext(x,ctx);
let m=exec('assignmentModel()');assert.deepEqual(Array.from(m.layers,l=>Array.from(l.rows,r=>r.id)),[['05-reference'],['01-research'],['06-art','08-motion']]);
let html=exec('assignments()');assert.equal((html.match(/Planned agent<select/g)||[]).length,4);assert.equal((html.match(/>Unassigned<\/option>/g)||[]).length,4);assert(html.includes('Recorded workflow assignment: Muse'));assert(html.includes('Private plan unavailable'));
await exec('refreshAssignmentPlan()');html=exec('assignments()');assert.equal((html.match(/>Unassigned<\/option>/g)||[]).length,4);assert(html.includes('Muse · Unverified'));assert(html.includes('Claude · Unavailable'));assert(!html.includes('Muse · Verified'));
exec("changePlanChoice('01-research','Claude')");await exec("savePlanChoice('01-research')");assert.equal(saved.length,1);
exec("changePlanChoice('01-research','Muse')");await exec("savePlanChoice('01-research')");assert.deepEqual(JSON.parse(saved[1][1].body),{assignment_id:'01-research',agent_id:'Muse',expected_plan_revision:0,expected_source_revision:42,confirmed:true});
exec("changePlanChoice('08-motion','Muse')");await exec("savePlanChoice('08-motion')");assert.equal(saved.length,2);
exec("setAssignmentChoice('06-art','Muse')");await exec("applyAssignmentChoice('06-art')");assert.equal(reqs[0][0],'reassign');assert.equal(reqs[0][1],'06-art:Muse');
exec("setAssignmentChoice('08-motion','Claude')");await exec("applyAssignmentChoice('08-motion')");assert.equal(reqs.length,1);
write=false;ctx.accessMode='drive';ctx.data.access='drive';html=exec('assignments()');assert(!html.includes('data-save-plan'));assert(!html.includes('data-save-plan'));read=false;assert(exec('assignments()').includes('Assignment access required'));read=true;await exec("savePlanChoice('01-research')");assert.equal(saved.length,2);
write=true;ctx.accessMode='owner';ctx.data.access='owner';exec('clearAssignmentPlan()');assert(!exec('currentPlan(assignmentModel())'));
run.view.steps[0].deps=['missing-step'];m=exec('assignmentModel()');assert.equal(m.valid,false);assert(exec('assignments()').includes('dependency layout could not be verified'));
assert(!app.includes("id=\"assignTask\"")&&!app.includes("id=\"assignAgent\"")&&!app.includes("id=\"reassignButton\""));
console.log('Integrated effective DAG assignment groups, per-account unassigned plan, role/claim/revision guards, existing reassign path and obsolete selector removal passed');

// V5 canonical revision is numeric; a fresh shadow plan at a different revision cannot edit.
run.version=5;run.view.steps[0].deps=['05-reference'];ctx.data.workspace.runs=[run];
write=true;read=true;ctx.accessMode='owner';ctx.data.access='owner';exec("clearAssignmentPlan(); assignmentRunId=''");
const beforeStaleSave=saved.length;
result={...fixture,source_revision:41};
await exec('refreshAssignmentPlan(true)');
assert.equal(saved.length,beforeStaleSave+1);
exec("changePlanChoice('01-research','Muse')");
await exec("savePlanChoice('01-research')");
assert.equal(saved.length,beforeStaleSave+1,'stale plan must not send a POST');
assert.equal(exec('currentPlan(assignmentModel())'),null,'fresh stale-revision plan must be locked');
assert(!exec('assignments()').includes('data-save-plan'));
for(const wrong of [43,'42',null]){result={...fixture,source_revision:wrong};await exec('refreshAssignmentPlan(true)');assert.equal(exec('currentPlan(assignmentModel())'),null);}
result=structuredClone(fixture);await exec('refreshAssignmentPlan(true)');
assert.equal(exec('currentPlan(assignmentModel()).source_revision'),42);
exec("changePlanChoice('01-research','Muse')");const beforeExactSave=saved.length;await exec("savePlanChoice('01-research')");
assert.equal(saved.length,beforeExactSave+1);assert.equal(JSON.parse(saved.at(-1)[1].body).expected_source_revision,42);
// Preserve exact head-based legacy contract and reject unrelated invalid revision shapes.
const numericRevision=run.revision;const head='a'.repeat(40);run.revision=head;
result={...structuredClone(fixture),source_head:'b'.repeat(40)};await exec('refreshAssignmentPlan(true)');assert.equal(exec('currentPlan(assignmentModel())'),null);
result={...structuredClone(fixture),source_head:head};await exec('refreshAssignmentPlan(true)');assert(exec('currentPlan(assignmentModel())'));
for(const wrong of [0,-1,1.5,'42','draft',undefined]){run.revision=wrong;result=structuredClone(fixture);await exec('refreshAssignmentPlan(true)');assert.equal(exec('currentPlan(assignmentModel())'),null);}
run.revision=numericRevision;
console.log('V5 canonical numeric revision mismatch locks plan and direct save; equal revision and legacy SHA remain usable');

// First-use draft UX does not manufacture run rows, and permits explicit Full create only.
ctx.data.workspace.runs=[];
exec("clearAssignmentPlan(); assignmentRunId='';");
const draftFixture={...fixture,run_id:'draft-short',source_revision:0,layers:fixture.layers.map(l=>({...l,assignments:l.assignments.map(a=>({...a,state:'pending',planned_agent:null,effective_agent:null}))}))};
let creates=0,loads=0,mutations=0,hasDraft=false;
ctx.fetch=async(path,opts)=>{if(path.includes('assignment-blueprint')){assert.equal(path,'/api/assignment-blueprint?format=short');assert.deepEqual(JSON.parse(opts.body),{confirmed:true});creates++;hasDraft=true;return {ok:true,json:async()=>draftFixture}}
 if(opts?.method==='POST'){mutations++;return {ok:true,json:async()=>({...draftFixture,layers:draftFixture.layers.map(l=>({...l,assignments:l.assignments.map(a=>({...a,planned_agent:a.assignment_id===JSON.parse(opts.body).assignment_id?JSON.parse(opts.body).agent_id:null}))}))})}}
 loads++;assert.equal(path,'/api/assignment-plan?run=draft-short');return hasDraft?{ok:true,json:async()=>draftFixture}:{ok:false,status:404}};
assert(exec('assignments()').includes('Private short draft'));assert(!exec('assignments()').includes('Create private draft'));
await exec('refreshAssignmentPlan()');assert.equal(loads,1);assert(exec('assignments()').includes('Create private draft'));
write=false;assert(!exec('assignments()').includes('Create private draft'));await exec('createDraftPlan()');assert.equal(creates,0);
write=true;await exec('createDraftPlan()');assert.equal(creates,1);html=exec('assignments()');assert.equal((html.match(/>Unassigned<\/option>/g)||[]).length,4);assert(!html.includes('Existing run reassignment'));assert(!html.includes('Create private draft'));
exec("changePlanChoice('01-research','Muse')");await exec("savePlanChoice('01-research')");assert.equal(mutations,1);
read=false;assert(!exec('currentPlan(assignmentModel())'));write=false;await exec('createDraftPlan()');assert.equal(creates,1);
console.log('Console draft UI: no implicit creation, explicit Full create, all Unassigned, no legacy reassign or mutation from Read only and None passed');
