import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const app=fs.readFileSync(new URL('../worker/studio-client.js',import.meta.url),'utf8');
const graph=app.slice(app.indexOf('const DEFAULT_FORMATS='),app.indexOf('let drafts=new Map()'));
const assignment=app.slice(app.indexOf('let assignmentStatus='),app.indexOf('function recovery()'));
const row=(id,label,agent,state,deps)=>({id,label,agent,state,deps});
const run={run:'sample',revision:42,version:7,format:'short',view:{done:0,total:4,steps:[row('01-reference','Reference','ChatGPT','pending',[]),row('02-voiceover','Voiceover','Unassigned','pending',['01-reference']),row('03-production','Production','Unassigned','pending',['02-voiceover']),row('04-upload','Upload','Claude','claimed',['03-production'])]}};
const required=['ChatGPT','Gemini','ChatGPT','Claude'];
let write=true,read=true,visible=true,confirming=true,editing=false,reqs=[],saved=[],rendered=0,messages=[];
let now=100000;
const fixture={ok:true,mode:'shadow',run_id:'sample',workflow_version:7,plan_revision:0,source_revision:42,fresh:true,layers:run.view.steps.map((x,i)=>({layer_id:'l'+i,assignments:[{assignment_id:x.id,step_id:x.id,required_agent:required[i],deps:x.deps,effective_agent:null,canonical_agent:x.agent==='Unassigned'?null:x.agent,planned_agent:null,state:x.state,selection_state:'unassigned',requires_canonical_review:false,eligible_agents:[{agent_id:required[i],availability:'verified',capability_status:'verified',selectable:true}]}]}))};
let result=fixture;
const ctx=vm.createContext({data:{access:'owner',actorProfile:null,workspace:{runs:[run]}},accessMode:'owner',tab:'assignments',assignmentRunId:'',activeRun:()=>run,technicalWrite:()=>write,technicalRead:()=>read,canPoll:()=>visible,render:()=>rendered++,confirm:()=>confirming,toast:m=>messages.push(m),draftUserEditing:()=>editing,draftRefreshPending:false,request:(...x)=>reqs.push(x),esc:x=>String(x??''),card:(t,b)=>t+b,pill:(a,b)=>b,requests:()=>'',statusLabel:x=>x.state,
 fetch:async(path,opts)=>{saved.push([path,opts]);if(opts.method==='POST'){const b=JSON.parse(opts.body);result=structuredClone(result);result.plan_revision++;result.layers[0].assignments.find(a=>a.assignment_id===b.assignment_id).planned_agent=b.agent_id;}return{ok:true,json:async()=>result}}});
vm.runInContext(graph+'\n'+assignment,ctx);
const exec=x=>vm.runInContext(x,ctx);
function rowHTML(html,id){const start=html.indexOf('data-assignment-row="'+id+'"');assert(start>=0,id);return html.slice(start,html.indexOf('</article>',start))}
function identity(html,id,name){assert(rowHTML(html,id).includes('<strong>'+name+'</strong>'),id+' displays '+name)}
function action(html,id,label){assert.match(rowHTML(html,id),new RegExp('data-open-manual="'+id+'"[^>]*>'+label+'</button>'))}

let m=exec('assignmentModel()');assert.deepEqual(Array.from(m.layers,l=>Array.from(l.rows,r=>r.id)),[['01-reference'],['02-voiceover'],['03-production'],['04-upload']]);
let html=exec('assignments()');const layoutConsole=fs.readFileSync(new URL('../worker/assignment-layout.js',import.meta.url)),layoutPortal=fs.readFileSync(new URL('../../portal/worker/assignment-layout.js',import.meta.url));assert.deepEqual(layoutConsole,layoutPortal,'shared assignment presentation must stay byte-identical');const firstLayout=rowHTML(html,'01-reference'),layoutPositions=['assignment-layout-agent','assignment-layout-task','assignment-layout-state','assignment-layout-controls'].map(x=>firstLayout.indexOf(x));assert(layoutPositions.every((x,i)=>x>=0&&(i===0||layoutPositions[i-1]<x)),'agent first, role beside and status/control after');assert(!html.includes('Muse/Subhajit'));assert(html.includes('/agent-icons/chatgpt.png'));assert(!html.includes('Existing run reassignment'));assert(html.includes('data-open-manual'));
assert.equal(exec('liveManual(assignmentModel())'),true);
const old={run:'retired',version:6,revision:42,view:{done:0,total:1,steps:[row('01-research','Research','Gemini','pending',[])]}};
ctx.data.workspace.runs=[old,run];exec("assignmentRunId='retired'");assert.equal(exec('assignmentModel().run.run'),'sample');assert(!exec('assignments()').includes('value="retired"'));
ctx.data.workspace.runs=[run];const original=run.view.steps[0].deps;run.view.steps[0].deps=['missing-step'];m=exec('assignmentModel()');assert.equal(m.valid,false);assert(exec('assignments()').includes('dependency layout could not be verified'));assert(!exec('assignments()').includes('data-open-manual'));
delete run.view.steps[0].deps;assert.equal(exec('assignmentModel().valid'),false);
run.view.steps[0].deps=original;
assert(!app.includes('data-assignment-agent'));assert(!app.includes('data-apply-assignment'));assert(!app.includes('function setAssignmentChoice'));
assert.equal(exec("isDraftRun('draft-short')"),true);assert.equal(exec("isDraftRun('draft-v6-short')"),true);assert.equal(exec("isDraftRun('draft-current-short')"),true);
for(const wrong of [0,-1,1.5,'42','draft',undefined]){run.revision=wrong;assert.equal(exec("planMatches(assignmentModel(),{source_revision:42,source_head:'a'.repeat(40),source_review:'c'.repeat(64)})"),false)}
run.revision=42;
console.log('Standalone current DAG only: valid explicit dependencies, old snapshots not offered, reserved retired drafts, and non-integer source revisions locked');
// Current private draft choices only; fail closed on retired names.
ctx.data.workspace.runs=[];exec("clearAssignmentPlan();assignmentRunId='draft-current-short'");
assert.equal(exec('assignmentModel().run.run'),'draft-current-short-v7');
assert.deepEqual(Array.from(exec('draftFormats')),['short-v7','video-v8-topic','video-v8-reference','clip-v9']);
assert(!exec('assignments()').includes('Legacy'));
const draftFixture={...fixture,run_id:'draft-current-short-v7',source_revision:0,layers:fixture.layers.map(l=>({...l,assignments:l.assignments.map(a=>({...a,state:'pending',canonical_agent:null,planned_agent:null,effective_agent:null}))}))};
let creates=0;ctx.fetch=async(path,opts)=>{if(opts?.method==='POST'){creates++;return{ok:true,json:async()=>draftFixture}}return{ok:false,status:404}};
await exec('refreshAssignmentPlan()');write=false;await exec('createDraftPlan()');assert.equal(creates,0);write=true;await exec('createDraftPlan()');assert.equal(creates,1);
assert.equal(exec('assignmentModel().layers.length'),4);identity(exec('assignments()'),'02-voiceover','Unassigned');
read=false;assert(!exec('currentPlan(assignmentModel())'));read=true;
console.log('Current draft only: explicit Full creation, retired draft removed, no inferred assignments');

// Live assignment picks are local, one fetched review and one POST for all changes.
const token='c'.repeat(64),head='d'.repeat(40),names=['Gemini','ChatGPT','Claude','Muse'];
let canonical={...structuredClone(fixture),run_id:'sample',plan_revision:10,source_revision:42,source_head:head,source_review:token,manual_available:true};
let posts=[],gets=0,conflict=false,badReply=false,oldRead=null;
const fetchLive=async(path,opts)=>{
 if(opts?.method==='POST'){
  assert.equal(path,'/api/manual-assignment?run=sample');const body=JSON.parse(opts.body);posts.push(body);
  assert.deepEqual(Object.keys(body).sort(),['changes','confirmed','expected_source_review','expected_source_revision']);
  assert.equal(body.confirmed,true);assert.equal(body.expected_source_revision,canonical.source_revision);assert.equal(body.expected_source_review,canonical.source_review);
  if(conflict)return {ok:false,status:409};
  canonical=structuredClone(canonical);for(const choice of body.changes){const a=canonical.layers.flatMap(l=>l.assignments).find(x=>x.assignment_id===choice.assignment_id);assert.equal(a.state,'pending');a.canonical_agent=choice.agent_id}
  canonical.source_revision++;canonical.source_head=canonical.source_revision.toString(16).padStart(40,'0');canonical.source_review=canonical.source_revision.toString(16).padStart(64,'0');
  const out={ok:true,publication:'committed',changes:body.changes.map(x=>({assignment_id:x.assignment_id,canonical_agent:x.agent_id})),source_revision:canonical.source_revision,source_head:canonical.source_head,execution_authorized:badReply};return {ok:true,json:async()=>out}
 }
 assert.equal(path,'/api/assignment-plan?run=sample');gets++;if(oldRead){let p=oldRead;oldRead=null;return p}return {ok:true,json:async()=>structuredClone(canonical)}
};
ctx.fetch=fetchLive;ctx.data.workspace.runs=[run];ctx.data.account='synthetic-account';ctx.data.actorProfile='synthetic-owner';ctx.accessMode='owner';ctx.tab='assignments';read=write=visible=true;editing=false;run.revision=42;
const open=id=>exec("openManualAssignment("+JSON.stringify(id)+")"),stamp=()=>exec('planStamp(assignmentModel())'),choose=(id,agent,s=stamp())=>exec("changeManualChoice("+JSON.stringify(id)+","+JSON.stringify(agent)+","+JSON.stringify(s)+")"),commit=()=>exec('commitManualAssignments()');
exec("clearAssignmentPlan(); assignmentRunId='sample'");
html=exec('assignments()');assert(html.includes('data-open-manual="02-voiceover"'));assert(!html.includes('data-open-manual="04-upload"'));
await exec('refreshAssignmentPlan()');assert.equal(gets,0);
await open('02-voiceover');assert.equal(gets,1);choose('02-voiceover','Claude');assert.equal(exec('manualDraft.size'),0);choose('02-voiceover','Gemini');assert.equal(exec('manualDraft.size'),1);
await open('01-reference');choose('01-reference','');assert.equal(exec('manualDraft.size'),2);assert.equal(posts.length,0);
await commit();assert.equal(posts.length,1);assert.deepEqual(posts[0].changes,[{assignment_id:'02-voiceover',agent_id:'Gemini'},{assignment_id:'01-reference',agent_id:null}]);assert.equal(exec('manualDraft.size'),0);
await commit();assert.equal(posts.length,1);
await open('01-reference');choose('01-reference','ChatGPT');conflict=true;await commit();assert.equal(posts.length,2);assert(exec('assignments()').includes('Staged changes kept'));await commit();assert.equal(posts.length,2);
conflict=false;await exec('manualRefreshAssignmentPlan()');await commit();assert.equal(posts.length,3);
await open('02-voiceover');choose('02-voiceover','');badReply=true;await commit();assert.equal(posts.length,4);assert(exec('assignments()').includes('GitHub commit not confirmed'));badReply=false;await exec('manualRefreshAssignmentPlan()');assert.equal(exec('manualDraft.size'),0);
write=false;await open('03-production');await commit();assert.equal(posts.length,4);write=true;
exec("clearAssignmentPlan(); assignmentRunId='sample'");let release;oldRead=new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>structuredClone(canonical)})});const pending=open('03-production');
choose('03-production','Claude','');assert.equal(exec('manualDraft.size'),0);choose('03-production','ChatGPT','');assert.equal(exec('manualDraft.size'),1);await commit();assert.equal(posts.length,4);release();await pending;assert.equal(exec('manualDraft.get("03-production")'),'ChatGPT');
console.log('Fixed-role live batch: exact revision, clear/assign, no-op, conflict and uncertainty, Read-only, delayed choice');

// New Short uses the explicit four-stage v7 graph and server-recorded assignment.
// No inferred completion or role assignment, retired v6 is not offered.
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
v7.view.steps[3].deps=['03-production'];exec("assignmentRunId='sample'");assert.equal(exec('assignmentModel().run.version'),7);
console.log('PASS: v7 Short four real stage IDs, fixed eligible role and invalid graph fail closed; v6 not selectable');
ctx.data.workspace.runs=[];exec("clearAssignmentPlan();assignmentRunId='draft-current-short-v7'");
const newDraft={...draftFixture,run_id:'draft-current-short-v7',workflow_version:7,layers:v7.view.steps.map((x,i)=>({layer_id:'L'+i,assignments:[{...draftFixture.layers[0].assignments[0],assignment_id:x.id,step_id:x.id,deps:x.deps,required_agent:['ChatGPT','Gemini','ChatGPT','Claude'][i],eligible_agents:[{agent_id:['ChatGPT','Gemini','ChatGPT','Claude'][i],availability:'verified',capability_status:'verified',selectable:true}]}]}))};
ctx.fetch=async()=>({ok:true,json:async()=>newDraft});
await exec('refreshAssignmentPlan()');assert.equal(exec('assignmentModel().layers.length'),4);
assert(exec('assignments()').includes('Short draft'));
assert.deepEqual(Array.from(exec("selectablePlanAgents(planRow(assignmentModel(),{id:'02-voiceover'})).map(a=>a.agent_id)")),['Gemini']);
console.log('PASS: distinct current Short v7 private draft, exact graph and only eligible fixed agent');

for(const variant of [
 ['video-v8-topic',8,'video','topic',['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload'],['Gemini','ChatGPT','Gemini','ChatGPT','ChatGPT','Claude']],
 ['video-v8-reference',8,'video','reference',['01-reference','02-voiceover','03-production','04-upload'],['ChatGPT','Gemini','ChatGPT','Claude']],
 ['clip-v9',9,'clip',null,['01-autoclip','02-upload'],['Muse','Claude']]
]){
 const [draft,version,format,route,ids,agents]=variant;
 ctx.data.workspace.runs=[];exec("clearAssignmentPlan();assignmentRunId='draft-current-"+draft+"'");
 const plan={...newDraft,run_id:'draft-current-'+draft,workflow_version:version,...(route?{workflow_route:route}:{}),layers:ids.map((id,i)=>({layer_id:'L'+i,assignments:[{...newDraft.layers[0].assignments[0],assignment_id:id,step_id:id,deps:i?[ids[i-1]]:[],required_agent:agents[i],eligible_agents:[{agent_id:agents[i],availability:'verified',capability_status:'verified',selectable:true}]}]}))};
 let createCalls=0;ctx.fetch=async(path,opts)=>{if(opts?.method==='POST'){assert.equal(path,'/api/assignment-blueprint?format=current-'+draft);createCalls++;return {ok:true,json:async()=>plan}}return {ok:false,status:404}};
 await exec('refreshAssignmentPlan()');await exec('createDraftPlan()');assert.equal(createCalls,1);
 assert.equal(exec('assignmentModel().layers.length'),ids.length);
 const model=exec('assignmentModel()');assert.equal(model.run.version,version);assert.equal(model.run.route??null,route);
 assert.deepEqual(Array.from(exec("selectablePlanAgents(planRow(assignmentModel(),{id:"+JSON.stringify(ids[0])+"})).map(a=>a.agent_id)")),[agents[0]]);
 if(route){ctx.wrong={...plan,workflow_route:route==='topic'?'reference':'topic'};assert.equal(exec('planMatches(assignmentModel(),wrong)'),false)}
}
console.log('PASS: Long topic/reference and Clip v9 exact draft identities, graph, fixed eligible roles and route mismatch');
