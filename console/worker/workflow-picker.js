// Pure route/model and chooser controller; injected into the authenticated Console client.
export function resolveConsoleWorkflowView(pathname,search,videoTabs,navigation){
 const view=new URLSearchParams(search).get('view')||'';
 if(pathname==='/stats'||view==='cloudflare')return {tab:'cloudflare',normalize:false};
 if(view==='api')return {tab:'api',normalize:false};
 if(!view)return {tab:'select',normalize:false};
 if(['qa','review'].includes(view)&&videoTabs.includes('visual-quality'))return {tab:'visual-quality',normalize:true};
 if(videoTabs.includes(view)||['analytics','users'].includes(view))return {tab:view,normalize:false};
 if(['live','agents','reliability','planner','planning'].includes(view))return {tab:'dashboard',normalize:true};
 const m=/^pipeline:([a-z0-9-]+):([a-z]+)$/.exec(view);
 if(m&&Object.hasOwn(navigation,m[1])){
  const page=['live','agents','controls'].includes(m[2])?'dashboard':m[2];
  if(navigation[m[1]].some(row=>row.id===page))return {tab:'pipeline:'+m[1]+':'+page,normalize:page!==m[2]};
 }
 return {tab:'select',normalize:true};
}
export function consoleWorkflowViewUrl(tab){return '/?app=pidailey'+(tab==='select'?'':'&view='+encodeURIComponent(tab))}
export function consoleWorkflowChoices(labels,allowed){
 return [{id:'video',label:'Video',target:'dashboard'},...Object.entries(labels).map(([id,label])=>({id,label,target:'pipeline:'+id+':dashboard'}))].filter(row=>allowed(row.target));
}
export function createWorkflowPicker({$,document,window,esc,choices,eligible,selected,choose,closeOther,lock}){
 let background=null,revision=0,signature='';
 const el=id=>$('#'+id),panel=()=>el('workflow-select-panel'),toggle=()=>el('workflow-select-toggle'),options=()=>el('workflow-select-options'),backdrop=()=>el('workflow-select-backdrop'),closeButton=()=>el('workflow-select-close');
 const chevron='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
 const icon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 10 5-5 5 5m-10 4 5 5 5-5"/></svg>';
 const live=()=>eligible()?choices():[];
 function openNow(){return !!background&&!panel()?.hidden}
 function close(restoreFocus=false){
  const saved=background;background=null;const p=panel(),t=toggle(),b=backdrop();
  if(p){p.inert=true;p.hidden=true}if(b)b.hidden=true;t?.setAttribute('aria-expanded','false');
  if(saved){for(const [node,inert] of saved)node.inert=inert;lock(false,'workflow');if(restoreFocus&&eligible()&&!t?.hidden)t?.focus?.({preventScroll:true})}
 }
 function sync(){
  const t=toggle(),list=options(),rows=live(),current=selected();
  if(!t||!list)return;
  t.hidden=!rows.length;if(!rows.length){close(false);list.innerHTML='';signature='';return}
  const next=JSON.stringify([rows,current]);
  if(next===signature)return;
  signature=next;revision++;
  list.innerHTML=rows.map(row=>'<button type="button" class="workflow-option" data-console-workflow-choice="'+esc(row.id)+'" data-workflow-revision="'+revision+'" aria-pressed="'+String(row.id===current)+'">'+esc(row.label)+'</button>').join('');
  if(openNow()){const items=itemsNow();(items.find(b=>b.getAttribute('aria-pressed')==='true')||items[0]||closeButton())?.focus?.({preventScroll:true})}
 }
 function startMarkup(){
  sync();return '<section class="workflow-start" aria-labelledby="console-workflow-start-title"><div class="workflow-start-icon" aria-hidden="true">'+icon+'</div><h2 id="console-workflow-start-title" tabindex="-1">Getting started</h2><p class="workflow-start-caption">Select a flow to begin.</p><ul class="workflow-start-list" role="list" aria-label="Available workflows">'+live().map(row=>'<li><button type="button" class="workflow-start-row" data-console-workflow-choice="'+esc(row.id)+'" data-workflow-revision="'+revision+'"><span>'+esc(row.label)+'</span>'+chevron+'</button></li>').join('')+'</ul></section>'
 }
 function itemsNow(){return Array.from(options()?.children||[]).filter(el=>!el.hidden&&!el.disabled)}
 function open(){
  sync();const p=panel(),t=toggle(),b=backdrop(),shell=$('#workflow-shell');if(!eligible()||!p||!t||!b||!shell||t.hidden||shell.hidden)return false;
  if(openNow())return true;
  closeOther();background=[[shell,Boolean(shell.inert)]];shell.inert=true;
  lock(true,'workflow');p.inert=false;p.hidden=false;b.hidden=false;t.setAttribute('aria-expanded','true');
  const items=itemsNow();(items.find(x=>x.getAttribute('aria-pressed')==='true')||items[0]||closeButton())?.focus?.({preventScroll:true});return true
 }
 function pick(id,stamp){
  if(String(stamp)!==String(revision)||!eligible())return false;
  const row=live().find(x=>x.id===id);if(!row)return false;
  close(false);choose(row.target);return true
 }
 function key(e){
  if(!openNow())return false;
  if(e.key==='Escape'){e.preventDefault?.();close(true);return true}
  if(e.key==='Tab'){
   const all=[closeButton(),...itemsNow()].filter(x=>x&&!x.hidden&&!x.disabled),first=all[0],last=all.at(-1),at=document.activeElement;
   if(first&&(e.shiftKey&&at===first||!e.shiftKey&&at===last||!all.includes(at))){e.preventDefault?.();(e.shiftKey?last:first).focus?.()}return true
  }
  if((e.metaKey||e.ctrlKey)&&String(e.key).toLowerCase()==='k'){e.preventDefault?.();return true}
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&options()?.contains?.(document.activeElement)){
   const items=itemsNow(),at=items.indexOf(document.activeElement);if(!items.length)return true;e.preventDefault?.();const i=e.key==='Home'?0:e.key==='End'?items.length-1:(at+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items[i]?.focus?.();return true
  }
  return false
 }
 function outside(e){if(openNow()&&e.target?.nodeType&&!panel()?.contains?.(e.target)&&!toggle()?.contains?.(e.target))close(true)}
 function clear(){close(false);revision++;signature='';if(toggle())toggle().hidden=true;if(options())options().innerHTML=''}
 function bind(){
  toggle()?.addEventListener('click',()=>openNow()?close(true):open());closeButton()?.addEventListener('click',()=>close(true));backdrop()?.addEventListener('click',()=>close(true));
  toggle()?.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault?.();if(!openNow())open()}});
  window.addEventListener('pagehide',clear);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')clear()});
 }
 return {open,close,clear,sync,startMarkup,pick,key,outside,bind,openNow}
}
