// Pure browser-side pipeline workspace. Server remains the sole authority.
// Scope the generic dashboards to their own pane. Native Video reuses the
// shared assignment/activity primitives but is not affected by these rules.
export const pipelineDeskCss=`
#workflow-shell .universal-view{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));width:100%;container-type:inline-size;container-name:pipeline-desk;min-width:0;max-width:100%;align-content:start;gap:12px}
#workflow-shell .universal-view>:is(.card,.runbar,.nextbar){min-width:0;max-width:100%;overflow-wrap:anywhere}
#workflow-shell .universal-view .pipeline-context{display:grid;gap:12px}
#workflow-shell .universal-view .pipeline-context-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;min-width:0}
#workflow-shell .universal-view .pipeline-context-head>div{flex:1 1 180px;min-width:0}
#workflow-shell .universal-view .pipeline-context-head h2{margin:2px 0 4px;overflow-wrap:anywhere}
#workflow-shell .universal-view .pipeline-context-head p{margin:0;overflow-wrap:anywhere}
#workflow-shell .universal-view .pipeline-context-head>button{min-height:40px;flex:none}
#workflow-shell .universal-view .pipeline-run-picker{width:100%;min-width:0;border:1px solid var(--line);border-radius:8px;background:var(--surface,#080808)}
#workflow-shell .universal-view .pipeline-run-picker>summary{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;min-height:44px;cursor:pointer;list-style:none;overflow-wrap:anywhere;min-width:0}
#workflow-shell .universal-view .pipeline-run-picker>summary::-webkit-details-marker{display:none}
#workflow-shell .universal-view .pipeline-run-picker>summary::after{content:'⌄';flex:none;color:var(--muted);font-size:15px}
#workflow-shell .universal-view .pipeline-run-picker[open]>summary::after{content:'⌃'}
#workflow-shell .universal-view .pipeline-run-picker>summary>span{min-width:0;overflow-wrap:anywhere}
#workflow-shell .universal-view .pipeline-run-picker .creator-run-list{padding:7px;max-height:min(44vh,310px);grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));align-content:start;border-top:1px solid var(--line)}
#workflow-shell .universal-view .pipeline-run-picker .creator-run-button{padding:9px 10px;min-height:50px;align-items:flex-start;justify-content:flex-start;gap:5px;display:grid;overflow-wrap:anywhere;text-align:left;min-width:0;max-width:100%;white-space:normal}
#workflow-shell .universal-view .pipeline-run-picker .creator-run-button .creator-badge{white-space:normal}
#workflow-shell .universal-view .pipeline-run-picker .creator-run-button[aria-pressed=true]{border-color:var(--accent);background:#141414}
#workflow-shell .universal-view .pipeline-run-summary>div,#workflow-shell .universal-view .pipeline-run-summary h2{min-width:0;overflow-wrap:anywhere}
#workflow-shell .universal-view .pipeline-run-summary .runmeta{flex-wrap:wrap;gap:6px;margin-top:8px}
#workflow-shell .universal-view .pipeline-run-summary .runstats{min-width:0}
#workflow-shell .universal-view .pipeline-next{min-width:0;gap:10px;align-items:center;flex-wrap:wrap}
#workflow-shell .universal-view .pipeline-next>div{min-width:0;overflow-wrap:anywhere;flex:1 1 170px}
#workflow-shell .universal-view .pipeline-status{display:inline-flex;align-items:center;gap:6px;width:max-content;max-width:100%;white-space:normal;overflow-wrap:anywhere;font-size:12px;font-weight:650;color:var(--muted)}
#workflow-shell .universal-view .pipeline-status::before{content:'';width:7px;height:7px;border-radius:50%;background:currentColor;flex:none}
#workflow-shell .universal-view .pipeline-status[data-state="done"],#workflow-shell .universal-view .pipeline-status[data-state="ready"]{color:#64cf93}
#workflow-shell .universal-view .pipeline-status[data-state="claimed"],#workflow-shell .universal-view .pipeline-status[data-state="pending"]{color:#ffdf43}
#workflow-shell .universal-view .pipeline-status[data-state="blocked"],#workflow-shell .universal-view .pipeline-status[data-state="failed"]{color:#f08a8a}
#workflow-shell .universal-view .pipeline-stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,108px),1fr));gap:8px;margin:9px 0;min-width:0}
#workflow-shell .universal-view .pipeline-stat-grid .stat{min-width:0;overflow-wrap:anywhere;white-space:normal;padding:10px 12px;display:grid;gap:4px;text-align:left;border:1px solid var(--line);border-radius:8px;background:#080808}
#workflow-shell .universal-view .pipeline-stat-grid .stat strong{font-size:20px;line-height:1.2;min-width:0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
#workflow-shell .universal-view .pipeline-stat-grid .stat span{font-size:12px;overflow-wrap:anywhere;color:var(--muted)}
#workflow-shell .universal-view .pipeline-fact-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:8px 14px;padding:11px 12px;margin:6px 0;border:1px solid var(--line);border-radius:8px;background:#080808;min-width:0;overflow-wrap:anywhere}
#workflow-shell .universal-view .pipeline-fact-row>div,#workflow-shell .universal-view .pipeline-fact-row>div strong,#workflow-shell .universal-view .pipeline-fact-row p{min-width:0;overflow-wrap:anywhere;white-space:normal}
#workflow-shell .universal-view .pipeline-fact-row .meta{margin:3px 0 0}
#workflow-shell .universal-view .pipeline-fact-agent{margin-top:4px;min-width:0;overflow-wrap:anywhere}
#workflow-shell .universal-view .universal-agent-mark{display:inline-flex;align-items:center;gap:5px;vertical-align:middle;min-width:0;overflow-wrap:anywhere}
#workflow-shell .universal-view .universal-agent-mark img{object-fit:contain;flex:none;width:24px;height:24px}
#workflow-shell .universal-view .pipeline-fact-row button{min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;min-height:40px}
#workflow-shell .universal-view .pipeline-fact-row .pipeline-sha{font-size:11px;line-height:1.45;word-break:break-word;overflow-wrap:anywhere}
#workflow-shell .universal-view .assignment-layout-row{margin-bottom:6px;min-width:0;align-items:center}
#workflow-shell .universal-view .assignment-layout-row:not(.activity-layout-row){grid-template-columns:minmax(100px,.9fr) minmax(0,1.3fr) minmax(54px,auto) minmax(108px,.75fr)}
#workflow-shell .universal-view .assignment-layout-row .assignment-layout-controls{min-width:0;max-width:100%;width:100%}
#workflow-shell .universal-view .assignment-layout-row .assignment-layout-controls>select{width:100%;min-width:0;max-width:100%;min-height:40px;white-space:normal}
#workflow-shell .universal-view .assignment-layout-row .assignment-layout-agent,.universal-view .activity-layout-row .assignment-layout-task{min-width:0}
#workflow-shell .universal-view .activity-layout-actions{display:grid;gap:9px;border-top:1px solid var(--line);padding-top:9px;min-width:0}
#workflow-shell .universal-view .activity-layout-actions button{justify-self:start;min-height:40px;max-width:100%;white-space:normal;overflow-wrap:anywhere}
#workflow-shell .universal-view .pipeline-evidence-field{display:grid;gap:5px;min-width:0}
#workflow-shell .universal-view .pipeline-evidence-field textarea{width:100%;max-width:100%;min-width:0;min-height:92px;resize:vertical;font:inherit;color:var(--text);background:#121212;border:1px solid var(--line);border-radius:8px;padding:10px}
#workflow-shell .universal-view .pipeline-evidence-check{display:flex;align-items:flex-start;gap:8px;min-width:0;overflow-wrap:anywhere;line-height:1.4}
#workflow-shell .universal-view .pipeline-evidence-check input{flex:none;width:18px;height:18px;margin:2px 0 0}
#workflow-shell .universal-view .pipeline-evidence-check span{min-width:0;overflow-wrap:anywhere}
#workflow-shell .universal-view .pipeline-action-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px}
#workflow-shell .universal-view .pipeline-action-row button{min-height:40px;min-width:0;max-width:100%;white-space:normal}
#workflow-shell .universal-view .universal-report-body{max-width:100%;min-width:0;overflow-wrap:anywhere;word-break:break-word;white-space:pre-wrap;max-height:60vh;overflow:auto;overscroll-behavior:contain;margin:10px 0;padding:12px;border:1px solid var(--line);border-radius:6px;color:var(--text);background:var(--bg)}
@container pipeline-desk (max-width:720px){#workflow-shell .universal-view .assignment-layout-row:not(.activity-layout-row){grid-template-columns:minmax(86px,.9fr) minmax(0,1.35fr);gap:8px 10px}#workflow-shell .universal-view .assignment-layout-row:not(.activity-layout-row) .assignment-layout-state{grid-column:1}#workflow-shell .universal-view .assignment-layout-controls{grid-column:2}#workflow-shell .universal-view .pipeline-run-summary{grid-template-columns:minmax(0,1fr);gap:10px}}
@container pipeline-desk (max-width:440px){#workflow-shell .universal-view .pipeline-context-head>button{min-height:44px}#workflow-shell .universal-view .pipeline-fact-row{grid-template-columns:minmax(0,1fr);padding:10px}#workflow-shell .universal-view .pipeline-fact-row button{min-height:44px;justify-self:start}#workflow-shell .universal-view .assignment-layout-row{grid-template-columns:minmax(80px,.9fr) minmax(0,1.2fr);padding:9px 9px 9px 17px;gap:8px}#workflow-shell .universal-view .assignment-layout-row .assignment-layout-agent{padding:6px;gap:4px;min-height:42px}#workflow-shell .universal-view .assignment-layout-agent .universal-agent-mark{font-size:12px;flex-wrap:wrap}#workflow-shell .universal-view .assignment-layout-controls>select{min-height:44px;font-size:16px}#workflow-shell .universal-view .pipeline-action-row button,#workflow-shell .universal-view .activity-layout-actions button{min-height:44px}#workflow-shell .universal-view .pipeline-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container pipeline-desk (max-width:245px){#workflow-shell .universal-view .assignment-layout-row,#workflow-shell .universal-view .assignment-layout-row:not(.activity-layout-row){grid-template-columns:minmax(0,1fr)}#workflow-shell .universal-view .assignment-layout-row .assignment-layout-controls,#workflow-shell .universal-view .assignment-layout-row .assignment-layout-state{grid-column:1}#workflow-shell .universal-view .pipeline-stat-grid{grid-template-columns:minmax(0,1fr)}}
@media(prefers-reduced-motion:reduce){#workflow-shell .universal-view *{scroll-behavior:auto}}
`;

export function createPipelineDesk(deps){
 const {esc,card,toast,readable,writable,scope,eligible,tab,paint}=deps;
 const roster=['ChatGPT','Claude','Gemini','Muse'];
 const agentLabel=name=>name==='Muse/Subhajit'?'Muse':name;
 const agentMark=name=>{const label=agentLabel(name)||'Unassigned',slugs={ChatGPT:'chatgpt',Claude:'claude',Gemini:'gemini',Muse:'muse'},slug=Object.hasOwn(slugs,label)?slugs[label]:null;return '<span class="universal-agent-mark">'+(slug?'<img src="/agent-icons/'+slug+'.png" alt="" aria-hidden="true" width="24" height="24"> ':'')+esc(label)+'</span>'};
 let catalog=null,runs=[],current=null,detailCreator={},listHead='',detailHead='',creatorReadEpoch=0,draft=new Map(),epoch=0,loading=false,error='',domain='',run='',view='dashboard',uncertain=false,projection=null,report=null,dashboardBinding=null,dashboardToken=0;
 const isTab=name=>/^pipeline:[a-z0-9-]+:(dashboard|handoffs|assignments|recovery|quality|review|analytics)$/.test(name);
 const supplement=new Set(['handoffs','recovery','quality','review','analytics']);
 const context=()=>[scope(),domain,run,view,epoch].join('|');
 function clear(){epoch++;dashboardBinding=null;catalog=null;runs=[];listHead='';current=null;detailCreator={};detailHead='';projection=report=null;draft.clear();loading=false;error='';domain=run='';uncertain=false}
 function resetRun(){epoch++;dashboardBinding=null;current=null;detailCreator={};detailHead='';projection=report=null;draft.clear();uncertain=false;error='';loading=false}
 function sourceURL(){return '/api/pipelines/'+encodeURIComponent(domain)+'/'+encodeURIComponent(run)}
 async function response(path,options={}){
  const r=await fetch(path,{cache:'no-store',...options});const x=await r.json();
  if(!r.ok)throw Error(x.error||'Pipeline request unavailable ('+r.status+')');return x
 }
 function visible(){return readable()&&eligible()&&isTab(tab())}
 function owns(key){return visible()&&context()===key}
 async function load(force=false,refreshRun=false){
  if(!visible()||loading||(!force&&catalog))return;
  loading=true;error='';const key=context();
  try {const x=await response('/api/pipelines');if(!owns(key))return;
   catalog=x.catalog?.pipelines||[];runs=Array.isArray(x.runs)?x.runs:[];listHead=validCreatorHead(x.source_head)?x.source_head:'';creatorReadEpoch++;
   if(run&&!runs.some(r=>r.pipeline===domain&&r.run===run)){run='';current=null;detailCreator={};detailHead='';creatorReadEpoch++}
   if(run&&(refreshRun||!current))await loadRun();
  }catch(e){if(owns(key)){runs=runs.map(({creator,...r})=>r);listHead=detailHead='';detailCreator={};creatorReadEpoch++;error=e.message}}finally{if(owns(key)){loading=false;paint()}}
 }
 async function loadRun(){
  if(!visible()||!run)return;const key=context();error='';
  try{const x=await response(sourceURL());if(!owns(key))return;if(!x.state||x.state.pipeline!==domain||x.state.run!==run)throw Error('Invalid pipeline state');current=x.state;detailHead=validCreatorHead(x.source_head)?x.source_head:'';creatorReadEpoch++;detailCreator=Object.hasOwn(x,'creator')?{creator:x.creator}:{};projection=report=null;for(const [id,a] of draft){const st=stateOf(id);if(st.state!=='pending'||(st.agent||null)===a)draft.delete(id)}uncertain=false;await loadProjection()}
  catch(e){if(owns(key)){error=e.message;uncertain=true;current=null;detailCreator={};detailHead='';creatorReadEpoch++}}
 }
 async function loadProjection(){
  if(!visible()||!run||!current||!supplement.has(view))return;
  const key=context(),requestedRevision=current.revision;
  try{const x=await response(sourceURL()+'/'+view);if(!owns(key))return;if(x.pipeline!==domain||x.run!==run||x.view!==view||x.revision!==requestedRevision||!x.data)throw Error('Revision changed. Refresh.');projection=x.data}
  catch(e){if(owns(key)){error=e.message;projection=null}}
 }
 async function openReport(step){
  if(!visible()||!run||!current||!['quality','review'].includes(view)||!stateOf(step).report_sha256)return;
  const key=context(),revision=current.revision;report=null;
  try{const x=await response(sourceURL()+'/reports/'+encodeURIComponent(step));if(!owns(key))return;if(x.pipeline!==domain||x.run!==run||x.step!==step||x.revision!==revision||x.sha256!==stateOf(step).report_sha256||typeof x.report!=='string')throw Error('Report verification failed.');report=x;paint()}
  catch(e){if(owns(key)){error=e.message;paint()}}
 }
 function enter(name){if(!isTab(name)||!readable())return;const [,id,page]=name.split(':');
  if(id!==domain){resetRun();domain=id;run='';}
  if(view!==page){epoch++;dashboardBinding=null;loading=false;projection=report=null;view=page;if(current&&supplement.has(view)){const key=context();void loadProjection().then(()=>{if(owns(key))paint()})}else if(run&&!current){const key=context();void loadRun().then(()=>{if(owns(key))paint()})}}
  if(!catalog)void load();
 }

 const validCreatorHead=h=>typeof h==='string'&&/^[a-f0-9]{40}$/.test(h);
 const linkedCreator=r=>r?.creator?.kind==='portal';
 function creatorRecords(data,head){
  if(!data||!validCreatorHead(head)||data.source_head!==head||!Array.isArray(data.runs)||data.runs.length>1000)return null;
  const records=new Map();
  for(const row of data.runs){
   if(!row||typeof row.pipeline!=='string'||typeof row.run!=='string')return null;
   const key=row.pipeline+'/'+row.run;if(records.has(key))return null;
   records.set(key,Object.hasOwn(row,'creator')?{creator:row.creator}:{});
  }
  return records;
 }

 function creatorRefreshScope(){
  if(!visible()||loading||!validCreatorHead(listHead)||!runs.some(r=>r.pipeline===domain&&linkedCreator(r))&&!linkedCreator(detailCreator))return null;
  return JSON.stringify([context(),creatorReadEpoch,listHead,detailHead]);
 }
 function applyCreatorRefresh(data,capturedScope){
  if(!capturedScope||creatorRefreshScope()!==capturedScope)return false;
  const records=creatorRecords(data,listHead);
  runs=runs.map(r=>{if(records&&r.pipeline!==domain)return r;const {creator,...rest}=r;return {...rest,...(records?.get(r.pipeline+'/'+r.run)||{})}});
  detailCreator=current&&detailHead===listHead&&records?records.get(domain+'/'+current.run)||{}:{};
  deps.updateCreatorBadges?.(({pipeline,run:requestedRun,slot})=>{
   if(pipeline!==domain)return null;
   if(slot==='console-universal-list')return runs.find(r=>r.pipeline===pipeline&&r.run===requestedRun)||{};
   if(slot==='console-universal-current'&&current?.run===requestedRun)return detailCreator;
   return null;
  });
  return true;
 }
 function definition(){return catalog?.find(p=>p.id===domain)}
 function rows(){return runs.filter(r=>r.pipeline===domain)}
 function stages(){return current?.definition?.stages||definition()?.stages||[]}
 function stateOf(id){const s=current?.steps?.[id];return s?{...s,agent:agentLabel(s.agent)}:{}}
 function approved(id){return !!current?.approvals?.[id]}
 function ready(stage){const s=stateOf(stage.id);return s.state==='pending'&&!!s.agent&&stage.dependsOn.every(id=>stateOf(id).state==='done')&&(!stage.approvalRequired||approved(stage.id))}
 function el(id){return document.getElementById(id)}
 function render(){
  if(!readable())return card('Access unavailable','<p class="meta">Pipeline access required.</p>','span12');
  const def=definition(),items=rows(),disabled=loading?' disabled':'';
  let out=error?card('Pipeline unavailable','<p role="alert" class="notice">'+esc(error)+'</p><div class="pipeline-action-row"><button data-universal-action="refresh"'+disabled+'>Refresh</button></div>','span12'):'';
  if(!def)return out+card(loading?'Loading pipeline…':'Pipeline definition unavailable','<p class="meta">Verified catalog unavailable.</p><div class="pipeline-action-row"><button data-universal-action="refresh"'+disabled+'>Refresh</button></div>','span12');
  const selected=current&&current.pipeline===domain&&current.run===run?current:null,domainDef=selected?.definition||def;
  const viewLabels={dashboard:'Dashboard',handoffs:'Handoffs',assignments:'Assignments',recovery:'Recovery',quality:'Quality',review:'Review',analytics:'Analytics'};
  const stateNames={done:'Completed',claimed:'Claimed',pending:'Pending',ready:'Ready',blocked:'Blocked',failed:'Failed',skipped:'Skipped',cancelled:'Cancelled',paused:'Paused'};
  const stateName=value=>Object.hasOwn(stateNames,value)?stateNames[value]:'Unavailable';
  const phase=(value,label)=>'<span class="pipeline-status" data-state="'+esc(Object.hasOwn(stateNames,value)?value:'other')+'">'+esc(label||stateName(value))+'</span>';
  const stat=(value,label)=>'<div class="stat"><strong>'+esc(value??'—')+'</strong><span>'+esc(label)+'</span></div>';
  const statGrid=items=>'<div class="pipeline-stat-grid">'+items.map(([value,label])=>stat(value,label)).join('')+'</div>';
  const none=message=>'<p class="meta">'+esc(message)+'</p>';
  const fact=(title,body,action='',status='',identity='')=>'<div class="pipeline-fact-row"><div><strong>'+esc(title)+'</strong>'+(status?'<div>'+status+'</div>':'')+(identity?'<div class="pipeline-fact-agent">'+identity+'</div>':'')+(body?'<p class="meta">'+esc(body)+'</p>':'')+'</div>'+action+'</div>';
  const order=(s,i)=>String(i+1).padStart(2,'0')+' '+s.label;
  const heading=domainDef.label||def.label;
  // Use an inline disclosure, rather than an absolutely positioned popover or
  // a fixed-width select: at narrow widths the list expands in flow.
  const title=selected?.run||run||'Select a run';
  const runChoices=(run?'<button type="button" class="creator-run-button" data-universal-action="select-run" data-universal-run="" aria-pressed="false"'+disabled+'>Clear selection</button>':'')+items.map(r=>'<button type="button" class="creator-run-button" data-universal-action="select-run" data-universal-run="'+esc(r.run)+'" aria-pressed="'+(r.run===run)+'"'+disabled+'><span>'+esc(r.objective||r.run)+'</span>'+(r.objective&&r.objective!==r.run?'<span class="meta mono">'+esc(r.run)+'</span>':'')+deps.creatorBadge(r,domain,r.run,'console-universal-list')+'</button>').join('');
  out+='<section class="card span12 pipeline-context"><div class="pipeline-context-head"><div><div class="section">'+esc(viewLabels[view]||'Workflow')+'</div><h2>'+esc(heading)+'</h2><p class="meta">'+esc(domainDef.description||def.description)+'</p></div><button data-universal-action="refresh"'+disabled+'>Refresh</button></div><details class="pipeline-run-picker"'+(!run?' open':'')+'><summary><span><strong>'+esc(title)+'</strong><span class="meta"> · '+items.length+' run'+(items.length===1?'':'s')+'</span></span></summary><div class="creator-run-list" role="group" aria-label="Runs">'+runChoices+(!items.length?'<p class="meta">No recorded runs.</p>':'')+'</div></details></section>';
  if(!selected){
   if(view==='dashboard')out+=deps.lifecycleControls?.(domain,def,null,null)||'';
   if(view==='dashboard')out+=card('Workflow stages',none('Pinned workflow structure. Select or create a run to see recorded activity.')+def.stages.map((s,i)=>fact(order(s,i),s.role+' · '+s.deliverable)).join(''),'span12');
   else out+=card('Select a run',none('Select a run to view '+viewLabels[view].toLowerCase()+'.'),'span12');return out
  }
  const stageList=stages(),counts={done:0,claimed:0,pending:0,blocked:0,failed:0};for(const s of stageList){const state=stateOf(s.id).state;if(Object.hasOwn(counts,state))counts[state]++}
  const total=stageList.length,percent=total?Math.round(counts.done/total*100):null;
  const summaryTitle=selected.objective||selected.run;
  out+='<section class="runbar pipeline-run-summary"><div><div class="section">ACTIVE RUN · '+esc(heading)+'</div><h2>'+esc(summaryTitle)+'</h2>'+deps.creatorBadge(detailCreator,domain,selected.run,'console-universal-current',selected.revision,detailHead)+'<div class="runmeta"><span class="mono">rev '+esc(selected.revision)+'</span><span>·</span><span class="meta">'+esc(selected.run)+'</span></div></div><div class="runstats"><div class="row"><strong>'+esc(percent===null?'—':percent+'%')+'</strong><span class="meta">'+counts.done+'/'+total+'</span></div>'+(percent===null?'':'<div class="progress" role="progressbar" aria-label="Completed stages" aria-valuenow="'+percent+'" aria-valuemin="0" aria-valuemax="100"><span style="width:'+percent+'%"></span></div>')+'<span class="small">Steps completed</span></div></section>';
  if(view==='dashboard'){
   out+=deps.lifecycleControls?.(domain,def,selected.run,selected.revision)||'';
   const active=stageList.find(s=>stateOf(s.id).state==='claimed'),next=stageList.find(ready),blocked=stageList.find(s=>['blocked','failed'].includes(stateOf(s.id).state)),waiting=stageList.find(s=>stateOf(s.id).state==='pending'),focus=active||next||blocked||waiting;
   const status=active?'claimed':next?'ready':blocked?stateOf(blocked.id).state:waiting?'pending':total&&counts.done===total?'done':'other';
   const focusLabel=focus?(stateOf(focus.id).agent||'Unassigned')+' · '+focus.label:status==='done'?'Run complete':'No verified next stage';
   out+='<section class="nextbar pipeline-next'+(blocked&&!active&&!next?' alert':'')+'"><div><span class="small">'+(active?'CURRENT ACTIVITY':next?'READY FOR CLAIM':blocked?'ACTION REQUIRED':waiting?'NEXT / WAITING':'STATUS')+'</span><div><strong>'+esc(focusLabel)+'</strong></div></div>'+phase(status)+'</section>';
   out+=card('Run progress',statGrid([[counts.done,'Completed'],[counts.claimed,'Claimed'],[counts.pending,'Pending'],[counts.blocked+counts.failed,'Blocked / failed']])+none('Domain metrics: '+(domainDef.metrics||[]).map(m=>m.label).join(' · ')+'. Values require recorded evidence.'),'span12');
   const binding=String(++dashboardToken);dashboardBinding={token:binding,key:context(),revision:selected.revision};
   out+=card('Deliverables','<p class="meta">Verified revision '+esc(selected.revision)+' · Recorded state only. No agent dispatch.</p>'+stageList.map((s,i)=>{const st=stateOf(s.id),id=esc(s.id),actionAttr=' data-universal-dashboard="'+binding+'" data-universal-action="',actions=writable()&&!loading&&!uncertain?((s.approvalRequired&&!approved(s.id)&&st.state==='pending'&&!!st.agent&&s.dependsOn.every(id=>stateOf(id).state==='done')?'<button'+actionAttr+'approve" data-step="'+id+'">Approve</button>':'')+(ready(s)?'<button'+actionAttr+'claim" data-step="'+id+'">Record claim</button>':'')+(st.state==='claimed'?'<label class="pipeline-evidence-field"><span>Completion report</span><textarea data-universal-report="'+id+'" maxlength="30000"></textarea></label><p class="meta">Public repository: sanitized evidence only; no private data.</p><label class="pipeline-evidence-check"><input type="checkbox" data-universal-complete-safe="'+id+'"><span>I confirm the report is public-safe.</span></label><button'+actionAttr+'complete" data-step="'+id+'">Record completion</button>':'')):'';
    return deps.activityRow({rowClass:'pipeline-activity',id:s.id,label:s.label,index:i,agent:Object.hasOwn(selected.steps?.[s.id]||{},'agent')?(agentLabel(st.agent)||'Unassigned'):'Unavailable',state:st.state,detail:s.deliverable+(st.report_sha256?' · Evidence recorded':'')},false,actions)}).join(''),'span12');return out
  }
  if(view==='assignments'){
   out+=card('Agent assignments','<p class="meta">Selections stay local until Commit. One revision; no agent dispatch.</p>'+stageList.map((s,i)=>{const st=stateOf(s.id),a=draft.has(s.id)?draft.get(s.id):st.agent;return '<div class="pipeline-assignment assignment-layout-row" data-assignment-state="'+esc(st.state)+'"><div class="assignment-layout-agent">'+agentMark(a)+'</div><div class="assignment-layout-task"><strong>'+esc(order(s,i))+'</strong><p class="meta">'+esc(s.role)+'</p></div><span class="assignment-layout-state">'+esc(stateName(st.state))+'</span><div class="assignment-layout-controls"><select aria-label="'+esc(s.label)+' agent" data-universal-agent="'+esc(s.id)+'" '+(!writable()||st.state!=='pending'||loading||uncertain?'disabled':'')+'><option value="">Unassigned</option>'+roster.map(x=>'<option '+(x===a?'selected ':'')+'value="'+esc(x)+'">'+esc(x)+'</option>').join('')+'</select></div></div>'}).join('')+(writable()?'<div class="pipeline-action-row"><button class="primary" data-universal-action="assign" '+(!draft.size||loading||uncertain?'disabled':'')+'>Commit '+(draft.size?'('+draft.size+')':'')+'</button><button data-universal-action="discard" '+(!draft.size||loading?'disabled':'')+'>Discard</button></div>':'')+(uncertain?'<p class="meta" role="status">Write unverified. Refresh before retrying.</p>':''),'span12');return out
  }
  const label=id=>stageList.find(s=>s.id===id)?.label||id;
  const eventRows=events=>(events||[]).map(e=>fact(e.action||e.type||'Event',Object.entries(e).filter(([k,v])=>k!=='action'&&k!=='type'&&['string','number','boolean'].includes(typeof v)).map(([k,v])=>k+': '+(k==='agent'?agentLabel(v):v)).join(' · '))).join('');
  const reportList=reports=>(reports||[]).map(r=>'<div class="pipeline-fact-row"><div><strong>'+esc(label(r.step))+'</strong><p class="meta pipeline-sha">Verified SHA-256 '+esc(r.sha256)+'</p></div><button data-universal-action="report" data-step="'+esc(r.step)+'">Read evidence</button></div>').join('')||none('No completion evidence recorded.');
  const reportBody=report?card('Verified completion evidence','<p class="meta">'+esc(label(report.step))+' · Revision '+esc(report.revision)+'</p><pre class="universal-report-body">'+esc(report.report)+'</pre>','span12'):'';
  const gates=(items=[])=>items.map(g=>{const st=stateOf(g.step),s=stageList.find(x=>x.id===g.step);const approval=writable()&&!loading&&!uncertain&&g.required&&!g.approved&&s&&st.state==='pending'&&!!st.agent&&s.dependsOn.every(id=>stateOf(id).state==='done')?'<button data-universal-action="approve" data-step="'+esc(g.step)+'">Approve</button>':'';return fact(label(g.step),'',approval,phase(g.required?(g.approved?'done':'pending'):'other',g.required?(g.approved?'Approval recorded':'Approval required'):'No approval required'),agentMark(g.agent||st.agent))}).join('')||none('No quality gates recorded.');
  if(supplement.has(view)){
   if(!projection)return out+card('Verified '+view,none(error?'Refresh this view.':'Loading verified data…'),'span12');
   if(view==='handoffs')return out+card('Dependency handoffs',(projection.edges||[]).map(e=>fact(label(e.from)+' → '+label(e.to),e.ready?'Dependency completed':'Waiting for prerequisite','',phase(e.ready?'done':'pending'))).join('')||none('No dependency edges.'),'span12')+card('Ready stages',(projection.ready||[]).map(id=>fact(label(id),'Ready for claim','',phase('ready'))).join('')||none('No ready stages.'),'span12')+card('Claim and handoff history',eventRows(projection.events||(selected.events||[]).filter(e=>['claim','complete','release'].includes(e.action)))||none('No handoff events recorded.'),'span12');
   if(view==='recovery')return out+card('Blocked stages',(projection.blocked||[]).map(b=>fact(label(b.step),String(b.reason)+' · '+(b.dependencies||[]).map(label).join(', '),'',phase('blocked'))).join('')||none('No blocked stages.'),'span12')+card('Recover claimed stages',(projection.releasable||[]).map(r=>fact(label(r.step),'',writable()&&!loading&&!uncertain?'<button data-universal-action="release" data-step="'+esc(r.step)+'">Release claim</button>':'',phase('claimed'),agentMark(r.agent))).join('')||none('No claimed stages to recover.'),'span12');
   if(view==='quality')return out+card('Quality gates',none('Approval authorizes work; it is not a test result.')+gates(projection.gates),'span12')+card('Pinned quality deliverables',(projection.criteria||stageList.map(s=>({step:s.id,deliverable:s.deliverable,role:s.role}))).map(s=>fact(label(s.step),s.role+' · '+s.deliverable,'',phase(stateOf(s.step).state,stateOf(s.step).state==='done'?'Completion recorded':'Not completed'))).join(''),'span12')+card('Verified completion evidence',none('Hash verifies integrity, not report accuracy.')+reportList(projection.reports),'span12')+reportBody;
   if(view==='review')return out+card('Approval review',gates(projection.gates),'span12')+card('Run event ledger',eventRows(projection.events)||none('No recorded events.'),'span12')+card('Completion evidence',reportList(stageList.filter(s=>stateOf(s.id).report_sha256).map(s=>({step:s.id,sha256:stateOf(s.id).report_sha256}))), 'span12')+reportBody;
   if(view==='analytics')return out+card('Recorded run totals',statGrid([['total','Total'],['pending','Pending'],['claimed','Claimed'],['done','Completed'],['assigned','Assigned'],['approved','Approved'],['revision','Revision']].map(([k,label])=>[projection[k],label])),'span12')+card('Recorded event totals',Object.keys(projection.events||{}).length?statGrid(Object.entries(projection.events||{}).map(([k,v])=>[v,k]))+none('Verified run counts only.'):none('No recorded event counts.'),'span12');
  }
  return out
 }
 async function mutation(action,extra,explicitRun){
  if(!visible()||!writable()||loading||uncertain)return;
  const target=explicitRun||run;if(!target||action==='create'||action==='delete')return;
  const key=context(),revision=current?.revision;if(!Number.isInteger(revision))return;
  loading=true;error='';paint();
  try{const x=await response('/api/pipelines/'+encodeURIComponent(domain)+'/'+encodeURIComponent(target),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,confirmed:true,expected_revision:revision,...extra})});
   if(!owns(key))return;
   if(!['committed','unchanged'].includes(x.publication)||x.state?.pipeline!==domain||x.state?.run!==target)throw Error('Mutation response was not verified');
   current=x.state;detailHead=validCreatorHead(x.source_head)?x.source_head:'';creatorReadEpoch++;detailCreator=Object.hasOwn(x,'creator')?{creator:x.creator}:{};projection=report=null;run=target;draft.clear();uncertain=false;loading=false;toast('Revision '+current.revision+' verified');if(supplement.has(view))await loadProjection();paint();
  }catch(e){if(owns(key)){error=e.message;uncertain=true;toast(error)}}finally{if(owns(key)){loading=false;paint()}}
 }
 async function change(e){if(!visible())return false;const t=e.target;const step=t.dataset.universalAgent;if(step&&writable()&&!loading&&!uncertain&&stateOf(step).state==='pending'){const a=t.value||null;if(a===(stateOf(step).agent||null))draft.delete(step);else if(a===null||roster.includes(a))draft.set(step,a);paint();return true}return false}
 async function click(b){const action=b.dataset.universalAction;if(!action||!visible())return false;
  if(action==='select-run'){const id=b.dataset.universalRun;if(loading||typeof id!=='string'||(id!==''&&!runs.some(r=>r.pipeline===domain&&r.run===id)))return true;if(id===run&&current)return true;resetRun();run=id;await loadRun();paint();return true}
  if(action==='refresh'){if(loading)return true;deps.refreshLifecycle?.();error='';await load(true,true);if(!run)uncertain=false;return true}
  if(action==='report'){await openReport(b.dataset.step);return true}
  if(!writable()||loading||uncertain)return true;
  if(['approve','claim','complete'].includes(action)&&(view==='dashboard'||b.dataset.universalDashboard!==undefined)){if(view!=='dashboard'||!dashboardBinding||b.dataset.universalDashboard!==dashboardBinding.token||dashboardBinding.key!==context()||dashboardBinding.revision!==current?.revision)return true}
  if(action==='discard'){draft.clear();paint();return true}
  if(['lifecycle-create','lifecycle-delete','lifecycle-repair'].includes(action)){
   if(view!=='dashboard'||!deps.openLifecycle)return true;
   const captured=context(),selected=current&&current.pipeline===domain&&current.run===run?current:null;
   if(action==='lifecycle-delete'&&(!selected||b.dataset.universalRun!==selected.run||b.dataset.universalRevision!==String(selected.revision)))return true;
   const repair=action==='lifecycle-repair';
   deps.openLifecycle({pipeline:domain,definition:definition(),action:repair?'repair-drive':action==='lifecycle-create'?'create':'delete',run:repair?b.dataset.universalRun:selected?.run,revision:repair?Number(b.dataset.universalRevision):selected?.revision,creationInstance:repair?b.dataset.creationInstance:undefined,owns:()=>owns(captured)&&writable()&&!loading&&!uncertain});return true;
  }
  if(!current)return true;
  if(action==='assign'){if(draft.size&&confirm('Commit '+draft.size+' selected changes to GitHub?'))await mutation('assign',{changes:[...draft].map(([step,agent])=>({step,agent}))});return true}
  const step=b.dataset.step,stage=stages().find(s=>s.id===step),st=stateOf(step);if(!stage)return true;
  if(action==='approve'){const quote=prompt('Enter exact public-safe approval for '+stage.label+'.');if(quote?.trim()&&confirm('Publish this public-safe approval to GitHub?'))await mutation('approve',{step,quote:quote.trim(),public_safe:true})}
  if(action==='release'&&st.state==='claimed'&&confirm('Release '+stage.label+' claim and requeue? Approval will clear.'))await mutation('release',{step,agent:st.agent});
  if(action==='claim'&&ready(stage)&&confirm('Record claim for '+st.agent+'? Does not dispatch agents.'))await mutation('claim',{step,agent:st.agent});
  if(action==='complete'&&st.state==='claimed'){const report=[...document.querySelectorAll('[data-universal-report]')].find(x=>x.dataset.universalReport===step)?.value.trim();if(!report){toast('Completion evidence required.');return true}const safe=[...document.querySelectorAll('[data-universal-complete-safe]')].find(x=>x.dataset.universalCompleteSafe===step);if(!safe?.checked){toast('Confirm report is safe for public release.');return true}if(confirm('Record completion and publish public-safe report to GitHub?'))await mutation('complete',{step,agent:st.agent,report,public_safe:true})}
  return true
 }
 return {clear,enter,render,click,change,isTab,creatorRefreshScope,applyCreatorRefresh,lifecycleScope:()=>visible()&&view==='dashboard'?JSON.stringify([domain,run,current?.revision,listHead,detailHead]):null,refresh:()=>load(true,true),busy:()=>loading}
}
