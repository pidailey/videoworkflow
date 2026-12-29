// Private model registrations. The browser only receives scoped reference aliases, never credentials.
export function createModelDesk({doc,scope,editable,read,write}){
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n};
 const button=(text,fn)=>{const b=el('button',text,'btn');b.type='button';b.onclick=fn;return b};
 const option=(s,value,label=value)=>{const o=el('option',label);o.value=value;s.append(o)};
 const field=(p,label,n)=>{n.setAttribute('aria-label',label);const l=el('label',null,'pd-field');l.append(el('span',label),n);p.append(l)};
 const labels={reference_unavailable:'Reference unavailable',broker_not_configured:'Broker not connected',unverified:'Not verified',preflight_verified:'Preflight verified',stale:'Verification expired'};
 let generation=0,panel=null,key='';
 function clear(){generation++;key='';if(panel)panel.replaceChildren();panel=null}
 function mount(host,force=false){
  const actor=scope();if(!actor){clear();host.replaceChildren();return}
  if(!force&&panel&&actor===key){if(panel.parentNode!==host)host.replaceChildren(panel);return}
  clear();key=actor;const stamp=generation,root=el('section',null,'pd-desk pd-content');panel=root;host.replaceChildren(root);
  const alive=()=>generation===stamp&&scope()===actor&&root.isConnected;
  const state=el('p','Checking model runtimes…','pd-note');state.setAttribute('role','status');root.append(state);
  async function load(){try{const result=await read();if(!alive())return;if(!Array.isArray(result?.catalog)||!Array.isArray(result?.config?.profiles)||!Number.isSafeInteger(result.config.revision)||!Array.isArray(result.references))throw Error();show(result)}catch{if(alive())root.replaceChildren(el('p','Model configuration unavailable.','pd-note'),button('Try again',load))}}
  function show(result){
   root.replaceChildren();const profileRows=result.config.profiles,rev=result.config.revision,refs=result.references.filter(r=>['local','byok'].includes(r?.type)&&typeof r.id==='string'&&Array.isArray(r.models)&&r.models.length);
   const profiles=el('div',null,'pd-group');profiles.append(el('h2','Runtime profiles'));root.append(profiles);
   const note=el('p',result.brokerConfigured?'Execution is disabled. Verification checks the private connection only.':'Private broker not connected. Model execution is disabled.','pd-note');profiles.append(note);
   const list=el('div',null,'pd-list');profiles.append(list);
   const status=el('p','','pd-note');status.setAttribute('role','status');let busy=false;
   async function save(body){if(busy||!alive()||!editable())return;busy=true;status.textContent='Checking…';try{await write({...body,expectedRevision:rev,confirmed:true},alive);if(alive()){status.textContent='';await load()}}catch{if(alive())status.textContent='Change not confirmed. Refresh the current configuration before retrying.'}finally{busy=false}}
   for(const p of profileRows){if(!p||typeof p.reference!=='string')continue;const row=el('div',null,'pd-row'),label=el('span',null,'pd-row-text');label.append(el('strong',p.model||'Model'),el('small',p.reference+' · '+p.provider));row.append(label,el('span',Object.hasOwn(labels,p.status)?labels[p.status]:'Unavailable','pd-tag'));list.append(row);
    if(editable()){const acts=el('div',null,'pd-actions');if(result.brokerConfigured&&refs.some(r=>r.id===p.reference))acts.append(button('Verify',()=>save({action:'verify',reference:p.reference})));acts.append(button('Remove',()=>{if(alive()&&window.confirm('Remove model profile '+p.reference+'?'))void save({action:'remove',reference:p.reference})}));row.append(acts)}
   }
   if(!profileRows.length)list.append(el('p','No registered profiles.','pd-empty'));
   if(editable()&&refs.length){const form=el('form',null,'pd-form'),ref=el('select'),model=el('select'),consent=el('input'),consentWrap=el('label',null,'pd-check');consent.type='checkbox';ref.required=model.required=true;
    for(const r of refs)option(ref,r.id,r.id+' · '+r.provider);field(form,'Private reference',ref);field(form,'Model',model);consentWrap.append(consent,el('span','Register my provider credential reference. This does not run the model.'));form.append(consentWrap);
    const submit=el('button','Register profile','btn');submit.type='submit';form.append(submit);profiles.append(form);
    function sync(){const sel=refs.find(r=>r.id===ref.value);model.replaceChildren();if(sel)for(const m of sel.models)option(model,m);const byok=sel?.type==='byok';consentWrap.hidden=!byok;consent.checked=false;consent.required=byok;submit.disabled=!sel}ref.onchange=sync;sync();
    form.onsubmit=e=>{e.preventDefault();const r=refs.find(x=>x.id===ref.value);if(!r||!r.models.includes(model.value)||r.type==='byok'&&!consent.checked)return;void save({action:'register',reference:r.id,model:model.value,consent:r.type==='byok'&&consent.checked})}
   }else if(!refs.length)profiles.append(el('p','Configure a private runner or provider credential reference first.','pd-note'));
   profiles.append(status,button('Refresh configuration',load));const catalog=el('div',null,'pd-group'),models=el('div',null,'pd-list');catalog.append(el('h2','Local model catalogue'),models);root.append(catalog);
   for(const m of result.catalog){if(!m||typeof m.label!=='string')continue;const row=el('div',null,'pd-row'),name=el('span',null,'pd-row-text');name.append(el('strong',m.label),el('small',[m.license,Number.isFinite(m.packageGb)?m.packageGb+' GB package':'',m.hardware].filter(Boolean).join(' · ')));row.append(name);
    try{const u=new URL(m.source);if(u.protocol==='https:'&&!u.username&&!u.password&&['huggingface.co','openai.com'].includes(u.hostname)){const a=el('a','Model card');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';a.setAttribute('aria-label',m.label+' model card');row.append(a)}}catch{}models.append(row)
   }
  }void load()
 }return {mount,clear}
}
