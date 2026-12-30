// Actual Console lock and navigation browser fixture: no live auth or provider traffic.
// CONSOLE_CHROMIUM=/path/to/chromium node --import ./scripts/test-workers-runtime.mjs scripts/test-lock-motion-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import gate from '../worker/index.js';
import {page as studioPage} from '../worker/studio-page.js';
import {client} from '../worker/studio-client.js';
const executablePath=process.env.CONSOLE_CHROMIUM;
if(!executablePath){console.log('Set CONSOLE_CHROMIUM for browser checks');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const fixtureOrigin='https://fixture.invalid';
const get=path=>gate.fetch(new Request(fixtureOrigin+path,{headers:{'oai-authenticated-user-id':'build-only'}}),{});
const lock=(await get('/'));assert.equal(lock.status,200);
const markup=await lock.text(),script=await (await get('/key.js')).text();
const from=client.indexOf('let sectionMotion=null;'),to=client.indexOf('function updateSectionGroups()',from);
assert(from>=0&&to>from);
try{
 for(const width of [1280,390,320]){
  const page=await browser.newPage({viewport:{width,height:840}}),errors=[],posts=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/')return route.fulfill({contentType:'text/html',body:markup});
   if(path==='/key.js')return route.fulfill({contentType:'application/javascript',body:script});
   if(path==='/auth/drive-challenge'){posts.push(route.request().postDataJSON());return route.fulfill({json:{eligible:true,salt:'a'.repeat(64),scheme:'sha256-token-v2'}})}
   if(path==='/studio')return route.fulfill({contentType:'text/html',body:studioPage.replace(/<script[^>]*src="\/app\.js[^>]*><\/script>/g,'')});
   if(path.startsWith('/fonts/')){const r=await get(path);return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())})}
   if(path==='/icon.png')return route.fulfill({status:204,body:''});
   return route.fulfill({status:404,body:''});
  });
  await page.goto(fixtureOrigin);
  await page.locator('#drive-mode').waitFor({state:'visible'});
  await page.evaluate(async()=>{await document.fonts.load('600 18px "Google Sans"','Encryption Key');await document.fonts.ready});
  assert(await page.evaluate(()=>document.fonts.check('600 18px "Google Sans"','Encryption Key')&&[...document.fonts].some(f=>f.family==='Google Sans'&&f.status==='loaded')&&['body','h1','#key','#go'].every(q=>getComputedStyle(document.querySelector(q)).fontFamily.includes('Google Sans'))));
  const check=()=>page.evaluate(()=>{
   const main=document.querySelector('main'),heading=main.querySelector('h1'),go=document.querySelector('#go'),r=main.getBoundingClientRect(),button=go.getBoundingClientRect();
   return {align:getComputedStyle(main).textAlign,heading:getComputedStyle(heading).fontSize,accent:getComputedStyle(go).backgroundColor,masterMasked:document.querySelector('#key').type==='password',compact:button.height>=44&&button.width<r.width,overflow:document.documentElement.scrollWidth>innerWidth,contained:[...main.querySelectorAll('input:not([hidden]),button:not([hidden])')].filter(x=>x.getClientRects().length).every(x=>{const a=x.getBoundingClientRect();return a.left>=r.left-1&&a.right<=r.right+1})}
  });
  const metrics=await check();assert.equal(metrics.align,'left');assert(parseFloat(metrics.heading)>=22);assert.equal(metrics.accent,'rgb(255, 223, 67)');assert(metrics.masterMasked&&metrics.compact&&metrics.contained&&!metrics.overflow);
  // The same auth state transitions still run; animation direction is visual only.
  await page.locator('#drive-mode').click();await page.locator('#email').fill('synthetic@example.test');
  await page.locator('#go').click();await page.locator('#drive-picker').waitFor({state:'visible'});await page.waitForTimeout(320);
  assert.equal(await page.locator('#go').isDisabled(),true);assert.deepEqual(posts,[{email:'synthetic@example.test'}]);
  assert((await check()).contained);
  await page.locator('#drive-mode').click();await page.waitForTimeout(320);assert.equal(await page.locator('#key').isVisible(),true);
  await page.goto(fixtureOrigin+'/studio');
  await page.evaluate(async()=>{await document.fonts.load('400 16px "Google Sans"','Workflow');await document.fonts.ready});
  assert(await page.evaluate(()=>document.fonts.check('400 16px "Google Sans"','Workflow')&&[...document.fonts].some(f=>f.family==='Google Sans'&&f.status==='loaded')&&getComputedStyle(document.body).fontFamily.includes('Google Sans')));
  const nav=await page.evaluate(source=>{
   const home=document.getElementById('console-home'),shell=document.getElementById('workflow-shell');home.hidden=true;shell.hidden=false;
   const motion=eval('(()=>{const $=q=>document.querySelector(q);'+source+';return {animateSectionChange,sectionDirection}})()');
   const body=document.getElementById('body');
   motion.animateSectionChange(1);const forward=body.getAnimations()[0]?.effect.getKeyframes()[0].transform;
   motion.animateSectionChange(-1);const back=body.getAnimations()[0]?.effect.getKeyframes()[0].transform;
   const pending=body.getAnimations().length;return {forward,back,pending,overflow:document.documentElement.scrollWidth>innerWidth};
  },client.slice(from,to));
  assert.match(nav.forward,/translateX\((12|24)px\)/);assert.match(nav.back,/translateX\(-(12|24)px\)/);assert.equal(nav.pending,1);assert.equal(nav.overflow,false);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await page.evaluate(source=>{const motion=eval('(()=>{const $=q=>document.querySelector(q);'+source+';return animateSectionChange})()');const body=document.getElementById('body');for(const a of body.getAnimations())a.cancel();motion();return body.getAnimations().length},client.slice(from,to)),0);
  assert.deepEqual(errors,[]);await page.close();
  console.log('PASS '+width+'px Console lock layout, compact controls, local synthetic Drive flow, directional nav, reduced motion');
 }
}finally{await browser.close()}
