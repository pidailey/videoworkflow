import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
// Real Chromium, network routed completely to synthetic fixtures. No provider or production account calls.
const executablePath=process.env.PORTAL_MONITOR_CHROMIUM;
if(!executablePath){console.log('Set PORTAL_MONITOR_CHROMIUM to run the API Monitor browser fixture.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright');
const {page:html,client,css,brandPng}=await import('../worker/page.js');
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:1,reducedMotion:'reduce'}),requests=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{let hidden=false;Object.defineProperty(document,'visibilityState',{get:()=>hidden?'hidden':'visible'});window.fixtureHidden=value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'))}});
  await page.route('**/*',async route=>{const url=new URL(route.request().url()),p=url.pathname;const fulfill=(body,contentType='application/json')=>route.fulfill({status:200,contentType,body:Buffer.isBuffer(body)||typeof body==='string'?body:JSON.stringify(body)});if(url.origin!=='http://fixture.invalid'){errors.push('unexpected external request');return route.abort()}if(p==='/')return fulfill(html,'text/html');if(p==='/app.js')return fulfill(client,'application/javascript');if(p==='/style.css')return fulfill(css,'text/css');if(p.endsWith('.png'))return fulfill(Buffer.from(brandPng,'base64'),'image/png');requests.push([route.request().method(),p]);if(p==='/api/workspace')return fulfill({status:'approved',access:'full',email:'fixture@example.invalid',can_admin_users:true,runs:[]});if(p==='/api/profile')return fulfill({username:'Fixture',hasAvatar:false});if(p==='/api/api-monitor')return fulfill({status:'ok',checkedAt:'2026-12-29T19:00:00Z',workers:{today:{requests:42,errors:0,subrequests:5}},composioUsage:{accounts:[]}});return fulfill({status:'pending'})});
  const reads=()=>requests.filter(([method,p])=>method==='GET'&&p==='/api/api-monitor').length;
  await page.goto('http://fixture.invalid/');await page.locator('#workspace').waitFor({state:'visible'});
  await page.locator('#nav-api-monitor').evaluate(el=>el.click());const cards=page.locator('#portal-api-monitor details[data-api-provider]');await cards.first().waitFor({state:'visible'});assert.equal(await cards.count(),21);assert.equal(await cards.filter({has:page.locator('summary')}).count(),21);assert.equal(await cards.locator('summary img[src^="data:image/png;base64,"]').count(),21);assert.equal(await page.locator('#portal-api-monitor details[open]').count(),0);await page.waitForTimeout(300);assert.equal(reads(),0);
  const cloud=page.locator('details[data-api-provider="cloudflare"]');await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/api-monitor')),cloud.locator('summary').click()]);await page.waitForFunction(()=>document.querySelector('details[data-api-provider="cloudflare"]')?.open);assert.equal(reads(),1,'one expanded visible saved read');
  await page.waitForTimeout(300);assert.equal(await cloud.getAttribute('open'),'');const destination=cloud.locator('a[href="https://dash.cloudflare.com/"]');assert.equal(await destination.count(),1);assert.equal(await destination.getAttribute('target'),'_blank');
  await cloud.locator('summary').click();await page.waitForTimeout(250);assert.equal(await page.locator('#portal-api-monitor details[open]').count(),0);assert.equal(reads(),1);
  await page.evaluate(()=>window.fixtureHidden(true));await cloud.locator('summary').evaluate(el=>el.click());await page.waitForTimeout(250);assert.equal(reads(),1,'hidden monitor never reads');await page.evaluate(()=>window.fixtureHidden(false));await page.waitForTimeout(250);assert.equal(reads(),1,'warm cache prevents redundant reopen request');
  await page.locator('#nav-account').evaluate(el=>el.click());await page.waitForTimeout(250);assert.equal(reads(),1);assert.deepEqual(errors,[]);assert(!requests.some(([method])=>method!=='GET'),'no provider or mutation request');await page.close();
 }
 console.log('PASS actual Chromium 1280/390: collapsed provider directory, one expanded saved GET, retained disclosure, safe dashboard link, hidden and unrelated route zero reads');
}finally{await browser.close()}
