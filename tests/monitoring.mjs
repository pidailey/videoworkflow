import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {monitoredFetch} from '../console/worker/monitoring.js';

test('workers send only fixed route data, preserve errors and honor opt-out', async t => {
  const source = part => readFileSync(new URL('../'+part+'/worker/monitoring.js',import.meta.url),'utf8');
  assert.equal(source('console'),source('portal'));
  const env = {SENTRY_DSN:'https://'+'a'.repeat(32)+'@o1.ingest.de.sentry.io/1', SENTRY_TRACE_RATE:'0'};
  const req = new Request('https://example.org/api/PRIVATE?token=PRIVATE',{headers:{cookie:'PRIVATE'}});
  const tasks = [], reports = [];
  const ctx = {waitUntil:p=>tasks.push(p)};
  t.mock.method(globalThis,'fetch',async (url,{body}) => {
    reports.push(body);
    throw Error('offline');
  });
  const run = (status, overrides={}) => monitoredFetch(()=>new Response('',{status}),req,{...env,...overrides},ctx);
  await run(200);
  await run(500,{SENTRY_DSN:''});
  assert.equal(tasks.length,0);
  assert.equal((await run(503)).status,503);
  await run(200,{SENTRY_TRACE_RATE:'1'});
  const error = Error('PRIVATE');
  await assert.rejects(monitoredFetch(()=>{throw error},req,env,ctx),e=>e===error);
  await Promise.all(tasks);
  assert.deepEqual(reports.map(raw=>{
    assert(!raw.includes('PRIVATE'));
    const [header,item,event]=raw.trim().split('\n').map(x=>JSON.parse(x));
    assert.equal(header.event_id,event.event_id);
    assert.equal(event.transaction,'GET /api');
    return item.type;
  }),['event','transaction','event']);
});
