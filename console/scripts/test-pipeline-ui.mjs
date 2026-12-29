import assert from 'node:assert/strict';
import {createPipelineDesk} from '../worker/pipeline-ui.js';
import {client} from '../worker/studio-client.js';
import {renderActivityRow} from '../worker/activity-layout.js';
import {createCreatorBadges} from '../worker/creator-badge.js';
import vm from 'node:vm';
// Exercise the actual emitted Console adapter (not an alternate renderer).
const escapeHTML=x=>String(x??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
class Node{
 constructor(tag){this.tag=tag;this.attrs={};this.dataset={};this.children=[];this.className='';this.textContent=''}
 setAttribute(key,value){this.attrs[key]=String(value)}
 append(...children){this.children.push(...children)}
 get outerHTML(){const attrs={...this.attrs};if(this.className)attrs.class=this.className;for(const [key,value] of Object.entries(this.dataset))attrs['data-'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())]=value;const head='<'+this.tag+Object.entries(attrs).map(([k,v])=>' '+k+'="'+escapeHTML(v)+'"').join('')+'>';return head+(this.tag==='img'?'':escapeHTML(this.textContent)+this.children.map(x=>x.outerHTML).join('')+'</'+this.tag+'>')}
}
const adapterStart=client.indexOf('function consoleActivity('),adapterEnd=client.indexOf('const previewCatalog = ',adapterStart);
assert(adapterStart>=0&&adapterEnd>adapterStart);
const activityRow=vm.runInNewContext(client.slice(adapterStart,adapterEnd)+';consoleActivity',{document:{createElement:tag=>new Node(tag)},renderActivityRow});

const creatorHead='c'.repeat(40),creatorUpdates=[];
const creatorBadges=createCreatorBadges(),creatorFixture={kind:'portal',username:'typed_owner',avatar_url:'/api/run-creator/research/r/'+'a'.repeat(32)+'/avatar?v=2',profile_revision:3};
const badgeStart=client.indexOf('function consoleCreatorMake('),badgeEnd=client.indexOf('// The shared Portal renderer',badgeStart);
const creatorAdapter=vm.runInNewContext(client.slice(badgeStart,badgeEnd)+';consoleCreatorBadge',{document:{createElement:tag=>new Node(tag)},creatorBadges});
const creatorBadge=(record,pipeline,run,slot)=>creatorAdapter(record,pipeline,run,allow,slot);
const stages=[{id:'a',label:'Research',role:'Analyst',deliverable:'Report',dependsOn:[],approvalRequired:false},{id:'b',label:'Review',role:'Reviewer',deliverable:'Review proof',dependsOn:['a'],approvalRequired:true}];
const catalog={schemaVersion:1,pipelines:[{id:'research',label:'Deep Research',description:'Source evidence',objectiveLabel:'Question',stages,metrics:[{key:'citations',label:'Citations'}],inputFields:[]}]};
let lifecycleOpen=[];let paints=0;let state={pipeline:'research',run:'r',objective:'A question',revision:1,steps:{a:{state:'pending',agent:null},b:{state:'pending',agent:null}},approvals:{}},tab='pipeline:research:assignments',writes=0,reads=0,conflict=false,allow=true,write=true,who=1;
global.confirm=()=>true;global.prompt=()=>null;
global.fetch=async (u,o)=>{if(o.method==='POST'){writes++;const p=JSON.parse(o.body);assert.equal(p.expected_revision,state.revision);assert.equal(p.confirmed,true);if(conflict)return {ok:false,status:409,json:async()=>({error:'State changed'})};assert.equal(p.action,'assign');assert.equal(p.changes.length,2);for(const c of p.changes)state.steps[c.step].agent=c.agent;state.revision++;return {ok:true,json:async()=>({state,publication:'committed'})}}reads++;return {ok:true,json:async()=>u==='/api/pipelines'?{source_head:creatorHead,catalog,runs:[{pipeline:'research',run:'r',creator:creatorFixture}]}:{state:structuredClone(state),source_head:creatorHead,creator:creatorFixture}}};
const desk=createPipelineDesk({esc:escapeHTML,card:(a,b)=>a+b,toast(){},activityRow,creatorBadge,updateCreatorBadges:resolve=>creatorUpdates.push([resolve({pipeline:'research',run:'r',slot:'console-universal-list'}),resolve({pipeline:'research',run:'r',slot:'console-universal-current'})]),lifecycleControls:(pipeline,definition,run,revision)=>allow&&write?'<button data-universal-action="lifecycle-create">Create run</button>':'',openLifecycle:opts=>lifecycleOpen.push(opts),readable:()=>allow,writable:()=>allow&&write,scope:()=>who,eligible:()=>true,tab:()=>tab,paint(){paints++}});
desk.enter(tab);await new Promise(r=>setTimeout(r,1));assert(desk.render().includes('Deep Research'));assert(desk.render().includes('Created by typed_owner'));assert(desk.render().includes('data-creator-src='));assert(!desk.render().includes('id="universalRun"'));assert(!desk.render().includes(' src="/api/run-creator/'));await desk.click({dataset:{universalAction:'select-run',universalRun:'r'}});assert(desk.render().includes('Agent assignments'));assert(desk.render().includes('data-universal-run="r" aria-pressed="true"'));
await desk.change({target:{dataset:{universalAgent:'a'},value:'Claude'}});await desk.change({target:{dataset:{universalAgent:'b'},value:'Gemini'}});assert.equal(writes,0);assert(desk.render().includes('Commit (2)'));
const scope=desk.creatorRefreshScope(),beforePaint=paints,beforeReads=reads;assert(scope);
const renamed={...creatorFixture,username:'renamed_owner',avatar_url:creatorFixture.avatar_url.replace('v=2','v=3'),profile_revision:4};
const refreshData={source_head:creatorHead,runs:[{pipeline:'research',run:'r',creator:renamed}]};
assert(desk.applyCreatorRefresh(refreshData,scope));assert.equal(paints,beforePaint);assert.equal(reads,beforeReads);assert(desk.render().includes('Commit (2)'),'uncommitted assignment draft unchanged');
assert.equal(creatorUpdates.at(-1)[0].creator.username,'renamed_owner');assert.equal(creatorUpdates.at(-1)[1].creator.avatar_url,renamed.avatar_url);
assert(desk.applyCreatorRefresh({...refreshData,source_head:'d'.repeat(40)},scope));assert.deepEqual(creatorUpdates.at(-1).map(x=>x.creator),[undefined,undefined]);assert.equal(desk.creatorRefreshScope(),null);assert.equal(paints,beforePaint);assert(desk.render().includes('Commit (2)'));assert.equal(desk.applyCreatorRefresh(refreshData,scope),false);
await desk.click({dataset:{universalAction:'refresh'}});assert(desk.creatorRefreshScope());
conflict=true;await desk.click({dataset:{universalAction:'assign'}});assert.equal(writes,1);assert(desk.render().includes('Refresh before retrying'));assert(desk.render().includes('Commit (2)'));
await desk.click({dataset:{universalAction:'assign'}});assert.equal(writes,1);await desk.click({dataset:{universalAction:'refresh'}});conflict=false;const beforeCommit=reads;await desk.click({dataset:{universalAction:'assign'}});assert.equal(reads,beforeCommit,'verified existing mutation does not reread catalog');assert.equal(writes,2);assert.equal(state.revision,2);assert.equal(state.steps.a.agent,'Claude');assert.equal(state.steps.b.agent,'Gemini');
const priorCreatorScope=desk.creatorRefreshScope();allow=false;desk.clear();assert.equal(desk.applyCreatorRefresh(refreshData,priorCreatorScope),false);assert(desk.render().includes('Access unavailable'));await desk.click({dataset:{universalAction:'assign'}});assert.equal(writes,2);
console.log('PASS catalog domain, local batch, one verified mutation, conflict preservation, read access guard');

// Selected-run parity uses only the current verified projection and never reads all domain views.
allow=true;who=2;tab='pipeline:research:dashboard';state.definition=catalog.pipelines[0];state.steps.a={state:'done',agent:'Claude',report_sha256:'a'.repeat(64)};state.steps.b={state:'claimed',agent:'Muse/Subhajit'};state.events=[{action:'claim',revision:2,agent:'Muse/Subhajit',step:'b'}];
const traffic=[],views={handoffs:{edges:[{from:'a',to:'b',ready:true}],ready:[],events:state.events},recovery:{blocked:[],releasable:[{step:'b',agent:'Muse'}]},quality:{gates:[{step:'b',required:true,approved:true,agent:'Gemini'}],criteria:[{step:'a',deliverable:'Report',role:'Analyst'}],reports:[{step:'a',sha256:'a'.repeat(64),verified:true}]},review:{gates:[],events:state.events},analytics:{total:2,pending:0,claimed:1,done:1,assigned:2,approved:1,revision:state.revision,events:{claim:1}}};
const mutations=[];
global.fetch=async (u,o)=>{traffic.push([u,o.method||'GET']);if(o.method==='POST'){const b=JSON.parse(o.body);assert.equal(u,'/api/pipelines/research/r');assert.equal(b.step,'b');assert.equal(b.confirmed,true);assert.equal(b.expected_revision,state.revision);mutations.push(b);if(b.action==='release'){assert.equal(b.agent,'Muse');state.steps.b.state='pending';delete state.approvals.b;views.recovery.releasable=[]}else if(b.action==='approve'){assert.equal(b.public_safe,true);assert.equal(b.quote,'Approved public-safe evidence');state.approvals.b={quote:b.quote,revision:state.revision}}else if(b.action==='claim'){assert.equal(b.agent,'Muse');state.steps.b.state='claimed'}else if(b.action==='complete'){assert.equal(b.agent,'Muse');assert.equal(b.public_safe,true);assert.equal(b.report,'Public-safe completion');state.steps.b.state='done';state.steps.b.report_sha256='b'.repeat(64)}else assert.fail('unexpected mutation '+b.action);state.revision++;return {ok:true,json:async()=>({state:structuredClone(state),publication:'committed'})}}const v=u.split('/').at(-1);return {ok:true,json:async()=>u==='/api/pipelines'?{catalog,runs:[{pipeline:'research',run:'r'},{pipeline:'research',run:'other'}]}:u.includes('/reports/')?{pipeline:'research',run:'r',step:'a',revision:state.revision,sha256:'a'.repeat(64),report:'Verified actual report'}:views[v]?{pipeline:'research',run:'r',revision:state.revision,view:v,data:views[v]}:{state:v==='other'?{...structuredClone(state),run:'other'}:structuredClone(state)}}};
desk.clear();desk.enter(tab);await new Promise(r=>setTimeout(r,1));assert(desk.render().includes('Create run'));await desk.click({dataset:{universalAction:'lifecycle-create'}});assert.equal(lifecycleOpen.at(-1).pipeline,'research');assert.equal(lifecycleOpen.at(-1).action,'create');const readsBeforeOldCreate=traffic.length;await desk.click({dataset:{universalAction:'create'}});assert.equal(traffic.length,readsBeforeOldCreate,'old direct creation path removed');
await desk.click({dataset:{universalAction:'select-run',universalRun:'r'}});
for(const [v,title] of Object.entries({dashboard:'Deliverables',handoffs:'Claim and handoff history',assignments:'Agent assignments',recovery:'Recover claimed stages',quality:'Pinned quality deliverables',review:'Run event ledger',analytics:'Recorded run totals'})){tab='pipeline:research:'+v;const before=traffic.length;desk.enter(tab);await new Promise(r=>setTimeout(r,1));assert(desk.render().includes(title),v);assert(!desk.render().includes('Muse/Subhajit'),v);if(v==='dashboard'||v==='assignments'||v==='recovery')assert(desk.render().includes('/agent-icons/muse.png'),v);assert.equal(traffic.length-before,views[v]?1:0,v)}
tab='pipeline:research:quality';desk.enter(tab);await new Promise(r=>setTimeout(r,1));await desk.click({dataset:{universalAction:'report',step:'a'}});assert(desk.render().includes('Verified actual report'));
tab='pipeline:research:recovery';desk.enter(tab);await new Promise(r=>setTimeout(r,1));const beforeRelease=traffic.length;await desk.click({dataset:{universalAction:'release',step:'b'}});assert.deepEqual(traffic.slice(beforeRelease).map(([url,method])=>[url,method]),[['/api/pipelines/research/r','POST'],['/api/pipelines/research/r/recovery','GET']]);assert.equal(traffic.filter(([,method])=>method==='POST').length,1);assert.equal(state.steps.b.state,'pending');
for(const retired of ['live','agents','controls']){tab='pipeline:research:'+retired;assert.equal(desk.isTab(tab),false);const before=traffic.length;desk.enter(tab);await new Promise(r=>setTimeout(r,1));assert.equal(traffic.length,before,'retired route has no activity '+retired)}
tab='pipeline:research:dashboard';desk.enter(tab);await new Promise(r=>setTimeout(r,1));
function actionButton(action,step='b'){
 const html=desk.render(),match=html.match(new RegExp('data-universal-dashboard="([^"]+)" data-universal-action="'+action+'" data-step="'+step+'"'));
 assert(match,'current Dashboard control '+action);
 return {dataset:{universalDashboard:match[1],universalAction:action,step}};
}
assert(desk.render().includes('02 Review'));assert(desk.render().includes('activity-layout-actions'));assert(!desk.render().includes('Muse/Subhajit'));
global.prompt=()=> 'Approved public-safe evidence';
const stale=actionButton('approve');await desk.click({dataset:{universalAction:'select-run',universalRun:'other'}});const beforeStale=traffic.length;await desk.click(stale);assert.equal(traffic.length,beforeStale,'old detached Dashboard control cannot act on same-revision new run');
await desk.click({dataset:{universalAction:'select-run',universalRun:'r'}});await desk.click(actionButton('approve'));assert.equal(state.approvals.b.quote,'Approved public-safe evidence');
await desk.click(actionButton('claim'));assert.equal(state.steps.b.state,'claimed');
let safe=false;global.document={querySelectorAll(selector){if(selector==='[data-universal-report]')return [{dataset:{universalReport:'b'},value:'Public-safe completion'}];if(selector==='[data-universal-complete-safe]')return [{dataset:{universalCompleteSafe:'b'},checked:safe}];return []}};
let completion=actionButton('complete');const unsafeBefore=traffic.length;await desk.click(completion);assert.equal(traffic.length,unsafeBefore,'unchecked report makes no request');safe=true;await desk.click(actionButton('complete'));assert.equal(state.steps.b.state,'done');assert(desk.render().includes('Evidence recorded'));
assert.deepEqual(mutations.map(m=>m.action),['release','approve','claim','complete']);
write=false;assert(!/data-universal-action="(?:approve|claim|complete)"/.test(desk.render()),'read-only Dashboard has no mutation controls');const beforeDenied=traffic.length;await desk.click(completion);assert.equal(traffic.length,beforeDenied);
assert(!traffic.some(([url])=>/\/(?:live|agents)$/.test(url)));
console.log('PASS all seven canonical views, selected-only projection, verified report viewer, exact release and retained Dashboard approve/claim/complete, stale/run and read-only guards');
