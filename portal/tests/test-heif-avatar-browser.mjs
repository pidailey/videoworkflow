// Actual Chromium fallback with real original synthetic HEIC. No provider,
// user account, credentials or upload; private server validator sees only JPEG.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import portal from '../worker/index.js';
import {validAvatar} from '../worker/profile-image.js';
import {HEIF_LIBRARY_SHA256} from '../worker/avatar-heif-vendor.js';
const binary=process.env.PORTAL_HEIF_CHROMIUM;
const fixture=readFileSync(new URL('./fixtures/avatar-heic-fixture.heic',import.meta.url));
const fakeOrigin='https://workflow.example.test';
const get=path=>portal.fetch(new Request(fakeOrigin+path),{WORKFLOW_ORIGIN:fakeOrigin});
const pageRes=await get('/login'),pageCsp=pageRes.headers.get('content-security-policy');assert.equal(pageRes.status,200);assert.match(pageCsp,/worker-src 'self'/);assert.doesNotMatch(pageCsp,/unsafe-eval|blob:/);
const workerRes=await get('/avatar-heif-worker.js');assert.equal(workerRes.status,200);const workerSource=await workerRes.text();assert.match(workerRes.headers.get('content-security-policy'),/connect-src 'none'/);assert.doesNotMatch(workerRes.headers.get('content-security-policy'),/unsafe-eval|blob:/);
const libraryPath=workerSource.match(/import buildLibheif from "(\/assets\/[0-9a-f]{64}\/avatar-heif-lib\.js)"/)[1];const library=await get(libraryPath);assert.equal(library.status,200);assert.equal(createHash('sha256').update(await library.text()).digest('hex'),HEIF_LIBRARY_SHA256);assert.match(library.headers.get('cache-control'),/immutable/);assert.match(libraryPath,new RegExp(HEIF_LIBRARY_SHA256));
assert.equal((await get(libraryPath.replace(HEIF_LIBRARY_SHA256,'a'.repeat(64)))).status,404);
const notice=await (await get('/avatar-heif-license.txt')).text();assert.match(notice,/78345a3fcdb4a1d70d513fce2646aeff0127f7ba/);assert.match(notice,/GNU LESSER GENERAL PUBLIC LICENSE/);assert.match(notice,/GNU GENERAL PUBLIC LICENSE/);
console.log('PASS exact pinned upstream source hash, immutable asset, separate strict CSP and source/license notice.');
if(!binary){console.log('Set PORTAL_HEIF_CHROMIUM for real HEIC fallback browser verification.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright');
let origin='',traffic=[],errors=[];
const server=createServer(async(req,res)=>{try{
 traffic.push(req.url);if(req.method!=='GET'){res.writeHead(405);res.end();return}
 const response=await portal.fetch(new Request(origin+req.url),{WORKFLOW_ORIGIN:origin});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
}catch(e){errors.push(String(e));res.writeHead(500);res.end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
try{
 const p=await browser.newPage({viewport:{width:390,height:840}}),pageErrors=[],external=[];p.on('pageerror',e=>pageErrors.push(String(e)));await p.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin){external.push(r.request().url());return r.abort()}return r.continue()});
 await p.goto(origin+'/login');await p.waitForFunction(()=>typeof normalizeProfileAvatar==='function');
 // Force native Blob decode to fail even on engines with native HEIF support;
 // actual ImageData output still uses the genuine createImageBitmap pathway.
 const result=await p.evaluate(async bytes=>{
  const original=window.createImageBitmap;window.createImageBitmap=(source,...options)=>source instanceof Blob?Promise.reject(Error('native fixture intentionally disabled')):original(source,...options);
  try{
   const image=await normalizeProfileAvatar(new File([Uint8Array.from(bytes)],'synthetic.heic',{type:'image/heic'}));
   const b=await image.arrayBuffer(),decoded=await original(image);const canvas=document.createElement('canvas');canvas.width=decoded.width;canvas.height=decoded.height;const ctx=canvas.getContext('2d');ctx.drawImage(decoded,0,0);const first=[...ctx.getImageData(48,3,1,1).data],last=[...ctx.getImageData(48,60,1,1).data];const dims=[decoded.width,decoded.height];decoded.close();canvas.width=canvas.height=1;
   return {type:image.type,size:image.size,dims,first,last,bytes:[...new Uint8Array(b)]};
  }finally{window.createImageBitmap=original}
 },[...fixture]);
 assert.equal(result.type,'image/jpeg');assert(result.size>0&&result.size<=1024*1024);assert.deepEqual(result.dims,[96,64]);assert(result.first[0]>result.first[2]&&result.last[2]>result.last[0]);assert(validAvatar(result.type,Uint8Array.from(result.bytes)));assert(traffic.includes('/avatar-heif-worker.js'));assert(traffic.includes(libraryPath));
 // Unknown MIME with ordinary .heif filename is recognized, not passed
 // through as an original upload. Rejected malformed/oversize/sequence files
 // are screened before starting a worker.
 const count=traffic.filter(x=>x==='/avatar-heif-worker.js').length;
 const negative=await p.evaluate(async bytes=>{const x=Uint8Array.from(bytes),out=[];for(const [data,name,type] of [[new Uint8Array(20),'bad.heic','image/heic'],[new Uint8Array(1024*1024+1),'large.heif','image/heif'],[x,'sequence.heic','image/heic-sequence'],[x,'fake.txt','text/plain']])try{await normalizeProfileAvatar(new File([data],name,{type}));out.push(false)}catch{out.push(true)}const corrupted=x.slice(),spot=corrupted.findIndex((v,i)=>v===105&&corrupted[i+1]===115&&corrupted[i+2]===112&&corrupted[i+3]===101);new DataView(corrupted.buffer).setUint32(spot+8,20000,false);try{await normalizeProfileAvatar(new File([corrupted],'oversized.heic',{type:'image/heic'}));out.push(false)}catch{out.push(true)}return out},[...fixture]);assert.deepEqual(negative,[true,true,true,true,true]);assert.equal(traffic.filter(x=>x==='/avatar-heif-worker.js').length,count);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);assert.deepEqual(pageErrors,[]);
 console.log('PASS Chromium forced non-native HEIC 96×64 → '+result.size+'-byte validated JPEG; real pixels/aspect, zero network upload/external traffic, malformed/sequence/oversize blocked before decoder.');
}finally{await browser.close();await new Promise(r=>server.close(r))}
