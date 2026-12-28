// Pure browser-side pipeline workspace. Server remains the sole authority.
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
  const def=definition(),items=rows();let out=error?card('Pipeline unavailable','<p role="alert">'+esc(error)+'</p><button data-universal-action="refresh">Refresh</button>','span12'):'';
  if(!def)return out+card(loading?'Loading pipeline…':'Pipeline definition unavailable','<p class="meta">Verified catalog unavailable.</p>','span12');
  const selected=current&&current.pipeline===domain&&current.run===run?current:null,domainDef=selected?.definition||def;
  out+=card(domainDef.label||def.label,'<p class="meta">'+esc(domainDef.description||def.description)+'</p><div class="row"><strong>Runs</strong><button data-universal-action="refresh" '+(loading?'disabled':'')+'>Refresh</button></div><div class="creator-run-list" role="group" aria-label="Runs"><button type="button" class="creator-run-button" data-universal-action="select-run" data-universal-run="" aria-pressed="'+(!run)+'" '+(loading?'disabled':'')+'>Select a run</button>'+items.map(r=>'<button type="button" class="creator-run-button" data-universal-action="select-run" data-universal-run="'+esc(r.run)+'" aria-pressed="'+(r.run===run)+'" '+(loading?'disabled':'')+'><span>'+esc(r.objective||r.run)+'</span>'+deps.creatorBadge(r,domain,r.run,'console-universal-list')+'</button>').join('')+'</div>','span12');
  if(!selected){
   if(view==='dashboard')out+=card('Workflow stages',def.stages.map(s=>'<p><strong>'+esc(s.label)+'</strong> · '+esc(s.role)+'<br><small>'+esc(s.deliverable)+'</small></p>').join(''),'span12');
   if(writable()&&view==='dashboard')out+=card('Create run','<div class="universal-form"><label>Run ID<input id="universalId" pattern="[a-z0-9][a-z0-9-]{0,63}" maxlength="64" placeholder="my-run"></label><label>'+esc(def.objectiveLabel||'Objective')+'<textarea id="universalObjective" maxlength="4000"></textarea></label>'+def.inputFields.map(f=>'<label>'+esc(f.label)+(f.required?' *':'')+(f.type==='textarea'?'<textarea':'<input type="'+(f.type==='url'?'url':'text')+'"')+' data-universal-input="'+esc(f.id)+'" maxlength="4000"'+(f.required?' required':'')+'>'+ (f.type==='textarea'?'</textarea>':'')+'</label>').join('')+(domain==='builder'?'<label>Custom definition (optional JSON)<textarea id="universalDefinition" maxlength="30000" placeholder="Validated JSON definition"></textarea></label><label>Custom inputs (JSON matching inputFields; custom runs only)<textarea id="universalCustomInputs" maxlength="30000" placeholder="{}"></textarea></label>':'')+'<p class="meta">Public repository: no credentials, personal data, private files or private metrics.</p><label><input type="checkbox" id="universalCreateSafe"> I confirm inputs and approval quote are public-safe.</label><button class="primary" data-universal-action="create" '+(loading?'disabled':'')+'>Create</button></div>','span12');
   else out+=card('Select a run','<p class="meta">Select a run'+(writable()?' or create one in Dashboard.':'.')+'</p>','span12');return out
  }
  const counts={done:0,claimed:0,pending:0};for(const s of stages())if(stateOf(s.id).state in counts)counts[stateOf(s.id).state]++;
  if(view==='dashboard'){
   out+=card(selected.objective||selected.run,'<p class="meta">Revision '+esc(selected.revision)+'</p>'+deps.creatorBadge(detailCreator,domain,selected.run,'console-universal-current')+'<div class="stat-grid">'+Object.entries(counts).map(([k,v])=>'<div class="stat"><strong>'+v+'</strong><span>'+esc(k)+'</span></div>').join('')+'</div><p class="meta">Domain metrics: '+(domainDef.metrics||[]).map(m=>esc(m.label)).join(' · ')+'. Values require recorded evidence.</p>','span12');
   const binding=String(++dashboardToken);dashboardBinding={token:binding,key:context(),revision:selected.revision};
   out+=card('Deliverables','<p class="meta">Verified revision '+esc(selected.revision)+' · Recorded state only. No agent dispatch.</p>'+stages().map((s,i)=>{const st=stateOf(s.id),id=esc(s.id),actions=writable()&&!loading&&!uncertain?((s.approvalRequired&&!approved(s.id)&&st.state==='pending'&&!!st.agent&&s.dependsOn.every(id=>stateOf(id).state==='done')?'<button data-universal-dashboard="'+binding+'" data-universal-action="approve" data-step="'+id+'">Approve</button>':'')+(ready(s)?'<button data-universal-dashboard="'+binding+'" data-universal-action="claim" data-step="'+id+'">Record claim</button>':'')+(st.state==='claimed'?'<label>Completion report<textarea data-universal-report="'+id+'" maxlength="30000"></textarea></label><p class="meta">Public repository: sanitized evidence only; no private data.</p><label><input type="checkbox" data-universal-complete-safe="'+id+'"> I confirm the report is public-safe.</label><button data-universal-dashboard="'+binding+'" data-universal-action="complete" data-step="'+id+'">Record completion</button>':'')):'';
    return deps.activityRow({rowClass:'universal-stage',id:s.id,label:s.label,index:i,agent:Object.hasOwn(selected.steps?.[s.id]||{},'agent')?(agentLabel(st.agent)||'Unassigned'):'Unavailable',state:st.state,detail:s.deliverable+(st.report_sha256?' · Evidence recorded':'')},false,actions)}).join(''),'span12');return out
  }
  if(view==='assignments'){
   out+=card('Agent assignments','<p class="meta">Selections stay local until Commit. One revision; no agent dispatch.</p>'+stages().map(s=>{const st=stateOf(s.id),a=draft.has(s.id)?draft.get(s.id):st.agent;return '<div class="universal-stage assignment-layout-row" data-assignment-state="'+esc(st.state)+'"><div class="assignment-layout-agent">'+agentMark(a)+'</div><div class="assignment-layout-task"><strong>'+esc(s.label)+'</strong><p class="meta">'+esc(s.role)+'</p></div><span class="assignment-layout-state">'+esc(st.state)+'</span><div class="assignment-layout-controls"><select aria-label="'+esc(s.label)+' agent" data-universal-agent="'+esc(s.id)+'" '+(!writable()||st.state!=='pending'||loading||uncertain?'disabled':'')+'><option value="">Unassigned</option>'+roster.map(x=>'<option '+(x===a?'selected ':'')+'value="'+esc(x)+'">'+esc(x)+'</option>').join('')+'</select></div></div>'}).join('')+(writable()?'<div class="button-row"><button class="primary" data-universal-action="assign" '+(!draft.size||loading||uncertain?'disabled':'')+'>Commit '+(draft.size?'('+draft.size+')':'')+'</button><button data-universal-action="discard" '+(!draft.size||loading?'disabled':'')+'>Discard</button></div>':'')+'<p class="meta" role="status">'+(uncertain?'Write unverified. Refresh before retrying.':'')+'</p>','span12');return out
  }
  const label=id=>stages().find(s=>s.id===id)?.label||id;
  const eventRows=events=>(events||[]).map(e=>row(e.action||e.type||'Event',Object.entries(e).filter(([k,v])=>k!=='action'&&k!=='type'&&['string','number','boolean'].includes(typeof v)).map(([k,v])=>k+': '+(k==='agent'?agentLabel(v):v)).join(' · '))).join('');
  const row=(title,body)=>'<div class="universal-stage"><div><strong>'+esc(title)+'</strong><p class="meta">'+esc(body)+'</p></div></div>';
  const none=message=>'<p class="meta">'+esc(message)+'</p>';
  const reportList=reports=>(reports||[]).map(r=>'<div class="universal-stage"><div><strong>'+esc(label(r.step))+'</strong><p class="meta">Verified SHA-256 '+esc(r.sha256)+'</p></div><button data-universal-action="report" data-step="'+esc(r.step)+'">Read evidence</button></div>').join('')||none('No completion evidence recorded.');
  const reportBody=report?card('Verified completion evidence','<p class="meta">'+esc(label(report.step))+' · Revision '+esc(report.revision)+'</p><pre class="universal-report-body">'+esc(report.report)+'</pre>','span12'):'';
  const gates=(items=[])=>items.map(g=>{const st=stateOf(g.step),s=stages().find(x=>x.id===g.step);const approval=writable()&&!loading&&!uncertain&&g.required&&!g.approved&&s&&st.state==='pending'&&!!st.agent&&s.dependsOn.every(id=>stateOf(id).state==='done')?'<button data-universal-action="approve" data-step="'+esc(g.step)+'">Approve</button>':'';return '<div class="universal-stage"><div><strong>'+esc(label(g.step))+'</strong><p class="meta">'+esc(g.required?(g.approved?'Approval recorded':'Approval required'):'No approval required')+' · '+agentMark(g.agent||st.agent)+'</p></div>'+approval+'</div>'}).join('')||none('No quality gates recorded.');
  if(supplement.has(view)){
   if(!projection)return out+card('Verified '+view,none(error?'Refresh this view.':'Loading verified data…'),'span12');
   if(view==='handoffs')return out+card('Dependency handoffs',(projection.edges||[]).map(e=>row(label(e.from)+' → '+label(e.to),e.ready?'Dependency completed':'Waiting for prerequisite')).join('')||none('No dependency edges.'),'span12')+card('Ready stages',(projection.ready||[]).map(id=>row(label(id),'Ready for claim')).join('')||none('No ready stages.'),'span12')+card('Claim and handoff history',eventRows(projection.events||(selected.events||[]).filter(e=>['claim','complete','release'].includes(e.action)))||none('No handoff events recorded.'),'span12');
   if(view==='recovery')return out+card('Blocked stages',(projection.blocked||[]).map(b=>row(label(b.step),String(b.reason)+' · '+(b.dependencies||[]).map(label).join(', '))).join('')||none('No blocked stages.'),'span12')+card('Recover claimed stages',(projection.releasable||[]).map(r=>'<div class="universal-stage"><div><strong>'+esc(label(r.step))+'</strong><p class="meta">'+agentMark(r.agent)+' · Claimed</p></div>'+(writable()&&!loading&&!uncertain?'<button data-universal-action="release" data-step="'+esc(r.step)+'">Release claim</button>':'')+'</div>').join('')||none('No claimed stages to recover.'),'span12');
   if(view==='quality')return out+card('Quality gates',none('Approval authorizes work; it is not a test result.')+gates(projection.gates),'span12')+card('Pinned quality deliverables',(projection.criteria||stages().map(s=>({step:s.id,deliverable:s.deliverable,role:s.role}))).map(s=>row(label(s.step),s.role+' · '+s.deliverable+' · '+(stateOf(s.step).state==='done'?'Completion recorded':'Not completed'))).join(''),'span12')+card('Verified completion evidence',none('Hash verifies integrity, not report accuracy.')+reportList(projection.reports),'span12')+reportBody;
   if(view==='review')return out+card('Approval review',gates(projection.gates),'span12')+card('Run event ledger',eventRows(projection.events)||none('No recorded events.'),'span12')+card('Completion evidence',reportList(stages().filter(s=>stateOf(s.id).report_sha256).map(s=>({step:s.id,sha256:stateOf(s.id).report_sha256}))), 'span12')+reportBody;
   if(view==='analytics')return out+card('Recorded run totals','<div class="stat-grid">'+['total','pending','claimed','done','assigned','approved','revision'].map(k=>'<div class="stat"><strong>'+esc(projection[k]??'—')+'</strong><span>'+k+'</span></div>').join('')+'</div>','span12')+card('Recorded event totals','<div class="stat-grid">'+Object.entries(projection.events||{}).map(([k,v])=>'<div class="stat"><strong>'+esc(v)+'</strong><span>'+esc(k)+'</span></div>').join('')+'</div><p class="meta">Verified run counts only.</p>','span12');
  }
  return out
 }
 async function mutation(action,extra,explicitRun){
  if(!visible()||!writable()||loading||uncertain)return;
  const target=explicitRun||run;if(!target)return;
  const key=context(),revision=action==='create'?0:current?.revision;if(!Number.isInteger(revision))return;
  loading=true;error='';paint();
  try{const x=await response('/api/pipelines/'+encodeURIComponent(domain)+'/'+encodeURIComponent(target),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,confirmed:true,expected_revision:revision,...extra})});
   if(!owns(key))return;
   if(!['committed','unchanged'].includes(x.publication)||x.state?.pipeline!==domain||x.state?.run!==target)throw Error('Mutation response was not verified');
   current=x.state;detailHead=validCreatorHead(x.source_head)?x.source_head:'';creatorReadEpoch++;detailCreator=Object.hasOwn(x,'creator')?{creator:x.creator}:{};projection=report=null;run=target;draft.clear();uncertain=false;loading=false;toast('Revision '+current.revision+' verified');if(action==='create'){catalog=null;await load(true)}if(supplement.has(view))await loadProjection();paint();
  }catch(e){if(owns(key)){error=e.message;uncertain=true;toast(error)}}finally{if(owns(key)){loading=false;paint()}}
 }
 async function change(e){if(!visible())return false;const t=e.target;const step=t.dataset.universalAgent;if(step&&writable()&&!loading&&!uncertain&&stateOf(step).state==='pending'){const a=t.value||null;if(a===(stateOf(step).agent||null))draft.delete(step);else if(a===null||roster.includes(a))draft.set(step,a);paint();return true}return false}
 async function click(b){const action=b.dataset.universalAction;if(!action||!visible())return false;
  if(action==='select-run'){const id=b.dataset.universalRun;if(loading||typeof id!=='string'||(id!==''&&!runs.some(r=>r.pipeline===domain&&r.run===id)))return true;if(id===run&&current)return true;resetRun();run=id;await loadRun();paint();return true}
  if(action==='refresh'){if(loading)return true;error='';await load(true,true);if(!run)uncertain=false;return true}
  if(action==='report'){await openReport(b.dataset.step);return true}
  if(!writable()||loading||uncertain)return true;
  if(['approve','claim','complete'].includes(action)&&(view==='dashboard'||b.dataset.universalDashboard!==undefined)){if(view!=='dashboard'||!dashboardBinding||b.dataset.universalDashboard!==dashboardBinding.token||dashboardBinding.key!==context()||dashboardBinding.revision!==current?.revision)return true}
  if(action==='discard'){draft.clear();paint();return true}
  if(action==='create'){const id=el('universalId')?.value.trim(),objective=el('universalObjective')?.value.trim(),inputs={};
   if(!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id||'')||!objective){toast('Valid run ID and objective required.');return true}
   const definitionText=domain==='builder'?el('universalDefinition')?.value.trim():'';let customDef;if(definitionText){try{customDef=JSON.parse(definitionText);const values=JSON.parse(el('universalCustomInputs')?.value.trim()||'{}');if(!customDef||Array.isArray(customDef)||typeof customDef!=='object'||!values||Array.isArray(values)||typeof values!=='object'||!Array.isArray(customDef.inputFields))throw Error();for(const [k,v] of Object.entries(values)){if(typeof v!=='string')throw Error();inputs[k]=v}for(const f of customDef.inputFields)if(f.required&&!inputs[f.id]?.trim()){toast('Required custom input: '+f.label);return true}}catch{toast('Valid definition and input JSON objects required.');return true}}else for(const f of definition().inputFields){const x=[...document.querySelectorAll('[data-universal-input]')].find(v=>v.dataset.universalInput===f.id);inputs[f.id]=x?.value.trim()||'';if(f.required&&!inputs[f.id]){toast('Required: '+f.label);return true}}
   if(!el('universalCreateSafe')?.checked){toast('Confirm inputs are safe for public release.');return true}const quote=prompt('Enter exact public-safe authorization for '+id+'.');if(quote?.trim()){await mutation('create',{objective,inputs,quote:quote.trim(),public_safe:true,...(customDef?{definition:customDef}:{})},id)}return true}
  if(!current)return true;
  if(action==='assign'){if(draft.size&&confirm('Commit '+draft.size+' selected changes to GitHub?'))await mutation('assign',{changes:[...draft].map(([step,agent])=>({step,agent}))});return true}
  const step=b.dataset.step,stage=stages().find(s=>s.id===step),st=stateOf(step);if(!stage)return true;
  if(action==='approve'){const quote=prompt('Enter exact public-safe approval for '+stage.label+'.');if(quote?.trim()&&confirm('Publish this public-safe approval to GitHub?'))await mutation('approve',{step,quote:quote.trim(),public_safe:true})}
  if(action==='release'&&st.state==='claimed'&&confirm('Release '+stage.label+' claim and requeue? Approval will clear.'))await mutation('release',{step,agent:st.agent});
  if(action==='claim'&&ready(stage)&&confirm('Record claim for '+st.agent+'? Does not dispatch agents.'))await mutation('claim',{step,agent:st.agent});
  if(action==='complete'&&st.state==='claimed'){const report=[...document.querySelectorAll('[data-universal-report]')].find(x=>x.dataset.universalReport===step)?.value.trim();if(!report){toast('Completion evidence required.');return true}const safe=[...document.querySelectorAll('[data-universal-complete-safe]')].find(x=>x.dataset.universalCompleteSafe===step);if(!safe?.checked){toast('Confirm report is safe for public release.');return true}if(confirm('Record completion and publish public-safe report to GitHub?'))await mutation('complete',{step,agent:st.agent,report,public_safe:true})}
  return true
 }
 return {clear,enter,render,click,change,isTab,creatorRefreshScope,applyCreatorRefresh,refresh:()=>load(true),busy:()=>loading}
}
