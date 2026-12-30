import assert from 'node:assert/strict';
import {currentRun} from './current-run-fixture.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker,{DiscordSetup,processInbox} from '../worker/index.js';
import {ingest,statusFor} from '../worker/studio.js';
import {draftHandoffProjection,publicationProjection,publicDigest,projectRunCreative} from '../worker/creative-projection.js';
import {pruneNoticeData,drainNotice,issueSetupCode,acceptSignedSetup,queueAuthenticationNotice,queueOpaqueNotice,opaqueNoticeStatement} from '../worker/discord-notifications.js';
const raw=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
let beforeRun,statements=0;
const DB={prepare(sql){const p=raw.prepare(sql),bind=(...a)=>({first:async()=>{statements++;return p.get(...a)},all:async()=>{statements++;return {results:p.all(...a)}},run:async()=>{statements++;if(beforeRun)await beforeRun(sql);return {meta:p.run(...a)}}});return {bind,...bind()}},batch:async items=>{raw.exec('BEGIN');try{const out=[];for(const i of items)out.push(await i.run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}};
const base='https://console.pidailey.workers.dev',env={DB};
const epoch=()=>Math.floor(Date.now()/1000),token=Buffer.alloc(32,19).toString('base64url'),ownerId=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex'),cookie='__Host-pidailey_key='+token;
raw.prepare('INSERT INTO owner_sessions VALUES(?,?)').run(ownerId,epoch()+86400);
const route='/api/discord/notifications';
const call=(suffix='',method='GET',body,who=cookie,headers={})=>worker.fetch(new Request(base+route+suffix,{method,headers:{...(method==='POST'?{origin:base,'content-type':'application/json'}:{}),...(who?{cookie:who}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)}),env);
const status=async()=>{const r=await call();assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');return r.json()};
const issue=async()=>{const r=await call('/code','POST',{confirmed:true});assert.equal(r.status,200);return r.json()};
const update=(generation,enabled,categories)=>call('/config','POST',{expectedGeneration:generation,enabled,categories,confirmed:true});
const setupKey=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']),app='123456789012345678',guild='123456789012345679',channel='123456789012345680',other='123456789012345684';
const pub=Buffer.from(await crypto.subtle.exportKey('raw',setupKey.publicKey)).toString('hex');
let seq=0;
async function signed(code,dest=channel,override={}){
 const t=String(epoch()),d={application_id:app,version:1,type:2,id:'123456789012345'+String(700+seq++),guild_id:guild,channel_id:dest,channel:{id:dest,type:0},context:0,authorizing_integration_owners:{'0':guild},member:{permissions:'32'},app_permissions:'3072',data:{type:1,name:'setup',options:[{name:'code',type:3,value:code}]},...override};
 const b=new TextEncoder().encode(JSON.stringify(d)),sig=Buffer.from(await crypto.subtle.sign('Ed25519',setupKey.privateKey,Buffer.concat([Buffer.from(t),b]))).toString('hex');
 return [b,sig,t]
}
let calls=[];
env.DISCORD_IDENTITY={registerSetupCommand:async(a,k)=>{assert.equal(a,app);assert.equal(k,pub);return {status:'registered'}},notify:async n=>{calls.push(n);return {status:'accepted',messageId:'123456789012345683'}}};
assert.equal((await status()).ready,false);assert.equal((await call('/code','POST',{confirmed:true})).status,503);
for(const suffix of ['', '/code','/config','/test','/delete'])assert.equal((await call(suffix,suffix?'POST':'GET',suffix?{confirmed:true}:undefined,null)).status,401);
assert.equal((await call('/code','POST',{confirmed:true},cookie,{origin:'https://example.test'})).status,403);
assert.equal((await call('/code','POST',{confirmed:true},cookie,{origin:''})).status,403);
assert.equal((await call('/code','POST',{confirmed:true,channelId:channel})).status,400);
Object.assign(env,{DISCORD_NOTIFICATION_POLICY_READY:'true',DISCORD_INTERACTIONS_READY:'true',DISCORD_APPLICATION_ID:app,DISCORD_PUBLIC_KEY:pub});
assert.equal((await status()).ready,false);assert.equal((await status()).registrationReady,true);assert.equal((await call('/code','POST',{confirmed:true})).status,503);assert.equal((await call('/register','POST',{confirmed:true})).status,200);assert.equal((await status()).ready,true);assert.equal((await status()).registration,'registered');assert.equal((await status()).config.enabled,false);
const setup=new DiscordSetup({},env);
let code=await issue(),args=await signed(code.code);
assert(!JSON.stringify(raw.prepare('SELECT * FROM discord_notification_config').get()).includes(code.code));
assert.equal(await setup.accept(args[0],'0'.repeat(128),args[2]),'denied');
assert.equal(await setup.accept(...await signed(code.code,channel,{member:{permissions:'0'}})),'denied');
assert.deepEqual((await Promise.all([setup.accept(...args),setup.accept(...args)])).sort(),['bound','denied']);
let c=(await status()).config;assert.equal(c.channelId,channel);assert.equal(c.guildId,guild);assert.equal(c.enabled,false);
assert.equal(calls.length,0);assert.equal(await setup.accept(...args),'denied');
let r=await call('/test','POST',{confirmed:true,expectedGeneration:c.generation});assert.equal(r.status,202);assert.equal(calls.length,0);
assert.equal((await call('/test','POST',{confirmed:true,expectedGeneration:c.generation})).status,409);
await processInbox(env);assert.equal(calls.length,1);assert.equal(calls[0].category,'test');assert.equal(calls[0].channelId,channel);
assert.equal((await status()).config.last30Days.accepted,1);
const run=currentRun({run:'fixture-private-run',revision:1,topic:'private fixture topic',doneThrough:'01-reference',approvals:{topic:'approved'}});
const progressed=currentRun({run:run.run,revision:2,topic:run.topic,doneThrough:'02-voiceover',approvals:{topic:'approved'}});
await ingest(DB,{runs:[run]},env);
assert.equal(raw.prepare("SELECT COUNT(*) n FROM discord_notice_outbox WHERE category='run_connected'").get().n,0); // disabled
r=await update(c.generation,true,['run_connected','stage_completed','handoff','approval_waiting','workflow_complete']);assert.equal(r.status,200);c=(await r.json()).config;
assert.equal((await update(c.generation-1,true,['run_connected'])).status,409);
await ingest(DB,{runs:[progressed]},env);
let pending=raw.prepare("SELECT category,status FROM discord_notice_outbox WHERE status='pending' ORDER BY category").all();
assert.deepEqual(pending.map(x=>x.category),['approval_waiting','stage_completed']);
await ingest(DB,{runs:[progressed]},env);
assert.equal(raw.prepare("SELECT COUNT(*) n FROM discord_notice_outbox WHERE status='pending'").get().n,2);
await processInbox(env);assert.equal(calls.length,2);assert.deepEqual(Object.keys(calls[1]).sort(),['category','channelId','guildId','nonce']);assert(!JSON.stringify(calls[1]).includes(run.run));assert(!JSON.stringify(calls[1]).includes(run.topic));
await processInbox(env);assert.equal(calls.length,3);
const complete=currentRun({run:'fixture-complete',revision:2,doneThrough:'03-production',approvals:{final:'approved'}});
await ingest(DB,{runs:[progressed,complete]},env);
await ingest(DB,{runs:[progressed,currentRun({run:complete.run,revision:3,doneThrough:'04-upload'})]},env);
assert.equal(raw.prepare("SELECT COUNT(*) n FROM discord_notice_outbox WHERE category='workflow_complete'").get().n,1);
assert.equal(raw.prepare("SELECT COUNT(*) n FROM discord_notice_outbox WHERE status='pending'").get().n,2);
code=await issue();args=await signed(code.code,other);assert.equal(await setup.accept(...args),'bound');
c=(await status()).config;assert.equal(c.channelId,other);assert.equal(c.enabled,false);
await processInbox(env);assert.equal(calls.length,3);assert.equal(raw.prepare("SELECT COUNT(*) n FROM discord_notice_outbox WHERE status='pending'").get().n,0);
assert(raw.prepare("SELECT COUNT(*) n FROM discord_notice_outbox WHERE status='cancelled'").get().n>=2);
r=await update(c.generation,true,['run_connected']);assert.equal(r.status,200);c=(await r.json()).config;
// Deterministic queue test under the actual existing lease; only one claim.
raw.prepare("INSERT INTO discord_notice_outbox(event_id,generation,category,status,created,updated,next_attempt) VALUES('fixture-retry',?,'run_connected','pending',?,?,?)").run(c.generation,epoch(),epoch(),epoch());
env.DISCORD_IDENTITY.notify=async n=>{calls.push(n);return {status:'rate_limited',retryAfterMs:1500}};
let ms=Date.now(),clock=()=>ms;
assert.deepEqual(await drainNotice(DB,env.DISCORD_IDENTITY,true,ms,clock),{status:'rate_limited'});
const duringCooldown=calls.length;let checks=statements;
assert.deepEqual(await drainNotice(DB,env.DISCORD_IDENTITY,true,ms,clock),{status:'idle'});
assert.equal(statements-checks,1,'future provider cooldown needs only one DB probe');
assert.equal(calls.length,duringCooldown);
// A recent sending row and an unrelated stale/obsolete row must still stay
// safe during cooldown: no duplicate send, due cleanup only.
const t=Math.floor(ms/1000);
raw.prepare("INSERT INTO discord_notice_outbox(event_id,generation,category,status,created,updated,next_attempt) VALUES('recent-sending',?,'test','sending',?,?,?)").run(c.generation,t,t,t);
checks=statements;assert.deepEqual(await drainNotice(DB,env.DISCORD_IDENTITY,true,ms,clock),{status:'idle'});assert.equal(statements-checks,1);
raw.prepare("INSERT INTO discord_notice_outbox(event_id,generation,category,status,created,updated,next_attempt) VALUES('stale-sending',?,'test','sending',?,?,?)").run(c.generation,t-61,t-61,t);
raw.prepare("INSERT INTO discord_notice_outbox(event_id,generation,category,status,created,updated,next_attempt) VALUES('obsolete-pending',?,'test','pending',?,?,?)").run(c.generation-1,t,t,t+3600);
checks=statements;assert.deepEqual(await drainNotice(DB,env.DISCORD_IDENTITY,true,ms,clock),{status:'idle'});
assert.equal(statements-checks,3,'one probe + two genuinely required cleanup statements');
assert.equal(raw.prepare("SELECT status FROM discord_notice_outbox WHERE event_id='stale-sending'").get().status,'uncertain');
assert.equal(raw.prepare("SELECT status FROM discord_notice_outbox WHERE event_id='obsolete-pending'").get().status,'cancelled');
assert.equal(raw.prepare("SELECT status FROM discord_notice_outbox WHERE event_id='recent-sending'").get().status,'sending');
assert.equal(calls.length,duringCooldown);
raw.prepare("DELETE FROM discord_notice_outbox WHERE event_id='recent-sending'").run(); // synthetic fixture only
console.log('Deferred Discord notification fixture: 4→1 DB statements, no extra provider calls; genuine expiry/revocation cleanup preserved.');
const originalNonce=calls.at(-1).nonce;ms+=2000;
env.DISCORD_IDENTITY.notify=async n=>{calls.push(n);return {status:'accepted',messageId:'123456789012345683'}};
const both=await Promise.all([drainNotice(DB,env.DISCORD_IDENTITY,true,ms,clock),drainNotice(DB,env.DISCORD_IDENTITY,true,ms,clock)]);
assert.deepEqual(both.map(x=>x.status).sort(),['accepted','idle']);assert.equal(calls.at(-1).nonce,originalNonce);assert.equal(calls.at(-1).channelId,other);
raw.prepare("INSERT INTO discord_notice_outbox(event_id,generation,category,status,created,updated,next_attempt) VALUES('fixture-ambiguous',?,'run_connected','pending',?,?,?)").run(c.generation,epoch(),epoch(),epoch());
env.DISCORD_IDENTITY.notify=async()=>{throw Error('synthetic provider failure')};
assert.deepEqual(await drainNotice(DB,env.DISCORD_IDENTITY,true,ms,clock),{status:'uncertain'});
assert.equal(raw.prepare("SELECT status FROM discord_notice_outbox WHERE event_id='fixture-ambiguous'").get().status,'uncertain');
assert.deepEqual(await drainNotice(DB,env.DISCORD_IDENTITY,true,ms,clock),{status:'idle'});
// Revoke the owner session before one-time code consumption.
code=await issue();args=await signed(code.code,channel);raw.prepare('DELETE FROM owner_sessions WHERE id=?').run(ownerId);assert.equal(await setup.accept(...args),'denied');
raw.prepare('INSERT INTO owner_sessions VALUES(?,?)').run(ownerId,epoch()+86400);
// Fresh expiry checked at SQL claim, not the initial signature time.
code=await issue();args=await signed(code.code);assert.equal(await acceptSignedSetup(DB,env,...args,Date.now(),()=>Date.now()+301000),'denied');
const old=epoch()-31*86400;
raw.prepare("INSERT INTO discord_notice_outbox(event_id,generation,category,status,created,updated,next_attempt) VALUES('fixture-old',?,'test','accepted',?,?,?)").run(c.generation,old,old,old);
await pruneNoticeData(DB);assert(!raw.prepare("SELECT 1 FROM discord_notice_outbox WHERE event_id='fixture-old'").get());
assert.equal(raw.prepare("SELECT setup_hash FROM discord_notification_config WHERE id=1").get().setup_hash===null,false);
await pruneNoticeData(DB,Date.now()+301000);assert.equal(raw.prepare("SELECT setup_hash FROM discord_notification_config WHERE id=1").get().setup_hash,null);
// Explicit deletion is local-only and cannot race an unresolved in-flight send.
raw.prepare("INSERT INTO discord_notice_outbox(event_id,generation,category,status,attempts,created,updated,next_attempt) VALUES('fixture-in-flight',?,'test','sending',1,?,?,?)").run(c.generation,epoch(),epoch(),epoch());
r=await call('/delete','POST',{confirmed:true,expectedGeneration:c.generation});assert.equal(r.status,409);assert.equal((await status()).config.channelId,other);
raw.prepare("UPDATE discord_notice_outbox SET status='uncertain' WHERE event_id='fixture-in-flight'").run();
const before=calls.length;r=await call('/delete','POST',{confirmed:true,expectedGeneration:c.generation});assert.equal(r.status,200);const deleted=(await r.json()).config;assert.equal(deleted.linked,false);assert.equal(deleted.enabled,false);assert.equal(raw.prepare('SELECT COUNT(*) n FROM discord_notice_outbox').get().n,0);assert.equal(calls.length,before);
console.log('PASS: actual Console owner Discord setup/code CAS, signed named RPC channel selection, disabled/opt-in/test, existing ingest/lease dedupe, provider cooldown/ambiguity, retention and confirmed local-only deletion; synthetic network only.');

// Detailed data is explicitly opted in for one generation. The immutable
// event-time summary survives later progress; no topics, emails, reports or
// arbitrary payload are sent, and terminal delivery clears the summary.
import {validNotice,noticeEmbed,noticeCard,authNoticeLocation} from '../worker/discord-protocol.js';
code=await issue();assert.equal(await setup.accept(...await signed(code.code,channel)),'bound');
let detailed=(await status()).config;assert.equal(detailed.detailsEnabled,false);
r=await call('/config','POST',{confirmed:true,expectedGeneration:detailed.generation,enabled:true,detailsEnabled:true,categories:['run_connected','stage_completed','handoff','approval_waiting','workflow_complete']});
assert.equal(r.status,200);detailed=(await r.json()).config;assert.equal(detailed.detailsEnabled,true);
const rr=currentRun({run:'fixture-detailed',topic:'private contact fixture@example.invalid',revision:1,doneThrough:'01-reference',approvals:{topic:'approved'}});
const r2=currentRun({run:rr.run,topic:rr.topic,revision:2,doneThrough:'02-voiceover',approvals:{topic:'approved'}});
const r3=currentRun({run:rr.run,topic:rr.topic,revision:3,doneThrough:'03-production',approvals:{topic:'approved'}});
await ingest(DB,{runs:[rr]},env);await ingest(DB,{runs:[r2]},env);await ingest(DB,{runs:[r3]},env);
const event=raw.prepare("SELECT details_json FROM discord_notice_outbox WHERE event_id=?").get(rr.run+':2:02-voiceover');assert(event?.details_json);
const detail=JSON.parse(event.details_json);assert.equal(detail.revision,2);
assert.equal(detail.stage,'02-voiceover');assert.equal(detail.completed.length,2);assert.equal(detail.completed[1].agent,'Gemini');
assert.equal(detail.next.step,'03-production');assert.equal(detail.owner,null);assert(!event.details_json.includes(rr.topic));
const notice={guildId:guild,channelId:channel,nonce:'a'.repeat(24),category:'stage_completed',details:detail};
assert(validNotice(notice));const embed=noticeEmbed(notice);assert.equal(embed.title,'Stage completed');assert(embed.fields.some(f=>f.name==='Completed now'&&f.value.includes('Gemini')));assert(embed.fields.some(f=>f.name==='Run owner'&&f.value==='Creator not recorded'));
const card=noticeCard(notice);assert.equal(card.flags,32768);assert.equal(card.components[0].type,17);assert(card.components[0].components.some(x=>x.type===10&&x.content.includes('Completed now')));assert(card.components[0].components.some(x=>x.type===14));assert(!JSON.stringify(card).includes(rr.topic));
assert(!validNotice({...notice,details:{...detail,topic:rr.topic}}));assert(!validNotice({...notice,details:{...detail,owner:{username:'fixture@example.invalid'}}}));
assert(!validNotice({...notice,details:{...detail,next:{...detail.next,agent:'@everyone'}}}));
assert(!validNotice({...notice,category:'test'}));assert.equal(noticeEmbed({guildId:guild,channelId:channel,nonce:'b'.repeat(24),category:'test'}).title,'Notification test');
env.DISCORD_IDENTITY.notify=async n=>{calls.push(n);return {status:'accepted',messageId:'123456789012345683'}};
const afterCooldown=Date.now()+10000;
for(let i=0;i<7;i++)await drainNotice(DB,env.DISCORD_IDENTITY,true,afterCooldown,()=>afterCooldown);
assert(calls.some(n=>n.details?.revision===2&&n.details.stage==='02-voiceover'));
assert.equal(raw.prepare("SELECT COUNT(*) n FROM discord_notice_outbox WHERE status IN ('accepted','failed','cancelled','uncertain') AND details_json IS NOT NULL").get().n,0);
code=await issue();assert.equal(await setup.accept(...await signed(code.code,other)),'bound');
assert.equal((await status()).config.detailsEnabled,false);assert.equal((await status()).config.enabled,false);
console.log('PASS: detailed notices opt-in, event-time immutable handoff, bounded exact payload, no invented creator, terminal cleanup, rebind reset.');

// Current exact route discrimination without changing the schema-1 wire.
// This is pure label/validation QA; no provider network is used.
const routeNotices=[
 {format:'short',total:4,first:'01-reference',agent:'ChatGPT',label:'Reference',formatLabel:'SHORT',next:'02-voiceover',nextAgent:'Gemini'},
 {format:'video',total:6,first:'01-research',agent:'Gemini',label:'Research and chaptered story',formatLabel:'VIDEO · TOPIC',next:'02-storyboard',nextAgent:'ChatGPT'},
 {format:'video',total:4,first:'01-reference',agent:'ChatGPT',label:'Reference and chaptered production brief',formatLabel:'VIDEO · REFERENCE',next:'02-voiceover',nextAgent:'Gemini'},
 {format:'clip',total:2,first:'01-autoclip',agent:'Muse',label:'AutoClip',formatLabel:'CLIP · AUTOCLIP',next:'02-upload',nextAgent:'Claude'},
];
const scopedNotice=r=>({guildId:guild,channelId:channel,nonce:'a'.repeat(24),category:'stage_completed',details:{schema:1,run:'format-fixture',format:r.format,revision:2,total:r.total,completed:[{step:r.first,agent:r.agent}],stage:r.first,next:{step:r.next,agent:r.nextAgent,state:'pending',ready:true},waiting:null,owner:null}});
for(const r of routeNotices){
 const n=scopedNotice(r);assert(validNotice(n));const e=noticeEmbed(n);
 assert.equal(e.fields.find(x=>x.name==='Format').value,r.formatLabel);
 assert.equal(e.fields.find(x=>x.name==='Completed now').value,r.first.slice(0,2)+' · '+r.label+' — '+r.agent);
 assert(!validNotice({...n,details:{...n.details,next:{...n.details.next,step:r.total===6?'04-upload':'02-storyboard'}}}));
}
for(const [format,total] of [['short',6],['clip',4],['video',7],['clip',12],['short',2]]){
 const n=scopedNotice(routeNotices[0]);assert(!validNotice({...n,details:{...n.details,format,total}}));
}
for(const r of routeNotices){
 const n=scopedNotice(r);assert(!validNotice({...n,details:{...n.details,completed:[{step:r.first,agent:r.agent==='Muse'?'Gemini':'Muse'}]}}));
}
console.log('PASS: exact native-format route labels and schema-1 history compatibility; invalid schema/count or cross-route stage/agent denied.');


for(const f of [
 {version:8,format:'video',route:'topic',ids:['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload'],labels:['Research and chaptered story','Storyboard and voice brief','Chapter voiceover','Narration review and assembly','Render and QA','Upload']},
 {version:8,format:'video',route:'reference',ids:['01-reference','02-voiceover','03-production','04-upload'],labels:['Reference and chaptered production brief','Chapter voiceover','Narration review, assembly and render','Upload']},
 {version:9,format:'clip',ids:['01-autoclip','02-upload'],labels:['AutoClip','Upload']},
]){
 const run={version:f.version,format:f.format,...(f.route?{route:f.route}:{}),run:'format-log-fixture',topic:'Synthetic',revision:1,intake:{topic_confirmed:true},approvals:{topic:'pending',storyline:'pending',render:'pending',final:'pending'},steps:Object.fromEntries(f.ids.map(id=>[id,{state:'pending'}])),manual_assignments:Object.fromEntries(f.ids.map(id=>[id,null])),assignment_log:[]};
 const view=statusFor(run);assert.equal(view.total,f.ids.length);assert.deepEqual(view.steps.map(x=>x.label),f.labels);
}
console.log('PASS: current status/forward log projection uses exact route vocabulary.');


// Additive migration preserves every old opt-in and delivery row, including
// in-flight/terminal semantics, setup fields, cooldown and indexes.
const beforeMigration=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')&&x<'0025').sort())beforeMigration.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
beforeMigration.prepare("UPDATE discord_notification_config SET generation=17,guild_id=?,channel_id=?,enabled=1,category_mask=31,details_enabled=1,setup_hash=?,setup_session=?,setup_scope='drive',setup_role_updated='fixture',setup_expires=100,last_interaction='fixture',cooldown_until=123,updated=1 WHERE id=1").run(guild,channel,'a'.repeat(64),'b'.repeat(64));
beforeMigration.prepare("INSERT INTO discord_notice_outbox(event_id,generation,category,status,attempts,created,updated,next_attempt,details_json) VALUES('old-event',17,'handoff','sending',1,5,6,7,?)").run(JSON.stringify(scopedNotice(routeNotices[0]).details));
const preserve=table=>beforeMigration.prepare('SELECT * FROM '+table).all();
const oldConfig=preserve('discord_notification_config'),oldOutbox=preserve('discord_notice_outbox');
beforeMigration.exec(readFileSync(new URL('../migrations/0025_discord_auth_notifications.sql',import.meta.url),'utf8'));
assert.deepEqual(preserve('discord_notification_config'),oldConfig);assert.deepEqual(preserve('discord_notice_outbox'),oldOutbox);
assert.deepEqual(beforeMigration.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'discord_notice_%' ORDER BY name").all().map(x=>x.name),['discord_notice_created','discord_notice_due']);
assert.throws(()=>beforeMigration.exec('UPDATE discord_notification_config SET category_mask=64'),/CHECK constraint failed/);
assert.throws(()=>beforeMigration.exec("INSERT INTO discord_notice_outbox(event_id,generation,category,status,created,updated,next_attempt,details_json) VALUES('illegal',17,'authentication_success','pending',1,1,1,'{}')"),/CHECK constraint failed/);
beforeMigration.close();
// Auth category never takes workflow/user fields; exact receipt IDs are
// deduped even across retries and no event is sent into a later setup.
const authId='auth:'+'A'.repeat(22),authTime=Date.now()+30000,authT=Math.floor(authTime/1000);
raw.prepare("UPDATE discord_notification_config SET enabled=1,category_mask=31,details_enabled=1,updated=? WHERE id=1").run(authT-1);
assert.equal(await queueAuthenticationNotice(DB,authId,true,authTime),true);
assert.equal(raw.prepare('SELECT COUNT(*) n FROM discord_notice_outbox WHERE event_id=?').get(authId).n,0);
raw.prepare("UPDATE discord_notification_config SET category_mask=63,updated=? WHERE id=1").run(authT);
assert.equal(await queueAuthenticationNotice(DB,authId,true,authTime),true,'same-second opt-in cannot backfill receipt');
assert.equal(raw.prepare('SELECT COUNT(*) n FROM discord_notice_outbox WHERE event_id=?').get(authId).n,0);
const freshAuth='auth:'+'B'.repeat(22),freshTime=authTime+1000;
assert.equal(await queueAuthenticationNotice(DB,freshAuth,true,freshTime),true);assert.equal(await queueAuthenticationNotice(DB,freshAuth,true,freshTime),true);
assert.equal(raw.prepare('SELECT COUNT(*) n FROM discord_notice_outbox WHERE event_id=?').get(freshAuth).n,1);
assert.deepEqual(JSON.parse(raw.prepare('SELECT details_json FROM discord_notice_outbox WHERE event_id=?').get(freshAuth).details_json),authNoticeLocation(null));
assert.equal(await queueAuthenticationNotice(DB,'bad-auth-id',true,freshTime),false);
assert.equal(await queueAuthenticationNotice(DB,'auth:'+'C'.repeat(22),false,freshTime),false);
const authWire={guildId:guild,channelId:channel,nonce:'a'.repeat(24),category:'authentication_success'};
assert(validNotice(authWire));assert.equal(noticeEmbed(authWire).title,'Auth Success');assert(!Object.hasOwn(noticeEmbed(authWire),'fields'));assert(!validNotice({...authWire,details:scopedNotice(routeNotices[0]).details}));
const coarse=authNoticeLocation({city:'Kolkata',region:'West Bengal',country:'IN',ip:'203.0.113.9',latitude:'22.5',longitude:'88.4'});
assert.deepEqual(coarse,{schema:4,city:'Kolkata',country:'IN',email:null});
assert(validNotice({...authWire,details:coarse}));assert.equal(noticeEmbed({...authWire,details:coarse}).fields[0].value,'Kolkata, India');
assert.equal(noticeEmbed({...authWire,details:authNoticeLocation(null)}).fields[0].value,'Location unavailable');
const verified=authNoticeLocation({city:'Kolkata',region:'West Bengal',country:'IN'},'Synthetic+Tag@Example.Test');
assert.equal(verified.email,'synthetic+tag@example.test');assert.equal(noticeEmbed({...authWire,details:verified}).fields.find(x=>x.name==='Email').value,'`synthetic+tag@example.test`');
const authCard=noticeCard({...authWire,details:verified});assert.deepEqual(Object.keys(authCard),['flags','components']);assert.equal(authCard.flags,32768);const authContainer=authCard.components[0];assert.equal(authContainer.type,17);assert.equal(authContainer.accent_color,0xffdf43);assert.equal(authContainer.components[0].content,'# Auth Success');assert.equal(authContainer.components[2].content,'An authentication flow succeeded at Workflow.');assert.equal(authContainer.components.at(-1).content,'-# Pidailey, created by Subhajit.');assert(!JSON.stringify(authCard).includes('PIDAILEY WORKFLOW'));assert(!JSON.stringify(noticeCard(authWire)).includes('synthetic+tag'));
assert(!validNotice({...authWire,details:{...verified,region:'West Bengal'}}));
for(const email of ['@everyone','victim@example.test\n@everyone','code`@example.test','bad..dot@example.test','bad@example','x@-example.test','A@example.test','x'.repeat(65)+'@example.test'])assert(!validNotice({...authWire,details:{...coarse,email}}));

assert.deepEqual(authNoticeLocation({city:'@everyone',region:'203.0.113.8',country:'@here'}),authNoticeLocation(null));
assert.deepEqual(authNoticeLocation({city:'São Paulo',region:"Île-de-France",country:'BR'}),{schema:4,city:'São Paulo',country:'BR',email:null});
for(const bad of [{...coarse,ip:'203.0.113.9'},{...coarse,city:'*bold*'},{...coarse,city:'<@123>'},{...coarse,city:'A'.repeat(65)},{...coarse,region:'23.4'},{...coarse,country:'IND'},{...coarse,region:'A\u202eB'}])assert(!validNotice({...authWire,details:bad}));
const locId='auth:'+'D'.repeat(22);assert.equal(await queueAuthenticationNotice(DB,locId,true,freshTime,verified),true);assert.deepEqual(JSON.parse(raw.prepare('SELECT details_json FROM discord_notice_outbox WHERE event_id=?').get(locId).details_json),verified);
raw.prepare('UPDATE discord_notification_config SET details_enabled=0 WHERE id=1').run();
const noLocId='auth:'+'E'.repeat(22);let wakes=0;const wake=()=>{wakes++;throw Error('synthetic wake failure')};assert.equal(await queueAuthenticationNotice(DB,noLocId,true,freshTime,verified,wake),true);assert.equal(await queueAuthenticationNotice(DB,noLocId,true,freshTime,verified,wake),true);assert.equal(await queueAuthenticationNotice(DB,'auth:'+'F'.repeat(22),false,freshTime,verified,wake),false);assert.equal(await queueAuthenticationNotice(DB,'auth:'+'G'.repeat(22),true,authTime,verified,wake),true);assert.equal(wakes,1,'Wake only after actual new insertion, never duplicate/disabled/not-ready; callback cannot change durable success');assert.equal(raw.prepare('SELECT details_json FROM discord_notice_outbox WHERE event_id=?').get(noLocId).details_json,null,'Location remains explicit details opt-in');
raw.prepare('UPDATE discord_notification_config SET details_enabled=1 WHERE id=1').run();

const genericDetails={schema:3,pipeline:'builder',custom:true,revision:2,total:24,completed:[{step:1,agent:'ChatGPT'}],stage:1,next:{step:2,agent:'Gemini',state:'pending',ready:true},waiting:false};
const genericNotice={...authWire,category:'stage_completed',details:genericDetails};
assert(validNotice(genericNotice));assert.equal(noticeEmbed(genericNotice).fields.find(x=>x.name==='Completed now').value,'Stage 1 — ChatGPT');
assert(!validNotice({...genericNotice,details:{...genericDetails,run:'private-run'}}));assert(!validNotice({...genericNotice,details:{...genericDetails,pipeline:'custom-user-label'}}));assert(!validNotice({...genericNotice,details:{...genericDetails,stage:'raw-user-id'}}));assert(!validNotice({...genericNotice,details:{...genericDetails,custom:false}}));
for(const id of ['knowledge','business-intelligence','social-media','seo','localization','productivity'])assert(!validNotice({...genericNotice,details:{...genericDetails,pipeline:id,custom:false,total:5}}));
const publicCatalog=JSON.parse(readFileSync(new URL('../../pipelines/catalog.json',import.meta.url),'utf8'));
for(const p of publicCatalog.pipelines){const d={...genericDetails,custom:false,pipeline:p.id,total:p.stages.length};const n={...genericNotice,details:d};assert(validNotice(n));const e=noticeEmbed(n);assert.equal(e.fields.find(x=>x.name==='Workflow').value,p.label);assert.equal(e.fields.find(x=>x.name==='Completed now').value,'01 · '+p.stages[0].label+' — ChatGPT')}
const opaqueId='generic:'+'d'.repeat(64);await DB.batch([opaqueNoticeStatement(DB,opaqueId,'stage_completed',true,freshTime,genericDetails)]);assert.equal(await queueOpaqueNotice(DB,opaqueId,'stage_completed',true,freshTime,genericDetails),true);
assert.equal(raw.prepare('SELECT COUNT(*) n FROM discord_notice_outbox WHERE event_id=?').get(opaqueId).n,1);
const delayedGeneric='generic:'+'e'.repeat(64);assert.equal(await queueOpaqueNotice(DB,delayedGeneric,'stage_completed',true,authTime,genericDetails),true);assert.equal(raw.prepare('SELECT COUNT(*) n FROM discord_notice_outbox WHERE event_id=?').get(delayedGeneric).n,0,'Prior or same-second generic observation cannot reach rebound destination');
for(const r of routeNotices){const routes=r.format==='short'?['topic','reference']:r.format==='video'?[r.total===6?'topic':'reference']:[null];for(const route of routes){const n=scopedNotice(r);n.details={...n.details,schema:2,route};assert(validNotice(n));assert.equal(noticeEmbed(n).fields.find(x=>x.name==='Format').value,r.format==='clip'?'Clip':(r.format==='short'?'Short':'Long')+' ('+(route==='topic'?'Topic':'Reference')+')');assert(!validNotice({...n,details:{...n.details,route:'private-text'}}))}}
console.log('PASS: exact Discord migration preservation, anonymous auth receipts, no rebind/backfill, schema-1/2 native and bounded schema-3 generic cards');

// An approved draft is not a ready downstream handoff until its exact
// current canonical private ZIP receipt is registered. Synthetic state and
// isolated in-memory DB only; no Drive physical read or notification delivery.
{
 const r= new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())r.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const d={prepare(q){const p=r.prepare(q),bind=(...a)=>({first:async()=>p.get(...a),all:async()=>({results:p.all(...a)}),run:async()=>({meta:p.run(...a)})});return {bind,...bind()}},batch:async items=>{r.exec('BEGIN');try{for(const i of items)await i.run();r.exec('COMMIT')}catch(e){r.exec('ROLLBACK');throw e}}};
 r.exec("UPDATE discord_notification_config SET enabled=1,category_mask=31,details_enabled=1,guild_id='123456789012345679',channel_id='123456789012345680' WHERE id=1");
 const localEnv={DB:d,DISCORD_NOTIFICATION_POLICY_READY:'true',DISCORD_INTERACTIONS_READY:'true',DISCORD_APPLICATION_ID:app,DISCORD_PUBLIC_KEY:pub};
 const before=currentRun({run:'pre-fix-owned',revision:1}),after=currentRun({run:before.run,revision:2,doneThrough:'02-voiceover',approvals:{topic:'approved',storyline:'approved'}});
 const rawState={...after,creation_instance:'a'.repeat(32),steps:{...after.steps,'01-reference':{...after.steps['01-reference'],claimed_at:'2026-12-30T01:02:03Z'},'02-voiceover':{state:'pending'}},artifacts:[]};
 const owned={...rawState};delete owned.draft_handoff;
 const registry={artifacts:[]};
 const project=(s,reg)=>projectRunCreative({...s,draft_handoff:draftHandoffProjection(s,reg)});
 const legacy=projectRunCreative(owned),missing=project(owned,registry);
 assert.equal(statusFor(legacy).next.ready,false);assert.equal(statusFor(legacy).waiting,'Private draft package unverified — refresh source');
 assert.equal(statusFor(missing).next.ready,false);assert.equal(statusFor(missing).waiting,'Private draft package not registered');
 await ingest(d,{runs:[before]},localEnv);await ingest(d,{runs:[legacy]},localEnv);
 const eventCount=r.prepare('SELECT COUNT(*) AS n FROM handoffs').get().n;
 assert.equal(r.prepare("SELECT COUNT(*) AS n FROM discord_notice_outbox WHERE category='handoff'").get().n,0);
 // Same revision exact snapshot upgrade changes readiness summary only.
 await ingest(d,{runs:[missing]},localEnv);assert.equal(r.prepare('SELECT COUNT(*) AS n FROM handoffs').get().n,eventCount);
 const receipt={pipeline:'video',run:owned.run,creation_instance:owned.creation_instance,step:'01-reference',sha256:'e'.repeat(64),md5:'f'.repeat(32),size:100,files:{...owned.short_review.draft.files},receipt_version:2,claimed_at:owned.steps['01-reference'].claimed_at};
 for(const invalid of [[{...receipt,claimed_at:'2025-12-01T00:00:00Z'}],[{...receipt,files:{...receipt.files,'script.md':'c'.repeat(64)}}],[{...receipt,files:{'script.md':receipt.files['script.md']}}],[receipt,receipt],[receipt,{...receipt,step:['03-production'],sha256:'1'.repeat(64)}]])assert.equal(draftHandoffProjection(owned,{handoff_packages:invalid}),'missing');
 const registered=project({...owned,revision:3},{handoff_packages:[receipt]});assert.equal(registered.draft_handoff,'registered');assert.equal(statusFor(registered).next.ready,true);
 assert(!Object.hasOwn(registered,'handoff_packages'));assert(!Object.hasOwn(registered,'creation_instance'));assert(!JSON.stringify(registered).includes(receipt.sha256));
 await ingest(d,{runs:[registered]},localEnv);await ingest(d,{runs:[registered]},localEnv);
 const readyRows=r.prepare("SELECT category,details_json FROM discord_notice_outbox WHERE category='handoff'").all();
 assert.equal(readyRows.length,1);assert.equal(JSON.parse(readyRows[0].details_json).next.ready,true);
 assert.equal(JSON.parse(readyRows[0].details_json).waiting,null);assert.equal(JSON.parse(readyRows[0].details_json).next.step,'02-voiceover');
 // Topic Long draft is storyboard; reference Long and Short draft is
 // reference. Earlier research is untouched by a missing draft receipt.
 for(const [format,route,producer] of [['short',undefined,'01-reference'],['video','topic','02-storyboard'],['video','reference','01-reference']]){
  const stepState={run:'shape-'+(route||format),format,route,creation_instance:'b'.repeat(32),steps:{[producer]:{state:'done',claimed_at:receipt.claimed_at}},[format==='short'?'short_review':'format_review']:{draft:{files:receipt.files}}};
  const q={...receipt,run:stepState.run,creation_instance:stepState.creation_instance,step:producer};
  assert.equal(draftHandoffProjection(stepState,{handoff_packages:[q]}),'registered');
  assert.equal(draftHandoffProjection(stepState,{}),'missing');
  assert.equal(draftHandoffProjection({...stepState,steps:{[producer]:{state:'pending'}}},{handoff_packages:[q]}),'missing');
 }
 r.close();console.log('PASS owned private draft receipt readiness: legacy unknown/missing, same revision no notices, verified matching registration unlocks exactly one handoff, invalid/duplicate/old epoch blocked.');
}

// Final review is not a provider upload. Display and notifications retain old
// legacy labels for historical runs, and fail closed for an unverified review.
{
 const r=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())r.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const d={prepare(q){const p=r.prepare(q),bind=(...a)=>({first:async()=>p.get(...a),all:async()=>({results:p.all(...a)}),run:async()=>({meta:p.run(...a)})});return {bind,...bind()}},batch:async items=>{r.exec('BEGIN');try{for(const i of items)await i.run();r.exec('COMMIT')}catch(e){r.exec('ROLLBACK');throw e}}};
 r.exec("UPDATE discord_notification_config SET enabled=1,category_mask=31,details_enabled=1,guild_id='123456789012345679',channel_id='123456789012345680' WHERE id=1");
 const localEnv={DB:d,DISCORD_NOTIFICATION_POLICY_READY:'true',DISCORD_INTERACTIONS_READY:'true',DISCORD_APPLICATION_ID:app,DISCORD_PUBLIC_KEY:pub};
 const legacy=currentRun({format:'clip',revision:2,run:'review-fixture',doneThrough:'01-autoclip',approvals:{final:'approved'}}),creation='b'.repeat(32),epoch='2026-12-30T01:02:03Z';
 assert.equal(statusFor(legacy).steps.at(-1).label,'Upload');
 const pending={...legacy,...publicationProjection({...legacy,creation_instance:creation},{})};
 assert.equal(pending.final_review,'pending');assert.equal(statusFor(pending).next.label,'Final review');assert.equal(statusFor(pending).next.ready,false);assert.equal(statusFor(pending).waiting,'Final review approval required');
 const approved=projectRunCreative({...pending,revision:3,publication:{mode:'review'}});assert.equal(statusFor(approved).next.ready,true);
 const completed=currentRun({format:'clip',revision:4,run:legacy.run,doneThrough:'02-upload'}),last='02-upload',q={schema:1,creation_instance:creation,reviewed_head:'a'.repeat(40),reviewed_revision:3,claim_epoch:epoch,media_sha256:completed.artifacts[0].format_contract.video_sha256,media_size:100,qa_scope_sha256:completed.format_review.qa.scope_sha256,approval_scope_sha256:'c'.repeat(64),evidence_sha256:'e'.repeat(64),metadata_sha256:'f'.repeat(64),metadata_package_sha256:'1'.repeat(64),report_sha256:completed.steps[last].report_sha256,upstream_reports_sha256:publicDigest(JSON.stringify({'01-autoclip':completed.steps['01-autoclip'].report_sha256})),reviewer:'Claude',at:epoch,verdict:'verified'};
 const rawState={...completed,creation_instance:creation,publication:{mode:'review'},final_review:q,approval_log:[{gate:'final',scope_sha256:q.approval_scope_sha256}],steps:{...completed.steps,[last]:{...completed.steps[last],claimed_at:epoch,updated:epoch}}};
 const receipt={pipeline:'video',run:legacy.run,creation_instance:creation,step:last,sha256:q.metadata_package_sha256,md5:'2'.repeat(32),size:100,files:{'upload-metadata.json':q.metadata_sha256},claimed_at:epoch,receipt_version:2};
 const registry={artifacts:[{...completed.artifacts[0],sha256:q.media_sha256,size:100}],handoff_packages:[receipt]};
 const verified={publication:{mode:'review'},final_review:'verified'},unverified={...verified,final_review:'unverified'};
 assert.deepEqual(publicationProjection(rawState,registry),verified);
 for(const bad of [{...q,reviewed_revision:2},{...q,reviewer:'Muse'},{...q,report_sha256:'3'.repeat(64)},{...q,metadata_sha256:'3'.repeat(64)},{...q,qa_scope_sha256:'3'.repeat(64)},{...q,approval_scope_sha256:'3'.repeat(64)},{...q,upstream_reports_sha256:'3'.repeat(64)},{...q,claim_epoch:'2026-01-01T00:00:00Z'},{...q,secret:'private'}])assert.deepEqual(publicationProjection({...rawState,final_review:bad},registry),unverified);
 assert.deepEqual(publicationProjection(rawState,{...registry,handoff_packages:[]}),unverified);assert.deepEqual(publicationProjection(rawState,{...registry,handoff_packages:[receipt,receipt]}),unverified);
 const projected=projectRunCreative({...rawState,...verified});assert.equal(projected.final_review,'verified');assert.equal(statusFor(projected).done,2);assert.equal(statusFor(projected).steps.at(-1).label,'Final review');assert(!JSON.stringify(projected).includes(q.metadata_sha256));assert(!Object.hasOwn(projected,'creation_instance'));
 const bad=projectRunCreative({...rawState,...unverified});assert.equal(statusFor(bad).done,1);assert.equal(statusFor(bad).next.state,'blocked');assert.equal(statusFor(bad).waiting,'Final review evidence unverified');
 await ingest(d,{runs:[pending]},localEnv);await ingest(d,{runs:[approved]},localEnv);await ingest(d,{runs:[projected]},localEnv);
 const event=r.prepare("SELECT title,detail FROM handoffs WHERE id=?").get(legacy.run+':4:'+last);
 assert.equal(event.title,'Final review completed');assert.match(event.detail,/publish separately in Upload/);assert.equal(r.prepare("SELECT details_json FROM discord_notice_outbox WHERE event_id=?").get(legacy.run+':4:'+last).details_json,null);
 const invalid={...bad,run:'unverified-review'};await ingest(d,{runs:[{...approved,run:invalid.run}]},localEnv);await ingest(d,{runs:[invalid]},localEnv);
 assert.equal(r.prepare("SELECT COUNT(*) AS n FROM handoffs WHERE id=?").get(invalid.run+':4:'+last).n,0,'stale review cannot produce completion event');
 r.close();console.log('PASS final review projection and notifications preserve legacy history, gate and suppress unverified completion, never report publication.');
}
