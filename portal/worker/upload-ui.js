// Authenticated creator publishing surface: exact selected readback and explicit
// private Drive reader grant only. Direct platform publishing is disabled.
// Render provider data as text; canonical Drive links are strictly validated.
export const uploadCss=`
.upload-view{display:grid;gap:16px;min-width:0;max-width:100%}
.upload-view h2,.upload-view h3,.upload-view h4,.upload-view p{margin:0;min-width:0;overflow-wrap:anywhere}
.upload-view h2{font-size:18px;font-weight:620}
.upload-view h3{font-size:16px;font-weight:600}
.upload-view h4{font-size:14px;font-weight:600}
.upload-view .upload-panel{display:grid;gap:12px;min-width:0;padding:18px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface)}
.upload-view .upload-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.upload-view .upload-output,.upload-view .upload-meta{min-width:0;display:grid;align-content:start;gap:10px}
.upload-view .upload-preview{display:grid;align-content:center;justify-items:center;gap:8px;min-width:0;aspect-ratio:16/9;max-height:420px;padding:14px;text-align:center;background:#000;border:1px solid var(--line);border-radius:8px}
.upload-view .upload-preview svg{width:28px;height:28px;color:var(--dim)}
.upload-view .upload-preview[data-ready=true]{display:block;padding:0;overflow:hidden;aspect-ratio:16/9;max-height:420px;min-height:160px}
.upload-view .upload-preview iframe{display:block;width:100%;height:100%;min-width:0;border:0}
.upload-view .upload-preview-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.upload-view .upload-preview-actions .btn{min-height:38px;min-width:0;white-space:normal;overflow-wrap:anywhere;text-align:center;display:inline-flex;align-items:center;justify-content:center}
.upload-view .upload-preview-grant{border:1px solid var(--line-hi);padding:10px;border-radius:6px;display:grid;gap:8px;min-width:0}
@media(max-width:760px){.upload-view .upload-preview-actions .btn{min-height:44px}}

.upload-view .upload-label{font-size:12px;color:var(--muted);line-height:1.4}
.upload-view .upload-status{font-size:12px;color:var(--muted);font-weight:550;line-height:1.4;display:inline-block}
.upload-view .upload-status[data-verified=true]{color:var(--good)}
.upload-view .upload-output-select{font:inherit;font-size:16px;width:100%;min-width:0;max-width:100%;min-height:44px;background:var(--surface-hi);color:var(--text);border:1px solid var(--line-hi);border-radius:6px;padding:8px}
.upload-view .upload-facts{display:grid;min-width:0;gap:0;margin:0}
.upload-view .upload-fact{display:flex;gap:10px;align-items:start;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line)}
.upload-view .upload-fact dt{font-size:13px;color:var(--muted);min-width:0;overflow-wrap:anywhere}
.upload-view .upload-fact dd{text-align:right;font-size:13px;margin:0;min-width:0;overflow-wrap:anywhere;font-weight:500}
.upload-view .upload-provider-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;min-width:0}
.upload-view .upload-provider{display:grid;gap:10px;min-width:0;padding:14px;border:1px solid var(--line);border-radius:8px;background:var(--surface-hi)}
.upload-view .upload-provider-head{display:flex;gap:10px;align-items:center;min-width:0}
.upload-view .upload-provider-head img{display:block;width:28px;height:28px;flex:0 0 28px;object-fit:contain}
.upload-view .upload-provider-head>div{min-width:0}
.upload-view .upload-provider .btn{width:100%;min-width:0;min-height:38px;white-space:normal;overflow-wrap:anywhere;text-align:center}
.upload-view .upload-provider .btn:disabled{cursor:not-allowed;opacity:.7;color:var(--muted);background:var(--surface);border-color:var(--line)}
.upload-view .upload-note{line-height:1.5;color:var(--muted);font-size:13px}
.upload-view .upload-metadata-control{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.upload-view .upload-metadata-control .btn{min-height:38px;min-width:0;white-space:normal}
.upload-view .upload-private-metadata{display:grid;gap:14px;min-width:0;border-top:1px solid var(--line);padding-top:14px}
.upload-view .upload-private-metadata dl{display:grid;gap:14px;margin:0;min-width:0}
.upload-view .upload-private-metadata dl>div{display:grid;gap:4px;min-width:0}
.upload-view .upload-private-metadata dt{font-size:12px;font-weight:550;color:var(--muted)}
.upload-view .upload-private-metadata dd{font-size:14px;line-height:1.5;margin:0;white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
.upload-view .upload-tags{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
.upload-view .upload-tags span{padding:3px 7px;border:1px solid var(--line-hi);border-radius:5px;max-width:100%;overflow-wrap:anywhere;font-size:12px}
@media(max-width:760px){.upload-view .upload-metadata-control .btn{min-height:44px}}
@media(max-width:760px){.upload-view .upload-grid{grid-template-columns:minmax(0,1fr)}.upload-view .upload-panel{padding:14px}.upload-view .upload-provider .btn{min-height:44px}}
@media(max-width:460px){.upload-view .upload-provider-list{grid-template-columns:minmax(0,1fr)}}
`;

// The three marks already in the directory are reused from its trusted,
// fixed server-side template. The separate Facebook mark is its official
// 60 px favicon, stored locally (LICENSES.md). No runtime third-party loads.
export function uploadProviderLogos(directoryMarkup){
 const logos={facebook:'iVBORw0KGgoAAAANSUhEUgAAADwAAAA8CAYAAAA6/NlyAAAFOklEQVR4nN2bP2wbVRzHP7/XKDlFQjooK02KRCWWEMJUpBYrXQutysBCRaggjcRQp0gsQf0DEmuTpUqdQi0QCwstZWJonDIgMRCnTHQgV1q2Qq+LfTayfwy2G//Pne/OifuRTo7v3v3e75vfe8/v/e6dEBN2Uu1ijkQZJhHGRJlUsIHxpqIOgqOKK7CBIWNZZN1FcePwS6I0ZifV9nKcQUkgJEIZEzJa5rrs4Ya3LE4kDhKRYGtOE5Q4H1pkJ4QMwkVvWTLhTYUgdqGtbJaF+eIVudGrgZ4EW3M6TolrfRTaiJCuRtwJeqsJesPIaT2jJdZ3TCyAMkOZW9asvhf0Vt8RtpNq53OcF0gGrSROFC4VUnLWb3lfgu2k2oUcqwqTPXsWIwLrajjhp4lvK9ia03HKrNL6+7nb2MQwvZ3oroIHSGyNTavIlJvuPGnpOmhJme8ZHLEA+wvD3LJn1O5UYKjThZFZvRR3n514AQ6/BBP7YGxv5ajn3j+Vzzv34d5D2HgAP9/tblPh1fww54C2A1nbJm19qDMI1wIr8IE9Ch8dgZMHWwVuh/MQXl7wVVQVzhZSsth8oUVwnP320AFYmQkutEYAwSg8EsNU8yDW2ofLXCAGsZ++CT993LvYoAg8i/JV8/kGwcOzehwIPHvZjncPwsLRqK36QElYc5qoP2WavlyKus6xvZXo7hCCcq7+xBPB1geaIIamvHC0f824LU1R3orwHs5HXdfYXjj5etRWA9MQZQPVkVmjX/0cOhC1xR5RErXJyBCAljkeaa6nyluTwe+5/Qd888vWBKM2+QjZLcQbJglcGAIQ4RgaymBb9j3vv6wCp9MVse2oCe8Z4XDlY0Zta5hHIc21JX/Ff9nPb8IXP8bhxRPUKvKcsYbimS8HaYKq8G2HyEZJboQ3DCaeVE0QwbfvRtBkfSDKfiPwSvxVdedxvi/ViAgTRgW7L9V1we2PYFSZNOhALfBDIWAbBiujEZbxwHnpQUesWQ015Vg42p/VkALvXIabG+HMDE6EFf76N7wZAzjhzcTP4xxs3A9txjEKbnh34icCsSA4RiBcr+gTd/4Ob0PhsVHIhjcVL0o0U09RskZLg9GH74Rv0ophzRRLZMK7EzMKvz8Ib8byyBrS4iK9i1Yqy7uWI6iddjaqR/Y+uLlePawiZNy0uENVr9egt2Xi5Vvt17K1pwx++CELn3zXS+2+UVVuQDWn5RVZtIZ7y1q6ufb//bEAg4ybj389LKYiuDLTCtmsdz1CpvaMaWtqWeLiTvkTM4rwWe3LE8HeVck8pVF26je0NS4enr4oq4H5+hMNgqtRXu2vT7GhCOlcqnHXXuvyUDilGk+eus849X23Rotgb1kc06bggKHAhXZbmNomAPIpWVRlMWan4kJFWfJS8nW7ix0zHoX/uKiwHp9f8SCwnl+R+U7XO6d40uIWikwDm3E4FhObani7W4HuOa20uJiBEf2nn62H2ybxvGVxMEzv4uatAr9Zo7zmZ3Opr6yltyxOISVT1YEshifJPaOiLI2McsTvSyGB0rSFFZlHOcUuaOKqPFKYz6/IfJA3YALnpb0VSVf7dZqdibairMoepgopWQp6c0+JeG9ZHC8l75dLnKAS7X4IV5RVykx7K7Lt4NSJUE8eil/KdS8lL1JmujoHV6IX3yj0arhXeTpuHw5C1YmMNafjWuKYGI6xlTIKskFI6/7KIKxZoyxF+ZZaJIJrVJvZErD0a1JtKvutE8AEW6/hjTfd5mgJFyGrZbJa5t7oM6zVRHpROgj8D68G8f+RF+EgAAAAAElFTkSuQmCC'};
 for(const id of ['youtube','tiktok','instagram']){
  const re=new RegExp('data-api-provider="'+id+'"><summary[^>]*><img(?: class="[^"]+")? src="data:image/png;base64,([A-Za-z0-9+/=]+)"');
  const match=re.exec(directoryMarkup);
  if(match)logos[id]=match[1];
 }
 return logos;
}

export function createUploadUI(deps){
 const doc=deps.document||document;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n};
 const names={youtube:'YouTube',tiktok:'TikTok',instagram:'Instagram',facebook:'Facebook'};
 const reasonLabels={
  verified_media_receipt_missing:'Private video file not yet verified.',
  final_approval_required:'Final approval is required.',
  independent_review_required:'Independent review is required.',
  final_output_missing:'Final video is not registered.',
  already_published:'This run has a completed legacy upload.',
  upload_review_required:'Verified metadata and source review is required.',
  upload_in_progress:'An upload operation is already in progress.',
  review_in_progress:'The final metadata and source review is in progress.',
  approved_review_pending_media:'Approval recorded. Private video file verification is pending.',
 };
 const formats={short:'Short',video:'Video',clip:'Clipped'};
 const clean=(v,max=140)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v)?v:null;
 const hash=/^[0-9a-f]{40}$/;
 let host=null,scope=null,epoch=0,controller=null,loaded=false,candidates=[],providers={},selection='',state='idle';
 let metaController=null,metaEpoch=0,metaState='idle',metaResult=null;
 let mediaController=null,mediaEpoch=0,mediaState='idle',mediaResult=null,grantOpen=false;
 let socialEnabled=false,socialUI=null,socialHost=null;
 function socialSelection(){
  const c=candidates.find(x=>x.key===selection);
  if(!c?.reviewVerified||!c.finalApproved||!c.outputRecorded||mediaState!=='ready'||mediaResult?.key!==c.key)return null;
  return {run:c.run,creation_instance:c.creationInstance,source_head:c.sourceHead,revision:c.revision,review_verified:true,final_approved:true,media_available:true};
 }
 function resetSocial(){socialEnabled=false;socialUI?.reset();socialUI=null;socialHost?.remove();socialHost=null}
 function paintSocial(){
  if(!socialEnabled||typeof deps.createSocialUI!=='function')return;
  if(!socialUI)socialUI=deps.createSocialUI({document:doc,logos:deps.logos,identity:deps.identity,active:()=>socialEnabled&&deps.active(),canRead:deps.canRead,selection:socialSelection,authLost:deps.authLost});
  if(!socialHost){socialHost=el('section',undefined,'upload-panel');host.append(socialHost)}
  else if(socialHost.parentNode!==host)host.append(socialHost);
  socialUI.mount(socialHost);
 }
 const live=()=>deps.active()&&deps.canRead()?deps.identity():null;
 function clearMetadata(){metaEpoch++;metaController?.abort();metaController=null;metaResult=null;metaState='idle'}
 function clearMedia(){mediaEpoch++;mediaController?.abort();mediaController=null;mediaState='idle';mediaResult=null;grantOpen=false}
 function invalidate(){epoch++;controller?.abort();controller=null;clearMetadata();clearMedia();resetSocial();host?.replaceChildren();host=null;scope=null;loaded=false;candidates=[];providers={};selection='';state='idle'}
 function sync(){if(live()!==scope)invalidate()}
 function owns(at,ownScope){return at===epoch&&scope!==null&&scope===ownScope&&scope===live()}
 function normalize(x){
  if(!x||!Object.hasOwn(formats,x.format)||typeof x.run!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(x.run)||x.run.startsWith('draft-')||['constructor','prototype','__proto__'].includes(x.run)||!Number.isSafeInteger(x.revision)||x.revision<1
    ||typeof x.creation_instance!=='string'||!/^[0-9a-f]{32}$/.test(x.creation_instance)||!hash.test(x.source_head||''))return null;
  const key=JSON.stringify([x.run,x.creation_instance,x.revision,x.source_head]);
  return {key,run:x.run,format:x.format,revision:x.revision,creationInstance:x.creation_instance,sourceHead:x.source_head,
   outputRecorded:x.final_output_recorded===true,reviewRecorded:x.review_recorded===true,reviewVerified:x.review_verified===true,
   approvalRecorded:x.final_approval_recorded===true,finalApproved:x.final_approved===true,
   mediaAvailable:x.media_available===true,reason:Object.hasOwn(reasonLabels,x.reason)?reasonLabels[x.reason]:'The verified output is not available.'};
 }
 function normalizedProvider(x){
  return x&&['verified','unlinked','unavailable'].includes(x.status)?{status:x.status,account:clean(x.account_label)}:{status:'unavailable',account:null};
 }
 function status(text,verified=false){
  const n=el('span',text,'upload-status');n.dataset.verified=String(verified===true);return n;
 }
 function fact(list,label,text,ok=false){const row=el('div',undefined,'upload-fact'),dt=el('dt',label),dd=el('dd');dd.append(status(text,ok));row.append(dt,dd);list.append(row)}
 function card(id){
  const name=names[id],provider=providers[id]||normalizedProvider(null),node=el('article',undefined,'upload-provider');
  const head=el('div',undefined,'upload-provider-head'),details=el('div');
  if(typeof deps.logos?.[id]==='string'&&/^[A-Za-z0-9+/=]+$/.test(deps.logos[id])){
   const logo=el('img');logo.src='data:image/png;base64,'+deps.logos[id];logo.alt='';logo.width=28;logo.height=28;head.append(logo);
  }
  details.append(el('h4',name),status(provider.status==='verified'?'Account verified':provider.status==='unlinked'?'Not linked':'Connection not verified',provider.status==='verified'));
  if(provider.status==='verified'&&provider.account)details.append(el('p',provider.account,'upload-label'));
  head.append(details);node.append(head);
  const button=el('button','Upload to '+name,'btn');button.type='button';
  // No verified server publishing operation currently exists. It is
  // intentionally impossible to enable it with a response flag alone.
  button.disabled=true;node.append(button);return node;
 }
 function paint(){
  if(!host||!owns(epoch,scope))return;
  const active=candidates.find(x=>x.key===selection)||null;
  const currentReady=active&&mediaState==='ready'&&mediaResult?.key===active.key?mediaResult:null;
  const oldSection=host.firstElementChild,oldFrame=host.querySelector?.('.upload-preview iframe'),oldGrid=host.querySelector?.('.upload-grid');
  // Keep an already opened Drive iframe mounted when unrelated metadata
  // readback re-renders; do not restart playback or repeat Google auth loads.
  const preserve=!!(currentReady&&oldSection&&oldGrid&&oldFrame?.getAttribute('src')===currentReady.preview);
  if(!preserve){if(socialEnabled&&socialHost?.parentNode===host){for(const child of Array.from(host.children))if(child!==socialHost)child.remove()}else host.replaceChildren()}
  host.classList.add('upload-view');
  const section=el('section',undefined,'upload-panel');
  section.append(el('h2','Verified outputs'));
  const feedback=el('p',state==='loading'?'Checking verified outputs…':state==='error'?'Could not check verified outputs. Refresh to retry.':state==='denied'?'Your account does not have upload access.':!candidates.length?'No verified outputs available.':active?(active.reviewVerified&&active.finalApproved?(currentReady?'Review, approval and private Drive output verified.':'Review and approval recorded. Private output verification is still required.'):'Output review or approval is not yet verified.'):'Select an output to review.','upload-note');feedback.setAttribute('role','status');feedback.dataset.uploadFeedback='true';section.append(feedback);
  const grid=el('div',undefined,'upload-grid'),left=el('div',undefined,'upload-output'),right=el('div',undefined,'upload-meta');
  if(!preserve&&candidates.length){
   const select=el('select',undefined,'upload-output-select');select.setAttribute('aria-label','Select upload output');
   for(const c of candidates){const opt=el('option',c.run+' · '+formats[c.format]);opt.value=c.key;select.append(opt)}
   select.value=selection;select.onchange=()=>{if(!owns(epoch,scope))return;if(selection===select.value)return;clearMetadata();clearMedia();selection=select.value;paint()};left.append(select);
  }
  if(!preserve){
   const preview=el('div',undefined,'upload-preview');
   if(currentReady){
    preview.dataset.ready='true';const frame=el('iframe');frame.setAttribute('title','Verified Drive video preview');frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');frame.setAttribute('referrerpolicy','no-referrer');frame.setAttribute('allow','fullscreen');frame.setAttribute('allowfullscreen','');frame.setAttribute('loading','lazy');frame.setAttribute('src',currentReady.preview);preview.append(frame);
   }else{
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.5');svg.setAttribute('aria-hidden','true');
    const path=doc.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M5 4h14v16H5zM10 8l5 4-5 4z');svg.append(path);preview.append(svg);
    preview.append(el('h3','Drive preview'),el('p',active?'Verify private Drive output to view it.':'Select a verified output to preview.','upload-label'));
   }
   left.append(preview);
   if(currentReady){
    if(currentReady.filename)left.append(el('p',currentReady.filename,'upload-label'));
    const actions=el('div',undefined,'upload-preview-actions');
    for(const [label,url] of [['Open in Drive',currentReady.view],['Download',currentReady.download]]){
     const link=el('a',label,'btn');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';actions.append(link)
    }
    left.append(actions,el('p','If the preview asks for Google login, open the private video in Drive.','upload-label'))
   }else if(active?.reviewVerified&&active.finalApproved&&active.outputRecorded){
    const actions=el('div',undefined,'upload-preview-actions'),captured=active.key,at=epoch,ownScope=scope;
    const ownsAction=()=>owns(at,ownScope)&&selection===captured;
    const noticeText=mediaState==='reader_required'?'Your verified email needs read-only access to this video.':mediaState==='missing'?'Verified Drive video not found.':mediaState==='unavailable'||mediaState==='error'?'Drive video could not be verified.':mediaState==='denied'?'Drive access denied.':mediaState==='stale'?'Output changed. Refresh the Upload tab.':mediaState==='grant_uncertain'?'Access change not confirmed. Check Drive access again.':'';
    const notice=el('span',noticeText,'upload-label');notice.setAttribute('role','status');
    if(mediaState==='reader_required'&&grantOpen){
     const prompt=el('div',undefined,'upload-preview-grant'),confirm=el('button','Grant reader access','btn'),cancel=el('button','Cancel','btn');
     prompt.append(el('p','Allow your verified email to view and download this video only. Private Drive access remains until removed in Drive, even after signing out.','upload-note'));
     confirm.type=cancel.type='button';confirm.onclick=()=>{if(ownsAction()&&grantOpen)void readMedia(active,'grant-reader')};cancel.onclick=()=>{if(!ownsAction())return;grantOpen=false;paint()};actions.append(confirm,cancel);prompt.append(actions);left.append(prompt,notice);
    }else{
     const isGrant=mediaState==='reader_required',btn=el('button',mediaState==='loading'?'Checking Drive…':mediaState==='granting'?'Granting access…':isGrant?'Grant access':'Prepare Drive preview','btn');btn.type='button';btn.disabled=['loading','granting','stale'].includes(mediaState);
     btn.onclick=()=>{if(!ownsAction())return;if(isGrant){grantOpen=true;paint()}else void readMedia(active,'inspect')};actions.append(btn);left.append(actions,notice);
    }
   }
  }
  right.append(el('h3','Metadata & source review'));
  const facts=el('dl',undefined,'upload-facts');
  fact(facts,'Format',active?formats[active.format]:'—');
  fact(facts,'Revision',active?String(active.revision):'—');
  fact(facts,'Independent review record',active?(active.reviewVerified?'Verified record':active.reviewRecorded?'Recorded · not verified':'Pending'):'—',active?.reviewVerified);
  fact(facts,'Final approval record',active?(active.finalApproved?'Verified record':active.approvalRecorded?'Recorded · not verified':'Pending'):'—',active?.finalApproved);
  fact(facts,'Final video',active?(active.outputRecorded?'Registered':'Not registered'):'—',false);
  fact(facts,'Drive output',active?(currentReady?'File verified':'Not verified'):'—',!!currentReady);
  right.append(facts);
  if(active&&!currentReady)right.append(el('p',active.reason,'upload-note'));
  if(active?.reviewVerified&&active.finalApproved){
   const control=el('div',undefined,'upload-metadata-control');
   const btn=el('button',metaState==='loading'?'Checking metadata…':metaState==='ready'?'Refresh metadata':'View reviewed metadata','btn');btn.type='button';btn.disabled=metaState==='loading';
   const captured=active.key;btn.onclick=()=>{if(owns(epoch,scope)&&selection===captured)void readMetadata(active)};
   const notice=el('span',metaState==='error'?'Private metadata unavailable. Retry.':metaState==='denied'?'Metadata access denied.':metaState==='stale'?'Output changed. Refresh the Upload tab.':metaState==='ready'?'Private package verified.':'','upload-label');notice.setAttribute('role','status');
   if(metaState==='stale')btn.disabled=true;
   control.append(btn,notice);right.append(control);
  }
  if(preserve){oldGrid.querySelector('.upload-meta').replaceWith(right);oldSection.querySelector('[data-upload-feedback]').replaceWith(feedback);oldSection.querySelector('.upload-private-metadata')?.remove()}
  else{grid.append(left,right);section.append(grid)}
  if(active&&metaResult?.key===active.key&&metaState==='ready'){
   const metadata=el('section',undefined,'upload-private-metadata'),rows=el('dl');
   metadata.append(el('h3','Reviewed publishing metadata'));
   for(const [label,key] of [['Title','title'],['Description','description'],['Tags','tags'],['Summary','summary']]){
    const block=el('div'),data=el('dd');block.append(el('dt',label));
    if(key==='tags'&&metaResult.data.tags.length){const tags=el('div',undefined,'upload-tags');for(const tag of metaResult.data.tags)tags.append(el('span',tag));data.append(tags)}
    else data.textContent=key==='tags'?'—':metaResult.data[key];
    block.append(data);rows.append(block)
   }
   metadata.append(rows);(preserve?oldSection:section).append(metadata);
  }
  if(preserve){if(socialEnabled)paintSocial();return}
  if(socialEnabled&&socialHost?.parentNode===host)host.insertBefore(section,socialHost);else host.append(section);
  if(socialEnabled&&typeof deps.createSocialUI==='function'){paintSocial();return}
  const destinations=el('section',undefined,'upload-panel');
  destinations.append(el('h2','Publish to'),el('p','Only accounts verified for your signed-in identity may publish.','upload-label'));
  const social=el('div',undefined,'upload-provider-list');for(const id of Object.keys(names))social.append(card(id));
  destinations.append(social,el('p','Download the verified video to upload manually. Direct platform publishing is not active.','upload-note'));host.append(destinations);
 }
 function normalizeMedia(j,active){
  if(!j||j.run!==active.run||j.creation_instance!==active.creationInstance||j.source_head!==active.sourceHead||j.revision!==active.revision||!['reader_required','ready','missing','unavailable'].includes(j.state))return null;
  if(j.state!=='ready'){
   if(['preview_url','view_url','download_url'].some(k=>j[k]!==null&&j[k]!==undefined))return null;
   return {key:active.key,state:j.state}
  }
  const prefix='https://drive.google.com/file/d/';
  const match=typeof j.view_url==='string'&&/^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,200})\/view$/.exec(j.view_url);
  if(!match)return null;
  const id=match[1],preview=prefix+id+'/preview',view=prefix+id+'/view',download='https://drive.google.com/uc?export=download&id='+id;
  if(j.preview_url!==preview||j.view_url!==view||j.download_url!==download)return null;
  return {key:active.key,state:'ready',preview,view,download,filename:clean(j.filename,255)};
 }
 async function readMedia(active,action){
  if(mediaController||!owns(epoch,scope)||selection!==active.key||!active.reviewVerified||!active.finalApproved||!active.outputRecorded||!['inspect','grant-reader'].includes(action))return;
  if(action==='grant-reader'&&(mediaState!=='reader_required'||!grantOpen))return;
  const grant=action==='grant-reader',at=epoch,ownScope=scope,seq=++mediaEpoch,abort=new AbortController();mediaController=abort;mediaState=grant?'granting':'loading';mediaResult=null;grantOpen=false;paint();let timer;
  const current=()=>owns(at,ownScope)&&seq===mediaEpoch&&selection===active.key&&mediaController===abort;
  try{
   const body={run:active.run,creation_instance:active.creationInstance,expected_head:active.sourceHead,expected_revision:active.revision,action,...(grant?{confirmed:true}:{})};
   const {r,j}=await Promise.race([deps.request('/api/upload/media',body,abort.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('Drive request timed out'))},30000)})]);
   if(!current())return;
   if(r.status===401){deps.authLost();return}
   if(r.status===403){mediaState='denied';return}
   if(r.status===409){mediaState='stale';return}
   const data=r.ok?normalizeMedia(j,active):null;
   if(!data){mediaState=grant?'grant_uncertain':'error';return}
   mediaResult=data;mediaState=grant&&data.state!=='ready'?'grant_uncertain':data.state;
  }catch{if(current())mediaState=grant?'grant_uncertain':'error'}
  finally{clearTimeout(timer);if(current()){mediaController=null;paint()}}
 }
 function normalizeMetadata(j,active){
  if(!j||j.run!==active.run||j.creation_instance!==active.creationInstance||j.source_head!==active.sourceHead||j.revision!==active.revision)return null;
  const v=j.metadata,allowed=['title','description','tags','summary'];
  const bounded=(s,n)=>typeof s==='string'&&s.length<=n&&!!s.trim()&&!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s);
  if(!v||Object.keys(v).length!==allowed.length||!allowed.every(k=>Object.hasOwn(v,k))||!bounded(v.title,100)||!bounded(v.description,5000)||!bounded(v.summary,4000)||!Array.isArray(v.tags)||v.tags.length>40||v.tags.some(t=>!bounded(t,100))||new Set(v.tags).size!==v.tags.length)return null;
  return {title:v.title,description:v.description,tags:[...v.tags],summary:v.summary}
 }
 async function readMetadata(active){
  if(metaController||!owns(epoch,scope)||selection!==active.key||!active.reviewVerified||!active.finalApproved)return;
  const at=epoch,ownScope=scope,seq=++metaEpoch,abort=new AbortController();metaController=abort;metaState='loading';metaResult=null;paint();let timer;
  const current=()=>owns(at,ownScope)&&seq===metaEpoch&&selection===active.key&&metaController===abort;
  try{
   const {r,j}=await Promise.race([deps.request('/api/upload/metadata',{run:active.run,creation_instance:active.creationInstance,expected_head:active.sourceHead,expected_revision:active.revision},abort.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('Metadata request timed out'))},30000)})]);
   if(!current())return;
   if(r.status===401){deps.authLost();return}
   if(r.status===403){metaState='denied';return}
   if(r.status===409){metaState='stale';return}
   const data=r.ok?normalizeMetadata(j,active):null;
   if(!data){metaState='error';return}
   metaResult={key:active.key,data};metaState='ready';
  }catch{if(current())metaState='error'}
  finally{clearTimeout(timer);if(current()){metaController=null;paint()}}
 }
 async function read(){
  if(controller||loaded||!owns(epoch,scope))return;
  const at=epoch,ownScope=scope,abort=new AbortController();controller=abort;state='loading';paint();let timer;
  try{
   const {r,j}=await Promise.race([deps.request('/api/upload',undefined,abort.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('Upload request timed out'))},15000)})]);
   if(!owns(at,ownScope))return;
   if(r.status===401){deps.authLost();return}
   if(r.status===403){state='denied';loaded=true;return}
   if(!r.ok||j?.available!==true||!Array.isArray(j.candidates)||j.candidates.length>500){state='error';loaded=true;return}
   const rows=j.candidates.map(normalize).filter(Boolean);const keys=new Set();candidates=rows.filter(x=>{if(keys.has(x.key))return false;keys.add(x.key);return true});
   // Prefer independently verified + approved output; all other rows
   // remain visibly blocked rather than being described as ready.
   candidates.sort((a,b)=>Number(b.reviewVerified&&b.finalApproved)-Number(a.reviewVerified&&a.finalApproved)||a.run.localeCompare(b.run)||b.revision-a.revision);
   if(!candidates.some(x=>x.key===selection))selection=candidates[0]?.key||'';
   providers=Object.create(null);
   for(const id of Object.keys(names))providers[id]=normalizedProvider(j.providers?.[id]);
   socialEnabled=j.social_link_enabled===true&&typeof deps.createSocialUI==='function';
   state='ready';loaded=true;
  }catch{if(owns(at,ownScope)){state='error';loaded=true}}
  finally{clearTimeout(timer);if(controller===abort){controller=null;if(owns(at,ownScope))paint()}}
 }
 function mount(node){sync();scope=live();host=node;if(!scope)return;paint();void read()}
 return {mount,sync,reset:invalidate};
}
