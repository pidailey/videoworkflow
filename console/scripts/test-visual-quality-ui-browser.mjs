// Browser-only fixture. Synthetic API replies, no real writes, no provider access.
import assert from 'node:assert/strict';
import {page as portalPage,client as portalClient,css as portalPageCss} from '../../portal/worker/page.js';
import {page as consolePage} from '../worker/studio-page.js';
import {client as consoleClient,lockClient} from '../worker/studio-client.js';
import {css as consoleCss} from '../worker/studio-style.js';

import {createRequire} from 'node:module';
import {createRunLifecycleDialog,runLifecycleCss} from '../worker/run-lifecycle-ui.js';
import {createVisualQualityUI,visualQualityCss} from '../worker/visual-quality-ui.js';
import {createVisualQualityUI as portalVisual,visualQualityCss as portalCss} from '../../portal/worker/visual-quality-ui.js';
assert.equal(createVisualQualityUI.toString(),portalVisual.toString());
assert.equal(visualQualityCss,portalCss);
const binary=process.env.VISUAL_QUALITY_CHROMIUM;
if(!binary){console.log('PASS mirrored visual quality UI; set VISUAL_QUALITY_CHROMIUM for actual browser fixture.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{for(const width of [1280,390,320]){
 const page=await browser.newPage({viewport:{width,height:820}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<style>*{box-sizing:border-box}body{margin:8px;background:#000;color:#eee;font:14px sans-serif}button{max-width:100%;color:#eee;background:#111;border:1px solid #555;padding:8px}'+runLifecycleCss+visualQualityCss+'</style><div id="quality"></div><button id="create">Create run</button>');
 await page.evaluate(({visual,lifecycle})=>{
  const createVisual=eval('('+visual+')'),createLifecycle=eval('('+lifecycle+')');
  let scope='owner',write=true,read=true,active=true,stylePosts=0,held=null;
  const calls=[],head='a'.repeat(40),styleId='1'.repeat(32),newStyleId='2'.repeat(32),instance='3'.repeat(32);
  const existing={style_id:styleId,name:'Rea Video',style_sha256:'a'.repeat(64),createdAt:'2026-12-30T00:00:00Z'},saved={...existing,style_id:newStyleId,name:'New style'};
  const rows=[{pipeline:'video',run:'reference',revision:7,creation_instance:instance,visual_style_eligible:true,can_delete:false},{pipeline:'video',run:'foreign',revision:7,visual_style_eligible:true,can_delete:false},{pipeline:'video',run:'stale',revision:8,creation_instance:instance,visual_style_eligible:true,can_delete:false}];
  const plan={available:true,source_head:head,runs:rows},runs=[{run:'reference',revision:7},{run:'foreign',revision:7},{run:'stale',revision:7}];
  const response=(j,status=200)=>({ok:status>=200&&status<300,status,json:async()=>j});
  async function fetch(path,o){const method=o.method||'GET',body=o.body?JSON.parse(o.body):null;calls.push({path,method,body});
   if(path==='/api/visual-quality'&&method==='GET'){if(held)await new Promise(r=>held=r);return response({available:true,styles:stylePosts>1?[existing,saved]:[existing]})}
   if(path==='/api/visual-quality'&&method==='POST'){stylePosts++;return stylePosts===1?response({pending:true,retry_after_seconds:1},202):response(saved)}
   if(path==='/api/run-lifecycle'&&method==='GET')return response(plan);
   if(path==='/api/run-lifecycle'&&method==='POST')return response({action:'create',pipeline:'video',run:body.run,source_head:'b'.repeat(40),publication:'committed',execution_authorized:false,revision:1});
   throw Error('Unexpected fixture route');
  }
  const visualUI=createVisual({document,identity:()=>scope,readable:()=>read,writable:()=>write,active:()=>active,runs:()=>runs,fetch});
  const lifecycleUI=createLifecycle({document,scope:()=>scope,canRead:()=>read,canWrite:()=>write,fetch,visualQualityChoice:()=>visualUI.selected()});
  const mount=()=>visualUI.mount(document.getElementById('quality'),{visual_quality:{mode:'effort',level:'medium'}});
  mount();lifecycleUI.sync();document.getElementById('create').onclick=()=>lifecycleUI.open({pipeline:'video',action:'create'});
  window.fixture={calls,styleId,newStyleId,choice:()=>visualUI.selected(),readOnly(){scope='viewer';write=false;mount()},newOwner(){scope='new-owner';write=true;mount()},navAway(){active=false;visualUI.sync()},refresh(){mount()}};
 },{visual:createVisualQualityUI.toString(),lifecycle:createRunLifecycleDialog.toString()});
 const quality=page.locator('#quality');
 await quality.getByLabel('Saved Rea Video style').locator('option',{hasText:'Rea Video'}).waitFor({state:'attached'});
 assert.match(await quality.innerText(),/Effort: Medium/);
 assert.equal(await quality.getByLabel('Analysed reference run').locator('option').count(),2);
 await quality.getByRole('button',{name:'High'}).click();
 assert.deepEqual(await page.evaluate(()=>fixture.choice()),{mode:'effort',level:'high'});
 await page.locator('#create').click();const dialog=page.locator('dialog');
 await dialog.getByLabel('Visual Quality').waitFor();
 assert.equal(await dialog.getByLabel('Visual Quality').inputValue(),'high');await dialog.getByRole('button',{name:'Cancel'}).click();
 await quality.getByLabel('Saved Rea Video style').selectOption('1'.repeat(32));
 assert.deepEqual(await page.evaluate(()=>fixture.choice()),{mode:'saved_style',style_id:'1'.repeat(32)});
 await page.locator('#create').click();await dialog.getByLabel('Saved Rea Video style').locator('option',{hasText:'Rea Video'}).waitFor({state:'attached'});
 assert.equal(await dialog.getByLabel('Saved Rea Video style').inputValue(),'1'.repeat(32));
 await dialog.getByLabel('Run ID').fill('quality-run');await dialog.getByLabel('Topic').fill('Synthetic quality test');await dialog.getByRole('checkbox').check();await dialog.getByLabel('Type the exact confirmation').fill('Create video/quality-run');await dialog.getByRole('button',{name:'Create run'}).click();
 await page.waitForFunction(()=>fixture.calls.some(c=>c.path==='/api/run-lifecycle'&&c.method==='POST'));
 assert.deepEqual((await page.evaluate(()=>fixture.calls.find(c=>c.path==='/api/run-lifecycle'&&c.method==='POST'))).body.visual_quality,{mode:'saved_style',style_id:'1'.repeat(32)});
 // Close only after publication receipt; navigate back to selector.
 const close=dialog.getByRole('button',{name:'Close'});if(await close.count())await close.click();else await page.keyboard.press('Escape');
 await quality.getByLabel('Analysed reference run').selectOption('reference');await quality.getByLabel('Style name').fill('New style');
 await quality.getByRole('checkbox').check();await quality.getByRole('button',{name:'Save style'}).click();await quality.getByText('Style saved.',{exact:true}).waitFor();
 const posts=await page.evaluate(()=>fixture.calls.filter(c=>c.path==='/api/visual-quality'&&c.method==='POST'));
 assert.equal(posts.length,2);assert.deepEqual(posts[0],posts[1]);assert.equal(posts[0].body.expected_revision,7);
 assert.deepEqual(await page.evaluate(()=>fixture.choice()),{mode:'saved_style',style_id:'2'.repeat(32)});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector('#quality').scrollWidth<=document.querySelector('#quality').clientWidth+1));
 await page.evaluate(()=>fixture.readOnly());assert.equal(await quality.getByLabel('Saved Rea Video style').count(),0);assert.equal(await page.evaluate(()=>fixture.choice()),null);
 assert.deepEqual(errors,[]);
 console.log('PASS '+width+'px Visual Quality: exact owned reference only, Effort/verified style preselection, create payload, idempotent save continuation, read-only fencing and responsive geometry.');
 await page.close();
}

 // Actual served pages: keep integration/nav geometry separate from component
 // behavior, sharing the same Chromium process.
const origin='https://fixture.invalid',run={run:'fixture-reference',revision:7,format:'short',version:7,visual_quality:{mode:'effort',level:'medium'},visual_style_eligible:true},style={style_id:'1'.repeat(32),style_sha256:'a'.repeat(64),name:'Rea Video',createdAt:'2026-12-30T00:00:00Z'},profile='fixture-profile';
for(const width of [1280,390,320])for(const surface of ['portal','console']){
 const context=await browser.newContext({viewport:{width,height:840},reducedMotion:'reduce'}),page=await context.newPage(),errors=[],calls=[];page.on('pageerror',e=>errors.push(e.message));
 const console=surface==='console';
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  const path=u.pathname,method=route.request().method();
  if(path==='/'||path==='/login')return route.fulfill({contentType:'text/html',body:console?consolePage:portalPage});
  if(path==='/app.js')return route.fulfill({contentType:'application/javascript',body:console?consoleClient+lockClient:portalClient});
  if(path==='/style.css')return route.fulfill({contentType:'text/css',body:console?consoleCss:portalPageCss});
  if(path.startsWith('/api/'))calls.push({path,method});
  if(path==='/api/workspace')return route.fulfill({json:{status:'approved',access:'full',email:'fixture@example.test',runs:[{...run,name:run.run,steps:[]}]}});
  if(path==='/api/dashboard')return route.fulfill({json:{account:profile,actorProfile:profile,role:'full',access:'drive',profiles:[{id:profile,label:'Fixture'}],workspace:{runs:[{...run,view:{steps:[]},steps:{}}],syncedAt:new Date().toISOString()},events:[]}});
  if(path==='/api/session'||path==='/api/profile')return route.fulfill({json:{}});
  if(path==='/api/run-lifecycle')return route.fulfill({json:{available:true,source_head:'a'.repeat(40),runs:[{pipeline:'video',run:run.run,revision:7,creation_instance:'3'.repeat(32),visual_style_eligible:true,can_delete:false}]}});
  if(path==='/api/visual-quality')return route.fulfill({json:{available:true,styles:[style]}});
  if(path==='/api/readiness')return route.fulfill({json:{emailCode:true}});
  if(path==='/api/native-sync')return route.fulfill({json:{sources:[]}});
  if(path==='/api/resources')return route.fulfill({json:{status:'pending'}});
  if(path==='/api/pipelines')return route.fulfill({json:{source_head:'a'.repeat(40),catalog:{pipelines:[]},runs:[]}});
  return route.fulfill({status:404,body:''});
 });
 await page.goto(origin+(console?'/?app=pidailey&view=qa':'/login'));
 if(!console){
  await page.locator('[data-workflow="video"].workflow-start-row').click();if(width<=760)await page.locator('#menu').click();
  await page.locator('#video-pipeline-extra [data-pipeline-tab="quality"]').click();
  assert.equal(await page.locator('#video-pipeline-extra [data-pipeline-tab="review"]').count(),0);
 }else{
  await page.locator('#visual-quality-host').waitFor();
  assert.equal(await page.locator('[data-tab="qa"],[data-tab="review"]').count(),0);assert(page.url().includes('visual-quality'));
  assert.match(await page.locator('#body').innerText(),/Independent quality review/);
 }
 const quality=page.locator(console?'#visual-quality-host':'.video-supplement .visual-quality').first();
 await quality.getByLabel('Saved Rea Video style').locator('option',{hasText:'Rea Video'}).waitFor({state:'attached'});
 assert.match(await quality.innerText(),/Effort: Medium/);await quality.getByRole('button',{name:/^Low Focused/}).click();
 assert.equal(await quality.getByRole('button',{name:/^Low Focused/}).getAttribute('aria-pressed'),'true');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert(!calls.some(c=>c.method!=='GET'));assert.deepEqual(errors,[]);
 globalThis.console.log('PASS '+surface+' '+width+'px full page navigation, exact old route alias, visible verified style selector, no overflow, no writes.');
 await context.close();
}
}finally{await browser.close()}
