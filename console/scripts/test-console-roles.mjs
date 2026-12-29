import {currentRun} from './current-run-fixture.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker,{DiscordSetup} from '../worker/index.js';
import {applyRoster,ingest} from '../worker/studio.js';
import {pruneRetiredWorkflowGenerations} from '../worker/retired-workflow-generations.js';
import {DELEGATED_CLAIM_SQL,DELEGATED_PREAPPLY_SQL,DELEGATED_RESOLVE_SQL,delegatedRequestGuard,delegatedPushGuard,cancelInvalidDelegatedRequests,pruneExpiredSessions,pruneExpiredRateBuckets,pruneCredentialJournals} from '../worker/console-roles.js';
const raw=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
let beforeRun,beforeRead;
const DB={prepare(sql){const p=raw.prepare(sql),bind=(...a)=>({first:async()=>{const r=p.get(...a);if(beforeRead)await beforeRead(sql);return r},all:async()=>({results:p.all(...a)}),run:async()=>{if(beforeRun)await beforeRun(sql);return {meta:p.run(...a)}}});return {bind,...bind()}},batch:async items=>{raw.exec('BEGIN');try{const out=[];for(const i of items)out.push(await i.run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}};
const base='https://console.pidailey.workers.dev',env={DB},hash=async x=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))).toString('hex'),epoch=()=>Math.floor(Date.now()/1000),token=n=>Buffer.alloc(32,n).toString('base64url');
const ownerProof=token(9),ownerVerifier=await hash(ownerProof),ownerToken=token(10),ownerId=await hash(ownerToken),master='__Host-pidailey_key='+ownerToken;
raw.prepare('INSERT INTO owner_key(id,salt,verifier) VALUES(1,?,?)').run('a'.repeat(64),ownerVerifier);
raw.prepare('INSERT INTO owner_sessions VALUES(?,?)').run(ownerId,epoch()+86400);
const A={id:'googledrive_fixture_a',email:'a@example.test',label:'Fixture A'},B={id:'googledrive_fixture_b',email:'b@example.test',label:'Fixture B'},C={id:'googledrive_fixture_c',email:'c@example.test',label:'Fixture C'};
const proof=token(22),verifier=await hash(proof);
await applyRoster(DB,{roster:[A,B,C],drives:[{...A,files:[{name:'own-a'}]},{...B,files:[{name:'private-b'}]},{...C,files:[{name:'none-c'}]}]});
for(const p of [A,B,C])raw.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(p.id,p.email,verifier,'folder-'+p.id,'key-'+p.id,'generation-'+p.id);
let roleSeq=0;const role=(p,mode)=>raw.prepare("INSERT INTO monitor_permissions VALUES(?,?,?,?) ON CONFLICT(profile) DO UPDATE SET mode=excluded.mode,updated=excluded.updated").run(p.id,p.email,mode,new Date(Date.now()+roleSeq++).toISOString());
role(A,'full');role(B,'read_only');
const call=(path,method='GET',body,who,headers={})=>worker.fetch(new Request(base+path,{method,headers:{...(method==='POST'?{origin:base,'content-type':'application/json'}:{}),...(who?{cookie:who}:{}),...headers},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)}),env);
const login=async(p,who)=>{const r=await call('/auth/drive-unlock','POST',{email:p.email,proof},who);assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0]};
let a=await login(A),b=await login(B),c=await login(C);
const clear=()=>raw.prepare("DELETE FROM auth_rate WHERE id LIKE 'stepup:%'").run();
const challenge=async(path,body,who=a)=>{clear();return call('/api/security/step-up/challenge','POST',{action:path,payloadHash:await hash(JSON.stringify(body))},who)};
const step=async(path,body,who=a)=>{const r=await challenge(path,body,who);assert.equal(r.status,200);return (await r.json()).challenge};
const finish=(path,body,code,who=a,derived=proof)=>call(path,'POST',body,who,{'X-Console-Step-Up':code,'X-Console-Step-Up-Proof':derived});
// Portal approval is Full-role only, regardless of verified Console login mechanism.
assert.equal((await call('/api/workflow-portal/users','GET',undefined,a)).status,403);
assert.equal((await call('/api/workflow-portal/users','GET',undefined,b)).status,403);
assert.equal((await call('/api/workflow-portal/users','GET',undefined,master)).status,403,'unlinked master is not Workflow owner proof');
const dashboard=async(who,profile)=>{const r=await call('/api/dashboard'+(profile?'?profile='+profile:''),'GET',undefined,who);assert.equal(r.status,200);return r.json()};
const run=currentRun({run:'fixture-run',doneThrough:'02-voiceover'});
await ingest(DB,{runs:[run]},env);
const head='c'.repeat(40);raw.prepare("INSERT INTO workspace VALUES('github_observation',?,?)").run(JSON.stringify({sha:head,observedAt:new Date().toISOString(),runs:[{run:run.run,revision:1}]}),new Date().toISOString());
raw.prepare("INSERT INTO run_lifecycle VALUES(?,1,1,?)").run(run.run,new Date().toISOString());
for(const [who,mode] of [[master,'full'],[a,'full'],[b,'read_only'],[c,'none']])assert.equal((await dashboard(who)).role,mode);
assert.equal((await dashboard(a,B.id)).account,B.id);
assert.equal((await dashboard(a,B.id)).actorProfile,A.id);
// Managed enrollment is independently verified even if the global legacy roster ages out.
{
 const original=raw.prepare("SELECT updated FROM workspace WHERE id='drive_roster'").get().updated;
 raw.prepare("INSERT INTO workflow_drive_membership(profile,email,folder_id,key_created,observed_at,connected,managed) VALUES(?,?,?,?,?,1,1)").run(A.id,A.email,'folder-'+A.id,'generation-'+A.id,Date.now());
 const stale=new Date(Date.now()-90*60000).toISOString();
 raw.prepare("UPDATE workspace SET updated=? WHERE id='drive_roster'").run(stale);
 const managed=await dashboard(a);
 assert.equal(managed.role,'full');assert.equal(managed.actorProfile,A.id);assert.equal(managed.actorAccessVerified,true);
 assert.equal(managed.roster.accessState,'paused','legacy telemetry remains honestly stale');
 assert.equal((await call('/api/cloudflare-stats','GET',undefined,a)).status,200);
 assert.notEqual((await call('/api/dashboard','GET',undefined,b)).status,200,'legacy stale roster still denies unverified actor');
 raw.prepare("UPDATE workflow_drive_membership SET connected=0 WHERE profile=?").run(A.id);
 assert.notEqual((await call('/api/dashboard','GET',undefined,a)).status,200,'lost managed membership still denies');
 raw.prepare("DELETE FROM workflow_drive_membership WHERE profile=?").run(A.id);
 raw.prepare("UPDATE workspace SET updated=? WHERE id='drive_roster'").run(original);
}

for(const [who,profile,file] of [[b,B.id,'private-b'],[c,C.id,'none-c']]){
 const d=await dashboard(who,A.id);assert.equal(d.account,profile);assert.equal(d.actorProfile,profile);assert.equal(d.drive.files[0].name,file);assert.equal(d.profiles.length,1);assert(!JSON.stringify(d).includes('@'));assert.equal(d.workspace.runs[0].run,run.run);
}
for(const path of ['/api/cloudflare-stats','/api/reliability','/api/native-sync','/api/monitor-permissions','/api/drive-key/lifecycle','/api/discord/notifications']){
 assert.equal((await call(path,'GET',undefined,b)).status,200);assert.equal((await call(path,'GET',undefined,c)).status,403);
}
const target='/api/security/recover-owner',body={confirmed:true,newSalt:'b'.repeat(64),newProof:token(31)};
assert.equal((await challenge(target,body,b)).status,403);assert.equal((await challenge(target,body,c)).status,403);
assert.equal((await call(target,'POST',body,a)).status,403);
assert.equal((await challenge('/api/service/status',body,a)).status,400);
let code=await step(target,body);
assert(!JSON.stringify(raw.prepare('SELECT * FROM console_stepup').all()).includes(code));assert(!JSON.stringify(raw.prepare('SELECT * FROM console_stepup').all()).includes(proof));
assert.equal((await finish(target,{...body,newSalt:'c'.repeat(64)},code)).status,403);
assert.equal((await finish(target,body,code,a,token(99))).status,403);
assert.equal((await finish('/api/security/revoke',{scope:'owner',confirmed:true},code)).status,403);
assert.equal((await finish(target,body,code,b)).status,403);
raw.prepare('UPDATE console_stepup SET expires=?').run(epoch()-1);assert.equal((await finish(target,body,code)).status,403);
code=await step(target,body);role(A,'read_only');role(A,'full');assert.equal((await finish(target,body,code)).status,403);
code=await step(target,body);raw.prepare('UPDATE owner_key SET salt=? WHERE id=1').run('d'.repeat(64));assert.equal((await finish(target,body,code)).status,403);
raw.prepare('INSERT OR IGNORE INTO owner_sessions VALUES(?,?)').run(ownerId,epoch()+86400);
code=await step(target,body);beforeRun=async sql=>{if(sql.startsWith('UPDATE owner_key SET salt=')){beforeRun=null;role(A,'read_only')}};
assert.equal((await finish(target,body,code)).status,409);assert.equal(raw.prepare('SELECT verifier FROM owner_key').get().verifier,ownerVerifier);assert(raw.prepare('SELECT 1 FROM owner_sessions WHERE id=?').get(ownerId));
role(A,'full');code=await step(target,body);
const success=await finish(target,body,code);assert.equal(success.status,200);assert.equal(raw.prepare('SELECT verifier FROM owner_key').get().verifier,await hash(body.newProof));assert.equal(raw.prepare('SELECT COUNT(*) n FROM owner_sessions').get().n,0);assert.equal((await finish(target,body,code)).status,403);assert.equal((await dashboard(a)).role,'full');assert.equal((await dashboard(b)).role,'read_only');
assert(!JSON.stringify(await success.json()).includes(body.newProof));
// Alternate credential retirement and ambiguous dual live cookies.
const masterLogin=await call('/auth/unlock','POST',{proof:body.newProof},a);assert.equal(masterLogin.status,200);assert.equal((await call('/api/dashboard','GET',undefined,a)).status,401);const master2=masterLogin.headers.get('set-cookie').split(';')[0];
a=await login(A,master2);assert.equal((await call('/api/dashboard','GET',undefined,master2)).status,401);assert.equal((await dashboard(a)).role,'full');
const otherMaster=await call('/auth/unlock','POST',{proof:body.newProof});const master3=otherMaster.headers.get('set-cookie').split(';')[0];
assert.equal((await call('/api/dashboard','GET',undefined,master3+'; '+a)).status,403);
assert.equal((await call('/auth/session','POST',{},master3+'; '+a)).status,403);
// Exact Full workflow request source and generation-bound claim. No live provider call.
const request={profile:B.id,run:run.run,revision:1,kind:'render_backend',value:'internal',confirmed:true};
for(const retired of ['better_colab_mcp','colab'])assert.equal((await call('/api/request','POST',{...request,value:retired},a)).status,400);
assert.equal((await call('/api/request','POST',request,b)).status,403);assert.equal((await call('/api/request','POST',request,c)).status,403);
assert.equal((await call('/api/request','POST',request,a)).status,409);
assert.equal(raw.prepare("SELECT count(*) n FROM requests").get().n,0);
let seedIndex=0;
// Historical queued request fixture only. Current V7 native requests cannot be created by this API.
function seedHistorical(){const id='historical-delegated-'+(++seedIndex),now=new Date().toISOString(),session=raw.prepare('SELECT id,key_created FROM drive_access_sessions WHERE profile=? ORDER BY expires DESC LIMIT 1').get(A.id),permission=raw.prepare('SELECT updated FROM monitor_permissions WHERE profile=?').get(A.id),target=raw.prepare('SELECT email,created FROM drive_access_keys WHERE profile=?').get(B.id);
raw.prepare("INSERT INTO requests(id,actor,profile,run,revision,kind,value,status,created,updated,actor_session,actor_role_updated,actor_key_created,actor_target_email,actor_target_key_created,actor_run_epoch,actor_run_head) VALUES(?,?,?,?,1,'render_backend','colab','pending',?,?,?,?,?,?,?,1,?)").run(id,'cloudflare-drive:'+A.id,B.id,run.run,now,now,session.id,permission.updated,session.key_created,target.email,target.created,head);return {id}}
// The queued request and delivery checks use exactly the live actor's managed
// membership policy, not the unrelated legacy-roster freshness timestamp.
{
 const original=raw.prepare("SELECT updated FROM workspace WHERE id='drive_roster'").get().updated;
 const fixture=seedHistorical(),row=raw.prepare('SELECT actor_session FROM requests WHERE id=?').get(fixture.id);
 const allowed=()=>raw.prepare("SELECT COUNT(*) n FROM requests WHERE id=? AND "+delegatedRequestGuard).get(fixture.id).n;
 const pushAllowed=()=>raw.prepare("SELECT COUNT(*) n FROM (SELECT ? AS actor) sub WHERE "+delegatedPushGuard('sub')).get('console-delegated:'+row.actor_session).n;
 const setRoster=stamp=>raw.prepare("UPDATE workspace SET updated=? WHERE id='drive_roster'").run(stamp);
 raw.prepare("INSERT INTO workflow_drive_membership(profile,email,folder_id,key_created,observed_at,connected,managed) VALUES(?,?,?,?,?,1,1)").run(A.id,A.email,'folder-'+A.id,'generation-'+A.id,Date.now());
 setRoster(new Date(Date.now()-90*60000).toISOString());
 assert.equal(allowed(),1);assert.equal(pushAllowed(),1);
 await cancelInvalidDelegatedRequests(DB);assert.equal(raw.prepare('SELECT status FROM requests WHERE id=?').get(fixture.id).status,'pending');
 setRoster(original);
 raw.prepare('UPDATE workflow_drive_membership SET observed_at=? WHERE profile=?').run(Date.now()-36*60000,A.id);
 assert.equal(allowed(),0);assert.equal(pushAllowed(),0);
 raw.prepare('UPDATE workflow_drive_membership SET observed_at=?,connected=0 WHERE profile=?').run(Date.now(),A.id);
 assert.equal(allowed(),0);assert.equal(pushAllowed(),0);
 raw.prepare('UPDATE workflow_drive_membership SET connected=1,key_created=? WHERE profile=?').run('old-generation',A.id);
 assert.equal(allowed(),0);assert.equal(pushAllowed(),0);
 raw.prepare('DELETE FROM workflow_drive_membership WHERE profile=?').run(A.id);
 assert.equal(allowed(),1);assert.equal(pushAllowed(),1);
 setRoster(new Date(Date.now()-90*60000).toISOString());
 assert.equal(allowed(),0);assert.equal(pushAllowed(),0);
 setRoster(original);raw.prepare('DELETE FROM requests WHERE id=?').run(fixture.id);
}
const queued=seedHistorical();
const stored=raw.prepare('SELECT * FROM requests WHERE id=?').get(queued.id);assert.equal(stored.actor,'cloudflare-drive:'+A.id);assert.equal(stored.actor_target_email,B.email);assert.equal(stored.actor_run_epoch,1);assert.equal(stored.actor_run_head,head);
assert.equal(raw.prepare("SELECT COUNT(*) n FROM requests WHERE id=? AND "+delegatedRequestGuard).get(queued.id).n,1);
let claim='fixture-claim-1';
const claimArgs=[claim,stored.id,stored.profile,stored.run,stored.revision,stored.kind,stored.value,stored.created,head];
assert(raw.prepare(DELEGATED_CLAIM_SQL).get(...claimArgs));assert.equal(raw.prepare(DELEGATED_CLAIM_SQL).get(...claimArgs),undefined);
assert(raw.prepare(DELEGATED_PREAPPLY_SQL).get(stored.id,claim));
role(A,'read_only');assert.equal(raw.prepare(DELEGATED_PREAPPLY_SQL).get(stored.id,claim),undefined);
assert.equal(raw.prepare(DELEGATED_RESOLVE_SQL).run('cancelled','No external action',stored.id,claim).changes,1);
role(A,'full');
assert.equal((await call('/api/request','POST',request,a)).status,409);const queued2=seedHistorical();const s2=raw.prepare('SELECT * FROM requests WHERE id=?').get(queued2.id);claim='fixture-claim-2';
assert(raw.prepare(DELEGATED_CLAIM_SQL).get(claim,s2.id,s2.profile,s2.run,s2.revision,s2.kind,s2.value,s2.created,head));
raw.prepare('UPDATE requests SET claim_expires=? WHERE id=?').run(epoch()-1,s2.id);await cancelInvalidDelegatedRequests(DB);assert.equal(raw.prepare('SELECT status FROM requests WHERE id=?').get(s2.id).status,'blocked');
assert.equal(raw.prepare(DELEGATED_RESOLVE_SQL).run('applied','unverified',s2.id,claim).changes,0);
// Exact target change or source revision invalidates pending authority.
role(A,'full');assert.equal((await call('/api/request','POST',request,a)).status,409);const q3=seedHistorical();
raw.prepare('UPDATE drive_access_keys SET created=? WHERE profile=?').run('replacement-generation',B.id);await cancelInvalidDelegatedRequests(DB);assert.equal(raw.prepare('SELECT status FROM requests WHERE id=?').get(q3.id).status,'cancelled');
// Signed delegated setup uses the same exact step-up and still-live role at
// interaction consumption, not a forged master principal.
const app='123456789012345678',guild='123456789012345679',channel='123456789012345680';
const signing=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
env.DISCORD_APPLICATION_ID=app;env.DISCORD_PUBLIC_KEY=Buffer.from(await crypto.subtle.exportKey('raw',signing.publicKey)).toString('hex');
env.DISCORD_NOTIFICATION_POLICY_READY='true';env.DISCORD_INTERACTIONS_READY='true';env.DISCORD_IDENTITY={registerSetupCommand:async()=>({status:'registered'}),notify:async()=>{throw Error('No real sends in fixture')}};
const signed=async(code,n)=>{const t=String(epoch()),data={application_id:app,version:1,type:2,id:'123456789012345'+n,guild_id:guild,channel_id:channel,channel:{id:channel,type:0},context:0,authorizing_integration_owners:{'0':guild},member:{permissions:'32'},app_permissions:'3072',data:{type:1,name:'setup',options:[{name:'code',type:3,value:code}]}};const bytes=new TextEncoder().encode(JSON.stringify(data)),sig=Buffer.from(await crypto.subtle.sign('Ed25519',signing.privateKey,Buffer.concat([Buffer.from(t),bytes]))).toString('hex');return [bytes,sig,t]};
const discordPath='/api/discord/notifications/code',setupBody={confirmed:true},registrationPath='/api/discord/notifications/register';
let registrationCode=await step(registrationPath,setupBody);assert.equal((await finish(registrationPath,setupBody,registrationCode)).status,200);
code=await step(discordPath,setupBody);let setupCode=await finish(discordPath,setupBody,code);assert.equal(setupCode.status,200);let setupValue=(await setupCode.json()).code;
const setup=new DiscordSetup({},env);role(A,'read_only');assert.equal(await setup.accept(...await signed(setupValue,701)),'denied');
role(A,'full');code=await step(discordPath,setupBody);setupCode=await finish(discordPath,setupBody,code);assert.equal(setupCode.status,200);setupValue=(await setupCode.json()).code;
assert.equal(await setup.accept(...await signed(setupValue,702)),'bound');assert.equal(await setup.accept(...await signed(setupValue,703)),'denied');
const fullNotice=await(await call('/api/discord/notifications','GET',undefined,a)).json();assert.equal(fullNotice.config.channelId,channel);assert.equal(fullNotice.config.enabled,false);
b=await login(B);const roNotice=await(await call('/api/discord/notifications','GET',undefined,b)).json();assert.equal(roNotice.config.channelId,null);assert.equal(roNotice.config.linked,true);
// New root+delegated Full push subscriptions are session-scoped. Rebinding
// requires exact inactive endpoint/key/auth, and old pending deliveries are retired.
const v=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
env.VAPID_PRIVATE_JWK=JSON.stringify(await crypto.subtle.exportKey('jwk',v.privateKey));env.VAPID_SUBJECT=base;
const device=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
const sub={endpoint:'https://web.push.apple.com/fixture-no-network',keys:{p256dh:Buffer.from(await crypto.subtle.exportKey('raw',device.publicKey)).toString('base64url'),auth:Buffer.alloc(16,4).toString('base64url')}};
const subscription=await call('/api/push/subscribe','POST',sub,master3);assert.equal(subscription.status,200);const sid=(await subscription.json()).id;
assert(raw.prepare("SELECT 1 FROM push_subscriptions WHERE id=? AND actor LIKE 'console-master:%' AND active=1").get(sid));
assert.equal((await call('/api/push/subscribe','POST',sub,a)).status,400); // active distinct actor is not transferable
assert.equal((await call('/auth/lock','POST',undefined,master3)).status,200);assert.equal(raw.prepare('SELECT active FROM push_subscriptions WHERE id=?').get(sid).active,0);
raw.prepare("INSERT INTO push_deliveries(event_id,subscription_id,payload,status,next_attempt,updated) VALUES(?,?,?,'pending',?,?)").run('old-fixture-event',sid,'{}',new Date().toISOString(),new Date().toISOString());
assert.equal((await call('/api/push/subscribe','POST',{...sub,keys:{...sub.keys,auth:Buffer.alloc(16,7).toString('base64url')}},a)).status,400);
assert.equal((await call('/api/push/subscribe','POST',sub,a)).status,200);assert(raw.prepare("SELECT 1 FROM push_subscriptions WHERE id=? AND actor LIKE 'console-delegated:%' AND active=1").get(sid));assert.equal(raw.prepare("SELECT status FROM push_deliveries WHERE event_id='old-fixture-event'").get().status,'failed');
role(A,'read_only');assert.equal(raw.prepare('SELECT active FROM push_subscriptions WHERE id=?').get(sid).active,0);assert.equal((await call('/api/push/subscribe','POST',sub,a)).status,403);
role(A,'full');assert.equal(raw.prepare('SELECT active FROM push_subscriptions WHERE id=?').get(sid).active,0);
// Legacy migration pauses only canonical global master rows, not private Site rows.
const migrationFixture=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')&&x<'0015').sort())migrationFixture.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
for(const actor of ['cloudflare-owner','site-fixture'])migrationFixture.prepare('INSERT INTO push_subscriptions(id,actor,endpoint,p256dh,auth,created,updated) VALUES(?,?,?,?,?,?,?)').run(actor,actor,'fixture','fixture','fixture','fixture','fixture');
migrationFixture.exec(readFileSync(new URL('../migrations/0015_console_roles.sql',import.meta.url),'utf8'));assert.equal(migrationFixture.prepare("SELECT active FROM push_subscriptions WHERE actor='cloudflare-owner'").get().active,0);assert.equal(migrationFixture.prepare("SELECT active FROM push_subscriptions WHERE actor='site-fixture'").get().active,1);
// Expired rate rows only; current and previous bucket preserved.
const bucket=Math.floor(Date.now()/600000);raw.prepare('INSERT INTO auth_rate VALUES(?,?,?)').run('old-fixture',bucket-2,8);raw.prepare('INSERT INTO auth_rate VALUES(?,?,?)').run('previous-fixture',bucket-1,8);raw.prepare('INSERT INTO auth_rate VALUES(?,?,?)').run('current-fixture',bucket,8);await pruneExpiredRateBuckets(DB);
assert.equal(raw.prepare("SELECT COUNT(*) n FROM auth_rate WHERE id='old-fixture'").get().n,0);assert.equal(raw.prepare("SELECT COUNT(*) n FROM auth_rate WHERE id IN ('previous-fixture','current-fixture')").get().n,2);
// Daily expiry maintenance: exact cutoff, bounded indexed batches and the
// existing session deletion trigger scopes. Independent in-memory fixture.
{
 const expireDb=new DatabaseSync(':memory:');
 expireDb.exec('PRAGMA foreign_keys=ON');
 for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())expireDb.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const bound={prepare(sql){const p=expireDb.prepare(sql);return {bind(...args){return {run:async()=>({meta:p.run(...args)})}}}},batch:async items=>{expireDb.exec('BEGIN');try{const out=[];for(const i of items)out.push(await i.run());expireDb.exec('COMMIT');return out}catch(e){expireDb.exec('ROLLBACK');throw e}}};
 const cutoff=1800000000,profile='googledrive_expiry_fixture',email='expiry@example.test',generation='fixture-generation',stamp='2026-01-01T00:00:00Z';
 expireDb.prepare('INSERT INTO drive_profiles(id,email,payload,updated,active) VALUES(?,?,?,?,1)').run(profile,email,'{}',stamp);
 expireDb.prepare('INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)').run(profile,email,'fixture-verifier','fixture-folder','fixture-file',generation);
 expireDb.prepare('INSERT INTO monitor_permissions(profile,email,mode,updated) VALUES(?,?,?,?)').run(profile,email,'full',stamp);
 for(let i=0;i<101;i++){
  expireDb.prepare('INSERT INTO owner_sessions VALUES(?,?)').run('m-exp-'+i,cutoff-100+i);
  expireDb.prepare('INSERT INTO drive_access_sessions VALUES(?,?,?,?,?)').run('d-exp-'+i,profile,email,generation,cutoff-100+i);
 }
 expireDb.prepare('INSERT INTO owner_sessions VALUES(?,?)').run('m-live',cutoff+1);
 expireDb.prepare('INSERT INTO drive_access_sessions VALUES(?,?,?,?,?)').run('d-live',profile,email,generation,cutoff+1);
 for(const [scope,id] of [['owner','m-exp-0'],['owner','m-live'],['drive','d-exp-0'],['drive','d-live']]){
  const fk=scope==='owner'?'owner_id':'drive_id';
  expireDb.prepare('INSERT INTO session_info(display_id,'+fk+',first_seen,last_seen) VALUES(?,?,?,?)').run(id,id,cutoff-200,cutoff-100);
  expireDb.prepare('INSERT INTO push_subscriptions(id,actor,endpoint,p256dh,auth,created,updated) VALUES(?,?,?,?,?,?,?)').run(id,(scope==='owner'?'console-master:':'console-delegated:')+id,'fixture-endpoint','fixture-p256dh','fixture-auth',stamp,stamp);
 }
 expireDb.prepare('INSERT INTO push_subscriptions(id,actor,endpoint,p256dh,auth,created,updated) VALUES(?,?,?,?,?,?,?)').run('site','site-fixture','fixture','fixture','fixture',stamp,stamp);
 expireDb.prepare("INSERT INTO push_deliveries(event_id,subscription_id,payload,status,next_attempt,updated) VALUES('accepted-fixture','d-exp-0','{}','accepted',?,?)").run(stamp,stamp);
 expireDb.prepare("INSERT INTO push_deliveries(event_id,subscription_id,payload,status,next_attempt,updated) VALUES('pending-fixture','d-live','{}','pending',?,?)").run(stamp,stamp);
 for(const [id,state,actor] of [['expired-pending','pending','d-exp-0'],['live-pending','pending','d-live'],['expired-applying','applying','d-exp-0']]){
  expireDb.prepare('INSERT INTO requests(id,actor,profile,run,revision,kind,value,status,created,updated,actor_session) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,'fixture',profile,'',0,'refresh','accounts',state,stamp,stamp,actor);
 }
 expireDb.prepare("INSERT INTO console_stepup(id,session_id,profile,key_created,role_updated,action,payload_hash,expires) VALUES('valid-proof','d-live',?,?,?,'/api/security/revoke','fixture-hash',?)").run(profile,generation,stamp,cutoff+120);
 await assert.rejects(pruneExpiredSessions(bound,NaN),/Invalid session cleanup time/);
 const count=table=>expireDb.prepare('SELECT COUNT(*) n FROM '+table).get().n;
 await pruneExpiredSessions(bound,cutoff*1000);
 assert.equal(count('owner_sessions'),2);assert.equal(count('drive_access_sessions'),2);
 assert(expireDb.prepare("SELECT 1 FROM owner_sessions WHERE id='m-exp-100'").get());
 assert(expireDb.prepare("SELECT 1 FROM drive_access_sessions WHERE id='d-exp-100'").get());
 assert.equal(count('session_info'),2);
 for(const id of ['m-exp-0','d-exp-0'])assert.equal(expireDb.prepare('SELECT active FROM push_subscriptions WHERE id=?').get(id).active,0);
 for(const id of ['m-live','d-live','site'])assert.equal(expireDb.prepare('SELECT active FROM push_subscriptions WHERE id=?').get(id).active,1);
 assert.equal(expireDb.prepare("SELECT status FROM requests WHERE id='expired-pending'").get().status,'cancelled');
 assert.equal(expireDb.prepare("SELECT status FROM requests WHERE id='live-pending'").get().status,'pending');
 assert.equal(expireDb.prepare("SELECT status FROM requests WHERE id='expired-applying'").get().status,'applying');
 assert.equal(expireDb.prepare("SELECT status FROM push_deliveries WHERE event_id='accepted-fixture'").get().status,'accepted');
 assert.equal(expireDb.prepare("SELECT status FROM push_deliveries WHERE event_id='pending-fixture'").get().status,'pending');
 assert.equal(count('drive_access_keys'),1);assert.equal(count('monitor_permissions'),1);
 assert(expireDb.prepare("SELECT 1 FROM console_stepup WHERE id='valid-proof' AND session_id='d-live'").get());
 await pruneExpiredSessions(bound,cutoff*1000);assert.equal(count('owner_sessions'),1);assert.equal(count('drive_access_sessions'),1);
 const before=expireDb.prepare('SELECT total_changes() n').get().n;
 await pruneExpiredSessions(bound,cutoff*1000);assert.equal(expireDb.prepare('SELECT total_changes() n').get().n,before);
 // Verified credential completion is the only proof allowing journal scrubs.
 expireDb.prepare('INSERT INTO owner_key(id,salt,verifier,invite_hash,invite_expires) VALUES(1,?,?,?,?)').run('master-salt','master-verifier','expired-invite',cutoff);
 const rotation=expireDb.prepare("INSERT INTO drive_key_rotations(id,profile,email,folder_id,key_file_id,key_created,status,created,updated,old_md5,next_md5,next_size,next_verifier,next_created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
 for(const [id,status] of [['completed','completed'],['pending','processing'],['blocked','blocked']])rotation.run(id,profile,email,'fixture-folder','fixture-file',generation,status,stamp,stamp,'old-md5','new-md5',43,'next-verifier','new-generation');
 expireDb.prepare("INSERT INTO drive_onboarding VALUES(?,?,?,?,?,?,?)").run(profile,email,'fixture-folder','fixture-verifier','active-md5',43,generation);
 expireDb.prepare("INSERT INTO drive_onboarding VALUES(?,?,?,?,?,?,?)").run('unresolved','unresolved@example.test','pending-folder','pending-verifier','pending-md5',43,'pending-generation');
 const lifecycle=expireDb.prepare("INSERT INTO drive_key_lifecycle(email,profile,folder_id,key_file_id,key_created,job,status,updated,next_md5,next_size,next_verifier,next_created,next_file_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
 lifecycle.run('retired@example.test','retired','folder','file',generation,'old-job','revoked',stamp,'md5',43,'verifier','new-generation','new-file');
 lifecycle.run('pending@example.test','gen-pending','folder','file',generation,'pending-job','generate_pending',stamp,'md5',43,'verifier','new-generation','new-file');
 await pruneCredentialJournals(bound,cutoff*1000);
 assert.deepEqual({...expireDb.prepare("SELECT salt,verifier,invite_hash,invite_expires FROM owner_key").get()},{salt:'master-salt',verifier:'master-verifier',invite_hash:null,invite_expires:null});
 const completed=expireDb.prepare("SELECT old_md5,next_md5,next_size,next_verifier,next_created FROM drive_key_rotations WHERE id='completed'").get();
 assert.deepEqual({...completed},{old_md5:null,next_md5:null,next_size:null,next_verifier:null,next_created:'new-generation'});
 for(const id of ['pending','blocked'])assert.equal(expireDb.prepare("SELECT next_verifier FROM drive_key_rotations WHERE id=?").get(id).next_verifier,'next-verifier');
 assert.equal(expireDb.prepare("SELECT next_verifier FROM drive_key_lifecycle WHERE status='revoked'").get().next_verifier,null);
 assert.equal(expireDb.prepare("SELECT next_verifier FROM drive_key_lifecycle WHERE status='generate_pending'").get().next_verifier,'verifier');
 assert.equal(expireDb.prepare('SELECT profile FROM drive_onboarding').get().profile,'unresolved');
 assert.equal(expireDb.prepare('SELECT verifier FROM drive_access_keys WHERE profile=?').get(profile).verifier,'fixture-verifier');
 assert.equal(expireDb.prepare('SELECT COUNT(*) n FROM drive_access_sessions').get().n,1);
 expireDb.prepare('UPDATE owner_key SET invite_hash=?,invite_expires=?').run('valid-invite',cutoff+1);
 const untouched=expireDb.prepare('SELECT total_changes() n').get().n;
 await pruneCredentialJournals(bound,cutoff*1000);
 assert.equal(expireDb.prepare('SELECT total_changes() n').get().n,untouched);
 assert.equal(expireDb.prepare('SELECT invite_hash FROM owner_key').get().invite_hash,'valid-invite');
 expireDb.close();
 console.log('PASS bounded expired-session cleanup, exact cutoff, valid-session/step-up preservation, scoped trigger and accepted-history retention.');
}
console.log('PASS unified roles: exact scoped dashboards, Full privilege proof binding/replay/expiry/downgrade, master CAS and session isolation, dual cookies, delegated request atomic claim/expiry/target fences, bounded rate retention; no live provider operations.');

// Actual private dual-D1 schemas: only a terminal rotation/revocation creates
// an exact retired-generation cleanup event, no active-key or account purge.
{
 const source=new DatabaseSync(':memory:'),portal=new DatabaseSync(':memory:');
 source.exec('PRAGMA foreign_keys=ON');portal.exec('PRAGMA foreign_keys=ON');
 const files=readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort();
 for(const f of files.filter(x=>!x.startsWith('0019_')))source.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 portal.exec(readFileSync(new URL('../../portal/migrations/0010_key_auth.sql',import.meta.url),'utf8'));
 const mk=(db,gate={})=>({
  prepare(sql){const p=db.prepare(sql),bind=(...args)=>({first:async()=>{if(gate.failRead){gate.failRead=false;throw Error('transient fixture read failure')}return p.get(...args)},all:async()=>({results:p.all(...args)}),run:async()=>({success:true,meta:p.run(...args)})});return {bind,...bind()}},
  batch:async items=>{if(gate.failBatch){gate.failBatch=false;throw Error('transient fixture write failure')}db.exec('BEGIN');try{const out=[];for(const i of items)out.push(await i.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}
 });
 const gate={},src=mk(source),port=mk(portal,gate),stamp='2026-12-01T00:00:00Z',old='2025-01-01T00:00:00Z',fresh='2025-01-02T00:00:00Z';
 const users=['a','b','c','d'].map(x=>({profile:'googledrive_'+x,email:x+'@example.test',folder:'folder_'+x,file:'file_'+x,id:'account-'+x})),[a,b,c,d]=users;
 const ref=async u=>hash(JSON.stringify(['workflow-run-creator-v1',u.folder,u.email]));
 for(const u of users){
  u.ref=await ref(u);
  source.prepare('INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)').run(u.profile,u.email,'fixture-verifier',u.folder,u.file,old);
  portal.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,created,updated) VALUES(?,?,?,?,'approved','full',1,1)").run(u.id,u.email,u.profile,u.ref);
 }
 const issue=(u,gen,tag,{ownerRef=u.ref,profile=u.profile}={})=>{
  portal.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run('s-'+tag,u.id,gen,9999999999,1);
  portal.prepare('INSERT INTO portal_key_resolutions(id,drive_profile,email,owner_ref,key_created,expires,created) VALUES(?,?,?,?,?,?,?)').run('r-'+tag,profile,u.email,ownerRef,gen,9999999999,1);
  portal.prepare("INSERT INTO portal_key_challenges(id,account_id,email,drive_profile,owner_ref,key_created,code_hash,status,expires,created) VALUES(?,?,?,?,?,?,?,'sent',?,?)").run('c-'+tag,u.id,u.email,profile,ownerRef,gen,'fixture-digest',9999999999,1);
 };
 for(const u of users)issue(u,old,u.id);
 issue(a,fresh,'current-a');issue(b,fresh,'current-b');
 // A previously verified completion backfills only its exact old generation.
 const reserve=(u,id)=>source.prepare("INSERT INTO drive_key_rotations(id,profile,email,folder_id,key_file_id,key_created,status,created,updated,next_created) VALUES(?,?,?,?,?,?,'processing',?,?,?)").run(id,u.profile,u.email,u.folder,u.file,old,stamp,stamp,fresh);
 reserve(a,'rot-a');source.prepare('UPDATE drive_access_keys SET created=? WHERE profile=?').run(fresh,a.profile);
 source.prepare("UPDATE drive_key_rotations SET status='completed' WHERE id='rot-a'").run();
 reserve(c,'rot-c'); // unresolved rotation: no cleanup even if age is old
 source.exec(readFileSync(new URL('../migrations/0019_retired_workflow_generations.sql',import.meta.url),'utf8'));
 assert.equal(source.prepare('SELECT count(*) n FROM workflow_retired_generations').get().n,1);
 // Revocation trigger preserves exact event after lifecycle subsequently changes.
 source.prepare("INSERT INTO drive_key_lifecycle(email,profile,folder_id,key_file_id,key_created,job,status,updated) VALUES(?,?,?,?,?,'revoke-b','revoke_pending',?)").run(b.email,b.profile,b.folder,b.file,old,stamp);
 source.prepare("UPDATE drive_key_lifecycle SET status='revoked' WHERE email=?").run(b.email);
 assert.equal(source.prepare('SELECT count(*) n FROM workflow_retired_generations').get().n,2);
 source.prepare("UPDATE drive_key_lifecycle SET status='generate_pending',job='regen-b' WHERE email=?").run(b.email);
 // Alias rebind is exact stable owner_ref, not cross-email; current alias does
 // not cause the retired-generation records to survive. New generations remain.
 portal.prepare("UPDATE portal_key_accounts SET drive_profile='googledrive_a_alias' WHERE id=?").run(a.id);
 // Same email/generation with a different owner_ref for temporary challenges
 // is NOT an eligible identity; same generation on another owner is untouched.
 portal.prepare('INSERT INTO portal_key_resolutions(id,drive_profile,email,owner_ref,key_created,expires,created) VALUES(?,?,?,?,?,?,?)').run('other-root-resolution',a.profile,a.email,'e'.repeat(64),old,9999999999,1);
 portal.prepare("INSERT INTO portal_key_challenges(id,account_id,email,drive_profile,owner_ref,key_created,code_hash,status,expires,created) VALUES(?,?,?,?,?,?,?,'sent',?,?)").run('other-root-challenge',a.id,a.email,a.profile,'e'.repeat(64),old,'other-digest',9999999999,1);
 // Force old generation active: even a terminal receipt cannot delete current
 // authorized state. Remaining eligible event is independently retried.
 source.prepare('UPDATE drive_access_keys SET created=? WHERE profile=?').run(old,a.profile);
 gate.failBatch=true;assert.equal(await pruneRetiredWorkflowGenerations(src,port),0);
 assert.equal(source.prepare('SELECT count(*) n FROM workflow_retired_generations').get().n,2);
 assert(portal.prepare("SELECT 1 FROM portal_key_sessions WHERE id='s-account-b'").get());
 assert.equal(await pruneRetiredWorkflowGenerations(src,port),1);
 assert(!portal.prepare("SELECT 1 FROM portal_key_sessions WHERE id='s-account-b'").get());
 assert(portal.prepare("SELECT 1 FROM portal_key_sessions WHERE id='s-account-a'").get());
 source.prepare('UPDATE drive_access_keys SET created=? WHERE profile=?').run(fresh,a.profile);
 // Simulate successful delete then lost readback; event remains for safe retry.
 gate.failRead=true;assert.equal(await pruneRetiredWorkflowGenerations(src,port),0);
 assert(!portal.prepare("SELECT 1 FROM portal_key_sessions WHERE id='s-account-a'").get());
 assert.equal(source.prepare('SELECT count(*) n FROM workflow_retired_generations').get().n,1);
 assert.equal(await pruneRetiredWorkflowGenerations(src,port),1);
 assert.equal(await pruneRetiredWorkflowGenerations(src,port),0);
 assert.equal(source.prepare('SELECT count(*) n FROM workflow_retired_generations').get().n,0);
 for(const t of ['portal_key_sessions','portal_key_resolutions','portal_key_challenges']){
  for(const tag of ['current-a','current-b','account-c','account-d'])assert(portal.prepare('SELECT 1 FROM '+t+' WHERE id=?').get(t==='portal_key_sessions'?'s-'+tag:t==='portal_key_resolutions'?'r-'+tag:'c-'+tag));
  assert.equal(portal.prepare('SELECT count(*) n FROM '+t+' WHERE id IN (?,?)').get(t==='portal_key_sessions'?'s-account-a':t==='portal_key_resolutions'?'r-account-a':'c-account-a',t==='portal_key_sessions'?'s-account-b':t==='portal_key_resolutions'?'r-account-b':'c-account-b').n,0);
 }
 assert(portal.prepare("SELECT 1 FROM portal_key_resolutions WHERE id='other-root-resolution'").get());
 assert(portal.prepare("SELECT 1 FROM portal_key_challenges WHERE id='other-root-challenge'").get());
 assert.equal(portal.prepare('SELECT count(*) n FROM portal_key_accounts').get().n,4);
 assert.equal(source.prepare("SELECT status FROM drive_key_rotations WHERE id='rot-a'").get().status,'completed');
 assert.equal(source.prepare("SELECT status FROM drive_key_rotations WHERE id='rot-c'").get().status,'processing');
 source.close();portal.close();
 console.log('PASS terminal exact generation cleanup across two SQLite DBs, transient write/read retry, alias owner binding, current generation and other identities preserved.');
}
