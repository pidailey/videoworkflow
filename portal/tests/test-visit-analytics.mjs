import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import portal from '../worker/index.js';
import consoleWorker from '../../console/worker/index.js';
import studio from '../../console/worker/studio.js';

const prefix='https://subhajit.goatcounter.com/count';
const sites={workflow:'https://workflow.pidailey.workers.dev',console:'https://console.pidailey.workers.dev'};
const titles={workflow:'Pidailey Workflow',console:'Pidailey Console'};
const expected=site=>prefix+'?p='+encodeURIComponent('/'+site)+'&t='+encodeURIComponent(titles[site]);
const opts={method:'GET',mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'follow',cache:'no-store',keepalive:true};
const asset='/visit-analytics.js';
const tag='<script src="'+asset+'" defer></script>';
const contexts={
 workflow:(req)=>portal.fetch(req,{WORKFLOW_ORIGIN:new URL(req.url).origin}),
 console:(req)=>consoleWorker.fetch(req,{})
};
const htmlRoutes={workflow:['/','/login'],console:['/','/unlock','/stats']};
const request=(site,route,headers={},fixture=false)=>contexts[site](new Request((fixture?'https://'+site+'.example.test':sites[site])+route,{headers}));
assert.equal(readFileSync(new URL('../worker/visit-analytics.js',import.meta.url),'utf8'),readFileSync(new URL('../../console/worker/visit-analytics.js',import.meta.url),'utf8'));
function assertHtml(res,html,enabled){
 assert.equal(res.status,200);
 const policy=res.headers.get('content-security-policy');
 assert.match(policy,/script-src 'self';/);
 assert.equal((html.match(/visit-analytics\.js/g)||[]).length,enabled?1:0);
 assert.equal(html.includes(tag),enabled);
 assert.equal(policy.includes("connect-src 'self' "+prefix+";"),enabled);
 assert(!html.includes('gc.zgo.at')&&!html.includes(prefix),'no external executable tag or pixels in HTML');
 if(enabled)assert.equal(res.headers.get('referrer-policy'),'no-referrer');
}
for(const site of Object.keys(sites)){
 for(const route of htmlRoutes[site]){
  const res=await request(site,route);assertHtml(res,await res.text(),true);
  for(const headers of [{'DNT':'1'},{'Sec-GPC':'1'}]){const r=await request(site,route,headers);assertHtml(r,await r.text(),false)}
  const fixture=await request(site,route,{},true);assertHtml(fixture,await fixture.text(),false);
 }
 const scriptRes=await request(site,asset);assert.equal(scriptRes.status,200);assert.equal(scriptRes.headers.get('cache-control'),'no-store');const code=await scriptRes.text();
 assert.equal((await request(site,asset+'?private=synthetic')).status,404);assert.equal((await request(site,asset,{},true)).status,404);
 assert(!/location\.(?:pathname|href|search|hash)|document\.(?:title|referrer)|localStorage|sessionStorage|document\.cookie/.test(code));
 function simulate({fixture=false,bot=false,dnt=null,gpc=false,hidden=false,prerender=false,frame=false,fail=false}={}){
  const calls=[],events=new Map(),document={hidden,prerendering:prerender,addEventListener:(k,v)=>events.set(k,v),removeEventListener:k=>events.delete(k)};
  const c=vm.createContext({location:{origin:fixture?'https://'+site+'.example.test':sites[site],href:sites[site]+'/private-secret?synthetic=not-transmitted#sensitive'},navigator:{webdriver:bot,doNotTrack:dnt,globalPrivacyControl:gpc},document,fetch:(...args)=>{calls.push(JSON.parse(JSON.stringify(args)));return fail?Promise.reject(Error('simulated ad blocker')):Promise.resolve({type:'opaque'})}});
  c.window=c;c.top=frame?{}:c;
  vm.runInContext(code,c);return {calls,events,document,c,run:()=>vm.runInContext(code,c)};
 }
 const normal=simulate();assert.deepEqual(normal.calls,[[expected(site),opts]]);normal.run();assert.equal(normal.calls.length,1,'one visit per document even if script executes twice');
 for(const input of [{fixture:true},{bot:true},{dnt:'1'},{dnt:'yes'},{gpc:true},{frame:true}])assert.deepEqual(simulate(input).calls,[],JSON.stringify(input));
 for(const input of [{hidden:true},{prerender:true}]){const t=simulate(input);assert.equal(t.calls.length,0);t.document.hidden=false;t.document.prerendering=false;t.events.get('visibilitychange')();assert.deepEqual(t.calls,[[expected(site),opts]]);assert.equal(t.events.size,0);t.run();assert.equal(t.calls.length,1)}
 const blocked=simulate({fail:true});assert.deepEqual(blocked.calls,[[expected(site),opts]]);await Promise.resolve();
}
// Actual authenticated Console shell, not the lock markup. It shares the same
// path and CSP allowance. No actor data is fetched to render the shell.
for(const host of [sites.console,'https://console.example.test']){
 const res=await studio.fetch(new Request(host+'/',{headers:{'oai-authenticated-user-id':'synthetic-fixture'}}),{});assertHtml(res,await res.text(),host===sites.console);
}
const privacy=await request('console','/discord-privacy.html');assert(!((await privacy.text()).includes(asset)));
const api=await request('workflow','/api/readiness');assert(!((await api.text()).includes(asset)));
console.log('PASS exact-host HTML and first-party analytics asset scope, fixed anonymous browser request, opt-out, bot/frame/prerender, dedupe, no credentials or referrer, no API/fixture tracking.');

const executablePath=process.env.VISIT_CHROMIUM;
if(!executablePath){console.log('Set VISIT_CHROMIUM for intercepted actual-browser checks.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 for(const site of Object.keys(sites))for(const test of ['normal','privacy','bot','fixture']){
  const p=await browser.newPage({viewport:{width:390,height:844}}),counts=[],unknown=[];
  const host=test==='fixture'?'https://'+site+'.example.test':sites[site];
  await p.addInitScript(({test})=>{
   Object.defineProperty(navigator,'webdriver',{get:()=>test==='bot'});
   Object.defineProperty(navigator,'doNotTrack',{get:()=>test==='privacy'?'1':null});
   Object.defineProperty(navigator,'globalPrivacyControl',{get:()=>test==='privacy'});
   // Deliberate private dummy data must never enter the captured count URL.
   Object.defineProperty(document,'referrer',{get:()=> 'https://private.invalid/synthetic?secret=dummy'});
  },{test});
  await p.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin===new URL(prefix).origin){counts.push({url:u.href,headers:await route.request().allHeaders(),method:route.request().method(),post:route.request().postData()});return route.fulfill({status:200,contentType:'image/gif',body:Buffer.from('R0lGODlhAQABAAAAACw=','base64')})}
   if(u.origin!==host){unknown.push(u.href);return route.abort()}
   if(u.pathname==='/'||u.pathname===asset){
    const res=await contexts[site](new Request(u.href,{headers:await route.request().allHeaders()}));
    return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()})
   }
   // Stub unrelated first-party assets. No production site or API is reached.
   return route.fulfill({status:200,body:''})
  });
  await p.goto(host+'/#synthetic-private-fragment');await p.waitForLoadState('networkidle');
  if(test==='normal'){assert.equal(counts.length,1);assert.equal(counts[0].url,expected(site));assert.equal(counts[0].method,'GET');assert.equal(counts[0].post,null);assert(!counts[0].headers.referer&&!counts[0].headers.cookie&&!counts[0].headers.authorization);
   // Duplicate loading is harmless, and a changed UI hash/title stays private.
   await p.evaluate(src=>{document.title='SYNTHETIC_PRIVATE_TITLE';location.hash='synthetic-other';const el=document.createElement('script');el.src=src;document.head.append(el)},asset);await p.waitForLoadState('networkidle');assert.equal(counts.length,1);
  }else assert.deepEqual(counts,[],site+'/'+test);
  assert.deepEqual(unknown,[]);await p.close();
 }
 console.log('PASS intercepted Chromium production-origin visits on both sites, no third-party referrer/cookie/auth, one request, opt-out/bot/fixture suppressed. Zero real analytics requests.');
}finally{await browser.close()}
