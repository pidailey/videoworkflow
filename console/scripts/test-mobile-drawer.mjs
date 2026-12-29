import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {css as consoleCss} from '../worker/studio-style.js';
import {page as portalHtml,css as portalCss,client as portalClient} from '../../portal/worker/page.js';
const source=readFileSync(new URL('../worker/studio-client.js',import.meta.url),'utf8');
class Style{
 constructor(){this.map=new Map()}
 getPropertyValue(k){return this.map.get(k)?.[0]||''}
 getPropertyPriority(k){return this.map.get(k)?.[1]||''}
 setProperty(k,v,p=''){this.map.set(k,[v,p])}
 removeProperty(k){this.map.delete(k)}
}
function fixture(kind,width){
 let mobile=width<=760,focus='',restored=[],events=new Map(),focusTarget={focus(){focus='active'}};
 const nav={scrollTop:0,scrollHeight:900,clientHeight:330,inert:false,contains(target){return target==='inside'},querySelector(){return focusTarget}};
 const root={style:new Style()},body={style:new Style(),classList:{add(){},remove(){}}};
 root.style.setProperty('scroll-behavior','smooth');body.style.setProperty('position','relative','important');
 let attrs={},sidebar={dataset:{},classList:{add(){},remove(){}},inert:false};
 const trigger={setAttribute(k,v){attrs[k]=v},getAttribute(k){return attrs[k]},focus(){focus='toggle'}},main={inert:false},backdrop={hidden:true},workspace={hidden:false};
 const doc={documentElement:root,body,querySelectorAll(){return []},addEventListener(k,fn,options){assert(!events.has(k),'one listener per active lock');events.set(k,{fn,options})},removeEventListener(k,fn,capture){assert(events.get(k)?.fn===fn);assert.equal(capture,true);events.delete(k)}};
 const win={scrollX:7,scrollY:814,scrollTo(x,y){assert.equal(root.style.getPropertyValue('scroll-behavior'),'auto');restored.push([x,y]);this.scrollX=x;this.scrollY=y},matchMedia(){return {matches:mobile}},addEventListener(){}};
 const map=kind==='console'?{'#section-sidebar':sidebar,'#section-menu':trigger,'#section-nav':nav,'#workflow-shell main':main,'#section-backdrop':backdrop,'#heading':focusTarget}:{'nav-drawer':sidebar,'menu':trigger,'drawer-nav':nav,'workspace-main':main,'drawer-backdrop':backdrop,'workspace':workspace,'drawer-close':focusTarget};
 const narrow={get matches(){return mobile},addEventListener(){}};
 const ctx=vm.createContext({$:id=>map[id],appOpen:true,studioLocked:false,window:win,document:doc,narrow,workspaceData:{status:'approved'}});
 if(kind==='console'){
  const a=source.indexOf('var sectionScrollLock,sectionTouchY;'),b=source.indexOf('function sectionMenuOpen()',a);
  vm.runInContext('function mobileSections(){return window.matchMedia().matches}\n'+source.slice(a,b)+';this.open=()=>setSectionMenu(true,"active");this.close=()=>setSectionMenu(false,"toggle");this.resize=()=>setSectionMenu(true);',ctx)
 }else{
  const a=portalClient.indexOf('var sectionScrollLock,sectionTouchY;'),b=portalClient.indexOf('function transitionView(',a);
  vm.runInContext(portalClient.slice(a,b)+';this.open=openNav;this.close=closeNav;this.resize=closeNav;',ctx)
 }
 function wheel(target,deltaY,ctrlKey=false){let prevented=false;events.get('wheel').fn({target,deltaY,ctrlKey,preventDefault(){prevented=true}});return prevented}
 function touch(target,start,end){let prevented=false;events.get('touchstart').fn({touches:[{clientY:start}],target});events.get('touchmove').fn({touches:[{clientY:end}],target,cancelable:true,preventDefault(){prevented=true}});events.get('touchend').fn();return prevented}
 return {ctx,root,body,win,events,nav,main,backdrop,restored,wheel,touch,attrs,setMobile(x){mobile=x}}
}
for(const kind of ['console','portal'])for(const width of [320,375,390]){
 const f=fixture(kind,width);f.ctx.open();assert.equal(f.body.style.getPropertyValue('position'),'fixed');assert.equal(f.body.style.getPropertyValue('top'),'-814px');assert.equal(f.body.style.getPropertyValue('left'),'-7px');assert.equal(f.root.style.getPropertyValue('overflow'),'hidden');assert.equal(f.main.inert,true);assert.equal(f.backdrop.hidden,false);assert.equal(f.events.size,5);
 assert(f.events.get('touchmove').options.passive===false);assert(f.events.get('wheel').options.passive===false);
 // Real handler semantics: reject pan outside and at scroll boundaries,
 // permit usable independent menu scrolling, including after prior body event.
 assert(f.wheel('outside',40));assert(f.touch('outside',150,90));assert(f.wheel('inside',-40));assert(f.touch('inside',100,140));
 assert(!f.wheel('inside',40));assert(!f.touch('inside',140,100));f.nav.scrollTop=200;assert(!f.wheel('inside',-40));assert(!f.touch('inside',100,140));
 f.nav.scrollTop=570;assert(f.wheel('inside',40));assert(f.touch('inside',140,100));assert(!f.wheel('inside',-40));
 // No duplicate scroll lock on mobile resize or repeated open, no overwritten offset.
 f.win.scrollY=0;f.ctx.open();assert.equal(f.events.size,5);assert.equal(f.body.style.getPropertyValue('top'),'-814px');
 f.ctx.close();assert.equal(f.events.size,0);assert.equal(f.body.style.getPropertyValue('position'),'relative');assert.equal(f.body.style.getPropertyPriority('position'),'important');assert.equal(f.root.style.getPropertyValue('scroll-behavior'),'smooth');assert.equal(f.root.style.getPropertyValue('overflow'),'');assert.deepEqual(f.restored,[[7,814]]);assert.equal(f.main.inert,false);assert.equal(f.backdrop.hidden,true);
 f.ctx.open();f.setMobile(false);f.ctx.resize();assert.equal(f.events.size,0);assert.equal(f.main.inert,false);assert.deepEqual(f.restored,[[7,814],[7,814]]);f.ctx.open();assert.equal(f.events.size,0);
}
for(const kind of ['console','portal']){const f=fixture(kind,900);f.ctx.open();assert.equal(f.events.size,0);assert.equal(f.body.style.getPropertyValue('position'),'relative')}
assert.match(consoleCss,/#workflow-shell \.sidebar #section-nav[^{}]+\{[^}]*flex:1 1 0%[^}]*min-height:0[^}]*overflow-y:auto[^}]*overscroll-behavior-y:contain/);
assert.match(consoleCss,/#workflow-shell \.sidebar>\.foot\{margin-top:0[^}]*position:relative[^}]*transform:none/);
assert.match(portalCss,/\.sidebar #drawer-nav\{flex:1 1 0%[^}]*min-height:0[^}]*overflow-y:auto[^}]*overscroll-behavior-y:contain/);
assert.match(portalCss,/\.sidebar>\.drawer-footer\{margin-top:0[^}]*position:relative[^}]*transform:none/);
assert.match(portalHtml,/<\/nav><div class="drawer-footer"><button id="logout"/);
assert.match(source,/if\(sectionMenuOpen\(\)\)\{e.preventDefault\(\);setSectionMenu\(false,'toggle'\)\}/);
assert.match(portalClient,/if\(\$\('menu'\).getAttribute\('aria-expanded'\)==='true'\)\{closeNav\(\)/);
assert(source.includes("window.addEventListener('pagehide',()=>{setSectionMenu(false);cancelInactiveInfra(true);uptimeMonitor.cancel()})"));
assert(portalClient.includes("window.addEventListener('pagehide',closeNav)"));
console.log('PASS: Console and Portal 320/375/390 mobile drawer event handlers, touch/wheel containment, stable footer CSS, independent scroll region, repeat/resize restoration, desktop no-lock, Escape/pagehide source contracts.');
