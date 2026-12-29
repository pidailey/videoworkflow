// Authenticated Console browser code, emitted unchanged as /app.js.
import {mountStyles} from './style-library.js';
import {visiblePollPanel} from './scoped-poll.js';
import {createPipelineDesk} from './pipeline-ui.js';
import {createRunLifecycleDialog} from './run-lifecycle-ui.js';
import {renderActivityRow} from './activity-layout.js';
import {createCreatorBadges} from './creator-badge.js';
import {createCreatorRefreshPoll} from './creator-refresh.js';
import {pipelineNavigation,pipelineLabels} from './pipeline-navigation.js';
import {resolveConsoleWorkflowView,consoleWorkflowViewUrl,consoleWorkflowChoices,createWorkflowPicker} from './workflow-picker.js';
import styleCatalog from '../../codevideo/presets/index.json' with {type:'json'};
const previewCatalog={defaults:styleCatalog.defaults,entries:Object.fromEntries(Object.entries(styleCatalog.presets)
 .filter(([key])=>!styleCatalog.archived?.includes(key))
 .map(([key,v])=>[key,styleCatalog.previews?.[key]||{palette:v.tags}]))};
const client=`
const mountStyles = ${mountStyles.toString()};
const createRunLifecycleDialog = ${createRunLifecycleDialog.toString()};
const visiblePollPanel = ${visiblePollPanel.toString()};
const renderActivityRow = ${renderActivityRow.toString()};
const createCreatorRefreshPoll = ${createCreatorRefreshPoll.toString()};
const createCreatorBadges = ${createCreatorBadges.toString()};
const creatorBadges=createCreatorBadges();
function consoleCreatorMake(tag,value,cls){const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value);if(cls)n.className=cls;return n}
function consoleCreatorBadge(record,pipeline,run,allowed,slot){return creatorBadges.badge(consoleCreatorMake,record,{pipeline,run,allowed,slot}).outerHTML}
// The shared Portal renderer is pure DOM construction. Serialize the same
// element tree for the Console's existing string renderer. For clickable
// list nodes, use only phrasing descendants and retain the inspector key.
function consoleActivity(record,selected=false,actions=''){
 const clickable=record.tag==='button';if(typeof actions!=='string'||clickable&&actions)throw Error('Invalid activity controls');
 const make=(tag,text,cls)=>{const node=document.createElement(clickable&&['div','p'].includes(tag)?'span':tag);if(text!==undefined)node.textContent=String(text);if(cls)node.className=cls;return node};
 const name=record.agent==='Muse/Subhajit'?'Muse':record.agent,slugs={ChatGPT:'chatgpt',Claude:'claude',Gemini:'gemini',Muse:'muse'};
 let icon;if(Object.hasOwn(slugs,name)){icon=make('img');icon.setAttribute('src','/agent-icons/'+slugs[name]+'.png');icon.setAttribute('alt','');icon.setAttribute('aria-hidden','true')}
 const row=renderActivityRow(make,{...record,tag:clickable?'button':'div',agent:name,icon});
 if(clickable){row.type='button';row.dataset.node=String(record.id??'');row.setAttribute('aria-pressed',String(!!selected))}
 const html=row.outerHTML;if(!actions)return html;
 // Only existing internal pipeline-ui control markup (its dynamic IDs/text
 // already escaped) may be added; never pass server data as action HTML.
 if(!html.endsWith('</div>'))throw Error('Invalid activity row');return html.slice(0,-6)+'<div class="activity-layout-actions">'+actions+'</div></div>';
}
const previewCatalog = ${JSON.stringify(previewCatalog)};
const pipelineNavigation = ${JSON.stringify(pipelineNavigation)};
const pipelineLabels = ${JSON.stringify(pipelineLabels)};
const $=s=>document.querySelector(s),esc=x=>String(x??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const allowedUrl=v=>{try{let u=new URL(v);return u.protocol==='https:'&&['github.com','drive.google.com','www.youtube.com','youtu.be'].includes(u.hostname)?u.href:'#'}catch{return '#'}};
const link=(url,t)=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(allowedUrl(url))+'">'+esc(t)+'</a>';
let lastPoll=0,nextPoll=0,pollError=false,assignmentRunId="",dashboardETag=null;
const POLL_MS=30000,ERROR_POLL_MS=120000,NATIVE_POLL_MS=60000,INFRA_POLL_MS=300000;
let studioLocked=false,appOpen=true,consoleRouteEpoch=0,pushReady=null,pushConfig=null,pushConfigEpoch=0,pushConfigLoading=false,pushConfigAttemptAt=null;
function canPoll(){return appOpen&&!studioLocked&&navigator.onLine&&document.visibilityState==='visible'}
function isWorkflowView(name){return ['dashboard','handoffs','assignments','recovery','qa','review'].includes(name)}
function pollDelay(){return pollError?ERROR_POLL_MS:POLL_MS}
let accessMode='unknown';
let data=null,profile=localStorage.getItem('pidailey-profile')||'workspace',tab=(location.pathname==='/stats'||new URLSearchParams(location.search).get('view')==='cloudflare')?'cloudflare':'dashboard',runIndex=0,loading=false;
const fmt=t=>t?new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'Not synced';
const pill=(x,t)=>'<span class="pill '+(x==='done'||x==='approved'||x==='ok'||x==='pass'||x==='ready'?'good':x==='claimed'||x==='paused'||x==='warning'?'warn':x==='blocked'||x==='fail'||x==='error'?'bad':'')+'">'+esc(t||x)+'</span>';
const card=(title,html,span='span6',panel='')=>'<section class="card '+span+(typeof tab!=='undefined'&&['analytics','cloudflare','api'].includes(tab)?' monitor-card':'')+'"'+(panel?' data-console-poll="'+esc(panel)+'"':'')+'><h2>'+esc(title)+'</h2>'+html+'</section>';
// Use the actual card viewport, not the tab or the long scrolling body.
// Explicit refresh and mutation handlers do not pass through this gate.
function consolePanelVisible(panel){
 if(!canPoll())return false;
 const selector=panel==='infra'?'#body .monitor-card:not([data-console-poll="native"]):not([data-console-poll="gateway"])':'#body [data-console-poll="'+panel+'"]';
 return Array.from(document.querySelectorAll(selector)).some(el=>visiblePollPanel(el))
}
const stat=(v,t)=>'<div class="stat"><strong>'+esc(v)+'</strong><span>'+esc(t)+'</span></div>';
function toast(m){const el=$('#toast');el.textContent=m;el.classList.remove('hidden');setTimeout(()=>el.classList.add('hidden'),4500)}
function activeRun(){return data?.workspace?.runs?.[runIndex]||null}
function workflowSource(record){
 const f=record?.runFreshness,stamp=typeof f?.observedAt==='string'&&Number.isFinite(Date.parse(f.observedAt))&&Date.parse(f.observedAt)<=Date.now()+5000?f.observedAt:null,until=typeof f?.cooldownUntil==='string'&&Number.isFinite(Date.parse(f.cooldownUntil))&&Date.parse(f.cooldownUntil)>Date.now()?f.cooldownUntil:null;
 const pending=f?.pending===true,verified=!!stamp&&f?.stale===false&&!pending&&!until;
 return {stamp,until,pending,verified,label:until?'GitHub sync held until '+new Date(until).toLocaleString():pending?'Workflow sync queued':verified?'Workflow snapshot verified':stamp?'Workflow snapshot stale':'Awaiting verified workflow sync'}
}
function workflowStamp(record){const f=workflowSource(record);return f.stamp?'Updated '+new Date(f.stamp).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'Awaiting first verified sync'}
function workflowNotice(record){const f=workflowSource(record);return f.verified?'':'<section class="card span12" role="status"><strong>'+esc(f.label)+'</strong><p class="meta">'+esc(f.stamp?'Showing the last verified workflow snapshot.':'Current run status is not yet verified.')+'</p></section>'}
function updatePulse(){if(!appOpen)return;const status=$('#liveStatus'),tick=$('#liveClock'),next=$('#liveNext'),age=$('#syncFreshness');if(!status||!tick)return;const setText=(el,value)=>{if(el&&el.textContent!==value)el.textContent=value};const d=new Date();setText(tick,d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'}));const workflow=typeof isWorkflowView==='function'&&typeof tab!=='undefined'&&isWorkflowView(tab),f=workflow?workflowSource(data):null,synced=workflow?f.stamp:data?.workspace?.syncedAt,mins=synced&&Number.isFinite(Date.parse(synced))?Math.max(0,Math.floor((Date.now()-Date.parse(synced))/60000)):null;const state=!navigator.onLine?['Offline','warm']:loading?['Checking','warm']:pollError?['Connection issue','bad']:!lastPoll?['Connecting','warm']:document.visibilityState==='hidden'?['Paused','warm']:Date.now()-lastPoll>2*pollDelay()?['Stale read','warm']:workflow?(f.until?['Sync held','warm']:f.pending?['Sync queued','warm']:!f.stamp?['Awaiting sync','warm']:!f.verified?['Source stale','warm']:['Live','good']):mins===null?['Awaiting sync','warm']:mins>35?['Source stale','warm']:['Live','good'];setText(status,state[0]);const css='live-dot '+state[1];if(status.className!==css)status.className=css;setText(next,loading?'Checking…':document.visibilityState==='hidden'?'Paused while hidden':lastPoll?'Next read '+Math.max(0,Math.ceil((nextPoll-Date.now())/1000))+'s':'Waiting');if(age){setText(age,mins===null?'Not synced':mins===0?'Synced just now':'Source '+mins+'m ago');age.classList.toggle('stale-text',workflow?!f.verified:mins!==null&&mins>35)}}
function discardDashboard(message,locked=false){
 dashboardETag=null;data=null;runIndex=0;selectedNode=null;lastPoll=0;
 clearPrivateDesk();if(locked){studioLocked=true;accessMode='unknown'}else{accessMode='drive';if(!['cloudflare','api','select'].includes(tab))tab='dashboard'}
 $('#profiles').textContent='';$('#runSelect').textContent='';$('#runSelect').classList.add('hidden');
 $('#heading').textContent=locked?'Studio locked':'Drive access paused';$('#body').innerHTML='<section class="card span12"><h2>'+esc(message)+'</h2><p class="meta">'+(locked?'Sign in again to continue.':'Access resumes automatically after the next successful connection check.')+'</p></section>';
 document.querySelectorAll('[data-tab]').forEach(el=>{el.hidden=locked||!workflowTabs.includes(el.dataset.tab)});if(typeof updateSectionGroups==='function')updateSectionGroups();if(typeof setSectionMenu==='function')setSectionMenu(false);
}
async function refresh(conditional=false){if(loading||!canPoll()){updatePulse();return}loading=true;let requested=profile,expectedProfile=requested,routeEpoch=consoleRouteEpoch,initial=!data;const token=conditional&&data?.account===requested?dashboardETag:null;dashboardETag=null;$('#refresh').disabled=true;updatePulse();try{let {response:r,body:fresh}=await savedGet('/api/dashboard?profile='+encodeURIComponent(requested),true,token?{'If-None-Match':token}:null);if(r.status===304){
 if(studioLocked||!appOpen||!canPoll()||routeEpoch!==consoleRouteEpoch||profile!==requested)return;
 if(!token||data?.account!==requested||r.headers?.get('ETag')!==token){discardDashboard('Console authorization is temporarily unavailable.');throw Error('Unverified dashboard cache response')}
 dashboardETag=token;lastPoll=Date.now();pollError=false;if(typeof refreshVisiblePending==='function')refreshVisiblePending();return;
 }if(!r.ok){
 if(studioLocked||!appOpen||!canPoll()||routeEpoch!==consoleRouteEpoch||profile!==requested)return;
 if(r.status===401||r.status===403){discardDashboard('Your session is no longer authorized.',true);location.replace(location.pathname+location.search);return}
 if(r.status===503){const reason=fresh;if(studioLocked||!appOpen||!canPoll()||routeEpoch!==consoleRouteEpoch||profile!==requested)return;if(reason?.code==='drive_roster_stale'){discardDashboard('Drive connection verification is temporarily unavailable.');throw Error('Drive access paused until the next successful sync.')}}
 throw Error('Dashboard unavailable ('+r.status+')')
 }if(studioLocked||!appOpen||!canPoll()||routeEpoch!==consoleRouteEpoch||profile!==requested)return;if(!['full','read_only','none'].includes(fresh?.role)||fresh?.access==='drive'&&(typeof fresh.actorProfile!=='string'||fresh.role!=='full'&&fresh.account!==fresh.actorProfile)){discardDashboard('Console authorization is temporarily unavailable.');throw Error('Invalid capability projection')}const prevId=activeRun()?.run,changed=JSON.stringify(data)!==JSON.stringify(fresh);profile=fresh.account;expectedProfile=profile;localStorage.setItem('pidailey-profile',profile);let oldIDs=new Set(data?.account===requested?(data.events||[]).map(e=>e.id):[]),newEvents=data?.account===requested?(fresh.events||[]).filter(e=>!oldIDs.has(e.id)):[];const previousMonitor=monitorRole(),previousAccess=accessMode,previousActor=data?.actorProfile,previousPortalAdmin=data?.can_admin_users===true;data=fresh;accessMode=fresh.access==='drive'?'drive':'owner';if(previousPortalAdmin!==(fresh.can_admin_users===true))clearPortalAccounts();const permissionChanged=previousAccess!==accessMode||previousMonitor!==monitorRole()||previousActor!==fresh.actorProfile;if(permissionChanged){clearPrivateDesk();runIndex=0;selectedNode=null;assignmentRunId='';draftRefreshPending=false}if(!viewAllowed(tab))tab='dashboard';lastPoll=Date.now();pollError=false;const found=(data.workspace?.runs||[]).findIndex(r=>r.run===prevId);if(!permissionChanged&&found>=0)runIndex=found;else if(runIndex>=(data.workspace?.runs||[]).length)runIndex=0;const etag=r.headers?.get('ETag');if(typeof etag==='string'&&/^"[A-Za-z0-9._:+/=-]{1,128}"$/.test(etag))dashboardETag=etag;
 if(changed||permissionChanged){const open=tab==='assignments'&&!!manualEditId,held=!permissionChanged&&syncManualEditor();if(held||!open&&!permissionChanged&&draftUserEditing())draftRefreshPending=true;else render(initial||permissionChanged)}if(typeof refreshVisiblePending==='function')refreshVisiblePending();if(!permissionChanged&&newEvents.length){toast(newEvents[0].title+' · '+newEvents[0].detail);}}catch(e){if(appOpen&&routeEpoch===consoleRouteEpoch&&canPoll()){dashboardETag=null;if(technicalRead()){clearPrivateDesk();data=null;runIndex=0;selectedNode=null;$('#profiles').textContent='';$('#runSelect').textContent='';$('#runSelect').classList.add('hidden');$('#body').innerHTML='<section class="card span12"><h2>Access check unavailable</h2><p class="meta">Privileged data is hidden until the next successful authorization check.</p></section>';document.querySelectorAll('[data-tab]').forEach(el=>el.hidden=!workflowTabs.includes(el.dataset.tab));if(typeof updateSectionGroups==='function')updateSectionGroups()}pollError=true;$('#sync').textContent='Refresh failed · '+e.message;toast(e.message)}}finally{loading=false;nextPoll=Date.now()+pollDelay();$('#refresh').disabled=false;updatePulse();if((profile!==expectedProfile||routeEpoch!==consoleRouteEpoch)&&canPoll())refresh()}}
function switchProfile(id){if(!technicalWrite()||!data?.profiles?.some(p=>p.id===id)||id===profile)return;clearPrivateDesk();consoleRouteEpoch++;profile=id;localStorage.setItem('pidailey-profile',profile);data=null;$('#body').innerHTML='<section class="card span12"><h2>Switching Drive profile…</h2><p class="meta">Loading only the selected account.</p></section>';refresh()}

function renderBackendLabel(value){return value==='internal'?'Internal Hardware':'Backend choice not approved'}
async function request(kind){if(kind!=='refresh')return false;if(!technicalWrite())return refresh();return sourceSync(typeof isWorkflowView==='function'&&isWorkflowView(tab)?'github':'all')}
function requests(){const q=data?.requests||[];return q.length?q.map(x=>'<div class="task"><div class="row"><strong>'+esc(x.kind.replaceAll('_',' '))+'</strong>'+pill(x.status)+'</div><div class="meta">'+esc(x.kind==='render_backend'?renderBackendLabel(x.value):x.value)+' · '+fmt(x.created)+'</div>'+(x.result?'<p>'+esc(x.result)+'</p>':'')+'</div>').join(''):'<div class="empty">No requests for this Drive user.</div>'}
let selectedNode=null,flowMode=localStorage.getItem('pidailey-flow-mode')==='list'?'list':'graph';
const statusLabel=x=>x.state==='done'?'Complete':x.state==='skipped'?'Skipped':x.state==='claimed'?'In progress':x.state==='blocked'?'Blocked':x.state==='failed'?'Failed':x.state==='ready'?'Ready':x.state==='paused'?'Paused':'Pending';
function chosenStep(s){if(!s)return null;const selected=s.view.steps.find(x=>x.id===selectedNode);return selected||s.view.next||s.view.steps.at(-1)}
function nodeClass(x,n){return x.ready===true?'ready':x.state==='pending'&&x.id===n?.id&&x.ready===undefined?'ready':x.state}
function pipeline(s){const v=s.view,n=v.next,sel=chosenStep(s);return '<section class="canvas"><header class="canvas-head"><h2>Workflow · '+esc(v.total)+' nodes</h2><div class="segmented" aria-label="Pipeline view"><button data-flow="graph" class="'+(flowMode==='graph'?'active':'')+'">Graph</button><button data-flow="list" class="'+(flowMode==='list'?'active':'')+'">List</button></div></header>'+
(flowMode==='graph'?'<div class="graph-stage" id="graphStage"><svg class="wire-svg" id="wires" aria-hidden="true"></svg><div class="graph-grid" id="graphGrid">'+v.steps.map((x,i)=>{const st=nodeClass(x,n);return '<button class="node '+esc(st)+(x.id===sel?.id?' selected':'')+'" data-node="'+esc(x.id)+'" aria-pressed="'+(x.id===sel?.id)+'" aria-label="'+esc(x.label+' · '+x.agent+' · '+statusLabel({...x,state:st}))+'"><div class="node-head"><span class="node-num">'+esc(x.id.split('-')[0])+'</span><span class="node-name">'+esc(x.label)+'</span></div><div class="node-body"><span class="node-agent">'+esc(x.agent)+'</span><span class="node-status"><i class="dot"></i>'+esc(statusLabel({...x,state:st}))+'</span>'+(x.note?'<span class="node-note" title="'+esc(x.note)+'">'+esc(x.note)+'</span>':'')+'</div></button>'}).join('')+'</div></div>':'<div class="flowlist">'+v.steps.map(x=>consoleActivity({tag:'button',rowClass:'flow-activity'+(x.id===sel?.id?' selected':''),id:x.id,label:assignmentStepLabel(x),agent:typeof x.agent==='string'&&x.agent?agentLabel(x.agent):'Unavailable',state:nodeClass(x,n)},x.id===sel?.id)).join('')+'</div>')+
'<footer class="canvas-foot"><div class="legend'+(flowMode==='list'?' activity-list-legend':'')+'"><span><i class="dot done"></i> Done</span><span><i class="dot ready"></i> Ready</span><span><i class="dot claimed"></i> In progress</span><span><i class="dot"></i> Pending</span><span><i class="dot blocked"></i> Blocked</span></div><span>Tap a node for details</span></footer></section>'}
function drawGraph(){const stage=$('#graphStage'),grid=$('#graphGrid'),svg=$('#wires');if(!stage||!grid||!svg)return;const nodes=[...grid.querySelectorAll('[data-node]')];if(!nodes.length)return;let width=grid.clientWidth,cols=width>=780?4:width>=500?3:width>=285?2:1;grid.style.gridTemplateColumns='repeat('+cols+',minmax(0,1fr))';nodes.forEach((el,i)=>{const row=Math.floor(i/cols),left=i%cols,col=row%2?cols-left:left+1;el.style.gridRow=String(row+1);el.style.gridColumn=String(col)});let b=stage.getBoundingClientRect(),out='';const boxes=nodes.map(node=>node.getBoundingClientRect()),map=new Map(nodes.map((node,i)=>[node.dataset.node,i])),dep=graphDependencies(activeRun()),edges=Object.entries(dep).flatMap(([target,parents])=>(parents||[]).map(parent=>[map.get(parent),map.get(target)])).filter(([a,c])=>Number.isInteger(a)&&Number.isInteger(c));for(let [j,i] of edges){let a=boxes[j],c=boxes[i],x1,y1,x2,y2,d;let same=Math.abs(a.top-c.top)<8;if(same){const forward=c.left>a.left;x1=(forward?a.right:a.left)-b.left;y1=a.top+a.height*.59-b.top;x2=(forward?c.left:c.right)-b.left;y2=c.top+c.height*.59-b.top;let mid=(x1+x2)/2;d='M '+x1+' '+y1+' C '+mid+' '+y1+', '+mid+' '+y2+', '+x2+' '+y2}else{x1=a.left+a.width/2-b.left;y1=a.bottom-b.top;x2=c.left+c.width/2-b.left;y2=c.top-b.top;let mid=(y1+y2)/2;d='M '+x1+' '+y1+' C '+x1+' '+mid+', '+x2+' '+mid+', '+x2+' '+y2}let color=nodes[i].classList.contains('done')?'#dddddd':nodes[i].classList.contains('ready')||nodes[i].classList.contains('claimed')?'#999999':'#666666';out+='<path d="'+d+'" fill="none" stroke="'+color+'" stroke-width="2" stroke-linecap="round"/><circle cx="'+x1+'" cy="'+y1+'" r="3" fill="'+color+'"/><circle cx="'+x2+'" cy="'+y2+'" r="3" fill="'+color+'"/>'}svg.innerHTML=out}
function inspector(s){const n=chosenStep(s),v=s.view,up=v.next,st=n?nodeClass(n,up):'pending';const approvals=Object.entries(s.approvals||{}).map(([k,val])=>'<div class="row"><span class="meta">'+esc(k[0].toUpperCase()+k.slice(1))+'</span>'+pill(val)+'</div>').join('');
const artifacts=(s.artifacts||[]).map(a=>'<div class="task"><div class="row"><strong>'+esc(a.type.replaceAll('_',' '))+'</strong>'+pill(a.verified?'ok':'pending',a.verified?'Verified':'Pending')+'</div>'+((a.location||'').startsWith('https://')?link(a.location,a.file||'Open artifact'):'<span class="source">'+esc(a.file||a.location)+'</span>')+'</div>').join('');
return '<aside class="inspector"><div class="inspect-panel"><div class="inspect-head row">Node inspector<button class="mobile-back" id="backGraph" aria-label="Return to workflow graph">Back to graph</button></div><div class="inspect-content">'+(n?'<div class="section mono">'+esc(n.id)+'</div><h3>'+esc(n.label)+'</h3><div class="row"><span class="meta">Agent</span><strong>'+esc(n.agent)+'</strong></div>'+([7,8,9].includes(s.version)&&n.required_agent?'<div class="row"><span class="meta">Required agent</span><strong>'+esc(n.required_agent)+'</strong></div>':'')+'<div class="row"><span class="meta">State</span>'+pill(st,statusLabel({...n,state:st}))+'</div>'+(n.updated?'<div class="row"><span class="meta">Updated</span><span class="small">'+fmt(n.updated)+'</span></div>':'')+(n.note?'<p class="notice inspect-note">'+esc(n.note)+'</p>':'')+(Array.isArray(n.deps)?'<p class="small">Dependencies: '+esc(n.deps.join(', ')||'None')+'</p>':'')+(n.unmet?.length?'<p class="small">Waiting on '+esc(n.unmet.join(', '))+'</p>':'')+(n.gateWaiting?'<p class="small">Approval gate: '+esc(n.gate)+'</p>':'')+(n.id===up?.id&&v.waiting?'<p class="notice">'+esc(v.waiting)+'</p>':'')+(n.state==='done'?'<div class="details">'+link('https://github.com/pidailey/workflow/blob/main/runs/'+encodeURIComponent(s.run)+'/'+encodeURIComponent(n.id)+'.md','Open step report')+'</div>':''):'<div class="empty">Select a workflow node.</div>')+'</div></div><div class="inspect-panel"><div class="inspect-head">Run controls</div><div class="inspect-content">'+approvals+'<p class="small">Upload requires explicit approval.</p><details class="details"><summary>Artifacts ('+((s.artifacts||[]).length)+')</summary>'+(artifacts||'<div class="empty">None registered.</div>')+'</details></div></div></aside>'}
function current(){const s=activeRun(),w=data?.workspace;const runControls=typeof consoleLifecycleControls==='function'?consoleLifecycleControls('video',null,s?.run,s?.revision):'';if(!w)return runControls+card('Workflow status unavailable','<p class="meta">No verified workflow snapshot yet.</p><button data-kind="refresh" data-value="">Request sync</button>','span12');if(!s)return runControls+(workflowSource(data).verified?card('No active runs','<p class="meta">Verified snapshot contains no active runs.</p>','span12'):card('Workflow status not yet verified','<p class="meta">An empty or stale snapshot does not confirm there are no active runs.</p>','span12'));const v=s.view,n=v.next,waiting=v.waiting;
let out=runControls+'<section class="runbar"><div><div class="section">ACTIVE RUN · '+esc(s.format?.toUpperCase())+'</div><h2>'+esc(s.topic||s.run)+'</h2>'+consoleCreatorBadge(s,'video',s.run,technicalRead(),'console-video-current')+'<div class="runmeta"><span class="mono">rev '+esc(s.revision)+'</span>'+'<span>·</span>'+link('https://github.com/pidailey/workflow/tree/main/runs/'+encodeURIComponent(s.run),'Run files')+'</div></div><div class="runstats"><div class="row"><strong>'+v.percent+'%</strong><span class="meta">'+v.done+'/'+v.total+'</span></div><div class="progress" role="progressbar" aria-valuenow="'+v.percent+'" aria-valuemin="0" aria-valuemax="100"><span style="width:'+v.percent+'%"></span></div><span class="small">Steps resolved</span></div></section>';
out+='<section class="nextbar'+(waiting?' alert':'')+'"><div><span class="small">'+(waiting?'ACTION REQUIRED':n?'NEXT / WAITING':'STATUS')+'</span><div><strong>'+esc(n?n.agent+' · '+n.label:'Run complete')+'</strong>'+(waiting?'<span class="small"> · '+esc(waiting)+'</span>':'')+'</div></div>'+((n?.gate==='render'&&n.gateWaiting||waiting==='Internal Hardware approval required')?'<span class="small">Review Internal Hardware approval in the canonical controller</span>':pill(n?.state||'done',n?.state==='claimed'?'In progress':n?.state==='blocked'?'Blocked':n?.state==='failed'?'Failed':n?.ready?'Ready':n?'Waiting':'Complete'))+'</section>';
if((['03-production','05-render'].includes(n?.id))&&['blocked','failed'].includes(n.state)&&n.note)out+='<section class="card span12"><h2>Render status</h2><p class="notice">'+esc(n.note)+'</p></section>';
return out+pipeline(s)+inspector(s)}
function handoffs(){
 const activeIds=new Set((data?.workspace?.runs||[]).map(r=>r.run)),all=data?.events||[],q=all.filter(x=>activeIds.has(x.run)),old=data?.historicalEvents||all.filter(x=>!activeIds.has(x.run));
 const row=x=>'<div class="task"><div class="row"><strong>'+esc(x.title)+'</strong><span class="small">'+fmt(x.created)+'</span></div><p>'+esc(x.detail)+'</p><span class="source">'+esc(x.run)+' · rev '+esc(x.revision)+'</span></div>';
 return card('Active run handoffs','<p class="meta">Verified sync events; not agent presence.</p>'+(q.length?q.map(row).join(''):'<div class="empty">No active-run handoffs.</div>')+'<div class="button-row"><button data-kind="refresh" data-value="">Request fresh sync</button><button id="enableNotifications">Enable push</button><button id="testNotifications">Send test</button><button id="disableNotifications">Disable</button></div><p class="small">On iPhone, install Studio to your Home Screen before enabling push.</p>','span8')+card('Requests',requests(),'span4')+card('Historical handoffs · not active',old.length?old.map(row).join(''):'<div class="empty">No historical handoff events returned.</div>','span12')
}
let assignmentStatus='all',assignmentSearch='';
let planEpoch=0,planKey='',planData=null,planBusy=false,planReadFlight=null,planWriteFlight=null,planNotice='',planSelections=new Map(),draftMissing=false;
let manualEditId='',manualDraft=new Map(),manualNeedsReview=false,manualResultScope='',manualResults=new Map();
const draftFormats=['short-v7','video-v8-topic','video-v8-reference','clip-v9'],draftId=f=>'draft-current-'+f,currentDraftFormat=id=>draftFormats.find(f=>draftId(f)===id)||null;
// Retired private identities stay reserved and must never be mistaken for a live run.
const isDraftRun=id=>typeof id==='string'&&id.startsWith('draft-');
const draftFormatLabel=f=>({'short-v7':'Short','video-v8-topic':'Long video · Topic (max 25 min)','video-v8-reference':'Long video · Reference (max 25 min)','clip-v9':'Clip · 30–50 sec'})[f]||f;
function canPlanAssignments(){return technicalRead()&&tab==='assignments'}
function liveManual(model){return !!model?.run&&!model.draft&&!isDraftRun(model.run.run)&&!!fixedWorkflow(model.run)}
function assignmentPanelVisible(){return typeof $!=='function'||typeof visiblePollPanel!=='function'||visiblePollPanel($('#body'))}
function cancelPlanRead(){if(planReadFlight){planReadFlight.controller?.abort();planReadFlight=null}}
function clearAssignmentPlan(){planEpoch++;cancelPlanRead();planKey='';planData=null;planBusy=false;planNotice='';draftMissing=false;planSelections.clear();manualEditId='';manualDraft.clear();manualNeedsReview=false}
// A live review is scoped to its actor, run and schema, not the async dashboard revision.
// The exact fresh source revision remains checked by planMatches/manualCanApply and the server CAS.
function planModelKey(model){return JSON.stringify([accessMode,data?.actorProfile,data?.account,technicalWrite(),model.run?.run,liveManual(model)&&!isDraftRun(model.run?.run)?'live':model.run?.revision])}
function planMatches(model,v){const rev=model.run?.revision,source=v?.source_revision;if(liveManual(model))return planWorkflowMatches(model.run,v)&&Number.isSafeInteger(rev)&&rev>0&&Number.isSafeInteger(source)&&source>=rev&&/^[a-f0-9]{40}$/.test(v?.source_head||'')&&/^[a-f0-9]{64}$/.test(v?.source_review||'');return model.draft===true&&!!currentDraftFormat(model.run?.run)&&rev==='draft'&&source===0&&planWorkflowMatches(model.run,v)}
function usablePlanReview(model,v){return v?.fresh===true||liveManual(model)&&v?.manual_available===true}
function currentPlan(model){return canPlanAssignments()&&planKey===planModelKey(model)&&usablePlanReview(model,planData)&&planData.run_id===model.run?.run&&planMatches(model,planData)?planData:null}
function planWorkflowMatches(run,v){const fixed=fixedWorkflow(run);return !!fixed&&v?.workflow_version===run.version&&(run.version!==8||v.workflow_route===run.route)}
function validPlanResponse(v,run){if(!(v?.ok===true&&v.mode==='shadow'&&v.run_id===run&&typeof v.fresh==='boolean'&&(!Object.hasOwn(v,'manual_available')||typeof v.manual_available==='boolean')&&(!Object.hasOwn(v,'source_review')||/^[a-f0-9]{64}$/.test(v.source_review))&&Number.isSafeInteger(v.plan_revision)&&v.plan_revision>=0&&Number.isSafeInteger(v.source_revision)&&v.source_revision>=0&&Array.isArray(v.layers)&&v.layers.length<=64))return false;const seen=new Set();const projected={version:v.workflow_version,format:({7:'short',8:'video',9:'clip'})[v.workflow_version],route:v.workflow_route},fixed=fixedWorkflow(projected);if(!fixed)return false;{const rows=v.layers.flatMap(l=>Array.isArray(l.assignments)?l.assignments:[]);if(rows.some(a=>a.required_agent!==fixed[a.step_id]||[a.effective_agent,a.canonical_agent,a.planned_agent].some(x=>x!=null&&agentLabel(x)!==fixed[a.step_id])||!Array.isArray(a.eligible_agents)||a.eligible_agents.length>1||a.eligible_agents.some(x=>agentLabel(x.agent_id)!==fixed[a.step_id])))return false;if(rows.length!==Object.keys(fixed).length||new Set(rows.map(a=>a.step_id)).size!==rows.length||!validGraph(Object.fromEntries(rows.map(a=>[a.step_id,a.deps])),projected))return false}return v.layers.every(l=>Array.isArray(l.assignments)&&l.assignments.length<=64&&l.assignments.every(a=>typeof a.assignment_id==='string'&&!seen.has(a.assignment_id)&&seen.add(a.assignment_id)&&typeof a.step_id==='string'&&Object.hasOwn(fixed,a.step_id)&&(a.planned_agent===null||typeof a.planned_agent==='string')&&Array.isArray(a.eligible_agents)&&['unassigned','planned','authorized','needs_review'].includes(a.selection_state)))&&seen.size<=128}
function planRender(critical=false){const open=typeof document!=='undefined'&&!!manualEditId;if(syncManualEditor())return;if(open&&!manualEditId){render();return}if(typeof draftUserEditing==='function'&&draftUserEditing()){draftRefreshPending=true;if(critical)toast('Plan changed. Review the latest choices before saving.');return}if(typeof draftRefreshPending!=='undefined')draftRefreshPending=false;render()}
// An explicit assignment review is independent of the 30s dashboard sync.
// A cached live run never generates an idle per-assignment read, and a read
// cannot overwrite a later mutation or create another POST.
async function refreshAssignmentPlan(force=false){
 const model=assignmentModel();if(!canPoll())return false;if(!canPlanAssignments()||!model.run){if(planKey)clearAssignmentPlan();return false}
 if(!assignmentPanelVisible()||liveManual(model)&&!force)return false;
 const key=planModelKey(model);if(key!==planKey){clearAssignmentPlan();planKey=key}
 if(planBusy||planWriteFlight?.key===key||planReadFlight||(!force&&(planData||planNotice)))return false;
 const flight={epoch:planEpoch,controller:typeof AbortController==='function'?new AbortController():null};planReadFlight=flight;
 const owns=()=>planReadFlight===flight&&flight.epoch===planEpoch&&canPlanAssignments()&&canPoll()&&assignmentPanelVisible()&&planModelKey(assignmentModel())===key;
 let ok=false,changed=false,critical=false,timer;
 const before=()=>JSON.stringify([planData,planNotice,draftMissing]);
 try{
  const previous=before(),base=planData;
  const read=(async()=>{const r=await fetch('/api/assignment-plan?run='+encodeURIComponent(model.run.run),{cache:'no-store',...(flight.controller?{signal:flight.controller.signal}:{})});return {r,v:r.ok?await r.json():null}})();
  const {r,v}=flight.controller?await Promise.race([read,new Promise((_,reject)=>{timer=setTimeout(()=>{flight.controller.abort();reject(Error('Plan read timed out'))},12000)})]):await read;
  if(!owns())return false;
  if(!r.ok){planData=null;planSelections.clear();draftMissing=isDraftRun(model.run.run)&&r.status===404;planNotice=draftMissing?'No private draft for this format yet.':'Assignment planning unavailable. No plan selections have been loaded.';ok=draftMissing;critical=!!base;changed=before()!==previous;return ok}
  if(!validPlanResponse(v,model.run.run))throw Error('Invalid plan');
  if(base&&v.plan_revision<base.plan_revision){planNotice='Plan refresh returned an older revision; refresh and review.';planData=null;planSelections.clear();critical=true;changed=true;return false}
  const revised=!!base&&(v.plan_revision!==base.plan_revision||v.source_revision!==base.source_revision||v.source_head!==base.source_head||v.source_review!==base.source_review);
  const invalid=!usablePlanReview(model,v)||!planMatches(liveManual(model)?assignmentModel():model,v);
  if(revised||invalid){const wasEditing=planSelections.size>0||manualDraft.size>0;planSelections.clear();critical=true;if(wasEditing)toast('Plan changed. Review the latest choices before saving.')}
  planData=v;draftMissing=false;planNotice=invalid?'Plan source is not verified at the displayed revision; selections are locked.':revised?'Plan updated. Review the current selections.':(base&&planNotice==='Plan updated. Review the current selections.'?planNotice:'');
  ok=!invalid;changed=before()!==previous;return ok;
 }catch{if(owns()){critical=!!planData;planData=null;planSelections.clear();draftMissing=false;changed=planNotice!=='Assignment planning unavailable.'||critical;planNotice='Assignment planning unavailable.'}return false}
 finally{if(timer)clearTimeout(timer);if(planReadFlight===flight){const active=owns();planReadFlight=null;if(active){if(liveManual(model)&&currentPlan(model))reconcileManualDraft(model);if(changed||!force||liveManual(model))planRender(critical)}}}
}
function manualRefreshAssignmentPlan(){
 if(planReadFlight||planBusy){toast(planBusy?'Committing assignments…':'Reading assignment review…');return}
 const model=assignmentModel();if(!canPlanAssignments()||!canPoll()||!assignmentPanelVisible()||!model.run)return;
 if(liveManual(model)){if(!technicalWrite())return;const id=manualEditId,key=planModelKey(model);if(planKey!==key){clearAssignmentPlan();manualEditId=id;planKey=key}planData=null;manualNeedsReview=true;planNotice='Reviewing current GitHub assignments…';const pending=refreshAssignmentPlan(true);if(!syncManualEditor())render();return pending}
 return refreshAssignmentPlan(true);
}
async function postPrivatePlan(path,payload){
 // A timeout is an uncertain outcome, not an automatic retry. A read of the
 // private plan reconciles the actual state before another change is offered.
 const controller=typeof AbortController==='function'?new AbortController():null;let timer;
 const send=(async()=>{const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),...(controller?{signal:controller.signal}:{})});return {r,v:r.ok?await r.json():null}})();
 try{return controller?await Promise.race([send,new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Plan outcome is not confirmed'))},15000)})]):await send}finally{if(timer)clearTimeout(timer)}
}
async function createDraftPlan(){
 const model=assignmentModel(),run=model.run?.run,format=currentDraftFormat(run);if(!canPlanAssignments()||!technicalWrite()||!canPoll()||!assignmentPanelVisible()||!model.draft||!format||planBusy||planWriteFlight||!draftMissing||planKey!==planModelKey(model)||!confirm('Create a private '+draftFormatLabel(format)+' draft? No agents will be assigned and no run will start.'))return;
 const key=planKey,epoch=planEpoch,owns=()=>epoch===planEpoch&&canPlanAssignments()&&technicalWrite()&&canPoll()&&planModelKey(assignmentModel())===key,writeFlight={key,epoch};cancelPlanRead();planWriteFlight=writeFlight;planBusy=true;render();
 try{const {r,v}=await postPrivatePlan('/api/assignment-blueprint?format=current-'+format,{confirmed:true});if(!owns())return;if(!r.ok||!validPlanResponse(v,run)||!v.fresh||!planMatches(model,v))throw Error('Draft creation not confirmed');planData=v;draftMissing=false;planNotice='';toast('Private draft loaded. No run started.')}catch{if(owns()){planData=null;draftMissing=false;planNotice='Draft creation not confirmed. Refresh before retrying.';toast(planNotice)}}finally{const active=owns();if(planWriteFlight===writeFlight)planWriteFlight=null;if(active){planBusy=false;render()}else if(canPlanAssignments()&&canPoll()){planBusy=false;planRender()}}
}
function planRow(model,row){const plan=currentPlan(model);if(!plan)return null;const matches=plan.layers.flatMap(l=>l.assignments).filter(a=>a.step_id===row.id);return matches.length===1?matches[0]:null}
function selectablePlanAgents(row){const model=assignmentModel(),required=fixedWorkflow(model.run)?.[row?.step_id]||null;return (row?.eligible_agents||[]).filter(a=>(!required||a.agent_id===required)&&a.selectable===true&&a.capability_status!=='incompatible'&&a.availability!=='unavailable')}
function validPlanChoice(row,agent){return agent===null||selectablePlanAgents(row).some(a=>a.agent_id===agent)}
function planStamp(model,plan=currentPlan(model)){return plan?encodeURIComponent(JSON.stringify([model.run?.run,plan.plan_revision,plan.source_revision,plan.source_head??null,plan.source_review??null])):''}
function renderSelection(id,choice,current){const b=typeof document!=='undefined'?[...(document.querySelectorAll?.('#body [data-save-plan]')||[])].find(x=>x.dataset.savePlan===id):null;if(!b){render();return}b.disabled=choice===current;b.textContent=choice===null&&choice!==current?'Clear':assignmentAction(current,choice)}
function canEditPlan(model,row){return technicalWrite()&&canPlanAssignments()&&canPoll()&&assignmentPanelVisible()&&model.draft===true&&model.valid&&!!currentPlan(model)&&row?.state==='pending'&&model.layers.some(l=>l.rows.some(r=>r.id===row.step_id&&['pending','ready'].includes(r.state)))&&!['claimed','done','completed','skipped','failed','cancelled','in_progress','leased','shadow_done','dead','superseded','retry_wait'].includes(row.shadow_state)&&!planBusy&&!planWriteFlight}
function plannedSelector(model,row){
 const p=planRow(model,row),canEdit=canEditPlan(model,p)&&['pending','ready'].includes(row.state),current=p?.planned_agent??null;
 const stamp=planStamp(model),selection=canEdit?planSelections.get(p.assignment_id):null,staged=!!selection&&selection.stamp===stamp,choice=staged?selection.agent:current,canSave=staged&&validPlanChoice(p,choice)&&choice!==current;
 const reason=!canPlanAssignments()?'Assignment access required':!p?(planWriteFlight?'Finishing previous private plan request…':planReadFlight?'Loading private plan…':planNotice||'Private plan unavailable'):!canEdit?(!technicalWrite()?'Read-only access':!canPoll()?'Connect to edit assignments':planWriteFlight?'Finishing a private plan request…':'Assignment is locked'):p.requires_canonical_review?'Canonical review required':'';
 return '<div class="assignment-editor"><div class="assignment-picker"><select aria-label="Planned agent for '+esc(assignmentStepLabel(row))+'" '+(p?'data-plan-agent="'+esc(p.assignment_id)+'" data-plan-stamp="'+esc(stamp)+'" ':'')+(!canEdit?'disabled':'')+'><option value="" '+(choice===null?'selected':'')+'>Unassigned</option>'+(p?.eligible_agents||[]).map(a=>'<option value="'+esc(a.agent_id)+'" '+(choice===a.agent_id?'selected ':'')+(!selectablePlanAgents(p).includes(a)?'disabled':'')+'>'+esc(a.agent_id)+' · '+esc(a.availability==='verified'?'Verified':a.availability==='unavailable'?'Unavailable':'Unverified')+'</option>').join('')+(choice!==null&&!p?.eligible_agents?.some(a=>a.agent_id===choice)?'<option selected disabled value="'+esc(choice)+'">'+esc(choice)+' · Unverified</option>':'')+'</select>'+(p&&canEdit?'<button type="button" aria-label="Save private plan for '+esc(assignmentStepLabel(row))+'" data-save-plan="'+esc(p.assignment_id)+'" data-plan-stamp="'+esc(stamp)+'" '+(!canSave?'disabled':'')+'>'+(staged&&choice===null?'Clear':assignmentAction(current,choice))+'</button>':'')+'</div>'+(reason?'<p class="assignment-review-note" role="status">'+esc(reason)+'</p>':'')+'</div>'
}
function changePlanChoice(id,agent,renderedStamp){
 const model=assignmentModel(),plan=currentPlan(model),p=plan?.layers.flatMap(l=>l.assignments).find(x=>x.assignment_id===id),stamp=planStamp(model,plan);
 if(!canEditPlan(model,p)||renderedStamp!==undefined&&renderedStamp!==stamp){if(technicalWrite()){toast('Assignment changed or is locked. Review the current plan.');render()}return}
 const choice=agent===''?null:agent,current=p.planned_agent??null;
 if(validPlanChoice(p,choice)&&choice!==current){planSelections.set(id,{agent:choice,stamp});renderSelection(id,choice,current)}
 else {planSelections.delete(id);if(choice===current)renderSelection(id,choice,current);else render()}
}
async function savePlanChoice(id,renderedStamp){
 const model=assignmentModel(),plan=currentPlan(model),p=plan?.layers.flatMap(l=>l.assignments).find(x=>x.assignment_id===id),selection=planSelections.get(id),stamp=planStamp(model,plan),agent=selection?.agent;
 if(!canEditPlan(model,p)||!selection||selection.stamp!==stamp||renderedStamp!==undefined&&renderedStamp!==stamp||!validPlanChoice(p,agent)||p.planned_agent===agent){if(technicalWrite()&&!planBusy){toast('No current editable change to save. Review the plan.');render()}return}
 const title=agent===null?'Clear the private planned agent for '+p.step_id:'Save '+agent+' as a private planned selection for '+p.step_id;
 if(!confirm(title+'? This does not claim, dispatch, or change the canonical assignment.'))return;
 const key=planKey,epoch=planEpoch,owns=()=>epoch===planEpoch&&canPlanAssignments()&&technicalWrite()&&canPoll()&&planModelKey(assignmentModel())===key,writeFlight={key,epoch};cancelPlanRead();planWriteFlight=writeFlight;planBusy=true;render();
 try{const {r,v}=await postPrivatePlan('/api/assignment-plan?run='+encodeURIComponent(model.run.run),{assignment_id:id,agent_id:agent,expected_plan_revision:plan.plan_revision,expected_source_revision:plan.source_revision,...(plan.source_review?{expected_source_review:plan.source_review}:{}),confirmed:true});if(!owns())return;if(r.status===409){planData=null;planSelections.clear();planNotice='Plan changed; refresh and review.';toast(planNotice);return}if(!r.ok||!validPlanResponse(v,model.run.run)||!v.fresh||!planMatches(model,v)||v.source_revision!==plan.source_revision||v.source_head!==plan.source_head||v.source_review!==plan.source_review||v.plan_revision<=plan.plan_revision||!v.layers.flatMap(l=>l.assignments).some(a=>a.assignment_id===id&&a.planned_agent===agent))throw Error('Selection not confirmed');planData=v;planSelections.clear();planNotice='';toast(agent===null?'Private plan selection cleared.':'Private plan selection saved.')}
 catch{if(owns()){planData=null;planSelections.clear();planNotice='Selection not confirmed. Refresh before retrying.';toast(planNotice)}}finally{const active=owns();if(planWriteFlight===writeFlight)planWriteFlight=null;if(active){planBusy=false;render()}else if(canPlanAssignments()&&canPoll()){planBusy=false;planRender()}}
}
const manualAgents=['Gemini','ChatGPT','Claude','Muse'];
function agentLabel(name){return name==='Muse/Subhajit'?'Muse':name}
const draftStepNames=Object.freeze({'01-reference':'Reference / Intake','02-voiceover':'Voiceover','03-production':'Production & QA','04-upload':'Uploader','01-research':'Research','02-storyboard':'Storyboard','03-voiceover':'Voiceover','04-assembly':'Assembly','05-render':'Render & QA','06-upload':'Uploader','01-autoclip':'AutoClip','02-upload':'Uploader'});
const assignmentStepLabels=Object.freeze({...draftStepNames,'01-reference':'Reference','04-upload':'Upload','06-upload':'Upload','02-upload':'Upload'});
function assignmentStepLabel(row){return assignmentStepLabels[row.id]||row.label||row.id}
function assignmentIdentity(agent,note=''){
 const name=agentLabel(agent)||'Unassigned',known=name==='Gemini'?'gemini':name==='ChatGPT'?'chatgpt':name==='Claude'?'claude':name==='Muse'?'muse':'unassigned';
 const mark=['gemini','chatgpt','claude','muse'].includes(known)?'<img src="/agent-icons/'+known+'.png" alt="" aria-hidden="true" width="24" height="24">':'–';
 return '<div class="assignment-identity assignment-layout-agent"><span class="assignment-logo '+known+'" aria-hidden="true">'+mark+'</span><div><strong>'+esc(name)+'</strong>'+(note?'<small>'+esc(note)+'</small>':'')+'</div></div>'
}
function assignmentAction(current,choice=current){return choice===null&&current!==null?'Remove':current===null?'Assign':'Switch'}

// The verified result bridges only the saved snapshot's refresh window. It
// does not authorize work, persist a private plan, or mutate the dashboard.
function manualScope(model){return JSON.stringify([accessMode,data?.actorProfile,data?.account,technicalWrite(),model.run?.run])}
function manualCache(model){const scope=manualScope(model);if(scope!==manualResultScope){manualResultScope=scope;manualResults.clear()}const rev=model.run?.revision;for(const [id,r] of manualResults)if(!Number.isSafeInteger(rev)||rev>=r.source_revision||rev<r.cached_revision)manualResults.delete(id);return manualResults}
function confirmedManual(model,row){return manualCache(model).get(row.id)||null}
function manualRecorded(model,row){const r=confirmedManual(model,row),p=manualReviewRow(model,row),review=currentPlan(model);return r&&(!p||review.source_revision<r.source_revision)?agentLabel(r.canonical_agent)??'Unassigned':p?agentLabel(p.canonical_agent)??'Unassigned':agentLabel(row.agent)||'Unassigned'}
function manualReviewRow(model,row){if(!liveManual(model))return null;const p=planRow(model,row);return p&&(p.canonical_agent===null||manualAgents.includes(agentLabel(p.canonical_agent)))?p:null}
function manualCandidates(p){const model=assignmentModel(),required=fixedWorkflow(model.run)?.[p?.step_id]||null;return [...new Set((p?.eligible_agents||[]).map(a=>agentLabel(a.agent_id)).filter(a=>manualAgents.includes(a)&&(!required||a===required)))]}
function manualCanOpen(model,row){return liveManual(model)&&technicalWrite()&&canPlanAssignments()&&canPoll()&&assignmentPanelVisible()&&model.valid&&['pending','ready'].includes(row?.state)&&!planBusy&&!planWriteFlight}
function manualCanApply(model,row,p){const plan=currentPlan(model),last=Math.max(model.run?.revision||0,...[...manualCache(model).values()].map(x=>x.source_revision));return manualCanOpen(model,row)&&!planReadFlight&&!!p&&p.state==='pending'&&plan?.manual_available===true&&plan.source_revision>=last&&manualCandidates(p).length>0}
function openManualAssignment(id){
 const model=assignmentModel(),row=model.layers.flatMap(l=>l.rows).find(r=>r.id===id);if(!manualCanOpen(model,row)){if(technicalWrite())toast('Manual assignment is locked. Review the current run.');return}
 const key=planModelKey(model);if(planKey!==key){clearAssignmentPlan();planKey=key}
 manualEditId=id;
 if(!currentPlan(model)&&!planReadFlight){return manualRefreshAssignmentPlan()}
 render();
}
function closeManualAssignment(){manualEditId='';if(typeof draftRefreshPending!=='undefined')draftRefreshPending=false;render()}
function reconcileManualDraft(model){
 const review=currentPlan(model);if(!review)return;
 // Keep uncommitted intent, even after source conflict. Remove only choices
 // already reflected canonically and require the user to review unavailable rows.
 for(const [id,agent] of manualDraft){const row=model.layers.flatMap(l=>l.rows).find(x=>x.id===id),p=row&&manualReviewRow(model,row);if(p&&agentLabel(p.canonical_agent)===agent)manualDraft.delete(id)}
 manualNeedsReview=false;
}
function batchChanges(model){
 const review=currentPlan(model);if(!review||manualNeedsReview||planReadFlight||planBusy||planWriteFlight)return null;
 const changes=[];
 for(const [id,agent] of manualDraft){const row=model.layers.flatMap(l=>l.rows).find(x=>x.id===id),p=row&&manualReviewRow(model,row);if(!row||!manualCanApply(model,row,p)||agent!==null&&!manualCandidates(p).includes(agent))return null;if(agent!==agentLabel(p.canonical_agent))changes.push({assignment_id:p.assignment_id,agent_id:agent})}
 return changes;
}
function batchControls(model){
 if(!liveManual(model)||!technicalWrite())return '';
 const count=manualDraft.size,changes=batchChanges(model),ready=!!changes?.length;
 return '<div class="assignment-batch"><span id="manualBatchCount" role="status">'+count+' staged change'+(count===1?'':'s')+'</span><button type="button" id="discardManualDraft" '+(!count||planBusy?'disabled':'')+'>Discard</button><button type="button" class="primary" id="commitManualAssignments" '+(!ready?'disabled':'')+'>Commit</button></div>';
}
function syncBatchControls(model){const count=document.querySelector('#manualBatchCount'),discard=document.querySelector('#discardManualDraft'),commit=document.querySelector('#commitManualAssignments'),n=manualDraft.size;if(count)count.textContent=n+' staged change'+(n===1?'':'s');if(discard)discard.disabled=!n||planBusy;if(commit)commit.disabled=!batchChanges(model)?.length}
function discardManualDraft(){if(planBusy)return;manualDraft.clear();render()}
function manualPickerState(model,row,recorded){
 const plan=currentPlan(model),p=manualReviewRow(model,row),canApply=manualCanApply(model,row,p),pending=!!planReadFlight&&manualCanOpen(model,row)&&planKey===planModelKey(model);
 const current=p?agentLabel(p.canonical_agent):manualAgents.includes(recorded)?recorded:null,stamp=planStamp(model,plan),choice=manualDraft.has(row.id)?manualDraft.get(row.id):current;
 const required=fixedWorkflow(model.run)?.[row.id]||null,candidates=(pending?manualAgents:manualCandidates(p)).filter(a=>!required||a===required),canChoose=pending||canApply;
 const reason=planBusy?'Committing assignments…':pending?'Reviewing GitHub… Select an agent.':!p?planNotice||'Review the current GitHub assignments.':plan?.manual_available!==true?'Manual GitHub publication is not configured.':!canApply?'Assignment is locked until the current source is verified.':manualDraft.has(row.id)?'Staged locally. Commit all changes when ready.':'Reviewed GitHub revision '+plan.source_revision+'.';
 return {current,choice,stamp,candidates,canChoose,reason,pending};
}
function manualSelector(model,row,recorded){
 if(!technicalWrite()||!['pending','ready'].includes(row.state)||!model.valid)return '';
 if(manualEditId!==row.id){const action=recorded==='Unassigned'?'Assign':'Switch';return '<button type="button" class="assignment-open" aria-label="'+esc(action+' agent for '+assignmentStepLabel(row))+'" data-open-manual="'+esc(row.id)+'" '+(!manualCanOpen(model,row)?'disabled':'')+'>'+action+'</button>'}
 const {choice,stamp,candidates,canChoose,reason}=manualPickerState(model,row,recorded);
 return '<div class="assignment-editor manual-assignment-editor" data-manual-editor="'+esc(row.id)+'"><div class="assignment-picker"><select aria-label="Assigned agent for '+esc(assignmentStepLabel(row))+'" data-manual-agent="'+esc(row.id)+'" data-manual-stamp="'+esc(stamp)+'" '+(!canChoose?'disabled':'')+'><option value="" '+(choice===null?'selected':'')+'>Unassigned</option>'+manualAgents.map(a=>'<option value="'+esc(a)+'" '+(choice===a?'selected ':'')+(!candidates.includes(a)?'disabled':'')+'>'+esc(a)+'</option>').join('')+'</select><button type="button" class="assignment-close" id="cancelManualAssignment" aria-label="Close assignment review">Close</button></div><p class="assignment-review-note" role="status">'+esc(reason)+'</p></div>';
}
function syncManualEditor(){
 if(typeof document==='undefined'||!manualEditId||!canPlanAssignments()||!technicalWrite())return false;
 const model=assignmentModel(),row=model.layers.flatMap(l=>l.rows).find(x=>x.id===manualEditId);
 if(!liveManual(model)||planKey!==planModelKey(model)||!row||!['pending','ready'].includes(row.state)||!model.valid){manualEditId='';return false}
 const editor=[...(document.querySelectorAll?.('#body [data-manual-editor]')||[])].find(x=>x.dataset.manualEditor===row.id);
 if(!editor)return false;
 const select=editor.querySelector('select'),note=editor.querySelector('.assignment-review-note');if(!select||!note)return false;
 const recorded=manualRecorded(model,row),{choice,stamp,candidates,canChoose,reason}=manualPickerState(model,row,recorded);
 for(const o of select.options){const disabled=!!o.value&&!candidates.includes(o.value);if(o.disabled!==disabled)o.disabled=disabled}
 if(select.value!==(choice??''))select.value=choice??'';
 if(select.disabled===canChoose)select.disabled=!canChoose;
 select.dataset.manualStamp=stamp;if(note.textContent!==reason)note.textContent=reason;
 const identity=editor.closest('[data-assignment-row]')?.querySelector('.assignment-identity'),display=manualDraft.has(row.id)?manualDraft.get(row.id)??'Unassigned':recorded;
 if(identity&&(identity.querySelector('strong')?.textContent!==display||identity.querySelector('small')?.textContent!==(manualDraft.has(row.id)?'Staged · not committed':undefined)))identity.outerHTML=assignmentIdentity(display,manualDraft.has(row.id)?'Staged · not committed':'');
 const refresh=document.querySelector('#refreshAssignmentPlan');if(refresh)refresh.disabled=!!(planBusy||planReadFlight);
 syncBatchControls(model);return true;
}
function changeManualChoice(id,agent,renderedStamp){
 const model=assignmentModel(),row=model.layers.flatMap(l=>l.rows).find(x=>x.id===id),p=row&&manualReviewRow(model,row),stamp=planStamp(model),choice=agent===''?null:agent;
 const pending=row&&manualEditId===id&&planReadFlight&&manualCanOpen(model,row)&&planKey===planModelKey(model);
 if(!pending&&(!row||!manualCanApply(model,row,p)||renderedStamp!==stamp||choice!==null&&!manualCandidates(p).includes(choice))){if(technicalWrite()){toast('Review current GitHub assignments before changing them.');if(!syncManualEditor())render()}return}
 if(choice!==null&&(!manualAgents.includes(choice)||fixedWorkflow(model.run)&&choice!==fixedWorkflow(model.run)[id]))return;
 const current=p?agentLabel(p.canonical_agent):manualAgents.includes(manualRecorded(model,row))?manualRecorded(model,row):null;
 if(choice===current&&!pending)manualDraft.delete(id);else manualDraft.set(id,choice);
 if(!syncManualEditor())render();
}
function validManualBatch(v,changes,review){
 if(!v||v.ok!==true||!['committed','unchanged'].includes(v.publication)||v.execution_authorized!==false||!/^[a-f0-9]{40}$/.test(v.source_head||'')||!Number.isSafeInteger(v.source_revision)||!Array.isArray(v.changes)||v.changes.length!==changes.length)return false;
 const seen=new Set();if(!v.changes.every(c=>!seen.has(c.assignment_id)&&seen.add(c.assignment_id)&&changes.some(x=>x.assignment_id===c.assignment_id&&x.agent_id===agentLabel(c.canonical_agent))))return false;
 return v.publication==='committed'?v.source_revision===review.source_revision+1&&v.source_head!==review.source_head:v.source_revision===review.source_revision&&v.source_head===review.source_head;
}
async function commitManualAssignments(){
 const model=assignmentModel(),review=currentPlan(model),changes=batchChanges(model);
 if(!changes?.length){toast('No current editable staged changes. Refresh the review.');return}
 const key=planKey,epoch=planEpoch,owns=()=>epoch===planEpoch&&canPlanAssignments()&&technicalWrite()&&canPoll()&&planModelKey(assignmentModel())===key,writeFlight={key,epoch};cancelPlanRead();planWriteFlight=writeFlight;planBusy=true;render();
 try{const {r,v}=await postPrivatePlan('/api/manual-assignment?run='+encodeURIComponent(model.run.run),{changes,expected_source_revision:review.source_revision,expected_source_review:review.source_review,confirmed:true});if(!owns())return;
  if(r.status===409)throw Error('GitHub source changed. Staged changes kept. Refresh and review before committing.');
  if(!r.ok||!validManualBatch(v,changes,review))throw Error('GitHub commit not confirmed. Staged changes kept; refresh before retrying.');
  for(const c of v.changes){const row=model.layers.flatMap(l=>l.rows).find(x=>manualReviewRow(model,x)?.assignment_id===c.assignment_id);if(row)manualCache(model).set(row.id,{canonical_agent:c.canonical_agent,source_revision:v.source_revision,source_head:v.source_head,cached_revision:model.run.revision})}
  manualDraft.clear();manualNeedsReview=false;planData=null;manualEditId='';planNotice='';toast('GitHub assignments confirmed.');
 }catch(e){if(owns()){planData=null;manualNeedsReview=true;planNotice=e.message;toast(planNotice)}}finally{const active=owns();if(planWriteFlight===writeFlight)planWriteFlight=null;planBusy=false;if(active)render();else{if(epoch===planEpoch&&key===planKey){planData=null;manualNeedsReview=true;planNotice='Commit outcome uncertain. Refresh the GitHub review.'}if(canPlanAssignments()&&canPoll())planRender()}}
}
function assignmentLayers(run){
 const rows=(run?.view?.steps||[]).map(x=>x.state==='pending'&&x.ready===true?{...x,state:'ready'}:x),ids=rows.map(x=>x.id),known=new Set(ids);
 if(!rows.length)return {valid:true,layers:[]};
 const graph=graphDependencies(run),explicit=rows.every(x=>Array.isArray(x.deps));
 if(known.size!==rows.length||Object.keys(graph).length!==rows.length||!ids.every(id=>Object.hasOwn(graph,id))||explicit&&rows.some(x=>x.deps.some(id=>!known.has(id)))||!validGraph(graph,run))return {valid:false,layers:[{depth:null,rows}]};
 const memo=new Map(),depth=id=>{if(!memo.has(id))memo.set(id,graph[id].length?1+Math.max(...graph[id].map(depth)):0);return memo.get(id)};
 const groups=new Map();for(const row of rows){const d=depth(row.id);if(!groups.has(d))groups.set(d,[]);groups.get(d).push(row)}
 return {valid:true,layers:[...groups].sort((a,b)=>a[0]-b[0]).map(([depth,rows])=>({depth,rows}))}
}
function assignmentModel(){
 const runs=(data?.workspace?.runs||[]).filter(r=>r.view&&!!fixedWorkflow(r)&&!isDraftRun(r.run));
 if(isDraftRun(assignmentRunId)||!runs.length){
  const id=currentDraftFormat(assignmentRunId)?assignmentRunId:draftId('short-v7');assignmentRunId=id;
  const run={run:id,revision:'draft',version:7,format:'short'},plan=planKey===planModelKey({run})&&planData?.run_id===id&&planData.fresh===true&&planData.source_revision===0?planData:null;
  const df=currentDraftFormat(id);if(df==='short-v7'){run.version=7;run.format='short'}else if(df?.startsWith('video-v8-')){run.version=8;run.format='video';run.route=df.slice(9)}else if(df==='clip-v9'){run.version=9;run.format='clip'}
  const layers=(plan?.layers||[]).map((l,depth)=>({depth,rows:l.assignments.map(a=>({id:a.step_id,label:draftStepNames[a.step_id]||a.step_id,agent:a.effective_agent||'Unassigned',requiredAgent:a.requiredAgent||a.required_agent,state:a.state,deps:a.deps}))}));return {runs,run,valid:true,layers,draft:true}
 }
 const run=runs.find(r=>r.run===assignmentRunId)||runs.find(r=>r.run===activeRun()?.run)||runs.find(r=>r.view.done<r.view.total)||runs[0]||null;
 assignmentRunId=run?.run||'';
 const {valid,layers}=assignmentLayers(run);return {runs,run,valid,layers};
}
function assignmentMatches(row){return (assignmentStatus==='all'||row.state===assignmentStatus)&&(!assignmentSearch||[row.id,row.label,assignmentStepLabel(row),row.agent].join(' ').toLowerCase().includes(assignmentSearch.toLowerCase()))}
function assignmentRow(model,row){
 const manual=liveManual(model),recorded=manual?manualRecorded(model,row):'Unassigned',receipt=manual?confirmedManual(model,row):null,reviewed=manual?manualReviewRow(model,row):null,confirmation=receipt&&(!reviewed||currentPlan(model).source_revision<receipt.source_revision)?receipt:null;
 const agent=model.draft?(planRow(model,row)?.planned_agent||'Unassigned'):manualDraft.has(row.id)?manualDraft.get(row.id)??'Unassigned':recorded;
 const note=manualDraft.has(row.id)?'Staged · not committed':confirmation?'GitHub confirmed · rev '+confirmation.source_revision:'';
 return '<article class="task assignment-row assignment-layout-row" data-assignment-state="'+esc(row.state)+'" data-assignment-row="'+esc(row.id)+'" data-assignment-search="'+esc([row.id,row.label,assignmentStepLabel(row),agent].join(' ').toLowerCase())+'" data-assignment-status="'+esc(row.state)+'" '+(!assignmentMatches({...row,agent})?'hidden':'')+'>'+assignmentIdentity(agent,note)+'<div class="assignment-step assignment-layout-task"><strong>'+esc(assignmentStepLabel(row))+'</strong><span class="assignment-id">'+esc(row.id)+'</span></div><div class="assignment-layout-state">'+pill(row.state,statusLabel(row))+'</div><div class="assignment-actions assignment-layout-controls">'+(manual?manualSelector(model,row,recorded):plannedSelector(model,row))+'</div></article>'
}
function assignments(){
 const model=assignmentModel(),{runs,run,layers,valid}=model;
 const statuses=['all','pending','ready','claimed','paused','blocked','done','skipped'];
 const controls='<div class="assignment-flow"><div class="field"><label for="assignRun">Run / draft</label><select id="assignRun">'+draftFormats.map(f=>'<option value="'+draftId(f)+'" '+(assignmentRunId===draftId(f)?'selected':'')+'>'+draftFormatLabel(f)+' draft</option>').join('')+runs.map(r=>'<option value="'+esc(r.run)+'" '+(r.run===assignmentRunId?'selected':'')+'>'+esc(r.topic||r.run)+' · '+esc(r.view.done)+'/'+esc(r.view.total)+'</option>').join('')+'</select></div><div class="field"><label for="assignmentSearch">Search</label><input type="search" id="assignmentSearch" value="'+esc(assignmentSearch)+'" placeholder="Agent or task"></div><div class="field"><label for="assignmentStatus">Status</label><select id="assignmentStatus">'+statuses.map(s=>'<option value="'+s+'" '+(s===assignmentStatus?'selected':'')+'>'+esc(s==='all'?'All statuses':statusLabel({state:s}))+'</option>').join('')+'</select></div></div>';
 const rows=layers.map(l=>'<div class="assignment-group" data-assignment-layer="'+esc(l.depth??'unknown')+'">'+l.rows.map(row=>assignmentRow(model,row)).join('')+'</div>').join('');
 return card('Assignments',controls+batchControls(model)+(canPlanAssignments()&&(!liveManual(model)||technicalWrite())?'<button type="button" id="refreshAssignmentPlan" '+(planBusy||planReadFlight?'disabled':'')+'>'+(liveManual(model)?'Refresh GitHub review':'Refresh private plan')+'</button>':'')+(model.draft?'<p class="meta">Private draft · selections do not start a run.</p>'+(draftMissing&&technicalWrite()&&!planBusy?'<button class="primary" id="createAssignmentDraft" type="button">Create private draft</button>':''):run?'<p class="meta">Revision '+esc(run.revision||'unavailable')+' · Manual handoff, not execution.'+'</p>':'')+(planNotice&&(!liveManual(model)||!manualEditId)?'<p class="notice" role="status">'+esc(planNotice)+'</p>':'')+(!valid?'<p class="notice">The dependency layout could not be verified; changes are disabled.</p>':'')+(rows||'<div class="empty">No assignments are currently available.</div>'),'span8')+card('Request queue',requests(),'span4')
}
function recovery(){const s=activeRun(),v=s?.view;const alerts=[...(v?.stale||[]).map(x=>({t:'Stale claim: '+x.label,d:x.agent+' · more than 6 hours'})),...(v?.steps||[]).filter(x=>x.state==='blocked').map(x=>({t:'Blocked: '+x.label,d:x.note||'No reason recorded'}))];if(data?.workspace?.analytics?.status==='quota_exceeded'||data?.workspace?.analytics?.dataApiStatus==='quota_exceeded')alerts.push({t:'YouTube quota exhausted',d:'Analytics and upload may be unavailable. Do not retry uploads blindly.'});return card('Recovery center',alerts.length?alerts.map(x=>'<div class="task"><strong>'+esc(x.t)+'</strong><p class="meta">'+esc(x.d)+'</p></div>').join(''):'<div class="ok">No blocked steps or stale claims detected.</div>','span8')+card('Safe recovery','<p class="meta">Recover the exact stage in the canonical controller before an upload claim. Reconcile uncertain publication; never retry blindly.</p><button data-tab="assignments">Open task assignments</button><div class="rule"></div>'+requests(),'span4')}
function qa(){const s=activeRun(),proof=s?.format_review?.qa,valid=typeof proof?.report_sha256==='string'&&/^[a-f0-9]{64}$/.test(proof.report_sha256),id=s?.version===9?'01':s?.version===8&&s.route==='topic'?'05':'03';return card('Independent quality review',valid?'<p class="meta">Recorded review evidence; not a new playback inspection.</p>'+link('https://github.com/pidailey/workflow/blob/main/runs/'+encodeURIComponent(s.run)+'/'+id+'-quality-check.md','Recorded QA report'):'<div class="empty">No independently verified QA receipt is available in this snapshot.</div>','span12')}
function analytics(){
 const a=data?.workspace?.analytics||{},vs=Array.isArray(a.videos)?a.videos:[],history=Array.isArray(data?.history)?data.history:[];
 const count=v=>observed(v)?nfmt(v):'—',pct=v=>observed(v)?nfmt(v)+'%':'—';
 const failed=['error','failed','authorization_failed','unavailable_error'].includes(a.status),label=a.status==='ok'?'Observation available':failed?'Last check failed':a.status==='quota_exceeded'?'Quota exceeded':a.status==='pending'?'Awaiting observation':'Not available';
 // Keep one actual sample per UTC day, with no fabricated zero or date.
 const byDay=new Map();for(const x of history){const raw=typeof x?.syncedAt==='string'&&Number.isFinite(Date.parse(x.syncedAt))?x.syncedAt:x?.date;if(typeof raw!=='string'||!Number.isFinite(Date.parse(raw)))continue;const day=new Date(raw).toISOString().slice(0,10);const ts=Date.parse(raw),old=byDay.get(day);if(!old||ts>old.ts)byDay.set(day,{ts,time:new Date(ts).toISOString(),views:observed(x.views)?x.views:null})}
 const samples=[...byDay.values()].sort((a,b)=>a.ts-b.ts);
 const rows=vs.map(v=>'<tr data-video-row data-video-search="'+esc(String(v.title||v.id||'').toLowerCase())+'"><td><strong>'+esc(v.title||v.id||'Untitled video')+'</strong></td><td>'+esc(count(v.views))+'</td><td>'+esc(pct(v.avgViewPercentage))+'</td><td>'+esc(pct(v.swipeAway))+'</td></tr>').join('');
 return '<section class="runbar cf-head monitor-overview"><div><span class="section">CHANNEL ANALYTICS</span><h2>'+esc(a.channel||'Channel not reported')+'</h2><p class="meta">Last attempt '+fmt(a.checkedAt)+'</p></div><div class="cf-actions">'+monitorBadge(failed?'down':a.status==='quota_exceeded'?'warn':'neutral',label)+'<button class="primary" data-kind="refresh" data-value="">Request sync</button></div></section>'+
 card('Overview','<div class="stat-grid">'+stat(count(a.views),'Views')+stat(nfmt(a.subscribersGained),'Subscribers gained')+stat(pct(a.avgViewPercentage),'Avg viewed')+'</div>'+(a.status!=='ok'?'<div class="notice">'+esc(a.message||'Analytics not available. Missing metrics stay blank.')+'</div>':''),'span12')+
 card('Views · saved observations',performancePlot('Reported views',samples,[{key:'views',label:'Views',color:'#ffdf43'}],{bucket:86400000,unit:'Views per saved observation',empty:'No saved view observations returned.'}),'span12')+
 card('Videos',rows?'<div class="monitor-filter"><label for="videoMetricsSearch">Filter videos</label><input type="search" id="videoMetricsSearch" placeholder="Search by video title" autocomplete="off"></div><div class="infra-table monitor-video-table"><table><thead><tr><th>Video</th><th>Views</th><th>Avg viewed</th><th>Swipe away</th></tr></thead><tbody>'+rows+'</tbody></table></div><p id="videoMetricsEmpty" class="empty" hidden>No matching videos.</p>':'<div class="empty">No verified video-level metrics available yet.</div>','span8')+
 card('Feedback loop','<p class="meta">Verified metrics inform hooks and scripts. Missing metrics stay unknown.</p>'+(a.insights?.length?a.insights.map(i=>'<div class="task">'+esc(i)+'</div>').join(''):'<div class="empty">Waiting for actual published-video performance.</div>')+'<div class="rule"></div><h2>Saved metrics history</h2>'+(history.length?history.slice(0,8).map(x=>'<div class="task"><div class="row"><span>'+esc(x.date||fmt(x.syncedAt))+'</span><strong>'+esc(count(x.views))+' views</strong></div></div>').join(''):'<div class="empty">No successful analytics snapshots yet.</div>'),'span4')
}
let infra=null,infraLoading=false,infraDirty=false,infraError='',lastInfraPoll=0,infraReadAt=null,infraNotice='',infraEpoch=0;
let gatewayStatus=null,gatewayBusy=false,gatewayAttempted=false,gatewayEpoch=0,gatewayMessage='',gatewayDraftProvider=null;
let discordIdentity=null,discordIdentityBusy=false,discordIdentityEpoch=0;
let discordNotice=null,discordNoticeBusy=false,discordNoticeEpoch=0,discordNoticeMessage='',discordSetupCode=null,discordDraftEnabled=false,discordDraftDetails=false,discordDraftCategories=[];
const discordCategoryLabels={run_connected:'Run connected',stage_completed:'Stage completed',handoff:'Handoff ready',approval_waiting:'Approval awaiting review',workflow_complete:'Workflow completed',authentication_success:'Authentication successful'};
// A stalled mobile fetch or response body must not indefinitely retain
// loading state or a Full user's last privileged view. Only saved GETs use
// this deadline; mutating requests and the established polling cadence do not.
async function savedGet(path,readUnavailableBody=false,headers=null){
 const controller=new AbortController();let timer;
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('Saved data request timed out.'));controller.abort()},15000)});
 const read=(async()=>{const response=await fetch(path,{cache:'no-store',signal:controller.signal,...(headers?{headers}:{})});let body=null;
  if(response.ok)body=await response.json();
  else if(readUnavailableBody&&response.status===503){try{body=await response.json()}catch{}}
  return {response,body}
 })();
 try{return await Promise.race([read,deadline])}finally{clearTimeout(timer)}
}
let nativeSources=null,nativeBusy=false,nativeAwaiting=false,nativeReadFailed=false,nativeLoading=false,lastNativePoll=0,telemetryEpoch=0;
function monitorRole(){const role=typeof data!=='undefined'?data?.role:null;return ['full','read_only','none'].includes(role)&&['owner','drive'].includes(accessMode)&&!(accessMode==='drive'&&(data?.access!=='drive'||data?.roster?.accessState==='paused'))&&!(accessMode==='owner'&&data?.access==='drive')?role:'none'}
function monitorAccess(){return monitorRole()!=='none'}
function technicalRead(){return monitorAccess()}
function technicalWrite(){return monitorRole()==='full'}
const workflowTabs=['dashboard','handoffs','assignments','recovery','qa','review'];
function viewAllowed(name){return name==='select'||workflowTabs.includes(name)||monitorAccess()&&(['analytics','cloudflare','api','users'].includes(name)||/^pipeline:[a-z0-9-]+:(dashboard|handoffs|assignments|recovery|quality|review|analytics)$/.test(name))}

function technicalAccounts(){if(technicalWrite())return data?.profiles||[];if(!technicalRead())return [];const rows=new Map((monitorPermissions||[]).map(x=>[x.profile,{id:x.profile,label:x.label||'Registered Drive account',accessKeyRegistered:false,status:'Registered'}]));for(const k of (typeof rotationStatus!=='undefined'?rotationStatus?.accounts||[]:[])){const old=rows.get(k.profile)||{};rows.set(k.profile,{...old,id:k.profile,label:k.label||old.label||'Connected Drive account',accessKeyRegistered:k.status==='registered',status:k.status||'Unknown'})}return [...rows.values()]}
function technicalLabel(id){return technicalAccounts().find(x=>x.id===id)?.label||rotationStatus?.accounts?.find(x=>x.profile===id)?.label||'Connected Drive profile'}
function monitorNativeAccess(){return monitorAccess()}
function clearDeniedTelemetry(){clearProviderTelemetry();lastInfraPoll=Date.now();lastNativePoll=Date.now();infraError='Monitor authorization temporarily unavailable. Sign in or refresh access.';if(['cloudflare','api'].includes(tab))render()}
function monitorPermissionFailure(status){return [401,403,503].includes(status)}
const stepUpPaths=new Set(['/api/workflow-portal/users','/api/monitor-permissions','/api/drive-key/lifecycle','/api/drive-key/rotate','/api/security/revoke','/api/security/recover-owner','/api/discord/notifications/register','/api/discord/notifications/code','/api/discord/notifications/config','/api/discord/notifications/delete','/api/ai-gateway']);
let stepUpCancel=null,stepUpBusy=false;
function cancelStepUp(){if(stepUpCancel)stepUpCancel()}
function localProofDialog(master=false){
 return new Promise(resolve=>{
  if(stepUpCancel){resolve(null);return}
  const dialog=document.createElement('dialog');dialog.setAttribute('aria-label','Confirm current authentication');
  dialog.innerHTML='<form method="dialog"><h3>Confirm current authentication</h3><p class="meta">'+(master?'Enter the current master key. It stays on this device.':'Choose your current private Drive key file. Only a derived proof is sent.')+'</p>'+(master?'<label>Current master key<input type="password" autocomplete="off" id="stepup-key"></label>':'<label>Private Drive key<input type="file" accept=".subhajitkey" id="stepup-key"></label>')+'<p role="status" id="stepup-error"></p><div class="row"><button type="button" id="stepup-cancel">Cancel</button><button type="submit">Confirm authentication</button></div></form>';
  const input=dialog.querySelector('#stepup-key'),error=dialog.querySelector('#stepup-error');let finished=false,busy=false;
  const done=key=>{if(finished)return;finished=true;stepUpCancel=null;input.value='';dialog.close();dialog.remove();resolve(key)};
  stepUpCancel=()=>done(null);dialog.querySelector('#stepup-cancel').addEventListener('click',stepUpCancel);dialog.addEventListener('cancel',e=>{e.preventDefault();done(null)});
  dialog.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();if(busy||finished)return;busy=true;try{if(!canPoll()||!technicalWrite())throw Error('Access changed.');let key;if(master){key=input.value;if(!key||key.length>512)throw Error('Enter the current master key.')}else{const f=input.files?.[0];if(!f||typeof f.name!=='string'||!/^[a-zA-Z0-9._() -]+[.]subhajitkey$/i.test(f.name)||!Number.isInteger(f.size)||![43,44,45].includes(f.size))throw Error('Select the genuine auth.subhajitkey file (43–45 bytes).');const raw=await f.text();key=raw.slice(0,43);if(raw.length!==f.size||key.length!==43||!/^[A-Za-z0-9_-]+$/.test(key)||!['',String.fromCharCode(10),String.fromCharCode(13,10)].includes(raw.slice(43)))throw Error('Invalid Drive key file.')}if(finished)return;done(key)}catch(e){if(!finished)error.textContent=e.message}finally{busy=false}});
  document.body.append(dialog);try{dialog.showModal();input.focus()}catch{dialog.remove();stepUpCancel=null;resolve(null)}
 })
}
const toHex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const toBase64Url=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
async function deriveConsoleProof(key,salt,scheme){
 const enc=new TextEncoder();
 if(scheme==='sha256-token-v2')return toBase64Url(await crypto.subtle.digest('SHA-256',enc.encode('Pidailey Drive token v2:'+salt+String.fromCharCode(0)+key)));
 if(scheme!==undefined&&scheme!=='pbkdf2-sha256-600000-v1')throw Error('Unsupported Drive key scheme.');
 const raw=await crypto.subtle.importKey('raw',enc.encode(key),'PBKDF2',false,['deriveBits']);return toBase64Url(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode('Pidailey Studio key v1:'+salt),iterations:600000},raw,256))
}
async function securityPost(path,body,stillCurrent=()=>true){
 if(!technicalWrite()||!canPoll()||!stillCurrent())throw Error('Full access is required.');
 // A caller may bind its not-yet-dispatched action to a specific view epoch.
 // Already dispatched writes still receive the normal backend authorization/CAS.
 const raw=JSON.stringify(body),headers={'content-type':'application/json'},epoch=telemetryEpoch,mode=accessMode,actor=data?.actorProfile,owns=()=>stillCurrent()&&technicalWrite()&&canPoll()&&epoch===telemetryEpoch&&accessMode===mode&&data?.actorProfile===actor;
 if(mode!=='drive'||!stepUpPaths.has(path))return fetch(path,{method:'POST',headers,body:raw,cache:'no-store'});
 if(stepUpBusy)throw Error('Another security confirmation is active.');stepUpBusy=true;
 let key,proof;
 try{
  key=await localProofDialog(false);if(!key||!owns())throw Error('Authentication cancelled or access changed.');
  const payloadHash=toHex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw)));
  if(!owns())throw Error('Access changed.');
  const response=await fetch('/api/security/step-up/challenge',{method:'POST',headers,body:JSON.stringify({action:path,payloadHash}),cache:'no-store'}),challenge=await response.json();
  if(!response.ok||!/^[A-Za-z0-9_-]{43}$/.test(challenge?.challenge||'')||!/^[a-f0-9]{64}$/.test(challenge?.salt||'')||!Number.isFinite(Date.parse(challenge.expiresAt))||Date.parse(challenge.expiresAt)<=Date.now()||!owns())throw Error('Authentication challenge unavailable. Recheck access.');
  proof=await deriveConsoleProof(key,challenge.salt,challenge.scheme);key=undefined;if(!owns()||Date.parse(challenge.expiresAt)<=Date.now())throw Error('Authentication expired or access changed.');
  return await fetch(path,{method:'POST',headers:{...headers,'X-Console-Step-Up':challenge.challenge,'X-Console-Step-Up-Proof':proof},body:raw,cache:'no-store'});
 }finally{key=undefined;proof=undefined;stepUpBusy=false}
}


// Identity is private; numerical observations may remain cached while access
// is rechecked. Invalidate only this reader, not unrelated native sync work.
function redactInfraIdentity(){
 if(!infra)return false;
 // The safe numeric observation is usable at Read-only. Strip only private
 // identities, never infer a connection from old ordinal aliases.
 let changed=Object.hasOwn(infra,'composioAccountIdentities');
 const {composioAccountIdentities,...metrics}=infra;
 const withoutEmail=v=>{
  if(!Array.isArray(v?.accounts)||!v.accounts.some(a=>a&&Object.hasOwn(a,'email')))return v;
  changed=true;return {...v,accounts:v.accounts.map(a=>{if(!a||!Object.hasOwn(a,'email'))return a;const {email,...numeric}=a;return numeric})}
 };
 if(metrics.driveProviderObservations)metrics.driveProviderObservations=withoutEmail(metrics.driveProviderObservations);
 if(metrics.providerObservations?.drive){const safe=withoutEmail(metrics.providerObservations.drive);if(safe!==metrics.providerObservations.drive)metrics.providerObservations={...metrics.providerObservations,drive:safe}}
 if(changed)infra=metrics;return changed
}
function pauseInfraIdentity(){
 dashboardETag=null;if(typeof cancelStepUp==='function')cancelStepUp();
 const apiChanged=clearApiEphemeral();
 infraEpoch++;infraLoading=false;lastInfraPoll=0;
 if((redactInfraIdentity()||apiChanged)&&appOpen&&tab==='api')render()
}
function clearProviderTelemetry(){
 clearApiEphemeral();
 telemetryEpoch++;nativeSources=null;nativeLoading=false;nativeBusy=false;nativeAwaiting=false;nativeReadFailed=false;lastNativePoll=0;
 infra=null;infraLoading=false;infraDirty=false;lastInfraPoll=0;infraError='';infraReadAt=null;infraNotice='';
}
async function readNative(force=false){
 if(!monitorNativeAccess())return null;
 if(!canPoll()||nativeLoading||(!force&&Date.now()-lastNativePoll<NATIVE_POLL_MS))return nativeSources;
 const epoch=telemetryEpoch,mode=accessMode,role=monitorRole();
 nativeLoading=true;try{const {response:r,body:result}=await savedGet('/api/native-sync');if(!r.ok){if(epoch===telemetryEpoch&&mode===accessMode&&monitorPermissionFailure(r.status))clearDeniedTelemetry();throw Error('Sync status unavailable')}if(epoch!==telemetryEpoch||mode!==accessMode||role!==monitorRole()||!monitorNativeAccess())return null;nativeSources=result;nativeReadFailed=false;return nativeSources}catch{if(epoch===telemetryEpoch)nativeReadFailed=true;return null}finally{if(epoch===telemetryEpoch){lastNativePoll=Date.now();nativeLoading=false}}
}
function nativePending(value=nativeSources){return nativeAwaiting||!!value?.sources?.some(x=>['pending','processing','queued'].includes(x.status)&&!x.cooldownUntil)}
function relevantNative(opened=false){
 if(!monitorNativeAccess()||!canPoll()||nativeBusy||nativeLoading||tab!=='cloudflare'||!consolePanelVisible('native'))return;
 const wasPending=nativePending(),delay=nativeReadFailed?120000:opened&&!wasPending?NATIVE_POLL_MS:30000;
 if(!opened&&!wasPending&&lastNativePoll||lastNativePoll&&Date.now()-lastNativePoll<delay)return;
 return readNative(true).then(current=>{if(!current||!monitorNativeAccess()||!canPoll()||tab!=='cloudflare')return;nativeAwaiting=false;const pending=nativePending(current);render();if(wasPending&&!pending&&tab==='cloudflare'){infraDirty=true;if(consolePanelVisible('infra'))refreshInfra(false,true)}});
}
// Saved native observations may age between reads; match the server's 70-minute success horizon.
function nativeStatusPresentation(x,now=Date.now()){
 const parse=v=>{if(typeof v!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{1,3})?Z$/.test(v))return NaN;const t=Date.parse(v);return Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===v.slice(0,19)?t:NaN};
 const deadline=parse(x?.cooldownUntil),success=parse(x?.lastSuccessAt),checked=parse(x?.updated);
 const hasCooldown=x?.cooldownUntil!==null&&x?.cooldownUntil!==undefined&&x?.cooldownUntil!=='';
 const active=Number.isFinite(deadline)&&deadline>now,stale=x?.stale===true||!Number.isFinite(success)||success>now+5000||now-success>70*60000;
 const status=typeof x?.status==='string'?x.status:'unknown';
 const tone=active||hasCooldown||status==='done'&&stale?'warn':status==='done'?'up':status==='failed'?'down':'neutral';
 const label=active?'Cooling down':hasCooldown?'Cooldown recheck needed':status==='done'&&stale?'Last observation stale':status.replaceAll('_',' ');
 const message=active?(Number.isFinite(success)&&success<=now+5000?'Provider cooldown active; last verified data retained.':'Provider cooldown active; no successful native read yet.'):hasCooldown?(Number.isFinite(deadline)?'Cooldown window passed since last check.':'Cooldown deadline unverified.'):(x?.message||(x?.configured?'Awaiting provider read':'Provider credential setup required'));
 return {tone,label,message,cooldownUntil:Number.isFinite(deadline)?x.cooldownUntil:null,lastSuccessAt:Number.isFinite(success)?x.lastSuccessAt:null,updated:Number.isFinite(checked)?x.updated:null}
}
function composioDriveStatus(x){
 const roster=data?.roster,stamp=Date.parse(roster?.syncedAt||''),age=Date.now()-stamp;
 const verified=roster?.accessState==='fresh'&&Number.isFinite(stamp)&&age>=-5000&&age<=70*60000;
 const state=verified?'Roster verified at last check':roster?.accessState==='paused'||roster?.accessState==='fresh'?'Roster stale or access paused':'Roster not yet verified';
 const saved=nativeStatusPresentation(x),native=x?.configured&&x.status!=='needs_setup'&&saved.updated?'<br><small>Optional Composio-backed native read: '+esc(saved.label)+' · Checked '+esc(fmt(saved.updated))+' · Last native success '+esc(fmt(saved.lastSuccessAt))+'</small>':'';
 return '<div class="task"><div class="row"><strong>Google Drive</strong>'+monitorBadge('neutral','Composio only')+'</div><small>Managed through Composio. No independent Drive setup is required.</small><br><small>'+esc(state)+' · Roster checked '+esc(fmt(Number.isFinite(stamp)?roster.syncedAt:null))+'</small>'+native+'</div>'
}
function nativeStatusCard(){
 const owner=technicalWrite(),list=nativeSources?.sources||[];
 const heading='Saved provider status. Drive uses Composio.';
 const now=Date.now(),body=list.length?list.map(x=>{if(x.source==='drive')return composioDriveStatus(x);const saved=nativeStatusPresentation(x,now);return '<div class="task"><div class="row"><strong>'+esc(x.source==='github'?'GitHub':'Cloudflare')+'</strong>'+monitorBadge(saved.tone,saved.label)+'</div><small>'+esc(saved.message)+'</small><br><small>Last native success '+esc(fmt(saved.lastSuccessAt))+' · Checked '+esc(fmt(saved.updated))+'</small>'+(saved.cooldownUntil?'<p class="small">Provider cooldown until '+esc(fmt(saved.cooldownUntil))+'</p>':'')+'</div>'}).join(''):'<p class="small">'+(nativeLoading?'Checking source status…':'Source status not yet checked.')+'</p>';
 return card('Independent sync','<p class="meta">'+heading+' Sync requests a fresh read.</p>'+body+(owner&&!list.some(x=>x.source==='drive')?composioDriveStatus(): '')+(owner?'<button data-kind="refresh" data-value="">Sync all sources</button>':''),'span12','native')
}
async function sourceSync(source){
 if(!technicalWrite())return refresh();if(nativeBusy||!canPoll())return;const epoch=telemetryEpoch,mode=accessMode,role=monitorRole(),owns=()=>epoch===telemetryEpoch&&mode===accessMode&&role===monitorRole()&&monitorNativeAccess();nativeBusy=true;if(source==='github')toast('Requesting workflow sync…');
 try{const r=await fetch('/api/native-sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({source})});if(!owns())return;if(!r.ok&&monitorPermissionFailure(r.status)){clearDeniedTelemetry();return}const j=await r.json();if(!owns())return;if(!r.ok)throw Error(j.error||'Could not start sync');
 const ready=j.jobs?.filter(x=>['queued','pending','processing','already_requested'].includes(x.status))||[],waiting=j.jobs?.filter(x=>x.status==='deferred_backoff')||[],needs=j.jobs?.filter(x=>x.status==='needs_setup'&&x.source!=='drive')||[];
 const managedDrive=j.jobs?.some(x=>x.source==='drive'&&x.status==='needs_setup')===true,deferred=j.jobs?.some(x=>x.status==='deferred_quota')===true;
 if(source==='github'){const job=j.jobs?.find(x=>x.source==='github');const message=job?.status==='deferred_backoff'?'Workflow sync held by GitHub until '+(job.nextAttempt?fmt(job.nextAttempt):'the next allowed retry')+'. Last verified snapshot retained.':job?.status==='needs_setup'?'Workflow sync is not configured. Last verified snapshot retained.':job?.status==='deferred_quota'?'Workflow sync held by quota guard. Last verified snapshot retained.':ready.length?'Workflow sync queued. Checking saved updates.':'Workflow sync not queued. Check the saved source status.';toast(message);if(ready.length)nativeAwaiting=true;return}
 toast(waiting.length?(ready.length?'Eligible reads queued; limited sources are cooling down.':'Provider cooldown active. Last verified data retained.'):!ready.length?(needs.length?'Provider setup required. Last saved data retained.':managedDrive&&!deferred?'Google Drive is managed through Composio. Last saved data retained.':'Optional reads deferred by quota guard.'):needs.length?'Eligible reads queued; private providers need setup.':managedDrive?'Eligible reads queued. Google Drive is managed through Composio.':'Source sync queued. Status updates as jobs complete.');
 if(ready.length)nativeAwaiting=true;
 }catch(e){if(owns())toast(e.message)}finally{if(epoch===telemetryEpoch)nativeBusy=false}
}
function infraControls(){const full=monitorRole()==='full';return '<button class="primary" id="'+(full?'refreshCloudflare':'refreshSavedMonitor')+'" '+(infraLoading?'disabled aria-busy="true"':'')+'>'+(infraLoading?'Checking…':full?'Sync provider':'Refresh saved metrics')+'</button>'}
function infraStatus(){return '<p class="small" role="status" aria-live="polite">'+esc(infraLoading?'Checking the latest saved metrics…':infraNotice||(infraReadAt?'View checked '+fmt(infraReadAt):'Waiting for the latest snapshot'))+'</p>'}
async function refreshInfra(force=false,immediate=false){
 if(!monitorAccess()||!canPoll()||infraLoading||(!force&&!immediate&&Date.now()-lastInfraPoll<INFRA_POLL_MS))return;
 const previous=infra?.checkedAt,epoch=telemetryEpoch,readEpoch=infraEpoch,mode=accessMode,role=monitorRole(),owns=()=>epoch===telemetryEpoch&&readEpoch===infraEpoch&&mode===accessMode&&role===monitorRole()&&monitorAccess()&&canPoll(),apiView=tab==='api';infraLoading=true;infraDirty=false;const redacted=redactInfraIdentity();if((force&&['cloudflare','api'].includes(tab))||(redacted&&apiView))render();
 try{const {response:r,body:fresh}=await savedGet('/api/cloudflare-stats');if(!r.ok){if(owns()&&monitorPermissionFailure(r.status)){clearDeniedTelemetry();return}throw Error('Cloudflare snapshot unavailable ('+r.status+')')}if(!owns())return;infra=fresh;if(role!=='full')redactInfraIdentity();infraError='';infraReadAt=new Date().toISOString();
 if(force){infraNotice=apiView?'Saved API observations checked; no live billing or provider calls made.':fresh.status==='ok'?(fresh.checkedAt!==previous?'New provider snapshot loaded.':'Latest saved metrics loaded; no newer provider snapshot yet. Source updates approximately every 30 minutes.'):'No verified snapshot has been collected yet.';toast(infraNotice)}
 else if(fresh.checkedAt!==previous)infraNotice='';
 }catch(e){if(owns()){infraError=e.message;if(force){infraNotice='Could not refresh. Last confirmed metrics retained.';toast(infraNotice)}}}finally{if(epoch===telemetryEpoch&&readEpoch===infraEpoch){lastInfraPoll=Date.now();infraLoading=false;if(monitorAccess()&&['cloudflare','api'].includes(tab))render()}}
}
function monitorBadge(kind,text){const tone=['up','down','warn','neutral'].includes(kind)?kind:'neutral';return '<span class="monitor-badge monitor-'+tone+'"><i aria-hidden="true"></i>'+esc(text)+'</span>'}
const nfmt=v=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString():'—';
const mfmt=v=>typeof v==='number'&&Number.isFinite(v)?(Math.round(v*100)/100).toLocaleString()+' ms':'—';
function bytesfmt(v){if(typeof v!=='number'||!Number.isFinite(v))return '—';if(v<1024)return nfmt(v)+' B';if(v<1048576)return (v/1024).toFixed(1)+' KiB';if(v<1073741824)return (v/1048576).toFixed(2)+' MiB';return (v/1073741824).toFixed(2)+' GiB'}
const observed=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
function storageUsedCard(used){return '<div class="quota-item"><div class="row"><strong>D1 storage</strong></div><div class="quota-value">'+esc(observed(used)?bytesfmt(used)+' used':'Unavailable')+'</div></div>'}
function usageCard(name,used,max,format=nfmt){const ok=observed(used)&&observed(max)&&max>0,percent=ok?used/max*100:null;return '<div class="quota-item"><div class="row"><strong>'+esc(name)+'</strong><span class="quota-rate">'+esc(percent===null?'—':percent===0?'0%':percent<.01?'<0.01%':percent.toFixed(2)+'%')+'</span></div><div class="quota-value">'+esc(format(used))+' <span>/ '+esc(format(max))+'</span></div>'+(percent===null?'<div class="quota-track unknown" role="img" aria-label="'+esc(name)+' usage unavailable"></div>':'<div class="quota-track" role="progressbar" aria-label="'+esc(name)+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+Math.min(100,percent)+'"><i style="width:'+Math.max(0,Math.min(100,percent))+'%;background:'+(percent>=100?'#e96060':percent>=80?'#d2a64a':'#ffdf43')+'"></i></div>')+'</div>'}
// Only draw measured numeric samples. Break traces over missing/invalid
// buckets; a single point is a dot, never an invented flat line.
function performancePlot(title,rows,series,{bucket=3600000,unit='',format=nfmt,empty='No observations returned.'}={}){
 const points=(Array.isArray(rows)?rows:[]).map(r=>({r,t:Date.parse(r.time)})).filter(p=>Number.isFinite(p.t)).sort((a,b)=>a.t-b.t);
 if(!points.some(p=>series.some(k=>observed(p.r[k.key]))))return '<section class="performance-plot"><h3>'+esc(title)+'</h3><div class="empty">'+esc(empty)+'</div></section>';
 const max=Math.max(1,...points.flatMap(p=>series.map(k=>p.r[k.key])).filter(observed)),start=points[0].t,end=points.at(-1).t,span=Math.max(bucket,end-start),left=54,right=620,top=16,bottom=155;
 const x=t=>left+(t-start)/span*(right-left),y=v=>bottom-v/max*(bottom-top),coord=v=>Number(v.toFixed(2));
 let shape='',paths='',grid='';
 for(let i=0;i<=4;i++){const gy=top+(bottom-top)*i/4;grid+='<line class="plot-grid" x1="'+left+'" x2="'+right+'" y1="'+gy+'" y2="'+gy+'"/><text class="plot-label" x="47" y="'+(gy+4)+'" text-anchor="end">'+esc(format(max*(1-i/4)))+'</text>'}
 for(let i=0;i<=6;i++){const gx=left+(right-left)*i/6;grid+='<line class="plot-grid" y1="'+top+'" y2="'+bottom+'" x1="'+gx+'" x2="'+gx+'"/>'}
 for(const [seriesIndex,k] of series.entries()){let path='',previous=null;for(const p of points){const v=p.r[k.key];if(!observed(v)){previous=null;continue}const xx=coord(x(p.t)),yy=coord(y(v));path+=(previous!==null&&p.t-previous<=bucket*1.01?' L':' M')+xx+' '+yy;previous=p.t;shape+='<circle cx="'+xx+'" cy="'+yy+'" r="2" fill="'+k.color+'"><title>'+esc(new Date(p.t).toISOString()+' · '+k.label+': '+format(v))+'</title></circle>'}if(path)paths+='<path class="plot-trace" stroke="'+k.color+'" stroke-dasharray="'+(seriesIndex%2?'8 5':'none')+'" d="'+path.trim()+'"/>'}
 const legend=series.map((k,i)=>'<span><i data-dash="'+(i%2?'true':'false')+'" style="--series:'+k.color+'"></i>'+esc(k.label)+'</span>').join('');
 const rowsHtml=points.map(p=>'<tr><td>'+esc(new Date(p.t).toISOString())+'</td>'+series.map(k=>'<td>'+esc(observed(p.r[k.key])?format(p.r[k.key]):'—')+'</td>').join('')+'</tr>').join('');
 return '<section class="performance-plot"><h3>'+esc(title)+'</h3><p class="small">'+esc(unit)+' · observed buckets · UTC</p><svg viewBox="0 0 636 177" role="img" aria-label="'+esc(title+' trend; exact timestamps and values in the table below')+'">'+grid+paths+shape+'<text class="plot-label" x="'+left+'" y="172">'+esc(new Date(start).toISOString().slice(bucket>=86400000?0:11,bucket>=86400000?10:16))+'</text><text class="plot-label" text-anchor="end" x="'+right+'" y="172">'+(end===start?'':esc(new Date(end).toISOString().slice(bucket>=86400000?0:11,bucket>=86400000?10:16)))+'</text></svg><div class="performance-legend">'+legend+'</div><p class="small">Observed '+esc(new Date(start).toISOString())+' → '+esc(new Date(end).toISOString())+'; gaps not filled with zero.</p><details><summary>Exact observations</summary><div class="infra-table"><table><thead><tr><th>UTC timestamp</th>'+series.map(k=>'<th>'+esc(k.label)+'</th>').join('')+'</tr></thead><tbody>'+rowsHtml+'</tbody></table></div></details></section>'
}
function cpuHourlyChart(rows){return performancePlot('CPU time by observed hour · account',rows,[{key:'cpuP50Ms',label:'p50 CPU',color:'#ffdf43'},{key:'cpuP99Ms',label:'p99 CPU',color:'#91b4e8'}],{unit:'ms per invocation',format:mfmt,empty:'No hourly CPU percentile observations returned.'})}
function performanceOverview(w,d,days,day,total){
 const samples=(Array.isArray(w.hourly)?w.hourly:[]).filter(r=>Number.isFinite(Date.parse(r.time))).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)),latest=samples.at(-1)||{},seen=latest.time?'Latest observed hour · '+fmt(latest.time):'No hourly observation';
 const cards=[['CPU execution',mfmt(latest.cpuP99Ms),'p99 · '+seen,'#ffffff'],['Requests',nfmt(latest.requests),seen,'#eeeeee'],['Errors',nfmt(latest.errors),seen,'#aaaaaa'],['D1 rows read',nfmt(total('rowsRead')),'UTC day · '+(day||'not reported'),'#dddddd'],['D1 rows written',nfmt(total('rowsWritten')),'UTC day · '+(day||'not reported'),'#dddddd'],['D1 storage',bytesfmt(d.storageBytes),'Current inventory · no time series','#aaaaaa']];
 const list=cards.map(([label,value,note,color])=>'<div class="performance-item" style="--metric:'+color+'"><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong><small>'+esc(note)+'</small></div>').join('');
 const daily=[...new Set(days.map(r=>r.date).filter(x=>typeof x==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(x)))].map(date=>{const entries=days.filter(r=>r.date===date),sum=key=>entries.every(r=>observed(r[key]))?entries.reduce((n,r)=>n+r[key],0):null;return {time:date+'T00:00:00Z',rowsRead:sum('rowsRead'),rowsWritten:sum('rowsWritten')}});
 return '<div class="performance-layout"><aside class="performance-list" aria-label="Latest reported resource values">'+list+'</aside><div class="performance-charts">'+cpuHourlyChart(samples)+performancePlot('Request activity · account',samples,[{key:'requests',label:'Requests',color:'#ffdf43'},{key:'errors',label:'Invocation errors',color:'#e96060'}],{unit:'Count per observed hour'})+performancePlot('D1 row activity · observed UTC days',daily,[{key:'rowsRead',label:'Rows read',color:'#91b4e8'},{key:'rowsWritten',label:'Rows written',color:'#ffdf43'}],{bucket:86400000,unit:'Rows per observed UTC day'})+'</div></div><p class="small">Latest measured hourly bucket or current inventory. Missing measurements are not inferred.</p>'
}
// Separate observed Composio usage from Cloudflare and plan entitlements.
function usagePeriod(v){return v==='current_billing_period'?'Current billing period':v==='lifetime'?'Lifetime':v==='last_7_days'?'Last 7 days':v==='last_30_days'?'Last 30 days':'Period not reported'}
function composioUsagePanel(usage,title='Composio usage & billing'){
 const stamp=typeof usage?.observedAt==='string'?Date.parse(usage.observedAt):NaN,age=Date.now()-stamp;
 const valid=usage?.source==='dashboard_observation'&&Number.isFinite(stamp)&&age>=-300000;
 const link='<a class="cf-link" href="https://dashboard.composio.dev/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Open Composio dashboard</a>';
 if(!valid)return card(title,'<p class="meta">No verified Composio billing observation is available yet.</p><div class="cf-metrics">'+stat('Unavailable','Total tool calls')+stat('Unavailable','Wallet balance (USD)')+'</div><p class="small">Unknown figures are not zero.</p>'+link,'span12');
 const count=v=>Number.isSafeInteger(v)&&v>=0?nfmt(v):'Unavailable',usd=v=>Number.isSafeInteger(v)&&v>=0?'USD '+(v/100).toFixed(2):'Unavailable',period=usagePeriod(usage.toolCallsPeriod),stale=usage.stale===true||age>86400000;
 const p=usage.platform;
 let body='<div class="row"><p class="meta">Source: Composio dashboard observation · '+esc(new Date(stamp).toISOString())+'</p>'+monitorBadge(stale?'warn':'neutral',stale?'Observation stale':'Observation recent')+'</div><div class="cf-metrics">'+stat(count(usage.toolCallsTotal),'Total tool calls')+stat(usd(usage.walletBalanceUsdCents),'Wallet balance (USD)')+'</div><p class="small">Total tool calls period: '+esc(period)+'.</p>';
 if(p&&p.plan==='Hobby')body+='<div class="row"><span class="small">Platform plan · separate allowance '+pill('pending','Hobby')+'</span>'+stat(count(p.monthlyToolCallLimit),'Monthly tool-call limit')+'</div>';
 else body+='<p class="small">Platform allowance: not reported.</p>';
 return card(title,body+'<p class="small">Saved observation, not live metering.</p>'+link,'span12');
}
function clearDiscordIdentity(){
 const changed=discordIdentity!==null||discordIdentityBusy||discordNotice!==null||discordNoticeBusy||discordSetupCode!==null||!!discordNoticeMessage;
 discordIdentityEpoch++;discordIdentity=null;discordIdentityBusy=false;
 discordNoticeEpoch++;discordNotice=null;discordNoticeBusy=false;discordNoticeMessage='';discordSetupCode=null;discordDraftEnabled=false;discordDraftDetails=false;discordDraftCategories=[];return changed
}
// A saved preference is NOT a connected execution gateway. This card performs
// only explicitly requested saved-state reads/writes; no runner/provider calls.
const gatewayProviders=Object.freeze({nvidia_nim:'NVIDIA NIM (benchmark only)',openrouter_free:'OpenRouter free'});
const gatewayAvailability=Object.freeze({not_configured:'Not configured',unverified:'Unverified · disconnected',verified:'Verified observation',stale:'Stale observation',unavailable:'Unavailable'});
const gatewayPeriods=Object.freeze({benchmark_session:'Benchmark session',last_24_hours:'Last 24 hours'});
const gatewayCount=v=>Number.isSafeInteger(v)&&v>=0?v:null;
function clearGatewayState(){
 const changed=!!gatewayStatus||gatewayBusy||!!gatewayMessage||gatewayDraftProvider!==null;
 gatewayEpoch++;gatewayStatus=null;gatewayBusy=false;gatewayAttempted=false;gatewayMessage='';gatewayDraftProvider=null;
 return changed
}
function clearApiEphemeral(){const a=clearDiscordIdentity(),b=clearGatewayState();return a||b}
function gatewayProjection(v){
 const c=v?.config,u=v?.usage,options=v?.options,provider=c?.provider;
 if(v?.engine!=='fcc'||v.capability!=='text_assistance'||v.executionReady!==false||c?.schema!==1||c.enabled!==false||!Number.isSafeInteger(c.revision)||c.revision<0||c.model!==null||!(provider===null||Object.hasOwn(gatewayProviders,provider))||!Object.hasOwn(gatewayAvailability,v.availability)||!u||!Array.isArray(options)||options.length!==2)return null;
 if(Object.keys(gatewayProviders).some(k=>options.filter(x=>x?.provider===k&&Array.isArray(x.models)&&x.models.length===0).length!==1))return null;
 const recent=['verified','stale'].includes(v.availability),stamp=typeof v.observedAt==='string'?Date.parse(v.observedAt):NaN;
 const observed=recent&&provider!==null&&Number.isFinite(stamp)&&stamp<=Date.now()+5000&&Object.hasOwn(gatewayPeriods,u.period);
 if(recent&&!observed)return null;
 if(provider===null&&v.availability!=='not_configured'||provider!==null&&v.availability==='not_configured')return null;
 const usage={calls:null,inputTokens:null,outputTokens:null,costUsdMicros:null,period:null};
 if(observed){usage.period=u.period;for(const k of ['calls','inputTokens','outputTokens','costUsdMicros'])if(u[k]!==null){const n=gatewayCount(u[k]);if(n===null)return null;usage[k]=n}}
 return {provider,revision:c.revision,availability:v.availability,executionReady:v.executionReady,observedAt:observed?new Date(stamp).toISOString():null,usage}
}
function gatewayCard(){
 if(!technicalRead())return '';
 const g=canPoll()?gatewayStatus:null,full=technicalWrite(),active=!!g&&canPoll()&&!gatewayBusy;
 // A verified benchmark observation is not a connected runner. This release
 // deliberately never enables execution, so that observation cannot imply Connected.
 const connected=g?.executionReady===true&&g.availability==='verified';
 let body='<div class="row"><span class="meta">FCC · Text assistance</span>'+monitorBadge(connected?'up':'neutral',connected?'Connected':'Not connected')+'</div>';
 if(full){
  body+='<div class="field"><label for="gatewayProvider">Provider</label><select id="gatewayProvider" '+(!active?'disabled':'')+'>'+(g?'':'<option value="" selected>Unavailable</option>')+'<option value="none" '+(g&&gatewayDraftProvider===null?'selected':'')+'>None</option>'+Object.entries(gatewayProviders).map(([id,label])=>'<option value="'+id+'" '+(gatewayDraftProvider===id?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select></div><button type="button" data-gateway-action="apply" '+(!active||gatewayDraftProvider===g?.provider?'disabled':'')+'>Save gateway preference</button>';
 }else body+='<div class="row"><strong>Provider</strong><span>'+esc(!g?'Unavailable':g.provider===null?'None':gatewayProviders[g.provider])+'</span></div>';
 body+='<p class="small">Execution disabled. No verified runner or model.</p>';
 if(gatewayMessage)body+='<p role="status" aria-live="polite">'+esc(gatewayMessage)+'</p>';
 else if(!g)body+='<p role="status" aria-live="polite">'+(gatewayBusy?'Loading saved preference…':'Saved preference unavailable.')+'</p>';
 if(g)body+='<p class="small">NVIDIA NIM: benchmark only. OpenRouter: verified free model only. No paid fallback or key rotation.</p>';
 const amount=v=>v===null?'Unavailable':nfmt(v),u=g?.usage||{calls:null,inputTokens:null,outputTokens:null,costUsdMicros:null};
 body+='<div class="cf-metrics">'+stat(amount(u.calls),'Calls')+stat(amount(u.inputTokens),'Input tokens')+stat(amount(u.outputTokens),'Output tokens')+stat(u.costUsdMicros===null?'Unavailable':'USD '+(u.costUsdMicros/1000000).toFixed(6),'Cost (USD)')+'</div>';
 body+='<p class="small">'+(g?.observedAt?'Saved observation · '+esc(g.observedAt)+' · '+esc(gatewayPeriods[u.period]):'Usage and rate limits unavailable.')+'</p>';
 return card('AI Gateway',body,'span12','gateway')
}
// At most one saved-state read per visible authorized API Monitor epoch.
// No timer, provider call or repeated retry on failure.
function ensureGatewayStatus(){
 if(tab!=='api'||!technicalRead()||!canPoll()||gatewayAttempted||gatewayBusy)return;
 return gatewayAction('check')
}
function setGatewayPreference(value){
 if(!technicalWrite()||tab!=='api'||!canPoll()||gatewayBusy||!gatewayStatus)return;
 if(value!=='none'&&!Object.hasOwn(gatewayProviders,value))return;
 gatewayDraftProvider=value==='none'?null:value;
 // A native picker must keep its DOM and keyboard focus while the draft changes.
 // Only the Save control depends on this local selection; no render or request.
 const save=document.querySelector('#body [data-gateway-action="apply"]');
 if(save)save.disabled=gatewayDraftProvider===gatewayStatus.provider
}
async function gatewayAction(action){
 if(!technicalRead()||tab!=='api'||!canPoll()||gatewayBusy||!['check','apply'].includes(action)||action==='check'&&gatewayAttempted)return;
 let body=null;
 if(action==='apply'){
  if(!technicalWrite()||!gatewayStatus||gatewayDraftProvider===gatewayStatus.provider||!(gatewayDraftProvider===null||Object.hasOwn(gatewayProviders,gatewayDraftProvider)))return;
  if(!confirm('Save this AI Gateway provider preference? Execution remains disabled and no model, credential or provider request is made.'))return;
  body={confirmed:true,expectedRevision:gatewayStatus.revision,enabled:false,provider:gatewayDraftProvider,model:null}
 }
 const epoch=++gatewayEpoch,role=monitorRole(),mode=accessMode,actor=data?.actorProfile,telemetry=telemetryEpoch,owns=()=>epoch===gatewayEpoch&&role===monitorRole()&&mode===accessMode&&actor===data?.actorProfile&&telemetry===telemetryEpoch&&technicalRead()&&tab==='api'&&canPoll();
 if(action==='check')gatewayAttempted=true;gatewayBusy=true;gatewayMessage='';render();
 try{
  let result;
  if(body){const response=await securityPost('/api/ai-gateway',body,owns);if(!owns())return;result={response,body:response.ok?await response.json():null}}
  else result=await savedGet('/api/ai-gateway');
  if(!owns())return;
  if(!result.response.ok){gatewayStatus=null;gatewayDraftProvider=null;gatewayMessage=result.response.status===409?'Preference changed. Reopen API Monitor to retry.':'Gateway unavailable. Reopen API Monitor to retry.';return}
  const safe=gatewayProjection(result.body);if(!safe)throw Error('Invalid saved gateway status');
  gatewayStatus=safe;gatewayDraftProvider=safe.provider;
  gatewayMessage=body?'Preference saved. Execution remains disabled.':''
 }catch{if(owns()){gatewayStatus=null;gatewayDraftProvider=null;gatewayMessage='Gateway unavailable. Reopen API Monitor to retry.'}}
 finally{if(owns()){gatewayBusy=false;render()}}
}
function discordIdentityCard(){
 if(!monitorAccess())return '';
 const usage='<p class="meta">Native Discord API usage: unavailable.</p>'+usageDashboardLink('https://discord.com/developers/applications','Discord developer portal')+usageDashboardLink('https://console.pidailey.workers.dev/discord-privacy.html','Privacy notice');
 if(!technicalWrite())return card('Discord',usage+discordNotificationControls(),'span12');
 const d=discordIdentity,health={not_configured:'Private bot secret or verifier is not configured.',authorization_failed:'Discord rejected authentication. Reset the token and update the private Worker secret.',rate_limited:'Discord rate-limited the verification. Try again later.',cooldown:'Wait at least one minute between verification attempts.',deferred_quota:'Deferred to protect the Cloudflare quota.',invalid_identity_response:'Discord did not return a valid bot identity.',unavailable:'Verification unavailable. Try again later.'};
 const status=discordIdentityBusy?'Verifying bot identity…':d?.ok===true&&canPoll()?'Verified bot: '+d.username+' · ID '+d.id:d?.health?health[d.health]||health.unavailable:'No verification in this view.';
 const verified=d?.ok===true&&canPoll(),healthTone=verified?'up':d?.health==='authorization_failed'||d?.health==='invalid_identity_response'?'down':d?.health==='rate_limited'||d?.health==='cooldown'||d?.health==='deferred_quota'?'warn':'neutral';
 return card('Discord',usage+'<p class="meta">Bot identity and signed notification setup.</p><p role="status" aria-live="polite">'+monitorBadge(healthTone,status)+'</p><button id="verifyDiscordBot" '+(discordIdentityBusy||!canPoll()?'disabled':'')+'>Verify Discord bot</button>'+discordNotificationControls(),'span12')
}
async function verifyDiscordBot(){
 if(!technicalWrite()||tab!=='api'||!canPoll()||discordIdentityBusy)return;
 const epoch=++discordIdentityEpoch,owns=()=>epoch===discordIdentityEpoch&&technicalWrite()&&tab==='api'&&canPoll();
 discordIdentity=null;discordIdentityBusy=true;render();
 try{
  const r=await fetch('/api/discord/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({confirmed:true}),cache:'no-store'});
  const d=await r.json();if(!owns())return;
  if(r.ok&&d?.ok===true&&d.bot===true&&typeof d.id==='string'&&/^[1-9][0-9]{16,19}$/.test(d.id)&&typeof d.username==='string'&&d.username.length<=32)discordIdentity={ok:true,id:d.id,username:d.username};
  else discordIdentity={ok:false,health:['not_configured','authorization_failed','rate_limited','cooldown','deferred_quota','invalid_identity_response','unavailable'].includes(d?.health)?d.health:'unavailable'}
 }catch{if(owns())discordIdentity={ok:false,health:'unavailable'}}
 finally{if(owns()){discordIdentityBusy=false;render()}}
}
const discordRegistrationLabels={not_checked:'Not registered yet',registered:'Registered',conflict:'Existing command conflicts with this setup',uncertain:'Registration uncertain; do not retry blindly',blocked:'Registration blocked',rate_limited:'Rate limited',unavailable:'Registration unavailable',registering:'Registration pending verification'};
function discordRegistrationRetry(v){return typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):null}
function discordCanRegister(d){
 if(!technicalWrite()||d?.registrationReady!==true)return false;
 if(d.registration==='not_checked')return true;
 const at=discordRegistrationRetry(d.registrationRetryAt);
 return ['rate_limited','unavailable'].includes(d.registration)&&at!==null&&at<=Date.now()
}
function discordNotificationControls(){
 if(!technicalRead())return '';
 const d=canPoll()?discordNotice:null,c=d?.config,code=canPoll()&&discordSetupCode&&Date.parse(discordSetupCode.expiresAt)>Date.now()?discordSetupCode:null;
 const disabled=discordNoticeBusy||!canPoll()||!technicalWrite()?'disabled':'',ready=d?.ready===true,linked=c?.linked===true;
 const btn=(action,label,blocked=false)=>'<button type="button" data-discord-action="'+action+'" '+((action==='check'?discordNoticeBusy||!canPoll():disabled)||blocked?'disabled':'')+'>'+esc(label)+'</button>';
 let out='<div class="rule"></div><h3>Workflow notifications</h3><p class="meta">Run /setup in the intended channel with the one-time code. Notices are off by default and cover all workflows.</p>'+btn('check','Check notification setup');
 if(discordNoticeMessage)out+='<p role="status" aria-live="polite">'+esc(discordNoticeMessage)+'</p>';
 if(!c)return out+'<p class="small">Check saved setup; no automatic Discord request.</p>';
  const registration=d?.registration,registered=registration==='registered',retryAt=discordRegistrationRetry(d?.registrationRetryAt);
 out+='<div class="row"><strong>/setup command</strong>'+monitorBadge(registered?'neutral':registration==='authorization_failed'?'down':'neutral',discordRegistrationLabels[registration]||'Not verified')+'</div>';
 if(retryAt!==null&&retryAt>Date.now())out+='<p class="small">Retry after '+esc(fmt(retryAt))+'</p>';
 if(technicalWrite())out+=btn('register','Register /setup command',!discordCanRegister(d));
 out+='<p class="meta">'+(ready&&registered?'Command verified. Generate a code, then run /setup in your intended Discord server channel.':d?.registrationReady===true?'Register and verify the command before generating a code.':'Setup unavailable until the signed interaction endpoint and policy are configured.')+'</p>';
 out+=btn('code','Generate setup code',!ready||!registered);
 if(code)out+='<div class="notice"><p>Run <strong>/setup</strong> in the intended server text channel and enter this one-time code:</p><p class="mono"><strong>'+esc(code.code)+'</strong></p><p class="small">Expires '+esc(fmt(code.expiresAt))+'; shown only in this view. Do not share it.</p></div>';
 if(linked){
  out+='<div class="task"><strong>Linked channel</strong>'+(technicalWrite()?'<p class="small">Server ID '+esc(c.guildId)+' · Channel ID '+esc(c.channelId)+'</p>':'')+monitorBadge('neutral',c.enabled?'Notifications enabled':'Notifications off')+'</div><p class="meta">Choose categories. Only new verified events are sent.</p>';
  out+=Object.entries(discordCategoryLabels).map(([k,label])=>'<label class="row"><span>'+esc(label)+'</span><input type="checkbox" data-discord-category="'+k+'" '+(discordDraftCategories.includes(k)?'checked ':'')+disabled+'></label>').join('');
  out+='<label class="row"><span>Enable notifications for selected categories</span><input type="checkbox" id="discord-notice-enabled" '+(discordDraftEnabled?'checked ':'')+disabled+'></label>';
  out+='<label class="row"><span>Include run details and agent handoffs</span><input type="checkbox" id="discord-notice-details" '+(discordDraftDetails?'checked ':'')+disabled+'></label><p class="small">Basic authentication notices are anonymous. With details enabled, notices may include the verified sign-in email and approximate city and country. Never includes IP, exact coordinates, auth key, code or session. Run details may show run IDs, completed steps, agents and verified creator usernames. Enable only in a trusted channel.</p>';
  out+=btn('apply','Apply notification settings',discordDraftEnabled&&(!ready||!discordDraftCategories.length))+btn('test','Send test notification',!ready);
 }else out+='<p class="small">No channel linked yet.</p>';
 if(c.cooldownUntil)out+='<p class="small">Provider cooldown until '+esc(fmt(c.cooldownUntil))+'</p>';
 const totals=c.last30Days||{};
 out+='<p class="small">Last 30 days in the local journal: '+['accepted','pending','sending','uncertain','failed','cancelled'].map(k=>esc(nfmt(totals[k]))+' '+esc(k)).join(' · ')+'. Accepted means Discord accepted the message, not that anyone read it.</p>';
 out+=btn('delete','Delete stored notification setup')+'<p class="small">Deletes local setup and records, not sent Discord messages. In-flight delivery must finish first.</p>';
 return out
}
function validDiscordConfig(response){
 const c=response?.config,validId=v=>typeof v==='string'&&/^[1-9][0-9]{16,19}$/.test(v);
 return typeof response?.ready==='boolean'&&typeof response.registrationReady==='boolean'&&Object.hasOwn(discordRegistrationLabels,response.registration)&&(!response.ready||response.registrationReady&&response.registration==='registered')&&(response.registrationRetryAt===null||response.registrationRetryAt===undefined||discordRegistrationRetry(response.registrationRetryAt)!==null)&&c&&Number.isSafeInteger(c.generation)&&c.generation>0&&typeof c.linked==='boolean'&&typeof c.enabled==='boolean'&&(c.detailsEnabled===undefined||typeof c.detailsEnabled==='boolean')&&(!c.linked||(technicalWrite()?validId(c.guildId)&&validId(c.channelId):c.guildId===null&&c.channelId===null))&&Array.isArray(c.categories)&&c.categories.every(k=>Object.hasOwn(discordCategoryLabels,k))&&new Set(c.categories).size===c.categories.length
}
async function discordNotificationAction(action){
 if(!technicalRead()||action!=='check'&&!technicalWrite()||tab!=='api'||!canPoll()||discordNoticeBusy)return;
 const d=discordNotice,c=d?.config,ready=d?.ready===true;
 let path='/api/discord/notifications',body=null;
 if(action==='register'){
  if(!discordCanRegister(d)||!confirm('Register the single /setup command for this Discord application? No channel is linked and no notification is sent.'))return;path+='/register';body={confirmed:true}
 }else if(action==='code'){
  if(!ready||d?.registration!=='registered')return;path+='/code';body={confirmed:true}
 }else if(action==='apply'){
  if(!c?.linked||discordDraftEnabled&&(!ready||!discordDraftCategories.length))return;
  if(!confirm(discordDraftEnabled?'Enable selected '+(discordDraftDetails?'detailed':'generic')+' workflow notices in channel '+c.channelId+'? '+(discordDraftDetails?'Channel members will see run IDs, steps, assigned agents and verified creator usernames.':'This allows future automatic project notifications.'):'Disable notification delivery?'))return;
  path+='/config';body={confirmed:true,expectedGeneration:c.generation,enabled:discordDraftEnabled,detailsEnabled:discordDraftDetails,categories:[...discordDraftCategories]}
 }else if(action==='test'){
  if(!ready||!c?.linked||!confirm('Queue one test notification to channel '+c.channelId+'?'))return;
  path+='/test';body={confirmed:true,expectedGeneration:c.generation}
 }else if(action==='delete'){
  if(!c||!confirm('Delete stored Discord notification setup and local delivery records? This will not delete previously sent Discord messages.'))return;
  path+='/delete';body={confirmed:true,expectedGeneration:c.generation}
 }else if(action!=='check')return;
 const epoch=++discordNoticeEpoch,role=monitorRole(),owns=()=>epoch===discordNoticeEpoch&&monitorRole()===role&&technicalRead()&&tab==='api'&&canPoll();
 discordNoticeBusy=true;discordNoticeMessage='';discordSetupCode=null;render();
 try{
  const r=body?await securityPost(path,body):await fetch(path,{cache:'no-store'});
  const value=await r.json();if(!owns())return;
  if(!r.ok){discordNotice=null;discordNoticeMessage='Request not applied. Check the current setup before retrying.';return}
  if(action==='code'){
   if(typeof value?.code!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(value.code)||!Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)<=Date.now())throw Error('Invalid setup code');
   discordSetupCode={code:value.code,expiresAt:value.expiresAt};discordNoticeMessage='One-time code ready. Open Discord and run /setup.'
  }else if(action==='test'){
   if(value?.status!=='queued')throw Error('Test not queued');
   discordNoticeMessage='Test queued for the existing delivery schedule. Check the linked channel or refresh status.'
  }else{
   if(!validDiscordConfig(value))throw Error('Invalid setup status');
   discordNotice=value;discordDraftEnabled=value.config.enabled;discordDraftDetails=value.config.detailsEnabled===true;discordDraftCategories=[...value.config.categories];
   discordNoticeMessage=action==='register'?(value.registration==='registered'?'Command verified. Generate a setup code next.':discordRegistrationLabels[value.registration]||'Registration not confirmed.'):action==='delete'?'Stored notification setup deleted.':action==='apply'?'Notification settings saved.':'Saved notification setup checked.'
  }
 }catch{if(owns()){discordNotice=null;discordSetupCode=null;discordNoticeMessage='Setup unavailable. Check status before retrying.'}}
 finally{if(owns()){discordNoticeBusy=false;render()}}
}
function cpu24hMetrics(rolling,studio){return stat(mfmt(rolling.cpuP50Ms),'Account CPU p50')+stat(mfmt(rolling.cpuP99Ms),'Account CPU p99')+stat(mfmt(studio.cpuP50Ms),'Studio CPU p50')+stat(mfmt(studio.cpuP99Ms),'Studio CPU p99')}
function workers24hMetrics(rolling,studio,rate){return stat(nfmt(rolling.requests),'Requests')+stat(nfmt(rolling.errors),'Invocation errors')+stat(rate,'Error rate')+stat(nfmt(rolling.subrequests),'Subrequests')+stat(nfmt(studio.requests),'Studio requests')+stat(nfmt(studio.errors),'Studio invocation errors')}
function d1QueryActivity(days){return days.length?'<div class="infra-table"><table><thead><tr><th>UTC day</th><th>Database</th><th>Read queries</th><th>Write queries</th><th>Rows read</th><th>Rows written</th><th>p90 SQL</th></tr></thead><tbody>'+days.map(x=>'<tr><td>'+esc(x.date)+'</td><td>'+esc(x.database)+'</td><td>'+esc(nfmt(x.readQueries))+'</td><td>'+esc(nfmt(x.writeQueries))+'</td><td>'+esc(nfmt(x.rowsRead))+'</td><td>'+esc(nfmt(x.rowsWritten))+'</td><td>'+esc(mfmt(x.p90Ms))+'</td></tr>').join('')+'</tbody></table></div><p class="small">D1 p90 reflects SQL execution only; network latency is excluded.</p>':'<div class="empty">No query metrics returned.</div>'}
function usageDashboardLink(url,label){return '<a class="cf-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">'+esc(label)+'</a>'}
function cloudflareApiUsage(){
 const s=infra,link=usageDashboardLink('https://dash.cloudflare.com/','Cloudflare dashboard');
 if(s?.status!=='ok')return card('Cloudflare usage','<p class="meta">No verified Cloudflare usage snapshot is available.</p>'+link,'span12');
 const w=s.workers||{},d=s.d1||{},today=w.today||{},rolling=w.last24h||{},studio=w.studio||{},days=Array.isArray(d.days)?d.days:[],day=s.window?.todayUTC,dbToday=days.filter(x=>x.date===day);
 const age=Date.now()-Date.parse(s.checkedAt),current=Number.isFinite(age)&&age>=-60000&&age<=45*60000,rate=observed(rolling.requests)&&rolling.requests>0&&observed(rolling.errors)?(rolling.errors/rolling.requests*100).toFixed(2)+'%':'—';
 const measuredWindow=s.window?.start&&s.window?.end?esc(s.window.start)+' → '+esc(s.window.end):'Exact window not reported';
 const sum=key=>dbToday.length&&new Set(dbToday.map(r=>r.database)).size===dbToday.length&&dbToday.every(r=>observed(r[key]))?dbToday.reduce((n,r)=>n+r[key],0):null;
 const build=s.build?.has_reached_build_minutes_limit===true?'Limit reached':s.build?.has_reached_build_minutes_limit===false?'Not reached':'Unavailable';
 return card('Cloudflare usage','<div class="row"><p class="meta">Source: Cloudflare Workers GraphQL analytics · Observed '+esc(fmt(s.checkedAt))+'</p>'+monitorBadge(current?'neutral':'warn',current?'Observation recent':'Observation stale or unverified')+'</div><p class="small">Rolling window: '+measuredWindow+' · UTC day '+esc(day||'not reported')+'</p><h3>Workers · UTC day</h3><div class="cf-metrics">'+stat(nfmt(today.requests),'Account UTC-day requests')+stat(nfmt(today.errors),'Account UTC-day errors')+stat(nfmt(today.subrequests),'Account UTC-day subrequests')+'</div><h3>Workers · rolling 24h</h3><div class="cf-metrics">'+workers24hMetrics(rolling,studio,rate)+cpu24hMetrics(rolling,studio)+'</div><p class="small">Studio is a subset of account activity. CPU is milliseconds per invocation, not utilization.</p><h3>D1 · reported database-days</h3><div class="cf-metrics">'+stat(nfmt(sum('readQueries')),'Observed UTC-day read queries')+stat(nfmt(sum('writeQueries')),'Observed UTC-day write queries')+stat(nfmt(sum('rowsRead')),'Observed UTC-day rows read')+stat(nfmt(sum('rowsWritten')),'Observed UTC-day rows written')+stat(bytesfmt(d.storageBytes),'D1 storage inventory')+stat(build,'Worker build limit status')+'</div><p class="small">D1 analytics and inventory. Observed database-day sums are not account-wide totals. Unknowns stay unavailable; build limit is status only.</p><details><summary>Reported D1 activity (up to 7 days)</summary>'+d1QueryActivity(days)+'</details><div class="row">'+link+'<button data-tab="cloudflare" type="button">Open Resource Monitor</button></div>','span12')
}
function ownerProviderObservations(){
 if(!monitorAccess()||!canPoll())return '';
 const p=infra?.providerObservations,stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):NaN,validTime=v=>Number.isFinite(stamp(v))&&stamp(v)<=Date.now()+5000;
 if(p?.schema!==1||!validTime(p.observedAt))return '';
 const when=v=>validTime(v)?v:'Unavailable',reset=v=>Number.isFinite(stamp(v))?v:'Unavailable',aged=v=>!validTime(v)||Date.now()-stamp(v)>=6*3600000;
 const state=(v,at,until)=>v?.status==='unavailable'?'Unavailable':v?.stale===true||v?.status==='stale'||aged(at)||(Number.isFinite(stamp(until))&&stamp(until)<=Date.now())?'Last observation stale':'Observed';
 const badge=(v,at,until)=>{const text=state(v,at,until);return monitorBadge(text==='Last observation stale'?'warn':'neutral',text)};
 const count=v=>observed(v)?nfmt(v):'Unavailable';
 let out='',g=p.github,q=p.vidiq;
 if(g?.source==='github_oauth_rate_limit'&&g.period==='current_rate_limit_window'&&validTime(g.observedAt)&&g.buckets&&typeof g.buckets==='object'){
  const families=[['core','Core REST'],['graphql','GraphQL'],['search','Search'],['code_search','Code search']];
  out+=card('GitHub · API rate windows','<p class="meta">Source: authenticated OAuth rate-limit observation · '+esc(when(g.observedAt))+'</p><p class="small">Saved rate-limit windows, not cumulative API calls.</p>'+families.map(([key,label])=>{const b=g.buckets[key];return '<article class="task"><div class="row"><strong>'+esc(label)+'</strong>'+(b?badge(b,g.observedAt,b.resetAt):pill('warning','Unavailable'))+'</div>'+(b?'<div class="cf-metrics">'+stat(count(b.limit),'Observed window limit')+stat(count(b.used),'Observed window used')+stat(count(b.remaining),'Observed window remaining')+'</div><p class="small">Reset: '+esc(reset(b.resetAt))+(Number.isFinite(stamp(b.resetAt))&&stamp(b.resetAt)<=Date.now()?' · Window reset since observation.':'')+'</p>':'<p class="small">No verified counts for this resource family.</p>')+'</article>'}).join('')+usageDashboardLink('https://docs.github.com/en/rest/rate-limit/rate-limit','GitHub rate-limit reference'),'span12');
 }

 if(q?.source==='vidiq_credit_balance'&&q.period==='current_credit_balance'&&validTime(q.observedAt)&&['limited','unlimited'].includes(q.type)){
  out+=card('vidIQ · credit balance','<div class="row"><p class="meta">Source: vidIQ credit balance · '+esc(when(q.observedAt))+'</p>'+badge(q,q.observedAt,q.renewableResetsAt)+'</div><div class="cf-metrics">'+stat(q.type==='unlimited'?'Unlimited as reported':count(q.totalCredits),'Credits balance')+stat(count(q.renewableCredits),'Renewable credits')+stat(count(q.maxRenewableCredits),'Renewable credit limit')+stat(count(q.addOnCredits),'Add-on credits')+stat(count(q.maxAddOnCredits),'Add-on credit limit')+'</div><p class="small">Renewable reset: '+esc(reset(q.renewableResetsAt))+(Number.isFinite(stamp(q.renewableResetsAt))&&stamp(q.renewableResetsAt)<=Date.now()?' · Renewal passed since observation.':'')+' · Credits are not API request counts or billing plan inference.</p>'+usageDashboardLink('https://app.vidiq.com/','vidIQ dashboard'),'span12');
 }
 return out
}
function driveProviderQuota(){
 if(!monitorAccess()||!canPoll())return '';
 const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):NaN,validTime=v=>Number.isFinite(stamp(v))&&stamp(v)<=Date.now()+5000;
 const valid=(d,source)=>d?.source===source&&d.period==='point_in_time'&&validTime(d.observedAt)&&Array.isArray(d.accounts)&&d.accounts.length>0&&d.accounts.length<=20&&d.accounts.every(a=>a&&typeof a.id==='string'&&/^drive-(?:[1-9]|1[0-9]|20)$/.test(a.id)&&validTime(a.observedAt))&&new Set(d.accounts.map(a=>a.id)).size===d.accounts.length;
 const verified=infra?.driveProviderObservations,paired=valid(verified,'drive_storage_quota_verified'),historic=monitorAccess()&&infra?.providerObservations?.schema===1&&validTime(infra.providerObservations.observedAt)?infra.providerObservations.drive:null;
 const d=paired?verified:valid(historic,'drive_storage_quota')?historic:null;if(!d)return '';
 const email=a=>technicalWrite()&&paired&&a.stale===false&&a.status==='observed'&&Date.now()-stamp(a.observedAt)<6*3600000&&typeof a.email==='string'&&a.email.length<=254&&/^[A-Za-z0-9_%+-]+(?:[.][A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}$/.test(a.email)?a.email:'';
 const duplicates=new Set(),seen=new Set();for(const a of d.accounts){const e=email(a).toLowerCase();if(e&&seen.has(e))duplicates.add(e);seen.add(e)}
 const bytes=v=>observed(v)?bytesfmt(v):'Unavailable';
 return card('Google Drive · storage quota','<p class="meta">Source: '+(paired?'verified Drive account and storage-quota observation':'Drive storage-quota observation')+' · per account, point in time</p><p class="small">Reported storage usage is not API usage. '+(paired?'Account observations remain separate.':'Historical numeric observations; account identity unavailable.')+'</p>'+d.accounts.map(a=>{const e=email(a),old=a.stale===true||a.status==='stale'||Date.now()-stamp(a.observedAt)>=6*3600000,unavailable=a.status==='unavailable',label=e&&!duplicates.has(e.toLowerCase())?e:'Drive account '+a.id.slice(6);return '<article class="task"><div class="row"><strong>'+esc(label)+'</strong>'+monitorBadge(unavailable?'neutral':old?'warn':'neutral',unavailable?'Unavailable':old?'Last observation stale':'Observed')+'</div><p class="small">Observed '+esc(a.observedAt)+'</p><div class="cf-metrics">'+stat(bytes(a.limitBytes),'Storage limit')+stat(bytes(a.usageBytes),'Storage usage')+stat(bytes(a.usageInDriveBytes),'Usage in Drive')+stat(bytes(a.usageInDriveTrashBytes),'Usage in Drive trash')+'</div></article>'}).join('')+usageDashboardLink('https://console.cloud.google.com/apis/dashboard','Google Cloud API dashboard'),'span12');
}
function providerUsageDashboards(){
 // Fixed public provider URLs only. These are destinations, not connections
 // or proof of live usage. Never put account IDs, keys or emails in URLs.
 const rows=[['GitHub',[['https://github.com/settings/developers','GitHub developer settings'],['https://docs.github.com/en/rest/rate-limit/rate-limit','GitHub rate-limit reference']]],['Google APIs · Drive, Gmail, Sheets, Calendar, Docs, YouTube',[['https://console.cloud.google.com/apis/dashboard','Google Cloud API dashboard']]],['vidIQ MCP',[['https://app.vidiq.com/','vidIQ dashboard']]],['UptimeRobot',[['https://dashboard.uptimerobot.com/','UptimeRobot dashboard']]]];
 return card('Provider dashboards','<p class="meta">Provider figures have separate units and periods; do not combine them.</p>'+rows.map(([label,links])=>'<article class="task"><strong>'+esc(label)+'</strong><div class="source-links">'+links.map(([url,title])=>usageDashboardLink(url,title)).join('')+'</div></article>').join(''),'span12')
}
function apiMonitor(){
 if(!monitorAccess())return card('API Monitor','<p class="notice">Monitor access is not enabled for this Drive key. Ask someone with Full access to change your permissions.</p><button type="button" data-tab="dashboard">Back to workflow</button>','span12');
 const usage=infra?.composioUsage;
 const status=infraLoading?'Checking saved observations…':infraNotice||(infraReadAt?'View checked '+fmt(infraReadAt):'Waiting for saved observations');
 let out='<section class="runbar cf-head monitor-overview"><div><span class="section">AUTHENTICATED · API &amp; PROVIDER USAGE</span><h2>API Monitor</h2><p class="meta">Saved observations · not live metering.</p></div><div class="cf-actions"><button class="primary" id="refreshApiUsage" '+(infraLoading?'disabled aria-busy="true"':'')+'>'+(infraLoading?'Checking…':'Refresh saved observations')+'</button></div><p class="small" role="status" aria-live="polite">'+esc(status)+'</p></section>';
 if(infraError)out+=card('Refresh note','<p class="notice">'+esc(infraError)+' · Last confirmed observations retained if available.</p>','span12');
 const accounts=usage?.source==='dashboard_observation'&&typeof usage.observedAt==='string'&&Number.isFinite(Date.parse(usage.observedAt))&&Date.now()-Date.parse(usage.observedAt)>=-300000&&Array.isArray(usage.accounts)?usage.accounts:null;
 if(accounts!==null){
  const safe=accounts.length>0&&accounts.length<=20&&accounts.every(a=>a&&typeof a.id==='string'&&/^account-(?:[1-9]|1[0-9]|20)$/.test(a.id))&&new Set(accounts.map(a=>a.id)).size===accounts.length;
  if(safe){const ids=canPoll()&&monitorRole()==='full'&&Array.isArray(infra?.composioAccountIdentities)?infra.composioAccountIdentities:[];out+=card('Composio accounts','<p class="meta">'+esc(String(accounts.length))+' separately reported account observation(s). Totals are not combined.</p>','span12');for(const a of accounts){const match=ids.filter(i=>i?.id===a.id&&typeof i.email==='string'&&i.email.length<=254),email=match.length===1?match[0].email:'';out+=composioUsagePanel({...a,source:'dashboard_observation'},'Composio · Account '+a.id.slice(8)+(email?' · '+email:''))}}
  else out+=composioUsagePanel(null);
 }else out+=composioUsagePanel(null);
 return out+cloudflareApiUsage()+ownerProviderObservations()+driveProviderQuota()+gatewayCard()+providerUsageDashboards()+discordIdentityCard()
}
function hardwareProfile(){
 return card('Configured hardware profile','<div class="hardware-profile"><div><strong>RAM</strong><span>128 GB</span></div><div><strong>GPU</strong><span>NVIDIA RTX PRO 6000 Blackwell Workstation Edition</span></div><div><strong>VRAM</strong><span>96 GB GDDR7</span></div><div><strong>CPU</strong><span>Intel Xeon Platinum 8592+ · 64 cores / 128 threads</span></div><div><strong>VM disk</strong><span>12 TB</span></div></div>','span4')
}
function invocationOutcomeRows(rows){return Array.isArray(rows)&&rows.length?'<div class="monitor-outcomes">'+rows.map(x=>{const normalized=String(x.status||'').toLowerCase().replaceAll(' ','_'),tone=['ok','success','successful'].includes(normalized)?'up':['exception','exceeded_cpu','exceeded_memory','internal_error','script_error','error','failed','failure'].includes(normalized)?'down':'neutral';const measured=observed(x.requests);return '<article class="monitor-outcome"><span class="monitor-outcome-bar monitor-'+tone+'" aria-hidden="true"></span><div><strong>'+esc(x.status||'Unknown outcome')+'</strong><p class="small">'+esc(nfmt(x.errors))+' errors</p></div><span class="mono">'+esc(measured?nfmt(x.requests):'—')+'</span></article>'}).join('')+'</div>':'<div class="empty">No outcome breakdown returned.</div>'}
function cloudflare(){
 if(!monitorAccess())return card('Resource Monitor','<p class="notice">Monitor access is not enabled for this Drive key. Ask someone with Full access to change your permissions.</p><button type="button" data-tab="dashboard">Back to workflow</button>','span12');
 const s=infra;if(!s||s.status!=='ok')return card('Resource Monitor','<p class="meta">'+esc(infraError||s?.message||'Reading the private metrics snapshot…')+'</p>'+infraControls()+infraStatus(),'span12')+hardwareProfile();
 const w=s.workers||{},d=s.d1||{},l=s.limits||{},today=w.today||{},rolling=w.last24h||{},studio=w.studio||{},day=s.window?.todayUTC,days=d.days||[],dbToday=days.filter(x=>x.date===day),total=(key)=>dbToday.length&&dbToday.every(x=>observed(x[key]))?dbToday.reduce((sum,x)=>sum+x[key],0):null;
 const snapshotAge=Date.now()-Date.parse(s.checkedAt),rate=observed(rolling.requests)&&rolling.requests>0&&observed(rolling.errors)?(rolling.errors/rolling.requests*100).toFixed(2)+'%':'—';
 const state=Number.isFinite(snapshotAge)&&snapshotAge>=-60000&&snapshotAge<=45*60000?'ok':'warning';
 const measuredWindow=s.window?.start&&s.window?.end?esc(s.window.start)+' → '+esc(s.window.end):'Exact start/end not reported';
 let out='<section class="runbar cf-head monitor-overview"><div><span class="section">AUTHENTICATED · INFRASTRUCTURE TELEMETRY</span><h2>Resource Monitor</h2><p class="meta">Cloudflare account snapshot · verified '+esc(fmt(s.checkedAt))+' · source refresh approx. 30 min</p><p class="small">UTC observation window: '+measuredWindow+'</p></div><div class="cf-actions">'+monitorBadge(state==='ok'?'neutral':'warn',state==='ok'?'Snapshot current':'Snapshot stale or unverified')+infraControls()+'</div>'+infraStatus()+'</section>';
 if(infraError)out+=card('Refresh note','<p class="notice">'+esc(infraError)+' · Showing the last confirmed snapshot.</p>','span12');
 out+=card('Performance',performanceOverview(w,d,days,day,total),'span12');
 out+=card('API usage','<p class="meta">Provider usage and billing are in API Monitor.</p><button data-tab="api" type="button">Open API Monitor</button>','span12');
 out+=card('CPU execution · rolling 24 hours','<div class="cf-metrics">'+cpu24hMetrics(rolling,studio)+'</div><p class="small">CPU ms per invocation · p50 median / p99 99th percentile.</p>','span8')+hardwareProfile();
 out+=card('Workers · last 24 hours','<div class="cf-metrics">'+workers24hMetrics(rolling,studio,rate)+'</div><p class="small">Adaptive analytics. Studio is included in account totals.</p>','span12');
 out+=card('Studio invocation outcomes',invocationOutcomeRows(w.outcomes),'span12');
 out+=card('D1 database resources · UTC '+esc(day||'day not reported'),'<div class="cf-metrics">'+stat(bytesfmt(d.storageBytes),'Inventory storage')+stat(nfmt(d.count),'Databases')+stat(nfmt(total('readQueries')),'Read queries today')+stat(nfmt(total('writeQueries')),'Write queries today')+stat(nfmt(total('rowsRead')),'Rows read today')+stat(nfmt(total('rowsWritten')),'Rows written today')+'</div><p class="small">D1 inventory, not disk usage. UTC-day sums use reported databases; SQL percentiles remain per database.</p>','span12');
out+=card('Free-tier quota reference · UTC '+esc(day),'<div class="quota-grid">'+usageCard('Workers requests',today.requests,l.requestsDaily)+usageCard('Workers deployed',w.count,l.workers)+usageCard('D1 rows read',total('rowsRead'),l.d1ReadsDaily)+usageCard('D1 rows written',total('rowsWritten'),l.d1WritesDaily)+storageUsedCard(d.storageBytes)+usageCard('D1 databases',d.count,l.d1Databases)+usageCard('Cron triggers',(s.cron||[]).length,l.cronTriggers)+'</div><p class="small">'+esc(l.basis||'Billing plan and quota limits are not independently verified.')+' Daily quotas reset at 00:00 UTC. Usage is based on returned measurements, not an estimated bill.</p>','span12');
out+=card('Workers inventory',(w.items||[]).length?w.items.map(x=>'<div class="task"><div class="row"><strong>'+esc(x.name)+'</strong>'+monitorBadge('neutral',x.publicEndpoint===true?'Endpoint enabled':x.publicEndpoint===false?'Endpoint disabled':'Endpoint status unknown')+'</div><p class="meta">Deployed '+esc(fmt(x.deployedAt))+' · '+(x.observability?'Logs enabled':'Logs disabled')+' · '+(x.previewsEnabled?'Previews on':'Previews off')+'</p><p class="source">'+esc(x.url||'No assigned URL')+'</p></div>').join(''):'<div class="empty">No Worker resources returned.</div>','span6');
out+=card('D1 inventory',(d.items||[]).length?d.items.map(x=>'<div class="task"><div class="row"><strong>'+esc(x.name)+'</strong><span class="mono">'+esc(bytesfmt(x.storageBytes))+'</span></div><p class="meta">'+esc(x.region||'Region not reported')+' · '+esc(x.tables??'—')+' tables · created '+esc(fmt(x.createdAt))+'</p></div>').join(''):'<div class="empty">No D1 resources returned.</div>','span6');
out+=card('D1 query activity · up to 7 days',d1QueryActivity(days),'span12');
out+=card('Deployment history',(s.deployments||[]).length?s.deployments.map((x,i)=>'<div class="task"><div class="row"><strong>'+esc(x.message||'Deployment')+'</strong>'+monitorBadge('neutral',i===0?'Most recent':'Previous')+'</div><p class="meta">'+esc(fmt(x.at))+' · '+esc(x.source||'')+' · '+esc((x.versions||[]).map(v=>v.id+' ('+v.percent+'%)').join(', '))+'</p></div>').join(''):'<div class="empty">No deployment records.</div>','span8')+card('Automation and build status',(s.cron||[]).map(x=>'<div class="task"><strong>Worker Cron</strong><p class="mono">'+esc(x.schedule)+'</p><p class="small">Configured '+esc(fmt(x.createdAt))+'</p></div>').join('')+'<div class="task"><strong>Worker build limit</strong><p>'+esc(s.build?.has_reached_build_minutes_limit===true?'Limit reached':s.build?.has_reached_build_minutes_limit===false?'Not reached':'Unknown')+'</p><span class="small">Refresh: '+esc(fmt(s.build?.build_minutes_refresh_on))+'</span></div><div class="button-row"><a class="cf-link" href="https://dash.cloudflare.com/" target="_blank" rel="noopener noreferrer">Cloudflare dashboard</a><a class="cf-link" href="https://console.pidailey.workers.dev/">Studio home</a></div>','span4');
return out+card('Data sources','<div class="source-links"><a href="https://developers.cloudflare.com/workers/observability/metrics-and-analytics/" target="_blank" rel="noopener noreferrer">Workers telemetry</a><a href="https://developers.cloudflare.com/d1/observability/metrics-analytics/" target="_blank" rel="noopener noreferrer">D1 telemetry</a><a href="https://developers.cloudflare.com/workers/platform/limits/" target="_blank" rel="noopener noreferrer">Workers limits</a><a href="https://developers.cloudflare.com/d1/platform/pricing/" target="_blank" rel="noopener noreferrer">D1 quota reference</a></div><p class="small">Authenticated statistics only. No provider token sent to browser.</p>','span12')}
let accountSyncBusy=false;
function pendingAccountSync(){return (data?.requests||[]).find(r=>r.kind==='refresh'&&r.value==='accounts'&&r.status==='pending')}
async function requestAccountSync(){
 if(!technicalWrite())return refresh();
 if(accountSyncBusy||!canPoll()||pendingAccountSync())return;
 const epoch=telemetryEpoch,owns=()=>technicalWrite()&&epoch===telemetryEpoch;accountSyncBusy=true;if(tab==='users')render();
 try{const r=await fetch('/api/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({kind:'refresh',value:'accounts',profile:'workspace',confirmed:true})});const j=await r.json();if(!owns())return;if(!r.ok||!j.ok)throw Error(j.error||'Account sync request unavailable');toast(j.message||'Account sync queued for the next verified connector check.');await refresh()}
 catch(e){if(owns())toast(e.message)}
 finally{accountSyncBusy=false;if(owns()&&tab==='users')render()}
}
let monitorPermissions=null,monitorPermissionsLoading=false,monitorPermissionsError='',monitorPermissionBusy=false,monitorPermissionEpoch=0,monitorPermissionRosterKey=null,monitorPermissionAttemptAt=0;
const MONITOR_PERMISSION_RETRY_MS=120000;
const pendingMonitorModes=new Map(),monitorModes=['full','read_only','none'],monitorModeLabel=m=>m==='full'?'Full access':m==='read_only'?'Read-only':'None';
function monitorRosterKey(){return JSON.stringify([data?.roster?.accessState??null,data?.roster?.syncedAt??null])}
function monitorPermissionSnapshotCurrent(){return monitorPermissionRosterKey===monitorRosterKey()}
function currentMonitorPermissionRows(){return monitorPermissionSnapshotCurrent()?(monitorPermissions||[]):[]}
function clearMonitorPermissions(){monitorPermissionEpoch++;monitorPermissions=null;monitorPermissionsLoading=false;monitorPermissionBusy=false;monitorPermissionsError='';monitorPermissionRosterKey=null;monitorPermissionAttemptAt=0;pendingMonitorModes.clear()}
function monitorPermissionReadError(status,code){
 if(status===503&&code==='drive_roster_stale')return 'Drive-user roster is unverified. Request account sync in Users; permissions reload when verification succeeds.';
 return 'Monitor permissions unavailable ('+status+'). Refresh permissions to retry.'
}
async function refreshMonitorPermissions(force=false){
 if(!technicalRead()||tab!=='users'||!canPoll())return;
 // A new authoritative roster invalidates the cached roles, draft choices and
 // in-flight reads. It cannot grant a role; the server reads it again.
 const rosterKey=monitorRosterKey();
 if(monitorPermissionRosterKey!==rosterKey){clearMonitorPermissions();monitorPermissionRosterKey=rosterKey}
 if(monitorPermissionsLoading||(!force&&monitorPermissions!==null&&(!monitorPermissionsError||Date.now()-monitorPermissionAttemptAt<MONITOR_PERMISSION_RETRY_MS)))return;
 const epoch=monitorPermissionEpoch,owns=()=>epoch===monitorPermissionEpoch&&rosterKey===monitorRosterKey()&&technicalRead();monitorPermissionsLoading=true;monitorPermissionAttemptAt=Date.now();
 try{const r=await fetch('/api/monitor-permissions',{cache:'no-store'});if(!r.ok){let code=null;try{code=(await r.json())?.code}catch{}throw Error(monitorPermissionReadError(r.status,code))}const result=await r.json();if(!owns())return;
  if(!Array.isArray(result.permissions)||result.permissions.some(x=>!x||typeof x.profile!=='string'||!monitorModes.includes(x.mode)||typeof x.revision!=='string'||!/^[a-f0-9]{64}$/.test(x.revision))||new Set(result.permissions.map(x=>x.profile)).size!==result.permissions.length)throw Error('Invalid monitor permissions response');
  monitorPermissions=result.permissions;monitorPermissionsError='';
 }catch(e){if(owns()){monitorPermissions=[];pendingMonitorModes.clear();monitorPermissionsError=e.message;if(accessMode==='drive'){relayEpoch++;relay=null;relayAt=0;relayLoading=false;rotationStatus=null;rotationAt=0;relayError='Technical access unavailable.'}}}
 finally{if(owns()){monitorPermissionsLoading=false;if(tab==='users')render()}}
}
async function applyMonitorPermission(profileId){
 if(!technicalWrite()||tab!=='users'||!canPoll()||monitorPermissionBusy||monitorPermissionsLoading||!monitorPermissionSnapshotCurrent())return;
 const row=currentMonitorPermissionRows().find(x=>x.profile===profileId),mode=pendingMonitorModes.get(profileId);
 if(!row||!monitorModes.includes(mode)||mode===row.mode||!technicalAccounts().some(p=>p.id===profileId)||!confirm('Set '+technicalLabel(profileId)+' to '+monitorModeLabel(mode)+'?'))return;
 const epoch=monitorPermissionEpoch,rosterKey=monitorRosterKey(),owns=()=>epoch===monitorPermissionEpoch&&rosterKey===monitorRosterKey()&&technicalWrite();monitorPermissionBusy=true;
 try{const r=await securityPost('/api/monitor-permissions',{profile:profileId,mode,revision:row.revision,confirmed:true});if(!owns())return;if(!r.ok){if(r.status===409){toast('Permission changed elsewhere. Reloaded current value; review and Apply again.');await refreshMonitorPermissions(true);return}if([401,403,503].includes(r.status)){monitorPermissions=[];pendingMonitorModes.clear();monitorPermissionsError='Permission update unavailable ('+r.status+'). Refresh permissions after access is verified.'}throw Error('Permission update unavailable ('+r.status+')')}
  const result=await r.json();if(!owns())return;if(result.ok!==true||result.profile!==profileId||result.mode!==mode)throw Error('Permission update not confirmed');
  pendingMonitorModes.delete(profileId);toast('Technical access updated.');if(accessMode==='drive'&&profileId===data?.actorProfile){const self=data.actorProfile;consoleRouteEpoch++;clearPrivateDesk();data=null;profile=self;localStorage.setItem('pidailey-profile',self);clearConsoleView();await refresh();return}await refreshMonitorPermissions(true)
 }catch(e){if(owns())toast(e.message)}
 finally{if(owns()){monitorPermissionBusy=false;if(tab==='users')render()}}
}
function monitorPermissionControl(profileId){
 if(!technicalRead())return '';
 const current=monitorPermissionSnapshotCurrent(),row=currentMonitorPermissionRows().find(x=>x.profile===profileId);
 if(!row)return '<p class="small">Technical permission: '+(!current||monitorPermissionsLoading?'Checking…':'Not available until registration is verified.')+'</p>'+(technicalWrite()?'<select aria-label="Technical access for '+esc(technicalLabel(profileId))+'" disabled><option selected>Unverified</option>'+monitorModes.map(m=>'<option value="'+m+'">'+esc(monitorModeLabel(m))+'</option>').join('')+'</select>':'');
 const selected=pendingMonitorModes.get(profileId)||row.mode;
 if(!technicalWrite())return '<p class="small">Technical access: <strong>'+esc(monitorModeLabel(row.mode))+'</strong></p>';
 return '<p class="small">Technical access: <strong>'+esc(monitorModeLabel(row.mode))+'</strong></p><select aria-label="Technical access for '+esc(technicalLabel(profileId))+'" data-monitor-mode="'+esc(profileId)+'" '+(monitorPermissionBusy||monitorPermissionsLoading?'disabled':'')+'>'+monitorModes.map(m=>'<option value="'+m+'" '+(m===selected?'selected':'')+'>'+esc(monitorModeLabel(m))+'</option>').join('')+'</select><button type="button" data-monitor-apply="'+esc(profileId)+'" '+(monitorPermissionBusy||monitorPermissionsLoading||selected===row.mode?'disabled':'')+'>Apply</button>'
}
function users(){
 const p=data?.profiles?.find(x=>x.id===profile),files=data?.drive?.files||[],owner=technicalWrite(),roster=data?.roster||{},state=roster.accessState,pending=pendingAccountSync();
 const rosterLabel=state==='fresh'?'Roster verified':state==='paused'?'Drive access paused':'Roster unverified';
 const rosterTone=state==='fresh'?'ok':'warning';
 let control=owner?'<button id="requestAccountSync" '+(accountSyncBusy||pending||!canPoll()?'disabled':'')+'>'+(accountSyncBusy?'Queuing…':pending?'Account sync queued':'Request account sync')+'</button>':'<button data-kind="refresh" data-value="">Refresh saved view</button>';
 let description=owner?'Drive accounts verified every 30 minutes. Manage connections in Composio.':'Your connected account.';
 const signup=owner&&state==='paused'?'<p class="notice">'+(state==='paused'?'The last connection check is stale; Drive sign-in and access pause until the next verified sync, while master-key access remains available.':'')+'</p>':'';
 const status=owner&&pending?'<p class="notice" role="status">Account refresh requested '+esc(fmt(pending.created))+'; it will be processed by the next verified connector check.</p>':'';
 const last=owner&&!pending?(data?.requests||[]).find(r=>r.kind==='refresh'&&r.value==='accounts'):null;
 return card('Users','<p class="meta">'+esc(description)+'</p><div class="row">'+pill(rosterTone,rosterLabel)+'<span class="small">Roster checked '+esc(fmt(roster.syncedAt))+'</span>'+control+'</div>'+signup+status+(owner&&typeof monitorPermissionControl==='function'?'<div class="account-tools"><span class="small">Technical access · new accounts default to None</span><button type="button" id="refreshMonitorPermissions" '+(monitorPermissionsLoading?'disabled':'')+'>Refresh permissions</button><p class="small" role="status">'+esc(monitorPermissionsError)+'</p></div>':'')+(last?'<p class="small">Last account refresh: '+esc(last.status)+' · '+esc(fmt(last.updated||last.created))+'</p>':'')+'<div class="account-list">'+(data?.profiles||[]).map(x=>'<div class="account-row"><div class="row"><strong>'+esc(x.label)+'</strong>'+pill(x.id===profile?'ok':'pending',x.id===profile?'Selected':'Connected')+'</div><p class="source">'+esc(owner?(x.email||'Email not reported'):'')+'</p>'+(owner?'<p>'+pill(x.accessKeyRegistered===true?'ok':'warning',x.accessKeyRegistered===true?'Key registered':x.accessKeyRegistered===false?'Registration pending':'Registration unverified')+'</p>':'')+'<small>Inventory '+esc(fmt(x.updated))+'</small><div class="rule"></div>'+(owner&&typeof monitorPermissionControl==='function'?monitorPermissionControl(x.id):'')+'<button data-profile="'+esc(x.id)+'" '+(x.id===profile?'disabled':'')+'>Switch profile</button></div>').join('')+'</div>','span12','permissions')+card((p?.label||'Selected Drive')+' files','<p class="meta">Only workflow files visible to this connected account. A shared file can appear in both.</p>'+(files.length?'<div class="files">'+files.map(f=>'<div class="file"><strong>'+esc(f.name)+'</strong><div class="source">'+esc(fmt(f.modifiedTime))+'</div>'+link(f.webViewLink,'Open in Drive')+'</div>').join('')+'</div>':'<div class="empty">No files synced for this profile.</div>'),'span12')
}
// Owner-only saved draft and review compatibility logic, scoped by Drive profile;
// never stored alongside keys or written to the production workflow without review.
const STUDIO_NAMES={review:'Video review'};
const DEFAULT_FORMATS=['short','clip','video'];
function graphDependencies(run){
 if(!fixedWorkflow(run)||!Array.isArray(run?.view?.steps)||!run.view.steps.every(x=>Array.isArray(x.deps)))return {};
 const graph=Object.fromEntries(run.view.steps.map(x=>[x.id,[...x.deps]]));
 return validGraph(graph,run)?graph:{};
}
function acyclicGraph(graph,allowed){
 if(!graph||typeof graph!=='object'||Array.isArray(graph))return false;
 const ids=Object.keys(graph),seen=new Set(),stack=new Set();
 if(!ids.length||ids.length>24||!ids.every(x=>allowed(x)&&Array.isArray(graph[x])))return false;
 function visit(id){if(stack.has(id))return false;if(seen.has(id))return true;stack.add(id);if(!graph[id].every(d=>d!==id&&ids.includes(d)&&visit(d)))return false;stack.delete(id);seen.add(id);return true}
 return ids.every(visit);
}
const SHORT_V7_IDS=['01-reference','02-voiceover','03-production','04-upload'];
const SHORT_V7_AGENTS=['ChatGPT','Gemini','ChatGPT','Claude'];
function shortV7(run){return run?.version===7&&run?.format==='short'}
const FIXED_SHORT=Object.freeze(Object.fromEntries(SHORT_V7_IDS.map((id,i)=>[id,SHORT_V7_AGENTS[i]]))),FIXED_VIDEO_TOPIC=Object.freeze({'01-research':'Gemini','02-storyboard':'ChatGPT','03-voiceover':'Gemini','04-assembly':'ChatGPT','05-render':'ChatGPT','06-upload':'Claude'}),FIXED_CLIP=Object.freeze({'01-autoclip':'Muse','02-upload':'Claude'});
function fixedWorkflow(run){return shortV7(run)?FIXED_SHORT:run?.version===8&&run?.format==='video'?run.route==='topic'?FIXED_VIDEO_TOPIC:run.route==='reference'?FIXED_SHORT:null:run?.version===9&&run?.format==='clip'?FIXED_CLIP:null}
function validGraph(graph,run){const fixed=fixedWorkflow(run),ids=fixed&&Object.keys(fixed);return ids?Object.keys(graph).length===ids.length&&ids.every((id,i)=>Array.isArray(graph[id])&&graph[id].length===(i?1:0)&&(!i||graph[id][0]===ids[i-1])):false}
let drafts=new Map(),reviewFiles=new Map(),draftRefreshPending=false;
function blankDesk(){return {library:{versions:[],favorite:""},blueprint:null,templates:[],ideas:[],calendar:[],assets:[],script:[],storyboard:[],packaging:[],provider:[],notes:{},reviewFields:{},fields:{}}}
function desk(){if(!technicalWrite()||!data)return null;if(!drafts.has(profile))drafts.set(profile,blankDesk());return drafts.get(profile)}
function reviewKey(){const r=activeRun();return r?'run '+r.run+' · rev '+r.revision:'No active run'}
function allowedDraftUrl(v){if(!v)return true;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&u.href.length<=2000}catch{return false}}
const fieldsBySection={
 templates:[['name','Template name','text',1],['format','Format','select',1,DEFAULT_FORMATS],['brief','Production brief','textarea',1],['reference','Optional public YouTube URL','url',0]],
 ideas:[['title','Idea','text',1],['evidence','Evidence URL','url',0],['why','Why this could work / evidence','textarea',1],['hook','Hook potential (0–5, judgment)','number',1],['fit','Channel fit (0–5, judgment)','number',1],['confidence','Evidence strength (0–5, judgment)','number',1]],
 calendar:[['title','Planned content','text',1],['date','Target date (local)','date',1],['platform','Platform','select',1,['YouTube Shorts','YouTube','Instagram','TikTok']],['note','Scheduling note','textarea',0]],
 assets:[['name','Asset name','text',1],['kind','Type','select',1,['Original artwork','Background','Voice','Sound effect','Music','Template','Footage']],['source','Source or file URL (metadata only)','url',0],['rights','Ownership / license / use restrictions','textarea',1]],
 script:[['name','Variant label','text',1],['hook','Opening hook','textarea',1],['script','Script / beat notes','textarea',1],['clarity','Clarity (0–5, self-review)','number',1],['retention','Retention potential (0–5, self-review)','number',1]],
 storyboard:[['visual','Scene visual / original asset needs','textarea',1],['duration','Duration seconds (0.1–600)','duration',1],['audio','Narration, caption or audio cue','textarea',0]],
 packaging:[['title','Title option','text',1],['platform','Platform','select',1,['YouTube Shorts','YouTube','Instagram','TikTok']],['thumb','Thumbnail text / concept','textarea',1],['description','Caption or description','textarea',1]],
 provider:[['task','Task','text',1],['primary','Proposed provider','select',1,['ChatGPT','Gemini','Muse','Claude','vidIQ','Internal hardware','Other']],['fallback','Fallback plan','text',1],['cost','Cost assurance','select',1,['Unknown – hold','Verified free – review']],['note','Source / quota evidence','textarea',1]]
};
function normalizeDraft(section,f,historical=false){
 let out={};for(const [id,,type,required,opts] of fieldsBySection[section]){let v=String(f[id]??'').trim();if(required&&!v)return null;if(type==='url'&&!allowedDraftUrl(v))return null;if(type==='select'&&v&&!opts.includes(v)){if(historical&&section==='provider'&&id==='primary'&&v==='Google Colab')v='Other';else return null;}if(type==='number'||type==='duration'){if(!v&&required)return null;let n=Number(v);if(!Number.isFinite(n)||(type==='number'&&(!Number.isInteger(n)||n<0||n>5))||(type==='duration'&&(n<0.1||n>600)))return null;out[id]=n}else out[id]=v.slice(0,3000)}
 if(section==='templates'&&out.reference){try{const url=new URL(out.reference);const id=url.hostname==='youtu.be'?url.pathname.slice(1):['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname)?(url.pathname==='/watch'?url.searchParams.get('v'):url.pathname.startsWith('/shorts/')?url.pathname.split('/')[2]:null):null;if(!id||!/^[A-Za-z0-9_-]{11}$/.test(id))return null}catch{return null}}
 if(section==='ideas')out.score=out.hook+out.fit+out.confidence;if(section==='script')out.score=out.clarity+out.retention;
 return out;
}
const draftRevisions=new Map();let draftSaveBusy=false;
function persistedDesk(value){
 if(value==null)return blankDesk();
 if(typeof value!=='object'||Array.isArray(value))throw Error('Invalid saved draft.');
 const result=blankDesk();
 if(value.library){
  if(!Array.isArray(value.library.versions)||value.library.versions.length>60)throw Error('Invalid saved style library.');
  result.library=JSON.parse(JSON.stringify(value.library))
 }
 if(value.blueprint!==null&&value.blueprint!==undefined){if(!acyclicGraph(value.blueprint,id=>/^[0-9]{2}-[a-z0-9-]{1,40}$/.test(id)))throw Error('Invalid saved workflow proposal.');result.blueprint=JSON.parse(JSON.stringify(value.blueprint))}
 for(const section of Object.keys(fieldsBySection)){
  const rows=value[section]||[];if(!Array.isArray(rows)||rows.length>60)throw Error('Invalid draft collection: '+section);
  result[section]=rows.map(x=>{const clean=normalizeDraft(section,x||{},true);if(!clean)throw Error('Invalid draft item: '+section);return clean})
 }
 const notes=value.notes||{};if(typeof notes!=='object'||Array.isArray(notes)||Object.keys(notes).length>60)throw Error('Invalid review notes.');
 for(const [key,rows] of Object.entries(notes)){
  if(key.length>300||!(key==='No active run'||key.startsWith('run '))||!Array.isArray(rows)||rows.length>120)throw Error('Invalid review note collection.');
  result.notes[key]=rows.map(x=>{const time=x?.time,note=x?.note,severity=x?.severity;if(typeof time!=='number'||!Number.isFinite(time)||time<0||time>86400||typeof note!=='string'||!note.trim()||note.length>1200||!['note','issue','question'].includes(severity))throw Error('Invalid saved timecoded note.');return {time,severity,note}})
 }
 return result;
}
async function savedDesk(action){
 if(!technicalWrite()||!data||draftSaveBusy||!['load','save'].includes(action))return false;const account=profile,label=data?.profiles?.find(x=>x.id===account)?.label||'Workspace',model=desk();if(!model)return false;
 if(action==='load'&&!confirm('Load the private saved draft for '+label+'? This replaces local drafts for this profile, not workflow runs. Export any unsaved notes first.'))return false;
 if(action==='save'&&!confirm('Save the validated draft for '+label+' privately to Studio? No GitHub run, provider, approval, or publication will change.'))return false;
 const stillHere=()=>technicalWrite()&&!!data&&profile===account&&drafts.get(account)===model;
 draftSaveBusy=true;render();
 try{
  let revision=draftRevisions.get(account);
  if(action==='load'||revision===undefined){
   const response=await fetch('/api/planner-drafts?profile='+encodeURIComponent(account),{cache:'no-store'});if(!response.ok)throw Error('Private saved drafts unavailable ('+response.status+'). Local export remains available.');
   const saved=await response.json();if(!stillHere())return false;if(saved.profile!==account)throw Error('Saved profile mismatch.');
   if(!Number.isSafeInteger(saved.revision)||saved.revision<0)throw Error('Invalid saved draft revision.');
   revision=saved.revision;
   if(action==='load'){const loaded=persistedDesk(saved.drafts);drafts.set(account,loaded);draftRevisions.set(account,revision);toast('Private draft loaded · revision '+revision);return true}
   if(revision!==0)throw Error('A saved draft already exists. Export your local work, then load it before saving a replacement.');
  }
  const clean=persistedDesk(model),serialized=JSON.stringify(clean);
  if(new TextEncoder().encode(serialized).length>100000)throw Error('Draft too large for private save. Export JSON or reduce draft size first.');
  if(!stillHere())return false;
  const response=await fetch('/api/planner-drafts',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({profile:account,expectedRevision:revision,drafts:clean,confirmed:true})});
  if(response.status===409)throw Error('Saved draft changed elsewhere. Your local draft is unchanged; export it, then load latest.');
  if(!response.ok)throw Error('Private save unavailable ('+response.status+'). Local drafts kept.');
  const saved=await response.json();if(!stillHere())return false;if(saved.profile!==account)throw Error('Saved profile mismatch.');
  if(!Number.isSafeInteger(saved.revision)||saved.revision!==revision+1)throw Error('Saved revision not verified. Load before trying again.');
  draftRevisions.set(account,saved.revision);toast('Private draft saved · revision '+saved.revision);return true
 }catch(e){if(stillHere())toast(e.message);return false}
 finally{draftSaveBusy=false;if(technicalWrite()&&tab==='review')render()}
}

function downloadLocal(value,name){
 if(!technicalWrite()||!data)return;
 const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));let a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function reviewModel(){let model=desk();if(!model)return null;let key=reviewKey(),state=reviewFiles.get(profile+'|'+key);return {model,key,state,notes:model.notes[key]||[],fields:model.reviewFields[key]||{}}}
function review(){
 const m=reviewModel();if(!m){const r=activeRun(),links=(r?.artifacts||[]).filter(a=>/video|render|mp4/i.test(String(a.type||'')+' '+String(a.file||''))).map(a=>'<div class="task">'+esc(a.file||a.type||'Video')+' · '+pill(a.verified?'ok':'pending',a.verified?'Verified artifact':'Not verified')+'<br>'+link(a.location,'Open source file')+'</div>').join('');return card('Video review · read-only',links||'<div class="empty">No verified video artifacts available.</div>','span12')+qa()}
 const r=activeRun(),v=m.state,player=v?.url?'<video class="review-video" id="reviewPlayer" controls preload="metadata" playsinline src="'+esc(v.url)+'">'+(v.captionUrl?'<track kind="subtitles" label="Local captions" src="'+esc(v.captionUrl)+'" default>':'')+'</video>':'<div class="review-placeholder">Select an authorized local video to play here</div>';
 const links=(r?.artifacts||[]).filter(a=>/video|render|mp4/i.test(String(a.type||'')+' '+String(a.file||''))).map(a=>'<div class="task">'+esc(a.file||a.type||'Video')+' · '+pill(a.verified?'ok':'pending',a.verified?'Verified artifact':'Not verified')+'<br>'+link(a.location,'Open source file')+'</div>').join('');
 const qaData=data?.workspace?.qa?.[r?.run],markers=(qaData?.checks||[]).map(c=>'<div class="task"><div class="row"><strong>'+esc(c.name)+'</strong>'+pill(c.status||'pending')+'</div><p>'+esc(c.detail)+'</p></div>').join('');
 const notes=m.notes.map((x,i)=>'<div class="task"><div class="row"><button data-review-seek="'+x.time+'">'+esc(x.time.toFixed(1))+'s</button>'+pill(x.severity==='issue'?'warning':'pending',x.severity)+'<button data-review-remove="'+i+'">Remove</button></div><p class="draft-value">'+esc(x.note)+'</p></div>').join('');
 return card('Style library','<div id="styleLibrary"></div>','span12')+card('Video review · '+m.key,'<p class="meta">Local playback only. No external video transfer or publishing. Notes stay local until export; they are not QA approval.</p>'+player+'<label class="local-file">Choose local video<input id="reviewFile" type="file" accept="video/*"></label><label class="local-file">Optional local VTT captions<input id="reviewCaption" type="file" accept=".vtt,text/vtt" '+(!v?.url?'disabled':'')+'></label>'+links,'span8')+card('Actual QA snapshot',markers||'<div class="empty">No verified check details available for this run.</div>','span4')+card('Timecoded notes · local draft','<div class="draft-fields"><label for="reviewTime">Timestamp seconds</label><input id="reviewTime" type="number" step=".1" min="0" value="'+esc(m.fields.time??0)+'"><button id="useCurrentTime">Use player time</button><label for="reviewSeverity">Type</label><select id="reviewSeverity"><option '+(m.fields.severity==='note'?'selected':'')+'>note</option><option '+(m.fields.severity==='issue'?'selected':'')+'>issue</option><option '+(m.fields.severity==='question'?'selected':'')+'>question</option></select><label for="reviewNote">Feedback</label><textarea id="reviewNote" rows="3" maxlength="1200">'+esc(m.fields.note||'')+'</textarea><button class="primary" id="addReviewNote">Add note</button><button id="exportReview">Export review notes</button></div>'+(notes||'<div class="empty">No feedback recorded.</div>'),'span12');
}
async function loadReviewFile(file,caption=false){
 const m=reviewModel();if(!m||!file)return;const k=profile+'|'+m.key,old=reviewFiles.get(k)||{};
 if(caption){
  if(!old.url||file.size>1000000||!file.name.toLowerCase().endsWith('.vtt'))return toast('Choose a .vtt file below 1 MB after selecting a video.');
  const text=await file.text();if(!text.trimStart().startsWith('WEBVTT'))return toast('Not a valid WebVTT caption file.');
  if(!technicalWrite()||profile+'|'+reviewKey()!==k)return;
  if(old.captionUrl)URL.revokeObjectURL(old.captionUrl);old.captionUrl=URL.createObjectURL(new Blob([text],{type:'text/vtt'}));
 }else{
  if(!file.type.startsWith('video/')&&!/\\.(?:mp4|mov|m4v|webm)$/i.test(file.name))return toast('Please select a video file.');
  if(old.url)URL.revokeObjectURL(old.url);if(old.captionUrl)URL.revokeObjectURL(old.captionUrl);old.captionUrl=null;old.url=URL.createObjectURL(file);
 }
 reviewFiles.set(k,old);render();
}
function handleReview(button){
 const m=reviewModel();if(!m)return;
 if(button.id==='useCurrentTime'){const v=$('#reviewPlayer');if(v){$('#reviewTime').value=v.currentTime.toFixed(1);(m.model.reviewFields[m.key]||={}).time=$('#reviewTime').value}return}
 if(button.id==='exportReview')return downloadLocal({type:'pidailey-review-draft',run:m.key,notes:m.notes},'pidailey-private-review.json');
 if(button.id==='addReviewNote'){
  const time=Number($('#reviewTime').value),v=$('#reviewPlayer'),note=$('#reviewNote').value.trim(),severity=$('#reviewSeverity').value;
  if(!Number.isFinite(time)||time<0||time>86400||(v&&Number.isFinite(v.duration)&&time>v.duration)||!note||note.length>1200)return toast('Enter valid seconds and a note.');
  if(m.notes.length>=120)return toast('Review note limit reached. Export or remove some notes.');
  m.model.notes[m.key]=[...m.notes,{time,severity,note}].sort((a,b)=>a.time-b.time);m.model.reviewFields[m.key]={time,severity,note:''};render();return
 }
 if(button.dataset.reviewRemove!==undefined){const i=Number(button.dataset.reviewRemove);if(Number.isInteger(i)&&i>=0&&i<m.notes.length){m.notes.splice(i,1);render()}return}
 if(button.dataset.reviewSeek!==undefined){const v=$('#reviewPlayer'),time=Number(button.dataset.reviewSeek);if(v&&Number.isFinite(time)&&Number.isFinite(v.duration)&&time<=v.duration)v.currentTime=time;else toast('Choose the video before seeking.')}
}
const RELAY_POLL_MS=300000,RELAY_BUSY_MS=30000,RELAY_ERROR_MS=120000;
let relay=null,relayLoading=false,relayAt=0,relayAttemptAt=0,relayError='',rotationStatus=null,rotationAt=0,rotationError='',relayEpoch=0;
function maintenancePending(){return tab==='users'&&!!(rotationStatus?.jobs?.some(j=>['pending','processing'].includes(j.status))||rotationStatus?.accounts?.some(j=>['revoke_pending','generate_pending'].includes(j.status)))}
function maintenanceDelay(){return relayError||(tab==='users'&&rotationError)?RELAY_ERROR_MS:maintenancePending()?RELAY_BUSY_MS:RELAY_POLL_MS}
function maintenanceVisible(){return technicalRead()&&!!data&&canPoll()&&(tab==='users'||(tab==='recovery'&&technicalWrite()))}
function rotationCurrent(){return tab==='users'&&canPoll()&&!!rotationStatus&&!!rotationAt&&!rotationError&&!relayError&&Date.now()-rotationAt<=RELAY_POLL_MS}
function relevantOwnerMaintenance(opened=false){
 if(!maintenanceVisible()||relayLoading)return;
 const rotations=consolePanelVisible('rotations'),maintenance=consolePanelVisible('maintenance');
 if(!rotations&&!maintenance)return;
 const missingRotation=tab==='users'&&!rotationError&&!relayError&&(!rotationAt||Date.now()-rotationAt>RELAY_POLL_MS),unread=!relayAttemptAt||rotations&&missingRotation&&!rotationAt;
 if(!opened&&!unread&&!(rotations&&maintenancePending()))return;
 if(relayAttemptAt&&Date.now()-relayAttemptAt<maintenanceDelay()&&!(missingRotation&&(opened||unread)))return;
 return readOwnerMaintenance((opened||unread)&&missingRotation)
}
async function readOwnerMaintenance(force=false){
 if(!maintenanceVisible()||relayLoading||(!force&&relayAttemptAt&&Date.now()-relayAttemptAt<maintenanceDelay()))return;
 const epoch=relayEpoch,role=monitorRole(),mode=accessMode,owns=()=>epoch===relayEpoch&&mode===accessMode&&role===monitorRole()&&technicalRead()&&!!data;
 relayLoading=true;relayAttemptAt=Date.now();if(force)render();
 try{
  const r=await fetch('/api/reliability',{cache:'no-store'});if(!r.ok)throw Error('Saved security status unavailable ('+r.status+')');
  const x=await r.json();if(!owns())return;
  if(!x||!Array.isArray(x.sources)||(technicalWrite()&&!x.queue))throw Error('Incomplete saved technical status');
  relay=x;relayAt=Date.now();relayError='';
  if(tab==='users'&&maintenanceVisible()){
   try{
    const k=await fetch('/api/drive-key/rotations',{cache:'no-store'});if(!k.ok)throw Error('Rotation status unavailable ('+k.status+')');
    const jobData=await k.json();if(!owns())return;if(!Array.isArray(jobData?.jobs))throw Error('Incomplete rotation status');
    rotationStatus=jobData;rotationAt=Date.now();rotationError='';
   }catch(e){if(owns()){rotationError=e.message;if(accessMode==='drive'){rotationStatus=null;rotationAt=0;relay=null;relayAt=0;relayError='Technical access unavailable.';clearProviderTelemetry()}}}
  }
 }catch(e){if(owns()){relayError=e.message;if(accessMode==='drive'){relay=null;relayAt=0;rotationStatus=null;rotationAt=0}}}
 finally{if(epoch===relayEpoch){relayAttemptAt=Date.now();relayLoading=false;if(maintenanceVisible())render()}}
}
function maintenanceStatus(){
 return '<div class="row"><p class="meta" role="status" aria-live="polite">'+esc(relayLoading?'Checking saved status…':!canPoll()?'Refresh paused'+(relayAt?' · Last confirmed '+fmt(relayAt):''):relayAt?'Last confirmed '+fmt(relayAt):'Waiting for verified status')+'</p><button id="refreshOwnerMaintenance" '+(relayLoading||!canPoll()?'disabled':'')+' aria-busy="'+(relayLoading?'true':'false')+'">Check saved status</button></div>'+(relayError?'<p class="notice">'+esc(relayError)+(relayAt?' · Last confirmed snapshot shown.':'')+'</p>':'')
}
function checkpointControls(){
 if(!technicalWrite())return '';
 const x=relay;
 return card('Private recovery checkpoints',maintenanceStatus()+((x?.checkpoints||[]).length?x.checkpoints.map(c=>'<article class="task"><strong>'+esc(fmt(c.created))+'</strong><p class="meta">'+esc(c.runCount??'—')+' runs</p><button data-checkpoint="'+esc(c.id)+'">Export private checkpoint</button></article>').join(''):'<div class="empty">No confirmed recovery checkpoint metadata.</div>'),'span12','maintenance');
}
function sessionInfoCard(){
 if(!technicalRead())return '';
 const info=relayError?null:relay?.sessionInfo,stamp=t=>Number.isSafeInteger(t)&&t>0?fmt(t*1000):'Unknown';
 if(!info||!Array.isArray(info.sessions))return card('Device sessions','<p class="meta">Session metadata unavailable; older locations are not inferred.</p>','span12','maintenance');
 const items=info.sessions.map(s=>{const who=s.scope==='owner'?'Master-key session':technicalLabel(s.profile),location=s.location?[s.location.city,s.location.region,s.location.country].filter(Boolean).join(', '):'',title=[s.device,s.browser,s.os].filter(Boolean).join(' · ')||'Device not observed';return '<article class="task"><div class="row"><strong>'+esc(title)+'</strong>'+pill(s.current?'ok':'pending',s.current?'This device':'Active')+'</div><p class="meta">'+esc(who)+(s.id?' · <span class="mono">'+esc(s.id.slice(0,8))+'</span>':'')+'</p><div class="row"><span class="small">Login '+esc(stamp(s.loginAt))+'</span><span class="small">Last seen '+esc(stamp(s.lastSeen))+'</span><span class="small">Expires '+esc(stamp(s.expires))+'</span></div><p class="small">Approximate location: '+esc(location||'Unavailable')+'</p></article>'}).join('');
 return card('Device sessions','<p class="meta">'+esc(info.total??info.sessions.length)+' active sessions · Last checked '+esc(stamp(info.observedAt))+'</p><p class="small">Browser/OS/device are reported classifications. Approximate network location, not GPS; no IP stored or shown.</p>'+(Number(info.total)>info.sessions.length?'<p class="notice">Showing '+esc(info.sessions.length)+' of '+esc(info.total)+' active sessions.</p>':'')+(items||'<div class="empty">No active session metadata.</div>'),'span12','maintenance')
}
function technicalAccountsCard(){
 if(technicalWrite()||!technicalRead())return '';
 return card('Technical account administration','<p class="meta">'+esc(technicalWrite()?'Full technical access':'Read-only technical access')+' · Own Drive inventory remains isolated.</p><button id="refreshMonitorPermissions" '+(monitorPermissionsLoading?'disabled':'')+'>Refresh permissions</button><p class="small" role="status">'+esc(monitorPermissionsError)+'</p>'+(currentMonitorPermissionRows().map(x=>'<article class="task"><strong>'+esc(x.label||'Registered Drive account')+'</strong>'+monitorPermissionControl(x.profile)+'</article>').join('')||'<div class="empty">No verified account permissions yet.</div>'),'span12','permissions')
}
let portalAccounts=null,portalAccountsNext=null,portalAccountsError='',portalAccountsBusy=false,portalAccountsEpoch=0,portalPendingCount=null,portalAccountsCheckedAt=0,portalAccountCursor=null,portalAccountFilter='all';
const portalAccountSelections=new Map(),PORTAL_ACCOUNTS_REFRESH_MS=30000;
function portalAdminAccess(){return technicalWrite()&&typeof data!=='undefined'&&data?.can_admin_users===true}
function clearPortalAccounts(){portalAccountsEpoch++;portalAccounts=null;portalAccountsNext=null;portalAccountsError='';portalAccountsBusy=false;portalPendingCount=null;portalAccountsCheckedAt=0;portalAccountCursor=null;portalAccountFilter='all';portalAccountSelections.clear()}
function portalAccountChoice(row){const x=portalAccountSelections.get(row.id);return x?.revision===row.revision&&monitorModes.includes(x.mode)?x.mode:row.access}
function setPortalAccountChoice(id,mode){if(!portalAdminAccess()||tab!=='users'||!monitorModes.includes(mode))return;const row=(portalAccounts||[]).find(x=>x.id===id);if(!row||row.protected===true)return;if(mode===row.access)portalAccountSelections.delete(id);else portalAccountSelections.set(id,{revision:row.revision,mode})}
async function refreshPortalAccounts(after=portalAccountCursor,force=false){
 if(!portalAdminAccess()||tab!=='users'||!canPoll()||portalAccountsBusy||(!force&&Date.now()-portalAccountsCheckedAt<PORTAL_ACCOUNTS_REFRESH_MS))return;
 const epoch=portalAccountsEpoch,filter=portalAccountFilter,owns=()=>epoch===portalAccountsEpoch&&portalAdminAccess()&&tab==='users'&&filter===portalAccountFilter;
 const before=JSON.stringify([portalAccounts,portalAccountsNext,portalPendingCount,portalAccountCursor,portalAccountsError]);portalAccountsBusy=true;
 try{const r=await fetch('/api/workflow-portal/users?status='+filter+(after?'&after='+encodeURIComponent(after):''),{cache:'no-store'});if(!r.ok)throw Error(r.status===503?'Workflow portal is not configured yet.':'Portal account list unavailable ('+r.status+').');const j=await r.json();if(!owns())return;if(!Array.isArray(j.accounts)||j.accounts.length>50||j.accounts.some(a=>!a||!(/^[A-Za-z0-9_-]{22}$/).test(a.id)||typeof a.email!=='string'||!['pending','approved','revoked'].includes(a.status)||!monitorModes.includes(a.access)||(a.status!=='approved'&&a.access!=='none')||!Number.isSafeInteger(a.revision)||filter==='pending'&&a.status!=='pending')||!Number.isSafeInteger(j.pendingCount)||j.pendingCount<0||j.next!==null&&!(typeof j.next==='string'&&/^[A-Za-z0-9_-]{22}$/.test(j.next)))throw Error('Invalid portal account list');portalAccounts=j.accounts;portalAccountsNext=j.next;portalPendingCount=j.pendingCount;portalAccountCursor=after;portalAccountsError='';for(const row of portalAccounts){const x=portalAccountSelections.get(row.id);if(x&&x.revision!==row.revision)portalAccountSelections.delete(row.id)}}catch(e){if(owns()){portalAccounts=[];portalAccountsNext=null;portalPendingCount=null;portalAccountsError=e.message;portalAccountSelections.clear()}}finally{if(owns()){portalAccountsBusy=false;portalAccountsCheckedAt=Date.now();const changed=before!==JSON.stringify([portalAccounts,portalAccountsNext,portalPendingCount,portalAccountCursor,portalAccountsError]);if(force||changed||$('#refreshPortalAccounts')?.disabled)render()}}
}
async function changePortalAccess(id,action){
 if(!portalAdminAccess()||tab!=='users'||!canPoll()||portalAccountsBusy||!['approve','revoke','access'].includes(action))return;
 const row=(portalAccounts||[]).find(x=>x.id===id);if(!row||row.protected===true)return;
 const selected=action==='revoke'?'none':document.getElementById('portal-access-'+id)?.value;
 if(!monitorModes.includes(selected)||(action==='access'&&(row.status!=='approved'||selected===row.access))||(action==='approve'&&row.status!=='revoked')||(action==='revoke'&&row.status==='revoked'))return;
 const description=action==='approve'?'Restore '+row.email+' with '+monitorModeLabel(selected):action==='access'?'Set '+row.email+' to '+monitorModeLabel(selected):'Revoke workflow access for '+row.email;
 if(!confirm(description+'?'))return;
 const epoch=portalAccountsEpoch,owns=()=>portalAccountsEpoch===epoch&&portalAdminAccess()&&tab==='users';portalAccountsBusy=true;render();
 const body={id,revision:row.revision,action,confirmed:true,...(action!=='revoke'?{access:selected}:{})};
 try{const r=await securityPost('/api/workflow-portal/users',body);if(!owns())return;if(!r.ok){toast(r.status===409?'Account changed. Review again.':'Portal access change was not confirmed.');return}const j=await r.json();if(!owns()||j.ok!==true||j.status!==(action==='revoke'?'revoked':'approved')||j.access!==selected||j.revision!==row.revision+1)throw Error('Portal access change not confirmed');toast(j.awaiting_key===true?'Access updated; key preparation is still pending.':'Workflow portal access updated.')}catch(e){if(owns())toast(e.message)}finally{if(owns()){portalAccountsBusy=false;portalAccounts=null;portalAccountSelections.delete(id);await refreshPortalAccounts(null,true)}}
}
function portalApprovalCard(){
 if(!portalAdminAccess())return '';
 const rows=portalAccounts||[],onboarding=rows.filter(a=>a.status!=='revoked'&&(a.awaiting_key===true||a.awaiting_verification===true||a.status==='pending')).length,count=portalAccounts===null?'Accounts not loaded':onboarding+' onboarding on this page';
 return card('Accounts','<div class="account-tools"><span class="account-count" role="status">'+esc(count)+'</span><div class="account-actions"><button id="refreshPortalAccounts" '+(portalAccountsBusy?'disabled':'')+'>Refresh accounts</button>'+(portalAccountsNext?'<button id="nextPortalAccounts" '+(portalAccountsBusy?'disabled':'')+'>Next page</button>':'')+'</div></div>'+(portalAccountsError?'<p role="status" class="notice">'+esc(portalAccountsError)+'</p>':'')+'<div class="account-list">'+rows.map(a=>{const pending=a.status==='pending',revoked=a.status==='revoked',label=revoked?'Revoked':a.awaiting_key===true?'Preparing key':a.awaiting_verification===true?'Awaiting verification':pending?'Onboarding':'Active',statusNote=revoked?'':a.awaiting_key===true?'<p class="small">Awaiting key provisioning</p>':a.awaiting_verification===true?'<p class="small">Key ready · sign-in required</p>':pending?'<p class="small">Onboarding is not yet verified</p>':'',roleField=!pending?'<select id="portal-access-'+esc(a.id)+'" aria-label="Workflow access for '+esc(a.email)+'" '+(portalAccountsBusy?'disabled':'')+'>'+monitorModes.map(m=>'<option value="'+m+'" '+(portalAccountChoice(a)===m?'selected':'')+'>'+esc(monitorModeLabel(m))+'</option>').join('')+'</select><button type="button" data-portal-account="'+esc(a.id)+'" data-portal-action="'+(revoked?'approve':'access')+'" '+(portalAccountsBusy?'disabled':'')+'>'+(revoked?'Restore access':'Apply access')+'</button>':'',revokeField=!revoked?'<button type="button" data-portal-account="'+esc(a.id)+'" data-portal-action="revoke" '+(portalAccountsBusy?'disabled':'')+'>Revoke access</button>':'';return '<article class="account-row"><div class="row"><strong>'+esc(a.email)+'</strong>'+pill(label==='Active'?'ok':'pending',label)+'</div><p class="small">Workflow access: <strong>'+esc(monitorModeLabel(a.access))+'</strong></p>'+statusNote+(a.protected===true?'<p class="small">Workflow owner · protected</p>':'<div class="account-actions">'+roleField+revokeField+'</div>')+'</article>'}).join('')+(!rows.length&&!portalAccountsError?'<div class="empty">'+(portalAccountsBusy?'Loading…':portalAccounts===null?'Awaiting saved account list.':'No accounts on this page.')+'</div>':'')+'</div>','span12','portal')
}
function securityControls(){
 if(!technicalRead())return '';
 const sec=relay?.security||{};
 let out=technicalAccountsCard()+sessionInfoCard()+card('Authenticated sessions',maintenanceStatus()+'<p class="meta">Revocation signs out devices; it does not delete Drive keys, files, or workflow data.</p><div class="task"><strong>Master-key sessions</strong> · '+esc(sec.ownerSessions??'—')+(technicalWrite()?'<br><button data-revoke-scope="owner" '+(sec.ownerSessions===undefined?'disabled':'')+' >Revoke master-key sessions</button>':'')+'</div>'+((sec.driveSessions||[]).map(s=>'<div class="task"><strong>'+esc(technicalLabel(s.profile))+'</strong> · '+esc(s.count??'—')+(technicalWrite()?'<br><button data-revoke-scope="drive" data-revoke-profile="'+esc(s.profile)+'">Revoke profile sessions</button>':'')+'</div>').join('')),'span6','maintenance');
 out+=card('Drive key rotation · explicit authorized request','<p class="meta">Rotate the selected profile only. A verified replacement goes to its Drive; old key and sessions stop after completion. No key is displayed.</p><p class="small">'+esc(rotationAt?'Last confirmed rotation status '+fmt(rotationAt):'Rotation status not yet confirmed')+'</p>'+(rotationError?'<p class="notice">'+esc(rotationError)+' · Key replacement controls disabled until verified.</p>':rotationStatus&&!rotationCurrent()?'<p class="notice">Rotation status is stale; check saved telemetry before requesting replacement.</p>':'')+ (rotationStatus? technicalAccounts().map(p=>'<article class="task"><strong>'+esc(p.label||'Connected profile')+'</strong><br><span class="small">'+esc(p.status||'Connected')+'</span><br><button data-rotate-profile="'+esc(p.id)+'" '+(!technicalWrite()||!rotationCurrent()||!Array.isArray(rotationStatus.accounts)||p.accessKeyRegistered!==true||(rotationStatus.jobs||[]).some(q=>q.profile===p.id&&['pending','processing'].includes(q.status))||rotationStatus.accounts?.some(q=>q.profile===p.id&&q.status!=='registered')?'disabled':'')+'>Request key rotation</button></article>').join(''):'<div class="empty">Rotation service not yet verified.</div>')+(rotationStatus&&Array.isArray(rotationStatus.jobs)?rotationStatus.jobs.slice(0,10).map(q=>'<div class="task"><div class="row"><strong>'+esc(technicalLabel(q.profile))+'</strong>'+pill(q.status||'pending')+'</div><small>'+esc(fmt(q.updated||q.created))+'</small>'+(q.result?'<p class="small">'+esc(q.result)+'</p>':'')+'</div>').join(''):'') ,'span12','rotations');
 out+=card('Drive keys · revoke or generate','<p class="meta">Revoke disables the selected key and signs out its devices. The file goes to Drive trash. Generate becomes available after verified cleanup.</p>'+((rotationStatus?.accounts||[]).map(k=>{const p=technicalAccounts().find(x=>x.id===k.profile);if(!p)return '';const enabled=technicalWrite()&&rotationCurrent()&&!k.rotating&&Array.isArray(rotationStatus?.accounts);return '<article class="task"><div class="row"><strong>'+esc(p.label||'Connected profile')+'</strong>'+pill(k.status.replace(/_/g,' '))+'</div>'+(k.result?'<p class="small">'+esc(k.result)+'</p>':'')+'<div class="row"><button data-key-action="revoke" data-key-profile="'+esc(k.profile)+'" '+(enabled&&(k.status==='registered'||k.needsReconnect)?'':'disabled')+'>'+(k.needsReconnect?'Retry revoke':'Revoke Key')+'</button><button data-key-action="generate" data-key-profile="'+esc(k.profile)+'" '+(enabled&&k.status==='revoked'?'':'disabled')+'>Generate Key</button></div></article>'}).join('')||'<div class="empty">No verified key status.</div>'),'span12','rotations');
 if(technicalWrite())out+=card('Master key recovery','<p class="meta">Generate a new local master key; old master sessions are revoked. Drive keys stay unchanged.</p><button id="recoverMasterKey" '+(!canPoll()?'disabled':'')+'>Replace master key</button>','span12');
 return out;
}
async function recoverMasterKey(){
 if(!technicalWrite()||!canPoll()||stepUpBusy||!confirm('Replace the master key? All old master-key sessions will be revoked. Existing Drive keys remain unchanged.'))return;
 let key,currentKey,currentProof,newProof;
 const roleEpoch=telemetryEpoch,mode=accessMode,actor=data?.actorProfile,owns=()=>technicalWrite()&&canPoll()&&roleEpoch===telemetryEpoch&&mode===accessMode&&actor===data?.actorProfile;
 try{
  if(mode==='owner'){currentKey=await localProofDialog(true);if(!currentKey||!owns())return;const r=await fetch('/auth/challenge',{cache:'no-store'}),c=await r.json();if(!r.ok||!/^[a-f0-9]{64}$/.test(c?.salt||'')||!owns())throw Error('Master challenge unavailable.');currentProof=await deriveConsoleProof(currentKey,c.salt);currentKey=undefined}
  const newSalt=toHex(crypto.getRandomValues(new Uint8Array(32)));key=toBase64Url(crypto.getRandomValues(new Uint8Array(32)));newProof=await deriveConsoleProof(key,newSalt);if(!owns())return;
  const url=URL.createObjectURL(new Blob([key],{type:'application/octet-stream'})),a=document.createElement('a');a.href=url;a.download='master-key.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);key=undefined;
  if(!confirm('Confirm you saved the new master key privately. Its text is the new master sign-in key. Continue with replacement?')||!owns())return;
  const body=mode==='owner'?{confirmed:true,currentProof,newProof,newSalt}:{confirmed:true,newProof,newSalt},path=mode==='owner'?'/api/security/rotate-owner':'/api/security/recover-owner',r=await securityPost(path,body);
  const result=await r.json().catch(()=>null);if(!owns())return;if(!r.ok||result?.ok!==true)throw Error('Master-key replacement was not confirmed. Check access before retrying.');
  toast('Master key replaced. Old master-key sessions revoked.');if(mode==='owner'){discardDashboard('Sign in with the new master key.',true);location.replace('/')}else{await refresh();await readOwnerMaintenance(true)}
 }catch(e){toast(e.message)}finally{key=undefined;currentKey=undefined;currentProof=undefined;newProof=undefined}
}
async function handleOwnerMaintenance(b){
 if(!maintenanceVisible())return;
 if(b.id==='refreshOwnerMaintenance')return readOwnerMaintenance(true);if(b.id==='recoverMasterKey')return recoverMasterKey();
 if(!technicalWrite())return;
 const actionEpoch=telemetryEpoch,actorProfile=data?.actorProfile,owns=()=>technicalWrite()&&canPoll()&&actionEpoch===telemetryEpoch&&actorProfile===data?.actorProfile;
 try{
  if(b.dataset.checkpoint){if(!technicalWrite()||tab!=='recovery'||!relay?.checkpoints?.some(c=>c.id===b.dataset.checkpoint)||!confirm('Download this private workflow checkpoint to this device?'))return;const r=await fetch('/api/reliability/checkpoint?id='+encodeURIComponent(b.dataset.checkpoint),{cache:'no-store'});if(!r.ok)throw Error('Checkpoint unavailable');const snapshot=await r.json();if(owns())downloadLocal(snapshot,'pidailey-private-checkpoint.json');return}
  let url,body;
  if(b.dataset.keyAction){if(tab!=='users'||!rotationCurrent())return;const a=b.dataset.keyAction,k=rotationStatus?.accounts?.find(x=>x.profile===b.dataset.keyProfile),p=technicalAccounts().find(x=>x.id===k?.profile);if(!p||!k||k.rotating||!['revoke','generate'].includes(a))return;if(a==='revoke'&&k.status!=='registered'&&!k.needsReconnect||a==='generate'&&k.status!=='revoked')return;if(!confirm(a==='revoke'?'Revoke the Drive key for '+p.label+' now? All its sessions will stop, and the exact private key file will be moved to Drive trash.':'Generate a new private Drive key for '+p.label+' after verified cleanup?'))return;url='/api/drive-key/lifecycle';body={profile:k.profile,action:a,revision:k.revision,confirmed:true}}else if(b.dataset.rotateProfile){if(tab!=='users')return;const p=technicalAccounts().find(p=>p.id===b.dataset.rotateProfile);if(!p)return;if(p.accessKeyRegistered!==true){toast('Drive key registration has not been verified.');return}if(!rotationCurrent()||!Array.isArray(rotationStatus?.accounts)||!rotationStatus.accounts.some(k=>k.profile===p.id&&k.status==='registered'&&!k.rotating)){toast('Check saved rotation status before requesting replacement.');return}if(!confirm('Request replacement of the private Drive key for '+p.label+'? Existing key and sessions will be revoked once verified.'))return;url='/api/drive-key/rotate';body={profile:p.id,confirmed:true}}else if(b.dataset.revokeScope){if(tab!=='users')return;const scope=b.dataset.revokeScope;if(!['owner','drive'].includes(scope)||(scope==='owner'&&!technicalWrite())||(scope==='drive'&&!technicalAccounts().some(p=>p.id===b.dataset.revokeProfile))||!confirm(scope==='owner'?'Revoke all master-key sessions? Every master-key device must sign in again.':'Revoke all sessions for this Drive profile? Its key remains valid.'))return;url='/api/security/revoke';body={scope,confirmed:true};if(scope==='drive')body.profile=b.dataset.revokeProfile}
  else return;
  const r=await securityPost(url,body);if(!owns())return;if(!r.ok){const err=await r.json().catch(()=>({}));throw Error(err.nextAttempt?'Provider cooldown until '+fmt(err.nextAttempt):err.error||'Request not applied ('+r.status+')')}toast('Confirmed request accepted.');if(body.scope==='owner'&&accessMode==='owner'){await fetch('/auth/lock',{method:'POST'});location.replace('/');return}if(accessMode==='drive'&&body.profile===data?.actorProfile&&(body.scope==='drive'||body.action==='revoke')){discardDashboard('Your session is no longer authorized.',true);location.replace('/');return}relayAttemptAt=0;await readOwnerMaintenance(true)
 }catch(e){toast(e.message)}
}
function clearPrivateDesk(){if(typeof runLifecycle!=='undefined')runLifecycle.reset();if(typeof creatorRefreshPoll!=='undefined')creatorRefreshPoll.pause();creatorBadges.clear();const runPicker=$('#runSelect');if(runPicker){runPicker.open=false;runPicker.textContent='';runPicker.classList?.toggle('hidden',true);}if(typeof workflowPicker!=='undefined')workflowPicker.clear();if(typeof universalDesk!=='undefined')universalDesk.clear();dashboardETag=null;closeShellPopovers();resetConsoleSearch();clearAssignmentPlan();manualResults.clear();manualResultScope='';assignmentRunId='';assignmentSearch='';assignmentStatus='all';
 if(typeof cancelStepUp==='function')cancelStepUp();if(typeof clearPushConfig==='function')clearPushConfig();
 for(const f of reviewFiles.values()){if(f.url)URL.revokeObjectURL(f.url);if(f.captionUrl)URL.revokeObjectURL(f.captionUrl)}
 reviewFiles.clear();drafts.clear();draftRevisions.clear();relayEpoch++;relay=null;relayLoading=false;relayAt=0;relayAttemptAt=0;relayError='';rotationStatus=null;rotationAt=0;rotationError='';clearProviderTelemetry();if(typeof clearMonitorPermissions==='function')clearMonitorPermissions();if(typeof clearPortalAccounts==='function')clearPortalAccounts();
}
function draftUserEditing(){
 const focus=document.activeElement;
 return tab==='assignments'&&!!focus?.closest?.('#body input,#body select,#body button')||tab==='review'&&!!(focus?.closest?.('#body input,#body textarea,#body select')||($('#reviewPlayer')&&!$('#reviewPlayer').paused));
}

let sectionMotion=null;
function sectionMotionAllowed(){return !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches}
function sectionScrollBehavior(){return sectionMotionAllowed()?'smooth':'instant'}
function animateSectionChange(direction=1,panel=$('#body')){
 sectionMotion?.cancel?.();sectionMotion=null;
 if(!sectionMotionAllowed()||typeof panel?.animate!=='function')return;
 const distance=mobileSections()?12:24;
 sectionMotion=panel.animate([{opacity:.82,transform:'translateX('+direction*distance+'px)'},{opacity:1,transform:'translateX(0)'}],{duration:280,easing:'cubic-bezier(.22,.8,.24,1)'})
}
function sectionDirection(previous,next){
 if(next==='select')return -1;if(previous==='select')return 1;
 const tabs=Array.from($('#section-nav')?.querySelectorAll?.('[data-tab]')||[]).map(el=>el.dataset.tab);
 const before=tabs.indexOf(previous),after=tabs.indexOf(next);
 return before>=0&&after>=0&&after<before?-1:1
}
function mobileSections(){return window.matchMedia?.('(max-width: 760px)')?.matches===true}
function updateSectionGroups(){document.querySelectorAll('.nav-group').forEach(g=>{g.hidden=!Array.from(g.querySelectorAll('[data-tab]')).some(b=>!b.hidden)})}
// Freeze the actual document, not the drawer, while mobile navigation is open.
 // A fixed body with a saved scroll offset is needed on iOS Safari, where
 // overflow:hidden alone does not reliably stop viewport panning.
var sectionScrollLock,sectionTouchY;
function sectionCanScroll(target,delta){
 const nav=$(sectionScrollLock?.owner==='workflow'?'#workflow-select-options':'#section-nav');
 if(!nav||!target||!nav.contains?.(target)||!Number.isFinite(delta)||delta===0)return false;
 const top=Number(nav.scrollTop)||0,remaining=(Number(nav.scrollHeight)||0)-(Number(nav.clientHeight)||0)-top;
 return delta<0?top>1:remaining>1
}
function sectionStopWheel(e){if(!sectionScrollLock||e.ctrlKey)return;if(!sectionCanScroll(e.target,e.deltaY)&&e.cancelable!==false)e.preventDefault()}
function sectionTouchStart(e){sectionTouchY=e.touches?.length===1?e.touches[0].clientY:undefined}
function sectionStopTouch(e){
 if(!sectionScrollLock||e.touches?.length!==1){sectionTouchY=undefined;return}
 const y=e.touches[0].clientY,delta=Number.isFinite(sectionTouchY)?sectionTouchY-y:0;sectionTouchY=y;
 if(delta&&!sectionCanScroll(e.target,delta)&&e.cancelable!==false)e.preventDefault()
}
function sectionResetTouch(){sectionTouchY=undefined}
function setSectionScrollLock(on,owner='navigation'){
 if(typeof document==='undefined'||!document.body?.style?.setProperty||!document.documentElement?.style?.setProperty)return;
 const root=document.documentElement.style,body=document.body.style;
 if(on){
  if(sectionScrollLock)return;
  const x=Number(window.scrollX)||0,y=Number(window.scrollY)||0;
  const changes=[[root,'overflow','hidden'],[root,'overscroll-behavior','none'],[root,'scroll-behavior','auto'],[body,'position','fixed'],[body,'top',String(-y)+'px'],[body,'left',String(-x)+'px'],[body,'width','100%'],[body,'overflow','hidden'],[body,'overscroll-behavior','none']];
  const saved=changes.map(([style,key])=>[style,key,style.getPropertyValue(key),style.getPropertyPriority(key)]);
  sectionScrollLock={x,y,saved,owner};
  for(const [style,key,val] of changes)style.setProperty(key,val);
  document.addEventListener('wheel',sectionStopWheel,{passive:false,capture:true});
  document.addEventListener('touchstart',sectionTouchStart,{passive:true,capture:true});
  document.addEventListener('touchmove',sectionStopTouch,{passive:false,capture:true});
  document.addEventListener('touchend',sectionResetTouch,{passive:true,capture:true});
  document.addEventListener('touchcancel',sectionResetTouch,{passive:true,capture:true});
 }else if(sectionScrollLock?.owner===owner){
  const {x,y,saved}=sectionScrollLock;sectionScrollLock=undefined;sectionResetTouch();
  for(const [event,fn] of [['wheel',sectionStopWheel],['touchstart',sectionTouchStart],['touchmove',sectionStopTouch],['touchend',sectionResetTouch],['touchcancel',sectionResetTouch]])document.removeEventListener(event,fn,true);
  // Keep scroll-behavior:auto until the saved position is restored.
  const restore=([style,key,val,priority])=>{if(val)style.setProperty(key,val,priority);else style.removeProperty(key)};
  for(const entry of saved)if(entry[1]!=='scroll-behavior')restore(entry);
  window.scrollTo?.(x,y);
  for(const entry of saved)if(entry[1]==='scroll-behavior')restore(entry)
 }
}
function setSectionMenu(open,focusTarget=''){
 const sidebar=$('#section-sidebar'),trigger=$('#section-menu');if(!sidebar||!trigger){setSectionScrollLock(false);return false}
 const on=!!open&&mobileSections()&&appOpen&&!studioLocked;
 if(on&&typeof workflowPicker!=='undefined')workflowPicker.close(false);
 setSectionScrollLock(on);sidebar.dataset.menuOpen=on?'true':'false';trigger.setAttribute('aria-expanded',String(on));trigger.setAttribute('aria-label',on?'Close sections':'Open sections');
 const nav=$('#section-nav');if(nav)nav.inert=mobileSections()&&!on;sidebar.inert=mobileSections()&&!on;const main=$('#workflow-shell main');if(main)main.inert=on;const backdrop=$('#section-backdrop');if(backdrop)backdrop.hidden=!on;
 if(on&&focusTarget==='active'){const nav=$('#section-nav');const target=nav?.querySelector('[aria-current="page"]:not([hidden])')||nav?.querySelector('[data-tab]:not([hidden])');target?.focus?.({preventScroll:true});if(target?.getBoundingClientRect&&nav?.getBoundingClientRect){const item=target.getBoundingClientRect(),box=nav.getBoundingClientRect();if(item.top<box.top)nav.scrollTop-=box.top-item.top;else if(item.bottom>box.bottom)nav.scrollTop+=item.bottom-box.bottom}}
 else if(!on&&focusTarget==='toggle'&&mobileSections())trigger.focus?.({preventScroll:true});
 else if(!on&&focusTarget==='heading')$('#heading')?.focus?.();
 return on
}
function sectionMenuOpen(){return $('#section-sidebar')?.dataset.menuOpen==='true'}
const shellPopovers=['console-help','console-notifications','console-account','home-help','home-notifications','home-account'];
function closeShellPopovers(focus=false){
 for(const id of shellPopovers){const menu=$('#'+id+'-menu'),toggle=$('#'+id+'-toggle');if(menu&&!menu.hidden){menu.hidden=true;toggle?.setAttribute('aria-expanded','false');if(focus)toggle?.focus?.()}}
}
function toggleShellPopover(id){
 if(studioLocked)return;if(typeof workflowPicker!=='undefined')workflowPicker.close(false);const menu=$('#'+id+'-menu'),toggle=$('#'+id+'-toggle');if(!menu||!toggle)return;
 const open=menu.hidden;closeShellPopovers();if(open){if(sectionMenuOpen())setSectionMenu(false);menu.hidden=false;toggle.setAttribute('aria-expanded','true')}
}
function filterConsoleNavigation(){
 const nav=$('#section-nav'),search=$('#console-nav-search'),empty=$('#console-nav-no-results');if(!nav||!search)return;
 if(!data||!appOpen||studioLocked){if(empty)empty.hidden=true;return}
 const query=String(search.value||'').trim().toLowerCase();let count=0;
 for(const item of nav.querySelectorAll('[data-tab]')){const allowed=viewAllowed(item.dataset.tab);item.hidden=!allowed||!!query&&!String((item.closest?.('details')?.querySelector?.('summary')?.textContent||'')+' '+(item.textContent||'')).toLowerCase().includes(query);if(!item.hidden)count++}
 if(query)for(const folder of nav.querySelectorAll('details')){if([...folder.querySelectorAll('[data-tab]')].some(x=>!x.hidden))folder.open=true}if(empty)empty.hidden=count!==0;updateSectionGroups()
}
function resetConsoleSearch(){
 const nav=$('#console-nav-search');if(nav)nav.value='';filterConsoleNavigation()
}
function renderConsoleAccount(){
 const name=$('#console-account-name');if(name){const p=data?.profiles?.find(x=>x.id===profile);name.textContent=p?.label||'Private Console session'}
 // No unread source is available; never synthesize a badge from historical events.
 const badge=$('#console-notification-badge');if(badge){badge.textContent='';badge.hidden=true}
}


function videoRunPickerMarkup(runs,index,allowed){
 const selected=runs[index]||runs[0];if(!selected)return '';
 return '<summary><span>'+esc(selected.topic||selected.run)+'</span>'+consoleCreatorBadge(selected,'video',selected.run,allowed,'console-video-summary')+'</summary><div class="creator-run-options" role="group" aria-label="Video runs">'+runs.map((r,i)=>'<button type="button" class="creator-run-button" data-video-run-index="'+i+'" data-video-run-id="'+esc(r.run)+'" aria-pressed="'+(i===index)+'"><span>'+esc(r.topic||r.run)+'</span>'+consoleCreatorBadge(r,'video',r.run,allowed,'console-video-choice')+'</button>').join('')+'</div>';
}
function renderVideoRunPicker(runs){
 const box=$('#runSelect'),show=tab!=='select'&&!(typeof universalDesk!=='undefined'&&universalDesk.isTab(tab))&&runs.length;
 if(!show){box.open=false;box.textContent='';box.classList.toggle('hidden',true);return}
 const focus=document.activeElement,focused=focus?.dataset?.videoRunId,wasSummary=focus?.tagName==='SUMMARY'&&box.contains(focus);
 box.innerHTML=videoRunPickerMarkup(runs,runIndex,technicalRead());box.classList.toggle('hidden',false);
 if(box.open&&focused)Array.from(box.querySelectorAll('[data-video-run-id]')).find(b=>b.dataset.videoRunId===focused)?.focus({preventScroll:true});
 else if(wasSummary)box.querySelector('summary')?.focus({preventScroll:true});
}
function wireVideoRunPicker(box){
 box.addEventListener('click',e=>{const b=e.target.closest?.('[data-video-run-id]');if(!b||!box.contains(b)||!appOpen||!data||box.classList.contains('hidden'))return;const rows=data.workspace?.runs||[],i=Number(b.dataset.videoRunIndex);if(!Number.isInteger(i)||rows[i]?.run!==b.dataset.videoRunId)return;box.open=false;runIndex=i;selectedNode=null;render();box.querySelector('summary')?.focus({preventScroll:true})});
 box.addEventListener('keydown',e=>{if(e.key==='Escape'&&box.open){e.preventDefault();box.open=false;box.querySelector('summary')?.focus();return}if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;e.preventDefault();box.open=true;const buttons=Array.from(box.querySelectorAll('[data-video-run-id]')),at=buttons.indexOf(document.activeElement);const n=e.key==='Home'?0:e.key==='End'?buttons.length-1:e.key==='ArrowDown'?Math.min(buttons.length-1,at+1):Math.max(0,at<0?buttons.length-1:at-1);buttons[n]?.focus()});
 box.addEventListener('toggle',()=>creatorBadges.hydrate($('#workflow-shell')));
 document.addEventListener('click',e=>{if(box.open&&!box.contains(e.target))box.open=false});
 document.addEventListener('error',creatorBadges.error,true);
}
function render(opened=false){if(typeof runLifecycle!=='undefined')runLifecycle.sync();if(!data||!appOpen)return;if(typeof universalDesk!=='undefined'&&universalDesk.isTab(tab)&&!opened&&$('#body')?.querySelector('[data-universal-view]'))return;if(tab!=='api'||!technicalRead())clearApiEphemeral();const previousVideo=$('#reviewPlayer'),previousTime=previousVideo?.currentTime||0,previousUrl=previousVideo?.getAttribute('src');const w=data.workspace;$('#profiles').disabled=!technicalWrite();$('#profiles').innerHTML=(data.profiles||[]).length?data.profiles.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===profile?'selected':'')+'>'+esc(p.label)+'</option>').join(''):'<option value="workspace">No connected users</option>';renderVideoRunPicker(w?.runs||[]);const names={select:'Workflow',dashboard:'Pipeline',handoffs:'Handoffs',assignments:'Assignments',recovery:'Recovery',qa:'Quality',analytics:'Analytics',cloudflare:'Resource Monitor',api:'API Monitor',users:'Users',...STUDIO_NAMES};const universal=typeof universalDesk!=='undefined'&&universalDesk.isTab(tab)&&viewAllowed(tab);if(universal){universalDesk.enter(tab);const [,domain,view]=tab.split(':');names[tab]=pipelineNavigation[domain]?.find(v=>v.id===(view==='controls'?'live':view))?.label||'Pipeline'}if(tab!=='select'&&(!Object.hasOwn(names,tab)||!viewAllowed(tab)))tab='dashboard';$('#sync').hidden=tab==='select';$('#sync').textContent=isWorkflowView(tab)?workflowStamp(data):w?.syncedAt?'Updated '+fmt(w.syncedAt):'Awaiting first sync';$('#heading').textContent=names[tab];const eyebrow=$('#framework-heading');if(eyebrow){const scoped=universal||isWorkflowView(tab)||tab==='analytics';eyebrow.hidden=!scoped;eyebrow.textContent=scoped?(universal?(pipelineLabels[tab.split(':')[1]]||'Pipeline'):'Video')+' Framework':''}const hideSync=['cloudflare','api'].includes(tab);$('#refresh').hidden=hideSync||tab==='select';$('#refresh').textContent=technicalWrite()?'Sync now':'Refresh';const liveStrip=$('#workflow-shell .live-strip');if(liveStrip)liveStrip.hidden=universal||tab==='select';if(universal){$('#sync').textContent='Canonical GitHub pipeline';$('#runSelect').classList.add('hidden');$('#refresh').hidden=true}document.querySelectorAll('[data-tab]').forEach(el=>{el.classList.toggle('active',el.dataset.tab===tab);if(el.closest('.nav')){if(el.dataset.tab===tab){el.closest?.('details')?.setAttribute?.('open','');el.setAttribute('aria-current','page')}else el.removeAttribute('aria-current')}el.hidden=!viewAllowed(el.dataset.tab)});updateSectionGroups();filterConsoleNavigation();renderConsoleAccount();const shellHeading=$('#console-workspace-heading');if(shellHeading)shellHeading.hidden=tab==='select';if(typeof workflowPicker!=='undefined')workflowPicker.sync();$('#body').innerHTML=tab==='select'?(typeof workflowPicker!=='undefined'?workflowPicker.startMarkup():''):universal?'<div class="universal-view span12 grid" data-universal-view>'+universalDesk.render()+'</div>':(isWorkflowView(tab)?workflowNotice(data):'')+({dashboard:current,handoffs,assignments,recovery,qa,analytics,cloudflare,api:apiMonitor,users,review}[tab]||current)();creatorBadges.hydrate($('#workflow-shell'));if(tab==='select'&&opened)$('#console-workflow-start-title')?.focus?.({preventScroll:true});if(technicalWrite()&&tab==='review'&&$('#styleLibrary'))mountStyles($('#styleLibrary'),previewCatalog,desk().library,{runs:data.workspace?.runs||[],save:()=>savedDesk('save'),reload:()=>savedDesk('load')});if(technicalRead()&&tab==='users')$('#body').insertAdjacentHTML('beforeend',securityControls());if(tab==='users'&&typeof portalApprovalCard==='function'&&portalAdminAccess())$('#body').insertAdjacentHTML('afterbegin',portalApprovalCard());if(technicalWrite()&&tab==='recovery')$('#body').insertAdjacentHTML('beforeend',checkpointControls());if(monitorNativeAccess()&&tab==='cloudflare')$('#body').insertAdjacentHTML('beforeend',nativeStatusCard());const vid=$('#reviewPlayer');if(vid&&previousTime>0&&vid.getAttribute('src')===previousUrl){vid.addEventListener('loadedmetadata',()=>{try{vid.currentTime=Math.min(previousTime,vid.duration)}catch{}},{once:true})}if(!technicalWrite())document.querySelectorAll('#body [data-kind]:not([data-kind=refresh]),#body #enableNotifications,#body #testNotifications,#body #disableNotifications').forEach(el=>el.disabled=true);if(tab==='dashboard')requestAnimationFrame(drawGraph);if(tab==='assignments')refreshAssignmentPlan();else if(planKey)clearAssignmentPlan();if(opened&&canPoll()){
 if(['cloudflare','api'].includes(tab)&&consolePanelVisible('infra'))refreshInfra(false,infraDirty);if(tab==='api'&&consolePanelVisible('gateway'))ensureGatewayStatus();if(tab==='handoffs'&&technicalWrite())ensurePushConfig();if(tab==='users'&&technicalRead()&&consolePanelVisible('permissions'))refreshMonitorPermissions();if(tab==='users'&&typeof refreshPortalAccounts==='function'&&portalAdminAccess()&&consolePanelVisible('portal'))refreshPortalAccounts();relevantNative(true);relevantOwnerMaintenance(true)
 }}
// Only actual dynamic work is eligible after a fresh authorized dashboard
// read. No independent endpoint timers for static panels or assignments.
function refreshVisiblePending(){if(!canPoll()||!data)return;
 if(['cloudflare','api'].includes(tab)&&(!lastInfraPoll||infraDirty)&&consolePanelVisible('infra'))refreshInfra(false,infraDirty);
 if(tab==='api'&&consolePanelVisible('gateway'))ensureGatewayStatus();
 relevantNative();
 if(tab==='users'&&technicalRead()&&!monitorPermissionSnapshotCurrent()&&consolePanelVisible('permissions'))refreshMonitorPermissions();
 if(tab==='users'&&portalAdminAccess()&&(portalAccounts===null||!portalAccountsCheckedAt||portalAccounts.some(a=>a.status!=='revoked'&&(a.awaiting_key===true||a.awaiting_verification===true||a.status==='pending')))&&consolePanelVisible('portal'))refreshPortalAccounts();
 relevantOwnerMaintenance()
}
function navigateConsoleTab(name,focus=false,persist=true){
 if(!viewAllowed(name))return false;
 const previousTab=tab;if(typeof universalDesk!=='undefined'&&universalDesk.isTab(previousTab)&&!universalDesk.isTab(name))universalDesk.clear();if(tab==='users'&&name!=='users'){clearMonitorPermissions();clearPortalAccounts()}if(tab==='api'&&name!=='api')clearApiEphemeral();tab=name;const closeMobile=sectionMenuOpen();
 if(typeof workflowPicker!=='undefined')workflowPicker.close(false);closeShellPopovers();resetConsoleSearch();render(previousTab!==tab);if(previousTab!==tab)animateSectionChange(sectionDirection(previousTab,tab));if(closeMobile)setSectionMenu(false,'heading');else if(focus)$('#heading')?.focus?.({preventScroll:true});
 if(persist&&typeof history!=='undefined'&&typeof consoleWorkflowViewUrl!=='undefined')history.replaceState?.(null,'',consoleWorkflowViewUrl(tab));nextPoll=lastPoll+pollDelay();if(canPoll()&&Date.now()>=nextPoll)refresh(true);return true
}
document.addEventListener('click',e=>{let b=e.target.closest?.('button');if(!b||b.disabled)return;if(b.dataset.consoleWorkflowChoice&&typeof workflowPicker!=='undefined'){workflowPicker.pick(b.dataset.consoleWorkflowChoice,b.dataset.workflowRevision);return}if(b.dataset.runLifecycleAction&&typeof runLifecycle!=='undefined'){openNativeRunLifecycle(b);return}if(b.dataset.universalAction&&typeof universalDesk!=='undefined'){void universalDesk.click(b);return}if(b.id==='refreshPortalAccounts'){refreshPortalAccounts(portalAccountCursor,true);return}if(b.id==='nextPortalAccounts'){if(portalAccountsNext)refreshPortalAccounts(portalAccountsNext,true);return}if(b.dataset.portalAction){changePortalAccess(b.dataset.portalAccount,b.dataset.portalAction);return}if(b.id==='verifyDiscordBot'){verifyDiscordBot();return}if(b.dataset.discordAction){discordNotificationAction(b.dataset.discordAction);return}if(b.dataset.gatewayAction==='apply'){gatewayAction('apply');return}if(b.dataset.tab&&!navigateConsoleTab(b.dataset.tab))return;if(technicalRead()){if(b.id==='refreshMonitorPermissions'){refreshMonitorPermissions(true);return}if(b.dataset.monitorApply){applyMonitorPermission(b.dataset.monitorApply);return}if(b.id==='refreshOwnerMaintenance'||b.id==='recoverMasterKey'||b.dataset.revokeScope||b.dataset.rotateProfile||b.dataset.keyAction||b.dataset.checkpoint){handleOwnerMaintenance(b);return}}if(technicalWrite()){if(b.id==='useCurrentTime'||b.id==='exportReview'||b.id==='addReviewNote'||b.dataset.reviewRemove!==undefined||b.dataset.reviewSeek!==undefined){handleReview(b);return}}if(b.dataset.node){selectedNode=b.dataset.node;render();if(window.innerWidth<=1100)requestAnimationFrame(()=>document.querySelector('.inspector')?.scrollIntoView({block:'start',behavior:sectionScrollBehavior()}))}if(b.id==='backGraph')document.querySelector('.canvas')?.scrollIntoView({block:'start',behavior:sectionScrollBehavior()});if(b.dataset.flow){flowMode=b.dataset.flow;localStorage.setItem('pidailey-flow-mode',flowMode);render()}if(b.dataset.profile)switchProfile(b.dataset.profile);if(b.id==='enableNotifications')enablePush();if(b.id==='testNotifications')testPush();if(b.id==='disableNotifications')disablePush();if(b.id==='requestAccountSync'){requestAccountSync();return}if(b.dataset.kind)request(b.dataset.kind,b.dataset.value||'');if(b.id==='refresh'){runLifecycle.invalidate();if(technicalWrite())sourceSync(isWorkflowView(tab)?'github':'all');else refresh();}if(b.id==='refreshCloudflare'&&monitorRole()==='full'&&tab==='cloudflare')sourceSync('cloudflare');if(b.id==='refreshSavedMonitor'&&monitorAccess()&&tab==='cloudflare')refreshInfra(true);if(b.id==='refreshApiUsage'&&monitorAccess()&&tab==='api')refreshInfra(true);if(b.id==='createAssignmentDraft'){createDraftPlan();return}if(b.id==='refreshAssignmentPlan'){manualRefreshAssignmentPlan();return}if(b.dataset.openManual){openManualAssignment(b.dataset.openManual);return}if(b.id==='cancelManualAssignment'){closeManualAssignment();return}if(b.id==='commitManualAssignments'){commitManualAssignments();return}if(b.id==='discardManualDraft'){discardManualDraft();return}if(b.dataset.savePlan){savePlanChoice(b.dataset.savePlan,b.dataset.planStamp);return}});
$('#profiles').addEventListener('change',e=>switchProfile(e.target.value));wireVideoRunPicker($('#runSelect'));document.addEventListener('change',e=>{if(e.target.dataset.universalAgent&&typeof universalDesk!=='undefined'){void universalDesk.change(e);return}if(e.target.id?.startsWith('portal-access-')){setPortalAccountChoice(e.target.id.slice(14),e.target.value);return}if(e.target.id==='gatewayProvider'){setGatewayPreference(e.target.value);return}if(technicalWrite()&&tab==='api'&&(e.target.dataset.discordCategory||['discord-notice-enabled','discord-notice-details'].includes(e.target.id))){if(e.target.id==='discord-notice-enabled')discordDraftEnabled=!!e.target.checked;else if(e.target.id==='discord-notice-details')discordDraftDetails=!!e.target.checked;else if(Object.hasOwn(discordCategoryLabels,e.target.dataset.discordCategory)){const k=e.target.dataset.discordCategory;discordDraftCategories=e.target.checked?[...new Set([...discordDraftCategories,k])]:discordDraftCategories.filter(x=>x!==k)}render();return}if(technicalWrite()&&e.target.dataset.monitorMode&&monitorModes.includes(e.target.value)&&monitorPermissions?.some(x=>x.profile===e.target.dataset.monitorMode)){pendingMonitorModes.set(e.target.dataset.monitorMode,e.target.value);render();return}if(technicalWrite()&&(e.target.id==='reviewFile'||e.target.id==='reviewCaption')){loadReviewFile(e.target.files?.[0],e.target.id==='reviewCaption');return}if(tab==='assignments'&&e.target.id==='assignRun'){assignmentRunId=e.target.value;clearAssignmentPlan();render()}if(tab==='assignments'&&e.target.id==='assignmentStatus'){assignmentStatus=e.target.value;render();return}if(tab==='assignments'&&e.target.dataset.manualAgent){changeManualChoice(e.target.dataset.manualAgent,e.target.value,e.target.dataset.manualStamp);return}if(tab==='assignments'&&e.target.dataset.planAgent){changePlanChoice(e.target.dataset.planAgent,e.target.value,e.target.dataset.planStamp)}});document.addEventListener('input',e=>{if(tab==='analytics'&&e.target.id==='videoMetricsSearch'){const query=String(e.target.value||'').slice(0,160).toLowerCase(),rows=[...document.querySelectorAll('#body [data-video-row]')];let count=0;for(const row of rows){row.hidden=!row.dataset.videoSearch.includes(query);if(!row.hidden)count++}const empty=$('#videoMetricsEmpty');if(empty)empty.hidden=count>0;return}if(tab==='assignments'&&e.target.id==='assignmentSearch'){assignmentSearch=String(e.target.value||'').slice(0,160);document.querySelectorAll('#body [data-assignment-row]').forEach(el=>el.hidden=(assignmentStatus!=='all'&&el.dataset.assignmentStatus!==assignmentStatus)||!el.dataset.assignmentSearch.includes(assignmentSearch.toLowerCase()));return}if(technicalWrite()&&['reviewTime','reviewSeverity','reviewNote'].includes(e.target.id)){const m=reviewModel();if(m)(m.model.reviewFields[m.key]||={})[e.target.id.replace('review','').toLowerCase()]=e.target.value;return}});document.addEventListener('focusout',()=>{if(draftRefreshPending)setTimeout(()=>{if(!draftUserEditing()){draftRefreshPending=false;render()}},0)});function resumeVisible(){pauseInfraIdentity();if(!canPoll())return;refresh()}

function consoleWantsApp(){const q=new URLSearchParams(location.search);return q.get('app')==='pidailey'||['cloudflare','api','reliability','planner','planning'].includes(q.get('view'))||location.pathname==='/stats'}
const resolveConsoleWorkflowView = (${resolveConsoleWorkflowView.toString()});
const consoleWorkflowViewUrl = (${consoleWorkflowViewUrl.toString()});
const consoleWorkflowChoices = (${consoleWorkflowChoices.toString()});
function clearConsoleView(){
 if(typeof creatorRefreshPoll!=='undefined')creatorRefreshPoll.pause();
 if(typeof workflowPicker!=='undefined')workflowPicker.clear();
 if(typeof universalDesk!=='undefined')universalDesk.clear();
 if(typeof setSectionMenu==='function')setSectionMenu(false);closeShellPopovers();resetConsoleSearch();clearAssignmentPlan();
 const video=$('#reviewPlayer');if(video)video.pause();
 // Keep local draft maps and chosen media in memory, but remove every
 // rendered private snapshot and reject any late provider reads while away.
 dashboardETag=null;data=null;lastPoll=0;nextPoll=0;pollError=false;relayEpoch++;relay=null;relayLoading=false;relayAt=0;relayAttemptAt=0;relayError='';rotationStatus=null;rotationAt=0;rotationError='';clearProviderTelemetry();if(typeof clearMonitorPermissions==='function')clearMonitorPermissions();if(typeof clearPortalAccounts==='function')clearPortalAccounts();
 $('#profiles').textContent='';$('#runSelect').textContent='';$('#runSelect').classList.add('hidden');$('#body').innerHTML='<section class="card span12"><h2>Connecting to Pidailey Workflow</h2><p>Checking your current authorized workspace…</p></section>';
 $('#heading').textContent='Pidailey Workflow';const eyebrow=$('#framework-heading');if(eyebrow){eyebrow.hidden=true;eyebrow.textContent=''}$('#sync').textContent='Checking workspace access…';
}
function showConsoleRoute(open,writeHistory=false){
 if(studioLocked)return;
 const home=$('#console-home'),shell=$('#workflow-shell');if(!home||!shell)return;
 const changed=appOpen!==open||shell.hidden===open;
 if(changed){consoleRouteEpoch++;appOpen=open;clearConsoleView();if(typeof setSectionMenu==='function')setSectionMenu(false)}
 home.hidden=open;shell.hidden=!open;if(changed&&typeof animateSectionChange==='function')animateSectionChange(open?1:-1,open?$('#body'):$('.console-content'));document.title=open?'Pidailey Workflow | Subhajit’s Console':'Subhajit’s Console';
 if(writeHistory){history.pushState(null,'',open?'/?app=pidailey':'/')}
 if(open){const previous=tab,route=resolveConsoleWorkflowView(location.pathname,location.search,typeof workflowTabs!=='undefined'?workflowTabs:['dashboard','handoffs','assignments','recovery','qa','review'],typeof pipelineNavigation!=='undefined'?pipelineNavigation:{});tab=route.tab;if(route.normalize)history.replaceState?.(null,'',consoleWorkflowViewUrl(tab));
  if(previous!==tab&&!changed&&data&&typeof render==='function'){if(typeof workflowPicker!=='undefined')workflowPicker.close(false);if(typeof universalDesk!=='undefined'&&universalDesk.isTab(previous)&&!universalDesk.isTab(tab))universalDesk.clear();if(previous==='users'&&typeof clearMonitorPermissions==='function'){clearMonitorPermissions();clearPortalAccounts()}if(previous==='api'&&typeof clearApiEphemeral==='function')clearApiEphemeral();render(true);if(typeof animateSectionChange==='function')animateSectionChange(sectionDirection(previous,tab))}
  resumeVisible();if(writeHistory)$('#heading').focus?.()}else if(writeHistory)$('#open-pidailey').focus?.();
}
$('#open-pidailey')?.addEventListener('click',()=>showConsoleRoute(true,true));$('#back-console')?.addEventListener('click',()=>showConsoleRoute(false,true));
$('#section-menu')?.addEventListener('click',()=>{closeShellPopovers();setSectionMenu(!sectionMenuOpen(),sectionMenuOpen()?'toggle':'active')});
$('#section-close')?.addEventListener('click',()=>setSectionMenu(false,'toggle'));
$('#section-backdrop')?.addEventListener('click',()=>setSectionMenu(false,'toggle'));
$('#console-nav-search')?.addEventListener('input',filterConsoleNavigation);
for(const id of shellPopovers)$('#'+id+'-toggle')?.addEventListener('click',()=>toggleShellPopover(id));
document.addEventListener('keydown',e=>{
 if(typeof workflowPicker!=='undefined'&&workflowPicker.key(e))return;
 if(e.key==='Escape'){if(shellPopovers.some(id=>$('#'+id+'-menu')&&!$('#'+id+'-menu').hidden)){e.preventDefault();closeShellPopovers(true);return}if(sectionMenuOpen()){e.preventDefault();setSectionMenu(false,'toggle')}}
 if(e.key==='Tab'&&sectionMenuOpen()){const sidebar=$('#section-sidebar'),items=Array.from(sidebar?.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),summary')||[]).filter(el=>!el.closest?.('[hidden]')&&(!el.getClientRects||el.getClientRects().length));const first=items[0],last=items.at(-1);if(first&&e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(last&&!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}
 if(e.key?.toLowerCase()==='k'&&(e.metaKey||e.ctrlKey)&&!studioLocked&&appOpen){e.preventDefault();closeShellPopovers();if(mobileSections())setSectionMenu(true);$('#console-nav-search')?.focus?.()}
});
document.addEventListener('click',e=>{if(typeof workflowPicker!=='undefined')workflowPicker.outside(e);const sidebar=$('#section-sidebar'),trigger=$('#section-menu');if(sectionMenuOpen()&&sidebar&&!sidebar.contains(e.target)&&!trigger?.contains(e.target))setSectionMenu(false,sidebar.contains(document.activeElement)?'toggle':'');if(!shellPopovers.some(id=>$('#'+id+'-menu')?.contains(e.target)||$('#'+id+'-toggle')?.contains(e.target)))closeShellPopovers()});
window.addEventListener('popstate',()=>showConsoleRoute(consoleWantsApp()));
window.addEventListener('pagehide',()=>setSectionMenu(false));

// The lock page's one-navigation resume marker is never part of the user's URL.
{const q=new URLSearchParams(location.search);if(q.has('_resume')){q.delete('_resume');history.replaceState(null,'',location.pathname+(q.toString()?'?'+q.toString():''))}}
const universalDesk=(${createPipelineDesk.toString()})({esc,card,toast,activityRow:consoleActivity,creatorBadge:(record,pipeline,run,slot)=>consoleCreatorBadge(record,pipeline,run,technicalRead(),slot),updateCreatorBadges:resolve=>creatorBadges.replaceVisible($('#workflow-shell'),consoleCreatorMake,resolve,technicalRead()),readable:technicalRead,writable:technicalWrite,lifecycleControls:consoleLifecycleControls,refreshLifecycle:()=>runLifecycle.invalidate(),openLifecycle:opts=>runLifecycle.open(opts),scope:()=>[consoleRouteEpoch,profile,data?.actorProfile,monitorRole()].join('|'),eligible:canPoll,tab:()=>tab,paint:()=>render(true)});
function consoleLifecycleScope(){
 if(!canPoll()||!technicalRead()||!data)return null;
 const detail=tab==='dashboard'?JSON.stringify((data.workspace?.runs||[]).map(r=>[r.run,r.revision]).concat([['selected',activeRun()?.run]])):universalDesk.lifecycleScope();
 return detail===null?null:JSON.stringify([consoleRouteEpoch,profile,data?.actorProfile,monitorRole(),tab,detail]);
}
function consoleLifecycleControls(domain,definition,run,revision){
 if(typeof runLifecycle==='undefined'||!technicalRead())return '';
 const generic=domain!=='video',attribute=generic?'data-universal-action':'data-run-lifecycle-action',create=generic?'lifecycle-create':'create',remove=generic?'lifecycle-delete':'delete',record=generic?'data-universal-run':'data-native-run',rev=generic?'data-universal-revision':'data-native-revision';
 const label=run?'<p class="run-creator-account">Creator account: '+esc(runLifecycle.creatorLabel(domain,run,revision))+'</p>':'';
 const controls=(runLifecycle.mayCreate()?'<button type="button" class="primary" '+attribute+'="'+create+'">Create run</button>':'')+(run&&runLifecycle.mayDelete(domain,run,revision)?'<button type="button" '+attribute+'="'+remove+'" '+record+'="'+esc(run)+'" '+rev+'="'+esc(revision)+'">Delete run</button>':'');
 const pending=runLifecycle.repairs(domain),repairs=pending.map(r=>'<button type="button" '+attribute+'="'+(generic?'lifecycle-repair':'repair-drive')+'" '+record+'="'+esc(r.run)+'" '+rev+'="'+esc(r.revision)+'" data-creation-instance="'+esc(r.creationInstance)+'">Repair Drive · '+esc(r.run)+(pending.filter(x=>x.run===r.run).length>1?' · '+esc(r.creationInstance.slice(-8)):'')+'</button>').join('');
 return label||controls||repairs?card('Run management',label+(controls?'<div class="run-lifecycle-controls">'+controls+'</div>':'')+(repairs?'<p class="meta">Pending managed Drive changes</p><div class="run-lifecycle-controls">'+repairs+'</div>':''),'span12'):'';
}
function openNativeRunLifecycle(b){
 if(tab!=='dashboard'||!technicalWrite()||!canPoll())return;const action=b.dataset.runLifecycleAction,s=activeRun(),key=consoleLifecycleScope();if(!['create','delete','repair-drive'].includes(action)||action==='delete'&&(!s||b.dataset.nativeRun!==s.run||b.dataset.nativeRevision!==String(s.revision)))return;
 const repair=action==='repair-drive';runLifecycle.open({pipeline:'video',action,run:repair?b.dataset.nativeRun:s?.run,revision:repair?Number(b.dataset.nativeRevision):s?.revision,creationInstance:repair?b.dataset.creationInstance:undefined,owns:()=>consoleLifecycleScope()===key&&tab==='dashboard'});
}
const runLifecycle=createRunLifecycleDialog({document,fetch:(...a)=>fetch(...a),canRead:()=>consoleLifecycleScope()!==null,canWrite:technicalWrite,scope:consoleLifecycleScope,changed:()=>render(true),authLost:()=>{discardDashboard('Sign in again.',true);location.replace(location.pathname+location.search)},completed:(action,pipeline,run,result)=>{toast(result?.drive_pending?'Managed Drive change pending. Review Repair Drive.':action==='repair-drive'?'Managed Drive operation verified.':action==='create'?'Run created.':'Run deleted.');if(pipeline==='video')void refresh();else void universalDesk.refresh()}});
const workflowPicker=(${createWorkflowPicker.toString()})({$,document,window,esc,choices:()=>consoleWorkflowChoices(pipelineLabels,viewAllowed),eligible:()=>appOpen&&!studioLocked&&!!data&&['full','read_only','none'].includes(data.role),selected:()=>tab.startsWith('pipeline:')?tab.split(':')[1]:workflowTabs.includes(tab)?'video':null,choose:target=>navigateConsoleTab(target,true,true),closeOther:()=>{setSectionMenu(false);closeShellPopovers()},lock:setSectionScrollLock});
workflowPicker.bind();
const creatorRefreshPoll=createCreatorRefreshPoll({
 snapshot:()=>{if(!canPoll()||!technicalRead()||!universalDesk.isTab(tab))return null;const scope=universalDesk.creatorRefreshScope?.();return scope?{scope,key:JSON.stringify([consoleRouteEpoch,profile,data?.actorProfile,monitorRole(),tab,scope])}:null},
 read:async signal=>{const r=await fetch('/api/pipelines',{method:'GET',cache:'no-store',credentials:'same-origin',signal});return {status:r.status,data:r.ok?await r.json():null}},
 apply:(result,scope)=>{if(result?.status===401){discardDashboard('Your session is no longer authorized.',true);location.replace(location.pathname+location.search);return}universalDesk.applyCreatorRefresh?.(result?.status===200?result.data:null,scope);if(result?.status===403){consoleRouteEpoch++;clearPrivateDesk();clearConsoleView();void refresh()}}
});
showConsoleRoute(consoleWantsApp());setInterval(()=>{if(!canPoll())return;updatePulse();if(!loading&&Date.now()>=nextPoll)refresh(true);if(!loading)void creatorRefreshPoll.tick()},1000);document.addEventListener('visibilitychange',()=>{if(canPoll())resumeVisible();else{pauseInfraIdentity();if(technicalRead()&&typeof clearConsoleView==='function'){consoleRouteEpoch++;clearPrivateDesk();clearConsoleView()}else if(appOpen&&loading)consoleRouteEpoch++;updatePulse()}});window.addEventListener('online',resumeVisible);window.addEventListener('offline',()=>{pauseInfraIdentity();if(technicalRead()&&typeof clearConsoleView==='function'){consoleRouteEpoch++;clearPrivateDesk();clearConsoleView()}else if(appOpen&&loading)consoleRouteEpoch++;updatePulse();if(technicalRead()&&['users','recovery'].includes(tab))render()});
let resizeTimer;window.addEventListener('resize',()=>{setSectionMenu(sectionMenuOpen());clearTimeout(resizeTimer);resizeTimer=setTimeout(drawGraph,90)});
const supportsPush=()=>('serviceWorker' in navigator)&&('PushManager' in window)&&('Notification' in window);
if('serviceWorker' in navigator)pushReady=navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready).catch(()=>null);
function pushActor(){const epoch=telemetryEpoch,role=monitorRole(),mode=accessMode,actor=data?.actorProfile;return ()=>role==='full'&&technicalWrite()&&canPoll()&&epoch===telemetryEpoch&&mode===accessMode&&actor===data?.actorProfile}
const PUSH_CONFIG_RETRY_MS=300000;
function clearPushConfig(){pushConfigEpoch++;pushConfig=null;pushConfigLoading=false;pushConfigAttemptAt=null}
function ensurePushConfig(force=false){if(tab!=='handoffs'||!technicalWrite()||!canPoll()||pushConfig?.available||pushConfigLoading||(!force&&pushConfigAttemptAt!==null&&Date.now()-pushConfigAttemptAt<PUSH_CONFIG_RETRY_MS))return;const owns=pushActor(),epoch=pushConfigEpoch;pushConfigLoading=true;return fetch('/api/push/config',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(x=>{if(owns()&&epoch===pushConfigEpoch)pushConfig=x}).catch(()=>{}).finally(()=>{if(epoch===pushConfigEpoch){pushConfigLoading=false;pushConfigAttemptAt=Date.now()}})}
function pushBytes(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),x=>x.charCodeAt(0))}
async function pushPost(path,body){const r=await fetch('/api/push/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error||d.message||'Push service unavailable');return d}
async function enablePush(){const owns=pushActor();if(!owns())return;if(!supportsPush()){toast('On iPhone: Safari Share → Add to Home Screen, then open the icon and enable push.');return}
 if(!pushConfig?.available||!pushReady){ensurePushConfig(true);toast('Push service unavailable. Try again when connected.');return}
 try{const permission=await Notification.requestPermission();if(!owns())return;if(permission!=='granted'){toast('Notifications not enabled. Check your device settings.');return}
 const reg=await pushReady;if(!owns())return;if(!reg)throw Error('Service worker not ready');
 let sub=await reg.pushManager.getSubscription();if(!owns())return;if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushBytes(pushConfig.publicKey)});
 if(!owns())return;await pushPost('subscribe',sub.toJSON());if(owns())toast('Background push enabled on this device. Tap Send test to verify.');}catch(e){if(owns())toast(e.message||'Unable to enable push')}}
async function testPush(){const owns=pushActor();if(!owns())return;try{const reg=await pushReady;if(!owns())return;const sub=await reg?.pushManager.getSubscription();if(!owns())return;if(!sub)throw Error('Enable push on this device first');let d=await pushPost('test',{endpoint:sub.endpoint});if(owns())toast(d.message+'. Check your notifications.')}catch(e){if(owns())toast(e.message)}}
async function disablePush(){const owns=pushActor();if(!owns())return;try{const reg=await pushReady;if(!owns())return;const sub=await reg?.pushManager.getSubscription();if(!owns())return;if(sub){await pushPost('unsubscribe',{endpoint:sub.endpoint});if(!owns())return;await sub.unsubscribe()}if(owns())toast('Push disabled on this device.')}catch(e){if(owns())toast(e.message)}}

`;
const lockClient="\n;for(const id of ['lock-studio','lock-mobile','lock-home'])document.getElementById(id)?.addEventListener('click',async e=>{e.preventDefault();studioLocked=true;if(typeof setSectionMenu==='function')setSectionMenu(false);accessMode='unknown';data=null;clearPrivateDesk();document.getElementById('body').textContent='Locking Studio…';document.getElementById('profiles').textContent='';document.getElementById('runSelect').textContent='';try{const response=await fetch('/auth/lock',{method:'POST'});if(!response.ok)throw Error('Lock failed');location.replace('/')}catch{document.getElementById('body').textContent='Lock not confirmed. Retry Lock when connected.'}});";

export {client,lockClient};
