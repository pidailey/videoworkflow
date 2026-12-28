// Actual scheduled entry point with SQLite D1 stand-in. No live provider traffic.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../worker/index.js';
const raw=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const history=[];let failProbe=false;
const DB={prepare(sql){
 const p=raw.prepare(sql),bind=(...a)=>({first:async()=>{history.push({sql,method:'first'});if(failProbe&&sql.endsWith(' AS cron_due'))throw Error('synthetic failed preflight');return p.get(...a)},all:async()=>{history.push({sql,method:'all'});return {results:p.all(...a)}},run:async()=>{const meta=p.run(...a);history.push({sql,method:'run',changes:meta.changes});return {meta}}});return {bind,...bind()};
},batch:async items=>{raw.exec('BEGIN');try{const out=[];for(const i of items)out.push(await i.run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}};
const at=()=>new Date().toISOString(),epoch=()=>Math.floor(Date.now()/1000),past=()=>new Date(Date.now()-11*60000).toISOString(),future=()=>new Date(Date.now()+3600000).toISOString();
const application='123456789012345678',guild='123456789012345679',channel='123456789012345680';
const vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
let discord=0,push=0,register=0;
const env={DB,VAPID_PRIVATE_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',vapid.privateKey)),VAPID_SUBJECT:'https://console.example.test',DISCORD_NOTIFICATION_POLICY_READY:'true',DISCORD_INTERACTIONS_READY:'true',DISCORD_APPLICATION_ID:application,DISCORD_PUBLIC_KEY:'a'.repeat(64),DISCORD_IDENTITY:{registerSetupCommand:async()=>{register++;throw Error('Unexpected registration')},notify:async d=>{discord++;assert.equal(d.guildId,guild);assert.equal(d.channelId,channel);return {status:'accepted',messageId:'123456789012345681'}}}};
raw.prepare("INSERT INTO workspace(id,payload,updated) VALUES('discord_setup_command_registration',?,?)").run(JSON.stringify({schema:1,applicationId:application,state:'registered',attempt:'12345678-0000-0000-0000-000000000001',retryAt:null}),at());
raw.prepare('UPDATE discord_notification_config SET guild_id=?,channel_id=?,enabled=1,category_mask=31 WHERE id=1').run(guild,channel);
const endpoint='https://web.push.apple.com/synthetic-cron-fixture-not-real';
const oldFetch=globalThis.fetch;
globalThis.fetch=async (url,options)=>{assert.equal(String(url),endpoint);assert.equal(options.method,'POST');assert.equal(options.headers['Content-Encoding'],'aes128gcm');push++;return new Response(null,{status:201})};
// An ordinary idle two-minute cron not coinciding with roster/native polls or
// daily maintenance. Actual queue timestamps still use the current clock.
async function tick(){
 history.length=0;const jobs=[];
 await worker.scheduled({scheduledTime:Date.UTC(2026,0,1,12,2)},env,{waitUntil:p=>jobs.push(p)});
 await Promise.all(jobs);
 return {statements:history.length,locks:history.filter(x=>x.method==='run'&&x.sql.includes('sync_lock')).length};
}
const idle=async()=>{const result=await tick();assert.deepEqual(result,{statements:3,locks:0});assert.equal(history.filter(x=>x.changes).length,0);assert(!history.some(x=>x.sql.includes('discord_setup_command_registration')));return result};
const queue=(id,status,next,updated=at())=>raw.prepare("INSERT INTO sync_inbox(id,payload,status,created,updated,next_attempt) VALUES(?,? ,?,?,?,?)").run(id,JSON.stringify({runs:[]}),status,at(),updated,next);
const syncStatus=id=>raw.prepare('SELECT status FROM sync_inbox WHERE id=?').get(id).status;
const notice=(id,generation,status,t,next)=>raw.prepare('INSERT INTO discord_notice_outbox(event_id,generation,category,status,created,updated,next_attempt) VALUES(?,?,\'run_connected\',?,?,?,?)').run(id,generation,status,t,t,next);
const noticeStatus=id=>raw.prepare('SELECT status FROM discord_notice_outbox WHERE event_id=?').get(id).status;
const pushStatus=id=>raw.prepare('SELECT status FROM push_deliveries WHERE event_id=?').get(id).status;
try{
 const metric=await idle();assert.equal(push,0);assert.equal(discord,0);assert.equal(register,0);
 // Future and recent processing records have no due work; no lease writes.
 queue('future','pending',future());queue('recent','processing',null);
 raw.prepare("UPDATE sync_inbox SET created=? WHERE id='recent'").run(past());
 await idle();assert.equal(syncStatus('future'),'pending');assert.equal(syncStatus('recent'),'processing');
 queue('due','pending',null);
 const due=await tick();assert(due.locks>=2);assert.equal(syncStatus('due'),'done');
 raw.prepare("UPDATE sync_inbox SET updated=? WHERE id='recent'").run(past());
 await tick();assert.equal(syncStatus('recent'),'failed');assert.equal(raw.prepare("SELECT failure_kind FROM sync_inbox WHERE id='recent'").get().failure_kind,'stale');
 assert.equal(syncStatus('future'),'pending');
 await idle();
 // Notification-only work must drain, including explicit retries, without a
 // sync job or a browser. Preserve provider cooldown and future backoff.
 let t=epoch();notice('discord-future',1,'pending',t,t+3600);
 notice('discord-cooldown',1,'pending',t,t);
 raw.prepare('UPDATE discord_notification_config SET cooldown_until=? WHERE id=1').run(t+3600);
 await idle();assert.equal(discord,0);
 notice('discord-stale',1,'sending',t-61,t-61);
 notice('discord-obsolete',0,'pending',t,t+3600);
 notice('discord-recent',1,'sending',t,t);
 await tick();assert.equal(noticeStatus('discord-stale'),'uncertain');assert.equal(noticeStatus('discord-obsolete'),'cancelled');assert.equal(noticeStatus('discord-recent'),'sending');assert.equal(discord,0);
 await idle();raw.prepare('UPDATE discord_notification_config SET cooldown_until=0 WHERE id=1').run();
 await tick();assert.equal(noticeStatus('discord-cooldown'),'accepted');assert.equal(discord,1);assert.equal(noticeStatus('discord-future'),'pending');
 await idle();assert.equal(register,0);
 // Real encryption and mock transport for due and stale web-push retries.
 raw.prepare('INSERT INTO push_subscriptions(id,actor,endpoint,p256dh,auth,active,created,updated) VALUES(?,?,?,?,?,1,?,?)').run('fixture-sub','legacy-fixture',endpoint,'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4','BTBZMqHH6r4Tts7J_aSIgg',at(),at());
 const delivery=(id,status,next,updated=at(),sub='fixture-sub')=>raw.prepare('INSERT INTO push_deliveries(event_id,subscription_id,payload,status,attempts,next_attempt,updated) VALUES(?,?,?,?,0,?,?)').run(id,sub,JSON.stringify({title:'Fixture',body:'Test',tag:id,url:'/'}),status,next,updated);
 delivery('push-future','pending',future());delivery('push-recent','sending',past());
 await idle();assert.equal(push,0);
 delivery('push-due','pending',past());delivery('push-stale','sending',past(),past());
 await tick();assert.equal(push,2);assert.equal(pushStatus('push-due'),'accepted');assert.equal(pushStatus('push-stale'),'accepted');assert.equal(pushStatus('push-future'),'pending');assert.equal(pushStatus('push-recent'),'sending');
 await idle();
 // An expired/revoked authorization can never wake a useless send or leak
 // a delivery. Per-send authorization also remains in the delivery worker.
 raw.prepare('INSERT INTO push_subscriptions(id,actor,endpoint,p256dh,auth,active,created,updated) VALUES(?,?,?,?,?,1,?,?)').run('revoked-sub','console-master:'+'f'.repeat(64),endpoint,'unused','unused',at(),at());
 delivery('push-revoked','pending',past(),past(),'revoked-sub');
 await idle();assert.equal(push,2);
 // Query errors never silently strand due work: use the original processor.
 queue('probe-failure','pending',null);failProbe=true;
 assert((await tick()).locks>=2);assert.equal(syncStatus('probe-failure'),'done');failProbe=false;
 await idle();assert.equal(push,2);assert.equal(discord,1);
 console.log(`Idle cron: ${metric.statements} statements (one read-only probe, two retained maintenance checks), zero lock writes or provider calls. Due sync, stale jobs, notification cooldown and retry, authorization, and failure fallback passed.`);
}finally{globalThis.fetch=oldFetch;raw.close()}
