import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const app=fs.readFileSync(new URL('../worker/studio-client.js',import.meta.url),'utf8');
const graph=app.slice(app.indexOf('const GRAPH_IDS='),app.indexOf('let drafts=new Map()'));
const assignment=app.slice(app.indexOf('const COVER='),app.indexOf('function recovery()'));
const row=(id,label,agent,state,deps)=>({id,label,agent,state,deps});
const run={run:'sample',revision:42,creative:true,view:{done:0,total:4,steps:[row('01-research','Research','Gemini','pending',['05-reference']),row('05-reference','Reference','Muse','pending',[]),row('06-art','Art','Claude','pending',['01-research']),row('08-motion','Motion','Muse/Subhajit','claimed',['01-research'])]}};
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

let m=exec('assignmentModel()');assert.deepEqual(Array.from(m.layers,l=>Array.from(l.rows,r=>r.id)),[['05-reference'],['01-research'],['06-art','08-motion']]);
let html=exec('assignments()');assert.equal((html.match(/aria-label="Planned agent for /g)||[]).length,4);assert.equal((html.match(/>Unassigned<\/option>/g)||[]).length,4);identity(html,'05-reference','Muse');assert(html.includes('Private plan unavailable'));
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

// Legacy head-based private plan review still requires the exact head.
run.view.steps[0].deps=['05-reference'];run.version=4;run.revision='a'.repeat(40);ctx.data.workspace.runs=[run];
write=read=true;ctx.accessMode='owner';ctx.data.access='owner';exec("clearAssignmentPlan(); assignmentRunId='sample'");
result={...structuredClone(fixture),source_head:'b'.repeat(40)};await exec('refreshAssignmentPlan(true)');assert.equal(exec('currentPlan(assignmentModel())'),null);
result={...structuredClone(fixture),source_head:run.revision};await exec('refreshAssignmentPlan(true)');assert(exec('currentPlan(assignmentModel())'));
for(const wrong of [0,-1,1.5,'42','draft',undefined]){run.revision=wrong;result=structuredClone(fixture);await exec('refreshAssignmentPlan(true)');assert.equal(exec('currentPlan(assignmentModel())'),null);}
run.revision=42;run.version=5;
console.log('Exact legacy head and invalid-revision guards passed');

// First-use draft UX does not manufacture run rows, and permits explicit Full create only.
ctx.data.workspace.runs=[];
exec("clearAssignmentPlan(); assignmentRunId='';");
assert.equal(exec('assignmentModel().run.run'),'draft-v6-short');
assert.equal(exec('assignmentModel().run.version'),6);
exec("clearAssignmentPlan(); assignmentRunId='draft-short';");
const draftFixture={...fixture,run_id:'draft-short',source_revision:0,layers:fixture.layers.map(l=>({...l,assignments:l.assignments.map(a=>({...a,state:'pending',planned_agent:null,effective_agent:null}))}))};
let creates=0,loads=0,mutations=0,hasDraft=false;
ctx.fetch=async(path,opts)=>{if(path.includes('assignment-blueprint')){assert.equal(path,'/api/assignment-blueprint?format=short');assert.deepEqual(JSON.parse(opts.body),{confirmed:true});creates++;hasDraft=true;return {ok:true,json:async()=>draftFixture}}
 if(opts?.method==='POST'){mutations++;return {ok:true,json:async()=>({...draftFixture,plan_revision:draftFixture.plan_revision+1,layers:draftFixture.layers.map(l=>({...l,assignments:l.assignments.map(a=>({...a,planned_agent:a.assignment_id===JSON.parse(opts.body).assignment_id?JSON.parse(opts.body).agent_id:null}))}))})}}
 loads++;assert.equal(path,'/api/assignment-plan?run=draft-short');return hasDraft?{ok:true,json:async()=>draftFixture}:{ok:false,status:404}};
assert(exec('assignments()').includes('Legacy short draft'));assert(!exec('assignments()').includes('Create private draft'));
await exec('refreshAssignmentPlan()');assert.equal(loads,1);assert(exec('assignments()').includes('Create private draft'));
write=false;assert(!exec('assignments()').includes('Create private draft'));await exec('createDraftPlan()');assert.equal(creates,0);
write=true;await exec('createDraftPlan()');assert.equal(creates,1);html=exec('assignments()');const definitions=JSON.parse(fs.readFileSync(new URL('../../workflow-v5.json',import.meta.url),'utf8'));for(const step of definitions.steps)assert.equal(exec('draftStepNames['+JSON.stringify(step.id)+']'),step.role);assert(rowHTML(html,'05-reference').includes('<strong>Reference</strong>'));identity(html,'01-research','Unassigned');assert(!/>Layer \d+</.test(html));assert.equal((html.match(/>Unassigned<\/option>/g)||[]).length,4);assert(!html.includes('Existing run reassignment'));assert(!html.includes('Create private draft'));
exec("changePlanChoice('01-research','Muse')");await exec("savePlanChoice('01-research')");assert.equal(mutations,1);
read=false;assert(!exec('currentPlan(assignmentModel())'));write=false;await exec('createDraftPlan()');assert.equal(creates,1);
console.log('Console draft UI: no implicit creation, explicit Full create, all Unassigned, no legacy reassign or mutation from Read only and None passed');

// Live v5 is now a direct GitHub handoff, never a private shadow selection.
const token='c'.repeat(64),head='d'.repeat(40),names=['Gemini','ChatGPT','Claude','Muse/Subhajit'];
let canonical={...structuredClone(fixture),run_id:'sample',plan_revision:10,source_revision:42,source_head:head,source_review:token,manual_available:true};
for(const a of canonical.layers[0].assignments){a.canonical_agent=run.view.steps.find(r=>r.id===a.step_id)?.agent==='Muse'?'Muse/Subhajit':run.view.steps.find(r=>r.id===a.step_id)?.agent??null;a.planned_agent='Muse/Subhajit';a.effective_agent=a.canonical_agent;a.eligible_agents=names.map(agent_id=>({agent_id,availability:'unavailable',capability_status:'unknown',selectable:false}))}
let posts=[],gets=0,conflict=false,badReply=false,oldRead=null,replyOverride=null;
const fetchLive=async(path,opts)=>{
 if(opts?.method==='POST'){
  assert.equal(path,'/api/manual-assignment?run=sample');const body=JSON.parse(opts.body);posts.push(body);
  assert.deepEqual(Object.keys(body).sort(),['agent_id','assignment_id','confirmed','expected_source_review','expected_source_revision']);assert.equal(body.confirmed,true);
  assert.equal(body.expected_source_revision,canonical.source_revision);assert.equal(body.expected_source_review,canonical.source_review);
  if(conflict)return {ok:false,status:409};
  const a=canonical.layers[0].assignments.find(x=>x.assignment_id===body.assignment_id);assert.equal(a.state,'pending');assert.ok(body.agent_id===null||names.includes(body.agent_id));
  canonical=structuredClone(canonical);const target=canonical.layers[0].assignments.find(x=>x.assignment_id===body.assignment_id),unchanged=target.canonical_agent===body.agent_id;
  if(!unchanged){canonical.source_revision++;canonical.source_head=canonical.source_revision.toString(16).padStart(40,'0');canonical.source_review=canonical.source_revision.toString(16).padStart(64,'0');target.canonical_agent=body.agent_id;target.effective_agent=null}
  const out={ok:true,publication:unchanged?'unchanged':'committed',assignment_id:body.assignment_id,canonical_agent:body.agent_id,source_revision:canonical.source_revision,source_head:canonical.source_head,execution_authorized:badReply};
  return {ok:true,json:async()=>out};
 }
 assert.equal(path,'/api/assignment-plan?run=sample');gets++;
 if(oldRead){const p=oldRead;oldRead=null;return p}
 const view=replyOverride||canonical;return {ok:true,json:async()=>structuredClone(view)};
};
ctx.fetch=fetchLive;ctx.data.workspace.runs=[run];ctx.data.account='synthetic-account';ctx.data.actorProfile='synthetic-owner';ctx.accessMode='owner';ctx.tab='assignments';read=write=visible=true;editing=false;confirming=true;run.version=5;run.revision=42;
const open=()=>exec("openManualAssignment('01-research')"),stamp=()=>exec('planStamp(assignmentModel())'),choose=(agent,s=stamp())=>exec("changeManualChoice('01-research',"+JSON.stringify(agent)+","+JSON.stringify(s)+")"),apply=(s=stamp())=>exec("applyManualChoice('01-research',"+JSON.stringify(s)+")");
exec("clearAssignmentPlan(); assignmentRunId='sample'");
// Cached live run is rendered normally, with no private-plan read until edit.
html=exec('assignments()');assert(html.includes('data-open-manual="01-research"'));assert(!html.includes('data-open-manual="08-motion"'));assert(!html.includes('aria-label="Planned agent for '));assert(!html.includes('data-save-plan'));identity(html,'01-research','Gemini');action(html,'01-research','Switch');assert(html.indexOf('data-assignment-row="05-reference"')<html.indexOf('data-assignment-row="01-research"'));assert(!/>Layer \d+</.test(html));assert(rowHTML(html,'05-reference').includes('<strong>Reference</strong>'));assert(rowHTML(html,'01-research').includes('<strong>Research</strong>'));assert(rowHTML(html,'01-research').includes('/agent-icons/gemini.png'));assert(rowHTML(html,'05-reference').includes('assignment-logo muse'));assert(!rowHTML(html,'05-reference').includes('/agent-icons/'));
await exec('refreshAssignmentPlan()');await exec('refreshAssignmentPlan(true)');assert.equal(gets,0);assert.equal(posts.length,0);
await open();assert.equal(gets,1);assert(stamp().includes(token));html=exec('assignments()');for(const name of names)assert(html.includes('value="'+name+'"'));assert(html.includes('value="Gemini" selected'));assert(!html.includes('aria-label="Planned agent for '));
choose('Claude');assert.equal(posts.length,0);confirming=false;await apply();assert.equal(posts.length,0);confirming=true;await apply();
assert.equal(posts.length,1);assert.deepEqual(posts[0],{assignment_id:'01-research',agent_id:'Claude',expected_source_revision:42,expected_source_review:token,confirmed:true});assert.equal(gets,1,'verified mutation response needs no additional GET');
html=exec('assignments()');identity(html,'01-research','Claude');assert(rowHTML(html,'01-research').includes('GitHub confirmed · rev 43'));assert(rowHTML(html,'01-research').includes('/agent-icons/claude.png'));assert.equal(run.view.steps[0].state,'pending','manual assignment is not a claim');
// Private plan mutation cannot be invoked in a live canonical run.
exec("changePlanChoice('01-research','Muse/Subhajit')");await exec("savePlanChoice('01-research')");assert.equal(posts.length,1);
// The user can explicitly review a newer verified source before normal dashboard
// sync, then remove to canonical Unassigned using the exact newest token.
await open();assert.equal(gets,2);assert.equal(exec('currentPlan(assignmentModel()).source_revision'),43);assert(exec('assignments()').includes('value="Claude" selected'));
choose('');assert(exec('assignments()').includes('Remove assignment'));await apply();assert.equal(posts.length,2);assert.equal(posts[1].agent_id,null);assert.equal(posts[1].expected_source_revision,43);assert.equal(gets,2);
html=exec('assignments()');identity(html,'01-research','Unassigned');assert(rowHTML(html,'01-research').includes('GitHub confirmed · rev 44'));action(html,'01-research','Assign');assert.equal(run.view.steps[0].state,'pending');
// No idle scoped read or duplicate POST: even forced read without an open
// edit does nothing; raw dashboard ticker has no assignment request.
await exec('refreshAssignmentPlan()');await exec('refreshAssignmentPlan(true)');assert.equal(gets,2);assert.equal(posts.length,2);assert(!app.includes('tickAssignmentPlan()'));
// A stale verified review below the last GitHub-confirmed revision cannot
// apply, and a missing write binding or source-review token remains locked.
replyOverride={...structuredClone(canonical),source_revision:43};await open();choose('Gemini');await apply();assert.equal(posts.length,2);exec('closeManualAssignment()');
replyOverride={...structuredClone(canonical),manual_available:false};await open();assert(exec('assignments()').includes('Manual GitHub publication is not configured.'));choose('Gemini');await apply();assert.equal(posts.length,2);exec('closeManualAssignment()');
replyOverride={...structuredClone(canonical),source_review:'not-valid'};await open();assert.equal(exec('currentPlan(assignmentModel())'),null);choose('Gemini');await apply();assert.equal(posts.length,2);exec('closeManualAssignment()');replyOverride=null;
// Role and visibility controls: cached canonical record is readable, but
// Read only/None cannot even start the Full-only manual review/action.
let before=gets;write=false;assert(!exec('assignments()').includes('data-open-manual'));await open();await apply();assert.equal(gets,before);assert.equal(posts.length,2);read=false;await open();assert.equal(gets,before);read=write=true;visible=false;await open();assert.equal(gets,before);visible=true;
// Exact stale DOM token is rejected after a changed scoped review; focused
// controls are not repainted by a read completion.
await open();let oldStamp=stamp();choose('ChatGPT',oldStamp);const next=structuredClone(canonical);next.source_revision++;next.source_head='e'.repeat(40);next.source_review='f'.repeat(64);replyOverride=next;editing=true;let beforeRender=rendered;await exec('refreshAssignmentPlan(true)');assert.equal(rendered,beforeRender);assert.equal(ctx.draftRefreshPending,true);await apply(oldStamp);assert.equal(posts.length,2);editing=false;ctx.draftRefreshPending=false;replyOverride=null;exec('closeManualAssignment()');
// GitHub conflict or malformed success cannot be considered an assignment,
// and no client retries a POST automatically.
await open();choose('Gemini');conflict=true;await apply();assert.equal(posts.length,3);assert(exec('assignments()').includes('GitHub source changed. Refresh the review before trying again.'));await apply();assert.equal(posts.length,3);conflict=false;exec('closeManualAssignment()');
await open();choose('Gemini');badReply=true;await apply();assert.equal(posts.length,4);assert(exec('assignments()').includes('GitHub assignment not confirmed.'));badReply=false;exec('closeManualAssignment()');
// An unresolved manual POST blocks a duplicate after route navigation. Its
// late old-view result cannot resurrect cached controls or demonstrate success.
await open();choose('ChatGPT');let finish,crossWrites=0;ctx.fetch=(path,opts)=>opts?.method==='POST'?new Promise(resolve=>{crossWrites++;finish=async()=>resolve(await fetchLive(path,opts))}):fetchLive(path,opts);
const pending=apply();assert.equal(crossWrites,1);exec("clearAssignmentPlan(); assignmentRunId='sample'");await open();await apply();assert.equal(crossWrites,1);await finish();await pending;assert.equal(exec('currentPlan(assignmentModel())'),null);assert(!rowHTML(exec('assignments()'),'01-research').includes('GitHub confirmed · rev '+canonical.source_revision));
// A normal authoritative workflow snapshot is the long-term view, not a
// fabricated local provider state or a private plan.
run.revision=canonical.source_revision;run.view.steps[0].agent=canonical.layers[0].assignments.find(a=>a.step_id==='01-research').canonical_agent??'Unassigned';identity(exec('assignments()'),'01-research','ChatGPT');assert(rowHTML(exec('assignments()'),'01-research').includes('/agent-icons/chatgpt.png'));assert.equal(run.view.steps[0].state,'pending');assert.equal(reqs.length,1);
assert(app.includes('openManualAssignment(b.dataset.openManual)'));assert(app.includes('changeManualChoice(e.target.dataset.manualAgent,e.target.value,e.target.dataset.manualStamp)'));assert(app.includes('applyManualChoice(b.dataset.applyManual,b.dataset.manualStamp)'));assert(app.includes('const POLL_MS=30000,ERROR_POLL_MS=120000'));
console.log('Console live v5: no idle traffic, Full-only direct GitHub assignment/remove, exact fresh-review CAS, one verified mutation, stale/role/visibility/conflict/late-response guards passed');

// Long-idle canonical handoffs remain editable with the saved exact source
// token when the dedicated writer is available; the POST itself rechecks head.
ctx.fetch=fetchLive;canonical.fresh=false;const idleGets=gets,idlePosts=posts.length;await open();assert.equal(gets,idleGets+1);assert(exec('assignments()').includes('Reviewed saved GitHub revision'));choose('Claude');await apply();assert.equal(posts.length,idlePosts+1);assert.equal(gets,idleGets+1);assert.equal(posts.at(-1).agent_id,'Claude');identity(exec('assignments()'),'01-research','Claude');assert(rowHTML(exec('assignments()'),'01-research').includes('GitHub confirmed · rev '+canonical.source_revision));
console.log('Long-idle exact saved review performs one explicit GitHub mutation; no idle polling or provider execution');

for(const [id,label] of Object.entries({'05-reference':'Reference','01-research':'Research','02-hooks':'Hooks','03-script':'Script','04-critic':'Critic','06-art':'Art','07-voice':'Voice','08-motion':'Motion','09-render-qa':'Render & QA','10-package':'Packaging','11-quality-check':'Quality check','12-upload':'Upload'}))assert.equal(exec('assignmentStepLabel('+JSON.stringify({id,label:'Optional visual brief'})+')'),label);
assert.equal(exec("assignmentStepLabel({id:'custom-step',label:'Historical custom task'})"),'Historical custom task');
console.log('Visible canonical step headings are concise while source IDs, roles and historical fallback labels remain intact.');

// Delayed review must never replace a live native chooser or discard its
// first input at the moment the exact source arrives. Before review the
// staged intent is not authorized to write; a newer matching dashboard
// revision while pending must not discard that review on delivery.
const deferredCase=async({initial,desired,advance,stale=false,claimed=false})=>{
  exec("clearAssignmentPlan(); assignmentRunId='sample'");
  ctx.document=undefined;delete ctx.document;
  const target=run.view.steps.find(r=>r.id==='01-research'),canonicalRow=canonical.layers[0].assignments.find(a=>a.step_id===target.id);
  run.revision=canonical.source_revision;target.agent=initial??'Unassigned';target.state='pending';canonicalRow.canonical_agent=initial;canonicalRow.state='pending';
  const review=structuredClone(canonical);review.source_revision+=advance?1:0;
  if(advance){review.source_head='8'.repeat(40);review.source_review='9'.repeat(64)}
  if(claimed)review.layers[0].assignments.find(a=>a.step_id===target.id).state='claimed';
  let release,reads=0;
  ctx.fetch=async(path,opts)=>{
    if(opts?.method==='POST')throw Error('pre-review or invalid proof may not POST');
    assert.equal(path,'/api/assignment-plan?run=sample');reads++;return await new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>review})});
  };
  const beforePosts=posts.length;
  const pending=open();assert.equal(reads,1);
  const early=rowHTML(exec('assignments()'),'01-research');
  const earlySelect=early.slice(early.indexOf('<select'),early.indexOf('</select>'));
  assert(!earlySelect.slice(0,earlySelect.indexOf('>')).includes('disabled'),'first choice is interactive while review waits');
  assert(earlySelect.includes(initial===null?'value="" selected':'value="'+initial+'" selected'));
  assert.match(early,/data-apply-manual="01-research"[^>]*disabled/);
  const options=['',...names].map(value=>({value,disabled:false}));
  const select={options,value:initial??'',disabled:false,dataset:{manualStamp:''}};
  const applyButton={disabled:true,textContent:initial===null?'Assign':'Switch',dataset:{manualStamp:''},setAttribute(){}};
  const note={textContent:'Reviewing GitHub… Select an agent.'},refreshButton={disabled:true};
  const identity={querySelector:()=>({textContent:initial??'Unassigned'}),set outerHTML(_){throw Error('unchanged identity replaced')}};
  const editor={dataset:{manualEditor:'01-research'},querySelector:s=>s==='select'?select:s==='[data-apply-manual]'?applyButton:s==='.assignment-review-note'?note:null,closest:()=>({querySelector:()=>identity})};
  ctx.document={activeElement:select,querySelectorAll:s=>s==='#body [data-manual-editor]'?[editor]:[],querySelector:s=>s==='#refreshAssignmentPlan'?refreshButton:null};
  const rendersBefore=rendered;
  // First input commits a local native select value while network is held.
  select.value=desired??'';choose(select.value,'');
  assert.equal(select.value,desired??'');assert.equal(select.disabled,false);
  assert.equal(applyButton.disabled,true);assert.equal(rendered,rendersBefore);
  await apply('');assert.equal(posts.length,beforePosts);
  if(advance)run.revision=review.source_revision+(stale?1:0);
  release();await pending;
  assert.equal(rendered,rendersBefore,'review updates the same DOM node, including focused select');
  assert.equal(ctx.document.activeElement,select);
  assert.equal(refreshButton.disabled,false);
  if(stale||claimed){
    assert.equal(select.disabled,true);
    assert.equal(applyButton.disabled,true);
    await apply(select.dataset.manualStamp);assert.equal(posts.length,beforePosts);
  }else{
    assert.equal(select.value,desired??'');
    assert.equal(select.disabled,false);
    assert.equal(applyButton.disabled,false);
    assert.equal(select.dataset.manualStamp,stamp());
    assert.equal(exec('manualSelection.agent'),desired);
  }
  assert.equal(reads,1);
  delete ctx.document;exec('closeManualAssignment()');ctx.fetch=fetchLive;
};
await deferredCase({initial:null,desired:'Gemini',advance:true});
await deferredCase({initial:'Gemini',desired:'Claude',advance:true});
await deferredCase({initial:'Claude',desired:null,advance:true});
await deferredCase({initial:'Gemini',desired:'Claude',advance:true,stale:true});
await deferredCase({initial:'Gemini',desired:'Claude',advance:false,claimed:true});
console.log('Delayed canonical review: immediate staged Assign/Switch/Remove, retained focused native control, exact dashboard revision fence, claimed/rejected proof locks, no pre-review or duplicate POST passed.');
