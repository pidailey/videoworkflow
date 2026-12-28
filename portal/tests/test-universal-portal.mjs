import assert from 'node:assert/strict';
import {universalPortal} from '../worker/universal-portal.js';
import {renderActivityRow} from '../worker/activity-layout.js';
import {pipelineNavigation,pipelineLabels,pipelineIcons} from '../worker/pipeline-navigation.js';
class E{
 constructor(t,text='',cls=''){this.tagName=t;this.textContent=text;this.className=cls;this.children=[];this.attrs={};this.dataset={};this.value='';this.classList={toggle(){}}}
 append(...nodes){this.children.push(...nodes)} replaceChildren(...nodes){this.children=nodes} setAttribute(k,v){this.attrs[k]=v} removeAttribute(k){delete this.attrs[k]}
}
const root=new E('div'),area=new E('main'),options=new E('div'),picker=new E('button'),video=new E('div'),videoFolder=new E('details'),navLabel=new E('div'),panel=new E('section');globalThis.document={getElementById:id=>({'universal-folders':root,'workflow-select-options':options,'workflow-select-toggle':picker,'video-pipeline-extra':video,'video-pipeline-folder':videoFolder,'workflow-nav-label':navLabel,'workflow-select-panel':panel})[id]||null};
const stage=(id,label)=>({id,label,role:'Author',deliverable:'Verified report',dependsOn:[],approvalRequired:id==='a'});
const def={id:'builder',label:'Workflow builder',description:'Build a workflow',objectiveLabel:'Objective',stages:[stage('a','Stage A'),stage('b','Stage B')],inputFields:[{id:"default-field",label:"Default input",type:"text",required:true}]};
let state={pipeline:'builder',run:'test-run',objective:'Example',revision:1,steps:{a:{state:'pending',agent:null},b:{state:'pending',agent:null}},approvals:{}};
const retainedProjectionTabs=['handoffs','recovery','quality','review','analytics'];
let access='full',running=false,posts=[],calls=[],controller;const flush=async()=>{for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r))};
const find=(a,p)=>p(a)?a:a.children.map(c=>find(c,p)).find(Boolean);
const render=()=>{area.children=[];controller.render(area)};
controller=universalPortal({navigation:pipelineNavigation,pipelineLabels,pipelineIcons,make:(...a)=>new E(...a),activityRow:record=>renderActivityRow((...a)=>new E(...a),record),role:()=>access,identity:()=>access,active:()=>running,open:()=>{running=true;controller.syncNav('');render()},openVideo:()=>{running=false;controller.syncNav('')},videoRuns:()=>[{name:'sample-video',format:'shorts',revision:4,steps:[{id:'a',state:'done',agent:'ChatGPT'},{id:'09-render-qa',state:'claimed',agent:'Gemini'}]}],videoGraph:{shorts:{'09-render-qa':{role:'Render QA',deps:['a']},a:{role:'Stage A',deps:[]}}},paint:render,authLost:()=>{access='none';controller.reset()},request:async(path,body)=>{calls.push(path);if(body){posts.push(body);if(body.action==='approve'){state.approvals[body.step]={quote:body.quote,revision:state.revision};state.revision++}else if(body.action==='claim'){state.steps[body.step].state='claimed';state.revision++}else if(body.action==='complete'){state.steps[body.step].state='done';state.steps[body.step].report_sha256='a'.repeat(64);state.revision++}else if(body.action==='assign'){for(const {step,agent} of body.changes)state.steps[step].agent=agent;state.revision++;}return {r:{ok:true,status:200},j:{state}}}const view=path.split('/').at(-1);if(retainedProjectionTabs.includes(view))return {r:{ok:true,status:200},j:{pipeline:state.pipeline,run:state.run,view,revision:state.revision,data:{}}};return {r:{ok:true,status:200},j:path==='/api/pipelines'?{catalog:{pipelines:[def]},runs:[{pipeline:'builder',run:'test-run'},{pipeline:'builder',run:'other-run'}]}:path.endsWith('/other-run')?{state:{...state,run:'other-run'}}:{state}}}});
assert.equal(controller.syncNav(''),0);assert.equal(root.children.length,0);assert.equal(options.children.length,21);assert(videoFolder.hidden&&root.hidden&&navLabel.hidden);assert(options.children.every(x=>x.attrs['aria-pressed']==='false'));assert.equal(calls.length,0);
const glyphs=new Set();
for(const [id] of Object.entries(pipelineLabels)){
 const option=options.children.find(x=>x.dataset.workflow===id);option.onclick();await flush();
 assert.equal(root.children.length,1);assert.equal(root.children[0].dataset.pipeline,id);assert(!root.hidden&&videoFolder.hidden);
 const links=root.children[0].children.filter(c=>c.dataset.pipelineTab);assert.deepEqual(links.map(c=>c.dataset.pipelineTab),['dashboard','handoffs','assignments','recovery','quality','review','analytics']);assert(root.children[0].open);
 for(const button of links){const svg=button.children[0].innerHTML;assert(svg.startsWith('<svg '));assert.equal(svg,pipelineIcons[id][button.dataset.pipelineTab]);glyphs.add(svg)}
 assert.equal(options.children.filter(x=>x.attrs['aria-pressed']==='true').length,1);
}
assert.equal(glyphs.size,140);assert.equal(calls.filter(x=>x==='/api/pipelines').length,1);
options.children.find(x=>x.dataset.workflow==='video').onclick();assert(root.hidden&&!videoFolder.hidden);assert.equal(root.children.length,0);assert.deepEqual(video.children.map(c=>c.dataset.pipelineTab),['handoffs','recovery','quality','review','analytics']);
const videoBefore=calls.length;for(const link of video.children){link.onclick();await flush();assert(find(area,x=>x.textContent.includes('sample-video · shorts · Revision 4')),'retained video view '+link.dataset.pipelineTab)}assert.equal(calls.length,videoBefore,'video retained views use current run data without duplicate endpoint GET');
options.children.find(x=>x.dataset.workflow==='builder').onclick();await flush();assert(!root.hidden&&videoFolder.hidden);
let folder=root.children[0];assert.equal(calls.filter(x=>x==='/api/pipelines').length,1);
const create=find(area,x=>x.textContent==='Create run');create.onclick();assert.equal(posts.length,0,'no public-safe confirmation');
const inputFor=label=>find(area,x=>x.tagName==='label'&&x.children[0]?.textContent===label).children[1];
inputFor('Run ID').value='test-run';inputFor('Objective').value='Public objective';inputFor('Owner authorization').value='Public quote';find(area,x=>x.type==='checkbox').checked=true;
const customDefinition={...def,id:'custom-demo',inputFields:[{id:'custom-input',label:'Custom',type:'text',required:true}]};const customField=inputFor('Custom workflow (optional JSON)');customField.value=JSON.stringify(customDefinition);customField.oninput();inputFor('Custom inputs (JSON object)').value=JSON.stringify({'custom-input':'Only custom input'});find(area,x=>x.textContent==='Create run').onclick();await flush();assert.deepEqual(posts[0].inputs,{'custom-input':'Only custom input'});assert.equal(posts[0].definition.id,'custom-demo');assert.equal(posts[0].public_safe,true);posts=[];
folder.children.find(x=>x.dataset.pipelineTab==='dashboard').onclick();find(area,x=>x.textContent==='test-run').onclick();await flush();assert.equal(find(area,x=>x.textContent==='Approve'),undefined,'unassigned approval blocked');

folder.children.find(x=>x.dataset.pipelineTab==='assignments').onclick();find(area,x=>x.textContent==='test-run').onclick();await flush();
const selects=[];function collect(a){if(a.tagName==='select')selects.push(a);a.children.forEach(collect)}collect(area);
assert.equal(selects.length,2);
assert(selects.every(x=>x.children.some(y=>y.value==='Muse')&&!x.children.some(y=>y.value==='Muse/Subhajit')));
state.steps.a.agent='Muse/Subhajit';find(area,x=>x.textContent==='Refresh').onclick();await flush();const legacyPicker=find(area,x=>x.tagName==='select');assert.equal(legacyPicker.value,'Muse');assert(find(area,x=>x.tagName==='img'&&x.attrs.src==='/agent-icons/muse.png'));legacyPicker.onchange();assert.equal(posts.length,0);assert(find(area,x=>x.textContent==='Commit assignments').disabled);assert.equal(state.steps.a.agent,'Muse/Subhajit','historical raw state unchanged');
const fresh=[];function gather(a){if(a.tagName==='select')fresh.push(a);a.children.forEach(gather)}gather(area);selects.splice(0,selects.length,...fresh);selects[0].value='Gemini';selects[0].onchange();selects[1].value='Muse';selects[1].onchange();assert.equal(posts.length,0);
find(area,x=>x.textContent==='Commit assignments').onclick();await flush();assert.equal(posts.length,1);assert.deepEqual(posts[0].changes,[{step:'a',agent:'Gemini'},{step:'b',agent:'Muse'}]);
const catalogBefore=calls.filter(x=>x==='/api/pipelines').length;folder.children.find(x=>x.dataset.pipelineTab==='dashboard').onclick();await flush();assert.equal(calls.filter(x=>x==='/api/pipelines').length,catalogBefore,'same-run tab switch skips catalog GET');
const staleRow=find(area,x=>x.dataset.activityStep==='a');assert(staleRow&&find(staleRow,x=>x.textContent==='01 Stage A'));
find(staleRow,x=>x.tagName==='input'&&x.type==='text').value='Detached old run';find(staleRow,x=>x.tagName==='input'&&x.type==='checkbox').checked=true;const staleApprove=find(staleRow,x=>x.textContent==='Approve');
find(area,x=>x.textContent==='other-run').onclick();await flush();assert(find(area,x=>x.textContent.includes('other-run · Revision ')));const beforeStale=calls.length;staleApprove.onclick();assert.equal(posts.length,1,'detached earlier-run action must not mutate');assert.equal(calls.length,beforeStale,'detached action made no request');
find(area,x=>x.textContent==='test-run').onclick();await flush();
const approve=find(area,x=>x.textContent==='Approve');approve.onclick();assert.equal(posts.length,1,'approval unchecked');
const arow=find(area,x=>x.dataset.activityStep==='a');
find(arow,x=>x.tagName==='input'&&x.type==='text').value='Public-safe approval';
find(arow,x=>x.tagName==='input'&&x.type==='checkbox').checked=true;find(arow,x=>x.textContent==='Approve').onclick();await flush();assert.equal(posts[1].public_safe,true);assert.equal(posts[1].action,'approve');assert.equal(posts[1].confirmed,true);assert.equal(posts[1].expected_revision,state.revision-1);assert.equal(posts[1].step,'a');
find(area,x=>x.textContent==='Record claim').onclick();await flush();
const complete=find(area,x=>x.textContent==='Complete with report');complete.onclick();assert.equal(posts.length,3,'report unchecked');
const row=find(area,x=>x.dataset.activityStep==='a');find(row,x=>x.tagName==='textarea').value='Public-safe result';find(row,x=>x.tagName==='input'&&x.type==='checkbox').checked=true;find(row,x=>x.textContent==='Complete with report').onclick();await flush();assert.equal(posts[3].public_safe,true);assert.equal(posts[3].action,'complete');assert.equal(posts[3].confirmed,true);assert.equal(posts[3].expected_revision,state.revision-1);assert.equal(posts[3].step,'a');assert.equal(posts[2].action,'claim');assert.equal(posts[2].step,'a');
for(const tab of retainedProjectionTabs){const before=calls.length;folder.children.find(x=>x.dataset.pipelineTab===tab).onclick();await flush();assert(calls.slice(before).includes('/api/pipelines/builder/test-run/'+tab),'retained projection '+tab);assert(!find(area,x=>String(x.textContent).includes('Verified data unavailable')),'retained projection rendered '+tab)}
assert(!calls.some(path=>/\/(?:agents|live)$/.test(path)),'removed UI projection never fetched');
access='read_only';controller.syncNav('');folder=root.children[0];folder.children.find(x=>x.dataset.pipelineTab==='assignments').onclick();await flush();find(area,x=>x.textContent==='test-run').onclick();await flush();assert(find(area,x=>x.textContent==='Commit assignments').disabled);
folder.children.find(x=>x.dataset.pipelineTab==='dashboard').onclick();await flush();assert(!find(area,x=>['Approve','Record claim','Complete with report'].includes(x.textContent)),'read-only dashboard cannot mutate');const beforeDenied=calls.length;staleApprove.onclick();assert.equal(calls.length,beforeDenied,'detached owner action after downgrade must not request');
access='none';assert.equal(controller.syncNav(''),0);assert.equal(root.hidden,true);console.log('PASS: 21 choices; only 7 universal / 5 video links, retained Dashboard public-safe operations and revision gates, no Live/Agents projections, read-only and denied scope.');
