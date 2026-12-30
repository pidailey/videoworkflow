import {googleSansCss} from './google-sans.js';

// Browser-only account-link UI. OAuth credentials and provider calls remain
// server-side. A connected account is not permission to publish anything.
export const socialOAuthCss=`
.social-oauth{display:grid;gap:12px;min-width:0;max-width:100%;color:var(--text,#f0f0f0)}
.social-oauth h2,.social-oauth h3,.social-oauth h4,.social-oauth p{margin:0;min-width:0;overflow-wrap:anywhere}
.social-oauth h2{font-size:18px;font-weight:630}
.social-oauth h3{font-size:16px;font-weight:600}
.social-oauth .social-oauth-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.social-oauth .social-oauth-card,.social-oauth .social-oauth-review{display:grid;gap:10px;min-width:0;padding:14px;border:1px solid var(--line,#303030);border-radius:8px;background:var(--surface-hi,#141414)}
.social-oauth .social-oauth-head{display:flex;align-items:center;gap:10px;min-width:0}
.social-oauth .social-oauth-head img{display:block;flex:0 0 28px;width:28px;height:28px;object-fit:contain}
.social-oauth .social-oauth-head>div{min-width:0;display:grid;gap:2px}
.social-oauth .social-oauth-note,.social-oauth .social-oauth-status{font-size:13px;line-height:1.45;color:var(--muted,#aaa);overflow-wrap:anywhere}
.social-oauth .social-oauth-status[data-linked=true]{color:var(--good,#76bd91)}
.social-oauth .social-oauth-status[data-error=true]{color:var(--danger,#ee9696)}
.social-oauth .social-oauth-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center;min-width:0}
.social-oauth .social-oauth-controls .btn,.social-oauth .social-oauth-card .btn{min-height:38px;min-width:0;white-space:normal;overflow-wrap:anywhere}
.social-oauth .social-oauth-review select{width:100%;min-width:0;max-width:100%;min-height:42px;background:var(--surface,#080808);border:1px solid var(--line-hi,#525252);border-radius:6px;color:var(--text,#f0f0f0);font:inherit;font-size:16px;padding:8px}
.social-oauth .social-oauth-target{display:grid;gap:5px;min-width:0}
.social-oauth select{width:100%;min-width:0;max-width:100%;min-height:42px;background:var(--surface,#080808);border:1px solid var(--line-hi,#525252);border-radius:6px;color:var(--text,#f0f0f0);font:inherit;font-size:16px;padding:8px}
.social-oauth .social-publish-review{display:grid;gap:12px;min-width:0;padding:14px;border:1px solid var(--line-hi,#525252);border-radius:8px;background:var(--surface-hi,#141414)}
.social-oauth .social-publish-review dl{display:grid;gap:10px;margin:0;min-width:0}
.social-oauth .social-publish-review dl>div{display:grid;gap:4px;min-width:0}
.social-oauth .social-publish-review dt{font-size:12px;color:var(--muted,#aaa)}
.social-oauth .social-publish-review dd{font-size:14px;line-height:1.45;margin:0;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}
.social-oauth .social-publish-job{display:grid;gap:8px;min-width:0}
.social-oauth .social-publish-job progress{width:100%;min-height:10px;accent-color:#ffdf43}

@media(max-width:760px){.social-oauth .social-oauth-controls .btn,.social-oauth .social-oauth-card .btn{min-height:44px}}
@media(max-width:460px){.social-oauth .social-oauth-list{grid-template-columns:minmax(0,1fr)}}
`;

export function createSocialOAuthUI(deps){
 const doc=deps.document||document,localFetch=deps.fetch||((...args)=>fetch(...args));
 const names={youtube:'YouTube',tiktok:'TikTok',instagram:'Instagram',facebook:'Facebook'};
 const platforms=Object.keys(names);
 const modeNames={private:'Private',unlisted:'Unlisted',public:'Public',draft:'Draft',published:'Publish'};
 const allowedModes={youtube:['private','unlisted','public'],tiktok:['draft'],instagram:['published'],facebook:['draft','published']};
 const phases={reserved:'Reserved · waiting to start',ready:'Ready for upload',writing:'Upload operation in progress',uploading:'Uploading',processing:'Provider processing',uncertain:'Outcome unconfirmed',submitted:'Submitted · provider confirmation pending',draft:'Draft recorded · not published','inbox-delivered':'Draft delivered to TikTok inbox',published:'Publication verified',failed:'Upload failed',cancelled:'Cancelled'};
 const sizeLimit=512*1024*1024;
 const validPlatform=p=>typeof p==='string'&&Object.hasOwn(names,p);
 const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(s);
 const validDigest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)&&!/^0+$/.test(s);
 const label=s=>typeof s==='string'&&s===s.trim()&&s.length>0&&s.length<=120&&!/[\u0000-\u001f\u007f]/.test(s)?s:null;
 const boolEmail=(p,v)=>typeof v==='boolean'&&(v||['tiktok','instagram'].includes(p));
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n};
 const unavailable=()=>({state:'unavailable'});
 const disclosureIds=['made_for_kids','altered_synthetic','ai_generated'];
 function normalizeDisclosures(v){
  if(v===undefined)return [];
  if(!Array.isArray(v)||v.length>disclosureIds.length||v.some(d=>!d||typeof d!=='object'||!disclosureIds.includes(d.id)||!label(d.label)||d.required!==true||Object.keys(d).sort().join(',')!=='id,label,required')||new Set(v.map(d=>d.id)).size!==v.length)return null;
  return v.map(d=>({id:d.id,label:d.label}));
 }
 const normalizeProvider=(p,v)=>{
  if(!v||!['unlinked','linked','unavailable'].includes(v.state))return unavailable();
  if(v.state!=='linked')return {state:v.state};
  if(!label(v.label)||!boolEmail(p,v.email_matched))return unavailable();
  const disclosures=normalizeDisclosures(v.disclosures);
  const modes=disclosures!==null&&v.upload_available===true&&Array.isArray(v.modes)&&v.modes.length>0&&v.modes.length<=allowedModes[p].length&&v.modes.every(m=>allowedModes[p].includes(m))&&new Set(v.modes).size===v.modes.length?[...v.modes]:[];
  return {state:'linked',label:v.label,emailMatched:v.email_matched,modes,disclosures:disclosures||[]};
 };
 function normalizeReview(v){
  if(!v||!validPlatform(v.platform)||v.state!=='review')return null;
  if(Object.hasOwn(v,'choices')){
   if(!Array.isArray(v.choices)||v.choices.length<1||v.choices.length>50||v.choices.some(c=>!c||!validId(c.id)||!label(c.label))||new Set(v.choices.map(c=>c.id)).size!==v.choices.length)return null;
   // All target selections must be explicit, even if only one is returned.
   if(v.target!==undefined||v.digest!==undefined)return null;
   return {platform:v.platform,choices:v.choices.map(c=>({id:c.id,label:c.label}))};
  }
  if(!validId(v.target)||!label(v.label)||!validDigest(v.digest)||!boolEmail(v.platform,v.email_matched))return null;
  return {platform:v.platform,target:v.target,label:v.label,digest:v.digest,emailMatched:v.email_matched};
 }
 async function defaultRequest(path,body,signal){
  const init={method:body===undefined?'GET':'POST',credentials:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal,headers:{accept:'application/json',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})};
  const r=await localFetch(path,init);let j=null;
  if(/^application\/json(?:\s*;|$)/i.test(r.headers?.get?.('content-type')||'')){try{j=await r.json()}catch{}}
  return {r,j}
 }
 const request=deps.request||defaultRequest;
 let host=null,scope=null,epoch=0,flight=null,flightKind='',providers={},pending=null,confirmStart='',selected='',loaded=false,callbackOnly=false,linkedResult=null,notice='',noticeError=false,redirecting=false;
 let publishSelection=null,publishChoices={},publishDisclosures={},publishReview=null,jobs=new Map(),uncertain=new Set(),confirmingKey=null;
 const live=()=>deps.active()&&deps.canRead()?deps.identity():null;
 const owns=(at,s)=>at===epoch&&scope!==null&&scope===s&&scope===live();
 function selectedOutput(){
  const s=deps.selection?.();
  if(!s||s.review_verified!==true||s.final_approved!==true||s.media_available!==true||typeof s.run!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(s.run)||s.run.startsWith('draft-')||['constructor','prototype','__proto__'].includes(s.run)||typeof s.creation_instance!=='string'||!/^[0-9a-f]{32}$/.test(s.creation_instance)||typeof s.source_head!=='string'||!/^[0-9a-f]{40}$/.test(s.source_head)||!Number.isSafeInteger(s.revision)||s.revision<1)return null;
  return {key:JSON.stringify([s.run,s.creation_instance,s.source_head,s.revision]),body:{run:s.run,creation_instance:s.creation_instance,expected_head:s.source_head,expected_revision:s.revision}}
 }
 function jobKey(platform,key){return platform+'|'+key}
 function syncSelection(){
  const next=callbackOnly?null:selectedOutput();
  if((next?.key??null)===(publishSelection?.key??null))return;
  if(flightKind==='upload'){if(confirmingKey){uncertain.add(confirmingKey);const existing=jobs.get(confirmingKey);if(existing)jobs.set(confirmingKey,{...existing,attention:true,needsRefresh:true})}flight?.abort();flight=null;flightKind='';confirmingKey=null}
  publishSelection=next;publishChoices={};publishDisclosures={};publishReview=null;
 }
 function reset(){epoch++;flight?.abort();flight=null;flightKind='';host?.replaceChildren();host=null;scope=null;providers={};pending=null;confirmStart=selected='';loaded=callbackOnly=redirecting=false;linkedResult=null;notice='';noticeError=false;publishSelection=null;publishChoices={};publishDisclosures={};publishReview=null;jobs.clear();uncertain.clear();confirmingKey=null}
 function sync(){if(live()!==scope)reset();else syncSelection()}
 function info(text,opts={}){const n=el('p',text,'social-oauth-status');n.setAttribute('role','status');if(opts.good)n.dataset.linked='true';if(opts.error)n.dataset.error='true';return n}
 function button(text,action,disabled=false){const b=el('button',text,'btn');b.type='button';b.disabled=disabled;b.onclick=action;return b}
 const identityMessage=matched=>matched?'Verified email match':'Securely linked to your verified Pidailey user';
 function mark(id){
  const head=el('div',undefined,'social-oauth-head'),text=el('div');
  if(typeof deps.logos?.[id]==='string'&&/^[A-Za-z0-9+/=]+$/.test(deps.logos[id])){const img=el('img');img.src='data:image/png;base64,'+deps.logos[id];img.alt='';img.width=28;img.height=28;head.append(img)}
  text.append(el('h3',names[id]));head.append(text);return {head,text}
 }
 function publishAllowed(platform,key,mode){
  return !!publishSelection&&publishSelection.key===key&&selectedOutput()?.key===key&&providers[platform]?.state==='linked'&&providers[platform]?.modes?.length>0&&(mode===undefined||providers[platform].modes.includes(mode))&&!pending&&!redirecting;
 }
 const continuationAllowed=job=>!job.attention&&['reserved','ready','uploading'].includes(job.phase);
 const checkingAllowed=job=>!job.needsRefresh&&(job.attention||['processing','inbox-delivered','uncertain','submitted'].includes(job.phase));
 const sizeText=n=>n>=1024*1024?(n/(1024*1024)).toFixed(1)+' MiB':Math.ceil(n/1024)+' KiB';
 function appendJob(card,platform,key,job){
  const panel=el('div',undefined,'social-publish-job');
  const phase=job.attention||job.phase==='uncertain'?'Outcome unconfirmed · check status':job.phase==='published'&&platform==='youtube'&&['private','unlisted'].includes(job.mode)?'Upload verified · '+modeNames[job.mode]:phases[job.phase];
  panel.append(info(phase,{good:['published','draft','inbox-delivered'].includes(job.phase)&&!job.attention,error:job.attention||job.phase==='failed'}));
  if(['uploading','writing','processing'].includes(job.phase)){const progress=el('progress');progress.max=job.size;progress.value=job.offset;progress.setAttribute('aria-label','Upload bytes transferred');panel.append(progress,el('p',sizeText(job.offset)+' / '+sizeText(job.size),'social-oauth-note'))}
  if(job.phase==='inbox-delivered')panel.append(el('p','Complete the draft in TikTok. It is not published.','social-oauth-note'));
  const at=epoch,s=scope,controls=el('div',undefined,'social-oauth-controls'),current=()=>owns(at,s)&&selectedOutput()?.key===key&&!flight&&jobs.get(jobKey(platform,key))===job;
  if(publishAllowed(platform,key,job.mode)&&continuationAllowed(job))controls.append(button('Continue upload',()=>{if(current())void continueJob(platform,key,job,false)},!!flight));
  if(publishAllowed(platform,key,job.mode)&&checkingAllowed(job))controls.append(button('Check provider status',()=>{if(current())void continueJob(platform,key,job,true)},!!flight));
  controls.append(button('Refresh upload status',()=>{if(current())void readJob(platform,key,job)},!!flight));
  panel.append(controls);card.append(panel)
 }
 function exactAnswers(platform){
  const list=providers[platform]?.disclosures||[],answers=publishDisclosures[platform]||{};
  if(!list.length)return {};
  if(!list.every(d=>typeof answers[d.id]==='boolean')||Object.keys(answers).length!==list.length)return null;
  return Object.fromEntries(list.map(d=>[d.id,answers[d.id]]));
 }
 function appendPublishing(card,platform,v){
  const key=publishSelection?.key;if(!key)return;
  const jKey=jobKey(platform,key),job=jobs.get(jKey);
  if(job){appendJob(card,platform,key,job);return}
  if(!publishAllowed(platform,key))return;
  const at=epoch,s=scope,locked=!!flight||!!publishReview,wrap=el('label',undefined,'social-oauth-target'),select=el('select');select.setAttribute('aria-label','Upload mode for '+names[platform]);wrap.append(el('span','Upload mode','social-oauth-note'));
  const empty=el('option','Select upload mode');empty.value='';select.append(empty);
  for(const mode of v.modes){const opt=el('option',platform==='tiktok'&&mode==='draft'?'Draft in TikTok inbox':modeNames[mode]);opt.value=mode;select.append(opt)}
  select.value=v.modes.includes(publishChoices[platform])?publishChoices[platform]:'';select.disabled=locked;wrap.append(select);card.append(wrap);
  const btn=button('Review upload',()=>{if(owns(at,s)&&!flight&&!publishReview&&publishAllowed(platform,key,publishChoices[platform]))void reviewUpload(platform,publishChoices[platform])},locked||!select.value||exactAnswers(platform)===null);
  const update=()=>{btn.disabled=locked||!publishChoices[platform]||exactAnswers(platform)===null};
  select.onchange=()=>{if(!owns(at,s)||flight||publishReview||!publishAllowed(platform,key))return;publishChoices[platform]=v.modes.includes(select.value)?select.value:'';update()};
  for(const d of v.disclosures||[]){
   const labelNode=el('label',undefined,'social-oauth-target'),choice=el('select');choice.setAttribute('aria-label',d.label+' · '+names[platform]);
   labelNode.append(el('span',d.label,'social-oauth-note'));for(const [text,value] of [['Select an answer',''],['Yes','true'],['No','false']]){const opt=el('option',text);opt.value=value;choice.append(opt)}
   const saved=publishDisclosures[platform]?.[d.id];choice.value=typeof saved==='boolean'?String(saved):'';choice.disabled=locked;
   choice.onchange=()=>{if(!owns(at,s)||flight||publishReview||!publishAllowed(platform,key))return;const answers=publishDisclosures[platform]||(publishDisclosures[platform]={});if(choice.value==='true'||choice.value==='false')answers[d.id]=choice.value==='true';else delete answers[d.id];update()};
   labelNode.append(choice);card.append(labelNode)
  }
  if(uncertain.has(jKey)){card.append(info('The previous request could not be confirmed. Review the existing server record before submitting again.',{error:true}));btn.textContent='Review existing upload'}
  card.append(btn)
 }
 function appendPublishReview(){
  if(!publishReview)return;
  const captured=publishReview,platform=captured.platform,key=captured.key,at=epoch,s=scope,section=el('section',undefined,'social-publish-review'),rows=el('dl');
  section.append(el('h3','Review '+names[platform]+' upload'),el('p',captured.targetLabel,'social-oauth-note'));
  const tiktok=platform==='tiktok',meta=['instagram','facebook'].includes(platform);
  if(tiktok)section.append(el('p','Only the video is sent to TikTok drafts/inbox. Complete the draft in TikTok. Metadata below is copy-ready, not posted automatically.','social-oauth-note'));
  if(meta)section.append(el('p','Tags below are copy-ready, not sent as separate platform tag fields.','social-oauth-note'));
  for(const [title,value] of [['Run',captured.run],['Mode',platform==='tiktok'?'Draft in TikTok inbox':modeNames[captured.mode]],['File size',sizeText(captured.size)],...(captured.categoryLabel?[['Category',captured.categoryLabel]]:[]),[tiktok?'Title · copy-ready':'Title',captured.title],[tiktok?'Description · copy-ready':'Description',captured.description],[tiktok||meta?'Tags · copy-ready':'Tags',captured.tags.join(' · ')||'—'],...captured.disclosureRows]){
   const row=el('div');row.append(el('dt',title),el('dd',value));rows.append(row)
  }
  const expired=captured.expires<=Math.floor((deps.now?.()??Date.now())/1000);
  section.append(rows,el('p',expired?'Review expired. Cancel and review the latest output again.':'Confirm the exact verified video, metadata, destination and upload mode shown above.','social-oauth-note'));
  const controls=el('div',undefined,'social-oauth-controls');
  controls.append(button(flight?'Confirming…':'Confirm upload',()=>{if(owns(at,s)&&!flight&&publishReview===captured&&publishAllowed(platform,key,captured.mode))void confirmUpload(captured)},!!flight||expired),button('Cancel',()=>{if(owns(at,s)&&!flight&&publishReview===captured){publishReview=null;paint()}},!!flight));
  section.append(controls);host.append(section)
 }
 function paint(){
  if(!host||!owns(epoch,scope))return;
  syncSelection();
  host.replaceChildren();host.classList.add('social-oauth');
  host.append(el('h2',callbackOnly?'Connect account':'Publishing accounts'));
  if(notice)host.append(info(notice,{error:noticeError}));
  if(redirecting){host.append(info('Opening the secure connection page…'));return}
  if(linkedResult){const {platform,label:profile,emailMatched}=linkedResult,done=el('section',undefined,'social-oauth-review');done.append(el('h3',names[platform]+' linked'),el('p',profile),info(identityMessage(emailMatched),{good:true}),el('p','No video has been uploaded.','social-oauth-note'));host.append(done)}
  if(pending){
   const review=el('section',undefined,'social-oauth-review'),{head,text}=mark(pending.platform);
   text.append(el('p','Account review','social-oauth-note'));review.append(head);
   const at=epoch,s=scope,captured=pending;
   const stillCurrent=()=>owns(at,s)&&pending===captured&&!flight&&!redirecting;
   if(pending.choices){
    const labelNode=el('label',undefined,'social-oauth-target'),select=el('select');select.setAttribute('aria-label','Select '+names[pending.platform]+' account');labelNode.append(el('span','Choose the account to link.','social-oauth-note'));
    const opt=el('option','Select an account');opt.value='';select.append(opt);
    for(const c of pending.choices){const item=el('option',c.label);item.value=c.id;select.append(item)}
    select.value=pending.choices.some(c=>c.id===selected)?selected:'';
    select.disabled=!!flight;labelNode.append(select);review.append(labelNode);
    const controls=el('div',undefined,'social-oauth-controls'),go=button(flight?'Checking account…':'Review account',()=>{if(stillCurrent()&&captured.choices.some(c=>c.id===selected))void reviewTarget(captured,selected)},!!flight||!select.value);
    select.onchange=()=>{if(!stillCurrent())return;selected=captured.choices.some(c=>c.id===select.value)?select.value:'';go.disabled=!selected};controls.append(go);review.append(controls)
   }else{
    review.append(el('p',pending.label),info(identityMessage(pending.emailMatched),{good:true}),el('p','Link this account to your verified Pidailey user. No video will be published.','social-oauth-note'));
    const controls=el('div',undefined,'social-oauth-controls');controls.append(button(flight?'Confirming…':'Confirm '+names[pending.platform]+' account',()=>{if(stillCurrent())void confirmTarget(captured)},!!flight));review.append(controls)
   }
   host.append(review)
  }
  if(callbackOnly)return;
  if(!loaded&&!notice){host.append(info('Checking account connections…'));return}
  if(loaded){
   const list=el('div',undefined,'social-oauth-list');
   for(const id of platforms){
    const card=el('article',undefined,'social-oauth-card'),v=providers[id]||unavailable(),{head,text}=mark(id);
    text.append(info(v.state==='linked'?'Connected':v.state==='unlinked'?'Not connected':'Unavailable',{good:v.state==='linked'}));card.append(head);
    if(v.state==='linked'){card.append(el('p',v.label),el('p',identityMessage(v.emailMatched),'social-oauth-note'));appendPublishing(card,id,v)}
    else{
     const captured=scope,at=epoch,canStart=()=>owns(at,captured)&&!flight&&!pending&&!redirecting&&providers[id]?.state==='unlinked';
     if(v.state==='unlinked'&&confirmStart===id){
      card.append(el('p','Continue to authorize your '+names[id]+' account. A final account confirmation is required after you return.','social-oauth-note'));
      const controls=el('div',undefined,'social-oauth-controls');
      controls.append(button(flight?'Opening…':'Continue',()=>{if(canStart()&&confirmStart===id)void start(id)},!!flight),button('Cancel',()=>{if(canStart()){confirmStart='';paint()}},!!flight));card.append(controls)
     }else card.append(button('Connect '+names[id],()=>{if(canStart()){confirmStart=id;notice='';noticeError=false;paint()}},!!flight||!!pending||v.state!=='unlinked'));
    }
    list.append(card)
   }
   host.append(list);appendPublishReview()
  }
  const controls=el('div',undefined,'social-oauth-controls'),at=epoch,s=scope;controls.append(button('Refresh connections',()=>{if(owns(at,s)&&!flight){confirmStart='';pending=null;selected='';linkedResult=null;publishReview=null;publishChoices={};publishDisclosures={};void readStatus()}},!!flight));host.append(controls);
 }
 async function operation(path,body,accept,{fallback='Connection could not be verified. Try again.',kind='link',selectionKey=null,confirmKey=null,onFailure}={}){
  if(flight||!owns(epoch,scope))return;
  if(kind==='upload'&&selectedOutput()?.key!==selectionKey)return;
  const at=epoch,s=scope,controller=new AbortController();flight=controller;flightKind=kind;notice='';noticeError=false;paint();let timer;
  const current=()=>owns(at,s)&&flight===controller&&(kind!=='upload'||selectedOutput()?.key===selectionKey);
  const failure=text=>{notice=text;noticeError=true;onFailure?.()};
  try{
   if(!current())return;if(confirmKey)confirmingKey=confirmKey;
   const {r,j}=await Promise.race([request(path,body,controller.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Connection response unavailable'))},kind==='upload'?30000:20000)})]);
   if(!current())return;
   if(r.status===401){pending=null;providers={};loaded=false;confirmStart='';selected='';publishReview=null;failure('Sign in to Workflow with an eligible verified account.');deps.authLost?.();return}
   if(r.status===403){publishReview=null;failure(kind==='upload'?'Upload access changed. Refresh account status.':'Account connection is unavailable for this verified user. Refresh connections.');return}
   if(!r.ok||!accept(j))failure(r.status===409?(kind==='upload'?'Upload source or review changed. Review the latest output again.':'Connection changed. Refresh and try again.'):fallback);
  }catch{if(current())failure(fallback)}
  finally{
   clearTimeout(timer);
   if(flight===controller&&owns(at,s)){flight=null;flightKind='';confirmingKey=null;syncSelection();paint()}
  }
 }
 function readStatus(){
  loaded=false;providers={};pending=null;confirmStart='';selected='';publishChoices={};publishDisclosures={};publishReview=null;
  return operation('/api/social-link/status',undefined,j=>{
   if(!j||j.available!==true||!j.providers||typeof j.providers!=='object')return false;
   const next=Object.fromEntries(platforms.map(p=>[p,normalizeProvider(p,j.providers[p])]));
   const review=j.pending===undefined||j.pending===null?null:normalizeReview(j.pending);
   if(j.pending&&!review)return false;
   providers=next;pending=review;selected='';loaded=true;return true
  },{fallback:'Account connection status unavailable. Refresh to retry.'});
 }
 function start(platform){
  return operation('/api/social-link/start',{platform,confirmed:true},j=>{
   const now=Math.floor((deps.now?.()??Date.now())/1000);
   if(typeof j?.redirect_url!=='string'||!/^https:\/\/connect\.composio\.dev\/link\/(?:ln_|lk_)[A-Za-z0-9_-]{1,256}$/.test(j.redirect_url)||!Number.isSafeInteger(j.expires_at)||j.expires_at<=now||j.expires_at>now+3600)return false;
   redirecting=true;confirmStart='';try{(deps.navigate||((url)=>window.location.assign(url)))(j.redirect_url);return true}catch{redirecting=false;return false}
  },{fallback:'The secure connection page is unavailable. Try again.'});
 }
 function reviewTarget(captured,target){
  return operation('/api/social-link/review',{target},j=>{
   const next=normalizeReview(j);if(!next||next.choices||next.platform!==captured.platform||next.target!==target)return false;
   pending=next;selected='';return true
  },{fallback:'The selected account could not be verified. Review it again.'});
 }
 function confirmTarget(captured){
  return operation('/api/social-link/confirm',{target:captured.target,digest:captured.digest,confirmed:true},j=>{
   if(j?.state!=='linked'||j.platform!==captured.platform||j.label!==captured.label||j.email_matched!==captured.emailMatched)return false;
   const result={platform:captured.platform,label:captured.label,emailMatched:captured.emailMatched};providers[captured.platform]={state:'linked',label:result.label,emailMatched:result.emailMatched,modes:[]};pending=null;selected='';linkedResult=result;deps.onLinked?.(result);return true
  },{fallback:'Connection confirmation could not be verified. Check account status before trying again.'});
 }
 function normalizeUploadReview(j,platform,mode,output,answers){
  const r=j?.review,now=Math.floor((deps.now?.()??Date.now())/1000),bounded=(v,n)=>typeof v==='string'&&v.length<=n&&!!v.trim()&&!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v);
  if(j?.available!==true||!r||!validDigest(r.digest)||r.platform!==platform||r.mode!==mode||r.run!==output.body.run||!label(r.target_label)||r.target_label!==providers[platform]?.label||!bounded(r.title,100)||!bounded(r.description,5000)||!Array.isArray(r.tags)||r.tags.length>40||r.tags.some(t=>!bounded(t,100))||new Set(r.tags).size!==r.tags.length||!Number.isSafeInteger(r.size)||r.size<1||r.size>sizeLimit||!Number.isSafeInteger(r.expires)||r.expires<=now||r.expires>now+86400)return null;
  const keys=Object.keys(answers),echo=r.disclosures;
  const categoryLabel=r.category_label===undefined?null:label(r.category_label);
  if((r.category_label!==undefined&&!categoryLabel)||(platform==='youtube'&&keys.length&&!categoryLabel))return null;
  if(keys.length){if(!echo||typeof echo!=='object'||Array.isArray(echo)||Object.keys(echo).length!==keys.length||keys.some(k=>!Object.hasOwn(echo,k)||typeof echo[k]!=='boolean'||echo[k]!==answers[k]))return null}
  else if(echo!==undefined&&(!echo||typeof echo!=='object'||Array.isArray(echo)||Object.keys(echo).length))return null;
  const disclosures=keys.length?{disclosures:{...answers}}:{};
  const disclosureRows=(providers[platform].disclosures||[]).map(d=>[d.label,answers[d.id]?'Yes':'No']);
  return {key:output.key,body:{platform,...output.body,mode,...disclosures},disclosureRows,categoryLabel,platform,mode,digest:r.digest,targetLabel:r.target_label,run:r.run,title:r.title,description:r.description,tags:[...r.tags],size:r.size,expires:r.expires}
 }
 function normalizeJob(j,mode,expectedSize,previous=null){
  if(!j||!validDigest(j.job_id)||typeof j.phase!=='string'||!Object.hasOwn(phases,j.phase)||!Number.isSafeInteger(j.offset)||j.offset<0||!Number.isSafeInteger(j.size)||j.size!==expectedSize||j.offset>j.size||!Number.isSafeInteger(j.updated)||j.updated<1||typeof j.attention!=='boolean'||previous&&(j.job_id!==previous.id||j.updated<previous.updated||j.offset<previous.offset))return null;
  return {id:j.job_id,phase:j.phase,offset:j.offset,size:j.size,updated:j.updated,attention:j.attention,mode}
 }
 function reviewUpload(platform,mode){
  const output=publishSelection;
  const answers=exactAnswers(platform);
  if(!output||!publishAllowed(platform,output.key,mode)||answers===null)return;
  return operation('/api/social-upload/review',{platform,...output.body,mode,...(Object.keys(answers).length?{disclosures:answers}:{})},j=>{
   const next=normalizeUploadReview(j,platform,mode,output,answers);if(!next)return false;publishReview=next;return true
  },{kind:'upload',selectionKey:output.key,fallback:'Direct upload is not available for this verified output and account. Manual download is still available.'});
 }
 function confirmUpload(captured){
  if(publishReview!==captured||captured.expires<=Math.floor((deps.now?.()??Date.now())/1000)||!publishAllowed(captured.platform,captured.key,captured.mode))return;
  const jKey=jobKey(captured.platform,captured.key);
  return operation('/api/social-upload/confirm',{...captured.body,confirmed:true,digest:captured.digest},j=>{
   const job=normalizeJob(j,captured.mode,captured.size);if(!job)return false;
   jobs.set(jKey,job);uncertain.delete(jKey);publishReview=null;return true
  },{kind:'upload',selectionKey:captured.key,confirmKey:jKey,fallback:'Upload request was not confirmed. Review the existing server record before submitting again.',onFailure:()=>{uncertain.add(jKey);publishReview=null}});
 }
 function continueJob(platform,key,previous,checking){
  const jKey=jobKey(platform,key);
  if(selectedOutput()?.key!==key||jobs.get(jKey)!==previous||!publishAllowed(platform,key,previous.mode)||(checking?!checkingAllowed(previous):!continuationAllowed(previous)))return;
  return operation('/api/social-upload/continue',{job_id:previous.id},j=>{
   const job=normalizeJob(j,previous.mode,previous.size,previous);if(!job)return false;jobs.set(jKey,job);return true
  },{kind:'upload',selectionKey:key,confirmKey:jKey,fallback:'Provider outcome could not be verified. Refresh the current upload status before continuing.',onFailure:()=>{jobs.set(jKey,{...previous,attention:true,needsRefresh:true})}});
 }
 function readJob(platform,key,previous){
  if(selectedOutput()?.key!==key)return;
  const jKey=jobKey(platform,key);
  return operation('/api/social-upload/status',{job_id:previous.id},j=>{
   const job=normalizeJob(j,previous.mode,previous.size,previous);if(!job)return false;jobs.set(jKey,job);return true
  },{kind:'upload',selectionKey:key,fallback:'Upload status could not be verified. Refresh status before taking further action.'});
 }
 function mount(node){sync();scope=live();host=node;if(!scope)return;paint();if(!loaded&&!flight&&!notice)void readStatus()}
 function mountReview(node,data){reset();scope=live();host=node;callbackOnly=true;loaded=true;if(!scope)return false;pending=normalizeReview(data);if(!pending){notice='Connection could not be verified. Return to Workflow and start again.';noticeError=true}paint();return !!pending}
 return {mount,mountReview,sync,reset};
}

// Standalone callback document: no analytics, no external assets, no account
// details until same-origin completion has validated the one-time opaque token.
export const socialOAuthCallbackPage='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>Connect account · Pidailey Workflow</title><link rel="stylesheet" href="/social-link-callback.css"><script src="/social-link-callback.js" defer></script></head><body class="social-callback"><main><div id="social-callback-content" class="social-oauth"><h2>Connect account</h2><p role="status">Checking the secure connection…</p></div><a class="callback-return" href="/">Return to Workflow</a></main></body></html>';

export const socialOAuthCallbackCss=googleSansCss+socialOAuthCss+`
:root{color-scheme:dark;--text:#f0f0f0;--muted:#aaa;--line:#303030;--line-hi:#525252;--surface:#080808;--surface-hi:#141414;--good:#76bd91;--danger:#ee9696;font-family:'Google Sans',system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
.social-callback{margin:0;background:#000;color:var(--text);min-height:100dvh;display:grid;align-items:center;justify-items:center;padding:22px}
.social-callback main{max-width:480px;width:100%;min-width:0;display:grid;gap:18px}
.social-callback .social-oauth{min-width:0}
.social-callback .btn{background:#ffdf43;color:#000;font:inherit;font-size:14px;font-weight:600;border:1px solid #ffdf43;border-radius:7px;padding:8px 12px;cursor:pointer}
.social-callback .btn:disabled{background:#222;color:#888;border-color:#333;cursor:not-allowed}
.social-callback .callback-return{color:var(--muted);font-size:13px;text-decoration:none;justify-self:start;padding:10px 0;min-height:44px}
.social-callback .btn:focus-visible,.social-callback a:focus-visible,.social-callback select:focus-visible{outline:2px solid #ffdf43;outline-offset:2px}
`;

export async function bootSocialOAuthCallback(deps={}){
 const win=deps.window||window,doc=deps.document||document;
 const host=doc.getElementById('social-callback-content');if(!host)return;
 const message=text=>{host.replaceChildren();const h=doc.createElement('h2'),p=doc.createElement('p');h.textContent='Connect account';p.textContent=text;p.setAttribute('role','status');host.append(h,p)};
 let raw='';
 // Only capture the opaque query; scrub URL+fragment before parsing or fetch.
 try{
  if(win.location.pathname!=='/api/social-link/callback'){message('Connection page unavailable.');return}
  raw=win.location.search;
  win.history.replaceState(null,'','/api/social-link/callback');
  if(win.location.search||win.location.hash)throw Error('Callback URL not cleared');
 }catch{raw='';message('Connection page unavailable. Return to Workflow and begin again.');return}
 let token=null;
 try{
  if(raw.length>8192)throw Error('Invalid callback');
  const params=new URLSearchParams(raw);raw='';
  if([...params.keys()].length!==1||params.getAll('session_uri').length!==1)throw Error('Invalid callback');
  token=params.get('session_uri');
  if(typeof token!=='string'||token.length<8||token.length>4096||!(/^[!-~]+$/).test(token))throw Error('Invalid callback')
 }catch{raw='';token=null;message('This connection could not be resumed. Return to Workflow and begin again.');return}
 const fetcher=deps.fetch||((...args)=>win.fetch(...args));
 let alive=true,controller=new AbortController(),ui=null,timer;
 const stop=()=>{alive=false;controller.abort();ui?.reset()};
 win.addEventListener('pagehide',stop,{once:true});
 const request=async(path,body,signal)=>{
  const r=await fetcher(path,{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal,headers:{accept:'application/json','content-type':'application/json'},body:JSON.stringify(body)});let j=null;
  if(/^application\/json(?:\s*;|$)/i.test(r.headers?.get?.('content-type')||'')){try{j=await r.json()}catch{}}
  return {r,j}
 };
 try{
  const payload={session_uri:token};token=null;
  const {r,j}=await Promise.race([request('/api/social-link/complete',payload,controller.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Callback unavailable'))},20000)})]);
  if(!alive)return;
  if(r.status===401||r.status===403){message('Sign in to Workflow with your verified account and start again.');return}
  if(!r.ok){message('Connection could not be verified. Return to Workflow and start again.');return}
  ui=deps.createUI({document:doc,request,active:()=>alive,canRead:()=>alive,identity:()=>alive?'connection-callback':null,authLost:()=>message('Sign in to Workflow with your verified account and start again.')});
  ui.mountReview(host,j)
 }catch{if(alive)message('Connection could not be verified. Return to Workflow and start again.')}
 finally{clearTimeout(timer)}
}

export const socialOAuthCallbackScript='const createSocialOAuthUI='+createSocialOAuthUI.toString()+';const bootSocialOAuthCallback='+bootSocialOAuthCallback.toString()+';void bootSocialOAuthCallback({createUI:createSocialOAuthUI});';
