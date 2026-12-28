// Public static product favicons: identical bytes, no account data or external requests.
import assert from 'node:assert/strict';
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
