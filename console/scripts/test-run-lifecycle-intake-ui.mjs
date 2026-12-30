import assert from 'node:assert/strict';
import {createRunLifecycleDialog as consoleController,runLifecycleCss as consoleCss} from '../worker/run-lifecycle-ui.js';
import {createRunLifecycleDialog as portalController,runLifecycleCss as portalCss} from '../../portal/worker/run-lifecycle-ui.js';
assert.equal(consoleController.toString(),portalController.toString());assert.equal(consoleCss,portalCss);
// Minimal DOM fixture exercises actual emitted lifecycle controller, not live API.
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.events={};this.dataset={};this.value='';this.attrs={};this.disabled=false;this.checked=false;this.hidden=false;this._text='';this.isConnected=true}
 set textContent(v){this._text=String(v);this.children=[]} get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 replaceChildren(...nodes){this.children=[];this.append(...nodes)}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}}
 insertBefore(n,target){n.parent=this;this.children.splice(this.children.indexOf(target),0,n)}
 setAttribute(k,v){this.attrs[k]=v} addEventListener(k,fn){(this.events[k]??=[]).push(fn)}
 emit(k){for(const fn of this.events[k]||[])fn({preventDefault(){}});this.parent?.emit(k)}
 showModal(){this.open=true} close(){this.open=false} remove(){this.parent.children=this.parent.children.filter(x=>x!==this);this.isConnected=false} focus(){}
}
const flush=()=>new Promise(r=>setImmediate(r)),find=(node,p)=>p(node)?node:node.children.map(c=>find(c,p)).find(Boolean),variants=[];
for(const controllerFactory of [consoleController,portalController])for(const format of ['short','video','clip'])for(const kind of ['original','reference']){
 const body=new Element('body'),doc={body,createElement:tag=>new Element(tag),activeElement:new Element('button')},head='a'.repeat(40),calls=[];
 const controller=controllerFactory({document:doc,scope:()=> 'scope',canRead:()=>true,canWrite:()=>true,fetch:async(path,o)=>{if(o.method==='GET')return {ok:true,json:async()=>({available:true,source_head:head,runs:[]})};const b=JSON.parse(o.body);calls.push(b);return {ok:true,json:async()=>({publication:'committed',execution_authorized:false,action:b.action,pipeline:b.pipeline,run:b.run,source_head:'b'.repeat(40),revision:1})}}});
 controller.sync();await flush();assert(controller.open({pipeline:'video',action:'create'}));await flush();const d=body.children[0];const field=name=>find(d,n=>n.tag==='label'&&n.children[0]?.textContent.startsWith(name));const input=name=>field(name).children[1];const set=(name,value)=>{const el=input(name);el.value=value;el.emit('change');el.emit('input')};
 const submit=find(d,n=>n.tag==='button'&&n.textContent==='Create run'),check=find(d,n=>n.type==='checkbox');assert.equal(field('YouTube URL').hidden,true);assert.equal(field('Topic').hidden,false);assert(!field('Brief'));assert(!field('Target minutes'));
 set('Format',format);set('Run Type','reference');assert.equal(field('Topic').hidden,true);assert.equal(field('YouTube URL').hidden,false);set('YouTube URL','https://youtu.be/ABCDEFGHIJK');set('Run Type','original');assert.equal(field('Topic').hidden,false);assert.equal(field('YouTube URL').hidden,true);set('Topic','Original subject');set('Run Type',kind);set('Run ID','fixture');set('Type the exact confirmation','Create video/fixture');assert(submit.disabled);check.checked=true;check.emit('change');
 if(kind==='reference'){set('YouTube URL','https://not-youtube.invalid/ABCDEFGHIJK');assert(submit.disabled);set('YouTube URL','https://youtu.be/ABCDEFGHIJK')}
 assert(!submit.disabled);await submit.onclick();await flush();assert.equal(calls.length,1);const expected={action:'create',pipeline:'video',run:'fixture',expected_head:head,expected_revision:0,confirmed:true,public_safe:true,quote:'Create video/fixture',format,topic:kind==='original'?'Original subject':'',brief:'',...(kind==='reference'?{reference:'https://youtu.be/ABCDEFGHIJK'}:{}),...(format==='clip'?{}:{direction:kind}),...(format==='video'?{route:kind==='reference'?'reference':'topic'}:{})};assert.deepEqual(calls[0],expected);variants.push([format,kind]);
}
assert.equal(variants.length,12);assert(consoleCss.includes('prefers-reduced-motion:reduce'));assert(consoleCss.includes('dvh'));assert(consoleCss.includes('.run-lifecycle-dialog [hidden]'));console.log('PASS both lifecycle controllers, all six native intake combinations, no hidden-field leakage, exact URL and consent validation, compact responsive CSS.');

// Snapshot reads recover from transient failures even when the dashboard head
// hasn't changed; stale scope responses must not revoke the active session.
for(const factory of [consoleController,portalController]){
 const originalSet=globalThis.setTimeout,originalClear=globalThis.clearTimeout,timers=new Map();let seq=0;
 globalThis.setTimeout=(fn,delay)=>{const id=++seq;timers.set(id,{fn,delay});return id};
 globalThis.clearTimeout=id=>timers.delete(id);
 try{
  let scope='first',calls=0,lost=0,changed=0,respond,respondHung;
  const pending=new Promise(r=>respond=r),hung=new Promise(r=>respondHung=r),head='a'.repeat(40),plan={ok:true,json:async()=>({available:true,source_head:head,runs:[]})};
  const ctrl=factory({document:{},scope:()=>scope,canRead:()=>scope!==null,canWrite:()=>true,authLost:()=>lost++,changed:()=>changed++,fetch:async()=>{calls++;return calls===1?{ok:false,status:503,json:async()=>({})}:calls===3?pending:calls===5?hung:plan}});
  ctrl.sync();await flush();assert(!ctrl.mayCreate());ctrl.sync();assert.equal(calls,1);
  const [id,retry]=Array.from(timers.entries()).find(([,t])=>t.delay===30000);timers.delete(id);retry.fn();await flush();assert(ctrl.mayCreate());assert.equal(calls,2);
  scope='old';ctrl.sync();assert.equal(calls,3);scope='new';ctrl.sync();await flush();assert(ctrl.mayCreate());respond({ok:false,status:401,json:async()=>({})});await flush();assert.equal(lost,0);assert(ctrl.mayCreate());assert.equal(calls,4);
  scope='hung';ctrl.sync();assert.equal(calls,5);const [deadlineId,deadline]=Array.from(timers.entries()).find(([,t])=>t.delay===30000);timers.delete(deadlineId);deadline.fn();await flush();assert(!ctrl.mayCreate());assert.equal(timers.size,1);respondHung({ok:false,status:401,json:async()=>({})});await flush();assert.equal(lost,0);
  scope=null;ctrl.sync();assert(!ctrl.mayCreate());assert.equal(timers.size,0);
 }finally{globalThis.setTimeout=originalSet;globalThis.clearTimeout=originalClear}
}
console.log('PASS transient snapshot retry, stale-account rejection isolation and scoped read cancellation for both lifecycle controllers.');

// The chooser's reviewed preference is carried by the native create modal,
// never silently inserted into an existing run or a generic workflow.
for(const factory of [consoleController,portalController])for(const preference of [{mode:'effort',level:'low'},{mode:'saved_style',style_id:'1'.repeat(32)}]){
 const body=new Element('body'),doc={body,createElement:tag=>new Element(tag),activeElement:new Element('button')},head='a'.repeat(40),calls=[];
 const c=factory({document:doc,scope:()=> 'scope',canRead:()=>true,canWrite:()=>true,visualQualityChoice:()=>preference,fetch:async(path,o)=>{
  if(path==='/api/visual-quality')return {ok:true,json:async()=>({available:true,styles:[{style_id:'1'.repeat(32),style_sha256:'a'.repeat(64),name:'Rea Video'}]})};
  if(o.method==='GET')return {ok:true,json:async()=>({available:true,source_head:head,runs:[]})};
  const b=JSON.parse(o.body);calls.push(b);return {ok:true,json:async()=>({publication:'committed',execution_authorized:false,action:b.action,pipeline:b.pipeline,run:b.run,source_head:'b'.repeat(40),revision:1})};
 }});
 c.sync();await flush();assert(c.open({pipeline:'video',action:'create'}));await flush();await flush();
 const d=body.children[0],input=name=>find(d,n=>n.attrs?.['aria-label']===name),set=(name,value)=>{const n=input(name);n.value=value;n.emit('input')};set('Run ID','fixture');set('Topic','Fixture topic');set('Type the exact confirmation','Create video/fixture');const checkbox=find(d,n=>n.type==='checkbox');checkbox.checked=true;checkbox.emit('change');
 const confirm=find(d,n=>n.tag==='button'&&n.textContent==='Create run');assert(!confirm.disabled);await confirm.onclick();await flush();assert.deepEqual(calls[0].visual_quality,preference);
}
console.log('PASS both native create dialogs carry reviewed effort/saved-style selections, with exact verified list and unchanged default payload.');
