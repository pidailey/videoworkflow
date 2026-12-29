import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const app=fs.readFileSync(new URL('../worker/studio-client.js',import.meta.url),'utf8');
const graph=app.slice(app.indexOf('const GRAPH_IDS='),app.indexOf('let drafts=new Map()'));
const assignment=app.slice(app.indexOf('let assignmentStatus='),app.indexOf('function recovery()'));
const row=(id,label,agent,state,deps)=>({id,label,agent,state,deps});
const run={run:'sample',revision:42,version:6,creative:true,view:{done:0,total:4,steps:[row('02-research','Research','Gemini','pending',['01-reference']),row('01-reference','Reference','Muse','pending',[]),row('06-art','Art','Claude','pending',['02-research']),row('08-motion','Motion','Muse/Subhajit','claimed',['02-research'])]}};
let write=true,read=true,visible=true,confirming=true,editing=false,reqs=[],saved=[],rendered=0,messages=[];
let now=100000;
const fixture={ok:true,mode:'shadow',run_id:'sample',plan_revision:0,source_revision:42,fresh:true,layers:[{layer_id:'l0',assignments:run.view.steps.map(x=>({assignment_id:x.id,step_id:x.id,effective_agent:null,planned_agent:null,state:x.state,selection_state:'unassigned',requires_canonical_review:false,eligible_agents:[{agent_id:'Muse',availability:'unknown',capability_status:'unknown',selectable:true},{agent_id:'Claude',availability:'unavailable',capability_status:'verified',selectable:false}]}))}]};
let result=fixture;
const ctx=vm.createContext({data:{access:'owner',actorProfile:null,workspace:{runs:[run]}},accessMode:'owner',tab:'assignments',assignmentRunId:'',activeRun:()=>run,technicalWrite:()=>write,technicalRead:()=>read,canPoll:()=>visible,render:()=>rendered++,confirm:()=>confirming,toast:m=>messages.push(m),draftUserEditing:()=>editing,draftRefreshPending:false,request:(...x)=>reqs.push(x),esc:x=>String(x??''),card:(t,b)=>t+b,pill:(a,b)=>b,requests:()=>'',statusLabel:x=>x.state,
 fetch:async(path,opts)=>{saved.push([path,opts]);if(opts.method==='POST'){const b=JSON.parse(opts.body);result=structuredClone(result);result.plan_revision++;result.layers[0].assignments.find(a=>a.assignment_id===b.assignment_id).planned_agent=b.agent_id;}return{ok:true,json:async()=>result}}});
vm.runInContext(graph+'\n'+assignment,ctx);
const exec=x=>vm.runInContext(x,ctx);
function rowHTML(html,id){const start=html.indexOf('data-assignment-row="'+id+'"');assert(start>=0,id);return html.slice(start,html.indexOf('</article>',start))}
function identity(html,id,name){assert(rowHTML(html,id).includes('<strong>'+name+'</strong>'),id+' displays '+name)}
function action(html,id,label){assert.match(rowHTML(html,id),new RegExp('data-open-manual="'+id+'"[^>]*>'+label+'</button>'))}

let m=exec('assignmentModel()');assert.deepEqual(Array.from(m.layers,l=>Array.from(l.rows,r=>r.id)),[['01-reference'],['02-research'],['06-art','08-motion']]);
let html=exec('assignments()');const layoutConsole=fs.readFileSync(new URL('../worker/assignment-layout.js',import.meta.url)),layoutPortal=fs.readFileSync(new URL('../../portal/worker/assignment-layout.js',import.meta.url));assert.deepEqual(layoutConsole,layoutPortal,'shared assignment presentation must stay byte-identical');const firstLayout=rowHTML(html,'01-reference'),layoutPositions=['assignment-layout-agent','assignment-layout-task','assignment-layout-state','assignment-layout-controls'].map(x=>firstLayout.indexOf(x));assert(layoutPositions.every((x,i)=>x>=0&&(i===0||layoutPositions[i-1]<x)),'agent first, role beside and status/control after');assert(!html.includes('Muse/Subhajit'));assert(html.includes('/agent-icons/muse.png'));assert(!html.includes('Existing run reassignment'));assert(html.includes('data-open-manual'));
assert.equal(exec('liveManual(assignmentModel())'),true);
const old={run:'retired',version:5,revision:42,view:{done:0,total:1,steps:[row('01-research','Research','Gemini','pending',[])]}};
ctx.data.workspace.runs=[old,run];exec("assignmentRunId='retired'");assert.equal(exec('assignmentModel().run.run'),'sample');assert(!exec('assignments()').includes('value="retired"'));
ctx.data.workspace.runs=[run];const original=run.view.steps[0].deps;run.view.steps[0].deps=['missing-step'];m=exec('assignmentModel()');assert.equal(m.valid,false);assert(exec('assignments()').includes('dependency layout could not be verified'));assert(!exec('assignments()').includes('data-open-manual'));
delete run.view.steps[0].deps;assert.equal(exec('assignmentModel().valid'),false);
run.view.steps[0].deps=original;
assert(!app.includes('data-assignment-agent'));assert(!app.includes('data-apply-assignment'));assert(!app.includes('function setAssignmentChoice'));
assert.equal(exec("isDraftRun('draft-short')"),true);assert.equal(exec("isDraftRun('draft-v6-short')"),true);assert.equal(exec("isDraftRun('draft-current-short')"),true);
for(const wrong of [0,-1,1.5,'42','draft',undefined]){run.revision=wrong;assert.equal(exec("planMatches(assignmentModel(),{source_revision:42,source_head:'a'.repeat(40),source_review:'c'.repeat(64)})"),false)}
run.revision=42;
console.log('Standalone current DAG only: valid explicit dependencies, old snapshots not offered, reserved retired drafts, and non-integer source revisions locked');
// First-use draft UX does not manufacture run rows, and permits explicit Full create only.
ctx.data.workspace.runs=[];
exec("clearAssignmentPlan(); assignmentRunId='';");
assert.equal(exec('assignmentModel().run.run'),'draft-current-short-v7');
assert.equal(exec('assignmentModel().run.version'),7);
exec("clearAssignmentPlan(); assignmentRunId='draft-short';");assert.equal(exec('assignmentModel().run.run'),'draft-current-short-v7');
exec("clearAssignmentPlan();assignmentRunId='draft-current-video'");
const draftFixture={...fixture,run_id:'draft-current-video',source_revision:0,layers:fixture.layers.map(l=>({...l,assignments:l.assignments.map(a=>({...a,state:'pending',planned_agent:null,effective_agent:null}))}))};
let creates=0,loads=0,mutations=0,hasDraft=false;
ctx.fetch=async(path,opts)=>{if(path.includes('assignment-blueprint')){assert.equal(path,'/api/assignment-blueprint?format=current-video');assert.deepEqual(JSON.parse(opts.body),{confirmed:true});creates++;hasDraft=true;return {ok:true,json:async()=>draftFixture}}
 if(opts?.method==='POST'){mutations++;return {ok:true,json:async()=>({...draftFixture,plan_revision:draftFixture.plan_revision+1,layers:draftFixture.layers.map(l=>({...l,assignments:l.assignments.map(a=>({...a,planned_agent:a.assignment_id===JSON.parse(opts.body).assignment_id?JSON.parse(opts.body).agent_id:null}))}))})}}
 loads++;assert.equal(path,'/api/assignment-plan?run=draft-current-video');return hasDraft?{ok:true,json:async()=>draftFixture}:{ok:false,status:404}};
assert(exec('assignments()').includes('Short draft'));assert(exec('assignments()').includes('Legacy Short'));assert.deepEqual(Array.from(exec('draftFormats')),['short-v7','short','video','clip']);assert.equal((exec('assignments()').match(/<option value="draft-current-/g)||[]).length,4);assert(!exec('assignments()').includes('Create private draft'));
await exec('refreshAssignmentPlan()');assert.equal(loads,1);assert(exec('assignments()').includes('Create private draft'));
write=false;assert(!exec('assignments()').includes('Create private draft'));await exec('createDraftPlan()');assert.equal(creates,0);
write=true;let question='';ctx.confirm=x=>(question=x,true);await exec('createDraftPlan()');ctx.confirm=()=>confirming;assert.equal(creates,1);assert.equal(question,'Create a private Video draft? No agents will be assigned and no run will start.');html=exec('assignments()');const definitions=JSON.parse(fs.readFileSync(new URL('../../workflow.json',import.meta.url),'utf8'));for(const step of definitions.steps)assert.equal(exec('draftStepNames['+JSON.stringify(step.id)+']'),step.role);assert(rowHTML(html,'01-reference').includes('<strong>Reference</strong>'));identity(html,'02-research','Unassigned');assert(!/>Layer \d+</.test(html));assert.equal((html.match(/>Unassigned<\/option>/g)||[]).length,4);assert(!html.includes('Existing run reassignment'));assert(!html.includes('Create private draft'));
exec("changePlanChoice('02-research','Muse')");await exec("savePlanChoice('02-research')");assert.equal(mutations,1);
read=false;assert(!exec('currentPlan(assignmentModel())'));write=false;await exec('createDraftPlan()');assert.equal(creates,1);
console.log('Console draft UI: no implicit creation, explicit Full create, all Unassigned, no legacy reassign or mutation from Read only and None passed');


// Live assignment picks are local, one fetched review and one POST for all changes.
const token='c'.repeat(64),head='d'.repeat(40),names=['Gemini','ChatGPT','Claude','Muse'];
let canonical={...structuredClone(fixture),run_id:'sample',plan_revision:10,source_revision:42,source_head:head,source_review:token,manual_available:true};
for(const a of canonical.layers[0].assignments){a.canonical_agent=run.view.steps.find(r=>r.id===a.step_id)?.agent==='Muse'?'Muse/Subhajit':run.view.steps.find(r=>r.id===a.step_id)?.agent??null;a.eligible_agents=names.map(agent_id=>({agent_id,availability:'unavailable',capability_status:'unknown',selectable:false}))}
let posts=[],gets=0,conflict=false,badReply=false,oldRead=null;
const fetchLive=async(path,opts)=>{
 if(opts?.method==='POST'){
  assert.equal(path,'/api/manual-assignment?run=sample');const body=JSON.parse(opts.body);posts.push(body);
  assert.deepEqual(Object.keys(body).sort(),['changes','confirmed','expected_source_review','expected_source_revision']);
  assert.equal(body.confirmed,true);assert.equal(body.expected_source_revision,canonical.source_revision);assert.equal(body.expected_source_review,canonical.source_review);
  if(conflict)return {ok:false,status:409};
  canonical=structuredClone(canonical);for(const choice of body.changes){const a=canonical.layers[0].assignments.find(x=>x.assignment_id===choice.assignment_id);assert.equal(a.state,'pending');a.canonical_agent=choice.agent_id}
  canonical.source_revision++;canonical.source_head=canonical.source_revision.toString(16).padStart(40,'0');canonical.source_review=canonical.source_revision.toString(16).padStart(64,'0');
  const out={ok:true,publication:'committed',changes:body.changes.map(x=>({assignment_id:x.assignment_id,canonical_agent:x.agent_id})),source_revision:canonical.source_revision,source_head:canonical.source_head,execution_authorized:badReply};return {ok:true,json:async()=>out}
 }
 assert.equal(path,'/api/assignment-plan?run=sample');gets++;if(oldRead){let p=oldRead;oldRead=null;return p}return {ok:true,json:async()=>structuredClone(canonical)}
};
ctx.fetch=fetchLive;ctx.data.workspace.runs=[run];ctx.data.account='synthetic-account';ctx.data.actorProfile='synthetic-owner';ctx.accessMode='owner';ctx.tab='assignments';read=write=visible=true;editing=false;run.revision=42;
const open=id=>exec("openManualAssignment("+JSON.stringify(id)+")"),stamp=()=>exec('planStamp(assignmentModel())'),choose=(id,agent,s=stamp())=>exec("changeManualChoice("+JSON.stringify(id)+","+JSON.stringify(agent)+","+JSON.stringify(s)+")"),commit=()=>exec('commitManualAssignments()');
exec("clearAssignmentPlan(); assignmentRunId='sample'");
html=exec('assignments()');assert(html.includes('data-open-manual="02-research"'));assert(!html.includes('data-open-manual="08-motion"'));assert(!html.includes('data-save-plan'));assert.match(html,/id="commitManualAssignments" disabled/);
await exec('refreshAssignmentPlan()');assert.equal(gets,0);
await open('02-research');assert.equal(gets,1);choose('02-research','Claude');assert.equal(posts.length,0);assert.equal(exec('manualDraft.size'),1);
await open('01-reference');assert.equal(gets,1);choose('01-reference','');assert.equal(posts.length,0);assert.equal(exec('manualDraft.size'),2);
html=exec('assignments()');identity(html,'02-research','Claude');assert(html.includes('2 staged changes'));assert(!html.includes('data-apply-manual'));assert(!/id="commitManualAssignments" disabled/.test(html));
await commit();assert.equal(posts.length,1);assert.deepEqual(posts[0],{changes:[{assignment_id:'02-research',agent_id:'Claude'},{assignment_id:'01-reference',agent_id:null}],expected_source_revision:42,expected_source_review:token,confirmed:true});
assert.equal(gets,1);assert.equal(exec('manualDraft.size'),0);identity(exec('assignments()'),'02-research','Claude');await commit();assert.equal(posts.length,1);
await open('02-research');choose('02-research','Gemini');choose('02-research','Claude');assert.equal(exec('manualDraft.size'),0);await commit();assert.equal(posts.length,1);
choose('02-research','Gemini');conflict=true;await commit();assert.equal(posts.length,2);assert.equal(exec('manualDraft.size'),1);assert(exec('assignments()').includes('Staged changes kept'));await commit();assert.equal(posts.length,2);
conflict=false;await exec('manualRefreshAssignmentPlan()');assert.equal(exec('manualDraft.size'),1);await commit();assert.equal(posts.length,3);assert.equal(exec('manualDraft.size'),0);
await open('02-research');choose('02-research','ChatGPT');badReply=true;await commit();assert.equal(exec('manualDraft.size'),1);assert(exec('assignments()').includes('GitHub commit not confirmed'));await commit();assert.equal(posts.length,4);badReply=false;await exec('manualRefreshAssignmentPlan()');assert.equal(exec('manualDraft.size'),0,'review reconciles already committed intent');
write=false;assert(!exec('assignments()').includes('id="commitManualAssignments"'));await open('06-art');await commit();assert.equal(posts.length,4);write=true;
// Native delayed chooser remains the same control and accepts choice before review.
exec("clearAssignmentPlan(); assignmentRunId='sample'");let release;oldRead=new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>structuredClone(canonical)})});const pending=open('02-research');
const early=rowHTML(exec('assignments()'),'02-research');assert(!early.slice(early.indexOf('<select'),early.indexOf('>',early.indexOf('<select'))).includes('disabled'));
const options=['',...names].map(value=>({value,disabled:false})),select={options,value:'Claude',disabled:false,dataset:{manualStamp:''}},note={textContent:''},refreshButton={disabled:true},commitButton={disabled:true},count={textContent:''};
const editor={dataset:{manualEditor:'02-research'},querySelector:s=>s==='select'?select:s==='.assignment-review-note'?note:null,closest:()=>({querySelector:()=>null})};ctx.document={activeElement:select,querySelectorAll:s=>s==='#body [data-manual-editor]'?[editor]:[],querySelector:s=>s==='#refreshAssignmentPlan'?refreshButton:s==='#commitManualAssignments'?commitButton:s==='#manualBatchCount'?count:null};
const rendersBefore=rendered;choose('02-research','Claude','');assert.equal(select.value,'Claude');assert.equal(commitButton.disabled,true);await commit();assert.equal(posts.length,4);release();await pending;assert.equal(rendered,rendersBefore);assert.equal(ctx.document.activeElement,select);assert.equal(select.value,'Claude');assert.equal(commitButton.disabled,false);assert.equal(exec('manualDraft.get("02-research")'),'Claude');delete ctx.document;
console.log('Console batch: staged assign/reassign/clear, one read/POST, exact revision, no-op, conflict and uncertainty reconciliation, readonly, stable delayed native select passed');

// New Short uses the explicit four-stage v7 graph and server-recorded assignment.
// No inferred completion or role assignment, legacy v6 remains an independent view.
const v7={run:'new-short',version:7,format:'short',revision:3,view:{done:0,total:4,steps:[
 row('01-reference','Reference','Unassigned','pending',[]),
 row('02-voiceover','Voiceover','Unassigned','pending',['01-reference']),
 row('03-production','Production','Unassigned','pending',['02-voiceover']),
 row('04-upload','Upload','Unassigned','pending',['03-production'])]}};
ctx.data.workspace.runs=[v7,run];exec("clearAssignmentPlan();assignmentRunId='new-short'");
assert.equal(exec('assignmentModel().valid'),true);
assert.equal(exec('assignmentModel().layers.length'),4);
assert(exec('assignments()').includes('Production & QA'));
assert(exec('assignments()').includes('Unassigned'));
assert.equal(exec('liveManual(assignmentModel())'),true);
assert.deepEqual(Array.from(exec("manualCandidates({step_id:'02-voiceover',eligible_agents:[{agent_id:'Claude'},{agent_id:'Gemini'}]})")),['Gemini']);
assert.deepEqual(Array.from(exec("manualCandidates({step_id:'04-upload',eligible_agents:[{agent_id:'ChatGPT'},{agent_id:'Claude'}]})")),['Claude']);
v7.view.steps[3].deps=['01-reference'];assert.equal(exec('assignmentModel().valid'),false);
v7.view.steps[3].deps=['03-production'];exec("assignmentRunId='sample'");assert.equal(exec('assignmentModel().run.version'),6);
console.log('PASS: v7 Short four real stage IDs, fixed eligible role and invalid graph fail closed; v6 still selectable');
ctx.data.workspace.runs=[];exec("clearAssignmentPlan();assignmentRunId='draft-current-short-v7'");
const newDraft={...draftFixture,run_id:'draft-current-short-v7',workflow_version:7,layers:v7.view.steps.map((x,i)=>({layer_id:'L'+i,assignments:[{...draftFixture.layers[0].assignments[0],assignment_id:x.id,step_id:x.id,deps:x.deps,required_agent:['ChatGPT','Gemini','ChatGPT','Claude'][i],eligible_agents:[{agent_id:['ChatGPT','Gemini','ChatGPT','Claude'][i],availability:'verified',capability_status:'verified',selectable:true}]}]}))};
ctx.fetch=async()=>({ok:true,json:async()=>newDraft});
await exec('refreshAssignmentPlan()');assert.equal(exec('assignmentModel().layers.length'),4);
assert(exec('assignments()').includes('Short draft'));
assert.deepEqual(Array.from(exec("selectablePlanAgents(planRow(assignmentModel(),{id:'02-voiceover'})).map(a=>a.agent_id)")),['Gemini']);
console.log('PASS: distinct current Short v7 private draft, exact graph and only eligible fixed agent');
