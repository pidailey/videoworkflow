import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import portal from '../worker/index.js';
import {css,client} from '../worker/page.js';
const origin='https://workflow.example.test',env={WORKFLOW_ORIGIN:origin};
const req=(path,opts)=>portal.fetch(new Request(origin+path,opts),env);
for(const route of ['/','/login']){
 const p=await req(route);assert.equal(p.status,200);assert.equal(p.headers.get('cache-control'),'no-store');const html=await p.text();
 for(const [name,body,attr] of [['style.css',css,'href'],['app.js',client,'src']]){
  const hash=createHash('sha256').update(body).digest('hex'),path='/assets/'+hash+'/'+name;
  assert(html.includes(attr+'="'+path+'"'));
  const res=await req(path);assert.equal(res.status,200);assert.equal(await res.text(),body);assert.equal(res.headers.get('cache-control'),'public,max-age=31536000,immutable');assert.equal(res.headers.get('etag'),'"'+hash+'"');
  const same=await req(path,{headers:{'If-None-Match':'"'+hash+'"'}});assert.equal(same.status,304);assert.equal(await same.text(),'');
  assert.equal((await req('/assets/'+'0'.repeat(64)+'/'+name)).status,404);
  const old=await req('/'+name);assert.equal(old.headers.get('cache-control'),'public,max-age=0,must-revalidate');assert.equal(await old.text(),body);
 }
}
assert.equal((await req('/signup')).status,404);
assert.equal((await req('/api/workspace')).status,401);
console.log('Portal immutable content-addressed public assets cached; HTML and authenticated data remain uncached.');
