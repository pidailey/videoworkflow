import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';
import worker,{statusFor,validateSnapshot} from '../worker/studio.js';
const raw=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const DB={prepare(sql){const prep=raw.prepare(sql);const bind=(...a)=>({first:async()=>prep.get(...a),all:async()=>({results:prep.all(...a)}),run:async()=>({meta:prep.run(...a)})});return {bind,...bind()}},batch:async items=>{raw.exec('BEGIN');try{for(const i of items)await i.run();raw.exec('COMMIT')}catch(e){raw.exec('ROLLBACK');throw e}}};
const base='https://pidailey-studio.test';
const call=async(path,method='GET',payload,actor='owner',origin=base)=>{let headers={};if(actor)headers['oai-authenticated-user-id']=actor;if(method==='POST')headers.origin=origin;return worker.fetch(new Request(base+path,{method,headers,body:payload===undefined?undefined:JSON.stringify(payload)}),{DB})};
const s={run:'r',revision:1,topic:'Example',format:'short',steps:{'08-motion':{state:'done'},'09-render-qa':{state:'pending'},'10-package':{state:'pending'}},approvals:{render:'pending'}};
const roster=[{id:'googledrive_a',email:'first@example.com',label:'First'},{id:'googledrive_b',email:'second@example.com',label:'Second'}]; const data={runs:[s],roster,drives:[{...roster[0],files:[{name:'personal only'},{name:'key.txt'},{name:'key.subhajitkey'},{name:'auth.subhajitkey'},{name:'AUTH (1).SUBHAJITKEY'}]},{...roster[1],files:[{name:'production only'}]}],qa:{r:{checks:[]}},analytics:{status:'quota_exceeded',videos:[]}};
assert.equal(statusFor(s).waiting,'Choose rendering backend');
const old={...s,render_backend:'colab',approvals:{render:'approved'}};assert.equal(statusFor(old).waiting,'Choose rendering backend');assert.equal(statusFor(old).steps.find(x=>x.id==='09-render-qa').ready,false);const oldBlocked={...old,steps:{...old.steps,'09-render-qa':{state:'blocked'}}};assert.equal(statusFor(oldBlocked).waiting,'Choose rendering backend');const oldDone={...old,steps:{...old.steps,'09-render-qa':{state:'done'}}};assert.equal(statusFor(oldDone).steps.find(x=>x.id==='09-render-qa').state,'done');assert.notEqual(statusFor(oldDone).waiting,'Choose rendering backend');assert.throws(()=>validateSnapshot({...data,drives:[{id:'evil',email:'x',files:[]}]}));
assert.equal((await call('/api/dashboard?profile=googledrive_a','GET',undefined,null)).status,401);
assert.equal((await call('/api/sync','POST',data)).status,403);
assert.equal((await call('/api/sync','POST',data,null)).status,200);
let personal=await (await call('/api/dashboard?profile=googledrive_a')).json(),production=await (await call('/api/dashboard?profile=googledrive_b')).json();
assert.deepEqual(personal.drive.files,[{name:'personal only'}]);assert.equal(production.drive.files[0].name,'production only');assert.equal(personal.events.length,1);
// Instrument a real dashboard read. The list query returns only metadata
// for every account; the selected inventory is still loaded exactly once.
const oldPayload=raw.prepare("SELECT payload FROM drive_profiles WHERE id='googledrive_b'").get().payload;
const large=JSON.parse(oldPayload);large.files.push({name:'x'.repeat(100000)});
raw.prepare("UPDATE drive_profiles SET payload=? WHERE id='googledrive_b'").run(JSON.stringify(large));
const profileReads=[],freshnessReads=[];const originalPrepare=DB.prepare;
DB.prepare=function(sql){const stmt=originalPrepare.call(this,sql);if(sql.includes('AS accessKeyRegistered')){
 const all=stmt.all;stmt.all=async()=>{const x=await all();profileReads.push(Buffer.byteLength(JSON.stringify(x.results)));return x}
 }if(sql.includes('github_observation')||sql.includes('sync_inbox'))freshnessReads.push(sql);return stmt};
const optimized=await(await call('/api/dashboard?profile=googledrive_a')).json();
DB.prepare=originalPrepare;
assert.deepEqual(optimized.drive.files,personal.drive.files);assert.equal(optimized.profiles.length,2);assert.equal(freshnessReads.length,1);assert.equal(profileReads.length,1);
const oldRows=raw.prepare("SELECT p.id,p.email,p.label,p.payload,p.updated,k.profile IS NOT NULL AS accessKeyRegistered FROM drive_profiles p LEFT JOIN drive_access_keys k ON k.profile=p.id AND k.email=lower(p.email) WHERE p.active=1 ORDER BY p.label,p.id").all();
const oldBytes=Buffer.byteLength(JSON.stringify(oldRows));assert(profileReads[0]<oldBytes/100);
console.log('PASS: dashboard native freshness 3 -> 1 SQL, all-profile metadata row bytes '+oldBytes+' -> '+profileReads[0]);
raw.prepare("UPDATE drive_profiles SET payload=? WHERE id='googledrive_b'").run(oldPayload);
assert.equal((await (await call('/api/dashboard?profile=other')).json()).account,'googledrive_a');
let req={profile:'googledrive_a',run:'r',revision:1,kind:'render_backend',value:'better_colab_mcp',confirmed:true};
assert.equal((await call('/api/request','POST',{...req,value:'colab'})).status,400);
assert.equal((await call('/api/request','POST',{...req,revision:0})).status,409);
assert.equal((await call('/api/request','POST',req,'owner','https://attacker.test')).status,403);
assert.equal((await call('/api/request','POST',req)).status,200);
assert.equal((await call('/api/request','POST',req)).status,200);
assert.equal((await (await call('/api/dashboard?profile=googledrive_a')).json()).requests.length,1);
assert.equal((await (await call('/api/dashboard?profile=googledrive_b')).json()).requests.length,0);
assert.equal((await (await call('/api/dashboard?profile=googledrive_a','GET',undefined,'other')).json()).requests.length,0);
let pending=await (await call('/api/service/status','GET',undefined,null)).json();assert.equal(pending.requests.length,1);
assert.equal((await call('/api/service/resolve','POST',{id:pending.requests[0].id,status:'applied',result:'Recorded'},null)).status,200);
let next={...s,revision:2,steps:{...s.steps,'09-render-qa':{state:'done'}},approvals:{render:'approved'},render_backend:'better_colab_mcp'};
assert.equal((await call('/api/sync','POST',{...data,runs:[next]},null)).status,200);
assert.equal((await call('/api/sync','POST',{...data,runs:[next]},null)).status,200);
let synced=await (await call('/api/dashboard?profile=googledrive_a')).json();assert.equal(synced.events.length,3);assert.equal(synced.requests[0].status,'applied');
assert.equal((await call('/api/sync','POST',data,null)).status,400);
// Recorded legacy backend is not silently migrated. A fresh exact-revision request is allowed only before render starts.
const legacy={...old,run:'old-render',revision:10};assert.equal((await call('/api/sync','POST',{...data,runs:[next,legacy]},null)).status,200);
const legacyReq={...req,run:legacy.run,revision:10};assert.equal((await call('/api/request','POST',{...legacyReq,value:'colab'})).status,400);assert.equal((await call('/api/request','POST',{...legacyReq,revision:9})).status,409);assert.equal((await call('/api/request','POST',legacyReq)).status,200);
const legacyBlocked={...legacy,revision:11,steps:{...legacy.steps,'09-render-qa':{state:'blocked'}}};assert.equal((await call('/api/sync','POST',{...data,runs:[next,legacyBlocked]},null)).status,200);assert.equal((await call('/api/request','POST',{...legacyReq,value:'internal',revision:11})).status,200);
const legacyStarted={...legacy,revision:12,steps:{...legacy.steps,'09-render-qa':{state:'claimed'}}};assert.equal((await call('/api/sync','POST',{...data,runs:[next,legacyStarted]},null)).status,200);assert.equal((await call('/api/request','POST',{...legacyReq,revision:12})).status,409);
const legacyDone={...legacy,revision:13,steps:{...legacy.steps,'09-render-qa':{state:'done'}}};assert.equal((await call('/api/sync','POST',{...data,runs:[next,legacyDone]},null)).status,200);assert.equal((await call('/api/request','POST',{...legacyReq,revision:13})).status,409);
assert.equal((await (await call('/api/dashboard?profile=googledrive_a')).json()).workspace.runs.find(x=>x.run===legacy.run).render_backend,'colab');
// Dynamic roster: add a third account, rename the second, disconnect the first, and never mix data.
const third={id:'googledrive_c',email:'third@example.com',label:'Third'};
const nextRoster=[{...roster[1],label:'Renamed second'},third];
assert.equal((await call('/api/roster','POST',{roster:nextRoster,drives:[{...third,files:[{name:'third only'}]}]},'owner')).status,403);
assert.equal((await call('/api/roster','POST',{roster:nextRoster,drives:[{...third,files:[{name:'third only'}]}]},null)).status,200);
const switched=await (await call('/api/dashboard?profile=googledrive_a')).json();
assert.equal(switched.account,'googledrive_b');assert.equal(switched.profiles.length,2);assert(!switched.profiles.some(x=>x.id==='googledrive_a'));
assert.equal(switched.drive.files[0].name,'production only');assert.equal(switched.profiles.find(x=>x.id==='googledrive_b').label,'Renamed second');
assert.equal((await (await call('/api/dashboard?profile=googledrive_c')).json()).drive.files[0].name,'third only');
assert.equal((await call('/api/request','POST',{...req,revision:2})).status,400);
assert.equal((await call('/api/roster','POST',{roster:nextRoster,drives:[{id:'googledrive_a',email:'first@example.com',files:[]}]},null)).status,400);
assert.equal((await call('/api/roster','POST',{roster:[]},null)).status,200);
let empty=await (await call('/api/dashboard?profile=googledrive_a')).json();assert.equal(empty.account,'workspace');assert.equal(empty.drive,null);assert.equal(empty.profiles.length,0);assert.equal(empty.workspace.runs[0].revision,2);
assert.equal((await call('/api/roster','POST',{roster:[roster[0]]},null)).status,200);
let reconnected=await (await call('/api/dashboard?profile=googledrive_a')).json();assert.equal(reconnected.drive.files.length,0);assert.equal(reconnected.account,'googledrive_a');

assert.equal((await call('/','GET',undefined,null)).status,302);
assert.equal((await call('/','GET')).status,200);
assert.equal((await call('/manifest.webmanifest')).status,200);
const js=await (await call('/app.js')).text();new Function(js);
console.log('PASS: auth, account isolation, queue dedupe, revision guard, handoffs, stale-sync rejection, PWA and browser script parse.');

// A manual authoritative account refresh is workspace-scoped, repeatable only
// after the previous request was resolved, and visible from any owner profile.
const accountReq={kind:'refresh',value:'accounts',profile:'workspace',confirmed:true};
const queue1=await (await call('/api/request','POST',accountReq)).json();
assert.equal(queue1.status,'pending');
const queue2=await (await call('/api/request','POST',accountReq)).json();assert.equal(queue2.id,queue1.id);
const ownerView=await(await call('/api/dashboard?profile=googledrive_a')).json();
assert(ownerView.requests.some(x=>x.id===queue1.id),'workspace account sync request not visible from selected profile');
assert.equal((await call('/api/service/resolve','POST',{id:queue1.id,status:'applied',result:'Verified roster checked'},null)).status,200);
const queue3=await(await call('/api/request','POST',accountReq)).json();
assert.notEqual(queue3.id,queue1.id,'completed account refresh cannot be re-requested');
assert.equal(raw.prepare("SELECT COUNT(*) n FROM requests WHERE kind='refresh' AND status='pending'").get().n,1);
console.log('PASS: workspace-scoped account refresh dedupe, status visible to owner, repeat after resolution.');
// Registration indicators derive exclusively from exact active identity and
// recorded verifier metadata; no verifier, folder, or key file identifiers leave the owner route.
const currentOwner=await(await call('/api/dashboard?profile=googledrive_a')).json();
assert.equal(currentOwner.roster.accessState,'fresh');assert.equal(currentOwner.profiles[0].accessKeyRegistered,false);
raw.prepare('INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)').run('googledrive_a','first@example.com','synthetic-verifier-hidden','hidden-root','hidden-key-file','fixture');
const registered=await(await call('/api/dashboard?profile=googledrive_a')).json();
assert.equal(registered.profiles[0].accessKeyRegistered,true);
assert(!JSON.stringify(registered).includes('synthetic-verifier-hidden'));assert(!JSON.stringify(registered).includes('hidden-key-file'));assert(!JSON.stringify(registered).includes('hidden-root'));
raw.prepare('UPDATE workspace SET updated=? WHERE id=\'drive_roster\'').run(new Date(Date.now()-71*60000).toISOString());
const staleRoster=await(await call('/api/dashboard?profile=googledrive_a')).json();assert.equal(staleRoster.roster.accessState,'paused');
raw.prepare('UPDATE drive_profiles SET email=? WHERE id=?').run('reassociated@example.test','googledrive_a');
const reassociated=await(await call('/api/dashboard?profile=googledrive_a')).json();assert.equal(reassociated.profiles[0].accessKeyRegistered,false);
console.log('PASS: owner-only registration truth, paused roster, reassociation safety and no private key material.');
