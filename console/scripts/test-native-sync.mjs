import {currentRun,fixtureCreative} from './current-run-fixture.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker,{processInbox,githubSnapshot} from '../worker/index.js';
import {readJson,githubReconcile,githubTransport,driveReconcile,cloudflareReconcile,queueNative,nativeStatus,runFreshness,pruneNativeSyncHistory,NATIVE_RETENTION_SELECT} from '../worker/native-sync.js';
import {ingest} from '../worker/studio.js';
import {projectRunCreative} from '../worker/creative-projection.js';
import {projectCloudflare} from '../worker/monitor.js';
const raw=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const DB={prepare(sql){const p=raw.prepare(sql);const bind=(...a)=>({first:async()=>p.get(...a),all:async()=>({results:p.all(...a)}),run:async()=>({meta:p.run(...a)})});return{bind,...bind()}},batch:async items=>{raw.exec('BEGIN');try{for(const i of items)await i.run();raw.exec('COMMIT')}catch(e){raw.exec('ROLLBACK');throw e}}};
const env={DB},data=currentRun({run:'example',topic:'Test',format:'short',approvals:{topic:'approved'}});
const profile={id:'googledrive_test',email:'one@example.test',label:'Test'};
await ingest(DB,{runs:[data],qa:{example:{verdict:'pass'}},roster:[profile],drives:[{...profile,files:[{id:'old',name:'Old inventory'}]}]},env);
const fake=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const sha='a'.repeat(40),rootTree='b'.repeat(40),runsTree='c'.repeat(40),runTree='d'.repeat(40);
let githubCalls=0;
const gh=async url=>{
 const u=new URL(url);githubCalls++;
 if(u.hostname==='api.github.com'){if(u.pathname==='/repositories/1510420184')return fake({id:1510420184,owner:{id:316597086},full_name:'pidailey/videoworkflow'});assert(/^\/repos\/pidailey\/(?:videoworkflow|workflow)\//.test(u.pathname));
  if(u.pathname.endsWith('/git/ref/heads/main'))return fake({ref:'refs/heads/main',object:{sha,type:'commit'}});
  if(u.pathname.endsWith('/git/commits/'+sha))return fake({sha,tree:{sha:rootTree}});
  if(u.pathname.endsWith('/git/trees/'+rootTree))return fake({sha:rootTree,truncated:false,tree:[{type:'tree',mode:'040000',path:'runs',sha:runsTree}]});
  if(u.pathname.endsWith('/git/trees/'+runsTree))return fake({sha:runsTree,truncated:false,tree:[{type:'tree',mode:'040000',path:'example',sha:runTree},{type:'blob',mode:'100644',path:'README.md',sha:'e'.repeat(40)}]});
  throw Error('Unexpected API path');
 }
 assert.equal(u.hostname,'raw.githubusercontent.com');assert(/^\/pidailey\/(?:videoworkflow|workflow)\//.test(u.pathname));assert(u.pathname.includes('/'+sha+'/runs/example/'));
 if(u.pathname.endsWith('state.json'))return fake({...data,revision:2,minutes:8});
 return fake({artifacts:[]});
};
const snap=await githubReconcile(DB,githubSnapshot,gh);assert.equal(snap.runs[0].revision,2);assert.equal(snap.runs[0].minutes,8);assert.equal(githubCalls,6);
assert.equal(snap.nativeEvidence.schema,1);assert.equal(snap.nativeEvidence.runsTree,runsTree);assert.match(snap.nativeEvidence.projectionSha256,/^[a-f0-9]{64}$/);
assert.equal(snap.nativeEvidence.creativeProjection,4);
assert.deepEqual(snap.runs[0].creative.presets,data.creative.presets);
const creative=fixtureCreative;
const creativeState=currentRun({run:'example',topic:'Test',format:'short',revision:2,doneThrough:'01-reference',creative});

const projected=projectRunCreative(creativeState);
assert.deepEqual(projected.creative.presets,{style:creative.presets.style,motion:creative.presets.motion});
assert.deepEqual(Object.keys(projected.creative.transitions),['cut','jump']);
// Private report fields are now stripped, never published or exposed.
const withPrivate={...creativeState,steps:{...creativeState.steps,'02-voiceover':{...creativeState.steps['02-voiceover'],creative:{Gap:'Synthetic gap',Audience:'Synthetic audience',Voice:'Wrong owner',Private:'synthetic'}}}};
assert(!Object.hasOwn(projectRunCreative(withPrivate).steps['02-voiceover'],'creative'));
assert.deepEqual(projectRunCreative(projected),projected);
assert.deepEqual(projectRunCreative(currentRun({run:'example',format:'short',topic:'',creative:{mode:'reference'}})).creative,{mode:'reference'});
const withState=state=>async(url,opts)=>url.endsWith('/state.json')?fake(state):gh(url,opts);
const authoritative=await githubReconcile(DB,githubSnapshot,withState(creativeState));
assert.deepEqual(authoritative.runs[0].creative,projected.creative);
const reordered={...creativeState,creative:Object.fromEntries(Object.entries(creative).reverse())};
const same=await githubReconcile(DB,githubSnapshot,withState(reordered));
assert.equal(same.nativeEvidence.projectionSha256,authoritative.nativeEvidence.projectionSha256);
for(const invalid of [
 {...creativeState,creative:{...creative,privateReference:'https://example.test/private'}},
 {...creativeState,creative:{...creative,presets:{...creative.presets,ownerKey:'fake'}}},
 {...creativeState,creative:{...creative,composition:{...creative.composition,secret:1}}},
 {...creativeState,creative:{...creative,caption:{baseline:.7,letterHeight:.03}}},
 {...creativeState,creative:{...creative,transitions:{cut:true}}},
 {...creativeState,creative:{mode:'reference'}},
 {...creativeState,format:'clip'},
 {...creativeState,version:5},
 {...creativeState,manual_assignments:{...creativeState.manual_assignments,'01-reference':null}},
 {...creativeState,intake:{...creativeState.intake,source_kind:'reference'}},
 {...creativeState,steps:{...creativeState.steps,'01-reference':{state:'done',agent:'ChatGPT'}}},
 {...creativeState,steps:{...creativeState.steps,'01-reference':{state:'skipped'}}},
 {...creativeState,steps:{'01-research':{state:'done',creative:{Voice:'Wrong owner'}}}}
])await assert.rejects(githubReconcile(DB,githubSnapshot,withState(invalid)),/Invalid creative run projection|Unsupported active native workflow/);

for(const malformed of [
 {sha:runsTree,truncated:true,tree:[]},{sha:'f'.repeat(40),truncated:false,tree:[]},
 {sha:runsTree,truncated:false,tree:[{type:'blob',mode:'120000',path:'link',sha:runTree}]},
 {sha:runsTree,truncated:false,tree:[{type:'commit',mode:'160000',path:'submodule',sha:runTree}]},
 {sha:runsTree,truncated:false,tree:[{type:'tree',mode:'040000',path:'example',sha:runTree},{type:'tree',mode:'040000',path:'example',sha:runTree}]}
])await assert.rejects(githubReconcile(DB,githubSnapshot,async(url,opts)=>url.endsWith('/git/trees/'+runsTree)?fake(malformed):gh(url,opts)));

await assert.rejects(githubReconcile(DB,githubSnapshot,async()=>fake({error:'unauthorized'},403)));
const reset=Math.ceil(Date.now()/1000)+3600;
await assert.rejects(githubReconcile(DB,githubSnapshot,async()=>new Response('{}',{status:429,headers:{'x-ratelimit-reset':String(reset)}})),e=>e.retryAfterMs>3590000);
// Immutable raw file reads share metadata rate-limit classification, deadline
// propagation, and timeout; the stricter original 500k file bound remains.
const rawFailure=(status,headers)=>async(url,opts)=>{
 if(url.endsWith('/artifacts.json')){
  assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert(opts.signal instanceof AbortSignal);
  return new Response('{}',{status,headers});
 }
 return gh(url,opts);
};
await assert.rejects(githubReconcile(DB,githubSnapshot,rawFailure(429,{'Retry-After':'3600'})),e=>e.message.includes('HTTP 429')&&e.retryAfterMs>=3600000);
await assert.rejects(githubReconcile(DB,githubSnapshot,rawFailure(403,{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(Math.ceil(Date.now()/1000)+7200)})),e=>e.message.includes('HTTP 429')&&e.retryAfterMs>7190000);
await assert.rejects(githubReconcile(DB,githubSnapshot,rawFailure(403,{})),e=>e.message.includes('HTTP 403')&&!e.retryAfterMs);
await assert.rejects(githubReconcile(DB,githubSnapshot,rawFailure(403,{'Retry-After':'1800','x-ratelimit-remaining':'5'})),e=>e.message.includes('HTTP 429')&&e.retryAfterMs>=1800000);
await assert.rejects(githubReconcile(DB,githubSnapshot,async(url,opts)=>{
 if(url.endsWith('/state.json'))return new Response('{}',{status:429,headers:{'Retry-After':'180'}});
 if(url.endsWith('/artifacts.json')){await new Promise(r=>setTimeout(r,10));return new Response('{}',{status:429,headers:{'Retry-After':'7200'}})}
 return gh(url,opts);
}),e=>e.message.includes('HTTP 429')&&e.retryAfterMs>=7200000);
await assert.rejects(githubReconcile(DB,githubSnapshot,async(url,opts)=>{
 if(url.endsWith('/state.json'))return new Response('{}',{status:404});
 if(url.endsWith('/artifacts.json'))return new Response('{}',{status:429,headers:{'Retry-After':'3600'}});
 return gh(url,opts);
}),e=>e.message.includes('HTTP 429')&&e.retryAfterMs>=3600000);


await assert.rejects(githubReconcile(DB,githubSnapshot,async(url,opts)=>url.endsWith('/artifacts.json')?new Response(' '.repeat(500001)):gh(url,opts)),/exceeds safety limit/);
// Enforce actual UTF-8 byte limits on provider replies, including chunks
// that arrive without a Content-Length, instead of buffering an unbounded
// body or counting only JS string code units.
const boundedUrl='https://api.github.com/provider-fixture',utf8=new TextEncoder();
let emitted=0,cancelled=false;
const chunked=new ReadableStream({pull(c){emitted++;c.enqueue(utf8.encode('xxxx'));if(emitted===6)c.close()},cancel(){cancelled=true}});
await assert.rejects(readJson(boundedUrl,{},async()=>new Response(chunked),10),/exceeds safety limit/);
assert(cancelled&&emitted<6,'oversized stream must be cancelled before reading its entire body');
await assert.rejects(readJson(boundedUrl,{},async()=>new Response('"ééé"'),7),/exceeds safety limit/);
await assert.rejects(readJson(boundedUrl,{},async()=>new Response(Uint8Array.of(34,0xff,34)),100),/Invalid provider response/);
assert.equal(await readJson(boundedUrl,{},async()=>new Response(new ReadableStream({start(c){c.enqueue(Uint8Array.of(34,0xc3));c.enqueue(Uint8Array.of(0xa9,34));c.close()}})),4),'é','valid split UTF-8 must survive chunk boundaries');

// Enforce the exact existing bound. A complete 15-run snapshot needs 34
// reads; 16 entries fail after only four metadata reads with no file reads.
let total=15,bulkCalls=0;
const bulk=async(url,opts)=>{
 const u=new URL(url);bulkCalls++;
 if(u.pathname.endsWith('/git/trees/'+runsTree))return fake({sha:runsTree,truncated:false,tree:Array.from({length:total},(_,i)=>({path:'test-'+i,type:'tree',mode:'040000',sha:runTree}))});
 if(u.hostname==='raw.githubusercontent.com'){assert(/^\/pidailey\/(?:videoworkflow|workflow)\//.test(u.pathname));
  const run=u.pathname.split('/').at(-2);
  return fake(u.pathname.endsWith('state.json')?{...data,run,revision:1}:{artifacts:[]});
 }
 return gh(url,opts);
};
const full=await githubReconcile(DB,githubSnapshot,bulk);assert.equal(full.runs.length,15);assert.equal(bulkCalls,35,'including final branch fence for disappearance of old run');
total=16;bulkCalls=0;await assert.rejects(githubReconcile(DB,githubSnapshot,bulk),/too large/);assert.equal(bulkCalls,4);


const before=await nativeStatus(env);assert.equal(before.sources[1].status,'needs_setup');
const jobs=await queueNative(env,['github','drive','cloudflare'],123);
assert.deepEqual(jobs.map(x=>x.status),['queued','needs_setup','needs_setup']);assert.equal((await queueNative(env,['github'],123))[0].status,'pending');
const base='https://pidailey.test',origin='https://pidailey.github.io',proof=Buffer.alloc(32,7).toString('base64url');
const h=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('hex');
raw.prepare('INSERT INTO owner_key(id,salt,verifier) VALUES(1,?,?)').run('test',await h(proof));
const req=(p,method='GET',body,headers={},ctx)=>worker.fetch(new Request(base+p,{method,headers:{origin,...headers,...(method==='POST'?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env,ctx);
assert.equal((await req('/api/native-sync')).status,401);
assert.equal((await req('/api/native-sync','POST',{source:'all'})).status,401);
const auth=await(await req('/auth/unlock','POST',{proof})).json();
const headers={authorization:'Bearer '+auth.token};
assert.equal((await req('/api/native-sync','POST',{source:'all',apiKey:'not allowed'},headers)).status,400);
assert.equal((await req('/api/native-sync','POST',{source:'arbitrary'},headers)).status,400);
assert.equal((await req('/api/native-sync','POST',{source:'all'},{...headers,origin:'https://evil.test'})).status,403);
assert.equal((await req('/api/native-sync','GET',null,headers)).status,200);
assert.equal((await req('/api/native-sync','POST',{source:'all'},headers)).status,202);
// Verify actual queue processing through the Worker entry point using fake provider.
const saved=globalThis.fetch;globalThis.fetch=gh;
try{await processInbox(env)}finally{globalThis.fetch=saved}
assert.equal(raw.prepare("SELECT status FROM sync_inbox WHERE id='native:github:123'").get().status,'done');
const legacyAt=new Date().toISOString();
raw.prepare("INSERT INTO sync_inbox(id,payload,status,created,updated,attempts,failure_kind) VALUES('native:github:legacy-terminal','{}','failed',?,?,3,'transient')").run(legacyAt,legacyAt);
let legacyCooldown=(await queueNative(env,['github'],124))[0];
assert.equal(legacyCooldown.status,'deferred_backoff');assert.equal(Date.parse(legacyCooldown.nextAttempt),Date.parse(legacyAt)+30*60000);
raw.prepare("DELETE FROM sync_inbox WHERE id='native:github:legacy-terminal'").run();

// A long older provider horizon must survive more than forty newer expired
// native/webhook failures, and protect previously queued signed webhook work.
const windowNow=Date.now(),atWindow=ms=>new Date(windowNow+ms).toISOString();
const futureWindow=atWindow(3*60*60000),expiredWindow=atWindow(-60*60000),oldWindow=atWindow(-5*60*60000);
const insertWindow=raw.prepare("INSERT INTO sync_inbox(id,payload,status,created,updated,next_attempt,attempts,failure_kind) VALUES(?,?,?,?,?,?,?,?)");
insertWindow.run('native:github:window-old','{}','failed',oldWindow,oldWindow,futureWindow,3,'transient');
for(let i=0;i<42;i++){const recent=atWindow(-2*60*60000+i*1000);insertWindow.run((i%2?'github:':'native:github:')+'window-'+i,'{}','failed',recent,recent,expiredWindow,3,'transient')}
insertWindow.run('github:window-ready',JSON.stringify({github:{sha,runs:['example']}}),'pending',oldWindow,oldWindow,null,0,null);
const latestWindow=(await nativeStatus(env,['github'])).sources[0];
assert.equal(latestWindow.status,'done');assert.equal(latestWindow.cooldownUntil,futureWindow);
assert.equal((await queueNative(env,['github'],'window-guard'))[0].nextAttempt,futureWindow);
let forbiddenReads=0;globalThis.fetch=async()=>{forbiddenReads++;throw Error('Cooldown must prevent provider fetch')};
try{await processInbox(env)}finally{globalThis.fetch=saved}
assert.equal(forbiddenReads,0);
assert.deepEqual({...raw.prepare("SELECT status,next_attempt,attempts FROM sync_inbox WHERE id='github:window-ready'").get()},{status:'pending',next_attempt:futureWindow,attempts:0});
raw.prepare("DELETE FROM sync_inbox WHERE id LIKE 'native:github:window-%' OR id LIKE 'github:window-%'").run();
assert.equal((await nativeStatus(env,['github'])).sources[0].cooldownUntil,null);
// Invalid explicit timestamp must not erase a valid legacy failed cooldown;
// pending malformed timestamps have no invented retry horizon.
insertWindow.run('github:window-invalid-failed','{}','failed',legacyAt,legacyAt,'not-a-date',3,'transient');
insertWindow.run('github:window-invalid-pending','{}','pending',legacyAt,legacyAt,'not-a-date',0,'transient');
assert.equal(Date.parse((await nativeStatus(env,['github'])).sources[0].cooldownUntil),Date.parse(legacyAt)+30*60000);
raw.prepare("DELETE FROM sync_inbox WHERE id LIKE 'github:window-%'").run();


assert.equal(JSON.parse(raw.prepare("SELECT payload FROM workspace WHERE id='workflow'").get().payload).runs[0].revision,2);
const obs=()=>JSON.parse(raw.prepare("SELECT payload FROM workspace WHERE id='github_observation'").get().payload);
assert.deepEqual(obs().nativeEvidence,snap.nativeEvidence);
let calls=githubCalls;const cached=await githubReconcile(DB,githubSnapshot,gh);
assert.equal(githubCalls-calls,1);assert.equal(cached.runs[0].minutes,8);assert.deepEqual(cached.nativeEvidence,snap.nativeEvidence);
// Immutable run tree on unrelated commit: metadata-only refresh, no raw reads.
const nextHead='8'.repeat(40);let sameTreeReads=0;
const sameTree=async(url,opts)=>{sameTreeReads++;if(url.endsWith('/git/ref/heads/main'))return fake({ref:'refs/heads/main',object:{sha:nextHead,type:'commit'}});if(url.endsWith('/git/commits/'+nextHead))return fake({sha:nextHead,tree:{sha:rootTree}});assert(!url.includes('raw.githubusercontent.com'));return gh(url,opts)};
const unchanged=await githubReconcile(DB,githubSnapshot,sameTree);
assert.equal(sameTreeReads,3);assert.equal(unchanged.githubHead,nextHead);assert.equal(unchanged.runs[0].revision,2);
// A configured scope-only token is never attached to arbitrary hosts, nor
// retried anonymously after a denied read. Immutable file content uses the
// same authenticated API transport and exact ref; no raw-host token.
const metadata={id:1510420184,owner:{id:316597086},full_name:'pidailey/workflow'};
const fixtureToken='github_pat_'+'x'.repeat(40);let tokenReads=0;
const scoped=githubTransport({GITHUB_READ_TOKEN:fixtureToken},async(url,opts)=>{
 tokenReads++;const u=new URL(url);assert.equal(u.origin,'https://api.github.com');assert.equal(opts.headers.Authorization,'Bearer '+fixtureToken);assert.equal(opts.redirect,'error');
 if(u.pathname==='/repositories/1510420184')return fake(metadata);assert(u.pathname.startsWith('/repos/pidailey/workflow/'));
 if(u.pathname.includes('/contents/')){assert.equal(u.searchParams.get('ref'),sha);assert.equal(opts.headers.Accept,'application/vnd.github.raw+json')}
 return fake({},403);
});
assert.throws(()=>githubTransport({GITHUB_READ_TOKEN:'arbitrary-token'},gh),/credentials/);
assert.throws(()=>scoped('https://example.test/x'),/Unexpected/);
assert.equal((await scoped('https://raw.githubusercontent.com/pidailey/videoworkflow/'+sha+'/runs/example/state.json')).status,403);assert.equal(tokenReads,2);
await assert.rejects(githubReconcile(DB,githubSnapshot,scoped),/HTTP 403/);assert.equal(tokenReads,3);
// An explicitly provisioned compatibility token is used only if the
// preferred credential is absent. No retries/switching on denial; no writes,
// arbitrary repo paths, query injection or authentication to raw hosts.
const fallbackToken='github_pat_'+'f'.repeat(40),seenTokens=[];
const fixedFetch=async(url,opts)=>{const u=new URL(url);seenTokens.push({url:u.href,auth:opts.headers.Authorization,method:opts.method});assert.equal(u.origin,'https://api.github.com');assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');if(u.pathname==='/repositories/1510420184')return fake(metadata);assert(u.pathname.startsWith('/repos/pidailey/workflow/'));return fake({},403)};
const compat=githubTransport({GITHUB_TOKEN:fallbackToken},fixedFetch);
assert.equal((await compat('https://api.github.com/repos/pidailey/videoworkflow/git/ref/heads/main')).status,403);
assert.equal(seenTokens.at(-1).auth,'Bearer '+fallbackToken);
await assert.rejects(githubReconcile(DB,githubSnapshot,compat),/HTTP 403/);assert.equal(seenTokens.length,3);
const primary=githubTransport({GITHUB_READ_TOKEN:fixtureToken,GITHUB_TOKEN:fallbackToken},fixedFetch);
assert.equal((await primary('https://api.github.com/repos/pidailey/videoworkflow/git/commits/'+sha)).status,403);
assert.equal(seenTokens.at(-1).auth,'Bearer '+fixtureToken);
assert.throws(()=>githubTransport({GITHUB_READ_TOKEN:'invalid',GITHUB_TOKEN:fallbackToken},fixedFetch),/credentials/);
assert.throws(()=>githubTransport({GITHUB_TOKEN:'invalid'},fixedFetch),/credentials/);
for(const url of ['https://api.github.com/repos/pidailey/videoworkflow/git/refs','https://api.github.com/repos/other/videoworkflow/git/ref/heads/main','https://api.github.com/repos/pidailey/videoworkflow/git/trees/'+sha+'?recursive=1','https://api.github.com/repos/pidailey/videoworkflow/contents/runs/example/state.json','https://raw.githubusercontent.com/pidailey/videoworkflow/main/runs/example/state.json'])assert.throws(()=>compat(url),/Unexpected/);
assert.throws(()=>compat('https://api.github.com/repos/pidailey/videoworkflow/git/ref/heads/main',{method:'POST'}),/Unexpected/);
assert.throws(()=>compat('https://api.github.com/repos/pidailey/videoworkflow/git/ref/heads/main',{body:'x'}),/Unexpected/);
assert.equal(seenTokens.length,5);
let anonymous=0;const anon=githubTransport({},async(url,opts)=>{anonymous++;if(new URL(url).pathname==='/repositories/1510420184')return fake(metadata);assert.equal(new URL(url).origin,'https://raw.githubusercontent.com');assert(url.includes('/pidailey/workflow/'));assert(!Object.hasOwn(opts.headers,'authorization')&&!Object.hasOwn(opts.headers,'Authorization'));assert.equal(opts.method,'GET');return fake({})});
await anon('https://raw.githubusercontent.com/pidailey/videoworkflow/'+sha+'/runs/example/artifacts.json',{headers:{Authorization:'not-forwarded'}});assert.equal(anonymous,2);

let invalidCalls=0;
const invalidRepo=githubTransport({},async()=>{invalidCalls++;return fake({...metadata,id:1234})});
await assert.rejects(invalidRepo('https://api.github.com/repos/pidailey/workflow/git/ref/heads/main'),/identity/);assert.equal(invalidCalls,1);
// A mismatched saved run revision cannot reuse the proof.
const oldObservation=obs(),oldMarker={...oldObservation,nativeEvidence:{...oldObservation.nativeEvidence}};
delete oldMarker.nativeEvidence.creativeProjection;
raw.prepare("UPDATE workspace SET payload=? WHERE id='github_observation'").run(JSON.stringify(oldMarker));
calls=githubCalls;const revalidated=await githubReconcile(DB,githubSnapshot,gh);assert.equal(githubCalls-calls,6);assert.equal(revalidated.nativeEvidence.creativeProjection,4);
const mismatch={...oldObservation,runs:[{run:'example',revision:1}]};
raw.prepare("UPDATE workspace SET payload=? WHERE id='github_observation'").run(JSON.stringify(mismatch));
calls=githubCalls;await githubReconcile(DB,githubSnapshot,gh);assert.equal(githubCalls-calls,6);
raw.prepare("UPDATE workspace SET payload=? WHERE id='github_observation'").run(JSON.stringify(oldObservation));
// Same run and revision but changed projection fails the content digest check.
const oldWorkflow=raw.prepare("SELECT payload FROM workspace WHERE id='workflow'").get().payload;
const changed=JSON.parse(oldWorkflow);changed.runs[0].topic='changed cache';
raw.prepare("UPDATE workspace SET payload=? WHERE id='workflow'").run(JSON.stringify(changed));
calls=githubCalls;const reread=await githubReconcile(DB,githubSnapshot,gh);assert.equal(githubCalls-calls,6);assert.equal(reread.runs[0].topic,data.topic);
raw.prepare("UPDATE workspace SET payload=? WHERE id='workflow'").run(oldWorkflow);

// A previous release's same-HEAD snapshot may omit the newly supported field.
// A freshly stamped complete coordinator projection upgrades once, then the
// existing same-HEAD immutability guard rejects replacement-by-different-data.
const preservedObs=obs(),preservedWorkflow=raw.prepare("SELECT payload,updated FROM workspace WHERE id='workflow'").get();
const legacyObs={...preservedObs,nativeEvidence:{...preservedObs.nativeEvidence}};
delete legacyObs.creativeProjection;delete legacyObs.nativeEvidence.creativeProjection;
raw.prepare("UPDATE workspace SET payload=? WHERE id='github_observation'").run(JSON.stringify(legacyObs));
const ingestCreative=async(id,runs)=>{
 const at=new Date().toISOString();
 raw.prepare("INSERT INTO sync_inbox(id,payload,status,created,updated) VALUES(?,?,'pending',?,?)").run(id,JSON.stringify({githubHead:sha,observedAt:at,runs,qa:{},syncNote:'synthetic creative projection'}),at,at);
 await processInbox(env);
 return raw.prepare('SELECT status FROM sync_inbox WHERE id=?').get(id).status;
};
assert.equal(await ingestCreative('coord-creative-upgrade',[authoritative.runs[0]]),'done');
const upgrade=JSON.parse(raw.prepare("SELECT payload FROM workspace WHERE id='workflow'").get().payload);
assert.deepEqual(upgrade.runs[0].creative,projected.creative);
assert.equal(obs().creativeProjection,4);assert(!obs().nativeEvidence);
assert.equal(await ingestCreative('coord-creative-change',[{...authoritative.runs[0],creative:{...projected.creative,palette:['#111111','#EEEEEE']}}]),'done');
assert.deepEqual(JSON.parse(raw.prepare("SELECT payload FROM workspace WHERE id='workflow'").get().payload).runs[0].creative,projected.creative);
assert.equal(await ingestCreative('coord-creative-private',[{...authoritative.runs[0],creative:{...projected.creative,privateReference:'synthetic'}}]),'failed');
assert.deepEqual(JSON.parse(raw.prepare("SELECT payload FROM workspace WHERE id='workflow'").get().payload).runs[0].creative,projected.creative);
raw.prepare("UPDATE workspace SET payload=?,updated=? WHERE id='workflow'").run(preservedWorkflow.payload,preservedWorkflow.updated);
raw.prepare("UPDATE workspace SET payload=? WHERE id='github_observation'").run(JSON.stringify(preservedObs));


// Owner-scoped credentials are needed, no secret can be set through the UI.
const privateEnv={DB,COMPOSIO_API_KEY:'test-credential-not-a-real-secret',COMPOSIO_USER_ID:'verified-owner',CLOUDFLARE_ACCOUNT_ID:'1'.repeat(32),CLOUDFLARE_CONNECTION_ID:'cloudflare_test'};
raw.prepare('INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)').run(profile.id,profile.email,'fixture-verifier','root-test','key-test','2026-01-01');
raw.prepare("INSERT INTO managed_drive_run_folders(profile,run,folder_id,root_id,status,created,updated) VALUES(?,?,?,?,'active',?,?)").run(profile.id,'example','folder','root-test','2026-01-01','2026-01-01');
const account=(toolkit,id,word_id,alias)=>({id,word_id,alias,user_id:'verified-owner',status:'ACTIVE',toolkit:{slug:toolkit}});
let missingIdentity=false,wrongOwner=false,driveFailed=false,sharedRoot=false,seen=[];
const composio=async(url,opts)=>{
 const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(opts.headers['x-api-key'],privateEnv.COMPOSIO_API_KEY);
 if(u.pathname.endsWith('/connected_accounts')){
  assert.equal(u.searchParams.get('user_ids'),'verified-owner');
  const toolkit=u.searchParams.get('toolkit_slugs');
  if(toolkit==='cloudflare')return fake({items:[account('cloudflare','ca_cf','cloudflare_test','Cloudflare')],next_cursor:null});
  if(wrongOwner)return fake({items:[{...account('googledrive','ca_test','googledrive_test','Test'),user_id:'other'}]});
  return fake({items:missingIdentity?[]:[account('googledrive','ca_test','googledrive_test','Test')],next_cursor:null});
 }
 const tool=u.pathname.split('/').at(-1),payload=JSON.parse(opts.body);seen.push(tool);
 assert.equal(payload.user_id,'verified-owner');
 assert.equal(payload.connected_account_id,tool.startsWith('CLOUDFLARE')?'ca_cf':'ca_test');
 const args=payload.arguments,ok=data=>fake({successful:true,data});
 if(tool==='GOOGLEDRIVE_GET_ABOUT')return ok({user:{emailAddress:'one@example.test'}});
 if(tool==='GOOGLEDRIVE_GET_FILE_METADATA'){assert.equal(args.fileId,'root-test');return ok({id:'root-test',name:'subhajit-workflow',mimeType:'application/vnd.google-apps.folder',ownedByMe:true,shared:sharedRoot,trashed:false})}
 if(tool==='GOOGLEDRIVE_LIST_PERMISSIONS'){assert.equal(args.fileId,'root-test');return ok({permissions:[{id:'test-owner',type:'user',role:'owner',emailAddress:'one@example.test'}]})}
 if(tool==='GOOGLEDRIVE_FIND_FILE'){
  if(driveFailed)return fake({error:'unavailable'},503);
  if(args.q.includes("'root-test' in parents"))return ok({files:[{id:'folder',name:'example',parents:['root-test'],mimeType:'application/vnd.google-apps.folder'}]});
  assert(args.q.includes("'folder' in parents"));return ok({files:[{id:'file',name:'Artifact',parents:['folder'],webViewLink:'https://drive.google.com/file/d/file/view'}, {id:'key-ignored',name:'key.txt',parents:['folder']},{id:'previous-key-ignored',name:'key.subhajitkey',parents:['folder']},{id:'new-key-ignored',name:'auth.subhajitkey',parents:['folder']},{id:'duplicate-key-ignored',name:'AUTH (1).SUBHAJITKEY',parents:['folder']}]});
 }
 const rest=result=>ok({success:true,result});
 if(tool==='CLOUDFLARE_QUERY_GRAPHQL_ANALYTICS'){if(args.query.includes('scriptName:'))assert(args.query.includes('scriptName:"console"'));
  if(args.query.includes('d1Analytics'))return ok(d1Payload());
  return ok({errors:null,data:{viewer:{accounts:[{workersInvocationsAdaptive:workerGroups??[{sum:{requests:10,errors:0,subrequests:1},quantiles:{cpuTimeP50:1000,cpuTimeP99:2000},dimensions:{datetimeHour:'2026-12-25T00:00:00Z',status:'success'}}]}]}}});
 }
 if(tool==='CLOUDFLARE_LIST_WORKERS')return rest([{name:'console',subdomain:{}}]);
 if(tool==='CLOUDFLARE_LIST_D1_DATABASES')return rest(d1Sizes.map((_,i)=>({uuid:'db'+i})));
 if(tool==='CLOUDFLARE_GET_D1_DATABASE')return rest({uuid:args.database_id,name:'DB',file_size:d1Sizes[Number(args.database_id.slice(2))],num_tables:12,running_in_region:'APAC'});
 if(tool==='CLOUDFLARE_LIST_WORKER_DEPLOYMENTS'){assert.equal(args.script_name,'console');return rest({deployments:[]})}
 if(tool==='CLOUDFLARE_MANAGE_WORKER_SCHEDULES'){assert.equal(args.script_name,'console');assert(!('schedules' in args));return rest({schedules:[{cron:'*/2 * * * *'}]})}
 if(tool==='CLOUDFLARE_GET_ACCOUNT_BUILD_LIMITS')return rest({has_reached_build_minutes_limit:false});
 throw Error('Unexpected tool '+tool);
};
let workerGroups;
let d1Sizes=[147456],d1Days=[],d1AccountsOverride=null;
const d1Payload=()=>({errors:null,data:{viewer:{accounts:d1AccountsOverride??[{d1AnalyticsAdaptiveGroups:d1Days}]}}});
const d=await driveReconcile(privateEnv,[data],composio);assert.equal(d.roster.length,1);assert.equal(d.drives[0].files.length,2);
sharedRoot=true;const shared=await driveReconcile(privateEnv,[data],composio);assert.equal(shared.failed,1);assert.equal(shared.drives.length,0);sharedRoot=false;
driveFailed=true;const partial=await driveReconcile(privateEnv,[data],composio);assert.equal(partial.roster.length,1);assert.equal(partial.drives.length,0);assert.equal(partial.failed,1);
wrongOwner=true;await assert.rejects(driveReconcile(privateEnv,[data],composio),/unexpected account scope/);wrongOwner=false;
missingIdentity=true;const empty=await driveReconcile(privateEnv,[data],composio);assert.equal(empty.roster.length,0);
const cf=await cloudflareReconcile(privateEnv,composio);assert.equal(cf.workers.last24h.requests,10);assert.equal(cf.workers.last24h.cpuP99Ms,2);assert.equal(cf.d1.items[0].tables,12);
assert(!JSON.stringify(cf).includes(privateEnv.COMPOSIO_API_KEY));assert(!JSON.stringify(d).includes(privateEnv.COMPOSIO_API_KEY));
// Dedicated direct token uses only provider metadata GET endpoints + read-only GraphQL.
const accountId='2'.repeat(32),dbId='12345678-0000-0000-0000-000000000000',directEnv={DB,CLOUDFLARE_READ_TOKEN:'test-metadata-only-token-not-real',CLOUDFLARE_ACCOUNT_ID:accountId},paths=[];
const direct=async(url,opts)=>{
 const u=new URL(url),root='/client/v4/accounts/'+accountId;
 assert.equal(u.origin,'https://api.cloudflare.com');assert.equal(opts.headers.Authorization,'Bearer '+directEnv.CLOUDFLARE_READ_TOKEN);paths.push(u.pathname);
 const rest=result=>fake({success:true,result});
 if(u.pathname==='/client/v4/graphql'){
  assert.equal(opts.method,'POST');const {query,variables}=JSON.parse(opts.body);assert.equal(variables.a,accountId);assert(query.startsWith('query '));if(query.includes('scriptName:'))assert(query.includes('scriptName:"console"'));
  if(query.includes('d1Analytics'))return fake(d1Payload());
  return fake({errors:null,data:{viewer:{accounts:[{workersInvocationsAdaptive:workerGroups??[{sum:{requests:25,errors:1,subrequests:2},quantiles:{cpuTimeP50:3000,cpuTimeP99:5000},dimensions:{datetimeHour:'2026-12-25T00:00:00Z',status:'success'}}]}]}}});
 }
 assert.equal(opts.method,'GET');assert(!opts.body);assert(u.pathname.startsWith(root+'/'));
 if(u.pathname===root+'/workers/workers')return rest([{name:'console',subdomain:{}}]);
 const ids=d1Sizes.map((_,i)=>dbId.slice(0,-2)+String(i).padStart(2,'0'));
 if(u.pathname===root+'/d1/database')return rest(ids.map(uuid=>({uuid})));
 if(ids.some(id=>u.pathname===root+'/d1/database/'+id)){const id=u.pathname.split('/').at(-1);return rest({uuid:id,name:'DB',file_size:d1Sizes[ids.indexOf(id)],running_in_region:'APAC'})}
 if(u.pathname===root+'/workers/scripts/console/deployments')return rest({deployments:[]});
 if(u.pathname===root+'/workers/scripts/console/schedules')return rest({schedules:[{cron:'*/2 * * * *'}]});
 if(u.pathname===root+'/builds/account/limits')return rest({has_reached_build_minutes_limit:false});
 throw Error('Unrecognized metadata endpoint '+u.pathname);
};
const directStatus=await nativeStatus(directEnv);
assert.equal(directStatus.sources[1].status,'needs_setup');assert.equal(directStatus.sources[2].configured,true);
const directStats=await cloudflareReconcile(directEnv,direct);
assert.equal(directStats.workers.last24h.requests,25);assert.equal(directStats.d1.items[0].tables,null);assert.equal(directStats.sources.provider,'Direct scoped metadata API');
assert(!JSON.stringify(directStats).includes(directEnv.CLOUDFLARE_READ_TOKEN));
assert(paths.every(x=>!x.endsWith('/query')&&!x.includes('/secrets')));
const missing={requests:null,errors:null,subrequests:null,cpuP50Ms:null,cpuP99Ms:null};
const knownZero={requests:0,errors:0,subrequests:0,cpuP50Ms:0,cpuP99Ms:0};
const mixed={requests:0,errors:null,subrequests:null,cpuP50Ms:0,cpuP99Ms:null};
for(const [groups,expected] of [
 [[],missing],
 [[{sum:{requests:0,errors:0,subrequests:0},quantiles:{cpuTimeP50:0,cpuTimeP99:0},dimensions:{datetimeHour:'2026-12-25T00:00:00Z',status:'success'}}],knownZero],
 [[{sum:{requests:0,errors:'0',subrequests:-1},quantiles:{cpuTimeP50:0,cpuTimeP99:'12'},dimensions:{datetimeHour:'2026-12-25T00:00:00Z',status:'success'}}],mixed],
 [[{dimensions:{datetimeHour:'2026-12-25T00:00:00Z',status:'success'}}],missing],
]){
 workerGroups=groups;
 for(const [sourceEnv,fetcher,provider] of [[directEnv,direct,'Direct scoped metadata API'],[privateEnv,composio,'Composio read-only tools']]){
  const observation=await cloudflareReconcile(sourceEnv,fetcher);
  assert.equal(observation.sources.provider,provider);
  for(const scope of ['today','last24h','studio'])assert.deepEqual(observation.workers[scope],expected);
  assert.equal(observation.workers.hourly.length,groups.length);
  assert.equal(observation.workers.outcomes.length,groups.length);
  if(groups.length){
   const {time,...point}=observation.workers.hourly[0];assert.deepEqual(point,expected);
   assert.deepEqual(observation.workers.outcomes[0],{status:'success',requests:expected.requests,errors:expected.errors})
  }
  const projected=projectCloudflare({payload:JSON.stringify(observation),updated:observation.checkedAt});
  for(const scope of ['today','last24h','studio'])assert.deepEqual(projected.workers[scope],expected);
  assert.equal(projected.sources.provider,provider);
 }
}
workerGroups=undefined;
console.log('PASS: Cloudflare direct and Composio fallback missing/invalid groups stay unknown, measured zero preserved in shared projection; no invented traffic.');
// Missing or malformed D1 sizes cannot be silently added as zero/offsets.
for(const [sizes,want,items] of [[[0],0,[0]],[[147456,2],147458,[147456,2]],[[147456,null],null,[147456,null]],[[147456,undefined],null,[147456,null]],[[147456,-1],null,[147456,null]],[[147456,'2'],null,[147456,null]],[[],0,[]]]){
 d1Sizes=sizes;
 for(const [sourceEnv,fetcher] of [[directEnv,direct],[privateEnv,composio]]){
  const observation=await cloudflareReconcile(sourceEnv,fetcher);
  assert.equal(observation.d1.storageBytes,want);assert.deepEqual(observation.d1.items.map(x=>x.storageBytes),items);
  const projected=projectCloudflare({payload:JSON.stringify(observation),updated:observation.checkedAt});assert.equal(projected.d1.storageBytes,want);assert.deepEqual(projected.d1.items.map(x=>x.storageBytes),items);
 }
}
d1Sizes=[147456];d1Days=[{dimensions:{date:'2026-12-25',databaseId:'db0'},sum:{readQueries:0,writeQueries:'3',rowsRead:-1,rowsWritten:4,unexpected:7},quantiles:{queryBatchTimeMsP90:'9'}}];
for(const [sourceEnv,fetcher] of [[directEnv,direct],[privateEnv,composio]]){
 const observation=await cloudflareReconcile(sourceEnv,fetcher),{date,database,...metrics}=observation.d1.days[0];
 assert.deepEqual(metrics,{readQueries:0,writeQueries:null,rowsRead:null,rowsWritten:4,p90Ms:null});
 d1AccountsOverride=[{d1AnalyticsAdaptiveGroups:[]},{d1AnalyticsAdaptiveGroups:[]}];
 await assert.rejects(cloudflareReconcile(sourceEnv,fetcher),/Incomplete Cloudflare inventory/);d1AccountsOverride=null;
}
d1Days=[];console.log('PASS: D1 missing or invalid sizes remain unknown, true zero retained, numeric metrics bounded and ambiguous GraphQL account rejected.');

// A missing optional privilege must not discard the independently verified
// analytics. Retain only previously pinned observations with exact timestamps.
const putCF=raw.prepare("INSERT INTO workspace(id,payload,updated) VALUES('cloudflare_stats',?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated");
putCF.run(JSON.stringify(directStats),directStats.checkedAt);
let deniedReads=0;
const partialFetcher=(url,opts)=>new URL(url).pathname.endsWith('/builds/account/limits')||new URL(url).pathname.endsWith('/schedules')?(deniedReads++,fake({secret:'provider-private-error'},403)):direct(url,opts);
const cfPartial=await cloudflareReconcile(directEnv,partialFetcher);
assert.equal(deniedReads,2);assert.equal(cfPartial.partial,true);
assert.equal(cfPartial.workers.last24h.requests,25);
assert.equal(cfPartial.sections.build.status,'retained');assert.equal(cfPartial.sections.build.observedAt,directStats.checkedAt);
assert.equal(cfPartial.sections.cron.status,'retained');assert.deepEqual(cfPartial.cron,JSON.parse(JSON.stringify(directStats.cron)));assert.deepEqual(cfPartial.build,JSON.parse(JSON.stringify(directStats.build)));
const cfProjected=projectCloudflare({payload:JSON.stringify(cfPartial),updated:cfPartial.checkedAt});
assert.equal(cfProjected.partial,true);assert.equal(cfProjected.sections.cron.httpStatus,403);
assert(!Object.hasOwn(cfProjected,'identity'));assert(!JSON.stringify(cfProjected).includes('provider-private-error'));
putCF.run(JSON.stringify({...directStats,identity:'different-account'}),directStats.checkedAt);
const cfUnpinned=await cloudflareReconcile(directEnv,partialFetcher);
assert.equal(cfUnpinned.sections.cron.status,'unavailable');assert.equal(cfUnpinned.cron,undefined);assert.equal(cfUnpinned.build,undefined);
const unpinnedProjected=projectCloudflare({payload:JSON.stringify(cfUnpinned),updated:cfUnpinned.checkedAt});
assert(!Object.hasOwn(unpinnedProjected,'cron'));assert(!Object.hasOwn(unpinnedProjected,'build'));
putCF.run(JSON.stringify(directStats),directStats.checkedAt);
const deniedD1=await cloudflareReconcile(directEnv,(url,opts)=>new URL(url).pathname.endsWith('/d1/database')?fake({},403):direct(url,opts));
assert.equal(deniedD1.sections.d1Inventory.status,'retained');assert.equal(deniedD1.sections.d1Analytics.status,'ok');
assert.equal(deniedD1.d1.storageBytes,directStats.d1.storageBytes);
// Full HTTP 401 rejection and the one-read preflight are covered below
// through the actual inbox processor, including durable cooldown and retention.
await assert.rejects(cloudflareReconcile(directEnv,async()=>fake({error:'denied'},403)),/Provider returned HTTP 403/);
// Historical terminal authorization failures back off the Cloudflare lane only.
const blockedAt=new Date().toISOString();
raw.prepare("INSERT INTO sync_inbox(id,payload,status,created,updated,attempts,failure_kind) VALUES('native:cloudflare:denied','{}','failed',?,?,1,'permission')").run(blockedAt,blockedAt);
const cfCooldown=(await queueNative(directEnv,['cloudflare'],'permission-guard'))[0];assert.equal(cfCooldown.status,'deferred_backoff');assert.equal(Date.parse(cfCooldown.nextAttempt),Date.parse(blockedAt)+30*60000);
assert.equal((await nativeStatus(directEnv,['cloudflare'])).sources[0].failureKind,'permission');
raw.prepare("DELETE FROM sync_inbox WHERE id='native:cloudflare:denied'").run();
// Exercise the actual inbox processor, preserving the prior metrics and
// persisting a terminal denial's horizon rather than retrying aggressively.
const beforeDenied=raw.prepare("SELECT payload,updated FROM workspace WHERE id='cloudflare_stats'").get();
assert.equal((await queueNative(directEnv,['cloudflare'],'live-denial'))[0].status,'queued');
let deniedCalls=0;globalThis.fetch=async()=>{deniedCalls++;return fake({secret:'private-denial'},401)};
try{await processInbox(directEnv)}finally{globalThis.fetch=saved}
const deniedRecord=raw.prepare("SELECT status,result,next_attempt,failure_kind FROM sync_inbox WHERE id='native:cloudflare:live-denial'").get();
assert.equal(deniedCalls,1);assert.equal(deniedRecord.status,'failed');assert.equal(deniedRecord.failure_kind,'permission');
assert.match(deniedRecord.result,/Provider access denied \(HTTP 401\)/);
assert(!deniedRecord.result.includes('private-denial'));assert(Date.parse(deniedRecord.next_attempt)>Date.now());
assert.deepEqual(raw.prepare("SELECT payload,updated FROM workspace WHERE id='cloudflare_stats'").get(),beforeDenied);
assert.equal((await queueNative(directEnv,['cloudflare'],'next-denied'))[0].status,'deferred_backoff');
raw.prepare("DELETE FROM sync_inbox WHERE id='native:cloudflare:live-denial'").run();
raw.prepare("DELETE FROM workspace WHERE id='cloudflare_stats'").run();
console.log('PASS: optional Cloudflare permission failures preserve only pinned prior data, unknown stays unknown, total denial uses one read and bounded source-local cooldown.');

console.log('PASS: native GitHub exact commit, independent queue, owner-only routes, source-specific setup gating, owner-scoped Drive reconciliation, partial retention, provider metrics normalization and secret isolation.');

// Same slug and revision after recreation must not attach the new creator to an old saved run.
{
 const raw=new DatabaseSync(':memory:');raw.exec("CREATE TABLE workspace(id TEXT PRIMARY KEY,payload TEXT,updated TEXT); CREATE TABLE sync_inbox(id TEXT,status TEXT,next_attempt TEXT,updated TEXT,failure_kind TEXT);");
 const db={prepare(sql){const p=raw.prepare(sql);return {bind(...args){return {first:async()=>p.get(...args)}}}}};
 const stamp=new Date().toISOString(),newStamp=new Date(Date.now()+1000).toISOString(),runs=[{run:'same_slug',revision:1}],pOld=JSON.stringify({runs:[{...runs[0],topic:'old'}]}),pNew=JSON.stringify({runs:[{...runs[0],topic:'new'}]}),put=raw.prepare('INSERT INTO workspace VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated');
 put.run('workflow',pOld,stamp);put.run('github_observation',JSON.stringify({sha:'a'.repeat(40),observedAt:stamp,source:'native',runs}),stamp);assert.equal((await runFreshness(db,runs,{payload:pOld,updated:stamp})).source_head,'a'.repeat(40));
 put.run('workflow',pNew,newStamp);put.run('github_observation',JSON.stringify({sha:'b'.repeat(40),observedAt:newStamp,source:'native',runs}),newStamp);assert.equal((await runFreshness(db,runs,{payload:pOld,updated:stamp})).source_head,undefined);assert.equal((await runFreshness(db,runs,{payload:pNew,updated:newStamp})).source_head,'b'.repeat(40));
 put.run('workflow',pNew,stamp);assert.equal((await runFreshness(db,runs,{payload:pNew,updated:stamp})).source_head,undefined);assert.equal((await runFreshness(db,runs)).source_head,undefined);raw.close();
 console.log('PASS coherent native source head; stale same-revision run cannot borrow recreated identity.');
}

// Daily native history retention is a bounded time-slot-only FIFO. Preserve
// the latest request, latest nonpartial success, active work, cooldowns and
// signed delivery/reconciliation replay guards even if very old.
{
 const local=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())local.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const db={prepare(sql){const p=local.prepare(sql);return {bind(...args){return {run:async()=>({meta:p.run(...args)}),first:async()=>p.get(...args)}}}}};
 const at=Date.now(),old=new Date(at-3*864e5).toISOString(),older=new Date(at-4*864e5).toISOString(),recent=new Date(at-3600000).toISOString(),future=new Date(at+3600000).toISOString(),cutoff=new Date(at-864e5).toISOString(),stamp=new Date(at).toISOString();
 const insert=local.prepare("INSERT INTO sync_inbox(id,payload,status,created,updated,result,next_attempt,failure_kind) VALUES(?,'{}',?,?,?,?,?,?)");
 const row=(id,status,created=old,updated=created,result='{"ok":true}',next=null,failure=null)=>insert.run(id,status,created,updated,result,next,failure);
 const ids=()=>new Set(local.prepare("SELECT id FROM sync_inbox").all().map(x=>x.id));
 row('native:github:1','done',older);row('native:github:2','failed',older);
 row('native:github:3','done',old);row('native:github:4','done',old); // tied latest full successes
 row('native:github:5','done',recent,recent,'{"partial":true}');
 row('native:github:6','failed',recent);
 row('native:drive:1','failed',older);row('native:drive:2','done',old,old,'{"partial":true}');
 row('native:drive:3','pending',older);row('native:drive:4','processing',older);
 row('native:drive:5','failed',older,older,'{}',future,'transient');
 row('native:drive:6','failed',older,older,'{}','unknown-time','transient');
 row('native:drive:7','done',older,recent);
 row('native:drive:8','done','unknown-time',older);
 row('native:cloudflare:1','done',older);row('native:cloudflare:2','done',old);
 row('native:cloudflare:3','failed',recent,recent,'{}',future,'permission');
 row('native:github:action-removal-deadbeef','failed',older);row('github:delivery','done',older);row('snapshot:sequence','done',older);row('coordinator:seed','failed',older);
 row('native:drive:bad-id','done',older); // not an ordinary numeric slot
 const candidates=local.prepare(NATIVE_RETENTION_SELECT).all(cutoff,cutoff,stamp,384).map(x=>x.id);
 assert.deepEqual(candidates,['native:github:1','native:github:2','native:drive:1','native:cloudflare:1'].sort());
 assert.equal(await pruneNativeSyncHistory(db,at),4);
 const kept=ids();for(const id of ['native:github:3','native:github:4','native:github:5','native:github:6','native:drive:2','native:drive:3','native:drive:4','native:drive:5','native:drive:6','native:drive:7','native:drive:8','native:cloudflare:2','native:cloudflare:3','native:github:action-removal-deadbeef','github:delivery','snapshot:sequence','coordinator:seed','native:drive:bad-id'])assert(kept.has(id),id);
 // The batch is at most 384 regardless of backlog and selects oldest first.
 for(let i=1000;i<1400;i++)row('native:cloudflare:'+i,'failed',older);
 assert.equal(await pruneNativeSyncHistory(db,at),384);
 assert(!ids().has('native:cloudflare:1000'));assert(ids().has('native:cloudflare:1399'));
 assert.equal(await pruneNativeSyncHistory(db,at),16);
 local.close();
 console.log('PASS bounded native retention: preserves latest and complete success, partial/active/cooldown/replay jobs, rejects malformed times, FIFO batch cap.');
}
