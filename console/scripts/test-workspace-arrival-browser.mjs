// Actual Console startup transition, entirely intercepted synthetic responses.
// CONSOLE_ARRIVAL_CHROMIUM=/path/to/chromium node scripts/test-workspace-arrival-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {client,lockClient} from '../worker/studio-client.js';
import {page as studioPage} from '../worker/studio-page.js';
import {agentIcon} from '../worker/agent-icons.js';
const binary=process.env.CONSOLE_ARRIVAL_CHROMIUM;
if(!binary){console.log('Set CONSOLE_ARRIVAL_CHROMIUM to run actual workspace arrival fixture.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const origin='https://fixture.invalid',profile='googledrive_synthetic_owner';
try{
 for(const [width,reduced] of [[1280,false],[390,false],[320,true]]){
  const context=await browser.newContext({viewport:{width,height:840},serviceWorkers:'block',reducedMotion:reduced?'reduce':'no-preference',isMobile:width<760,hasTouch:width<760});
  await context.addInitScript(()=>{window.arrivalMotions=[];const animate=Element.prototype.animate;Element.prototype.animate=function(frames,options){if(this.id==='body')window.arrivalMotions.push({connecting:!!this.querySelector('[data-console-connecting]'),frames,options});return animate.call(this,frames,options)}});
  let release=null,hold=true,seq=0;const traffic=[],errors=[];
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==origin){traffic.push(u.href);return route.abort()}
   const path=u.pathname;if(path==='/')return route.fulfill({contentType:'text/html',body:studioPage});
   if(path==='/app.js')return route.fulfill({contentType:'application/javascript',body:client+lockClient});
   const icon=agentIcon('GET',path);if(icon)return route.fulfill({contentType:'image/png',body:Buffer.from(await icon.arrayBuffer())});
   if(path==='/api/dashboard'){if(hold){hold=false;await new Promise(r=>{release=r})}return route.fulfill({json:{account:profile,actorProfile:profile,role:'full',access:'drive',profiles:[{id:profile,label:'Synthetic account '+(++seq)}],workspace:{runs:[],syncedAt:new Date().toISOString()},events:[]}})}
   if(path==='/api/pipelines')return route.fulfill({json:{source_head:'a'.repeat(40),catalog:{pipelines:[]},runs:[]}});
   if(path==='/api/native-sync')return route.fulfill({json:{sources:[]}});
   if(path==='/api/session')return route.fulfill({json:{}});
   return route.fulfill({status:404,body:''});
  });
  await page.goto(origin+'/?app=pidailey');
  await page.locator('[data-console-connecting]').waitFor();assert.equal(await page.locator('[data-console-connecting]').getAttribute('role'),'status');
  await page.waitForFunction(()=>document.querySelector('[data-console-connecting]')?.textContent.includes('Connecting to Pidailey Workflow'));
  assert.equal(await page.locator('#console-workflow-start-title').count(),0);
  for(let i=0;i<50&&!release;i++)await new Promise(r=>setTimeout(r,10));assert.equal(typeof release,'function');
  release();release=null;
  await page.locator('#console-workflow-start-title').waitFor();assert.equal(await page.locator('[data-console-connecting]').count(),0);
  assert.equal((await page.locator('#console-workflow-start-title').innerText()).toLowerCase(),'getting started');
  const first=await page.evaluate(()=>window.arrivalMotions);
  if(reduced)assert.equal(first.length,0);else assert(first.some(m=>!m.connecting&&m.frames[0].opacity===.2&&m.frames[1].opacity===1&&m.options.duration===280));
  await page.evaluate(()=>refresh());assert.equal(await page.locator('#console-workflow-start-title').count(),1);
  assert.deepEqual(await page.evaluate(()=>window.arrivalMotions),first,'ordinary refresh must not replay the loading transition');
  assert.deepEqual(traffic,[]);assert.deepEqual(errors,[]);console.log('PASS '+width+'px workspace arrival: verified connecting state, immediately rendered Getting started, '+(reduced?'no reduced-motion animation':'one fade/slide')+', no refresh replay or external calls.');
  await context.close();
 }
}finally{await browser.close()}
