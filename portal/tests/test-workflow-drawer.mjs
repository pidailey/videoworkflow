// Execute the actual emitted drawer/scroll-lock functions, without a browser,
// network, account or invented workflow choices. Existing portal-ui covers the
// real chooser catalog/selection; this fixture exercises modal lifecycle.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {page,css,client} from '../worker/page.js';
class Style {constructor(){this.values=new Map()}setProperty(k,v,p=''){this.values.set(k,[v,p])}getPropertyValue(k){return this.values.get(k)?.[0]||''}getPropertyPriority(k){return this.values.get(k)?.[1]||''}removeProperty(k){this.values.delete(k)}}
function fixture(width){
 const nodes={},callbacks=new Map(),windowEvents=new Map(),restored=[];let access='full',mobile=width<=760,activeElement=null;
 const node=(id,hidden=false)=>{const attrs={},classes=new Set();return nodes[id]={id,nodeType:1,attrs,children:[],hidden,inert:false,disabled:false,style:new Style(),scrollTop:0,scrollHeight:920,clientHeight:350,classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)},setAttribute(k,v){attrs[k]=String(v)},getAttribute(k){return attrs[k]??null},contains(x){return x===this||this.children.some(c=>c.contains(x))},focus(){activeElement=this}}};
 for(const id of ['portal-topbar','workspace','workspace-main','nav-drawer','drawer-nav','menu','drawer-close','workflow-select-options','workflow-select-toggle','workflow-select-close','account-toggle','account-select','notifications-toggle'])node(id);
 for(const id of ['drawer-backdrop','workflow-select-panel','workflow-select-backdrop','account-popover','account-select-panel','notifications-popover'])node(id,true);
 nodes['workflow-select-panel'].inert=true;nodes['workflow-select-panel'].children=[nodes['workflow-select-close'],nodes['workflow-select-options']];nodes['nav-drawer'].children=[nodes['drawer-nav']];
 const choices=['Video','Other workflow','Last workflow'].map(x=>node(x));nodes['workflow-select-options'].children=choices;choices[1].setAttribute('aria-pressed','true');
 const doc={body:{style:new Style(),classList:{add(){},remove(){}}},documentElement:{style:new Style()},get activeElement(){return activeElement},addEventListener(k,f,o){assert(!callbacks.has(k),'single scroll listener per lock');callbacks.set(k,{f,o})},removeEventListener(k,f,c){assert.equal(callbacks.get(k)?.f,f);assert.equal(c,true);callbacks.delete(k)}};
 doc.body.style.setProperty('position','relative','important');doc.documentElement.style.setProperty('scroll-behavior','smooth');
 const win={scrollX:7,scrollY:814,scrollTo(x,y){restored.push([x,y]);this.scrollX=x;this.scrollY=y},addEventListener(k,f){const fs=windowEvents.get(k)||[];fs.push(f);windowEvents.set(k,fs)}};
 const narrow={get matches(){return mobile},addEventListener(){}};
 const ctx=vm.createContext({$:id=>nodes[id],document:doc,window:win,narrow,workspaceData:{status:'approved'},approvedMode:()=>access==='full'||access==='read_only',popovers:[['notifications-toggle','notifications-popover'],['account-toggle','account-popover'],['account-select','account-select-panel']],updateIdentity(){}});
 const leftA=client.indexOf('var sectionScrollLock,sectionTouchY;'),leftB=client.indexOf('function transitionView(',leftA);
 const rightA=client.indexOf('let workflowDrawerBackground=null;'),rightB=client.indexOf('function svgIcon(',rightA);
 assert(leftA>=0&&leftB>leftA&&rightA>=0&&rightB>rightA);
 vm.runInContext(client.slice(leftA,leftB)+'\n'+client.slice(rightA,rightB)+`\nthis.open=openWorkflowDrawer;this.close=closeWorkflowDrawer;this.leftOpen=openNav;this.leftClose=closeNav;this.key=workflowDrawerKey;this.outside=workflowDrawerOutside;this.closePop=closePopovers;`,ctx);
 const key=(k,more={})=>{let prevented=false;const consumed=ctx.key({key:k,...more,preventDefault(){prevented=true}});return {consumed,prevented}};
 const wheel=(target,deltaY)=>{let p=false;callbacks.get('wheel').f({target,deltaY,preventDefault(){p=true}});return p};
 const touch=(target,y1,y2)=>{let p=false;callbacks.get('touchstart').f({touches:[{clientY:y1}],target});callbacks.get('touchmove').f({touches:[{clientY:y2}],target,cancelable:true,preventDefault(){p=true}});callbacks.get('touchend').f({});return p};
 const out=node('outside');return {nodes,choices,doc,win,ctx,callbacks,restored,out,key,wheel,touch,get active(){return activeElement},setAccess(a){access=a},setMobile(m){mobile=m},hide(){for(const f of windowEvents.get('pagehide')||[])f()}};
}
const panel=page.match(/<section id="workflow-select-panel"[^>]*>/)?.[0];assert(panel&&!panel.includes('header-popover'));assert.match(panel,/role="dialog" aria-modal="true" aria-labelledby="workflow-select-heading" hidden inert>/);assert.match(page,/<button id="workflow-select-toggle"[^>]*aria-haspopup="dialog"/);assert.match(page,/<button id="workflow-select-backdrop"[^>]*tabindex="-1"[^>]*hidden>/);assert(page.indexOf('id="workflow-select-panel"')>page.indexOf('</main>\n</section>'));assert.match(css,/\.workflow-select-panel\{position:fixed;z-index:40;inset:0 0 0 auto;width:min\(67vw,302px\)/);assert.match(css,/\.workflow-select-options\{flex:1 1 0%;min-height:0[^}]*overflow-y:auto;overscroll-behavior-y:contain/);assert.match(css,/@keyframes workflow-drawer-enter\{from\{transform:translateX\(105%\)\}to\{transform:none\}\}/);assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{\.workflow-select-panel,\.workflow-select-backdrop\{transition:none!important;animation:none!important/);assert(!css.includes(':is(#account-select-panel,#workflow-select-panel)'));assert.match(css,/body\.signed-in #account-select-panel:not\(\[hidden\]\)\{transform-origin:center top;animation:portal-switcher-enter/);
for(const width of [320,375,390,1280]){
 const h=fixture(width),n=h.nodes;assert.equal(h.ctx.open(),true);assert.equal(n['workflow-select-panel'].hidden,false);assert.equal(n['workflow-select-panel'].inert,false);assert.equal(n['workflow-select-backdrop'].hidden,false);assert.equal(n.workspace.inert,true);assert.equal(n['portal-topbar'].inert,true);assert.equal(n['workflow-select-toggle'].getAttribute('aria-expanded'),'true');assert.equal(h.active,h.choices[1]);assert.equal(h.doc.body.style.getPropertyValue('top'),'-814px');assert.equal(h.callbacks.size,5);assert.equal(h.callbacks.get('wheel').o.passive,false);
 // Independent right scroll region; prevent background and boundary scroll.
 assert(h.wheel(h.out,40));assert(h.touch(h.out,120,80));assert(h.wheel(h.choices[0],-30));assert(!h.wheel(h.choices[0],40));assert(!h.touch(h.choices[0],120,80));n['workflow-select-options'].scrollTop=570;assert(h.wheel(h.choices[1],30));assert(!h.wheel(h.choices[1],-30));
 // The actual left resize/close handler cannot release the right lock.
 h.setMobile(false);h.ctx.leftClose();assert.equal(h.callbacks.size,5);assert(n.workspace.inert);assert.equal(h.doc.body.style.getPropertyValue('top'),'-814px');assert.equal(h.ctx.open(),true);assert.equal(h.callbacks.size,5);
 // Keyboard trap and existing categorized option navigation.
 h.choices.at(-1).focus();assert.deepEqual(h.key('Tab'),{consumed:true,prevented:true});assert.equal(h.active,n['workflow-select-close']);assert.deepEqual(h.key('Tab',{shiftKey:true}),{consumed:true,prevented:true});assert.equal(h.active,h.choices.at(-1));n['workflow-select-options'].onkeydown({key:'Home',preventDefault(){}});assert.equal(h.active,h.choices[0]);assert.deepEqual(h.key('k',{metaKey:true}),{consumed:true,prevented:true});
 assert.deepEqual(h.key('Escape'),{consumed:true,prevented:true});assert(n['workflow-select-panel'].hidden&&n['workflow-select-panel'].inert&&n['workflow-select-backdrop'].hidden);assert(!n.workspace.inert&&!n['portal-topbar'].inert);assert.equal(h.callbacks.size,0);assert.equal(h.doc.body.style.getPropertyValue('position'),'relative');assert.equal(h.doc.body.style.getPropertyPriority('position'),'important');assert.deepEqual(h.restored,[[7,814]]);assert.equal(h.active,n['workflow-select-toggle']);
 // Outside, backdrop, selection close and authority loss never leave a lock.
 h.ctx.open();h.ctx.outside({target:h.choices[0]});assert(!n['workflow-select-panel'].hidden);h.ctx.outside({target:n['workflow-select-toggle']});assert(!n['workflow-select-panel'].hidden);h.ctx.outside({target:h.out});assert(n['workflow-select-panel'].hidden);assert.equal(h.active,n['workflow-select-toggle']);
 h.ctx.open();n['workflow-select-backdrop'].onclick();assert(n['workflow-select-panel'].hidden);assert.equal(h.active,n['workflow-select-toggle']);
 h.ctx.open();n['workflow-select-close'].onclick();assert(n['workflow-select-panel'].hidden);
 h.ctx.open();h.ctx.closePop();assert(n['workflow-select-panel'].hidden);assert.equal(h.callbacks.size,0);
 h.ctx.open();n['workflow-select-panel'].hidden=true;h.setAccess('none');n['workflow-select-toggle'].hidden=true;h.ctx.close(true);assert.equal(h.callbacks.size,0);assert(!n.workspace.inert);assert.equal(h.ctx.open(),false);
 h.setAccess('read_only');n['workflow-select-toggle'].hidden=false;assert(h.ctx.open());h.hide();assert.equal(h.callbacks.size,0);assert(n['workflow-select-panel'].hidden);assert(!n.workspace.inert);
 // Account controls retain their original popover and never open a drawer.
 n['account-toggle'].onclick();assert.equal(n['account-popover'].hidden,false);assert(n['workflow-select-panel'].hidden);assert.equal(h.callbacks.size,0);h.ctx.open();assert(n['account-popover'].hidden);
 h.ctx.close();assert.equal(h.callbacks.size,0);
}
const h=fixture(375);h.ctx.leftOpen();assert.equal(h.callbacks.size,5);assert(h.nodes['workspace-main'].inert);h.ctx.open();assert.equal(h.callbacks.size,5);assert(h.nodes['nav-drawer'].inert);assert(!h.nodes['workspace-main'].inert);assert(h.nodes.workspace.inert);h.ctx.close();assert.equal(h.callbacks.size,0);assert.deepEqual(h.restored,[[7,814],[7,814]]);
console.log('PASS: workflow chooser modal right drawer, desktop/mobile 320/375/390, single independent scroll owner, focus trap/Escape/backdrop/outside, authority and account separation, reduced motion CSS.');
