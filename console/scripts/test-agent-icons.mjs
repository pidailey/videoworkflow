// Public static product favicons: identical bytes, no account data or external requests.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {googleSansCss as conCss,googleSansLicense} from '../worker/google-sans.js';
import {googleSansCss as portalCss} from '../../portal/worker/google-sans.js';
import consoleWorker from '../worker/index.js';
import portalWorker from '../../portal/worker/index.js';
const routes=[
 [consoleWorker,'https://console.pidailey.workers.dev',{}],
 [portalWorker,'https://workflow.pidailey.workers.dev',{WORKFLOW_ORIGIN:'https://workflow.pidailey.workers.dev'}]
];
for(const agent of ['gemini','chatgpt','claude','muse']){
 const path='/agent-icons/'+agent+'.png',bodies=[];
 for(const [worker,origin,env] of routes){
  const r=await worker.fetch(new Request(origin+path),env);
  assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');assert.equal(r.headers.get('cache-control'),'public,max-age=86400');assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');
  const bytes=Buffer.from(await r.arrayBuffer());assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert(bytes.length<10000);bodies.push(bytes);
  assert.equal((await worker.fetch(new Request(origin+path+'?x=1'),env)).status,404);
  assert.equal((await worker.fetch(new Request(origin+path,{method:'POST'}),env)).status,404);
 }
 assert.deepEqual(bodies[0],bodies[1]);
}
for(const [worker,origin,env] of routes)assert.equal((await worker.fetch(new Request(origin+'/agent-icons/unknown.png'),env)).status,404);
console.log('Same-origin provider icons verified across both Workers; unsupported paths/methods denied.');

// The exact licensed variable WOFF2 bytes and policies are shared by both sites.
assert.equal(conCss,portalCss);
assert.match(googleSansLicense,/SIL OPEN FONT LICENSE/);
const fontPaths=[...conCss.matchAll(/url\((\/fonts\/[a-f0-9]{64}\/google-sans-[a-z-]+\.woff2)\)/g)].map(m=>m[1]);
assert.equal(fontPaths.length,4);
assert(!conCss.includes('https://'));
for(const path of fontPaths){
 const hash=path.split('/')[2],bodies=[];
 for(const [worker,origin,env] of routes){
  const headers={};const r=await worker.fetch(new Request(origin+path,{headers}),env);
  assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'font/woff2');
  assert.equal(r.headers.get('cache-control'),'public,max-age=31536000,immutable');
  assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.equal(r.headers.get('etag'),'"'+hash+'"');
  const bytes=Buffer.from(await r.arrayBuffer());assert.equal(bytes.subarray(0,4).toString(),'wOF2');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);bodies.push(bytes);
  const cached=await worker.fetch(new Request(origin+path,{headers:{'If-None-Match':'"'+hash+'"'}}),env);
  assert.equal(cached.status,304);assert.equal(await cached.text(),'');
  const head=await worker.fetch(new Request(origin+path,{method:'HEAD'}),env);assert.equal(head.status,200);assert.equal(await head.text(),'');
  for(const req of [new Request(origin+path+'?probe'),new Request(origin+path,{method:'POST'}),new Request(origin+path.replace(hash,'0'.repeat(64)))])
   assert.equal((await worker.fetch(req,env)).status,404);
 }
 assert.deepEqual(bodies[0],bodies[1]);
}
for(const [worker,origin,env] of routes){
 const license=await worker.fetch(new Request(origin+'/fonts/google-sans-license.txt'),env);assert.equal(license.status,200);assert.equal(await license.text(),googleSansLicense);
 const html=await worker.fetch(new Request(origin+'/'),env);assert.equal(html.status,200);
 const csp=html.headers.get('content-security-policy');assert(csp.includes("font-src 'self'")||csp.includes("default-src 'self'"));
}
console.log('Official Google Sans local WOFF2 fonts: four verified immutable subsets, identical across Workers, license and no cross-origin resources.');
