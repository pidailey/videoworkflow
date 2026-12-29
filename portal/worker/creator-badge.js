// Common read-only creator presentation. The server is the only identity
// authority: no account-derived guesses, role labels, emails or extra reads.
export const creatorBadgeCss=`
.creator-badge{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;color:var(--muted);font-size:11px;font-weight:500;line-height:1.3;vertical-align:middle;overflow-wrap:anywhere}
.creator-badge .creator-name{min-width:0;max-width:100%;overflow-wrap:anywhere;color:var(--muted)}
.creator-avatar{display:inline-grid;place-items:center;position:relative;isolation:isolate;width:24px;height:24px;flex:0 0 24px;overflow:hidden;border-radius:50%;border:1px solid #303030;background:#111;color:#a8a8a8}
.creator-avatar::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;position:absolute;top:5px;left:calc(50% - 3px);pointer-events:none}
.creator-avatar::after{content:"";width:11px;height:7px;border-radius:7px 7px 2px 2px;background:currentColor;position:absolute;bottom:3px;left:calc(50% - 5.5px);pointer-events:none}
.creator-avatar .creator-avatar-image{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:50%;z-index:1;background:#111}
.creator-avatar-image[hidden]{display:none!important}
.run-heading-with-creator{display:grid;gap:5px;flex:1;min-width:110px}
.run-heading-with-creator>strong{font-size:15px;font-weight:650;overflow-wrap:anywhere}
.creator-run-choice{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;flex-wrap:wrap}
.creator-run-choice>button{min-width:0;overflow-wrap:anywhere;text-align:left;flex:1 1 112px;min-height:44px}
.creator-run-list{display:grid;gap:7px;max-height:min(42vh,320px);overflow-y:auto;min-width:0}
.creator-run-button{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;min-width:0;width:100%;text-align:left;min-height:44px;overflow-wrap:anywhere}
.creator-run-button>span:first-child{min-width:0;flex:1 1 90px;overflow-wrap:anywhere}
.creator-run-button[aria-pressed="true"]{border-color:var(--accent);background:#141414}
.creator-run-picker{position:relative;min-width:0;max-width:300px}
.creator-run-picker>summary{display:flex;align-items:center;gap:8px;justify-content:space-between;min-height:44px;min-width:0;padding:7px 11px;border:1px solid #303030;border-radius:8px;color:var(--text);background:#080808;cursor:pointer;list-style:none;overflow-wrap:anywhere}
.creator-run-picker>summary::-webkit-details-marker{display:none}
.creator-run-picker>summary::after{content:"⌄";font-size:14px;flex:none;color:var(--muted)}
.creator-run-picker[open]>summary::after{content:"⌃"}
.creator-run-picker .creator-run-options{position:absolute;right:0;top:calc(100% + 7px);width:min(340px,calc(100vw - 26px));max-height:min(55vh,360px);overflow:auto;z-index:35;display:grid;gap:6px;padding:8px;background:#080808;border:1px solid #303030;border-radius:10px;box-shadow:0 6px 16px #000}
.creator-run-picker .creator-run-options button{border-radius:8px}
.creator-run-picker:not([open]) .creator-run-options{display:none}
@media(max-width:760px){.creator-run-picker{max-width:100%}.creator-run-picker .creator-run-options{position:static;width:100%;margin-top:6px;max-height:42vh}.creator-run-picker>summary{min-height:44px}.creator-run-button{min-height:44px}.creator-run-choice>button{min-height:44px}}
`;
export function createCreatorBadges(){
 const failed=new Set(),resident=new Map(),limit=64,slug=/^[a-z0-9][a-z0-9-]{0,63}$/,username=/^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/,avatar=/^\/api\/run-creator\/([a-z0-9][a-z0-9-]{0,63})\/([A-Za-z0-9][A-Za-z0-9_-]{0,99})\/([a-f0-9]{32})\/avatar\?v=([1-9][0-9]{0,15})$/;
 const knownKinds=new Set(['portal','console_master','console_drive']);
 const empty=state=>({state,label:state==='unknown'?'Unknown':'Creator not verified',avatar:null});
 function view(record,{pipeline,run,allowed=true}={}){
  if(!allowed)return empty('unknown');
  // Video v6 has no authenticated creation receipt. Its authoritative legacy
  // snapshots may omit the field; never derive it from Git commits or agents.
  if(!record||typeof record!=='object'||!Object.hasOwn(record,'creator'))return empty(pipeline==='video'?'unknown':'unverified');
  const c=record.creator;if(c===null)return empty('unknown');
  if(!c||typeof c!=='object'||Array.isArray(c)||!knownKinds.has(c.kind))return empty('unverified');
  if(c.kind!=='portal')return c.username===null&&c.avatar_url===null?empty('unknown'):empty('unverified');
  if(c.username!==null&&(typeof c.username!=='string'||!username.test(c.username)))return empty('unverified');
  if(c.username===null&&c.avatar_url===null)return empty('unknown');
  if(!Number.isSafeInteger(c.profile_revision)||c.profile_revision<=0)return empty('unverified');
  const state=c.username===null?'unknown':'verified',label=c.username===null?'Unknown':c.username;
  if(c.avatar_url===null)return {state,label,avatar:null};
  const validRun=pipeline==='video'?/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(run||'')&&!String(run).startsWith('draft-'):slug.test(run||'');
  if(typeof c.avatar_url!=='string'||!slug.test(pipeline||'')||!validRun||['__proto__','constructor','prototype'].includes(pipeline)||['__proto__','constructor','prototype'].includes(run))return empty('unverified');
  const m=avatar.exec(c.avatar_url);if(!m||m[1]!==pipeline||m[2]!==run||!Number.isSafeInteger(Number(m[4])))return empty('unverified');
  return {state,label,avatar:c.avatar_url};
 }
 function badge(make,record,scope){
  const primary=view(record,scope),alternate=scope?.fallback?view(scope.fallback,scope):null;
  // The native workspace may not include a creator profile; only use a
  // separately verified current run record, never a raw lifecycle account label.
  const v=primary.state==='unknown'&&!primary.avatar&&alternate&&(alternate.state==='verified'||alternate.avatar)?alternate:primary,node=make('span',undefined,'creator-badge'),portrait=make('span',undefined,'creator-avatar');node.dataset.creatorState=v.state;if(typeof scope?.pipeline==='string'&&typeof scope?.run==='string'&&typeof scope?.slot==='string'){node.dataset.creatorPipeline=scope.pipeline;node.dataset.creatorRun=scope.run;node.dataset.creatorSlot=scope.slot}portrait.setAttribute('aria-hidden','true');
  if(v.avatar&&!failed.has(v.avatar)){const image=make('img',undefined,'creator-avatar-image');image.dataset.creatorSrc=v.avatar;image.dataset.creatorSlot=typeof scope?.slot==='string'?scope.slot:'badge';image.setAttribute('alt','');image.setAttribute('aria-hidden','true');image.setAttribute('loading','lazy');image.setAttribute('decoding','async');image.setAttribute('referrerpolicy','no-referrer');image.setAttribute('width','24');image.setAttribute('height','24');portrait.append(image)}
  node.append(portrait,make('span',v.state==='unverified'?'Creator not verified':'Created by '+v.label,'creator-name'));return node;
 }
 function error(event){const image=event?.target;if(!image?.classList?.contains('creator-avatar-image'))return;const src=image.getAttribute('src');if(image.isConnected!==false&&typeof src==='string'&&avatar.test(src)){if(failed.size>=limit)failed.delete(failed.values().next().value);failed.add(src)}image.hidden=true;image.removeAttribute('src')}
 // Hydrate only the emitted authorized badges. Reattach successful same-slot
 // image nodes after a safe same-scope repaint instead of defeating the private
 // avatar's no-store policy with a fresh download on every freshness update.
 function retire(image){image.hidden=true;image.removeAttribute('src')}
 function hydrate(root){
  if(!root?.querySelectorAll)return;const seen=new Set();
  for(const image of root.querySelectorAll('.creator-avatar-image[data-creator-src]')){
   const src=image.dataset.creatorSrc,slot=image.dataset.creatorSlot||'badge',key=slot+'|'+src;
   if(typeof src!=='string'||!avatar.test(src)||failed.has(src)){retire(image);continue}seen.add(key);
   const old=resident.get(key);if(old&&old!==image){image.replaceWith(old);continue}
   const closed=image.closest?.('details:not([open])');if((closed&&!image.closest?.('summary'))||image.closest?.('[hidden]'))continue;
   if(image.getAttribute('src')!==src)image.setAttribute('src',src);
   if(!old&&resident.size<limit)resident.set(key,image);
  }
  for(const [key,image] of resident)if(!seen.has(key)){retire(image);resident.delete(key)}
 }
 function replaceVisible(root,make,resolve,allowed){
  if(!root?.querySelectorAll)return;
  for(const node of root.querySelectorAll('.creator-badge[data-creator-pipeline][data-creator-run][data-creator-slot]')){
   const {creatorPipeline:pipeline,creatorRun:run,creatorSlot:slot}=node.dataset,record=resolve({pipeline,run,slot});
   if(record===null)continue;
   node.replaceWith(badge(make,record,{pipeline,run,allowed,slot}));
  }
  hydrate(root);
 }
 return {view,badge,error,hydrate,replaceVisible,clear(){for(const image of resident.values())retire(image);resident.clear();failed.clear()}};
}
