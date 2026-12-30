// Same-origin manual lifecycle UI. The server authenticates the human and
// resolves the creator; browser flags are presentation only, never authority.
export const runLifecycleCss=`
.run-lifecycle-controls{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0;min-width:0}
.run-server-indicator{display:inline-flex;align-items:center;gap:6px;color:#ddd;font-size:12px;font-weight:550;white-space:nowrap}.run-server-indicator::after{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:#64cf93;flex:none}.run-server-indicator.pending::after{background:#e4b24f;animation:server-pulse 1.4s ease-in-out infinite}@keyframes server-pulse{50%{opacity:.35}}
.run-lifecycle-controls button{min-height:44px;max-width:100%;overflow-wrap:anywhere}
 .run-lifecycle-dialog{width:min(400px,calc(100vw - 32px));max-width:calc(100vw - 32px);max-height:min(84dvh,640px);min-height:0;box-sizing:border-box;overflow:hidden;padding:0;margin:auto;border:1px solid #333;border-radius:12px;background:#080808;color:#f4f4f4;box-shadow:0 16px 48px #0009}
.run-lifecycle-dialog[open]{display:grid;grid-template-rows:auto minmax(0,1fr) auto;animation:lifecycle-in .18s cubic-bezier(.2,.8,.25,1) both}
.run-lifecycle-dialog::backdrop{background:rgba(0,0,0,.7);animation:lifecycle-backdrop .18s ease-out both}
@keyframes lifecycle-in{from{opacity:0;transform:translateY(8px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes lifecycle-backdrop{from{opacity:0}to{opacity:1}}
.run-lifecycle-dialog [hidden]{display:none!important}
.run-lifecycle-dialog h2{margin:0;padding:15px 16px 10px;font-size:18px;font-weight:650;line-height:1.3;letter-spacing:-.025em;border-bottom:1px solid #222}
.run-lifecycle-dialog .run-lifecycle-scroll{min-height:0;overflow:auto;overscroll-behavior:contain;scroll-padding:12px;padding:12px 16px}
.run-lifecycle-dialog .run-lifecycle-fields{display:grid;gap:10px}
.run-lifecycle-dialog label:not(.run-lifecycle-check){display:grid;gap:4px;font-size:12px;line-height:1.4;color:#dedede;min-width:0}
.run-lifecycle-dialog input:not([type=checkbox]),.run-lifecycle-dialog select,.run-lifecycle-dialog textarea{width:100%;box-sizing:border-box;min-width:0;min-height:40px;font:inherit;font-size:16px;background:#111;color:#f4f4f4;border:1px solid #393939;border-radius:6px;padding:8px 10px;transition:border-color .15s ease}
.run-lifecycle-dialog input:not([type=checkbox]):focus,.run-lifecycle-dialog select:focus,.run-lifecycle-dialog textarea:focus{outline:1px solid #ffdf43;outline-offset:1px;border-color:#ffdf43}
.run-lifecycle-dialog input::placeholder,.run-lifecycle-dialog textarea::placeholder{color:#767676}
.run-lifecycle-dialog textarea{min-height:56px;resize:vertical}
.run-lifecycle-dialog .run-lifecycle-check{display:flex;align-items:flex-start;gap:8px;font-size:12px;line-height:1.45;color:#bcbcbc;margin-top:2px;cursor:pointer}
.run-lifecycle-dialog .run-lifecycle-check input{flex:none;width:18px;height:18px;margin:0;accent-color:#ffdf43}
.run-lifecycle-dialog .run-lifecycle-check:focus-within{outline:1px solid #ffdf43;outline-offset:3px}
.run-lifecycle-dialog .run-lifecycle-notice{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;color:#aaa;margin:0 0 10px;line-height:1.45}
.run-lifecycle-dialog .run-lifecycle-notice:empty{display:none}
.run-lifecycle-dialog .run-lifecycle-notice[data-error=true]{color:#f08a8a}
.run-lifecycle-dialog .run-lifecycle-review{overflow-wrap:anywhere;font-size:11px;color:#999;margin:0 0 8px;line-height:1.45}
.run-lifecycle-dialog .run-lifecycle-confirm{display:block;color:#ffdf43;overflow-wrap:anywhere;font-size:12px;line-height:1.4;margin:0}
.run-lifecycle-dialog .run-lifecycle-actions{display:flex;gap:8px;justify-content:flex-end;padding:10px 16px 12px;border-top:1px solid #222;background:#080808}
.run-lifecycle-dialog .run-lifecycle-actions button{min-height:40px;padding:8px 14px;flex:1 1 auto;font-size:13px;border-radius:6px;white-space:normal}
.run-lifecycle-dialog .run-delete-confirm{border-color:#f08a8a;color:#f08a8a}
.run-lifecycle-dialog .run-reference-caption{display:flex;align-items:center;gap:7px}
.run-lifecycle-dialog .run-reference-mark{display:inline-block;position:relative;width:19px;height:13px;border-radius:4px;background:#f03;flex:none}
.run-lifecycle-dialog .run-reference-mark::after{content:'';position:absolute;left:7px;top:3px;border-left:6px solid white;border-top:3.5px solid transparent;border-bottom:3.5px solid transparent}
@media(max-width:480px){.run-lifecycle-dialog{width:calc(100vw - 24px);max-width:calc(100vw - 24px);max-height:calc(100dvh - max(24px,env(safe-area-inset-top) + env(safe-area-inset-bottom) + 16px))}.run-lifecycle-dialog input:not([type=checkbox]),.run-lifecycle-dialog select,.run-lifecycle-dialog textarea,.run-lifecycle-dialog .run-lifecycle-actions button{min-height:44px}.run-lifecycle-dialog .run-lifecycle-actions button{flex:1 1 0}}
@media(prefers-reduced-motion:reduce){.run-lifecycle-dialog[open],.run-lifecycle-dialog::backdrop{animation:none}.run-lifecycle-dialog input,.run-lifecycle-dialog select,.run-lifecycle-dialog textarea{transition:none}}
`;
export function createRunLifecycleDialog(deps){
 const doc=deps.document||document,path='/api/run-lifecycle',headPattern=/^[a-f0-9]{40}$/,pipelinePattern=/^[a-z0-9][a-z0-9-]{0,63}$/,validRun=(pipeline,run)=>typeof run==='string'&&(pipeline==='video'?/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/:/^[a-z0-9][a-z0-9-]{0,63}$/).test(run)&&(pipeline!=='video'||!run.startsWith('draft-'))&&!['__proto__','constructor','prototype'].includes(run);
 let scope=null,snapshot=null,seq=0,dialog=null,autoTimer=null,autoRunning=false,readTimer=null,readController=null;
 const el=(tag,txt,cls)=>{const n=doc.createElement(tag);if(txt!==undefined)n.textContent=String(txt);if(cls)n.className=cls;return n};
 function current(key=deps.scope()){return key!==null&&scope===key&&deps.canRead()?snapshot:null}
 function row(pipeline,run,revision){const result=current()?.runs.find(r=>r.pipeline===pipeline&&r.run===run);return result&&(!Number.isSafeInteger(revision)||result.revision===revision)?result:null}
 function mayCreate(){return deps.canWrite()&&current()?.available===true}
 function mayDelete(pipeline,run,revision){return mayCreate()&&row(pipeline,run,revision)?.can_delete===true}
 function serverConnected(pipeline,run,revision,sourceHead){return Number.isSafeInteger(revision)&&(!sourceHead||current()?.source_head===sourceHead)&&row(pipeline,run,revision)?.server_connected===true}
 function serverConnecting(pipeline,run,revision){return row(pipeline,run,revision)?.server_pending===true}
 function repairs(pipeline){return mayCreate()?(current()?.repairs||[]).filter(r=>r.pipeline===pipeline&&!serverConnecting(r.pipeline,r.run,r.revision)).map(({run,revision,creation_instance})=>({run,revision,creationInstance:creation_instance})):[]}
 function repairRow(plan,pipeline,run,revision,creationInstance){return plan?.available?plan.repairs.find(r=>r.pipeline===pipeline&&r.run===run&&r.revision===revision&&r.creation_instance===creationInstance):null}
 function normalize(j){
  if(!j||typeof j.available!=='boolean'||typeof j.source_head!=='string'||!headPattern.test(j.source_head)||!Array.isArray(j.runs)||j.runs.length>4000)throw Error('Run controls unavailable. Refresh before retrying.');
  const seen=new Set(),runs=[];
  for(const r of j.runs){
   if(!r||!pipelinePattern.test(r.pipeline||'')||!validRun(r.pipeline,r.run)||!Number.isSafeInteger(r.revision)||r.revision<0||typeof r.can_delete!=='boolean')throw Error('Run listing could not be verified.');
   const key=r.pipeline+'/'+r.run;if(seen.has(key))throw Error('Run listing could not be verified.');seen.add(key);
   const c=r.creator;
   // Stable opaque creator identity is retained only for stale-plan comparisons;
   // it is never rendered. A server-projected false or absent creator is unknown.
   const creator=c&&typeof c==='object'&&typeof c.id==='string'&&/^[a-f0-9]{64}$/.test(c.id)&&typeof c.label==='string'&&c.label.trim()&&c.label.length<=128?{id:c.id,label:c.label}:null;
   // Keep the independently verified account/profile display projection separate
   // from the opaque ownership comparison. A label alone never proves a profile.
   const creation_instance=/^[a-f0-9]{32}$/.test(r.creation_instance||'')?r.creation_instance:null;
   const displayInstance=/^[a-f0-9]{32}$/.test(c?.creation_instance||'')?c.creation_instance:null;
   const avatar=c?.avatar_url,avatarPrefix='/api/run-creator/'+r.pipeline+'/'+r.run+'/'+displayInstance+'/avatar?v=';
   const avatarVersion=typeof avatar==='string'&&displayInstance&&avatar.startsWith(avatarPrefix)?avatar.slice(avatarPrefix.length):null;
   const display=creator&&displayInstance&&(!creation_instance||creation_instance===displayInstance)&&c.kind==='portal'&&(c.username===null||typeof c.username==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/.test(c.username))&&Number.isSafeInteger(c.profile_revision)&&c.profile_revision>0&&(avatar===null||typeof avatarVersion==='string'&&/^[1-9][0-9]{0,15}$/.test(avatarVersion)&&Number.isSafeInteger(Number(avatarVersion)))?{kind:'portal',username:c.username,avatar_url:avatar,profile_revision:c.profile_revision}:null;
   runs.push({pipeline:r.pipeline,run:r.run,revision:r.revision,creator,display,can_delete:j.available&&creator!==null&&r.can_delete===true,creation_instance,drive_pending:r.drive_pending===true,server_connected:r.server_connected===true&&r.drive_pending!==true,server_pending:r.server_pending===true&&r.drive_pending===true&&creation_instance!==null,server_retry_after_seconds:Number.isInteger(r.server_retry_after_seconds)?Math.max(0,Math.min(180,r.server_retry_after_seconds)):0});
  }
  const repairs=[],repairKeys=new Set();
  if(j.repairs!==undefined){if(!Array.isArray(j.repairs)||j.repairs.length>500)throw Error('Drive repair listing unavailable.');for(const r of j.repairs){
   if(!j.available||!r||!pipelinePattern.test(r.pipeline||'')||!validRun(r.pipeline,r.run)||!Number.isSafeInteger(r.revision)||r.revision<0||!/^[a-f0-9]{32}$/.test(r.creation_instance||''))throw Error('Drive repair listing unavailable.');
   const key=r.pipeline+'/'+r.run+'/'+r.creation_instance,existing=runs.find(x=>x.pipeline===r.pipeline&&x.run===r.run);if(repairKeys.has(key)||r.revision===0&&existing||r.revision>0&&(!existing||!existing.creator||existing.revision!==r.revision||existing.creation_instance!==r.creation_instance||!existing.drive_pending))throw Error('Drive repair listing unavailable.');
   repairKeys.add(key);repairs.push({pipeline:r.pipeline,run:r.run,revision:r.revision,creation_instance:r.creation_instance});
  }}
  return {available:j.available,source_head:j.source_head,runs,repairs};
 }
 async function request(body,signal,owns){
  const options={credentials:'same-origin',cache:'no-store',...(signal?{signal}:{}),method:body===undefined?'GET':'POST',...(body===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)})};
  const r=await deps.fetch(path,options);let j=null;try{j=await r.json()}catch{}
  if(!r.ok){if(r.status===401&&owns())deps.authLost?.();const error=Error(r.status===409?'The repository changed. Refresh and review again.':r.status===403?'This account is not authorized for that run.':r.status===429?'Too many requests. Please wait before retrying.':r.status===503?'Run management is temporarily unavailable.' :'Request was not verified. Refresh before retrying.');error.status=r.status;throw error}
  return j;
 }
 function dismiss(){if(dialog){const d=dialog;dialog=null;try{if(d.open)d.close()}finally{d.remove()}}}
 function cancelRead(){clearTimeout(readTimer);readTimer=null;readController?.abort();readController=null}
 function reset(){seq++;scope=null;snapshot=null;cancelRead();clearTimeout(autoTimer);autoTimer=null;dismiss()}
 function ownsScope(key,at){return at===seq&&scope===key&&key!==null&&deps.scope()===key&&deps.canRead()}
 function readPlan(key,at,delay=0){
  if(!ownsScope(key,at))return;
  cancelRead();
  if(delay){readTimer=setTimeout(()=>readPlan(key,at),delay);return}
  const controller=new AbortController();readController=controller;
  const live=()=>ownsScope(key,at)&&readController===controller&&!controller.signal.aborted;
  void(async()=>{
   let deadline;
   try{
    const plan=normalize(await Promise.race([request(undefined,controller.signal,live),new Promise((_,reject)=>{deadline=setTimeout(()=>{reject(Error('Request timed out'));controller.abort()},30000)})]));
    if(live()){snapshot=plan;deps.changed?.();autoConnect()}
   }catch(e){
    if(ownsScope(key,at)&&readController===controller){
     snapshot=null;
     if(!e.status||e.status===429||e.status>=500)readPlan(key,at,30000);
     deps.changed?.();
    }
   }finally{clearTimeout(deadline);if(readController===controller)readController=null}
  })();
 }
 // Continue only a server-projected central reservation from the current
 // authenticated creator. No confirmation text is synthesized, no new run
 // is made and no deleted or legacy folder is touched by this operation.
 function autoConnect(){
  clearTimeout(autoTimer);autoTimer=null;
  const key=scope,at=seq,p=current(),r=p?.available&&deps.canWrite()?p.runs.find(x=>x.server_pending):null;
  if(!r||autoRunning)return;
  const live=()=>at===seq&&key===scope&&key===deps.scope()&&deps.canRead()&&deps.canWrite();
  autoTimer=setTimeout(async()=>{
   if(!live()||autoRunning)return;autoRunning=true;let failed=false;
   try{
    const result=await request({action:'connect-server',pipeline:r.pipeline,run:r.run,creation_instance:r.creation_instance,expected_head:p.source_head,expected_revision:r.revision},AbortSignal.timeout(90000),live);
    if(result?.action!=='connect-server'||result.pipeline!==r.pipeline||result.run!==r.run||result.creation_instance!==r.creation_instance||result.revision!==r.revision||result.source_head!==p.source_head||result.publication!=='unchanged'||result.execution_authorized!==false)throw Error('Server state changed');
    if(result.drive_pending&&result.drive_pending_reason!=='continuation_required')failed=true;
   }catch{failed=true}
   try{if(live()){const plan=normalize(await request(undefined,AbortSignal.timeout(30000),live));if(live()){snapshot=plan;deps.changed?.()}}}catch{if(live()){snapshot=null;readPlan(key,at,30000);deps.changed?.()}failed=true}
   autoRunning=false;
   if(live()){if(failed&&snapshot)autoTimer=setTimeout(autoConnect,30000);else autoConnect()}else autoConnect()
  },Math.max(500,r.server_retry_after_seconds*1000+250));
 }
 function sync(){
  const key=deps.canRead()?deps.scope():null;
  if(key===null){if(scope!==null||dialog)reset();return}
  if(scope===key)return;
  if(dialog)dismiss();cancelRead();clearTimeout(autoTimer);autoTimer=null;scope=key;snapshot=null;const at=++seq;
  readPlan(key,at);
 }
 function invalidate(){reset();sync()}
 function creatorLabel(pipeline,run,revision){return row(pipeline,run,revision)?.creator?.label||'Unknown'}
 function creatorRecord(pipeline,run,revision,sourceHead){const display=Number.isSafeInteger(revision)&&headPattern.test(sourceHead||'')&&current()?.source_head===sourceHead&&row(pipeline,run,revision)?.display;return display?{creator:display}:null}
 function open(target){
  const {pipeline,action,definition,run,revision,creationInstance}=target||{},key=deps.scope(),owns=()=>deps.canRead()&&deps.canWrite()&&deps.scope()===key&&scope===key&&(!target.owns||target.owns());
  if(!owns()||!pipelinePattern.test(pipeline||'')||!['create','delete','repair-drive'].includes(action)||!mayCreate()||dialog||action==='delete'&&!mayDelete(pipeline,run,revision)||action==='repair-drive'&&!repairRow(current(),pipeline,run,revision,creationInstance)){if(action==='repair-drive'&&deps.canRead()&&deps.canWrite()&&!dialog){deps.blocked?.('Run status changed. Refresh and try connecting again.');invalidate()}return false;}
  const prior=action==='delete'?row(pipeline,run,revision):action==='repair-drive'?repairRow(current(),pipeline,run,revision,creationInstance):null,verb=action==='create'?'Create run':action==='delete'?'Delete run':revision===0?'Clean up server':'Connect server',opener=doc.activeElement,d=el('dialog',undefined,'run-lifecycle-dialog');dialog=d;
  const heading=el('h2',verb);heading.id='run-lifecycle-heading';d.setAttribute('aria-labelledby',heading.id);
  const notice=el('p','Checking current run access…','run-lifecycle-notice');notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');
  const review=el('p',undefined,'run-lifecycle-review'),fields=el('div',undefined,'run-lifecycle-fields'),actions=el('div',undefined,'run-lifecycle-actions'),cancel=el('button','Cancel'),submit=el('button',verb,action==='delete'?'run-delete-confirm':'primary');
  cancel.type=submit.type='button';submit.disabled=true;actions.append(cancel,submit);const scroll=el('div',undefined,'run-lifecycle-scroll');scroll.append(review,notice,fields);d.append(heading,scroll,actions);doc.body.append(d);
  let pending=false,ready=false,done=false,plan=null,getValues=()=>null;
  const live=()=>dialog===d&&owns();
  const tell=(s,err=false)=>{notice.textContent=s;notice.dataset.error=String(err);if(err)notice.scrollIntoView?.({block:'nearest',behavior:'instant'})};
  const close=()=>{if(dialog===d)dismiss();if(opener?.isConnected)opener.focus?.({preventScroll:true})};
  const closeIfIdle=()=>{if(!pending)close()};
  cancel.onclick=closeIfIdle;d.addEventListener('cancel',e=>{e.preventDefault();closeIfIdle()});
  try{d.showModal()}catch{close();return false}
  function field(label,{type='text',max=4000,value='',choices=null,required=false}={}){
   const wrap=el('label'),caption=el('span',label),input=el(choices?'select':type==='textarea'?'textarea':'input');if(!choices&&type!=='textarea')input.type=type;
   if(choices)for(const [id,title] of choices){const o=el('option',title);o.value=id;input.append(o)}else input.maxLength=max;
   input.value=value;input.required=required;input.setAttribute('aria-label',label);wrap.append(caption,input);fields.append(wrap);return {wrap,input,caption};
  }
  function render(p){
   if(!live())return close();
   plan=p;
   if(!p.available){tell('This account cannot manage runs.',true);return}
   const selected=action==='delete'?p.runs.find(r=>r.pipeline===pipeline&&r.run===run):null;
   if(action==='delete'&&(!selected||!selected.creator||selected.can_delete!==true||selected.revision!==prior?.revision||selected.creator.id!==prior?.creator?.id)){tell('The run or its ownership changed. Close and refresh the dashboard.',true);return}
   const repair=action==='repair-drive'?repairRow(p,pipeline,run,revision,creationInstance):null;
   if(action==='repair-drive'&&(!repair||repair.creation_instance!==prior?.creation_instance)){tell('The pending Drive operation changed. Close and refresh the dashboard.',true);return}
   review.textContent=(definition?.label|| (pipeline==='video'?'Video':pipeline))+(selected?' · '+selected.run+' · Revision '+selected.revision+' · Creator: '+selected.creator.label:repair?' · '+repair.run+' · '+(repair.revision===0?'Deleted run':'Revision '+repair.revision):'')+' · Source '+p.source_head.slice(0,12);
   if(action==='delete')fields.append(el('p','This permanently removes the selected run’s canonical records and its managed run-folder assets where supported. No other runs or accounts are selected.','run-lifecycle-review'));
   if(repair)fields.append(el('p',repair.revision===0?'Retry cleanup of this deleted run’s exact managed Drive folder. No canonical run or repository commit will be created.':'Connect this exact run to its managed storage. No new run or agent will be dispatched.','run-lifecycle-review'));
   let id=null,objective=null,inputs=[],custom=null,customInputs=null,native=null;
   if(action==='create'){
    id=field('Run ID',{max:pipeline==='video'?100:64,required:true});id.input.placeholder='my-run';
    if(pipeline==='video'){
     const format=field('Format',{choices:[['short','Short'],['video','Long video'],['clip','Clip']],value:'short'}),type=field('Run Type',{choices:[['original','Original'],['reference','Reference']],value:'original'}),topic=field('Topic',{required:true}),reference=field('YouTube URL',{type:'url'});
     reference.caption.className='run-reference-caption';const mark=el('span',undefined,'run-reference-mark');mark.setAttribute('aria-hidden','true');reference.caption.textContent='';reference.caption.append(mark,el('span','YouTube URL'));reference.input.placeholder='https://youtu.be/…';reference.input.inputMode='url';reference.input.autocomplete='off';topic.input.placeholder='Video topic';
     const desired=deps.visualQualityChoice?.(),visualMode=field('Visual Quality',{choices:[['','Workflow default'],['low','Low · focused · shorter'],['medium','Medium · balanced'],['high','High · extensive · longer'],['saved_style','Saved Rea Video style']],value:desired?.mode==='effort'&&['low','medium','high'].includes(desired.level)?desired.level:desired?.mode==='saved_style'?'saved_style':''}),savedStyle=field('Saved Rea Video style',{choices:[['','Select a saved style']]});
     const qualityInfo=el('p','Relative effort only. All required quality checks remain.','run-lifecycle-review');fields.append(qualityInfo);
     native={format,type,topic,reference,visualMode,savedStyle,styles:null,desired,qualityInfo};
     function nativeFields(){const isReference=type.input.value==='reference';topic.wrap.hidden=isReference;reference.wrap.hidden=!isReference;topic.input.required=!isReference;reference.input.required=isReference;}
     format.input.addEventListener('change',nativeFields);type.input.addEventListener('change',nativeFields);nativeFields();
    }else{
     if(!definition||!Array.isArray(definition.inputFields)){tell('The verified workflow definition is unavailable. Close and refresh.',true);return}
     objective=field(definition.objectiveLabel||'Objective',{type:'textarea',required:true});
     for(const spec of definition.inputFields){const f=field(spec.label+(spec.required?' *':''),{type:spec.type==='textarea'?'textarea':spec.type==='url'?'url':'text',required:!!spec.required});inputs.push({spec,...f})}
     if(pipeline==='builder'){
      custom=field('Custom workflow (optional JSON)',{type:'textarea',max:30000});customInputs=field('Custom inputs (JSON object)',{type:'textarea',max:30000});customInputs.input.placeholder='{}';customInputs.wrap.hidden=true;
      custom.input.addEventListener('input',()=>{const present=!!custom.input.value.trim();customInputs.wrap.hidden=!present;for(const f of inputs)f.wrap.hidden=present});
     }
    }
   }
   const safe=el('label',undefined,'run-lifecycle-check'),check=el('input');check.type='checkbox';safe.append(check,el('span',action==='create'?'I confirm these inputs can be published publicly. No credentials, personal data, private metrics or restricted material. Storage setup is limited to this run.':action==='delete'?'I understand this exact run will be deleted.':'I understand this retries only the selected managed Drive folder, including any verified remaining setup phases.'));fields.append(safe);
   const phrase=el('span',undefined,'run-lifecycle-confirm'),confirm=field('Type the exact confirmation',{max:180,required:true});confirm.caption.append(phrase);confirm.input.setAttribute('aria-label','Type the exact confirmation');confirm.input.autocomplete='off';
   function values(){
    const name=id?id.input.value.trim():run;const expected=(action==='create'?'Create ':action==='delete'?'Delete ':revision===0?'Clean up server ':'Connect server ')+pipeline+'/'+name;
    phrase.textContent=validRun(pipeline,name)?expected:'Enter a valid run ID first.';
    if(!validRun(pipeline,name)||!check.checked||confirm.input.value!==expected)return null;
    if(action==='create'&&p.runs.some(r=>r.pipeline===pipeline&&r.run===name))return null;
    const payload={action,pipeline,run:name,expected_head:p.source_head,expected_revision:selected?.revision??repair?.revision??0,confirmed:true,public_safe:true,quote:repair?'Repair Drive '+pipeline+'/'+name:expected};
    if(action==='delete')return payload;
    if(repair)return {...payload,creation_instance:repair.creation_instance};
    if(native){
     const format=native.format.input.value,kind=native.type.input.value,route=kind==='reference'?'reference':'topic',reference=kind==='reference'?native.reference.input.value.trim():'',topic=kind==='reference'?'':native.topic.input.value.trim(),brief='';
     if(!['short','video','clip'].includes(format)||!['original','reference'].includes(kind)||(kind==='reference'?!reference:!topic))return null;
     if(reference){try{const url=new URL(reference);if(url.protocol!=='https:'||url.username||url.password||url.port)return null;const videoId=url.hostname==='youtu.be'?url.pathname.replace(/^\/+|\/+$/g,''):['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname)?(url.pathname==='/watch'?url.searchParams.get('v'):/^\/(shorts|live)\/([^/]+)/.exec(url.pathname)?.[2]):null;if(!/^[A-Za-z0-9_-]{11}$/.test(videoId||''))return null}catch{return null}}
     Object.assign(payload,{format,topic,brief,...(reference?{reference}:{}),...(format==='clip'?{}:reference?{direction:'reference'}:{direction:'original'})});
     if(format==='video')payload.route=route;
     const mode=native.visualMode.input.value;
     if(['low','medium','high'].includes(mode))payload.visual_quality={mode:'effort',level:mode};
     else if(mode==='saved_style'){const id=native.savedStyle.input.value;if(!native.styles?.some(s=>s.style_id===id))return null;payload.visual_quality={mode:'saved_style',style_id:id}}
     else if(mode!=='')return null;
     return payload;
    }
    payload.objective=objective.input.value.trim();if(!payload.objective)return null;
    if(custom?.input.value.trim()){
     try{const def=JSON.parse(custom.input.value),vals=JSON.parse(customInputs.input.value.trim()||'{}');if(!def||Array.isArray(def)||typeof def!=='object'||!Array.isArray(def.inputFields)||!vals||Array.isArray(vals)||typeof vals!=='object'||Object.entries(vals).some(([k,v])=>typeof v!=='string'||!def.inputFields.some(f=>f.id===k))||def.inputFields.some(f=>f.required&&!(typeof vals[f.id]==='string'&&vals[f.id].trim())))return null;payload.definition=def;payload.inputs=vals}catch{return null}
    }else {if(inputs.some(f=>f.spec.required&&!f.input.value.trim()))return null;payload.inputs=Object.fromEntries(inputs.map(f=>[f.spec.id,f.input.value.trim()]))}
    return payload;
   }
   getValues=values;const validate=()=>{submit.disabled=!ready||pending||done||!live()||!getValues()};fields.addEventListener('input',validate);fields.addEventListener('change',validate);
   if(native){
    const qualityChanged=async()=>{
     const want=native.visualMode.input.value==='saved_style';native.savedStyle.wrap.hidden=!want;
     if(!want){native.qualityInfo.textContent='Relative effort only. All required quality checks remain.';validate();return}
     if(native.styles!==null){validate();return}
     native.savedStyle.input.disabled=true;native.qualityInfo.textContent='Checking saved styles…';validate();
     try{
      const response=await deps.fetch('/api/visual-quality',{credentials:'same-origin',cache:'no-store',method:'GET',signal:AbortSignal.timeout(30000)});
      if(!live())return;if(response.status===401){deps.authLost?.();return}
      const j=await response.json();
      if(!response.ok||j?.available!==true||!Array.isArray(j.styles)||j.styles.length>1000||j.styles.some(x=>!x||!/^[a-f0-9]{32}$/.test(x.style_id||'')||!/^[a-f0-9]{64}$/.test(x.style_sha256||'')||typeof x.name!=='string'||!x.name.trim()||x.name.length>128)||new Set(j.styles.map(x=>x.style_id)).size!==j.styles.length)throw Error('Saved styles unavailable');
      native.styles=j.styles;native.savedStyle.input.replaceChildren();
      const empty=el('option','Select a saved style');empty.value='';native.savedStyle.input.append(empty);
      for(const style of native.styles){const option=el('option',style.name);option.value=style.style_id;native.savedStyle.input.append(option)}
      const wanted=native.desired?.style_id;native.savedStyle.input.value=native.styles.some(s=>s.style_id===wanted)?wanted:'';
      native.qualityInfo.textContent=native.styles.length?'Verified saved style · all required quality checks remain.':'No saved styles. Choose effort instead.';
     }catch{if(live())native.qualityInfo.textContent='Saved styles unavailable. Choose effort or switch away and retry.'}
     finally{if(live()){native.savedStyle.input.disabled=!native.styles?.length;validate()}}
    };
    native.visualMode.input.addEventListener('change',qualityChanged);void qualityChanged();
   }
   ready=true;tell('Review the selected workflow and type the confirmation. No agent will be dispatched.');validate();(id?.input||confirm.input).focus?.();
  }
  submit.onclick=async()=>{
   if(!live()||pending||!ready||done)return;const body=getValues();if(!body)return;pending=true;submit.disabled=cancel.disabled=true;submit.setAttribute('aria-busy','true');submit.textContent=action==='create'?'Creating…':action==='delete'?'Deleting…':revision===0?'Cleaning up…':'Connecting…';tell(action==='repair-drive'&&revision>0?'Connecting to the server…':'Submitting the reviewed operation…');
   try{
    const initialController=new AbortController(),initialDeadline=setTimeout(()=>initialController.abort(),90000);let j;try{j=await request(body,initialController.signal,live)}finally{clearTimeout(initialDeadline)}
    if(!live())return close();
    const repaired=body.action==='repair-drive';
    if(!j||j.publication!==(repaired?'unchanged':'committed')||j.action!==body.action||j.pipeline!==body.pipeline||j.run!==body.run||j.execution_authorized!==false||!headPattern.test(j.source_head||'')||(repaired?(j.source_head!==body.expected_head||j.revision!==body.expected_revision||j.creation_instance!==body.creation_instance||typeof j.drive_pending!=='boolean'):j.source_head===body.expected_head)||body.action==='create'&&!Number.isSafeInteger(j.revision))throw Error('Publication could not be confirmed. Refresh before retrying.');
    // Only an independently verified healthy server pause may continue. The
    // original reviewed Git outcome stays intact even if storage later fails.
    // Do not auto-repair a deletion, a generic pending/ambiguous write, or a
    // different revision/instance/head; the server rechecks actor each time.
    let result=j;
    if((body.action==='create'||repaired&&body.expected_revision>0)&&j.drive_pending===true&&j.drive_pending_reason==='continuation_required'){
     const {pipeline:fixedPipeline,run:fixedRun,source_head:fixedHead,revision:fixedRevision,creation_instance:fixedInstance}=j;
     const exactContinuation=q=>q&&q.drive_pending===true&&q.drive_pending_reason==='continuation_required'&&q.pipeline===fixedPipeline&&q.run===fixedRun&&q.source_head===fixedHead&&q.revision===fixedRevision&&q.creation_instance===fixedInstance&&q.execution_authorized===false&&Number.isSafeInteger(fixedRevision)&&fixedRevision>0&&/^[a-f0-9]{32}$/.test(fixedInstance||'')&&q.drive_continuation&&Object.keys(q.drive_continuation).sort().join(',')==='action,confirmed,creation_instance,expected_head,expected_revision,pipeline,public_safe,quote,run'&&q.drive_continuation.action==='repair-drive'&&q.drive_continuation.pipeline===fixedPipeline&&q.drive_continuation.run===fixedRun&&q.drive_continuation.expected_head===fixedHead&&q.drive_continuation.expected_revision===fixedRevision&&q.drive_continuation.creation_instance===fixedInstance&&q.drive_continuation.confirmed===true&&q.drive_continuation.public_safe===true&&q.drive_continuation.quote==='Repair Drive '+fixedPipeline+'/'+fixedRun;
     let phase=j;
     for(let n=0;n<4&&exactContinuation(phase);n++){
      if(!live())return close();
      tell('Completing verified storage setup…');
      const next={action:'repair-drive',pipeline:fixedPipeline,run:fixedRun,expected_head:fixedHead,expected_revision:fixedRevision,creation_instance:fixedInstance,confirmed:true,public_safe:true,quote:'Repair Drive '+fixedPipeline+'/'+fixedRun};
      // Timeout is ambiguous, not a retry signal. Stop while preserving the
      // verified Git outcome, and let the user review Repair Drive later.
      let q;const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),90000);
      try{q=await request(next,controller.signal,live)}catch{break}finally{clearTimeout(deadline)}
      if(!live())return close();
      if(!q||q.action!=='repair-drive'||q.publication!=='unchanged'||q.pipeline!==fixedPipeline||q.run!==fixedRun||q.source_head!==fixedHead||q.revision!==fixedRevision||q.creation_instance!==fixedInstance||q.execution_authorized!==false||typeof q.drive_pending!=='boolean')break;
      phase=q;result={...j,drive_pending:q.drive_pending,server_connected:q.server_connected===true,drive_pending_reason:q.drive_pending_reason,retry_after_seconds:q.retry_after_seconds};
      if(!q.drive_pending)break;
     }
     // A stopped sequence must be manually reviewed; don't hand a stale
     // continuation marker to another UI component.
     result={...result};if(result.drive_pending_reason==='continuation_required')delete result.drive_pending_reason;delete result.drive_continuation;
    }
    if(!live())return close();
    done=true;
    const connectPending=repaired&&body.expected_revision>0&&result.drive_pending;
    const wait=Number.isSafeInteger(result.retry_after_seconds)&&result.retry_after_seconds>0&&result.retry_after_seconds<=180?result.retry_after_seconds:0;
    tell(body.action==='create'?(result.drive_pending?'Run created. Storage setup is pending. No agent was assigned.':'Run created. No agent was assigned.'):repaired?(connectPending?(wait?'Server connection is pending. Wait '+wait+' seconds, then try again.':'Server connection could not be verified. Close and try again.'):result.drive_pending?'Server cleanup remains pending.':body.expected_revision===0?'Server cleanup verified.':'Server connection verified.'):'Run deletion verified.',connectPending);
    cancel.disabled=false;cancel.textContent=connectPending?'Close':'Done';
    // Keep an unverified connection result visible, not an apparently inert
    // button. An explicit second click is needed after an ambiguous result.
    const finish=()=>{snapshot=null;scope=null;++seq;close();deps.completed?.(body.action,body.pipeline,body.run,result);sync()};
    if(connectPending){cancel.onclick=finish;d.addEventListener('cancel',e=>{e.preventDefault();finish()},{once:true});return}
    finish();
   }catch(e){if(live()){done=true;tell(e.message||'Request was not confirmed. Refresh before retrying.',true);cancel.disabled=false;cancel.textContent='Close';snapshot=null;scope=null;++seq}}
   finally{pending=false;if(live()){cancel.disabled=false;submit.removeAttribute?.('aria-busy');submit.textContent=verb}}
  };
  void (async()=>{try{const p=normalize(await request(undefined,AbortSignal.timeout(30000),live));if(live())render(p)}catch(e){if(live())tell(e.message||'Run controls unavailable.',true)}})();
  return true;
 }
 return {sync,reset,invalidate,creatorLabel,creatorRecord,mayCreate,mayDelete,serverConnected,serverConnecting,repairs,open};
}
