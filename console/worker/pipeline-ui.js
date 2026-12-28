// Pure browser-side pipeline workspace. Server remains the sole authority.
export function createPipelineDesk(deps){
 const {esc,card,toast,readable,writable,scope,eligible,tab,paint}=deps;
 const roster=['ChatGPT','Claude','Gemini','Muse/Subhajit'];
 let catalog=null,runs=[],current=null,draft=new Map(),epoch=0,loading=false,error='',domain='',run='',view='dashboard',uncertain=false;
 const isTab=name=>/^pipeline:[a-z0-9-]+:(dashboard|assignments|controls)$/.test(name);
 const context=()=>[scope(),domain,run,view,epoch].join('|');
 function clear(){epoch++;catalog=null;runs=[];current=null;draft.clear();loading=false;error='';domain=run='';uncertain=false}
 function resetRun(){epoch++;current=null;draft.clear();uncertain=false;error='';loading=false}
 function sourceURL(){return '/api/pipelines/'+encodeURIComponent(domain)+'/'+encodeURIComponent(run)}
 async function response(path,options={}){
  const r=await fetch(path,{cache:'no-store',...options});const x=await r.json();
  if(!r.ok)throw Error(x.error||'Pipeline request unavailable ('+r.status+')');return x
 }
 function visible(){return readable()&&eligible()&&isTab(tab())}
 function owns(key){return visible()&&context()===key}
 async function load(force=false){
  if(!visible()||loading||(!force&&catalog))return;
  loading=true;error='';const key=context();
  try {const x=await response('/api/pipelines');if(!owns(key))return;
   catalog=x.catalog?.pipelines||[];runs=Array.isArray(x.runs)?x.runs:[];
   if(run&&!runs.some(r=>r.pipeline===domain&&r.run===run)){run='';current=null}
   if(run&&!current)await loadRun();
  }catch(e){if(owns(key))error=e.message}finally{if(owns(key)){loading=false;paint()}}
 }
 async function loadRun(){
  if(!visible()||!run)return;const key=context();error='';
  try{const x=await response(sourceURL());if(!owns(key))return;if(!x.state||x.state.pipeline!==domain||x.state.run!==run)throw Error('Invalid pipeline state');current=x.state;for(const [id,a] of draft){const st=stateOf(id);if(st.state!=='pending'||(st.agent||null)===a)draft.delete(id)}uncertain=false}
  catch(e){if(owns(key)){error=e.message;uncertain=true;current=null}}
 }
 function enter(name){if(!isTab(name)||!readable())return;const [,id,page]=name.split(':');
  if(id!==domain){resetRun();domain=id;run='';}
  if(view!==page){epoch++;loading=false;view=page}
  if(!catalog)void load();
 }
 function definition(){return catalog?.find(p=>p.id===domain)}
 function rows(){return runs.filter(r=>r.pipeline===domain)}
 function stages(){return current?.definition?.stages||definition()?.stages||[]}
 function stateOf(id){return current?.steps?.[id]||{}}
 function approved(id){return !!current?.approvals?.[id]}
 function ready(stage){const s=stateOf(stage.id);return s.state==='pending'&&!!s.agent&&stage.dependsOn.every(id=>stateOf(id).state==='done')&&(!stage.approvalRequired||approved(stage.id))}
 function el(id){return document.getElementById(id)}
 function render(){
  if(!readable())return card('Access unavailable','<p class="meta">You do not have permission to read this pipeline.</p>','span12');
  const def=definition(),items=rows();let out=error?card('Pipeline unavailable','<p role="alert">'+esc(error)+'</p><button data-universal-action="refresh">Retry / refresh</button>','span12'):'';
  if(!def)return out+card(loading?'Loading pipeline…':'Pipeline definition unavailable','<p class="meta">Only verified catalog entries are shown.</p>','span12');
  const selected=current&&current.pipeline===domain&&current.run===run?current:null,domainDef=selected?.definition||def;
  out+=card(domainDef.label||def.label,'<p class="meta">'+esc(domainDef.description||def.description)+'</p><div class="button-row"><label class="universal-label">Run<select id="universalRun"><option value="">Select a run</option>'+items.map(r=>'<option value="'+esc(r.run)+'" '+(r.run===run?'selected':'')+'>'+esc(r.objective||r.run)+'</option>').join('')+'</select></label><button data-universal-action="refresh" '+(loading?'disabled':'')+'>Refresh</button></div>','span12');
  if(!selected){
   if(view==='dashboard')out+=card('Workflow stages',def.stages.map(s=>'<p><strong>'+esc(s.label)+'</strong> · '+esc(s.role)+'<br><small>'+esc(s.deliverable)+'</small></p>').join(''),'span12');
   if(writable()&&view==='controls')out+=card('Create run','<div class="universal-form"><label>Run ID<input id="universalId" pattern="[a-z0-9][a-z0-9-]{0,63}" maxlength="64" placeholder="my-run"></label><label>'+esc(def.objectiveLabel||'Objective')+'<textarea id="universalObjective" maxlength="4000"></textarea></label>'+def.inputFields.map(f=>'<label>'+esc(f.label)+(f.required?' *':'')+(f.type==='textarea'?'<textarea':'<input type="'+(f.type==='url'?'url':'text')+'"')+' data-universal-input="'+esc(f.id)+'" maxlength="4000"'+(f.required?' required':'')+'>'+ (f.type==='textarea'?'</textarea>':'')+'</label>').join('')+(domain==='builder'?'<label>Custom workflow definition (optional JSON)<textarea id="universalDefinition" maxlength="30000" placeholder="Paste a validated custom workflow definition"></textarea></label><label>Custom input values (JSON object matching definition inputFields; ignored for standard runs)<textarea id="universalCustomInputs" maxlength="30000" placeholder="{}"></textarea></label>':'')+'<p class="meta">This repository is public. Use public-safe objectives and inputs only. Never include credentials, personal details, private files, or private metrics.</p><label><input type="checkbox" id="universalCreateSafe"> I confirm these inputs and approval quote are public-safe.</label><button class="primary" data-universal-action="create" '+(loading?'disabled':'')+'>Create confirmed run</button></div>','span12');
   else out+=card('Select a run','<p class="meta">Use the run selector'+(writable()?' or open Controls to create one.':'.')+'</p>','span12');return out
  }
  const counts={done:0,claimed:0,pending:0};for(const s of stages())if(stateOf(s.id).state in counts)counts[stateOf(s.id).state]++;
  if(view==='dashboard'){
   out+=card(selected.objective||selected.run,'<p class="meta">Revision '+esc(selected.revision)+'</p><div class="stat-grid">'+Object.entries(counts).map(([k,v])=>'<div class="stat"><strong>'+v+'</strong><span>'+esc(k)+'</span></div>').join('')+'</div><p class="meta">Domain metrics: '+(domainDef.metrics||[]).map(m=>esc(m.label)).join(' · ')+'. No measured values available unless recorded in evidence.</p>','span12');
   out+=card('Deliverables',stages().map(s=>'<p><strong>'+esc(s.label)+'</strong> · '+esc(stateOf(s.id).state||'unknown')+'<br><small>'+esc(s.deliverable)+(stateOf(s.id).report_sha256?' · Evidence recorded':'')+'</small></p>').join(''),'span12');return out
  }
  if(view==='assignments'){
   out+=card('Agent assignments','<p class="meta">Selections are local until Commit. One confirmed batch writes one revision; no agent is automatically dispatched.</p>'+stages().map(s=>{const st=stateOf(s.id),a=draft.has(s.id)?draft.get(s.id):st.agent;return '<div class="universal-stage"><div><strong>'+esc(s.label)+'</strong><p class="meta">'+esc(s.role)+' · '+esc(st.state)+'</p></div><select aria-label="'+esc(s.label)+' agent" data-universal-agent="'+esc(s.id)+'" '+(!writable()||st.state!=='pending'||loading||uncertain?'disabled':'')+'><option value="">Unassigned</option>'+roster.map(x=>'<option '+(x===a?'selected ':'')+'value="'+esc(x)+'">'+esc(x)+'</option>').join('')+'</select></div>'}).join('')+(writable()?'<div class="button-row"><button class="primary" data-universal-action="assign" '+(!draft.size||loading||uncertain?'disabled':'')+'>Commit '+(draft.size?'('+draft.size+')':'')+'</button><button data-universal-action="discard" '+(!draft.size||loading?'disabled':'')+'>Discard</button></div>':'')+'<p class="meta" role="status">'+(uncertain?'Refresh before retrying; the previous write was not verified.':'')+'</p>','span12');return out
  }
  return out+card('Workflow controls',stages().map(s=>{const st=stateOf(s.id),id=esc(s.id),actions=writable()&&!loading&&!uncertain?((s.approvalRequired&&!approved(s.id)&&st.state==='pending'&&!!st.agent&&s.dependsOn.every(id=>stateOf(id).state==='done')?'<button data-universal-action="approve" data-step="'+id+'">Approve</button>':'')+(ready(s)?'<button data-universal-action="claim" data-step="'+id+'">Record claim</button>':'')+(st.state==='claimed'?'<label>Completion report<textarea data-universal-report="'+id+'" maxlength="30000"></textarea></label><p class="meta">Report is published to the public repository; use only sanitized public-safe evidence.</p><label><input type="checkbox" data-universal-complete-safe="'+id+'"> Report is public-safe.</label><button data-universal-action="complete" data-step="'+id+'">Record completion</button>':'')):'';
    return '<div class="universal-stage control"><div><strong>'+esc(s.label)+'</strong><p class="meta">'+esc(s.deliverable)+' · '+esc(st.agent||'Unassigned')+' · '+esc(st.state||'unknown')+'</p></div>'+actions+'</div>'}).join(''),'span12')
 }
 async function mutation(action,extra,explicitRun){
  if(!visible()||!writable()||loading||uncertain)return;
  const target=explicitRun||run;if(!target)return;
  const key=context(),revision=action==='create'?0:current?.revision;if(!Number.isInteger(revision))return;
  loading=true;error='';paint();
  try{const x=await response('/api/pipelines/'+encodeURIComponent(domain)+'/'+encodeURIComponent(target),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,confirmed:true,expected_revision:revision,...extra})});
   if(!owns(key))return;
   if(!['committed','unchanged'].includes(x.publication)||x.state?.pipeline!==domain||x.state?.run!==target)throw Error('Mutation response was not verified');
   current=x.state;run=target;draft.clear();uncertain=false;catalog=null;loading=false;toast('Pipeline revision '+current.revision+' verified');await load(true);
  }catch(e){if(owns(key)){error=e.message;uncertain=true;toast(error)}}finally{if(owns(key)){loading=false;paint()}}
 }
 async function change(e){if(!visible())return false;const t=e.target;if(t.id==='universalRun'){resetRun();run=t.value;await loadRun();paint();return true}const step=t.dataset.universalAgent;if(step&&writable()&&!loading&&!uncertain&&stateOf(step).state==='pending'){const a=t.value||null;if(a===(stateOf(step).agent||null))draft.delete(step);else if(a===null||roster.includes(a))draft.set(step,a);paint();return true}return false}
 async function click(b){const action=b.dataset.universalAction;if(!action||!visible())return false;
  if(action==='refresh'){if(loading)return true;error='';await load(true);if(run){await loadRun();paint()}else uncertain=false;return true}
  if(!writable()||loading||uncertain)return true;
  if(action==='discard'){draft.clear();paint();return true}
  if(action==='create'){const id=el('universalId')?.value.trim(),objective=el('universalObjective')?.value.trim(),inputs={};
   if(!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id||'')||!objective){toast('Use a valid run ID and objective.');return true}
   const definitionText=domain==='builder'?el('universalDefinition')?.value.trim():'';let customDef;if(definitionText){try{customDef=JSON.parse(definitionText);const values=JSON.parse(el('universalCustomInputs')?.value.trim()||'{}');if(!customDef||Array.isArray(customDef)||typeof customDef!=='object'||!values||Array.isArray(values)||typeof values!=='object'||!Array.isArray(customDef.inputFields))throw Error();for(const [k,v] of Object.entries(values)){if(typeof v!=='string')throw Error();inputs[k]=v}for(const f of customDef.inputFields)if(f.required&&!inputs[f.id]?.trim()){toast('Required custom input: '+f.label);return true}}catch{toast('Provide valid custom workflow and input JSON objects.');return true}}else for(const f of definition().inputFields){const x=[...document.querySelectorAll('[data-universal-input]')].find(v=>v.dataset.universalInput===f.id);inputs[f.id]=x?.value.trim()||'';if(f.required&&!inputs[f.id]){toast('Required: '+f.label);return true}}
   if(!el('universalCreateSafe')?.checked){toast('Confirm public-safe inputs first.');return true}const quote=prompt('Enter your exact public-safe authorization to create '+id+'.');if(quote?.trim()){await mutation('create',{objective,inputs,quote:quote.trim(),public_safe:true,...(customDef?{definition:customDef}:{})},id)}return true}
  if(!current)return true;
  if(action==='assign'){if(draft.size&&confirm('Commit '+draft.size+' selected changes to GitHub?'))await mutation('assign',{changes:[...draft].map(([step,agent])=>({step,agent}))});return true}
  const step=b.dataset.step,stage=stages().find(s=>s.id===step),st=stateOf(step);if(!stage)return true;
  if(action==='approve'){const quote=prompt('Enter your exact public-safe approval for '+stage.label+'.');if(quote?.trim()&&confirm('Publish this public-safe approval to GitHub?'))await mutation('approve',{step,quote:quote.trim(),public_safe:true})}
  if(action==='claim'&&ready(stage)&&confirm('Record actual claim for '+st.agent+'? This does not dispatch an agent.'))await mutation('claim',{step,agent:st.agent});
  if(action==='complete'&&st.state==='claimed'){const report=[...document.querySelectorAll('[data-universal-report]')].find(x=>x.dataset.universalReport===step)?.value.trim();if(!report){toast('Actual completion evidence is required.');return true}const safe=[...document.querySelectorAll('[data-universal-complete-safe]')].find(x=>x.dataset.universalCompleteSafe===step);if(!safe?.checked){toast('Confirm public-safe report first.');return true}if(confirm('Record actual completion and public-safe report to GitHub?'))await mutation('complete',{step,agent:st.agent,report,public_safe:true})}
  return true
 }
 return {clear,enter,render,click,change,isTab,refresh:()=>load(true),busy:()=>loading}
}
