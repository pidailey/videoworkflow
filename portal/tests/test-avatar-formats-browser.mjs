// Synthetic still-only avatar matrix in actual Portal UI; no network calls.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {crc32} from 'node:zlib';
import portal from '../worker/index.js';
import {validAvatar,MAX_AVATAR} from '../worker/profile-image.js';
const binary=process.env.AVATAR_UPLOAD_CHROMIUM;
if(!binary){console.log('Set AVATAR_UPLOAD_CHROMIUM for actual Portal avatar format matrix.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright'),browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const origin='https://fixture.invalid';
const fixture=name=>readFileSync(new URL('./fixtures/avatars/'+name,import.meta.url));
const png=fixture('alpha-rectangle.png');
const heic=readFileSync(new URL('./fixtures/avatar-heic-fixture.heic',import.meta.url));
function paddedPng(size){
 const payload=Buffer.alloc(size-png.length-12,120);payload.write('Comment\0');
 const chunk=Buffer.alloc(12+payload.length);chunk.writeUInt32BE(payload.length);chunk.write('tEXt',4);payload.copy(chunk,8);
 chunk.writeUInt32BE(crc32(chunk.subarray(4,8+payload.length)),8+payload.length);
 return Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)])
}
try{
 for(const width of [1280,390]){
  let avatar=null,attempts=0,deletes=0;const errors=[],traffic=[];
  const context=await browser.newContext({viewport:{width,height:840},isMobile:width<760,hasTouch:width<760,serviceWorkers:'block'});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());if(url.origin!==origin){traffic.push(url.href);return route.abort()}
   const path=url.pathname,profile=()=>({username:'fixture_user',hasAvatar:avatar!==null});
   if(path==='/api/workspace')return route.fulfill({json:{status:'approved',access:'read_only',email:'fixture@example.test',runs:[]}});
   if(path==='/api/profile')return route.fulfill({json:profile()});
   if(path==='/api/profile/avatar'){
    if(req.method()==='POST'){
     attempts++;const raw=req.postDataBuffer(),mime=req.headers()['content-type'];
     if(!raw||!validAvatar(mime,new Uint8Array(raw)))return route.fulfill({status:400,json:{error:'Invalid avatar.'}});
     avatar={raw,mime};return route.fulfill({json:profile()});
    }
    if(req.method()==='DELETE'){avatar=null;deletes++;return route.fulfill({json:profile()})}
    return route.fulfill(avatar?{status:200,contentType:avatar.mime,body:avatar.raw}:{status:404});
   }
   if(path==='/api/readiness')return route.fulfill({json:{emailCode:true}});
   if(path.startsWith('/api/'))return route.fulfill({status:404,body:''});
   const response=await portal.fetch(new Request(req.url()),{WORKFLOW_ORIGIN:origin});
   return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  await page.goto(origin+'/login');await page.locator('#workspace').waitFor();await page.locator('#account-toggle').click();await page.locator('#open-settings').click();
  const file=page.locator('#profile-photo'),upload=page.getByRole('button',{name:'Upload photo',exact:true});await file.waitFor();
  assert((await file.getAttribute('accept')).includes('.heic,.heif'));
  const cases=[
   ['alpha-rectangle.png','image/png',96,64,true],['square.png','image/png',64,64,false],
   ['progressive-rectangle.jpg','image/jpeg',96,64,false],['alpha-lossless.webp','image/webp',96,64,true],
   ['alpha-lossy.webp','image/webp',96,64,true],['interlaced-alpha.png','image/png',96,64,true],
   ['edge-2048.png','image/png',2048,31,true],['edge-2049.png','image/png',2048,31,true],
   ['oversized-compressed.png','image/png',2048,1365,true],
   ['oversized-compressed.jpg','image/jpeg',2048,1365,false],['oversized-compressed.webp','image/webp',2048,1365,true],
   ['alpha-rectangle.png','',96,64,true],['alpha-rectangle.png','application/octet-stream',96,64,true],
   ['fixture.heic','image/heic',96,64,false]
  ];
  let completed=0;
  for(const [name,mime,w,h,alpha] of cases){
   await file.setInputFiles({name,mimeType:mime,buffer:name==='fixture.heic'?heic:fixture(name)});await upload.click();
   await page.getByText('Profile picture updated.',{exact:true}).waitFor({timeout:4000}).catch(async e=>{throw Error(name+' '+JSON.stringify(mime)+' rejected on '+width+'px: '+(await page.locator('#workspace-content').innerText()),{cause:e})});
   assert.equal(attempts,++completed,name+' '+mime);assert(avatar&&avatar.raw.length<=MAX_AVATAR);
   const img=await page.evaluate(async({mime,data})=>{const b=await createImageBitmap(new Blob([Uint8Array.from(data)],{type:mime}));const c=document.createElement('canvas');c.width=b.width;c.height=b.height;const ctx=c.getContext('2d');ctx.drawImage(b,0,0);const out=[b.width,b.height,ctx.getImageData(b.width-1,0,1,1).data[3]];b.close();return out},{mime:avatar.mime,data:[...avatar.raw]});
   assert.deepEqual(img.slice(0,2),[w,h],name+' dimensions');if(alpha)assert(img[2]<16,name+' alpha retained');
   // The HEIC upload fixture formerly launched a separate identical Portal
   // session. Preserve its JPEG conversion and authenticated avatar readback.
   if(name==='fixture.heic'){
    assert.equal(avatar.mime,'image/jpeg');assert(avatar.raw.length>0);
    await page.waitForFunction(()=>{const img=document.getElementById('top-avatar');return img&&!img.hidden&&img.complete&&img.naturalWidth>0});
    assert.equal(await page.locator('#top-avatar').evaluate(img=>img.naturalWidth),96);assert.equal(await page.locator('#top-avatar').evaluate(img=>img.naturalHeight),64);
    assert.match(await page.locator('#top-avatar').getAttribute('src'),/^\/api\/profile\/avatar\?v=\d+$/);
   }
   await page.getByRole('button',{name:'Remove photo',exact:true}).click();await page.getByText('Profile picture removed.',{exact:true}).waitFor();assert.equal(deletes,completed);assert.equal(avatar,null);
  }
  const exact=paddedPng(MAX_AVATAR);await file.setInputFiles({name:'exact.png',mimeType:'image/png',buffer:exact});await upload.click();await page.getByText('Profile picture updated.',{exact:true}).waitFor();assert.equal(attempts,++completed);assert(avatar&&avatar.raw.length<=MAX_AVATAR);
  await page.getByRole('button',{name:'Remove photo',exact:true}).click();await page.getByText('Profile picture removed.',{exact:true}).waitFor();
  // Bad/mislabeled unsupported and oversized bytes must never transmit.
  for(const bad of [{name:'oversize.png',mimeType:'image/png',buffer:paddedPng(MAX_AVATAR+1)},{name:'fake.png',mimeType:'image/png',buffer:Buffer.from('not an image')},{name:'fake.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')}]) {
   await file.setInputFiles(bad);await upload.click();await page.getByRole('button',{name:'Upload photo',exact:true}).waitFor();
   await page.waitForTimeout(150);assert.equal(attempts,completed,bad.name+' transmitted');
  }
  assert.deepEqual(traffic,[]);assert.deepEqual(errors,[]);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  console.log('PASS '+width+'px authentic Portal form '+completed+' accepted uploads, three rejected locally, HEIC-to-JPEG/readback/alpha/aspect ratio verified, no external traffic.');
  await context.close();
 }
}finally{await browser.close()}
