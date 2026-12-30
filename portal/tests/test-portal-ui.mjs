import './test-workflow-drawer.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script,createContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import portal from '../worker/index.js';
import {pipelineLabels} from '../worker/pipeline-navigation.js';
import {logoPng} from '../../console/worker/studio-assets.js';
for(const f of ['api-monitor-presentation.js','provider-directory.js'])assert.deepEqual(readFileSync(new URL('../worker/'+f,import.meta.url)),readFileSync(new URL('../../console/worker/'+f,import.meta.url)),'Canonical monitor modules must remain byte-identical');

// No external provider calls, mail, account records or browser dependencies.
// These tests use the Worker entrypoint and execute actual served JavaScript
// with synthetic responses; they do not approximate browser layout/paint.
const origin='https://workflow.example.test';
const env={WORKFLOW_ORIGIN:origin};
const worker=(path,options)=>portal.fetch(new Request(origin+path,options),env);
const text=async(path,type)=>{
 const r=await worker(path);assert.equal(r.status,200,path);
 assert.match(r.headers.get('content-type'),type,path);return [r,await r.text()];
};
const [lr,login]=await text('/login',/text\/html/);
const [,home]=await text('/',/text\/html/);
assert.equal(home,login,'one authentication page, no signup mode');
assert.equal((await worker('/signup')).status,404);
assert.match(login,/<main class="auth-shell" id="auth" hidden>/);assert.match(login,/<section id="session-check"/);
assert.match(login,/<h1[^>]*id="form-title"[^>]*>Enter your email\.<\/h1>/);
assert.match(login,/<title>Authenticate · Pidailey Workflow<\/title>/);
assert.doesNotMatch(login,/Subhajit Workflow|id="(?:email|password|password-toggle|auth-switches|signup-tab|login-tab|header-switch|console-link|back)"|>Verify<\/button>|href="\/signup"/);
assert.match(login,/<input type="email" id="auth-email"[^>]*autocomplete="email"[^>]*required>/);assert.doesNotMatch(login,/id="auth-key"|type="password"|auth\.subhajitkey/);
assert.match(login,/>Authenticate<\/button>/);
assert.match(login,/Sign-in notices may share your verified email and approximate city\/country with the configured Discord channel\./);
assert.match(login,/<label for="auth-email">Email<\/label>/);
assert.match(login,/<span id="auth-announcement" role="status" aria-live="polite"><\/span>/);
assert.match(login,/<section class="auth-box" id="auth-card"[^>]*data-step="1">/);
assert.doesNotMatch(login,/id="auth-step"|id="change-auth-key"|Step 1 of 2|Step 2 of 2/);
assert.match(login,/<span>workflow<\/span>/);
assert.match(login,/<div class="sidebar-header"><div class="sidebar-avatar-slot" aria-hidden="true"><img id="sidebar-avatar" class="sidebar-avatar" alt="" hidden><svg[^>]*aria-hidden="true"/);
assert.doesNotMatch(login,/class="sidebar-logo"|id="sidebar-avatar"[^>]*src=/);
assert.doesNotMatch(login,/<div class="sidebar-header"><span><img[^>]*> Pidailey Workflow<\/span>/);
for(let i=0;i<6;i++){
 const field=login.match(new RegExp('<input[^>]*id="otp-'+i+'"[^>]*>'))?.[0];
 assert(field);assert.doesNotMatch(field,/\bplaceholder=/);assert.match(field,/inputmode="numeric"/);assert.match(field,/\brequired\b/);
 assert.match(field,new RegExp('aria-label="Digit '+(i+1)+' of 6"'));
 assert.match(field,i===0?/autocomplete="one-time-code"/:/maxlength="1"/);
}
const otpForm=login.match(/<form id="verification" hidden>[\s\S]*?<\/form>/)?.[0];assert(otpForm);assert.doesNotMatch(otpForm,/<button\b/);
assert.equal((await worker('/login?oauth=failed')).status,404);
assert.equal((await worker('/signup?unexpected=1')).status,404);
assert.equal((await worker('/api/readiness?unexpected=1')).status,404);
assert.match(lr.headers.get('content-security-policy'),/script-src 'self';/);
assert.match(lr.headers.get('content-security-policy'),/frame-ancestors 'none'/);
assert.equal(lr.headers.get('cache-control'),'no-store');
assert.match(login,/<img[^>]*class="intro-p"[^>]*src="\/brand\.png"/);
assert.match(login,/<a class="brand"[^>]*>\s*<img[^>]*src="\/brand\.png"/);
assert.match(login,/<meta name="viewport"[^>]*width=device-width/);
for(const html of [login,home]){
 const ids=Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
 assert.equal(ids.length,new Set(ids).size,'unique DOM IDs');
 assert.doesNotMatch(html,/oauth-methods|data-provider=|Social sign-in|>OR<|>Google<|>Apple<|>GitHub</i);
 assert(!/<(?:script|iframe)[^>]*src="https?:/i.test(html),'no third-party scripts or frames');
}
const logo=await worker('/brand.png');
assert.equal(logo.status,200);
assert.equal(logo.headers.get('content-type'),'image/png');
const logoBytes=Buffer.from(await logo.arrayBuffer());
assert.equal(logoBytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
assert.deepEqual(logoBytes,Buffer.from(logoPng,'base64url'),'actual existing Console logo');
const [,css]=await text('/style.css',/text\/css/);
assert.match(css,/\.intro\{[^}]*place-items:center[^}]*pointer-events:none[^}]*animation:/);
assert.match(css,/--bg:#000000/);
assert.match(css,/--primary:#ffdf43/);
assert.match(css,/\.primary\{[^}]*background:var\(--primary\);color:#000000/);
assert.doesNotMatch(css,/--blue:/);
// Public auth card uses the dashboard's compact panel and control tokens.
assert.match(css,/#auth \.auth-box\{[^}]*border:0;border-radius:0[^}]*text-align:left/);
assert.match(css,/#auth \.auth-heading\{[^}]*text-align:left/);
assert.match(css,/#auth \.primary\{[^}]*justify-self:start[^}]*width:116px;height:42px;min-height:42px[^}]*font-size:13px/);
assert.match(css,/#auth \.verification-copy\{text-align:left/);
assert.match(css,/#auth \.primary\{[^}]*border-radius:999px/);
assert.match(css,/#auth \.primary\[data-verifying=true\]\{[^}]*width:42px/);
assert.match(css,/#auth \.primary\[data-verifying=true\]::after\{[^}]*animation:auth-spin \.8s linear infinite/);
assert.match(css,/#auth \.otp-boxes\{[^}]*grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{#auth \.auth-box,\.otp-boxes\.invalid\{animation:none\}/);

assert.match(css,/animation:intro-letter 1\.18s/);
assert.match(css,/animation:intro-dot-x 1\.78s linear \.44s both/);
assert.match(css,/animation:intro-yellow-dot 1\.78s linear \.44s both,intro-dot-opacity 1\.78s linear \.44s both/);
assert.match(css,/animation:intro-crossfade \.85s[^;]*2\.55s both/);
assert.match(login,/<div class="intro-mark"><img[^>]*><\/div><span class="intro-dot"><\/span>/);
assert.match(css,/\.intro-dot\{position:absolute;left:50%;top:50%;width:24px;height:24px;transform:translate\(-50%,-50%\);transform-origin:50% 50%/);
assert.match(css,/\.intro-dot::before\{content:"";display:block;width:100%;height:100%;border-radius:50%;background:#ffdf43/);
assert.doesNotMatch(css,/intro-ring|intro-ripple|intro-halo/);
assert.match(css,/@keyframes intro-letter\{0%,64%\{opacity:1\}100%\{opacity:0\}\}/);
const flatDotRule=css.match(/\.intro-dot::before\{([^}]+)\}/)[1];assert.doesNotMatch(flatDotRule,/shadow|gradient|filter|glow/);
assert.match(css,/@keyframes intro-crossfade\{0%\{opacity:1;visibility:visible\}99%\{visibility:visible\}100%\{opacity:0;visibility:hidden\}\}/);
assert.match(css,/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.intro\s*\{\s*display:none[^}]*\}\.intro-p,\.intro-dot,\.intro-dot::before\{animation:none!important\}/);

// Sample the actual served keyframe curves, not duplicate hard-coded motion.
// CSS interpolates each cubic's time-axis separately on two nested transforms.
const motionFrames=(name,read)=>{
 const line=css.split('\n').find(l=>l.startsWith('@keyframes '+name+'{'));assert(line,name);
 const frames=Array.from(line.matchAll(/([\d%,]+)\{([^}]+)\}/g),m=>m[1].split(',').map(percent=>({
  t:Number(percent.slice(0,-1))/100,value:read(m[2]),
  ease:m[2].match(/cubic-bezier\(([^)]+)\)/)?.[1].split(',').map(Number)
 }))).flat();
 assert.equal(frames[0].t,0);assert.equal(frames.at(-1).t,1);
 for(let i=1;i<frames.length;i++){
  const a=frames[i-1],b=frames[i];assert(a.t<b.t);
  if(a.value!==b.value){assert(a.ease);const [x1,y1,x2,y2]=a.ease;assert(x1>0&&x1<1&&x2>0&&x2<1);assert.equal(y1,0);assert.equal(y2,1);}
 }
 return frames;
};
const cubic=(a,b,t)=>3*(1-t)**2*t*a+3*(1-t)*t*t*b+t**3;
const motionAt=(frames,t)=>{
 if(t<=0)return frames[0].value;if(t>=1)return frames.at(-1).value;
 const i=frames.findIndex(f=>f.t>=t),a=frames[i-1],b=frames[i];
 const progress=(t-a.t)/(b.t-a.t);
 if(a.value===b.value)return a.value;
 const [x1,y1,x2,y2]=a.ease;let lo=0,hi=1;
 for(let n=0;n<32;n++){const u=(lo+hi)/2;if(cubic(x1,x2,u)<progress)lo=u;else hi=u;}
 return a.value+(b.value-a.value)*cubic(y1,y2,(lo+hi)/2);
};
const xMotion=motionFrames('intro-dot-x',s=>Number(s.match(/\+ (\d+)px/)?.[1]||0));
const yMotion=motionFrames('intro-yellow-dot',s=>Number(s.match(/translateY\((-?\d+)px\)/)[1]));
const scaleMotion=motionFrames('intro-yellow-dot',s=>Number(s.match(/scale\(([\d.]+)\)/)[1]));
const opacityMotion=motionFrames('intro-dot-opacity',s=>Number(s.match(/opacity:(\d+)/)[1]));
assert.deepEqual([xMotion[0].value,yMotion[0].value],[44,-51]);
assert(Math.hypot(motionAt(xMotion,.48),motionAt(yMotion,.48))<1e-7);
assert(Math.abs(motionAt(yMotion,.59)+6)<1e-7);
assert(Math.abs(motionAt(yMotion,.70))<1e-7);
assert.equal(scaleMotion.at(-1).value,4.8);assert(motionAt(scaleMotion,.71)>1,'expansion starts after rebound, never holds');
assert.equal(opacityMotion[0].value,0);assert.equal(opacityMotion.at(-1).value,0);
for(const frames of [xMotion,yMotion,scaleMotion,opacityMotion])for(const {t} of frames.slice(1,-1)){
 const h=.000001,v=motionAt(frames,t);
 assert(Math.abs((v-motionAt(frames,t-h))/h)<.08,'continuous left velocity at keyframe');
 assert(Math.abs((motionAt(frames,t+h)-v)/h)<.08,'continuous right velocity at keyframe');
}
for(let t=.151;t<.48;t+=.001){
 assert(motionAt(xMotion,t)<motionAt(xMotion,t-.001),'no horizontal restart');
 assert(motionAt(yMotion,t)>motionAt(yMotion,t-.001),'no vertical restart');
}
assert.match(css,/@media\s*\(max-width:\s*760px\)/);
assert.match(css,/scroll-behavior:smooth/);assert.match(css,/drawer-dim-in/);assert.match(css,/prefers-reduced-motion:reduce[^}]*scroll-behavior:auto/);
assert.match(css,/\.sidebar\.open\{[^}]*transform:translateX\(0\)/);
assert.match(css,/\.sidebar nav\{display:grid;gap:4px;align-content:start;grid-auto-rows:max-content\}/);
assert.match(css,/#drawer-nav>\.nav-label:nth-child\(1 of :not\(\[hidden\]\)\)\{margin-top:0\}/);
assert.match(css,/\.sidebar #drawer-nav\{flex:1 1 0%;min-height:0[^}]*overflow-y:auto/);
assert.doesNotMatch(css,/\.sidebar #drawer-nav>\*\{flex:0 0 auto\}/);
assert.doesNotMatch(css,/\.workflow-empty\b|\.workflow-select-hint\b/);
assert.match(css,/\.workflow-start\{[^}]*margin:-7px 0 0 clamp\(0px,6%,80px\)[^}]*text-align:left/);
assert.match(css,/\.workflow-start-icon\{[^}]*color:var\(--muted\)/);
assert.doesNotMatch(css.match(/\.workflow-start-icon\{([^}]+)\}/)[1],/border|background/);
assert.match(css,/\.workflow-start-row\{[^}]*min-height:44px[^}]*text-align:left/);
assert.match(css,/\.workflow-start-row:focus-visible\{outline:2px solid var\(--accent\)/);
assert.match(css,/\.workflow-start\{[^}]*padding:0 0 32px[^}]*\}/);
assert.match(css,/\.workflow-start-icon\{display:block;width:34px;height:34px;color:var\(--muted\);margin:0 0 18px\}/);
assert.match(css,/\.workflow-start-icon svg\{display:block;width:34px;height:34px;transform:scale\(\.88\)\}/);
assert.match(css,/@media\(max-width:760px\)\{\.workflow-start\{margin-left:0;margin-top:2px;padding:0 0 28px\}\}/);
// Main padding is 25px desktop and 16px mobile: 25−7=18; 16+2=18.
assert.match(css,/body\.signed-in \.workspace-main\{max-width:1440px;padding:25px[^}]*\}/);
assert.match(css,/body\.signed-in \.workspace-main\{padding:16px 15px 33px\}/);
const readiness=await worker('/api/readiness');
assert.equal(readiness.status,200);
const payload=await readiness.json();
assert.equal(payload.emailCode,false);
for(const provider of ['google','apple','github','unknown']){
 assert.equal((await worker('/api/auth/oauth/'+provider+'/start?mode=signup')).status,404);
 assert.equal((await worker('/api/auth/oauth/'+provider+'/callback?code=fixture&state=fixture')).status,404);
}
assert.equal((await worker('/api/workspace')).status,401);
const unconfiguredAvatar=await worker('/api/profile/avatar?v=1');assert.equal(unconfiguredAvatar.status,503);assert.match(unconfiguredAvatar.headers.get('content-type'),/json/,'unconfigured profile fails closed without a photo');
const [,client]=await text('/app.js',/javascript/);
assert.doesNotMatch(client,/oauthButtons|oauth-methods|Social sign-in|api\/auth\/oauth/i);
assert.doesNotMatch(css,/\.oauth|\.separator/);

assert.match(login,/<button id="account-select"/);
assert.doesNotMatch(login,/id="workspace-email"/);
assert.doesNotMatch(css,/\.brand-divider\{|\.brand-sub\{|\.top-link\{/);
assert.match(login,/<input id="nav-search"[^>]*aria-label="Quick search navigation"/);
assert.match(css,/\.sidebar-avatar-slot \.sidebar-avatar:not\(\[hidden\]\)\+svg\{display:none\}/);
assert.match(css,/\.sidebar-avatar-slot \.sidebar-avatar\{[^}]*object-fit:cover/);
assert.match(css,/\.search svg\{[^}]*top:50%[^}]*transform:translateY\(-50%\)/);
assert.match(css,/\.home-search svg\{[^}]*top:50%[^}]*transform:translateY\(-50%\)/);
assert.match(css,/\.search svg,\.home-search svg\{pointer-events:none;transition:color \.18s ease\}/);
assert.match(css,/@media\(hover:hover\) and \(pointer:fine\)\{\.search:hover svg,\.home-search:hover svg\{color:var\(--text\)\}/);
assert.match(css,/\.search:focus-within svg,\.home-search:focus-within svg\{color:var\(--accent\)\}/);
assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{\.search svg,\.home-search svg\{transition:none\}/);
for(const id of ['workflow-select-toggle','notifications-toggle','account-toggle','open-settings','logout-top','nav-assignments','nav-resources','nav-api-monitor'])assert.match(login,new RegExp('id="'+id+'"'));
assert.match(login,/<span id="notification-badge"[^>]*hidden>/,'no fabricated notification count');
assert.match(css,/width:min\(67vw,302px\)/,'reference mobile drawer width');
assert.match(css,/body\.signed-in \.dashboard\{grid-template-columns:260px/);
assert.match(css,/\.home-hero h2\{font-size:clamp\(30px,5vw,42px\)/);
assert.match(css,/\.chart-legend/);


// A deliberately small DOM surface implementing only APIs the client currently
// uses. It fails on unsupported selectors or requests rather than masking them.
class Element {
 constructor(tag,attrs={}){
  this.tagName=tag;this.attrs={...attrs};this.children=[];this.dataset={};
  this.style={};this.hidden='hidden' in attrs;this.disabled='disabled' in attrs;
  this.type=attrs.type||'';this.value='';this.autocomplete=attrs.autocomplete||'';
  this.className=attrs.class||'';this.href=attrs.href||'';this._text='';
  this.listeners={};
  for(const [k,v] of Object.entries(attrs))if(k.startsWith('data-'))this.dataset[k.slice(5)]=v;
  this.classList={
   add:(c)=>this.className=[...new Set([...this.className.split(/\s+/),c])].join(' ').trim(),
   remove:(c)=>this.className=this.className.split(/\s+/).filter(x=>x!==c).join(' '),
   contains:(c)=>this.className.split(/\s+/).includes(c),
   toggle:(c,on)=>{if(on===undefined)on=!this.classList.contains(c);on?this.classList.add(c):this.classList.remove(c);return on}
  };
 }
 append(...xs){this.children.push(...xs)}
 replaceChildren(...xs){this._text='';this.children=xs}
 set textContent(v){this._text=String(v);this.children=[]}
 get textContent(){return this._text+this.children.map(x=>typeof x==='string'?x:x.textContent).join('')}
 setAttribute(k,v){if(k==='src')this.srcWrites=(this.srcWrites||0)+1;this.attrs[k]=String(v);if(k==='href')this.href=String(v)}
 getAttribute(k){return this.attrs[k]??null}
 removeAttribute(k){delete this.attrs[k];if(k==='href')this.href=''}
 addEventListener(name,fn){(this.listeners[name]??=[]).push(fn)}
 focus(){this.focused=true}
 animate(frames,opts){this.motion={frames,opts};return {cancel(){}}}
 getAnimations(){return []}
}
function makeHarness(html,path,ready,initialWorkspace){
 const nodes=Object.create(null),buttons=[];
 for(const [,tag,raw] of html.matchAll(/<([a-z][\w-]*)\b([^<>]*)>/gi)){
  const attrs={};
  for(const m of raw.matchAll(/([\w-]+)(?:="([^"]*)")?/g))attrs[m[1]]=m[2]??'';
  const el=new Element(tag,attrs);
  if(attrs.id)nodes[attrs.id]=el;
  if(attrs['data-provider'])buttons.push(el);
 }
 const nav=['nav-overview','nav-runs','nav-assignments','nav-resources','nav-api-monitor','nav-users','nav-account'].map(id=>nodes[id]);
 const ls={},events={},requests=[],body=new Element('body');
 let apiProviderOpen=true,apiProviderName='github',currentPath=new URL(path,origin),result=initialWorkspace??{status:401,json:{error:'Sign in required'}};
 const loc={get pathname(){return currentPath.pathname},get search(){return currentPath.search},get href(){return currentPath.href}};
 const updatePath=(p)=>currentPath=new URL(p,currentPath);
 const document={
  body,documentElement:new Element('html'), title:'', visibilityState:'visible', createElementNS:(_,tag)=>new Element(tag),
  getElementById:id=>nodes[id]??null,createElement:tag=>new Element(tag),
  querySelectorAll:s=>{
   if(s==='#auth button,#auth input')return ['auth-email','submit',...Array.from({length:6},(_,i)=>'otp-'+i)].map(id=>nodes[id]);
   if(s==='.oauth[data-provider]')return buttons;
   if(s==='.nav-item[data-view]')return nav;
   if(s==='#portal-api-monitor details[data-api-provider][open]')return apiProviderOpen?[Object.assign(new Element('details'),{dataset:{apiProvider:apiProviderName}})]:[];
   throw Error('Unexpected selector: '+s);
  },
  addEventListener:(n,fn)=>events[n]=fn
 };
 let lifecycleResult={status:503,json:{error:'Unavailable'}},readyData=ready,authStartResult=null,verifyWorkspaceResult=null,resourceResult={status:200,json:{status:'pending'}},uptimeResult={status:200,json:{status:'unavailable',stale:true,observedAt:null,monitors:[]}},apiMonitorResult={status:200,json:{status:'ok',checkedAt:'2026-12-29T19:00:00Z',workers:{today:{requests:42,errors:0,subrequests:5}}}},profile={username:null,hasAvatar:false},profileResponse=null,assignmentResult={status:503,json:{error:'unavailable'}},assignmentWrite=null,manualWrite=null,blueprintResult=null,userResult={status:403,json:{error:'denied'}},userWrite=null;
 async function fetch(path,opts){
  requests.push([path,opts]);
  let r;
  if(path==='/api/workspace')r=await result;
  else if(path==='/api/resources')r=await resourceResult;
  else if(path==='/api/run-lifecycle')r=await lifecycleResult;
  else if(path==='/api/api-monitor')r=await apiMonitorResult;
  else if(path==='/api/uptime-monitor')r=await uptimeResult;
  else if(path==='/api/pipelines'&&opts.method==='GET')r={status:200,json:{catalog:{pipelines:[]},runs:[]}};
  else if(path==='/api/profile'){if(opts.method==='POST'){profile={...profile,...JSON.parse(opts.body)};r={status:200,json:profile}}else r=profileResponse?await profileResponse:{status:200,json:profile}}
  else if(path==='/api/profile/avatar'){profile={...profile,hasAvatar:opts.method==='POST'};r={status:200,json:profile}}
  else if(path.startsWith('/api/assignment-plan?run='))r=opts.method==='POST'?await assignmentWrite:await assignmentResult;
  else if(path.startsWith('/api/manual-assignment?run='))r=await manualWrite;
  else if(path.startsWith('/api/assignment-blueprint?format='))r=await blueprintResult;
  else if(path.startsWith('/api/users?status='))r=await userResult;
  else if(path==='/api/users'&&opts.method==='POST')r=await userWrite;
  else if(path==='/api/readiness')r={status:200,json:readyData};
  else if(path==='/api/auth/email/start')r=authStartResult?await authStartResult:{status:202,json:{ok:true,challenge:'S'.repeat(43),email:'fixture@example.test',expiresIn:600}};
  else if(path==='/api/auth/email/verify'){if(JSON.parse(opts.body).code==='123456'){result=verifyWorkspaceResult??{status:200,json:{status:'pending',email:'fixture@example.test',runs:[]}};r={status:200,json:{ok:true}}}else r={status:400,json:{error:'The code is invalid or expired.'}}}
  else if(path==='/api/auth/logout'){result={status:401,json:{error:'Sign in required'}};r={status:200,json:{ok:true}}}
  else throw Error('Unexpected request '+path);
  return {ok:r.status>=200&&r.status<300,status:r.status,headers:{get:key=>key==='etag'?r.etag||null:null},json:async()=>r.json};
 }
 let timerSerial=0,timers=new Map(),timerIntervals=0,navigator={onLine:true},context=createContext({document,location:loc,navigator,crypto:webcrypto,TextEncoder,btoa,Blob,AbortController,setInterval:()=>{timerIntervals++;return 1},setTimeout:(fn,ms)=>{const id=++timerSerial;timers.set(id,{fn,ms});return id},clearTimeout:id=>timers.delete(id),window:{addEventListener:(n,fn)=>ls[n]=fn},matchMedia:q=>({matches:q!=='(prefers-reduced-motion: reduce)',addEventListener(){}}),history:{pushState:(_,__,p)=>updatePath(p),replaceState:(_,__,p)=>updatePath(p)},URLSearchParams,fetch,console});
 new Script(client,{filename:'served-app.js'}).runInContext(context);
 return {nodes,buttons,loc,requests,events,setApiProviderOpen:(flag,name='github')=>{apiProviderOpen=flag;apiProviderName=name;events.toggle?.({target:{matches:()=>true}})},visibility:value=>{document.visibilityState=value;events.visibilitychange?.()},workflowPoll:async(due=false)=>{if(due)new Script('workflowReadNextAt=Date.now()-1').runInContext(context);return new Script('refreshWorkflowSaved()').runInContext(context)},workflowDue:()=>new Script('workflowReadNextAt-Date.now()').runInContext(context),pollAssignments:async()=>{new Script('kickPortalReads()').runInContext(context);await flush()},timerStats:()=>({intervals:timerIntervals,active:[...timers.values()].map(t=>t.ms),poll:new Script('portalTimer===null?null:portalTimerDue-Date.now()').runInContext(context)}),online:value=>{navigator.onLine=value;ls[value?'online':'offline']?.()},forceUsersDue:()=>new Script('userAdminLastAt=0').runInContext(context),resourcePanelHidden:flag=>{new Script('if(resourcePanelElement)resourcePanelElement.hidden='+String(flag)).runInContext(context)},pollResources:async()=>new Script('scheduleVisibleResources(true)').runInContext(context),back:p=>{updatePath(p);ls.popstate()},setAuthStart:r=>authStartResult=r,setVerifyWorkspace:r=>verifyWorkspaceResult=r,setReadiness:r=>readyData=r,fireTimer:ms=>{const e=[...timers].find(([,t])=>t.ms===ms);assert(e,'missing timer '+ms);timers.delete(e[0]);e[1].fn()},setWorkspace:r=>result=r,setLifecycle:r=>lifecycleResult=r,setResources:r=>resourceResult=r,setApiMonitor:r=>apiMonitorResult=r,setUptime:r=>uptimeResult=r,pollUptime:force=>new Script('readUptimeMonitor('+String(!!force)+')').runInContext(context),setProfileResponse:r=>profileResponse=r,setAssignment:r=>assignmentResult=r,setAssignmentWrite:r=>assignmentWrite=r,setManualWrite:r=>manualWrite=r,setBlueprint:r=>blueprintResult=r,setUsers:r=>userResult=r,setUsersWrite:r=>userWrite=r,
  open:async(id,evt={button:0,preventDefault(){}})=>nodes[id].onclick(evt),
  submit:async(id)=>nodes[id].onsubmit({preventDefault(){}})};
}
const flush=()=>new Promise(r=>setImmediate(r));
{
 let resolve;const delayed=new Promise(r=>resolve=r),ui=makeHarness(login,'/',{emailCode:true},delayed);
 assert(ui.nodes.auth.hidden&&ui.nodes.workspace.hidden&&!ui.nodes['session-check'].hidden);
 await flush();assert(ui.nodes.auth.hidden);assert(!ui.requests.some(([p])=>p==='/api/readiness'));
 resolve({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[]}});await flush();await flush();
 assert(ui.nodes.auth.hidden&&!ui.nodes.workspace.hidden&&ui.nodes['session-check'].hidden);
 const fail=makeHarness(login,'/',{emailCode:true},{status:503,json:{error:'Unavailable'}});await flush();
 assert(fail.nodes.auth.hidden&&!fail.nodes['session-check-retry'].hidden);fail.setWorkspace({status:401,json:{error:'Sign in required'}});await fail.open('session-check-retry');await flush();
 assert(!fail.nodes.auth.hidden&&fail.nodes.workspace.hidden&&fail.nodes['session-check'].hidden);
}
console.log('PASS remembered-session first paint: no auth flash, loading until verified, transient failure retries and definitive denial shows sign-in');

{
 const apiNav=makeHarness(login,'/login',{emailCode:true});await flush();
 for(const [status,access,can_admin_users,visible] of [
  ['pending','none',false,false],['approved','none',false,false],['approved','read_only',false,false],
  ['approved','full',false,true],['approved','full',true,true],['approved','read_only',false,false]
 ]){
  apiNav.setWorkspace({status:200,json:{status,access,can_admin_users,email:'fixture@example.test',runs:[]}});await apiNav.open('refresh');await flush();
  assert.equal(apiNav.nodes['nav-api-monitor'].hidden,!visible);
  const before=apiNav.requests.filter(([p])=>p==='/api/api-monitor').length;await apiNav.open('nav-api-monitor');await flush();await apiNav.pollResources();await flush();
  if(visible){assert(apiNav.requests.filter(([p])=>p==='/api/api-monitor').length>before);const section=apiNav.nodes['workspace-content'].children.find(x=>x.id==='portal-api-monitor');assert(section?.innerHTML?.includes('Composio usage &amp; billing'),JSON.stringify({children:apiNav.nodes['workspace-content'].children.map(x=>({id:x.id,cls:x.className,txt:x.textContent,html:String(x.innerHTML||'').slice(0,80)})),requests:apiNav.requests.map(x=>x[0])}));assert(section.innerHTML.includes('data-api-provider="cloudflare"'));assert(section.innerHTML.includes('provider-directory'));}
  else assert.equal(apiNav.requests.filter(([p])=>p==='/api/api-monitor').length,before);
 }
 console.log('PASS: native canonical API Monitor for owner and Full Access; hidden and unfetched for other roles');
}
// A server-side permission revocation must immediately hide privileged nav and
// revalidate the current real account rather than strand a stale Full shell.
{
 const ui=makeHarness(login,'/login',{emailCode:true});await flush();
 const original={status:'approved',access:'full',email:'owner@example.test',can_admin_users:true,runs:[]};
 ui.setWorkspace({status:200,json:original});await ui.open('refresh');await ui.open('nav-api-monitor');await flush();
 assert(!ui.nodes['nav-api-monitor'].hidden);assert(!ui.nodes['nav-users'].hidden);
 ui.setWorkspace({status:200,json:{...original,access:'read_only',can_admin_users:false}});
 ui.setApiMonitor({status:403,json:{error:'Access denied'}});const before=ui.requests.length;
 await ui.pollResources();await flush();await flush();
 assert(ui.nodes['nav-api-monitor'].hidden,'403 must remove stale API navigation');
 assert(ui.nodes['nav-resources'].hidden,'403 must remove stale Resource navigation');
 assert(ui.nodes['nav-users'].hidden,'403 must remove stale owner administration');
 assert(!ui.nodes['workspace-content'].children.some(x=>x.id==='portal-api-monitor'),'old privileged content cannot remain');
 assert.equal(ui.requests.slice(before).filter(([path])=>path==='/api/workspace').length,1,'403 must revalidate real workspace once');
 assert.match(login,/Only the Workflow owner manages permissions/);
}
console.log('PASS: monitor permission loss invalidates privileged shell, revalidates once and keeps owner-only help accurate');
// Collapsed provider view and hidden document do not schedule automatic reads.
{
 const ui=makeHarness(login,'/login',{emailCode:true});await flush();ui.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[]}});await ui.open('refresh');ui.setApiProviderOpen(false);const count=()=>ui.requests.filter(([p])=>p==='/api/api-monitor').length;await ui.open('nav-api-monitor');await flush();assert.equal(count(),0);await ui.pollAssignments();assert.equal(count(),0);ui.setApiProviderOpen(true);await ui.pollAssignments();await flush();assert.equal(count(),1);ui.setApiProviderOpen(false);await ui.pollAssignments();assert.equal(count(),1);ui.visibility('hidden');ui.setApiProviderOpen(true);await ui.pollAssignments();assert.equal(count(),1);
}
console.log('PASS: API provider closed and hidden views skip automatic saved telemetry reads');
// Uptime service read only when its own panel or Resource Monitor is current.
{const ui=makeHarness(login,'/login',{emailCode:true});await flush();const reads=()=>ui.requests.filter(([p])=>p==='/api/uptime-monitor').length;ui.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[]}});await ui.open('refresh');ui.setUptime({status:200,json:{status:'ok',observedAt:'2026-12-29T20:00:00Z',stale:false,monitors:[{service:'console',status:'up',intervalSeconds:300,uptime7d:99.2,uptime30d:100,responseMs:25,lastIncidentAt:null,lastIncidentState:null}]}});ui.setApiProviderOpen(false);await ui.open('nav-api-monitor');await flush();assert.equal(reads(),0);ui.setApiProviderOpen(true,'github');await flush();assert.equal(reads(),0);ui.setApiProviderOpen(true,'uptimerobot');await flush();await flush();assert.equal(reads(),1);await ui.pollUptime(false);assert.equal(reads(),1);ui.setApiProviderOpen(false);await ui.pollUptime(true);assert.equal(reads(),1);await ui.open('nav-resources');await flush();assert.equal(reads(),1,'same session cache shared across monitor views');await ui.pollUptime(true);assert.equal(reads(),2);ui.visibility('hidden');await ui.pollUptime(true);assert.equal(reads(),2);ui.visibility('visible');await ui.open('nav-account');await ui.pollUptime(true);assert.equal(reads(),2);assert(ui.requests.filter(([p])=>p==='/api/uptime-monitor').every(([,o])=>o.method==='GET'))}
// An in-flight response may finish despite abort; it must not paint a different view or account.
{const ui=makeHarness(login,'/login',{emailCode:true});await flush();ui.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[]}});await ui.open('refresh');let finish;ui.setUptime(new Promise(resolve=>finish=resolve));ui.setApiProviderOpen(false);await ui.open('nav-api-monitor');ui.setApiProviderOpen(true,'uptimerobot');await flush();const first=ui.requests.find(([p])=>p==='/api/uptime-monitor');assert(first&&!first[1].signal.aborted);await ui.open('nav-account');assert(first[1].signal.aborted);finish({status:200,json:{status:'ok',observedAt:'2026-12-29T20:00:00Z',stale:false,monitors:[{service:'house',status:'up',intervalSeconds:300,uptime7d:100,uptime30d:100,responseMs:25,lastIncidentAt:null,lastIncidentState:null}]}});await flush();assert(!ui.nodes['workspace-content'].textContent.includes('Service health'));ui.setApiProviderOpen(false);await ui.open('nav-api-monitor');ui.setUptime({status:200,json:{status:'unavailable',observedAt:null,stale:true,monitors:[]}});ui.setApiProviderOpen(true,'uptimerobot');await flush();assert.equal(ui.requests.filter(([p])=>p==='/api/uptime-monitor').length,2)}
console.log('PASS UptimeMonitor scoped activation, shared cache, manual refresh and hidden/unrelated view zero reads');
const h=makeHarness(login,'/login',{emailCode:true});
await flush();
const n=h.nodes;
assert.equal(n['form-title'].textContent,'Enter your email.');
assert.equal(n['auth-step'],undefined);assert.equal(n['auth-card'].getAttribute('data-step'),'1');
assert.equal(n.submit.disabled,true,'must enter a valid email first');
assert.equal(n['oauth-methods'],undefined);
assert(!h.requests.some(([p])=>p==='/api/profile'),'no profile fetch before authenticated session');
assert.equal(h.buttons.length,0);
const address='fixture@example.test';
const choose=async value=>{n['auth-email'].value=value;await n['auth-email'].oninput()};
for(const invalid of ['','fixture','fixture@','one two@example.test','x'.repeat(255)+'@example.test']){
 await choose(invalid);assert.equal(n.submit.disabled,true);await h.submit('credentials');assert.equal(n['auth-email'].getAttribute('aria-invalid'),'true');
}
assert(!h.requests.some(([p])=>p.startsWith('/api/auth/email/')),'invalid local emails never reach the server');
await choose(' Fixture@EXAMPLE.TEST ');assert.equal(n.submit.disabled,false);
assert(!h.requests.some(([p])=>p.startsWith('/api/auth/email/')),'typing does not send code');
let releaseStart;h.setAuthStart(new Promise(r=>releaseStart=r));
const pendingAuth=h.submit('credentials');await flush();
assert.equal(n.submit.disabled,true);
assert.equal(n.submit.textContent,'');
assert.equal(n.submit.getAttribute('data-verifying'),'true');
assert.equal(n.submit.getAttribute('aria-label'),'Sending verification code');
assert.equal(n['auth-announcement'].textContent,'Sending verification code');
releaseStart({status:202,json:{ok:true,challenge:'S'.repeat(43),email:address,expiresIn:600}});
await pendingAuth;
assert.equal(n.submit.textContent,'Authenticate');assert.equal(n.submit.getAttribute('data-verifying'),null);assert.equal(n['auth-announcement'].textContent,'');
const req=h.requests.find(([p])=>p==='/api/auth/email/start');assert(req);
assert.deepEqual(JSON.parse(req[1].body),{email:address});
assert.equal(n['auth-email'].value,'');assert.equal(n.credentials.hidden,true);assert.equal(n.verification.hidden,false);
assert.equal(n['auth-step'],undefined);assert.equal(n['auth-card'].getAttribute('data-step'),'2');
assert.equal(n.verification.motion.frames[0].transform,'translateX(24px)');assert.equal(n['auth-heading'].motion.opts.duration,260);
assert.equal(n['verification-email'].textContent,'Verification code has been sent to fixture@example.test. Please check your inbox for the six digit code.');
const paste=(i,value)=>n['otp-'+i].onpaste({preventDefault(){},clipboardData:{getData:()=>value}});
await paste(0,'111111');assert(n['otp-boxes'].classList.contains('invalid'));
assert(Array.from({length:6},(_,i)=>n['otp-'+i]).every(x=>x.value===''&&x.getAttribute('aria-invalid')==='true'));
assert.equal(n.workspace.hidden,true,'incorrect OTP never enters workspace');
await paste(0,'123');assert.equal(n['otp-0'].value,'1');assert.equal(n['otp-1'].value,'2');assert.equal(n['otp-2'].value,'3');
assert(!n['otp-boxes'].classList.contains('invalid'),'new entry resets error style');
assert.equal(h.requests.filter(([p])=>p==='/api/auth/email/verify').length,1,'partial code never submits');
await paste(3,'456');
assert.equal(h.requests.filter(([p])=>p==='/api/auth/email/verify').length,2,'six digits auto-submit once');
assert.deepEqual(JSON.parse(h.requests.filter(([p])=>p==='/api/auth/email/verify').at(-1)[1].body),{challenge:'S'.repeat(43),code:'123456'});
assert.equal(n.workspace.hidden,false);
assert.equal(n.auth.hidden,true);
assert.match(n['workspace-content'].textContent,/connected account is not yet verified/i);
assert(!n['workspace-content'].textContent.includes('Shared runs'));
await h.open('menu');
assert.equal(n.menu.getAttribute('aria-expanded'),'true');
assert.equal(n['drawer-backdrop'].hidden,false);
assert(n['nav-drawer'].classList.contains('open'));
h.events.keydown({key:'Escape'});
assert.equal(n.menu.getAttribute('aria-expanded'),'false');
assert.equal(n['drawer-backdrop'].hidden,true);
assert.equal(n.menu.focused,true);
// Defend rendering boundary even if an inconsistent pending fixture includes runs.
h.setWorkspace({status:200,json:{status:'pending',email:'fixture@example.test',runs:[{name:'DO_NOT_SHOW',steps:[]}]}});
await h.open('refresh');
await h.open('nav-runs');
assert.equal(n['workspace-content'].motion?.opts.duration,280);
assert.equal(n['workspace-content'].motion?.frames?.[0]?.transform,'translateX(14px)');
assert(!n['workspace-content'].textContent.includes('DO_NOT_SHOW'));
h.setWorkspace({status:200,json:{status:'approved',access:'read_only',email:'fixture@example.test',runs:[{name:'sample-run',format:'short',steps:[{id:'stage-one',state:'done',agent:'Gemini'}]}]}});
await h.open('refresh');
assert.match(n['workspace-content'].textContent,/Getting started/);
assert.match(n['workspace-content'].textContent,/Select a flow to begin\./);
assert.doesNotMatch(n['workspace-content'].textContent,/Please select a workflow|Please click this icon/);
const landing=find(n['workspace-content'],e=>e.classList.contains('workflow-start'));
const landingIcon=find(landing,e=>e.classList.contains('workflow-start-icon'));
assert.equal(n['workspace-heading'].hidden,true,'no empty heading gap in authorized landing');
assert.equal(landing.getAttribute('aria-labelledby'),'workflow-start-title');assert.equal(landingIcon.getAttribute('aria-hidden'),'true');
assert.equal(landingIcon.children[0].children[0].getAttribute('d'),'m7 10 5-5 5 5m-10 4 5 5 5-5');
const landingList=find(landing,e=>e.tagName==='ul'&&e.getAttribute('aria-label')==='Available workflows');
const landingRows=landingList.children.map(li=>li.children[0]);assert(landingList.children.every(li=>li.tagName==='li'));
assert.equal(landingRows.length,16);assert(landingRows.every(row=>row.type==='button'&&row.classList.contains('workflow-start-row')));
assert.deepEqual(landingRows.map(row=>[row.dataset.workflow,row.children[0].textContent]),[['video','Video'],...Object.entries(pipelineLabels)]);
assert(landingRows.some(row=>row.dataset.workflow==='e-commerce'&&row.children[0].textContent==='E-commerce'));
assert(!landingRows.some(row=>['knowledge','business-intelligence','social-media','seo','localization','productivity'].includes(row.dataset.workflow)));

assert(n['video-pipeline-folder'].hidden&&n['universal-folders'].hidden&&n['nav-runs'].hidden&&n['nav-assignments'].hidden);
assert(!n['workspace-content'].textContent.includes('sample-run'));
assert(!h.requests.some(([path])=>path==='/api/pipelines'));
await h.open('workflow-select-toggle');assert.equal(n['workflow-select-panel'].hidden,false);
const workflowOptions=n['workflow-select-options'].children;
assert.equal(workflowOptions.length,16);assert.equal(new Set(workflowOptions.map(x=>x.dataset.workflow)).size,16);
assert(workflowOptions.every(x=>x.getAttribute('aria-pressed')==='false'));
workflowOptions.find(x=>x.dataset.workflow==='video').onclick();
assert(n['workflow-select-panel'].hidden);assert(!n['video-pipeline-folder'].hidden);assert(n['universal-folders'].hidden);assert.equal(n['workspace-heading'].hidden,false,'show heading after choosing Video');
assert.deepEqual(n['video-pipeline-extra'].children.map(x=>x.dataset.pipelineTab),['handoffs','recovery','quality','analytics']);
assert.equal(n['video-pipeline-extra'].children.find(x=>x.dataset.pipelineTab==='quality').getAttribute('aria-label'),'Visual Quality');
assert.equal(workflowOptions.filter(x=>x.getAttribute('aria-pressed')==='true').length,1);
await h.open('refresh');assert(!n['video-pipeline-folder'].hidden&&!n['nav-runs'].hidden);assert.equal(workflowOptions.find(x=>x.dataset.workflow==='video').getAttribute('aria-pressed'),'true','explicit refresh retains selection');
assert.match(n['workspace-content'].textContent,/sample-run/);
function find(el,predicate){if(predicate(el))return el;for(const child of el.children??[]){if(typeof child==='object'){const node=find(child,predicate);if(node)return node}}}
const search=find(n['workspace-content'],el=>el.type==='search');
assert(search,'approved view has real run filter');
const searchLabel=find(n['workspace-content'],el=>el.tagName==='label'&&el.children.includes(search));
const searchIcon=searchLabel?.children.find(el=>el.tagName==='svg');
assert(searchLabel&&searchIcon);assert.equal(searchIcon.getAttribute('aria-hidden'),'true');
assert.equal(search.getAttribute('aria-label'),'Search runs');
assert(searchIcon.children.some(el=>el.tagName==='circle')&&searchIcon.children.some(el=>el.tagName==='path'));
search.value='no-matching-value';search.oninput();assert.match(n['workspace-content'].textContent,/No matching runs/);assert(!n['workspace-content'].textContent.includes('sample-run'));
search.value='sample';search.oninput();assert.match(n['workspace-content'].textContent,/sample-run/);
assert.match(n['workspace-content'].textContent,/Gemini/);
assert.match(n['workspace-content'].textContent,/Read-only/);
assert(!h.requests.some(([p])=>p==='/api/resources'),'read-only never fetches resource data');

assert.equal(n['workspace-tools'].hidden,false);
assert.equal(n['sidebar-email'].textContent,'fixture@example.test');
await h.open('account-select');assert.equal(n['account-select-panel'].hidden,false);
assert.equal(n['selected-email'].textContent,'fixture@example.test');
h.events.keydown({key:'Escape'});assert.equal(n['account-select-panel'].hidden,true);
n['nav-search'].value='runs';n['nav-search'].oninput();
assert.equal(n['nav-runs'].hidden,false);assert.equal(n['nav-overview'].hidden,true);
n['nav-search'].value='not-a-section';n['nav-search'].oninput();assert.equal(n['nav-no-results'].hidden,false);
n['nav-search'].value='';n['nav-search'].oninput();
await h.open('notifications-toggle');assert.equal(n['notifications-popover'].hidden,false);assert.equal(n['notification-badge'].hidden,true);
await h.open('workflow-select-toggle');assert.equal(n['notifications-popover'].hidden,true);assert.equal(n['workflow-select-panel'].hidden,false);
await h.open('account-toggle');assert.equal(n['workflow-select-panel'].hidden,true);assert.equal(n['account-popover'].hidden,false);
await h.open('open-settings');assert.equal(n['account-popover'].hidden,true);
assert.match(n['workspace-content'].textContent,/Profile settings/);
const nameField=find(n['workspace-content'],e=>e.getAttribute('id')==='profile-username');
const nameForm=find(n['workspace-content'],e=>e.tagName==='form'&&e.children.includes(nameField));
assert(nameField&&nameForm);nameField.value='fixture_user';await nameForm.onsubmit({preventDefault(){}});
assert.equal(n['menu-username'].textContent,'fixture_user');
const profileReq=h.requests.find(([p,o])=>p==='/api/profile'&&o.method==='POST');
assert.deepEqual(JSON.parse(profileReq[1].body),{username:'fixture_user'});
nameField.value='bad username';
await nameForm.onsubmit({preventDefault(){}});
assert.equal(h.requests.filter(([p,o])=>p==='/api/profile'&&o.method==='POST').length,1,'invalid username does not transmit');
const photoField=find(n['workspace-content'],e=>e.getAttribute('id')==='profile-photo');
const photoForm=find(n['workspace-content'],e=>e.tagName==='form'&&e.children.includes(photoField));
assert.equal(photoField.getAttribute('accept'),'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif');
photoField.files=[{type:'image/svg+xml',size:100}];await photoForm.onsubmit({preventDefault(){}});
assert(!h.requests.some(([p,o])=>p==='/api/profile/avatar'&&o.method==='POST'),'SVG upload blocked');
assert.match(n['workspace-content'].textContent,/maximum 1 MB; larger images are resized locally to fit within 2048 × 2048 pixels/);
photoField.files=[{type:'image/png',size:1048577}];await photoForm.onsubmit({preventDefault(){}});
assert(!h.requests.some(([p,o])=>p==='/api/profile/avatar'&&o.method==='POST'),'over 1 MiB upload blocked');
assert.match(n['workspace-content'].textContent,/up to 1 MB/);
const actualPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQMgn7DwAClAGcHVtGXwAAAABJRU5ErkJggg==','base64');
const png=new Blob([actualPng],{type:''});photoField.files=[png];const freshForm=find(n['workspace-content'],e=>e.tagName==='form'&&e.children.includes(find(n['workspace-content'],e=>e.getAttribute('id')==='profile-photo')));const freshField=find(n['workspace-content'],e=>e.getAttribute('id')==='profile-photo');freshField.files=[png];await freshForm.onsubmit({preventDefault(){}});
const avatarReq=h.requests.find(([p,o])=>p==='/api/profile/avatar'&&o.method==='POST');
assert.equal(avatarReq[1].headers['content-type'],'image/png');assert.match(n['top-avatar'].getAttribute('src'),/^\/api\/profile\/avatar\?v=\d+$/);
assert.equal(n['sidebar-avatar'].getAttribute('src'),n['top-avatar'].getAttribute('src'));assert.equal(n['sidebar-avatar'].hidden,false);
const removePhoto=find(n['workspace-content'],e=>e.tagName==='button'&&e.textContent==='Remove photo');await removePhoto.onclick();
assert(n['top-avatar'].hidden);assert.equal(n['top-avatar'].getAttribute('src'),null);
assert(n['sidebar-avatar'].hidden);assert.equal(n['sidebar-avatar'].getAttribute('src'),null);
assert(h.requests.some(([p,o])=>p==='/api/profile/avatar'&&o.method==='DELETE'));
const badHeifField=find(n['workspace-content'],e=>e.getAttribute('id')==='profile-photo');
const badHeifForm=find(n['workspace-content'],e=>e.tagName==='form'&&e.children.includes(badHeifField));
badHeifField.files=[{type:'image/heic',name:'bad.heic',size:32,arrayBuffer:async()=>new ArrayBuffer(32)}];await badHeifForm.onsubmit({preventDefault(){}});
assert.equal(h.requests.filter(([p,o])=>p==='/api/profile/avatar'&&o.method==='POST').length,1,'invalid HEIF never transmits');
assert.match(n['workspace-content'].textContent,/could not be converted/);
// A local decode may be asynchronous. Logout must invalidate its upload and
// suppress the late error; never send old-account image bytes or UI notices.
const heifRace=makeHarness(login,'/login',{emailCode:true});await flush();
heifRace.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[]}});await heifRace.open('refresh');await heifRace.open('nav-account');
const heifRaceField=find(heifRace.nodes['workspace-content'],e=>e.getAttribute('id')==='profile-photo'),heifRaceForm=find(heifRace.nodes['workspace-content'],e=>e.tagName==='form'&&e.children.includes(heifRaceField));
let finishDecode;heifRaceField.files=[{type:'image/heic',name:'fixture.heic',size:32,arrayBuffer:()=>new Promise(r=>{finishDecode=r})}];
const pendingDecode=heifRaceForm.onsubmit({preventDefault(){}});assert.equal(typeof finishDecode,'function');
await heifRace.open('logout');finishDecode(new ArrayBuffer(32));await pendingDecode;
assert(!heifRace.requests.some(([p,o])=>p==='/api/profile/avatar'&&o.method==='POST'));assert(!heifRace.nodes['workspace-content'].textContent.includes('could not be converted'));
await h.open('nav-assignments');await flush();assert.match(n['workspace-content'].textContent,/Recorded assignments/);assert.match(n['workspace-content'].textContent,/Gemini/);
assert(n['nav-resources'].hidden);
await h.open('nav-runs');
const statusSelect=find(n['workspace-content'],e=>e.tagName==='select'&&e.getAttribute('aria-label')==='Filter run status');assert(statusSelect);
statusSelect.value='blocked';statusSelect.onchange();assert.match(n['workspace-content'].textContent,/No matching runs/);
statusSelect.value='done';statusSelect.onchange();assert.match(n['workspace-content'].textContent,/sample-run/);

const run={name:'role-test',steps:[{id:'assignment-1',state:'claimed',agent:'Claude'},{id:'assignment-2',state:'ready',agent:'PRIVATE_AGENT'}]};
h.setWorkspace({status:200,json:{status:'approved',access:'none',email:'fixture@example.test',runs:[run]}});
await h.open('refresh');assert.match(n['workspace-content'].textContent,/No Workflow access/);assert(!n['workspace-content'].textContent.includes('role-test'));
await h.open('nav-account');assert.match(n['workspace-content'].textContent,/None/);
h.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[run]}});
h.setResources({status:200,json:{status:'ok',checkedAt:'2026-01-01T00:00:00Z',workers:{count:6,today:{requests:812,errors:null}},d1:{count:2,storageBytes:0},secret:'PRIVATE_RESOURCE'}});
await h.open('nav-overview');await h.open('refresh');
let roleText=n['workspace-content'].textContent;
for(const s of ['Full access','Cloudflare resource usage','812','Unavailable','0 bytes','Step outcomes','Historical time-series is not available'])assert(roleText.includes(s),s);
for(const s of ['PRIVATE_RESOURCE','PRIVATE_AGENT'])assert(!roleText.includes(s),s);
assert(h.requests.some(([p])=>p==='/api/resources'));
// Verified dashboard cards: incomplete, zero and real aggregate data.
const metric=(label)=>find(n['workspace-content'],el=>el.className==='stat'&&el.children[0]?.textContent===label);
assert.equal(metric('Errors today (UTC)').dataset.tone,'unknown');
assert(!find(n['workspace-content'],el=>el.getAttribute('aria-label')?.startsWith('Aggregate request outcomes:')));
h.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[{name:'truthful-states',format:'short',steps:[{id:'02-voiceover',state:'claimed',agent:'ChatGPT'},{id:'ready',state:'ready'},{id:'01-reference',state:'pending',agent:'Gemini'},{id:'failed',state:'failed'},{id:'skipped',state:'skipped'},{id:'done',state:'done'}]}]}});
h.setResources({status:200,json:{status:'ok',checkedAt:'2026-01-01T00:00:00Z',workers:{count:6,today:{requests:10,errors:2},last24h:{requests:0,errors:0}},d1:{count:2,storageBytes:0}}});
await h.open('nav-overview');await h.open('refresh');
assert(find(n['workspace-content'],el=>el.getAttribute('aria-label')==='done: 1, active: 1, blocked: 1, other: 3'));
assert.equal(metric('Errors today (UTC)').dataset.tone,'error');
let aggregate=find(n['workspace-content'],el=>el.getAttribute('aria-label')==='Aggregate request outcomes: 8 without recorded errors, 2 errors');assert(aggregate);assert.deepEqual(aggregate.children.map(e=>[e.dataset.kind,e.style.width]),[['done','80%'],['blocked','20%']]);
let period=find(n['workspace-content'],el=>el.getAttribute('aria-label')==='Resource reporting period');period.value='last';period.onchange();
assert.equal(metric('Errors last 24h').dataset.tone,'neutral');assert.match(n['workspace-content'].textContent,/No requests recorded in this reporting period/);assert(!find(n['workspace-content'],el=>el.getAttribute('aria-label')?.startsWith('Aggregate request outcomes:')));
// Partial native observations cannot silently present previous data as current.
h.setResources({status:200,json:{status:'ok',partial:true,sections:{workerAnalytics:{status:'retained',observedAt:'2026-01-01T00:00:00Z'},workerInventory:{status:'unavailable'},d1Inventory:{status:'ok'},cron:{status:'unavailable'}},workers:{count:99,today:{requests:10,errors:2},last24h:{requests:5,errors:1}},d1:{count:2,storageBytes:0},cron:{count:77}}});
await h.open('refresh');
assert.match(n['workspace-content'].textContent,/Partial observation/);assert.match(n['workspace-content'].textContent,/Last observed request outcomes/);
assert.equal(metric('Errors last 24h').dataset.tone,'neutral');assert.match(metric('Errors last 24h').textContent,/1 · Last observed/);
assert.match(metric('Workers').textContent,/Unavailable/);assert(!metric('Workers').textContent.includes('99'));assert.match(metric('Cron triggers').textContent,/Unavailable/);
h.setResources({status:200,json:{status:'ok',checkedAt:'2026-01-01T00:00:00Z',workers:{count:6,today:{requests:10,errors:2},last24h:{requests:0,errors:0}},d1:{count:2,storageBytes:0}}});await h.open('refresh');
await h.open('nav-runs');let searchStates=find(n['workspace-content'],e=>e.type==='search');searchStates.value='truthful-states';searchStates.oninput();let stateFilter=find(n['workspace-content'],e=>e.getAttribute('aria-label')==='Filter run status');stateFilter.value='all';stateFilter.onchange();assert.equal(find(n['workspace-content'],e=>e.dataset.state==='pending'&&e.classList.contains('status-label')).dataset.kind,'other');const pendingRow=find(n['workspace-content'],e=>e.dataset.activityStep==='01-reference'&&e.dataset.state==='pending');assert(pendingRow&&pendingRow.children[0].classList.contains('assignment-layout-agent')&&pendingRow.children[1].classList.contains('assignment-layout-task'));assert(find(pendingRow,e=>e.classList.contains('activity-step-dot')&&e.getAttribute('aria-hidden')==='true'));assert(find(pendingRow,e=>e.classList.contains('activity-step-title')&&e.textContent==='01 Reference'));assert(find(pendingRow,e=>e.classList.contains('assignment-agent')&&e.textContent==='Gemini'));const activeRow=find(n['workspace-content'],e=>e.dataset.activityStep==='02-voiceover'&&e.dataset.state==='claimed');assert(find(activeRow,e=>e.classList.contains('activity-step-title')&&e.textContent==='02 Voiceover'));assert(find(activeRow,e=>e.classList.contains('assignment-agent')&&e.textContent==='ChatGPT'));assert.equal(find(n['workspace-content'],e=>e.dataset.state==='claimed'&&e.classList.contains('status-label')).dataset.kind,'active');assert.equal(find(n['workspace-content'],e=>e.dataset.state==='failed'&&e.classList.contains('status-label')).dataset.kind,'blocked');assert.equal(find(n['workspace-content'],e=>e.getAttribute('role')==='progressbar').getAttribute('aria-valuenow'),'2');
await h.open('nav-overview');
h.setWorkspace({status:200,json:{status:'approved',access:'read_only',email:'fixture@example.test',runs:[run]}});
await h.open('refresh');assert(!n['workspace-content'].textContent.includes('812'));assert(!n['workspace-content'].textContent.includes('Cloudflare resource usage'));
h.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[run]}});
h.setResources({status:403,json:{error:'denied'}});await h.open('refresh');
assert.match(n['workspace-content'].textContent,/Access changed/);assert(!n['workspace-content'].textContent.includes('role-test'));
h.setResources({status:200,json:{status:'pending'}});await h.open('refresh');assert.match(n['workspace-content'].textContent,/Waiting for a verified resource report/);
let resolveResource;h.setResources(new Promise(r=>resolveResource=r));const slow=h.open('refresh');await flush();await h.open('logout');resolveResource({status:200,json:{status:'ok',workers:{count:999}}});await slow;assert(!n['workspace-content'].textContent.includes('999'));
assert(n['workspace-tools'].hidden);assert(n['top-avatar'].hidden);assert.equal(n['menu-email'].textContent,'My account');
assert(n['sidebar-avatar'].hidden);assert.equal(n['sidebar-avatar'].getAttribute('src'),null);

assert.equal(n.auth.hidden,false);
assert.equal(n.workspace.hidden,true);
assert.equal(n['workspace-content'].textContent,'');
const unconfigured=makeHarness(login,'/login',{emailCode:false,oauthProviders:[]});
await flush();
assert.equal(unconfigured.nodes.submit.disabled,true);
assert.equal(unconfigured.nodes['oauth-methods'],undefined);
assert(unconfigured.buttons.every(x=>x.hidden&&!x.href));
unconfigured.nodes['auth-email'].value=address;await unconfigured.nodes['auth-email'].oninput();
assert.equal(unconfigured.nodes.submit.disabled,true,'readiness fails closed with even a valid email');
await unconfigured.submit('credentials');assert(!unconfigured.requests.some(([p])=>p.startsWith('/api/auth/email/')));
// A malformed or unacknowledged delivery never opens the verification stage.
{
 const invalid=makeHarness(login,'/login',{emailCode:true});await flush();const e=invalid.nodes;
 e['auth-email'].value=address;await e['auth-email'].oninput();assert.equal(e.submit.disabled,false);
 for(const response of [
  {status:202,json:{ok:true,challenge:'invalid',email:address,expiresIn:600}},
  {status:202,json:{ok:true,challenge:'S'.repeat(43),email:'different@example.test',expiresIn:600}},
  {status:202,json:{ok:true,challenge:'S'.repeat(43),email:address,expiresIn:601}},
  {status:503,json:{error:'Unavailable'}},{status:401,json:{error:'Account is not available.'}}
 ]){
  invalid.setAuthStart(response);await invalid.submit('credentials');
  assert.equal(e.verification.hidden,true);assert.equal(e.submit.textContent,'Authenticate');assert.equal(e.submit.getAttribute('aria-busy'),null);
  assert.equal(e['verification-email'].textContent,'');assert.equal(e.submit.disabled,false);
 }
 invalid.setAuthStart(null);await invalid.submit('credentials');
 e['otp-0'].value='12';await e['otp-0'].oninput();assert.equal(e['otp-0'].value,'1');assert.equal(e['otp-1'].value,'2');
 assert(!invalid.requests.some(([p])=>p==='/api/auth/email/verify'));
 assert.equal(e['change-auth-key'],undefined);
 e['otp-0'].value='123456';await e['otp-0'].oninput();assert.equal(e.workspace.hidden,false,'complete SMS autofill on the first input is distributed and verified');
 assert.equal(invalid.requests.filter(([p])=>p==='/api/auth/email/verify').length,1);
}
console.log('PASS: email-only readiness and exact canonical delivery response; no code verification before acknowledged delivery.');
// Successful OTP is consumed by the server. A temporarily unavailable first
// workspace response must put the user on the session retry screen rather
// than strand them in an Authenticated auth card with no remaining controls.
{
 const ui=makeHarness(login,'/login',{emailCode:true});await flush();const e=ui.nodes;
 e['auth-email'].value=address;await e['auth-email'].oninput();await ui.submit('credentials');
 ui.setVerifyWorkspace({status:503,json:{error:'Unavailable'}});
 e['otp-0'].value='123456';await e['otp-0'].oninput();assert(e.auth.hidden&&e.workspace.hidden&&!e['session-check'].hidden&&!e['session-check-retry'].hidden);
 ui.setWorkspace({status:200,json:{status:'approved',access:'none',email:address,runs:[]}});
 await ui.open('session-check-retry');await flush();assert(!e.workspace.hidden&&e.auth.hidden&&e['session-check'].hidden);
 assert.equal(ui.requests.filter(([p])=>p==='/api/auth/email/verify').length,1,'workspace retry never consumes the OTP again');
}
// Locally expired OTPs must stop submitting, and a user-controlled restart
// must return to email entry without requesting any new email automatically.
{
 const ui=makeHarness(login,'/login',{emailCode:true});await flush();const e=ui.nodes;
 e['auth-email'].value=address;await e['auth-email'].oninput();
 ui.setAuthStart({status:202,json:{ok:true,challenge:'S'.repeat(43),email:address,expiresIn:1}});
 await ui.submit('credentials');assert.equal(e['otp-expiry'].textContent,'Expires in 1 second.');
 ui.fireTimer(1000);assert.equal(e['otp-expiry'].textContent,'Code expired.');assert(e['otp-0'].disabled);
 e['otp-0'].value='123456';await e['otp-0'].oninput();assert(!ui.requests.some(([p])=>p==='/api/auth/email/verify'));
 await ui.open('auth-retry');assert(!e.credentials.hidden&&e.verification.hidden&&e['auth-email'].focused);
 assert.equal(ui.requests.filter(([p])=>p==='/api/auth/email/start').length,1,'start again never automatically sends another code');
}
// Readiness is retryable after a transient failure, and a hung code delivery
// releases the disabled controls after its bounded request timeout.
{
 const ui=makeHarness(login,'/login',{emailCode:false});await flush();const e=ui.nodes;
 assert(!e['auth-retry'].hidden&&e.submit.disabled);ui.setReadiness({emailCode:true});
 await ui.open('auth-retry');assert(e['auth-retry'].hidden);
 e['auth-email'].value=address;await e['auth-email'].oninput();assert(!e.submit.disabled);
 let finish;ui.setAuthStart(new Promise(r=>finish=r));const sent=ui.submit('credentials');await flush();
 assert(e.submit.disabled);ui.fireTimer(30000);await sent;assert(!e.submit.disabled&&e.verification.hidden);
 finish({status:202,json:{ok:true,challenge:'S'.repeat(43),email:address,expiresIn:600}});await flush();assert(e.verification.hidden,'late timed-out delivery never opens an old verification stage');
}
console.log('PASS: remembered session recovery after OTP, expiry restart, readiness retry, and bounded authentication timeout.');

const staleProfile=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
staleProfile.setWorkspace({status:200,json:{status:'approved',access:'none',email:'fixture@example.test'}});
let resolveProfile;staleProfile.setProfileResponse(new Promise(r=>resolveProfile=r));
const pendingProfile=staleProfile.open('refresh');await flush();
assert.equal(staleProfile.nodes.workspace.hidden,false);
await staleProfile.open('logout');
resolveProfile({status:200,json:{username:'STALE_PROFILE',hasAvatar:true}});
await pendingProfile;
assert(staleProfile.nodes.workspace.hidden);
assert(staleProfile.nodes['workspace-tools'].hidden);
assert(staleProfile.nodes['top-avatar'].hidden);
assert.equal(staleProfile.nodes['top-avatar'].getAttribute('src'),null);
assert(staleProfile.nodes['sidebar-avatar'].hidden);assert.equal(staleProfile.nodes['sidebar-avatar'].getAttribute('src'),null);
assert(!staleProfile.nodes['menu-username'].textContent.includes('STALE_PROFILE'));


// Landing selection is real authorized navigation, not an automatic run or
// a decorative placeholder. Test both Video and universal paths and stale rows.
{
 const ui=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const area=ui.nodes['workspace-content'],account='landing@example.test';
 ui.setWorkspace({status:200,json:{status:'pending',access:'none',email:account,runs:[]}});
 await ui.open('refresh');assert(!find(area,x=>x.classList.contains('workflow-start')));assert.equal(ui.nodes['workspace-heading'].hidden,false,'pending access heading remains visible');
 ui.setWorkspace({status:200,json:{status:'approved',access:'read_only',email:account,runs:[{name:'landing-run',format:'short',steps:[]}]}});
 await ui.open('refresh');await flush();
 const list=find(area,x=>x.classList.contains('workflow-start-list'));assert.equal(ui.nodes['workspace-heading'].hidden,true);
 const rows=list.children.map(x=>x.children[0]);assert.equal(rows.length,16);
 assert(!ui.requests.some(([path])=>path==='/api/pipelines'));
 const before=ui.requests.length,software=rows.find(x=>x.dataset.workflow==='software');
 software.onclick();await flush();
 assert(!find(area,x=>x.classList.contains('workflow-start')));
 assert.equal(ui.nodes['universal-folders'].children[0].dataset.pipeline,'software');assert.equal(ui.nodes['workspace-heading'].hidden,false,'show heading after choosing universal flow');
 assert.equal(ui.nodes['workflow-select-options'].children.find(x=>x.dataset.workflow==='software').getAttribute('aria-pressed'),'true');
 assert(ui.nodes['workspace-title'].focused);assert.equal(ui.nodes['workspace-title'].getAttribute('tabindex'),'-1');
 assert(ui.requests.slice(before).some(([path])=>path==='/api/pipelines'));
 assert(ui.requests.slice(before).every(([,options])=>options.method==='GET'),'selecting a flow never writes or starts a run');
 ui.setWorkspace({status:200,json:{status:'approved',access:'none',email:account,runs:[]}});
 await ui.open('nav-overview');await ui.open('refresh');const after=ui.requests.length;rows[0].onclick();await flush();
 assert.equal(ui.requests.length,after);assert(!find(area,x=>x.classList.contains('workflow-start')));assert.match(area.textContent,/No Workflow access/);assert.equal(ui.nodes['workspace-heading'].hidden,false,'denied access heading remains visible');
 const video=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 video.setWorkspace({status:200,json:{status:'approved',access:'read_only',email:account,runs:[{name:'landing-video-run',format:'short',steps:[]}]}});
 await video.open('refresh');await flush();const videoArea=video.nodes['workspace-content'];
 const videoRow=find(videoArea,x=>x.classList.contains('workflow-start-row')&&x.dataset.workflow==='video');assert(videoRow);
 const videoBefore=video.requests.length;videoRow.onclick();await flush();
 assert.match(videoArea.textContent,/landing-video-run/);assert(!find(videoArea,x=>x.classList.contains('workflow-start')));
 assert(video.requests.slice(videoBefore).every(([path,options])=>path!=='/api/pipelines'&&options.method==='GET'));
}
const basePlanFixture=(run,agent=null,revision=0,source=11)=>({ok:true,mode:'shadow',run_id:run,plan_revision:revision,source_revision:source,source_head:null,fresh:true,layers:[{layer_id:'Layer 1',assignments:[{assignment_id:'reference-analysis',step_id:'01-reference',effective_agent:null,canonical_agent:null,planned_agent:agent,state:'pending',shadow_state:null,deps:[],selection_revision:agent?revision:null,selection_state:agent?'planned':'unassigned',requires_canonical_review:true,eligible_agents:[{agent_id:'Gemini',availability:'verified',capability_status:'verified',selectable:true},{agent_id:'Claude',availability:'verified',capability_status:'verified',selectable:true},{agent_id:'Unverified',availability:'unknown',capability_status:'unknown',selectable:false}]}]}]});

const planFixture=(run,agent=null,rev=0,source=11)=>{const p=basePlanFixture(run,agent,rev,source);p.workflow_version=7;const ids=['01-reference','02-voiceover','03-production','04-upload'],agents=['ChatGPT','Gemini','ChatGPT','Claude'],names=['reference-analysis','research','production','upload'];p.layers=ids.map((id,i)=>({layer_id:'L'+i,assignments:[{...structuredClone(p.layers[0].assignments[0]),assignment_id:names[i],step_id:id,deps:i?[ids[i-1]]:[],required_agent:agents[i],planned_agent:i?null:agent,eligible_agents:[{agent_id:agents[i],availability:'verified',capability_status:'verified',selectable:true}]}]}));return p};

const assignmentRow=(area,id='reference-analysis')=>find(area,e=>e.dataset.assignment===id);
const assignmentAction=(area,id='reference-analysis')=>find(assignmentRow(area,id),e=>e.classList.contains('assignment-action'));
const assignmentEditor=(area,id='reference-analysis')=>find(assignmentRow(area,id),e=>e.classList.contains('assignment-editor'));
const assignmentPicker=(area,id='reference-analysis')=>find(assignmentRow(area,id),e=>e.tagName==='select'&&e.getAttribute('aria-label')==='Select agent for '+id);
const openAssignmentEditor=(area,id='reference-analysis')=>{const a=assignmentAction(area,id);assert(a&&!a.disabled);assert.equal(a.getAttribute('aria-expanded'),'false');a.onclick();assert.equal(a.getAttribute('aria-expanded'),'true');assert.equal(assignmentEditor(area,id).hidden,false);return assignmentPicker(area,id)};
const assignmentAgent=(area,id='reference-analysis')=>find(assignmentRow(area,id),e=>e.classList.contains('assignment-agent')).textContent;
const draftHarness=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
draftHarness.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[{name:'draft-current-short-v7',version:7,format:'short',revision:11,steps:[]}]}});
await draftHarness.open('refresh');await draftHarness.open('nav-assignments');await flush();
const draftArea=draftHarness.nodes['workspace-content'];
assert.doesNotMatch(draftArea.textContent,/New plan|Create draft|private draft/i);
assert.match(draftArea.textContent,/No runs available/);
const emptyPicker=find(draftArea,e=>e.tagName==='select'&&e.getAttribute('aria-label')==='Assignment run');
assert.deepEqual(emptyPicker.children.map(e=>[e.value,e.textContent]),[['','Select a run']]);
assert(emptyPicker.disabled);emptyPicker.value='draft-current-short-v7';await emptyPicker.onchange();await flush();
assert(!draftHarness.requests.some(([p])=>p.startsWith('/api/assignment-')));
for(const role of ['read_only','none']){
 draftHarness.setWorkspace({status:200,json:{status:'approved',access:role,email:'fixture@example.test',runs:[]}});await draftHarness.open('refresh');await draftHarness.open('nav-assignments');await flush();
 assert(!draftHarness.requests.some(([p])=>p.startsWith('/api/assignment-')));assert.doesNotMatch(draftArea.textContent,/Create draft|private draft/i);
}
console.log('PASS: single email-code entry point, exact logo bytes, CSP and responsive/reduced-motion CSS contracts, email validation, bound-email OTP auto-submit, approval gate, nav, authorized rendering and logout via executed client.');

const member={id:'abcdefghijklmnopqrstuv',email:'pending@example.test',status:'approved',access:'full',revision:1,awaiting_key:true};
const fullUsers=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
const adminArea=fullUsers.nodes['workspace-content'];
assert(fullUsers.nodes['nav-users'].hidden);
assert(!fullUsers.requests.some(([p])=>p.startsWith('/api/users')));
fullUsers.setWorkspace({status:200,json:{status:'approved',access:'full',email:'other@example.test',can_admin_users:false,runs:[]}});await fullUsers.open('refresh');assert(fullUsers.nodes['nav-users'].hidden,'Full nonowner does not see Users');const noAdminRead=fullUsers.requests.length;await fullUsers.open('nav-users');assert.equal(fullUsers.requests.length,noAdminRead);
fullUsers.setWorkspace({status:200,json:{status:'approved',access:'full',email:'owner@example.test',can_admin_users:true,runs:[]}});
await fullUsers.open('refresh');assert(!fullUsers.nodes['nav-users'].hidden);
fullUsers.setUsers({status:200,json:{accounts:[member],next:null,pendingCount:0}});
await fullUsers.open('nav-users');await flush();
assert.match(adminArea.textContent,/1 onboarding on this page/);
assert.match(adminArea.textContent,/pending@example.test/);assert.match(adminArea.textContent,/Awaiting key provisioning/);
const byText=(area,label)=>find(area,e=>e.tagName==='button'&&e.textContent===label);
assert(!byText(adminArea,'Approve account'));assert(!byText(adminArea,'Manage accounts'));assert(!byText(adminArea,'Restore access'));
const selectRole=find(adminArea,e=>e.tagName==='select'&&e.getAttribute('aria-label')==='Access for pending@example.test');assert.equal(selectRole.value,'full');
selectRole.value='read_only';selectRole.onchange();
byText(adminArea,'Apply access').onclick();assert(byText(adminArea,'Confirm access change'));
assert(!fullUsers.requests.some(([p])=>p==='/api/users'),'no routine acceptance or automatic write');
byText(adminArea,'Cancel').onclick();assert(!byText(adminArea,'Confirm access change'));
byText(adminArea,'Apply access').onclick();
fullUsers.setUsersWrite({status:200,json:{ok:true,status:'approved',access:'read_only',revision:2,awaiting_key:true}});
const approved={...member,status:'approved',access:'read_only',revision:2};
fullUsers.setUsers({status:200,json:{accounts:[approved],next:null,pendingCount:0}});
await byText(adminArea,'Confirm access change').onclick();await flush();
assert.deepEqual(JSON.parse(fullUsers.requests.find(([p])=>p==='/api/users')[1].body),{id:member.id,revision:1,action:'access',confirmed:true,access:'read_only'});
assert.match(adminArea.textContent,/Awaiting key provisioning/);
assert(fullUsers.requests.some(([p])=>p==='/api/users?status=all'));
const change=find(adminArea,e=>e.tagName==='select'&&e.getAttribute('aria-label')==='Access for pending@example.test');
change.value='full';change.onchange();byText(adminArea,'Apply access').onclick();
fullUsers.setUsersWrite({status:409,json:{error:'stale'}});
await byText(adminArea,'Confirm access change').onclick();await flush();
assert.match(adminArea.textContent,/Account changed/);assert(!adminArea.textContent.includes(member.email));
fullUsers.setUsers({status:200,json:{accounts:[{...approved,awaiting_key:false,awaiting_verification:true}],next:null,pendingCount:0}});
await byText(adminArea,'Refresh accounts').onclick();await flush();assert.match(adminArea.textContent,/Key ready · sign-in required/);
byText(adminArea,'Revoke access').onclick();assert(byText(adminArea,'Confirm revocation'));
fullUsers.setUsersWrite({status:200,json:{ok:true,status:'revoked',access:'none',revision:3}});
const revoked={...approved,status:'revoked',access:'none',revision:3};fullUsers.setUsers({status:200,json:{accounts:[revoked],next:null,pendingCount:0}});
await byText(adminArea,'Confirm revocation').onclick();await flush();
assert.deepEqual(JSON.parse(fullUsers.requests.filter(([p])=>p==='/api/users').at(-1)[1].body),{id:member.id,revision:2,action:'revoke',confirmed:true});
const restore=find(adminArea,e=>e.tagName==='select'&&e.getAttribute('aria-label')==='Access for pending@example.test');restore.value='full';restore.onchange();byText(adminArea,'Restore access').onclick();assert(byText(adminArea,'Confirm restoration'));byText(adminArea,'Cancel').onclick();
for(const role of ['read_only','none']){fullUsers.setWorkspace({status:200,json:{status:'approved',access:role,email:'owner@example.test',can_admin_users:false,runs:[]}});await fullUsers.open('refresh');assert(fullUsers.nodes['nav-users'].hidden);const count=fullUsers.requests.filter(([p])=>p.startsWith('/api/users')).length;await fullUsers.open('nav-users');await flush();assert.equal(fullUsers.requests.filter(([p])=>p.startsWith('/api/users')).length,count);assert(!adminArea.textContent.includes(member.email))}
fullUsers.setWorkspace({status:200,json:{status:'approved',access:'full',email:'owner@example.test',can_admin_users:true,runs:[]}});await fullUsers.open('refresh');let resolveUsers;fullUsers.setUsers(new Promise(resolve=>resolveUsers=resolve));await fullUsers.open('nav-users');await flush();await fullUsers.open('logout');resolveUsers({status:200,json:{accounts:[member],next:null,pendingCount:1}});await flush();assert(!adminArea.textContent.includes(member.email));assert(fullUsers.nodes['nav-users'].hidden);
console.log('PASS: verified-owner-only Users visibility, automatic onboarding, explicit role changes and revocation, CAS conflict, downgrade and late logout response privacy');


// Workflow-only polling uses the saved restricted workspace, not profile/resources,
// stops on hidden/other views, and does not turn unverified empty data into zero.
{
 const poll=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const base={status:'approved',email:'fixture@example.test',access:'full',runs:[],runFreshness:{observedAt:null,source:null,pending:false,cooldownUntil:null,stale:true}};
 poll.setWorkspace({status:200,json:base});await poll.open('refresh');await poll.open('nav-overview');await flush();
 let area=poll.nodes['workspace-content'];assert(area.textContent.includes('Current shared run status is not verified'));assert(!area.textContent.includes('No shared runs are currently available.'));assert(area.textContent.includes('—'));
 let n=poll.requests.length;await poll.workflowPoll();assert.equal(poll.requests.length,n);assert(poll.workflowDue()>0&&poll.workflowDue()<=30000);
 const run={name:'pending-manual-run',format:'short',steps:Array.from({length:12},(_,i)=>({id:String(i+1).padStart(2,'0')+'-step',state:i===4?'skipped':'pending',agent:'Unassigned'}))};
 const stamp=new Date().toISOString(),fresh={...base,runs:[run],runFreshness:{observedAt:stamp,source:'action',pending:false,cooldownUntil:null,stale:false}};
 poll.setWorkspace({status:200,json:fresh});await poll.workflowPoll(true);
 assert.deepEqual(poll.requests.slice(n).map(x=>x[0]),['/api/workspace']);assert(area.textContent.includes('pending-manual-run'));assert(area.textContent.includes('Live'));assert(!area.textContent.includes('Gemini'));assert(area.textContent.includes('1 of 12 steps resolved'));
 const held={...fresh,runFreshness:{...fresh.runFreshness,stale:true,cooldownUntil:new Date(Date.now()+60000).toISOString()}};
 poll.setWorkspace({status:200,json:held});await poll.workflowPoll(true);assert(area.textContent.includes('pending-manual-run'));assert(area.textContent.includes('GitHub sync held until'));
 await poll.open('nav-runs');assert(area.textContent.includes('pending-manual-run'));assert(area.textContent.includes('Unassigned'));n=poll.requests.length;
 poll.visibility('hidden');await poll.workflowPoll(true);assert.equal(poll.requests.length,n);
 poll.visibility('visible');await flush();
 await poll.open('nav-account');n=poll.requests.length;await poll.workflowPoll(true);assert.equal(poll.requests.length,n);
 poll.setWorkspace({status:503,json:{error:'unavailable'}});await poll.open('nav-overview');await flush();await poll.workflowPoll(true);assert(area.textContent.includes('Workflow refresh unavailable'));assert(!area.textContent.includes('pending-manual-run'));assert(poll.workflowDue()>15000);
 poll.setWorkspace({status:200,json:fresh});await poll.workflowPoll(true);assert(area.textContent.includes('pending-manual-run'));
 poll.setWorkspace({status:200,json:{...fresh,access:'none',runs:[]}});n=poll.requests.length;await poll.workflowPoll(true);assert.equal(poll.requests.slice(n).filter(([p])=>p==='/api/workspace').length,1,'role change uses the already authorized response');assert(poll.nodes['nav-resources'].hidden);assert(poll.nodes['nav-users'].hidden);assert(!area.textContent.includes('pending-manual-run'));assert(area.textContent.includes('No Workflow access'));n=poll.requests.length;await poll.workflowPoll(true);assert.equal(poll.requests.length,n);
 poll.setWorkspace({status:200,json:fresh});await poll.open('refresh');await flush();assert(area.textContent.includes('pending-manual-run'));
 let resolve;poll.setWorkspace(new Promise(r=>resolve=r));const pending=poll.workflowPoll(true);await flush();await poll.open('logout');resolve({status:200,json:fresh});await pending;assert(!area.textContent.includes('pending-manual-run'));assert(!poll.nodes.auth.hidden);
}
console.log('PASS: visible Workflow-only saved polling, 30s cadence, stale/held and unknown nonzero semantics, role/visibility and late logout guards; no extra resource/profile/provider requests');


// Live manual publication uses one explicit master Commit for all staged changes.
{
 const live=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const run={name:'verified-live-run',version:7,format:'short',revision:11,steps:[{id:'01-reference',state:'pending',agent:'Unassigned'},{id:'02-voiceover',state:'pending',agent:'Unassigned'}]};
 const snapshot={status:'approved',access:'full',email:'owner@example.test',runs:[run]};
 live.setWorkspace({status:200,json:snapshot});
 const plan=(agent,source=11,head='a',research=null)=>{let p={...planFixture(run.name,null,0,source),source_review:'b'.repeat(64),source_head:head.repeat(40),manual_available:true};p.layers[0].assignments[0].canonical_agent=agent;p.layers[0].assignments[0].eligible_agents=[{agent_id:'ChatGPT',availability:'unknown',capability_status:'unknown',selectable:true},{agent_id:'Claude',availability:'unknown',capability_status:'unknown',selectable:false},{agent_id:'Muse',availability:'unavailable',capability_status:'unknown',selectable:false}];p.layers[1].assignments[0].canonical_agent=research;return p};
 const proof=(changes,source,head)=>({ok:true,publication:'committed',changes:changes.map(x=>({assignment_id:x.assignment_id,canonical_agent:x.agent_id})),source_head:head.repeat(40),source_revision:source,execution_authorized:false});
 live.setAssignment({status:200,json:{...plan(null),fresh:false}});await live.open('refresh');await live.open('nav-assignments');await flush();
 const area=live.nodes['workspace-content'],button=label=>find(area,e=>e.tagName==='button'&&e.textContent===label);
 const select=(id,value)=>{let row=assignmentRow(area,id);const action=find(row,e=>e.classList.contains('assignment-action'));action.onclick();let picker=find(row,e=>e.tagName==='select');assert(picker&&!picker.disabled);picker.value=value;picker.onchange();return picker};
 assert(button('Commit').disabled);let count=live.requests.length;
 const selectedPicker=select('reference-analysis','ChatGPT');assert.deepEqual(selectedPicker.children.map(o=>[o.value,o.textContent,!!o.disabled]),[['','Unassigned',false],['ChatGPT','ChatGPT',false],['Claude','Claude',true],['Muse','Muse (unavailable)',true],['Gemini','Gemini',true]]);assert.equal(assignmentAgent(area),'ChatGPT');assert(!button('Commit').disabled);
 select('research','Gemini');assert.equal(assignmentAgent(area,'research'),'Gemini');assert.equal(live.requests.length,count);
 await live.pollAssignments();assert.equal(live.requests.length,count);
 const changes=[{assignment_id:'reference-analysis',agent_id:'ChatGPT'},{assignment_id:'research',agent_id:'Gemini'}];
 let finishPublish;live.setManualWrite(new Promise(r=>finishPublish=r));const publishing=button('Commit').onclick();await flush();assert.equal(live.timerStats().poll,null);
 finishPublish({status:200,json:proof(changes,12,'c')});await publishing;await flush();
 assert.deepEqual(live.requests.slice(count).map(([path,o])=>[path,o.method]),[['/api/manual-assignment?run=verified-live-run','POST']]);assert.deepEqual(JSON.parse(live.requests.at(-1)[1].body),{changes,expected_source_revision:11,expected_source_review:'b'.repeat(64),confirmed:true});
 assert.match(area.textContent,/Assignments committed/);assert.equal(assignmentAgent(area),'ChatGPT');assert.equal(assignmentAgent(area,'research'),'Gemini');assert(button('Commit').disabled);
 live.setAssignment({status:200,json:plan('ChatGPT',12,'c','Gemini')});await button('Refresh plan').onclick();await flush();count=live.requests.length;
 select('reference-analysis','');select('research','');assert.equal(live.requests.length,count);
 live.setManualWrite({status:409,json:{error:'stale'}});await button('Commit').onclick();await flush();assert.match(area.textContent,/Assignment source changed/);assert.equal(assignmentAgent(area),'Unassigned');assert.match(area.textContent,/2 staged/);assert(button('Commit').disabled);
 // Conflict and hidden/offline preserve staged choices, refresh must explicitly review.
 live.visibility('hidden');live.visibility('visible');await flush();assert.equal(assignmentAgent(area),'Unassigned');assert.match(area.textContent,/2 staged/);assert(button('Commit').disabled);
 live.setAssignment({status:200,json:plan('ChatGPT',12,'c','Gemini')});await button('Refresh plan').onclick();await flush();assert.equal(assignmentAgent(area),'Unassigned');assert.match(area.textContent,/2 staged/);assert(!button('Commit').disabled);
 count=live.requests.length;button('Discard changes').onclick();assert.equal(live.requests.length,count);assert.equal(assignmentAgent(area),'ChatGPT');assert(button('Commit').disabled);
 live.setAssignment({status:200,json:plan('ChatGPT',12,'c','Gemini')});select('reference-analysis','');live.setManualWrite({status:200,json:proof([{assignment_id:'reference-analysis',agent_id:null}],13,'d')});await button('Commit').onclick();await flush();assert.equal(assignmentAgent(area),'Unassigned');assert.equal(assignmentAgent(area,'research'),'Gemini');
}
console.log('PASS: staged multiple roles with one POST, verified exact revision, conflict/visibility retention, discard, clear, no idle writes');

// Visible resource lane retains its cadence across same-view/repeated tab navigation.
// Avatar identity redraws do not repeat identical no-store image sources, and the
// hidden account-menu image is loaded only upon actual menu use.
{
 const ui=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const fixture={status:'approved',access:'full',email:'fixture@example.test',runs:[],runFreshness:{observedAt:null,source:null,pending:false,cooldownUntil:null,stale:true}};
 ui.setWorkspace({status:200,json:fixture});ui.setProfileResponse({status:200,json:{username:'fixture',hasAvatar:true}});ui.setResources({status:200,json:{status:'pending'}});
 await ui.open('refresh');await ui.open('nav-overview');await flush();const top=ui.nodes['top-avatar'],sidebar=ui.nodes['sidebar-avatar'],menu=ui.nodes['menu-avatar'];
 assert.equal(top.srcWrites,1);assert.equal(sidebar.srcWrites,1);assert.equal(sidebar.getAttribute('src'),top.getAttribute('src'));assert(!sidebar.hidden);assert.equal(menu.getAttribute('src'),null);
 const resourceReads=()=>ui.requests.filter(([p])=>p==='/api/resources').length;
 const at=resourceReads();await ui.open('nav-resources');await ui.open('nav-resources');await ui.open('nav-runs');await ui.open('nav-resources');await flush();
 assert.equal(resourceReads(),at,'navigation inside same visible resource cadence does not bypass scheduler');
 assert.equal(top.srcWrites,1,'identity rerenders keep the exact avatar src');
 assert.equal(sidebar.srcWrites,1,'sidebar rerenders keep the exact protected avatar src');
 await ui.open('account-toggle');assert.equal(menu.srcWrites,1);await ui.open('account-toggle');await ui.open('account-toggle');assert.equal(menu.srcWrites,1);
 await ui.open('refresh');await flush();assert(resourceReads()>at,'explicit Refresh still reads current visible resources');
 const beforeFailureWrites=sidebar.srcWrites,failedAvatarSource=sidebar.getAttribute('src');
 sidebar.onerror();assert(sidebar.hidden);assert.equal(sidebar.getAttribute('src'),null);assert.equal(sidebar.dataset.avatarFailed,failedAvatarSource);
 await ui.open('nav-runs');await flush();assert(sidebar.hidden,'neutral icon remains after a failed photo');assert.equal(sidebar.srcWrites,beforeFailureWrites,'failed identical photo is not retried by render');
 await ui.open('logout');assert(top.hidden);assert(sidebar.hidden);assert(menu.hidden);assert.equal(top.getAttribute('src'),null);assert.equal(sidebar.getAttribute('src'),null);assert.equal(menu.getAttribute('src'),null);
}
console.log('PASS: current visible resource cadence, idempotent avatar sources, lazy menu image, explicit refresh, complete logout privacy');

// Event-driven due timer: one wake per visible lane's actual due time, no
// one-second interval, no profile reload for same verified identity, and
// Users pause completely offline/hidden then revalidate only scoped data.
{
 const qa=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const snapshot={status:'approved',access:'full',email:'owner@example.test',can_admin_users:true,runs:[],runFreshness:{observedAt:new Date().toISOString(),source:'action',pending:false,cooldownUntil:null,stale:false}};
 qa.setWorkspace({status:200,json:snapshot,etag:'"sample-current"'});qa.setProfileResponse({status:200,json:{username:'fixture',hasAvatar:false}});qa.setResources({status:200,json:{status:'pending'}});
 await qa.open('refresh');await qa.open('nav-overview');await flush();let before=qa.requests.length;assert.equal(qa.timerStats().intervals,0);assert(qa.timerStats().poll>20000&&qa.timerStats().poll<=30000);
 await qa.pollAssignments();assert.equal(qa.requests.length,before,'no due visible request before deadline');
 qa.setWorkspace({status:304,etag:'"sample-current"'});await qa.workflowPoll(true);assert.equal(qa.requests.length,before+1);assert.equal(qa.requests.at(-1)[1].headers['if-none-match'],'"sample-current"');assert.match(qa.nodes['workspace-content'].textContent,/Live/);
 // Static account panel has no normal timer or network reads.
 await qa.open('nav-account');before=qa.requests.length;assert.equal(qa.timerStats().poll,null);await qa.pollAssignments();assert.equal(qa.requests.length,before);
 // Return to overview and explicitly refresh same identity: one workspace and visible resources, no profile request.
 qa.setWorkspace({status:200,json:snapshot,etag:'"sample-current"'});await qa.open('nav-overview');await flush();before=qa.requests.length;await qa.open('refresh');await flush();assert(!qa.requests.slice(before).some(([path])=>path==='/api/profile'));assert.equal(qa.requests.slice(before).filter(([path])=>path==='/api/workspace').length,1);
 // One explicit refresh flight, even if clicked twice during a delayed response.
 let release;qa.setWorkspace(new Promise(r=>release=r));before=qa.requests.length;const refreshA=qa.open('refresh'),refreshB=qa.open('refresh');await flush();assert.equal(qa.requests.slice(before).filter(([path])=>path==='/api/workspace').length,1);release({status:200,json:snapshot});await Promise.all([refreshA,refreshB]);await flush();
 qa.setUsers({status:200,json:{accounts:[],next:null,pendingCount:0}});await qa.open('nav-users');await flush();before=qa.requests.length;
 qa.forceUsersDue();qa.online(false);await qa.pollAssignments();assert.equal(qa.requests.length,before);assert.equal(qa.timerStats().poll,null);
 qa.online(true);await flush();assert.deepEqual(qa.requests.slice(before).map(([path])=>path),['/api/users?status=all']);before=qa.requests.length;
 qa.visibility('hidden');await qa.pollAssignments();assert.equal(qa.requests.length,before);assert.equal(qa.timerStats().poll,null);
 qa.visibility('visible');await flush();assert.deepEqual(qa.requests.slice(before).map(([path])=>path),['/api/users?status=all']);assert(qa.timerStats().poll>20000&&qa.timerStats().poll<=30000);
 await qa.open('logout');assert.equal(qa.timerStats().poll,null);
}
console.log('PASS: zero interval wakes, one due timer, 304 authenticated cache, static account silence, one refresh flight, scoped online/visible Users recheck and logout cancellation');

// A 304 is usable only if its exact echoed marker matches the request and
// current private cache. A missing/wrong marker clears displayed run data;
// one unconditional next read recovers, but a malformed untagged 304 backs off.
{
 const qa=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const run={name:'private-current-run',format:'short',revision:4,steps:[{id:'02-voiceover',state:'pending',agent:'Gemini'}]};
 const snapshot={status:'approved',access:'read_only',email:'fixture@example.test',runs:[run],runFreshness:{observedAt:new Date().toISOString(),source:'action',pending:false,cooldownUntil:null,stale:false}};
 const tag='"'+ 'a'.repeat(64)+'"';qa.setWorkspace({status:200,json:snapshot,etag:tag});await qa.open('refresh');await qa.open('nav-overview');await flush();
 const area=qa.nodes['workspace-content'];assert.match(area.textContent,/private-current-run/);
 for(const echo of ['"'+ 'b'.repeat(64)+'"',null]){
  qa.setWorkspace({status:304,etag:echo});await qa.workflowPoll(true);assert.equal(qa.requests.at(-1)[1].headers['if-none-match'],tag);assert(!area.textContent.includes('private-current-run'));assert.match(area.textContent,/Workflow refresh unavailable/);assert(qa.workflowDue()<=0);
  const count=qa.requests.length;qa.setWorkspace({status:200,json:snapshot,etag:tag});await qa.pollAssignments();assert.equal(qa.requests.length,count+1);assert(!qa.requests.at(-1)[1].headers?.['if-none-match']);assert.match(area.textContent,/private-current-run/);
 }
 qa.setWorkspace({status:304,etag:null});await qa.workflowPoll(true);assert(!area.textContent.includes('private-current-run'));
 qa.setWorkspace({status:304,etag:tag});await qa.pollAssignments();assert(!qa.requests.at(-1)[1].headers?.['if-none-match']);assert(!area.textContent.includes('private-current-run'));assert(qa.workflowDue()>30000);
}
console.log('PASS: mismatched/missing 304 echo fails closed, exactly one fresh untagged recovery, malformed untagged response backs off');

// An explicit delayed canonical review must never expose a fake actionable
// Unassigned picker, collapse the list, or let ordinary snapshot freshness
// replace a picker between its first open and selection. Newer revisions and
// role changes still invalidate the choice immediately.
for(const initial of [null,'ChatGPT']){
 const qa=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const run={name:'tap-stable-run',version:7,format:'short',revision:11,steps:[{id:'01-reference',state:'pending',agent:initial||'Unassigned'},{id:'02-voiceover',state:'pending',agent:'Unassigned'}]};
 const snapshot={status:'approved',access:'full',email:'owner@example.test',runs:[run]};
 const plan=(agent,revision=11,available=true)=>{const p={...planFixture(run.name,null,0,revision),fresh:false,manual_available:available,source_review:'b'.repeat(64),source_head:'a'.repeat(40)};p.layers[0].assignments[0].canonical_agent=agent;return p};
 qa.setWorkspace({status:200,json:snapshot});qa.setAssignment({status:200,json:plan(initial,11,false)});
 await qa.open('refresh');await qa.open('nav-assignments');await flush();
 const area=qa.nodes['workspace-content'];const action=assignmentAction(area);assert.equal(action.textContent,initial?'Switch':'Assign');
 let resolveReview;qa.setAssignment(new Promise(r=>resolveReview=r));const start=qa.requests.length,review=action.onclick();await flush();
 const reviewingRow=assignmentRow(area),reviewingEditor=assignmentEditor(area);
 assert(reviewingRow&&reviewingEditor&&!reviewingEditor.hidden,'stable row remains during explicit review');
 assert(reviewingEditor.getAttribute('aria-busy')==='true');assert(!assignmentPicker(area),'no false disabled Unassigned control presented');
 assert(assignmentRow(area,'research'),'unrelated rows remain visible');
 assert(assignmentAction(area).disabled);assert.match(reviewingEditor.textContent,/Reviewing assignment/);
 qa.setWorkspace({status:200,json:{...snapshot,runFreshness:{observedAt:new Date().toISOString(),stale:false}}});
 await qa.workflowPoll(true);assert.equal(assignmentRow(area),reviewingRow,'unrelated snapshot does not replace the reviewing row');
 resolveReview({status:200,json:plan(initial)});await review;await flush();
 assert.equal(assignmentAction(area).getAttribute('aria-expanded'),'true');
 let picker=assignmentPicker(area);assert(picker&&!picker.disabled);assert.equal(picker.value,initial||'');
 assert.deepEqual(qa.requests.slice(start).map(([p,o])=>[p,o.method]),[['/api/assignment-plan?run=tap-stable-run','GET'],['/api/workspace','GET']]);
 // No selected choice yet: exactly the same picker must survive freshness-only repaint.
 qa.setWorkspace({status:200,json:{...snapshot,runFreshness:{observedAt:new Date(Date.now()+1000).toISOString(),stale:false}}});
 await qa.workflowPoll(true);assert.equal(assignmentPicker(area),picker,'first interaction target survives background refresh');
 picker.value=initial?'':'ChatGPT';picker.onchange();const apply=find(area,e=>e.tagName==='button'&&e.textContent==='Commit');assert(!apply.disabled);
 // A newer canonical revision is different: preserve the staged choice and prevent its old event handler from writing.
 qa.setWorkspace({status:200,json:{...snapshot,runs:[{...run,revision:12,steps:run.steps.map(s=>({...s,agent:s.id==='01-reference'?'ChatGPT':s.agent}))}]}});
 await qa.workflowPoll(true);assert.equal(assignmentAgent(area),initial?'Unassigned':'ChatGPT');assert(!assignmentPicker(area));let before=qa.requests.length;await apply.onclick();assert.equal(qa.requests.length,before,'detached stale control cannot POST');
 // Canceling another in-flight review must not reopen it on late delivery.
 let late;qa.setAssignment(new Promise(r=>late=r));const pending=assignmentAction(area).onclick();await flush();
 const cancel=find(assignmentEditor(area),e=>e.tagName==='button'&&e.textContent==='Cancel');assert(cancel&&!cancel.disabled);cancel.onclick();
 late({status:200,json:plan('ChatGPT',12)});await pending;await flush();assert(!assignmentPicker(area),'cancelled review cannot resurrect picker');
}
console.log('PASS: delayed Assign and Switch retain row, no fake dropdown, first picker survives freshness-only poll, newer revision and cancelled review fail closed');


{
 const muse=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const run={name:'muse-recorded-run',version:9,format:'clip',revision:11,steps:[{id:'01-autoclip',state:'pending',agent:'Muse'},{id:'02-upload',state:'pending',agent:'Unassigned'}]};
 const p={...planFixture(run.name,null,0,11),workflow_version:9,source_review:'b'.repeat(64),source_head:'a'.repeat(40),manual_available:true};p.layers=p.layers.slice(0,2);for(const [i,id,agent] of [[0,'01-autoclip','Muse'],[1,'02-upload','Claude']])Object.assign(p.layers[i].assignments[0],{step_id:id,required_agent:agent,deps:i?['01-autoclip']:[],canonical_agent:i?null:'Muse',eligible_agents:[{agent_id:agent,availability:'verified',capability_status:'verified',selectable:true}]});
 muse.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[run]}});muse.setAssignment({status:200,json:p});await muse.open('refresh');await muse.open('nav-assignments');await flush();
 const area=muse.nodes['workspace-content'];assert.equal(assignmentAgent(area),'Muse');assert(find(assignmentRow(area),e=>e.tagName==='img'&&e.getAttribute('src')==='/agent-icons/muse.png'));
 const picker=openAssignmentEditor(area);assert.equal(picker.value,'Muse');picker.onchange();assert(find(area,x=>x.tagName==='button'&&x.textContent==='Commit').disabled);
}
console.log('PASS: current Clip Muse fixed role and canonical no-op');


// Every supported native format stays selectable only as an actual run.
for(const [formatId,version,format,route,ids] of [
 ['short-v7',7,'short',null,['01-reference','02-voiceover','03-production','04-upload']],
 ['video-v8-topic',8,'video','topic',['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload']],
 ['video-v8-reference',8,'video','reference',['01-reference','02-voiceover','03-production','04-upload']],
 ['clip-v9',9,'clip',null,['01-autoclip','02-upload']]
]){
 const harness=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const real={name:'real-'+formatId,version,format,route,revision:11,steps:ids.map(id=>({id,state:'pending',agent:'Unassigned'}))};
 harness.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[real,{...real,name:'draft-current-'+formatId}]}});
 await harness.open('refresh');await harness.open('nav-assignments');await flush();
 const area=harness.nodes['workspace-content'],picker=find(area,e=>e.tagName==='select'&&e.getAttribute('aria-label')==='Assignment run');
 assert.deepEqual(picker.children.map(o=>o.value),['',real.name]);assert.doesNotMatch(area.textContent,/Create draft|private draft/i);
 const n=harness.requests.length;picker.value='draft-current-'+formatId;await picker.onchange();assert.equal(harness.requests.length,n);
}
console.log('PASS: all native workflow Assignments dropdowns contain real runs only');
// Actual Portal Runs rendering: a verified current lifecycle projection can
// fill the native header's missing creator, with no second creator row.
{
 const ui=makeHarness(login,'/login',{emailCode:true});await flush();
 const instance='e'.repeat(32),avatar='/api/run-creator/video/first_project/'+instance+'/avatar?v=3';
 const row={pipeline:'video',run:'first_project',revision:6,creation_instance:instance,creator:{id:'a'.repeat(64),label:'Verified creator identity',creation_instance:instance,kind:'portal',username:'subhajit',avatar_url:avatar,profile_revision:4},can_delete:true};
 const workspace={status:'approved',access:'full',email:'fixture@example.test',runFreshness:{source_head:'a'.repeat(40)},runs:[{name:'first_project',format:'short',revision:6,steps:[]}]};
 const plan={available:true,source_head:'a'.repeat(40),runs:[row]};
 ui.setLifecycle({status:200,json:plan});ui.setWorkspace({status:200,json:workspace});
 await ui.open('refresh');await ui.open('nav-runs');await flush();
 const area=ui.nodes['workspace-content'],walk=(node,fn)=>[...(fn(node)?[node]:[]),...node.children.filter(x=>typeof x==='object').flatMap(x=>walk(x,fn))];
 assert.equal(walk(area,n=>n.className==='creator-name').length,1);
 assert(area.textContent.includes('Created by subhajit'));assert(!area.textContent.includes('Creator account:'));assert(!area.textContent.includes('Verified creator identity'));
 assert.equal(walk(area,n=>n.className==='creator-avatar-image')[0].dataset.creatorSrc,avatar);
 assert(walk(area,n=>n.tagName==='button'&&n.textContent==='Delete run').length===1);
 ui.setLifecycle({status:200,json:{...plan,available:false,runs:[{...row,creation_instance:undefined,can_delete:false}]}});
 ui.setWorkspace({status:200,json:{...workspace,access:'read_only'}});await ui.open('refresh');await ui.open('nav-runs');await flush();
 assert(area.textContent.includes('Created by subhajit'));assert.equal(walk(area,n=>n.className==='creator-avatar-image')[0].dataset.creatorSrc,avatar,'read-only receives verified avatar without owner-only root marker');
 ui.setLifecycle({status:200,json:{...plan,available:false,runs:[{...row,creation_instance:undefined,can_delete:false,creator:{...row.creator,avatar_url:null}}]}});
 ui.setWorkspace({status:200,json:{...workspace,access:'read_only'}});await ui.open('refresh');await ui.open('nav-runs');await flush();
 assert(area.textContent.includes('Created by subhajit'));assert.equal(walk(area,n=>n.className==='creator-avatar-image').length,0);assert.equal(walk(area,n=>n.tagName==='button'&&n.textContent==='Delete run').length,0);
 ui.setLifecycle({status:200,json:{...plan,source_head:'b'.repeat(40)}});ui.setWorkspace({status:200,json:workspace});await ui.open('refresh');await ui.open('nav-runs');await flush();
 assert(area.textContent.includes('Created by Unknown'));assert(!area.textContent.includes('subhajit'),'same run/revision at different source head cannot use stale creator');
 ui.setLifecycle({status:200,json:{...plan,runs:[{...row,revision:5}]}});ui.setWorkspace({status:200,json:workspace});await ui.open('refresh');await ui.open('nav-runs');await flush();
 assert(area.textContent.includes('Created by Unknown'));assert(!area.textContent.includes('subhajit'));
 ui.setWorkspace({status:200,json:{...workspace,access:'none'}});await ui.open('refresh');await flush();assert(!area.textContent.includes('Created by'));assert.equal(walk(area,n=>n.className==='creator-avatar-image').length,0);
 console.log('PASS actual native Portal run cards: one verified creator header, exact profile avatar, silhouette without photo, revision/role fencing and creator-only management retained.');
}

// Current real Short can use all supported agents while keeping its graph and independence warning.
{
 const custom=makeHarness(login,'/login',{emailCode:true,oauthProviders:[]});await flush();
 const real={name:'custom-agents',version:7,format:'short',revision:11,steps:['01-reference','02-voiceover','03-production','04-upload'].map(id=>({id,state:'pending',agent:'Unassigned'}))};
 const plan={...planFixture(real.name,null,0,11),source_review:'b'.repeat(64),source_head:'a'.repeat(40),manual_available:true};
 const names=['Gemini','ChatGPT','Claude','Muse'];for(const l of plan.layers)for(const a of l.assignments)a.eligible_agents=names.map(agent_id=>({agent_id,availability:'verified',capability_status:'verified',selectable:true}));
 custom.setWorkspace({status:200,json:{status:'approved',access:'full',email:'fixture@example.test',runs:[real]}});custom.setAssignment({status:200,json:plan});await custom.open('refresh');await custom.open('nav-assignments');await flush();
 const area=custom.nodes['workspace-content'],voice=openAssignmentEditor(area,'research');
 assert.deepEqual(voice.children.filter(o=>o.value&&!o.disabled).map(o=>o.value),names);assert.match(area.textContent,/Recommended: Gemini/);
 voice.value='Muse';voice.onchange();const review=openAssignmentEditor(area,'production');review.value='Muse';review.onchange();
 assert.match(area.textContent,/Independent voice review requires a different reviewer/);assert(!find(area,e=>e.tagName==='button'&&e.textContent==='Commit').disabled);
 review.value='Claude';review.onchange();assert.doesNotMatch(area.textContent,/Independent voice review requires a different reviewer/);
 assert(!custom.requests.some(([p,o])=>o.method==='POST'&&p.startsWith('/api/assignment')));
}
console.log('PASS: Portal real run four-agent selection and advisory independence warning');
