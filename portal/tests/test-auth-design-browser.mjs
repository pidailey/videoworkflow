import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
// Optional real-browser build fixture. Use the installed Chromium and
// Playwright only; a local HTTP listener serves synthetic auth responses and
// exact public Worker assets. No real account, email or provider is contacted.
const executablePath=process.env.PORTAL_AUTH_CHROMIUM;
if(!executablePath){console.log('Set PORTAL_AUTH_CHROMIUM for the actual Portal auth design browser fixture.');process.exit(0)}
const screenshotDir=process.env.PORTAL_AUTH_SCREENSHOTS;
if(screenshotDir)await mkdir(screenshotDir,{recursive:true});
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const {default:portal}=await import('../worker/index.js');
const key='A'.repeat(43),salt='ab'.repeat(32),nonce='R'.repeat(43),otpNonce='S'.repeat(43),proof=createHash('sha256').update('Pidailey Drive token v2:'+salt+String.fromCharCode(0)+key).digest('base64url');
let origin='',calls=[],authorized=false,errors=[],releaseResolve=null;
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,origin).pathname;let body;
  if(req.method==='POST'){const chunks=[];for await(const chunk of req)chunks.push(chunk);body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}
  const respond=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data))};
  if(path==='/api/readiness')return respond(200,{authToken:true});
  if(path==='/api/workspace')return authorized?respond(200,{status:'approved',access:'none',email:'fixture@example.test',runs:[]}):respond(401,{error:'Sign in required'});
  if(path==='/api/profile')return respond(200,{username:null,hasAvatar:false});
  if(path==='/api/auth/key/resolve'){calls.push('resolve');await new Promise(r=>{releaseResolve=r});assert.deepEqual(body,{key,filename:'auth.subhajitkey'});return respond(200,{ok:true,challenge:nonce,salt,scheme:'sha256-token-v2'})}
  if(path==='/api/auth/key/start'){calls.push('start');assert.deepEqual(body,{challenge:nonce,proof});return respond(202,{ok:true,challenge:otpNonce,email:'fixture@example.test',expiresIn:600})}
  if(path==='/api/auth/key/verify'){calls.push('verify');assert.equal(body.challenge,otpNonce);if(body.code!=='123456')return respond(400,{error:'The code is invalid or expired.'});authorized=true;return respond(200,{ok:true})}
  const response=await portal.fetch(new Request(origin+req.url),{WORKFLOW_ORIGIN:origin});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()))
 }catch(e){errors.push(e.message);res.writeHead(500);res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote']});
try{
 for(const [width,height,reduced] of [[1280,840,false],[390,844,false],[375,740,false],[320,568,true]]){
  calls=[];authorized=false;
  const context=await browser.newContext({viewport:{width,height},reducedMotion:reduced?'reduce':'no-preference',isMobile:width<760,hasTouch:width<760});
  await context.addInitScript(()=>{window.motionLog=[];const original=Element.prototype.animate;Element.prototype.animate=function(frames,options){if(['auth-heading','auth-card','credentials','verification','workspace-content'].includes(this.id))window.motionLog.push({id:this.id,frames,options});return original.call(this,frames,options)}});
  const page=await context.newPage(),pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
  await page.goto(origin+'/login');await page.waitForFunction(()=>document.querySelector('#auth-key')&&!document.querySelector('#auth-key').disabled);
  assert.equal(await page.locator('#form-title').innerText(),'Upload your Auth Key.');
  assert.equal(await page.locator('#credentials label').innerText(),'Auth Key:');
  assert.equal(await page.locator('#auth-step').count(),0);
  // Let the shared introduction finish only for the screenshot; the form is
  // already operable, including in reduced-motion browsers.
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.intro')).visibility==='hidden'||getComputedStyle(document.querySelector('.intro')).display==='none');
  const initial=await page.evaluate(()=>{const rect=s=>document.querySelector(s).getBoundingClientRect(),sty=s=>getComputedStyle(document.querySelector(s));return {viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,cardWidth:rect('#auth-card').width,cardHeight:rect('#auth-card').height,cardLeft:rect('#auth-card').left,headLeft:rect('#form-title').left,labelLeft:rect('#credentials label').left,buttonLeft:rect('#submit').left,buttonWidth:rect('#submit').width,buttonHeight:rect('#submit').height,fieldWidth:rect('#auth-key').width,buttonBg:sty('#submit').backgroundColor,headAlign:sty('#form-title').textAlign,helpAlign:sty('#auth-key-help').textAlign,buttonFont:sty('#submit').fontSize,curve:sty('#auth-card').borderRadius,cardBg:sty('#auth-card').backgroundColor}});
  assert(initial.scroll<=initial.viewport+1);assert(initial.cardWidth<=484);assert(initial.cardLeft>=14);assert.equal(initial.headAlign,'left');assert.equal(initial.helpAlign,'left');assert.equal(initial.cardBg,'rgba(0, 0, 0, 0)');assert.equal(initial.curve,'0px');assert.equal(initial.buttonBg,'rgb(255, 223, 67)');assert.equal(initial.buttonFont,'13px');assert(Math.abs(initial.headLeft-initial.labelLeft)<1);assert(Math.abs(initial.labelLeft-initial.buttonLeft)<1);assert(initial.buttonWidth<initial.fieldWidth*.75);assert(initial.buttonHeight>=42&&initial.buttonHeight<=44);
  if(screenshotDir&&(width===1280||width===390))await page.screenshot({path:join(screenshotDir,'portal-auth-key-'+width+'.png')});
  await page.locator('#auth-key').setInputFiles({name:'other.txt',buffer:Buffer.from(key),mimeType:'text/plain'});await page.waitForFunction(()=>document.querySelector('#auth-key').getAttribute('aria-invalid')==='true');assert.equal(await page.locator('#submit').isEnabled(),false);assert.deepEqual(calls,[]);
  const choose=async()=>{
   await page.locator('#auth-key').setInputFiles({name:'auth.subhajitkey',buffer:Buffer.from(key+'\n'),mimeType:'text/plain'});await page.waitForFunction(()=>!document.querySelector('#submit').disabled);await page.locator('#submit').click();
   await page.waitForFunction(()=>{const b=document.querySelector('#submit'),r=b.getBoundingClientRect();return b.dataset.verifying==='true'&&Math.abs(r.width-r.height)<1});
   assert(await page.locator('#submit').isDisabled());assert.equal(await page.locator('#submit').textContent(),'');assert.equal(await page.locator('#submit').getAttribute('aria-label'),'Verifying your auth key');
   const spin=await page.locator('#submit').evaluate(b=>{const r=b.getBoundingClientRect(),p=getComputedStyle(b,'::after');return {width:r.width,height:r.height,content:p.content,animation:p.animationName,border:p.borderTopWidth,radius:getComputedStyle(b).borderRadius}});
   assert(spin.width>=42&&spin.width<=44&&spin.width===spin.height);assert.notEqual(spin.content,'none');assert(parseFloat(spin.border)>0);assert(parseFloat(spin.radius)>=spin.height/2);assert.equal(spin.animation==='none',reduced);
   assert.equal(await page.locator('#status').innerText(),'');assert.equal(await page.locator('#auth-announcement').textContent(),'Verifying your auth key');
   assert.equal(await page.locator('#verification').isVisible(),false);assert.equal(typeof releaseResolve,'function');releaseResolve();releaseResolve=null;
   await page.locator('#verification').waitFor({state:'visible'})
  };
  await choose();assert.equal(await page.locator('#auth-step').count(),0);assert.equal(await page.locator('#auth-card').getAttribute('data-step'),'2');
  const motion=await page.evaluate(()=>motionLog);if(reduced)assert.equal(motion.length,0);else{assert(motion.some(m=>m.id==='verification'&&m.frames[0].transform==='translateX(24px)'&&m.options.duration===260));assert(motion.some(m=>m.id==='auth-card'&&m.frames[0].height!==m.frames[1].height))}
  assert.equal(await page.locator('#verification-email').innerText(),'Verification code has been sent to fixture@example.test. Please check your inbox for the six digit code.');assert.equal(await page.locator('#verification button').count(),0);
  await page.waitForTimeout(300);
  const otp=await page.evaluate(()=>{const style=s=>getComputedStyle(document.querySelector(s)),r=s=>document.querySelector(s).getBoundingClientRect();return {viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,copyAlign:style('#verification-email').textAlign,noteAlign:style('.otp-note').textAlign,headLeft:r('#form-title').left,copyLeft:r('#verification-email').left,boxes:[...document.querySelectorAll('#otp-boxes input')].map(el=>{const b=el.getBoundingClientRect();return {left:b.left,right:b.right,width:b.width,y:b.y,h:b.height}})}});
  assert(otp.scroll<=otp.viewport+1);assert.equal(otp.copyAlign,'left');assert.equal(otp.noteAlign,'left');assert(Math.abs(otp.headLeft-otp.copyLeft)<1);assert.equal(otp.boxes.length,6);assert(otp.boxes.every(b=>b.y===otp.boxes[0].y&&b.width>=32&&b.h>=44&&b.right<=otp.viewport));assert(otp.boxes.every((b,i)=>i===0||b.left>otp.boxes[i-1].right));
  if(screenshotDir&&(width===1280||width===390))await page.screenshot({path:join(screenshotDir,'portal-auth-code-'+width+'.png')});
  await page.locator('#otp-0').fill('111111');await page.waitForFunction(()=>document.querySelector('#otp-boxes').classList.contains('invalid'));assert.equal(await page.locator('#otp-boxes').evaluate(el=>getComputedStyle(el).animationName),reduced?'none':'otp-shake');const invalidDigits=await page.locator('#otp-boxes input').evaluateAll(els=>els.map(el=>({animation:getComputedStyle(el).animationName,invalid:el.getAttribute('aria-invalid'),color:getComputedStyle(el).color})));assert.equal(invalidDigits.length,6);assert(invalidDigits.every(d=>d.animation===(reduced?'none':'otp-red-blink')&&d.invalid==='true'));await page.waitForFunction(()=>[...document.querySelectorAll('#otp-boxes input')].every(el=>getComputedStyle(el).color==='rgb(238, 119, 119)'&&getComputedStyle(el).borderTopColor==='rgb(238, 119, 119)'));assert(!await page.locator('#workspace').isVisible());
  assert.equal(await page.locator('#change-auth-key').count(),0);
  await page.locator('#otp-0').evaluate(el=>{const d=new DataTransfer();d.setData('text/plain','123 456');el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}))});await page.locator('#workspace').waitFor({state:'visible'});
  const arrival=await page.evaluate(()=>motionLog.filter(m=>m.id==='workspace-content'));if(reduced)assert.equal(arrival.length,0);else assert(arrival.some(m=>m.frames[0].transform==='translateX(14px)'&&m.options.duration===280));
  assert.deepEqual(calls,['resolve','start','verify','verify']);assert.deepEqual(errors,[]);assert.deepEqual(pageErrors,[]);
  console.log('PASS Chromium',width+'x'+height,'compact button',Math.round(initial.buttonWidth)+'×'+initial.buttonHeight,'card width',initial.cardWidth,'OTP',otp.boxes.map(b=>Math.round(b.width)).join(','),'left-aligned, no overflow, stage motion',reduced?'reduced':'forward/height','spinner-only verification, all six red errors, secure proof, rejection/retry and animated auto-submit');
  await context.close();
 }
}finally{releaseResolve?.();await browser.close();await new Promise(r=>server.close(r))}
