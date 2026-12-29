// Actual emitted Portal assets with synthetic HTTP profile phases, never real auth/provider.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import portal from '../worker/index.js';
import {validAvatar} from '../worker/profile-image.js';
const executablePath=process.env.PROFILE_CONTINUATION_CHROMIUM;
if(!executablePath){console.log('Set PROFILE_CONTINUATION_CHROMIUM to run actual profile continuation browser test.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright');
const fixture=readFileSync(new URL('./fixtures/avatar-heic-fixture.heic',import.meta.url));
let origin='',mode='healthy',calls=[],errors=[],profile={username:null,hasAvatar:false},avatar=null,authorized=true,release;
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,origin),path=u.pathname,method=req.method,respond=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data))};
 if(path==='/api/workspace')return authorized?respond(200,{status:'approved',access:'read_only',email:'fixture@example.test',runs:[]}):respond(401,{error:'Sign in required'});
 if(path==='/api/readiness')return respond(200,{emailCode:true});
 if(path==='/api/pipelines')return respond(200,{catalog:{pipelines:[]},runs:[]});
 if(path==='/api/run-lifecycle')return respond(200,{available:false,source_head:'a'.repeat(40),runs:[],repairs:[]});
 if(path==='/api/auth/logout'){authorized=false;return respond(200,{ok:true})}
 if(path==='/api/profile'&&method==='GET')return respond(200,profile);
 if(path==='/api/profile/avatar'&&method==='GET'){if(!avatar)return respond(404,{});res.writeHead(200,{'content-type':'image/jpeg'});return res.end(avatar)}
 if((path==='/api/profile'||path==='/api/profile/avatar')&&['POST','DELETE'].includes(method)){
  const parts=[];for await(const b of req)parts.push(b);const bytes=Buffer.concat(parts),token=req.headers['x-pidailey-profile-continuation']||null,contentType=req.headers['content-type']||null;
  calls.push({path,method,bytes,token,contentType});const n=calls.length;
  assert.deepEqual(bytes,calls[0].bytes,'continue exact body bytes');assert.equal(path,calls[0].path);assert.equal(method,calls[0].method);assert.equal(contentType,calls[0].contentType);
  assert.equal(token,n===1?null:(n-1).toString(16).padStart(64,'0'),'use only returned token');
  if(mode==='logout'&&n===1)await new Promise(r=>{release=r});
  if(mode==='error'&&n===2)return respond(503,{error:'unavailable'});
  if(mode==='bad')return respond(202,{status:'pending',continuation:'x'.repeat(64)});
  if(mode==='duplicate')return respond(202,{status:'pending',continuation:'1'.padStart(64,'0')});
  if(mode==='cap'||mode==='logout'||n<13)return respond(202,{status:'pending',continuation:n.toString(16).padStart(64,'0')});
  if(path==='/api/profile')profile={...profile,...JSON.parse(bytes)};
  else if(method==='POST'){assert.equal(contentType,'image/jpeg');assert(validAvatar(contentType,new Uint8Array(bytes)));avatar=bytes;profile={...profile,hasAvatar:true}}
  else {avatar=null;profile={...profile,hasAvatar:false}}
  return respond(200,profile);
 }
 const response=await portal.fetch(new Request(origin+req.url),{WORKFLOW_ORIGIN:origin});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
}catch(e){errors.push(String(e));res.writeHead(500);res.end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
try{for(const width of [1280,390]){
 authorized=true;profile={username:null,hasAvatar:false};avatar=null;calls=[];mode='healthy';
 const p=await browser.newPage({viewport:{width,height:844}}),external=[],pageErrors=[];
 p.on('pageerror',e=>pageErrors.push(String(e)));await p.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin){external.push(r.request().url());return r.abort()}return r.continue()});
 await p.goto(origin+'/login');await p.locator('#workspace').waitFor({state:'visible'});await p.locator('#nav-account').evaluate(el=>el.click());await p.locator('#profile-username').waitFor();
 const submit=async value=>{await p.locator('#profile-username').fill(value);await p.getByRole('button',{name:'Save username'}).click()};
 const notice=p.locator('.settings-message');
 await submit('fixture_name');await notice.getByText('Username updated.',{exact:true}).waitFor();assert.equal(calls.length,13);assert.equal(profile.username,'fixture_name');
 for(const [scenario,n] of [['bad',1],['duplicate',2],['error',2],['cap',15]]){
  mode=scenario;calls=[];await submit('fixture_'+scenario);await p.waitForFunction(()=>document.querySelector('.settings-message')?.dataset.error==='true');assert.equal(calls.length,n,scenario);assert.equal(profile.username,'fixture_name');
 }
 mode='healthy';calls=[];
 // Force the actual pinned offline HEIF decoder even if native supports it.
 await p.evaluate(()=>{const original=createImageBitmap;window.createImageBitmap=(src,...args)=>src instanceof Blob?Promise.reject(Error('native fixture disabled')):original(src,...args)});
 await p.locator('#profile-photo').setInputFiles({name:'fixture.heic',mimeType:'image/heic',buffer:fixture});await p.getByRole('button',{name:'Upload photo'}).click();
 await notice.getByText('Profile picture updated.',{exact:true}).waitFor();assert.equal(calls.length,13);assert.equal(profile.hasAvatar,true);assert(avatar&&avatar.length<=1048576);
 await p.locator('.settings-profile-row .profile-avatar').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('.settings-profile-row .profile-avatar')?.naturalWidth===96);
 calls=[];await p.getByRole('button',{name:'Remove photo'}).click();await notice.getByText('Profile picture removed.',{exact:true}).waitFor();assert.equal(calls.length,13);assert(!profile.hasAvatar);
 // Leaving and re-entering the same settings route revokes this original
 // view's continuation scope, even without changing authenticated account.
 mode='logout';calls=[];await submit('fixture_nav');for(let i=0;i<20&&!release;i++)await new Promise(r=>setTimeout(r,25));assert.equal(typeof release,'function');
 await p.locator('#nav-overview').evaluate(el=>el.click());await p.locator('#nav-account').evaluate(el=>el.click());await p.locator('#profile-username').waitFor();
 release();release=null;await p.waitForFunction(()=>document.querySelector('.settings-message')?.dataset.error==='true');assert.equal(calls.length,1);assert.equal(profile.username,'fixture_name');
 mode='logout';calls=[];await submit('fixture_logout');await p.waitForFunction(()=>document.querySelector('.settings-message')?.textContent==='Saving…');
 for(let i=0;i<20&&!release;i++)await new Promise(r=>setTimeout(r,25));assert.equal(typeof release,'function');
 await p.locator('#logout').evaluate(el=>el.click());await p.locator('#auth').waitFor({state:'visible'});release();release=null;await p.waitForTimeout(120);assert.equal(calls.length,1);assert.equal(profile.username,'fixture_name');
 assert.deepEqual(pageErrors,[]);assert.deepEqual(external,[]);await p.close();
 console.log('PASS profile continuation '+width+'px: real emitted client, exact repeated bodies/rotating tokens, 13 healthy phases, malformed/replay/error/cap stop, HEIC local JPEG/upload/delete, logout stops.');
}assert.deepEqual(errors,[])}finally{release?.();await browser.close();await new Promise(r=>server.close(r))}
