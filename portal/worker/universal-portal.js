// Browser-only controller; serialized into the existing authenticated portal client.
// No provider claims, no automatic dispatch. Mutations use the same-origin API.
export function universalPortal(ctx){
 const navigation=ctx.navigation,labels=ctx.pipelineLabels,icons=ctx.pipelineIcons;
 const videoIcons={"handoffs":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4\"/></svg>","recovery":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 11a9 9 0 1 1 3 7M3 4v7h7M12 8v4l3 2\"/></svg>","quality":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6zM8 12l3 3 5-6\"/></svg>","review":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"m10 8 5 4-5 4z\"/></svg>","analytics":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 4v16h18M7 16v-4m5 4V8m5 8V5\"/></svg>"};
 const names=Object.entries(labels);
 const videoTabs=[{id:'handoffs',label:'Handoffs'},{id:'recovery',label:'Recovery'},{id:'quality',label:'Visual Quality'},{id:'analytics',label:'Video analytics'}];
 const viewTitle=(id,tab)=>(id==='video'?videoTabs:navigation[id]||[]).find(x=>x.id===tab)?.label||'Pipeline';
 const projectionViews=['handoffs','recovery','quality','review','analytics'];

 const {make,request,role,identity,active,open,paint,authLost}=ctx;
 const el=(tag,text,cls)=>make(tag,text,cls),button=(text,fn,disabled=false)=>{const b=el('button',text,'btn');b.type='button';b.disabled=disabled;b.onclick=fn;return b};
 const agents=['ChatGPT','Claude','Gemini','Muse'];
 const canonicalAgent=a=>a==='Muse/Subhajit'?'Muse':a;
 const labelAgent=a=>canonicalAgent(a)||'Unassigned';
 const agentIcons={Gemini:'gemini',ChatGPT:'chatgpt',Claude:'claude',Muse:'muse'};
 function markAgent(a){const id=canonicalAgent(a);if(!Object.hasOwn(agentIcons,id))return null;const key=agentIcons[id];const img=el('img',undefined,'pipeline-agent-icon');img.setAttribute('src','/agent-icons/'+key+'.png');img.setAttribute('alt','');img.setAttribute('aria-hidden','true');return img}
 function shownEvent(event){return JSON.stringify(event,(k,v)=>['agent','agent_id','canonical_agent','planned_agent'].includes(k)?canonicalAgent(v):v)}
 function agentLine(panel,label,agent,value){const card=el('article',undefined,'run universal-record'),caption=el('strong',String(label),'pipeline-agent-caption'),detail=el('p',String(value),'meta pipeline-agent-caption'),mark=markAgent(agent);if(mark)detail.append(mark);card.append(caption,detail);panel.append(card);return card}
 let selected='',section='dashboard',run='',catalog=[],runs=[],detail=null,detailCreator={},listHead='',detailHead='',creatorPauseEpoch=0,creatorPauseCandidates=new Set(),loaded=false,busy=false,error='',actor='',generation=0,choices=new Map(),projection=null,report=null,videoRun='';
 const full=()=>role()==='full',authorized=()=>['full','read_only'].includes(role());
 const guard=()=>active()&&authorized()&&identity()===actor;
 function reset(clearSelection=true){generation++;catalog=[];runs=[];listHead='';creatorPauseCandidates.clear();creatorPauseEpoch++;detail=null;detailCreator={};detailHead='';loaded=false;busy=false;error='';run='';choices.clear();actor='';projection=null;report=null;videoRun='';if(clearSelection){selected='';section='dashboard'}}
 function select(id,tab){if(id==='video'&&tab==='review')tab='quality';if(!authorized()||!(id==='video'||names.some(x=>x[0]===id)))return;const allowedTabs=id==='video'?videoTabs:navigation[id]||[];if(!(id==='video'&&tab==='runs')&&!allowedTabs.some(x=>x.id===tab))return;if(actor!==identity()){reset(false);actor=identity()}const changed=id!==selected||tab!==section;if(changed){generation++;projection=null;report=null;busy=false;if(id!==selected){selected=id;run='';detail=null;detailCreator={};detailHead='';choices.clear();videoRun=''}}section=tab;error='';if(id==='video'&&tab==='runs'){ctx.openVideo?.('runs');return}open(viewTitle(id,tab),changed);if(id==='video')return;if(!loaded)refresh();else if(run)refreshRun()}
 function makeNav(host,id,tabs){for(const {id:tab,label:title} of tabs){const b=el('button',undefined,'nav-item pipeline-nav-item');b.type='button';b.dataset.pipelineTab=tab;b.dataset.pipelineLabel=title;b.setAttribute('aria-label',title);const icon=el('span',undefined,'pipeline-nav-icon');icon.setAttribute('aria-hidden','true');icon.innerHTML=(id==='video'?videoIcons[tab]:icons?.[id]?.[tab])||'';b.append(icon,el('span',title,'pipeline-nav-label'));b.onclick=()=>select(id,tab);host.append(b)}}
 function pickWorkflow(id){select(id,id==='video'?'runs':'dashboard');if(!authorized())return;const folder=id==='video'?document.getElementById('video-pipeline-folder'):document.getElementById('universal-folders')?.children[0];if(folder)folder.open=true}
 function setVideo(){if(!authorized())return;if(actor!==identity()){reset(false);actor=identity()}if(selected!=='video'){generation++;busy=false;selected='video';detail=null;detailCreator={};detailHead='';choices.clear();projection=null;report=null;run='';videoRun=''}}
 function syncNav(q){
  const host=document.getElementById('universal-folders'),video=document.getElementById('video-pipeline-extra'),videoFolder=document.getElementById('video-pipeline-folder'),label=document.getElementById('workflow-nav-label'),picker=document.getElementById('workflow-select-toggle'),panel=document.getElementById('workflow-select-panel'),options=document.getElementById('workflow-select-options');
  if(!host)return 0;
  const allowed=authorized();
  if(picker)picker.hidden=!allowed;
  if(!allowed){reset(!ctx.refreshing?.());host.hidden=true;host.replaceChildren();if(videoFolder)videoFolder.hidden=true;if(video)video.hidden=true;if(label)label.hidden=true;if(panel)panel.hidden=true;if(picker)picker.setAttribute('aria-expanded','false');return 0}
  if(actor&&actor!==identity())reset(false);if(selected&&!actor)actor=identity();
  if(options&&!options.children.length){for(const [id,title] of [['video','Video'],...names]){const b=el('button',title,'workflow-option');b.type='button';b.dataset.workflow=id;b.onclick=()=>{pickWorkflow(id);picker?.focus?.()};options.append(b)}}
  if(options){for(const b of options.children)b.setAttribute('aria-pressed',String(b.dataset.workflow===selected))}
  const showingVideo=selected==='video',showingOther=!!selected&&!showingVideo;
  if(label)label.hidden=!selected;
  if(videoFolder)videoFolder.hidden=!showingVideo;
  if(video){video.hidden=!showingVideo;if(showingVideo&&!video.children.length)makeNav(video,'video',videoTabs)}
  host.hidden=!showingOther;
  if(!showingOther)host.replaceChildren();
  if(showingOther&&host.children[0]?.dataset.pipeline!==selected){const d=el('details',undefined,'pipeline-folder');d.dataset.pipeline=selected;d.open=true;d.append(el('summary',labels[selected]));makeNav(d,selected,navigation[selected]);host.replaceChildren(d)}
  const update=(folder,id,title)=>{const match=title.toLowerCase().includes(q);let n=0;for(const b of Array.from(folder.children).filter(b=>b.dataset.pipelineTab)){b.hidden=!!q&&!match&&!String(b.dataset.pipelineLabel).toLowerCase().includes(q);if(!b.hidden)n++;const on=active()&&selected===id&&section===b.dataset.pipelineTab;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}return n};
  if(showingOther){const folder=host.children[0],n=update(folder,selected,labels[selected]);folder.hidden=n===0;return n}
  return showingVideo&&video?update(video,'video','Video'):0;
 }
 async function readProjection(g){if(!projectionViews.includes(section))return;const requested=section;projection=null;const {r,j}=await request('/api/pipelines/'+encodeURIComponent(selected)+'/'+encodeURIComponent(run)+'/'+requested);if(g!==generation||!guard())return;if(r.status===401){authLost();return}if(!r.ok||j?.pipeline!==selected||j?.run!==run||j?.view!==requested||j?.revision!==detail?.revision||!j.data||typeof j.data!=='object')throw Error('Verified data unavailable. Refresh before retrying.');projection=j.data}
 async function readReport(step){if(!guard()||busy||!detail)return;const g=++generation;busy=true;error='';report=null;paint();try{const {r,j}=await request('/api/pipelines/'+encodeURIComponent(selected)+'/'+encodeURIComponent(run)+'/reports/'+encodeURIComponent(step));if(g!==generation||!guard())return;if(r.status===401){authLost();return}if(!r.ok||j?.pipeline!==selected||j?.run!==run||j?.step!==step||j?.revision!==detail.revision||typeof j.report!=='string'||j.sha256!==detail.steps[step]?.report_sha256)throw Error('Verified report unavailable.');report=j}catch(e){if(g===generation&&guard())error=e.message}finally{if(g===generation&&guard()){busy=false;paint()}}}
 async function refresh(){if(!guard()||busy||selected==='video')return;const g=++generation;busy=true;error='';paint();try{const {r,j}=await request('/api/pipelines');if(g!==generation||!guard())return;if(r.status===401){authLost();return}if(!r.ok)throw Error(j?.error||'Pipeline catalog unavailable.');const c=Array.isArray(j?.catalog)?j.catalog:j?.catalog?.pipelines??j?.pipelines;const rr=j?.runs;if(!Array.isArray(c)||!Array.isArray(rr))throw Error('Invalid pipeline response.');catalog=c;runs=rr;listHead=validCreatorHead(j.source_head)?j.source_head:'';creatorPauseCandidates.clear();creatorPauseEpoch++;loaded=true;if(run&&!runs.some(x=>x.pipeline===selected&&x.run===run)){run='';detail=null;detailCreator={};detailHead='';choices.clear()}if(run){await readDetail(g);if(g===generation&&guard())await readProjection(g)}}catch(e){if(g===generation&&guard()){runs=runs.map(({creator,...r})=>r);listHead=detailHead='';creatorPauseCandidates.clear();creatorPauseEpoch++;detailCreator={};error=e.message||'Refresh failed.'}}finally{if(g===generation&&guard()){busy=false;paint()}}}
 async function refreshRun(){if(!guard()||busy||!run)return;const g=++generation;busy=true;error='';projection=null;report=null;paint();try{await readDetail(g);if(g===generation&&guard())await readProjection(g)}catch(e){if(g===generation&&guard()){detailCreator={};detailHead='';error=e.message||'Run unavailable.'}}finally{if(g===generation&&guard()){busy=false;paint()}}}
 async function readDetail(g){const {r,j}=await request('/api/pipelines/'+encodeURIComponent(selected)+'/'+encodeURIComponent(run));if(g!==generation||!guard())return;if(r.status===401){authLost();return}if(!r.ok)throw Error(j?.error||'Run unavailable.');const s=j?.state??j?.run??j;if(!s||typeof s!=='object'||s.pipeline!==selected||s.run!==run||!Number.isInteger(s.revision)||!s.steps)throw Error('Invalid run response.');detail=s;detailHead=validCreatorHead(j.source_head)?j.source_head:'';detailCreator=Object.hasOwn(j,"creator")?{creator:j.creator}:{};for(const [step,agent] of choices){if(s.steps[step]?.state!=='pending'||canonicalAgent(s.steps[step]?.agent)===agent)choices.delete(step)}}
 async function choose(id){if(!id||busy||!guard())return;run=id;detail=null;detailCreator={};detailHead='';projection=null;report=null;choices.clear();const g=++generation;busy=true;error='';paint();try{await readDetail(g);if(g===generation&&guard())await readProjection(g)}catch(e){if(g===generation&&guard())error=e.message}finally{if(g===generation&&guard()){busy=false;paint()}}}
 async function mutate(path,body,keepChoices=false){if(!guard()||busy||!full()||['create','delete'].includes(body?.action))return;const g=++generation;busy=true;error='';paint();try{const {r,j}=await request(path,{...body,confirmed:true});if(g!==generation||!guard())return;if(r.status===401){authLost();return}if(!r.ok)throw Error(j?.error||'Commit failed. Refresh before retrying.');const s=j?.state??j?.run??j;if(!s||s.pipeline!==selected||!Number.isInteger(s.revision)||!s.steps)throw Error('Commit unconfirmed. Refresh before retrying.');detail=s;detailHead=validCreatorHead(j.source_head)?j.source_head:'';detailCreator=Object.hasOwn(j,"creator")?{creator:j.creator}:{};run=s.run;loaded=false;if(!keepChoices)choices.clear();busy=false;await refresh()}catch(e){if(g===generation&&guard()){error=e.message||'Request unconfirmed. Refresh before retrying.';detail=null}}finally{if(g===generation&&guard()){busy=false;paint()}}}
 function field(label,type='text'){const wrap=el('label',undefined,'field'),title=el('span',label),input=el(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;wrap.append(title,input);return {wrap,input}}
 function publicSafe(){const label=el('label',undefined,'notice universal-confirm'),input=el('input');input.type='checkbox';label.append(input,el('span','Public GitHub repository. I confirm this content is public-safe and contains no credentials, personal data, private metrics or restricted material.'));return {label,input}}

 function appendStageActions(row,s,st,endpoint){
  const revision=detail.revision,owner=actor,domain=selected,runId=run,epoch=generation;
  const ownsAction=()=>guard()&&full()&&!busy&&section==='dashboard'&&actor===owner&&selected===domain&&run===runId&&generation===epoch&&detail?.revision===revision;
  const ready=(s.dependsOn||[]).every(x=>detail.steps[x]?.state==='done'),actions=el('div',undefined,'universal-stage-actions');
  const submit=(text,fn)=>{const b=button(text,fn);b.className='btn universal-primary';return b};
  if(full()&&!busy&&st.state==='pending'&&ready&&st.agent&&s.approvalRequired&&!detail.approvals?.[s.id]){
   const f=field('Owner approval (exact text)'),safe=publicSafe();
   actions.append(f.wrap,safe.label,submit('Approve',()=>{if(!ownsAction())return;if(!safe.input.checked){error='Confirm approval is public-safe.';paint();return}if(f.input.value.trim())mutate(endpoint,{action:'approve',public_safe:true,step:s.id,quote:f.input.value.trim(),expected_revision:revision})}))
  }
  if(full()&&!busy&&st.state==='pending'&&st.agent&&ready&&(!s.approvalRequired||detail.approvals?.[s.id]))actions.append(submit('Record claim',()=>{if(ownsAction())mutate(endpoint,{action:'claim',step:s.id,agent:canonicalAgent(st.agent),expected_revision:revision})}));
  if(full()&&!busy&&st.state==='claimed'&&st.agent){
   const report=field('Task report','textarea'),safe=publicSafe();
   actions.append(report.wrap,safe.label,submit('Complete with report',()=>{if(!ownsAction())return;if(!safe.input.checked){error='Confirm report is public-safe.';paint();return}if(report.input.value.trim())mutate(endpoint,{action:'complete',public_safe:true,step:s.id,agent:canonicalAgent(st.agent),report:report.input.value.trim(),expected_revision:revision})}))
  }
  if(st.report_sha256)actions.append(el('p','Report SHA-256: '+st.report_sha256,'meta universal-digest'));
  if(actions.children.length)row.append(actions)
 }
 function universalMetric(label,value,hint){
  const c=el('div',undefined,'stat universal-metric');c.append(el('span',label,'metric-label'),el('strong',String(value),'metric-value'));if(hint)c.append(el('small',hint,'meta'));return c
 }
 function render(area){
  if(selected==='video'){renderVideo(area);return}
  const def=catalog.find(x=>x.id===selected);
  if(!authorized()||actor!==identity())return;
  const panel=el('section',undefined,'data-panel universal-panel'),bar=el('div',undefined,'panel-bar universal-panel-bar'),title=el('h2',undefined,'universal-panel-title'),glyph=el('span',undefined,'pipeline-nav-icon');
  glyph.setAttribute('aria-hidden','true');glyph.innerHTML=icons?.[selected]?.[section]||'';title.append(glyph,el('span',viewTitle(selected,section)));bar.append(title);
  const controls=el('div',undefined,'universal-toolbar');
  if(busy){const status=el('span','Syncing…','meta universal-sync');status.setAttribute('role','status');controls.append(status)}
  // The actual Portal owns a header refresh that calls this same operation.
  // Keep a local action only for hosts without that global control.
  if(!ctx.hasGlobalRefresh)controls.append(button('Refresh',()=>{ctx.refreshLifecycle?.();return refresh()},busy));
  if(controls.children.length)bar.append(controls);panel.append(bar);
  const body=el('div',undefined,'panel-body universal-body');panel.append(body);area.append(panel);
  if(error){const notice=el('p',error,'notice universal-error');notice.setAttribute('role','status');body.append(notice)}
  if(!def){body.append(el('p',loaded?'Definition unavailable.':'Framework data not loaded.','empty universal-empty'));return}
  if(def.description)body.append(el('p',def.description,'meta universal-description'));
  const relevant=runs.filter(x=>x.pipeline===selected),group=el('section',undefined,'universal-run-group'),heading=el('div',undefined,'universal-section-heading'),list=el('div',undefined,'run-list universal-run-list');
  heading.append(el('h3','Shared runs'),el('span',String(relevant.length),'universal-count'));group.append(heading);
  for(const r of relevant){
   const id=r.run;if(typeof id!=='string')continue;
   const row=el('div',undefined,'creator-run-choice universal-run-choice');
   row.dataset.selected=String(run===id);const pick=button(id,()=>choose(id),busy);pick.setAttribute('aria-pressed',String(run===id));
   row.append(pick,ctx.creatorBadge(r,selected,id,'portal-universal-list'));list.append(row)
  }
  if(relevant.length)group.append(list);else group.append(el('p','No recorded runs.','empty universal-empty'));
  body.append(group);
  if(section==='dashboard'){
   const metrics=el('div',undefined,'summary-grid universal-metrics'),count=Object.values(detail?.steps||{});
   const actual={runs:relevant.length,completed:detail?count.filter(s=>s.state==='done').length:'—',approvals:detail?Object.keys(detail.approvals||{}).length:'—'};
   const meaning={runs:'Recorded runs',completed:'Completed stages in selected run',approvals:'Approvals in selected run'};
   for(const m of def.metrics||[{key:'runs',label:'Runs'},{key:'completed',label:'Completed'},{key:'approvals',label:'Approvals'}])if(m.key in actual)metrics.append(universalMetric(m.label,actual[m.key],meaning[m.key]));
   if(metrics.children.length)body.append(metrics);
   const activity=el('section',undefined,'universal-stack');
   if(detail){
    const current=el('div',undefined,'universal-current');current.append(el('h3','Current run activity'),el('p',detail.run+' · Revision '+detail.revision,'meta'),ctx.creatorBadge(detailCreator,selected,detail.run,'portal-universal-current',detail.revision,detailHead));
    if(detail.objective)current.append(el('p',detail.objective,'meta'));activity.append(current)
   }else activity.append(el('h3','Workflow stages','universal-subheading'));
   const endpoint='/api/pipelines/'+encodeURIComponent(selected)+'/'+encodeURIComponent(run);
   for(const [i,s] of (detail?.definition?.stages||def.stages||[]).entries()){
    if(!detail){const row=el('article',undefined,'run universal-record');row.append(el('strong',s.label),el('span',s.role||'','meta'),el('p',s.deliverable,'meta'));activity.append(row);continue}
    const st=detail.steps?.[s.id]||{},row=ctx.activityRow({tag:'article',rowClass:'run',id:s.id,label:s.label,index:i,agent:Object.hasOwn(st,'agent')?labelAgent(st.agent):'Unavailable',icon:markAgent(st.agent),state:st.state,detail:s.deliverable});
    appendStageActions(row,s,st,endpoint);activity.append(row)
   }
   body.append(activity);const captured=generation,capturedRun=run,capturedRevision=detail?.revision;
   ctx.lifecycleControls?.(body,{pipeline:selected,definition:def,run:detail?.run,revision:capturedRevision,owns:()=>guard()&&full()&&!busy&&generation===captured&&run===capturedRun&&detail?.revision===capturedRevision});return
  }
  if(!detail){body.append(el('p','Select a run.','empty universal-empty'));return}
  const current=el('div',undefined,'universal-current'),stack=el('section',undefined,'universal-stack');
  current.append(el('h3',detail.run),el('p','Revision '+detail.revision,'meta'),ctx.creatorBadge(detailCreator,selected,detail.run,'portal-universal-current',detail.revision,detailHead));
  if(detail.objective)current.append(el('p',detail.objective,'meta'));body.append(current,stack);
  const stages=detail.definition?.stages||def.stages||[],endpoint='/api/pipelines/'+encodeURIComponent(selected)+'/'+encodeURIComponent(run);
  if(section==='assignments'){
   for(const s of stages){
    const st=detail.steps[s.id]||{},row=el('div',undefined,'assignment-row assignment-layout-row');
    row.dataset.assignmentState=st.state||'unknown';
    const identity=el('div',undefined,'assignment-layout-agent'),task=el('div',undefined,'assignment-layout-task'),controls=el('div',undefined,'assignment-layout-controls');
    task.append(el('strong',s.label),el('span',s.role||'','meta'));
    const choice=el('select');choice.setAttribute('aria-label',s.label+' assigned agent');
    for(const a of ['',...agents]){const op=el('option',a||'Unassigned');op.value=a;choice.append(op)}
    choice.value=choices.has(s.id)?choices.get(s.id)||'':canonicalAgent(st.agent)||'';choice.disabled=!full()||busy||st.state!=='pending';
    const markSlot=el('span',undefined,'pipeline-agent-slot'),firstMark=markAgent(choice.value);if(firstMark)markSlot.append(firstMark);
    const agentText=el('span',labelAgent(choice.value),'assignment-agent');identity.append(markSlot,agentText);
    row.append(identity,task,el('span',st.state||'unknown','assignment-layout-state'));
    choice.onchange=()=>{const val=choice.value||null,nextMark=markAgent(val);markSlot.replaceChildren(...(nextMark?[nextMark]:[]));agentText.textContent=labelAgent(val);if(val===(canonicalAgent(st.agent)||null))choices.delete(s.id);else choices.set(s.id,val);commit.disabled=!choices.size||!full()||busy;discard.disabled=!choices.size||busy};
    controls.append(choice);row.append(controls);stack.append(row)
   }
   const actionBar=el('div',undefined,'universal-actions'),commit=button('Commit assignments',()=>mutate(endpoint,{action:'assign',expected_revision:detail.revision,changes:Array.from(choices,([step,agent])=>({step,agent}))}),!full()||busy||!choices.size),discard=button('Discard changes',()=>{choices.clear();paint()},busy||!choices.size);
   commit.className='btn universal-primary';actionBar.append(commit,discard);body.append(actionBar);return
  }
  if(projectionViews.includes(section))renderProjection(stack,stages,endpoint)
 }
 function line(panel,label,value){const item=el('article',undefined,'run universal-record');item.append(el('strong',String(label)),el('p',String(value),'meta'));panel.append(item);return item}
 function renderProjection(panel,stages,endpoint){if(!projection){panel.append(el('p',busy?'Loading verified data…':'Verified data unavailable. Refresh.','empty'));return}const d=projection,stage=id=>stages.find(x=>x.id===id)?.label||id;
  const reportRows=()=>{for(const row of d.reports||[]){const card=line(panel,stage(row.step),'Verified SHA-256: '+row.sha256);card.append(button('View verified report',()=>readReport(row.step),busy))}if(!(d.reports||[]).length)panel.append(el('p','No verified reports yet.','empty'));if(report){const pre=el('pre',report.report,'notice');pre.style.whiteSpace='pre-wrap';pre.className='notice universal-report';panel.append(pre)}};
  if(section==='handoffs'){for(const edge of d.edges||[])line(panel,stage(edge.from)+' → '+stage(edge.to),edge.ready?'Upstream complete':'Awaiting upstream');panel.append(el('p','Ready stages: '+(d.ready||[]).map(stage).join(', '),'meta'));if(!(d.edges||[]).length)line(panel,'No dependencies','No recorded dependencies.');for(const event of d.events||[])line(panel,'Revision '+event.revision+' · '+event.action,shownEvent(event))}
  if(section==='recovery'){for(const item of d.blocked||[])line(panel,stage(item.step),item.reason+' · '+(item.dependencies||[]).map(stage).join(', '));for(const item of d.releasable||[]){const card=agentLine(panel,stage(item.step),item.agent,labelAgent(item.agent)+' · Claimed');if(full()) {const ack=el('label',undefined,'notice universal-confirm'),check=el('input');check.type='checkbox';ack.append(check,el('span','Return to pending and revoke prior approval.'));card.append(ack,button('Release claim',()=>{if(check.checked)mutate(endpoint,{action:'release',step:item.step,agent:canonicalAgent(item.agent),expected_revision:detail.revision})},busy))}}if(!(d.blocked||[]).length&&!(d.releasable||[]).length)line(panel,'No recovery needed','No blocked or releasable stages.')}
  if(section==='quality'||section==='review'){for(const gate of d.gates||[])line(panel,stage(gate.step),gate.required?(gate.approved?'Approved at revision '+gate.approval_revision:'Approval pending'):'No approval required');if(section==='quality'){for(const criterion of d.criteria||[])line(panel,stage(criterion.step)+' · '+criterion.role,criterion.deliverable);panel.append(el('p','Approval and report integrity do not establish quality.','meta'));reportRows()}else{for(const event of d.events||[])line(panel,'Revision '+event.revision+' · '+event.action,shownEvent(event));if(!(d.events||[]).length)line(panel,'No review events','No recorded events.');for(const [id,step] of Object.entries(detail.steps))if(step.report_sha256){const card=line(panel,stage(id),'Verified SHA-256: '+step.report_sha256);card.append(button('View verified report',()=>readReport(id),busy))}if(report){const pre=el('pre',report.report,'notice');pre.style.whiteSpace='pre-wrap';pre.className='notice universal-report';panel.append(pre)}}}
  if(section==='analytics'){const metrics=el('div',undefined,'summary-grid universal-metrics universal-analytics');for(const k of ['total','pending','claimed','done','assigned','approved','revision'])metrics.append(universalMetric(k[0].toUpperCase()+k.slice(1),d[k]??'—'));for(const [k,v] of Object.entries(d.events||{}))metrics.append(universalMetric(k+' events',v));panel.append(metrics)}
 }
 function renderVideo(area){
  if(!authorized()||actor!==identity())return;
  const panel=el('section',undefined,'data-panel universal-panel video-supplement'),bar=el('div',undefined,'panel-bar universal-panel-bar'),title=el('h2',undefined,'universal-panel-title'),glyph=el('span',undefined,'pipeline-nav-icon'),body=el('div',undefined,'panel-body universal-body');
  glyph.setAttribute('aria-hidden','true');glyph.innerHTML=videoIcons[section]||'';title.append(glyph,el('span',viewTitle('video',section)));bar.append(title);panel.append(bar,body);area.append(panel);
  const list=(ctx.videoRuns?.()||[]).filter(item=>typeof item?.name==='string'&&item.name),r=list.find(x=>x.name===videoRun)||list[0];
  if(!r){if(section==='quality')ctx.visualQuality?.(body,null);body.append(el('p','No recorded video runs.','empty universal-empty'));return}
  // Render a single verified creator for the currently displayed run. Options
  // intentionally show only run names; no repeated badge or duplicate avatar.
  const picker=el('details',undefined,'video-run-selector'),summary=el('summary',undefined,'video-run-selector-label'),name=el('span',r.name,'video-run-selector-name'),options=el('div',undefined,'video-run-options');
  summary.append(el('span','Run','video-run-selector-caption'),name);picker.append(summary);
  options.setAttribute('role','group');options.setAttribute('aria-label','Video runs');
  for(const item of list){
   const pick=button(item.name,()=>{if(!guard()||selected!=='video')return;videoRun=item.name;paint();area.querySelector?.('.video-run-selector summary')?.focus?.({preventScroll:true})});
   pick.setAttribute('aria-pressed',String(item.name===r.name));options.append(pick)
  }
  if(list.length>1){picker.append(options);body.append(picker)}
  const current=el('div',undefined,'universal-current video-run-current');
  current.append(el('p',r.name+' · '+r.format+' · Revision '+(r.revision??'unavailable'),'meta video-run-meta'),ctx.creatorBadge(r,'video',r.name,'portal-video-current',r.revision));body.append(current);
  if(section==='quality')ctx.visualQuality?.(body,r);const stack=el('div',undefined,'universal-stack video-records');body.append(stack);
  const steps=(r.steps||[]).map(s=>{const review=ctx.finalReview?.(r,s.id,s.state);return review&&review.state!==s.state?{...s,state:review.state}:s}),v7=r.version===7&&r.format==='short'||r.version===8&&r.format==='video'&&['topic','reference'].includes(r.route)||r.version===9&&r.format==='clip',graph=v7?Object.fromEntries(steps.map(x=>[x.id,{role:ctx.finalReview?.(r,x.id,x.state)?.label||({'01-reference':'Reference / Intake','02-voiceover':'Voiceover','03-production':'Production & QA','04-upload':'Upload','01-research':'Research','02-storyboard':'Storyboard','03-voiceover':'Voiceover','04-assembly':'Assembly','05-render':'Render & QA','06-upload':'Upload','01-autoclip':'AutoClip','02-upload':'Upload'})[x.id]||x.id,deps:Array.isArray(x.deps)?x.deps:[]}])):{},stage=id=>graph[id]?.role||id;
  if(section==='handoffs'){
   const review=ctx.finalReview?.(r);if(review)stack.append(el('p',review.message,review.blocked?'notice':'meta'));
   const draft=ctx.draftHandoff?.(r);if(draft)stack.append(el('p',draft.message,draft.blocked?'notice':'meta'));
   let n=0;for(const st of steps){for(const dep of graph[st.id]?.deps||[]){const up=steps.find(x=>x.id===dep);if(up){
    n++;const record=el('article',undefined,'run universal-record video-handoff'),path=el('strong',undefined,'video-handoff-path'),arrow=el('span','→','video-handoff-arrow');
    arrow.setAttribute('aria-hidden','true');path.append(el('span',stage(dep)),arrow,el('span',stage(st.id)));
    const blocked=!!(draft?.blocked&&draft.pending.includes(st.id)&&up.state==='done'),status=el('p',blocked?draft.message:up.state==='done'?'Upstream complete':'Upstream '+up.state,'meta video-handoff-status');status.dataset.complete=String(up.state==='done'&&!blocked);record.append(path,status);stack.append(record)
   }}}if(!n)line(stack,'No handoffs','No recorded dependency edges.')
  }
  if(section==='recovery'){const review=ctx.finalReview?.(r);if(review?.blocked)stack.append(el('p',review.message,'notice'));const draft=ctx.draftHandoff?.(r);if(draft?.blocked)stack.append(el('p',draft.message,'notice'));const attention=steps.filter(st=>['blocked','failed','claimed'].includes(st.state));for(const st of attention)agentLine(stack,stage(st.id),st.agent,st.state+' · '+labelAgent(st.agent));if(!attention.length&&!draft?.blocked)line(stack,'No stages need recovery','No blocked, failed or claimed stages.')}
  if(section==='quality'){const ids=v7?steps.map(s=>s.id):[];for(const st of steps.filter(x=>ids.includes(x.id)))agentLine(stack,stage(st.id),st.agent,st.state+' · '+labelAgent(st.agent));const review=ctx.finalReview?.(r);if(review)stack.append(el('p',review.message,review.blocked?'notice':'meta'));stack.append(el('p','Stage status only. Private reports and approvals are unavailable here.','meta'))}
  if(section==='analytics'){const metrics=el('div',undefined,'summary-grid universal-metrics universal-analytics');metrics.append(universalMetric('Total',steps.length));for(const st of ['pending','claimed','done','blocked'])metrics.append(universalMetric(st[0].toUpperCase()+st.slice(1),steps.filter(x=>x.state===st).length));metrics.append(universalMetric('Assigned',steps.filter(x=>x.agent&&x.agent!=='Unassigned').length));stack.append(metrics)}
 }
 function framework(){return selected==='video'?'Video Framework':(labels[selected]?labels[selected]+' Framework':'')}
 function isVideo(){return selected==='video'}
 function visualQualityActive(){return selected==='video'&&section==='quality'&&active()}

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
  if(!guard()||busy||selected==='video'||!validCreatorHead(listHead)||!runs.some(r=>r.pipeline===selected&&linkedCreator(r))&&!linkedCreator(detailCreator)&&!creatorPauseCandidates.has(selected))return null;
  return JSON.stringify([generation,actor,selected,section,run,listHead,detailHead,creatorPauseEpoch]);
 }
 function applyCreatorRefresh(data,capturedScope){
  if(!capturedScope||creatorRefreshScope()!==capturedScope)return false;
  const records=creatorRecords(data,listHead);
  if(records)creatorPauseCandidates.delete(selected);else creatorPauseCandidates.clear();
  runs=runs.map(r=>{if(records&&r.pipeline!==selected)return r;const {creator,...rest}=r;return {...rest,...(records?.get(r.pipeline+'/'+r.run)||{})}});
  detailCreator=detail&&detailHead===listHead&&records?records.get(selected+'/'+detail.run)||{}:{};
  ctx.updateCreatorBadges?.(({pipeline,run:requestedRun,slot})=>{
   if(pipeline!==selected)return null;
   if(slot==='portal-universal-list')return runs.find(r=>r.pipeline===pipeline&&r.run===requestedRun)||{};
   if(slot==='portal-universal-current'&&detail?.run===requestedRun)return detailCreator;
   return null;
  });
  return true;
 }
 function pauseCreatorRefresh(){
  if(!guard()){creatorPauseCandidates.clear()}else{
   for(const row of runs)if(linkedCreator(row))creatorPauseCandidates.add(row.pipeline);
   if(linkedCreator(detailCreator)&&selected!=='video')creatorPauseCandidates.add(selected);
  }
  creatorPauseEpoch++;
  runs=runs.map(({creator,...row})=>row);detailCreator={};
  ctx.updateCreatorBadges?.(()=>({}));
  return guard()&&validCreatorHead(listHead)&&creatorPauseCandidates.has(selected);
 }
 function suspend(){if(busy){generation++;busy=false;loaded=false;detail=null;detailCreator={};detailHead='';error='Refresh required.'}}return {syncNav,reset,suspend,render,refresh,framework,isVideo,visualQualityActive,pickWorkflow,setVideo,creatorRefreshScope,applyCreatorRefresh,pauseCreatorRefresh,lifecycleScope:()=>guard()&&selected!=='video'&&section==='dashboard'?JSON.stringify([selected,run,detail?.revision,listHead,detailHead]):null};
}
