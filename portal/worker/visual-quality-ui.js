// Browser-only private visual-quality selection. No provider URLs or raw source
// analysis are read by this view; changes become effective only on run creation.
export const visualQualityCss=`
.visual-quality{min-width:0;max-width:100%;display:grid;gap:12px}
.visual-quality h2,.visual-quality h3,.visual-quality p{margin:0;overflow-wrap:anywhere}
.visual-quality h3{font-size:15px;font-weight:600}
.visual-quality .vq-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.visual-quality .vq-grid button{text-align:left;display:grid;gap:4px;min-width:0;min-height:54px;padding:10px;border:1px solid #393939;background:#111;color:#f0f0f0;border-radius:8px;white-space:normal;overflow-wrap:anywhere}
.visual-quality .vq-grid button[aria-pressed=true]{border-color:#ffdf43;background:#191919;color:#ffdf43}
.visual-quality .vq-grid small,.visual-quality .vq-help{color:#aaa;font-size:12px;line-height:1.45}
.visual-quality .vq-controls{display:grid;gap:6px;min-width:0}
.visual-quality select,.visual-quality input:not([type=checkbox]){width:100%;min-width:0;max-width:100%;box-sizing:border-box;font:inherit;font-size:16px;color:#f0f0f0;background:#111;border:1px solid #393939;border-radius:6px;padding:8px;min-height:40px}
.visual-quality .vq-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.visual-quality .vq-confirm{display:flex;gap:8px;align-items:flex-start;font-size:12px;color:#aaa}
.visual-quality .vq-confirm input{accent-color:#ffdf43;width:17px;height:17px;flex:none}
.visual-quality .vq-status{color:#aaa;font-size:12px;line-height:1.45}
.visual-quality .vq-status[data-error=true]{color:#f08a8a}
.visual-quality .vq-divider{border-top:1px solid #292929;padding-top:12px}
@media(max-width:480px){.visual-quality .vq-grid{grid-template-columns:1fr}.visual-quality button,.visual-quality select,.visual-quality input:not([type=checkbox]){min-height:44px}}
`;
export function createVisualQualityUI(deps){
 const doc=deps.document||document,head=/^[a-f0-9]{40}$/,idPattern=/^[a-f0-9]{32}$/,hash=/^[a-f0-9]{64}$/,levels=['low','medium','high'],label=level=>level[0].toUpperCase()+level.slice(1);
 const effort={low:'Focused · shorter',medium:'Balanced · moderate',high:'Extensive · longer'};
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n};
 let identity=null,epoch=0,host=null,current=null,styles=null,sources=null,flight=null,choice=null,source='',name='',confirmed=false,status='',error=false,saveBusy=false;
 function identityNow(){return deps.readable()?deps.identity():null}
 function reset(){epoch++;flight?.abort();flight=null;identity=identityNow();host=null;current=null;styles=sources=null;choice=null;source=name='';confirmed=false;status='';error=false;saveBusy=false}
 function sync(){if(identity!==identityNow())reset();if(!deps.active()){host=null;if(flight){epoch++;flight.abort();flight=null;saveBusy=false;styles=sources=null}}}
 function owns(at){return at===epoch&&identity!==null&&identity===identityNow()&&deps.active()&&deps.writable()}
 const validName=value=>typeof value==='string'&&value===value.trim()&&value.length>0&&new TextEncoder().encode(value).length<=70&&!/[\u0000-\u001f\u007f]/.test(value);
 function normalizeStyle(x){return x&&idPattern.test(x.style_id||'')&&hash.test(x.style_sha256||'')&&validName(x.name)?{style_id:x.style_id,name:x.name}:null}
 function selected(){sync();return deps.writable()&&choice?{...choice}:null}
 function rowLabel(r){
  const q=r?.visual_quality;
  if(q?.mode==='effort'&&levels.includes(q.level))return 'Effort: '+label(q.level)+' · '+effort[q.level];
  if(q?.mode==='saved_style'&&idPattern.test(q.style_id||''))return 'Saved Rea Video style'+(styles?.find(s=>s.style_id===q.style_id)?' · '+styles.find(s=>s.style_id===q.style_id).name:'');
  return 'Workflow default';
 }
 function selectField(title,options,value,change){const wrap=el('label',undefined,'vq-controls'),caption=el('span',title,'vq-help'),n=el('select');n.setAttribute('aria-label',title);for(const [id,text] of options){const o=el('option',text);o.value=id;n.append(o)}n.value=value;n.onchange=()=>change(n.value);wrap.append(caption,n);return [wrap,n]}
 function btn(text,action,disabled=false,primary=false){const b=el('button',text,primary?'primary':'btn');b.type='button';b.disabled=disabled;b.onclick=action;return b}
 function render(){
  if(!host||!deps.active()||identity!==identityNow())return;
  host.replaceChildren();host.classList.add('visual-quality');
  if(current){host.append(el('h3','Current run'),el('p',rowLabel(current),'vq-help'))}
  if(!deps.writable()){host.append(el('p','Visual quality is set when a run is created.','vq-help'));return}
  host.append(el('h3','Effort'),el('p','Relative production effort and time. Required quality checks stay the same.','vq-help'));
  const grid=el('div',undefined,'vq-grid');for(const level of levels){const b=btn(label(level),()=>{choice={mode:'effort',level};render()});b.append(el('small',effort[level]));b.setAttribute('aria-pressed',String(choice?.mode==='effort'&&choice.level===level));grid.append(b)}host.append(grid);
  const [selectWrap,select]=selectField('Saved Rea Video style',[['','Select a saved style'],...(styles||[]).map(s=>[s.style_id,s.name])],choice?.mode==='saved_style'?choice.style_id:'',v=>{choice=v&&styles?.some(s=>s.style_id===v)?{mode:'saved_style',style_id:v}:null;render()});
  select.disabled=!styles?.length||saveBusy;host.append(selectWrap);
  const options=el('div',undefined,'vq-row');
  options.append(btn('Refresh styles',()=>void load(true),!!flight||saveBusy),btn('Use workflow default',()=>{choice=null;render()},!choice));
  host.append(options,el('p',choice?'Selected for the next native Video run. Review in Create run.':'Select an effort or saved style for the next run.','vq-help'));
  if(styles!==null&&!styles.length)host.append(el('p','No saved styles.','vq-help'));
  const save=el('div',undefined,'visual-quality vq-divider');save.append(el('h3','Save Rea Video style'));
  if(sources?.length){
   const [sourceWrap,sourceInput]=selectField('Analysed reference run',[['','Select a reference run'],...sources.map(s=>[s.run,s.run+' · rev '+s.revision])],source,v=>{source=v;confirmed=false;render()});sourceInput.disabled=saveBusy;
   const input=el('input');input.type='text';input.maxLength=70;input.autocomplete='off';input.value=name;input.placeholder='Rea Video';input.setAttribute('aria-label','Style name');input.disabled=saveBusy;
   const check=el('input');check.type='checkbox';check.checked=confirmed;check.disabled=saveBusy;const confirm=el('label',undefined,'vq-confirm');confirm.append(check,el('span','Save these general visual controls for future runs. No source video is copied.'));
   const submit=btn('Save style',()=>void saveStyle(),true,true);
   const validate=()=>{submit.disabled=saveBusy||!sources?.some(s=>s.run===source)||!validName(name.trim())||!confirmed};
   input.oninput=()=>{name=input.value;validate()};check.onchange=()=>{confirmed=check.checked;validate()};validate();save.append(sourceWrap,input,el('p','Use up to 70 UTF-8 bytes for the name.','vq-help'),confirm,submit);
  }else save.append(el('p',sources===null?'Checking verified reference runs…':'No eligible analysed reference runs.','vq-help'));
  host.append(save);const notice=el('p',status,'vq-status');notice.setAttribute('role','status');notice.dataset.error=String(error);host.append(notice);
 }
 async function bounded(path,options,controller,ms=30000){let timer;try{return await Promise.race([(async()=>{const r=await deps.fetch(path,{credentials:'same-origin',cache:'no-store',...options,signal:controller.signal});return {r,j:await r.json()}})(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Request timed out'))},ms)})])}finally{clearTimeout(timer)}}
 async function load(force=false){
  if(!deps.writable()||!deps.active()||flight||saveBusy||!force&&styles!==null&&sources!==null)return;
  const at=epoch,controller=new AbortController();flight=controller;status='Checking saved styles…';error=false;render();
  try{
   const {r,j}=await bounded('/api/visual-quality',{},controller);if(!owns(at))return;
   if(r.status===401){deps.authLost?.();return}
   if(!r.ok||j?.available!==true||!Array.isArray(j.styles)||j.styles.length>1000)throw Error('Saved styles unavailable.');
   const rows=j.styles.map(normalizeStyle);if(rows.some(x=>!x)||new Set(rows.map(x=>x.style_id)).size!==rows.length)throw Error('Saved styles unavailable.');styles=rows;
   if(choice?.mode==='saved_style'&&!styles.some(s=>s.style_id===choice.style_id))choice=null;
   const refs=new Map((deps.runs()||[]).map(r=>[r.run||r.name,r.revision]));
   sources=[];
   if(refs.size){
    const {r:p,j:plan}=await bounded('/api/run-lifecycle',{},controller);if(!owns(at))return;if(p.status===401){deps.authLost?.();return}
    if(!p.ok||plan?.available!==true||!head.test(plan.source_head||'')||!Array.isArray(plan.runs))throw Error('Verified reference runs unavailable.');
    sources=plan.runs.filter(r=>r.pipeline==='video'&&r.visual_style_eligible===true&&refs.get(r.run)===r.revision&&idPattern.test(r.creation_instance||'')&&Number.isSafeInteger(r.revision)&&r.revision>0).map(r=>({run:r.run,creation_instance:r.creation_instance,revision:r.revision,source_head:plan.source_head}));
   }
   if(!sources.some(s=>s.run===source)){source='';confirmed=false}
   status='';
  }catch{if(owns(at)){styles=null;sources=[];status='Saved styles or verified reference runs unavailable. Refresh to retry.';error=true}}
  finally{if(flight===controller){flight=null;render()}}
 }
 async function saveStyle(){
  const selectedSource=sources?.find(r=>r.run===source);if(!deps.writable()||!deps.active()||flight||saveBusy||!selectedSource||!confirmed||!name.trim())return;
  const at=epoch,controller=new AbortController();flight=controller;saveBusy=true;status='Saving style…';error=false;render();
  const body={action:'save-style',run:selectedSource.run,creation_instance:selectedSource.creation_instance,expected_head:selectedSource.source_head,expected_revision:selectedSource.revision,name:name.trim(),confirmed:true};
  let done=false;
  try{
   for(let i=0;i<4;i++){
    const {r,j}=await bounded('/api/visual-quality',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)},controller,90000);
    if(!owns(at))return;if(r.status===401){deps.authLost?.();return}
    if(r.status===202&&j?.pending===true&&Number.isInteger(j.retry_after_seconds)&&j.retry_after_seconds>=1&&j.retry_after_seconds<=30&&i<3){await new Promise(resolve=>setTimeout(resolve,j.retry_after_seconds*1000));if(!owns(at)||controller.signal.aborted)return;continue}
    const saved=r.ok?normalizeStyle(j):null;if(!saved||saved.name!==body.name)throw Error('Style save could not be verified.');
    done=true;choice={mode:'saved_style',style_id:saved.style_id};styles=[...(styles||[]).filter(s=>s.style_id!==saved.style_id),saved];name='';confirmed=false;status='Style saved.';break
   }
   if(!done){status='Save is pending. Refresh before reviewing again.';error=true}
  }catch{if(owns(at)){status='Style save could not be verified. Refresh before retrying.';error=true;confirmed=false}}
  finally{if(flight===controller){flight=null;saveBusy=false;render()}}
 }
 function mount(node,run){sync();host=node;current=run;render();if(deps.writable()&&styles===null&&!flight&&!error)void load()}
 return {mount,sync,reset,selected};
}
