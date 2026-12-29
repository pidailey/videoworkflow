// Actual Portal profile HEIF upload using an original synthetic 96×64 still.
// AVATAR_UPLOAD_CHROMIUM=/path/to/chromium node --import ./console/scripts/test-workers-runtime.mjs portal/tests/test-avatar-upload-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import portal from '../worker/index.js';
import {validAvatar} from '../worker/profile-image.js';
const binary=process.env.AVATAR_UPLOAD_CHROMIUM;
if(!binary){console.log('Set AVATAR_UPLOAD_CHROMIUM for actual Portal HEIF profile upload.');process.exit(0)}
const fixture=readFileSync(new URL('./fixtures/avatar-heic-fixture.heic',import.meta.url));
const {chromium}=createRequire(import.meta.url)('playwright'),browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const origin='https://fixture.invalid';
try{
 for(const width of [1280,390]){
  let avatar=null,posts=0,deletes=0;const traffic=[],errors=[];
  const context=await browser.newContext({viewport:{width,height:840},isMobile:width<760,hasTouch:width<760,serviceWorkers:'block'});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());if(url.origin!==origin){traffic.push(url.href);return route.abort()}
   const path=url.pathname;
   const profile=()=>({username:'fixture_user',hasAvatar:avatar!==null});
   if(path==='/api/workspace')return route.fulfill({json:{status:'approved',access:'read_only',email:'fixture@example.test',runs:[]}});
   if(path==='/api/profile')return route.fulfill({json:profile()});
   if(path==='/api/profile/avatar'){
    if(req.method()==='POST'){const raw=req.postDataBuffer();assert(raw);assert.equal(req.headers()['content-type'],'image/jpeg');assert(raw.length>0&&raw.length<=1048576);assert(validAvatar('image/jpeg',new Uint8Array(raw)));avatar=raw;posts++;return route.fulfill({json:profile()})}
    if(req.method()==='DELETE'){avatar=null;deletes++;return route.fulfill({json:profile()})}
    return route.fulfill(avatar?{status:200,contentType:'image/jpeg',body:avatar}:{status:404});
   }
   if(path==='/api/readiness')return route.fulfill({json:{emailCode:true}});
   if(path.startsWith('/api/'))return route.fulfill({status:404,body:''});
   const response=await portal.fetch(new Request(req.url()),{WORKFLOW_ORIGIN:origin});
   return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  await page.goto(origin+'/login');await page.locator('#workspace').waitFor();await page.locator('#account-toggle').click();await page.locator('#open-settings').click();
  const file=page.locator('#profile-photo'),upload=page.getByRole('button',{name:'Upload photo',exact:true});await file.waitFor();
  assert((await file.getAttribute('accept')).includes('image/heic,image/heif,.heic,.heif'));
  await file.setInputFiles({name:'fixture.heic',mimeType:'image/heic',buffer:fixture});await upload.click();
  await page.getByText('Profile picture updated.',{exact:true}).waitFor();assert.equal(posts,1);assert(avatar);
  await page.waitForFunction(()=>{const img=document.getElementById('top-avatar');return img&&!img.hidden&&img.complete&&img.naturalWidth>0});assert.equal(await page.locator('#top-avatar').evaluate(img=>img.naturalWidth),96);assert.equal(await page.locator('#top-avatar').evaluate(img=>img.naturalHeight),64);
  assert.match(await page.locator('#top-avatar').getAttribute('src'),/^\/api\/profile\/avatar\?v=\d+$/);
  await page.getByRole('button',{name:'Remove photo',exact:true}).click();await page.getByText('Profile picture removed.',{exact:true}).waitFor();assert.equal(deletes,1);assert.equal(avatar,null);
  assert.deepEqual(traffic,[]);assert.deepEqual(errors,[]);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  console.log('PASS '+width+'px Portal HEIC selection, local decode to bounded JPEG, one authenticated synthetic avatar POST, same-origin image display and removal; no external traffic.');
  await context.close();
 }
}finally{await browser.close()}
