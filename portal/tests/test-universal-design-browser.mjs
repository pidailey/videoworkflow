import {createRequire} from 'node:module';
import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
// Optional actual Chromium fixture, same explicit binary convention as the
// auth/Console design fixtures. All API responses are synthetic in-browser;
// never connect to a deployed account, provider or external network.
const executablePath=process.env.PORTAL_UNIVERSAL_CHROMIUM;
if(!executablePath){console.log('Set PORTAL_UNIVERSAL_CHROMIUM to run the Portal universal design browser fixture.');process.exit(0)}
const screenshotDir=process.env.PORTAL_UNIVERSAL_SCREENSHOTS;
if(screenshotDir)fs.mkdirSync(screenshotDir,{recursive:true});
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const mod=await import('../worker/page.js');
const {agentIcon}=await import('../worker/agent-icons.js');
const {googleSansAsset}=await import('../worker/google-sans.js');
const catalog=JSON.parse(fs.readFileSync(new URL('../../pipelines/catalog.json',import.meta.url),'utf8')).pipelines;
assert.equal(catalog.length,15);
const commerce=catalog.find(d=>d.id==='e-commerce');assert.equal(commerce?.label,'E-commerce');assert(commerce.stages.some(s=>s.label==='Shopify store review'));
assert(!catalog.some(d=>['knowledge','business-intelligence','social-media','seo','localization','productivity','shopify'].includes(d.id)));

const head='c'.repeat(40),creator={kind:'portal',username:'fixture_creator_long_name',profile_revision:1,avatar_url:null},longRun='fixture_'+('abcdefghij'.repeat(8)),videoRun={name:'fixture-video',format:'short',version:7,revision:3,steps:[{id:'01-reference',state:'done',agent:'ChatGPT'},{id:'02-voiceover',state:'claimed',agent:'Gemini',deps:['01-reference']},{id:'03-production',state:'pending',agent:null,deps:['02-voiceover']},{id:'04-upload',state:'pending',agent:null,deps:['03-production']}]};
const runs=catalog.flatMap(def=>[{pipeline:def.id,run:'fixture-run-'+def.id,creator},{pipeline:def.id,run:longRun,creator:null}]);
const states=new Map(catalog.map(d=>[d.id,Object.fromEntries(d.stages.map((s,i)=>[s.id,{state:i===0?'pending':i===1?'claimed':i===2?'done':'pending',agent:i===0?'ChatGPT':i===1?'Gemini':i===2?'Muse':null,...(i===2?{report_sha256:'a'.repeat(64)}:{})}]))]));
const project=(def,run,view)=>{const s=def.stages,steps=states.get(def.id),base={pipeline:def.id,run,view,revision:7},sha='a'.repeat(64);let data={};
 if(view==='handoffs')data={edges:s.slice(1).map((x,i)=>({from:s[i].id,to:x.id,ready:i%2===0})),ready:[s[0].id],events:[{revision:7,action:'fixture',digest:'z'.repeat(170)}]};
 if(view==='recovery')data={blocked:[{step:s[0].id,reason:'Verify upstream content and dependency',dependencies:[s[1]?.id]}],releasable:[{step:s[1]?.id,agent:'Gemini'}]};
 if(view==='quality')data={gates:s.map(x=>({step:x.id,required:true,approved:false})),criteria:s.map(x=>({step:x.id,role:x.role,deliverable:x.deliverable})),reports:s[2]?[{step:s[2].id,sha256:sha}]:[]};
 if(view==='review')data={gates:s.map(x=>({step:x.id,required:true,approved:false})),events:[{revision:7,action:'fixture',payload:'z'.repeat(190)}]};
 if(view==='analytics')data={total:s.length,pending:1,claimed:1,done:1,assigned:2,approved:0,revision:7,events:{fixture:2}};
 return {...base,data};};
const png=Buffer.from(mod.brandPng,'base64');
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const singleWidth=Number(process.env.PORTAL_UNIVERSAL_WIDTH)||0;
const mode='final';
let total=0,findings=[],errors=[];
for(const width of singleWidth?[singleWidth]:[1280,390,320]){
 const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1,reducedMotion:'reduce',isMobile:width<761,hasTouch:width<761});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),p=url.pathname;if(url.origin!=='http://localhost:9876'){errors.push('unexpected external request');return route.abort();}const fulfill=(body,type='application/json')=>route.fulfill({status:200,contentType:type,body:typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body)});
  if(p==='/')return fulfill(mod.page,'text/html');
  if(p==='/app.js')return fulfill(mod.client,'application/javascript');
  if(p==='/style.css')return fulfill(mod.css,'text/css');
  if(p.startsWith('/fonts/')){const asset=googleSansAsset(new Request(url));if(asset)return fulfill(Buffer.from(await asset.arrayBuffer()),'font/woff2');}
  if(p.startsWith('/agent-icons/')){const asset=agentIcon('GET',p);if(asset)return fulfill(Buffer.from(await asset.arrayBuffer()),'image/png');}
  if(p.endsWith('.png'))return fulfill(png,'image/png');
  if(p==='/api/workspace')return fulfill({status:'approved',email:'fixture@example.invalid',access:'full',can_admin_users:true,runs:[videoRun],runFreshness:{verified:true}});
  if(p==='/api/profile')return fulfill({username:'fixture',hasAvatar:false});
  if(p==='/api/pipelines')return fulfill({catalog:{pipelines:catalog},runs,source_head:head});
  if(p==='/api/run-lifecycle')return fulfill({available:true,source_head:head,runs:runs.map(r=>({...r,revision:7,can_delete:true,creator:{id:'c'.repeat(64),label:'Fixture creator'}}))});
  if(p.startsWith('/api/pipelines/')){
   const [, , , id,run,view,step]=p.split('/');
   const def=catalog.find(d=>d.id===id),steps=states.get(id);
   if(view==='reports')return fulfill({pipeline:id,run,step,revision:7,sha256:'a'.repeat(64),report:'A verified report.\n'+('unbroken_digest_'.repeat(50))});
   if(view)return fulfill(project(def,run,view));
   return fulfill({state:{pipeline:id,run,objective:'Verified objective '+('word '.repeat(25)),revision:7,definition:def,steps,approvals:{}},source_head:head,creator});
  }
  if(p==='/api/run-creators')return fulfill({source_head:head,runs});
  if(p==='/api/resources')return fulfill({status:'ok',workers:{count:3,today:{requests:1200,errors:0},last24h:{requests:3400,errors:2,subrequests:2400,cpuP50Ms:2,cpuP99Ms:12}},d1:{count:3,storageBytes:13000000},cron:{count:2},checkedAt:'2026-12-29T00:00:00Z'});
  if(p==='/api/users')return fulfill({accounts:[{id:'a'.repeat(22),email:'fixture_long_email_address_abcdefghijabcdefghij@example.invalid',status:'approved',access:'full',revision:1},{id:'b'.repeat(22),email:'another_fixture@example.invalid',status:'approved',access:'none',awaiting_key:true,revision:2}],pendingCount:0,next:null});
  if(p.includes('assignment'))return fulfill({});
  return fulfill({});
 });
 await page.goto('http://localhost:9876/');
 await page.locator('#workspace').waitFor({state:'visible'});
 await page.evaluate(async()=>{await document.fonts.load('400 16px "Google Sans"','Workflow');await document.fonts.ready});
 assert(await page.evaluate(()=>[...document.fonts].some(f=>f.family==='Google Sans'&&f.status==='loaded')&&getComputedStyle(document.body).fontFamily.includes('Google Sans')));
 const glyph=await page.locator('.workflow-start-icon').evaluate(el=>({width:el.offsetWidth,height:el.offsetHeight,svg:el.firstElementChild.getBoundingClientRect().width}));
 assert.equal(glyph.width,34,'landing icon slot width unchanged');assert.equal(glyph.height,34,'landing icon slot height unchanged');const scale=width>760?.9:1;assert.equal(await page.locator('body').evaluate(el=>Number(getComputedStyle(el).zoom)),scale);assert(glyph.svg/scale<34&&glyph.svg/scale>28,'landing glyph slightly smaller');
 assert.equal(await page.locator('.intro').isVisible(),false,'intro cannot obscure authorized page');
 async function chooseFramework(id){await page.evaluate(id=>{document.getElementById('workflow-select-toggle').click();document.querySelector('#workflow-select-options [data-workflow="'+id+'"]').click()},id);await page.locator('#workflow-select-panel').waitFor({state:'hidden'});}
 async function chooseTab(tab,id){
  if(width<761){await page.evaluate(()=>document.getElementById('menu').click());}
  const selector=id==='video'&&tab==='runs'?'#nav-runs':id==='video'&&tab==='assignments'?'#nav-assignments':'#'+(id==='video'?'video-pipeline-extra':'universal-folders')+' [data-pipeline-tab="'+tab+'"]';
  await page.evaluate(sel=>{const el=document.querySelector(sel);if(!el)throw Error('Missing navigation '+sel);el.click()},selector);if(tab==='runs'&&id==='video')await page.locator('.card-runs').waitFor();
 }
 async function bounds(label){
  const f=await page.evaluate(()=>{const main=document.getElementById('workspace-main'),area=document.getElementById('workspace-content'),mr=main.getBoundingClientRect();const nodes=[...area.querySelectorAll('*')].filter(e=>e.getClientRects().length&&getComputedStyle(e).display!=='none');const outside=nodes.filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&(b.left<mr.left-1||b.right>mr.right+1)}).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,100),width:Math.round(e.getBoundingClientRect().width),text:(e.textContent||'').slice(0,35)}));const innerOverflow=nodes.filter(e=>e.clientWidth>4&&e.scrollWidth>e.clientWidth+2&&['visible','clip','hidden'].includes(getComputedStyle(e).overflowX)&&!['svg','path','circle','rect','img'].includes(e.localName)).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,100),scroll:e.scrollWidth,client:e.clientWidth,text:(e.textContent||'').slice(0,35)}));const overlap=[];for(const group of area.querySelectorAll('.universal-run-choice,.assignment-layout-row,.universal-actions,.universal-toolbar,.universal-metrics,.user-card-head,.range-filters')){const children=[...group.children].filter(e=>e.getClientRects().length&&!e.hidden&&getComputedStyle(e).position!=='absolute');for(let i=0;i<children.length;i++)for(let j=i+1;j<children.length;j++){const a=children[i].getBoundingClientRect(),b=children[j].getBoundingClientRect();if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>3&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>3)overlap.push({group:group.className,a:children[i].className,b:children[j].className})}}return {doc:document.documentElement.scrollWidth,win:innerWidth,main:Math.round(mr.width),outside:outside.slice(0,12),innerOverflow:innerOverflow.slice(0,12),overlap:overlap.slice(0,12)}});total++;if(f.doc>width+1||f.outside.length||f.innerOverflow.length||f.overlap.length)findings.push({width,label,...f});return f;
 }
 const selected=catalog;
 for(const def of selected){
  await chooseFramework(def.id);await page.getByRole('button',{name:'fixture-run-'+def.id,exact:true}).waitFor();await bounds(def.id+' empty selection');
  await page.getByRole('button',{name:longRun,exact:true}).evaluate(e=>e.click());await page.getByText(longRun+' · Revision 7',{exact:true}).waitFor();await bounds(def.id+' dashboard');if(def.id==='e-commerce'){assert.match(await page.locator('#workspace-content').textContent(),/Shopify store review/);assert.equal(await page.locator('#workflow-select-options [data-workflow="e-commerce"]').count(),1);assert.equal(await page.locator('#workflow-select-options [data-workflow="shopify"]').count(),0)}if(def.id==='builder'){assert.equal(await page.locator('.universal-panel button').filter({hasText:/^Refresh$/}).count(),0,'single global refresh');await page.locator('#refresh').evaluate(e=>e.click());await page.waitForFunction(()=>!document.querySelector('#workspace-content')?.textContent.includes('Syncing…'));await page.getByText(longRun+' · Revision 7',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:longRun,exact:true}).getAttribute('aria-pressed'),'true');await bounds('global Refresh retained selected run');}
  if(screenshotDir&&def.id==='builder')await page.screenshot({path:join(screenshotDir,'dashboard-'+width+'.png'),fullPage:true});
  for(const tab of ['handoffs','assignments','recovery','quality','review','analytics']){
   await chooseTab(tab,def.id);await page.waitForFunction(()=>!document.querySelector('#workspace-content')?.textContent.includes('Syncing…'));await bounds(def.id+' '+tab);
   if(screenshotDir&&def.id==='builder'&&tab==='assignments')await page.screenshot({path:join(screenshotDir,'assignments-'+width+'.png'),fullPage:true});
   if(tab==='quality'&&def.stages.length>=3){const report=page.getByRole('button',{name:'View verified report',exact:true}).first();if(await report.count()){await report.evaluate(e=>e.click());await page.locator('pre').waitFor();await bounds(def.id+' quality report');}}
  }
 }
 await chooseFramework('video');await page.locator('.card-runs').waitFor();await bounds('Video native Runs');
 const search=page.locator('.filter-bar .search input[aria-label="Search runs"]');
 await search.waitFor();
 const searchGap=await search.evaluate(el=>{const field=el.getBoundingClientRect(),icon=el.parentElement.querySelector('svg').getBoundingClientRect(),style=getComputedStyle(el);return field.left+(parseFloat(style.borderLeftWidth)+parseFloat(style.paddingLeft))*Number(getComputedStyle(document.body).zoom)-icon.right});
 assert(searchGap>=5*scale,'search icon has a separate text inset: '+searchGap);
 await search.fill('fixture-video');assert.equal(await search.inputValue(),'fixture-video');await search.fill('');
 await chooseTab('assignments','video');
 const labels=await page.locator('select[aria-label="Assignment run"] option').evaluateAll(els=>els.filter(e=>e.value.startsWith('draft-')).map(e=>e.textContent));
 assert.deepEqual(labels,[],'only real runs can appear in the assignment picker');
 // Animation only on user navigation; reduced motion remains animation free.
 assert.equal(await page.locator('#workspace-content').evaluate(el=>el.getAnimations().length),0);
 await page.emulateMedia({reducedMotion:'no-preference'});
 const forward=await page.evaluate(()=>{document.getElementById('nav-runs').click();return document.getElementById('workspace-content').getAnimations().map(a=>a.effect?.getKeyframes()?.[0]?.transform)});
 assert(forward.includes('translateX(14px)'),JSON.stringify(forward));
 const backward=await page.evaluate(()=>{document.getElementById('nav-overview').click();return document.getElementById('workspace-content').getAnimations().map(a=>a.effect?.getKeyframes()?.[0]?.transform)});
 assert(backward.includes('translateX(-14px)'),JSON.stringify(backward));
 await page.emulateMedia({reducedMotion:'reduce'});
 await chooseTab('runs','video');await bounds('Video native Runs after transition');if(screenshotDir)await page.screenshot({path:join(screenshotDir,'video-'+width+'.png'),fullPage:true});
 for(const tab of ['handoffs','recovery','quality','analytics']){await chooseTab(tab,'video');await bounds('Video '+tab);}assert.equal(await page.locator('#video-pipeline-extra [data-pipeline-tab="review"]').count(),0);
 if(width<761){for(const view of ['account','users','resources']){await page.evaluate(view=>{document.getElementById('menu').click();const e=document.querySelector('.nav-item[data-view='+view+']');if(!e)throw Error('Missing global view '+view);e.click()},view);if(view==='users')await page.getByText('fixture_long_email_address_abcdefghijabcdefghij@example.invalid',{exact:true}).waitFor();if(view==='resources')await page.getByText('D1 storage',{exact:true}).waitFor();await bounds('Global '+view);if(screenshotDir)await page.screenshot({path:join(screenshotDir,view+'-'+width+'.png'),fullPage:true});}}
 await page.close();
}
await browser.close();
console.log(JSON.stringify({mode,total,issues:findings.length,findings:findings.slice(0,50),pageErrors:errors},null,2));
assert.equal(errors.length,0,'unexpected browser errors');assert.equal(findings.length,0,'overflow/overlap detected');
