import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash,pbkdf2Sync} from 'node:crypto';
import portal from '../worker/index.js';
import {mac,randomToken} from '../worker/crypto.js';
import {prune} from '../worker/auth.js';
import {authenticationLocation} from '../worker/auth-notices.js';
import {sendCode} from '../worker/mail.js';

const db=new DatabaseSync(':memory:');
for(const f of ['0010_key_auth.sql','0013_drive_enrollments.sql','0014_drive_provisioning.sql','0015_drive_connection_authorizations.sql','0017_auth_notice_receipts.sql','0019_server_profiles.sql','0021_pointer_outbox.sql','0022_profile_continuations.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const epoch=1800*1_000_000;
let t=epoch,sends=[],fetches=0,allowSend=true,mutateDuringSend=null;
const realNow=Date.now,realFetch=globalThis.fetch;
const origin='https://workflow.example.test',secret='a3'.repeat(32);
const sha=x=>createHash('sha256').update(x).digest('hex');
const identities=['first','second','third','fourth'].map((name,i)=>{
 const key=Buffer.alloc(32,i+1).toString('base64url'),email=name+'@example.test',profile='googledrive_'+name,salt=sha('Pidailey Drive key v1:'+email);
 const proof=pbkdf2Sync(key,'Pidailey Studio key v1:'+salt,600000,32,'sha256').toString('base64url');
 return {key,salt,proof,profile,email,ownerRef:sha(JSON.stringify(['workflow-run-creator-v1','fixture-'+name,email])),keyCreated:'fixture-generation-1',access:'full'};
});
const publicGrant=x=>x&&{profile:x.profile,email:x.email,keyCreated:x.keyCreated,ownerRef:x.ownerRef,access:x.access};
const bindingFor=b=>identities.find(x=>x.profile===b.profile&&x.email===b.email&&x.keyCreated===b.keyCreated);
let noticeCalls=[],noticeDetails=[],noticeAccepted=new Set(),noticeFailure=false;
const rpc={authenticationNotice:async id=>{assert.match(id,/^[A-Za-z0-9_-]{22}$/);const receipt=db.prepare('SELECT * FROM portal_auth_notice_receipts WHERE id=?').get(id);assert(receipt);assert.deepEqual(Object.keys(receipt).sort(),['attempts','created','details_json','id','next_attempt']);assert(receipt.attempts>0&&receipt.next_attempt>t);noticeCalls.push(id);noticeDetails.push(JSON.parse(receipt.details_json));noticeAccepted.add(id);if(noticeFailure)throw Error('synthetic lost enqueue acknowledgement');return true},resolveWorkflowKey:async checks=>{const x=identities.find(x=>sha(x.key)===checks.sha);return x?{status:'matched',...publicGrant(x),salt:x.salt}:{status:'invalid'}},verifyWorkflowKey:async(b,proof)=>{const x=bindingFor(b);return x?.proof===proof?publicGrant(x):null},workflowKeyGrant:async b=>publicGrant(bindingFor(b)),workflowKeyRebind:async()=>false};
const bucket=(kind,value)=>kind+':'+mac(secret,kind==='verify-challenge'?'key-challenge':kind,value);
const row=token=>db.prepare('SELECT * FROM portal_key_challenges WHERE id=?').get(mac(secret,'key-challenge',token));
function binding(raw){return {prepare(sql){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>raw.prepare(sql).get(...params)??null,all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}),_run:()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return make()},async batch(stmts){raw.exec('BEGIN');try{const out=stmts.map(s=>s._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}}}
const env={WORKFLOW_OWNER_EMAIL:'owner@example.test',WORKFLOW_DB:binding(db),WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:secret,WORKFLOW_EMAIL_AUTH_ENABLED:'true',WORKFLOW_COMPOSIO_API_KEY:'fixture-key',WORKFLOW_COMPOSIO_USER_ID:'fixture-user',WORKFLOW_GMAIL_CONNECTION_ID:'fixture-connection',CONSOLE_SHARED:rpc};
const request=(path,body,ip='192.0.2.1',headers={},cf)=>{const req=new Request(origin+'/api/auth/key/'+path,{method:'POST',headers:{origin,'content-type':'application/json','CF-Connecting-IP':ip,...headers},body:JSON.stringify(body)});if(cf!==undefined)Object.defineProperty(req,'cf',{value:cf});return portal.fetch(req,env)};
const resolve=(x,ip)=>request('resolve',{filename:'auth.subhajitkey',key:x.key},ip);
const begin=async(x,ip)=>{const r=await resolve(x,ip);if(r.status!==200)return r;const b=await r.json();assert.equal(b.salt,x.salt);assert.equal(b.email,undefined);return request('start',{challenge:b.challenge,proof:x.proof},ip)};
const check=(challenge,code,ip,cf)=>request('verify',{challenge,code},ip,{},cf);
const wrong=code=>code==='000000'?'111111':'000000';
async function rejected(r){assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'600');assert.deepEqual(await r.json(),{error:'Too many attempts. Try again later.'});assert.equal(r.headers.get('set-cookie'),null)}
async function invalid(r){assert.equal(r.status,400);assert.deepEqual(await r.json(),{error:'The code is invalid or expired. Reload the page to request a new code.'});assert.equal(r.headers.get('set-cookie'),null)}
async function issued(x,ip){const r=await begin(x,ip),j=await r.json();assert.equal(r.status,202);assert.equal(j.ok,true);assert.match(j.challenge,/^[A-Za-z0-9_-]{43}$/);assert.equal(j.email,x.email);const sent=sends.at(-1);assert.equal(sent.email,x.email);assert(!JSON.stringify(j).includes(sent.code));assert.equal(row(j.challenge).status,'sent');return {token:j.challenge,code:sent.code}}
try{
 Date.now=()=>t*1000;
 globalThis.fetch=async(url,opts)=>{
  fetches++;assert.match(String(url),/^https:\/\/backend\.composio\.dev\/api\/v3\.1\/tools\/execute\/(GMAIL_GET_PROFILE|GMAIL_SEND_EMAIL)$/);
  const call=JSON.parse(opts.body);assert.equal(call.connected_account_id,'fixture-connection');assert.equal(call.user_id,'fixture-user');
  if(String(url).endsWith('GMAIL_GET_PROFILE'))return Response.json({successful:true,data:{emailAddress:'youtube.pidailey@gmail.com'}});
  const a=call.arguments;assert.equal(a.from_email,'youtube.pidailey@gmail.com');assert.equal(a.is_html,true);assert.equal(a.include_signature,false);
  if(!allowSend)return Response.json({successful:false,error:'fixture delivery failure'});
  const code=a.body.match(/code is: (\d{6})/)[1];sends.push({email:a.recipient_email,code});mutateDuringSend?.();return Response.json({successful:true,data:{id:'fixture-mail'}});
 };
 const [first,second,third,fourth]=identities;
 assert.equal((await request('resolve',{filename:'auth.subhajitkey',key:first.key},'192.0.2.90',{'content-type':'application/json-invalid'})).status,401);
 assert.equal(fetches,0,'lookalike JSON type cannot trigger authentication delivery');
 // Ten verified requests, followed by uniform rate limiting. No unknown
 // address or unverified proof ever receives an email.
 let latest;
 for(let i=1;i<=10;i++){latest=await issued(first,'192.0.2.1');assert.equal(sends.length,i)}
 assert.equal(fetches,20);
 await rejected(await begin(first,'192.0.2.1'));
 await rejected(await begin(first,'192.0.2.200'));
 await rejected(await begin(third,'192.0.2.1'));
 assert.equal(sends.length,10);
 for(let i=1;i<10;i++){await invalid(await check(latest.token,wrong(latest.code),'192.0.2.1'));assert.equal(row(latest.token).attempts,i)}
 assert.equal(noticeCalls.length,0,'incorrect codes never emit authentication notice');
 const tenth=await check(latest.token,latest.code,'192.0.2.1');assert.equal(tenth.status,200);assert.match(tenth.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
 assert.equal(row(latest.token),undefined,'consumed OTP deleted atomically');
 assert.equal(noticeCalls.length,1);assert.deepEqual(noticeDetails[0],{schema:4,city:null,country:null,email:first.email});assert.equal(db.prepare('SELECT count(*) n FROM portal_auth_notice_receipts').get().n,0,'acknowledged receipt removed');
 const account=db.prepare('SELECT id,email,drive_profile,status,access FROM portal_key_accounts WHERE email=?').get(first.email);
 assert.deepEqual({...account},{id:account.id,email:first.email,drive_profile:first.profile,status:'pending',access:'none'});
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_key_sessions WHERE account_id=?').get(account.id).n,1);
 await rejected(await check(latest.token,latest.code,'192.0.2.1'));assert.equal(noticeCalls.length,1,'consumed OTP replay emits nothing');
 // Ten attempts cross the ordinary fixed-window boundary; correct eleventh
 // cannot resurrect a challenge, even with a distinct IP.
 t=epoch+599;const another=await issued(second,'192.0.2.2');await invalid(await check(another.token,wrong(another.code),'192.0.2.2'));t+=2;
 for(let i=2;i<=10;i++)await invalid(await check(another.token,wrong(another.code),'192.0.2.2'));
 assert.equal(row(another.token),undefined,'exhausted OTP deleted');await rejected(await check(another.token,another.code,'192.0.2.3'));
 const fake=randomToken(),outs=await Promise.all(Array.from({length:12},()=>check(fake,'111111','192.0.2.4')));
 assert.equal(outs.filter(r=>r.status===400).length,10);assert.equal(outs.filter(r=>r.status===429).length,2);
 assert.equal(row(fake),undefined);assert.equal(db.prepare('SELECT count FROM portal_key_limits WHERE bucket=?').get(bucket('verify-challenge',fake)).count,10);
 assert(!JSON.stringify(db.prepare('SELECT bucket FROM portal_key_limits').all()).includes(fake));
 t+=600;await invalid(await check(another.token,another.code,'192.0.2.5'));
 // A valid checksum-resolution still requires matching verifier proof.
 const token=(await (await resolve(third,'192.0.2.8')).json()).challenge;
 assert.equal((await request('start',{challenge:token,proof:fourth.proof},'192.0.2.8')).status,401);assert.equal(sends.length,11);
 // One resolution can issue at most one OTP, even racing requests.
 const pair=await Promise.all([request('start',{challenge:token,proof:third.proof},'192.0.2.8'),request('start',{challenge:token,proof:third.proof},'192.0.2.8')]);
 assert.deepEqual(pair.map(x=>x.status).sort(),[202,401]);assert.equal(sends.length,12);assert.equal(db.prepare('SELECT * FROM portal_key_resolutions WHERE id=?').get(mac(secret,'key-resolution',token)),undefined,'used resolution gone');
 const activeToken=(await pair.find(x=>x.status===202).json()).challenge,activeCode=sends.at(-1).code;
 third.keyCreated='fixture-generation-2';await invalid(await check(activeToken,activeCode,'192.0.2.8'));
 // Delivery rejection never returns challenge/email or an authenticated cookie.
 allowSend=false;const fail=await begin(fourth,'192.0.2.9');assert.equal(fail.status,503);assert.equal((await fail.json()).email,undefined);assert.equal(fail.headers.get('set-cookie'),null);allowSend=true;
 t+=600;const old=(await (await resolve(third,'192.0.2.10')).json()).challenge;t+=121;
 assert.equal((await request('start',{challenge:old,proof:third.proof},'192.0.2.10')).status,401);
 // Provider quota caps independent from the proof and challenge guards.
 db.prepare("UPDATE portal_key_limits SET count=29 WHERE bucket='global-mail' AND window=?").run(Math.floor(t/86400)*86400);
 const before=sends.length;await issued(third,'192.0.2.11');assert.equal(sends.length,before+1);await rejected(await begin(fourth,'192.0.2.12'));assert.equal(sends.length,before+1);
 assert(!JSON.stringify(db.prepare('SELECT * FROM portal_key_resolutions').all()).includes(first.key));assert(!JSON.stringify(db.prepare('SELECT * FROM portal_key_challenges').all()).includes(first.proof));
 // Scheduled pruning only retires expired/sanitizable temporary state;
 // active identities/session and current abuse buckets survive.
 const schedAccount=db.prepare('SELECT id FROM portal_key_accounts WHERE email=?').get(first.email).id;
 const past='x-expired-session';db.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(past,schedAccount,first.keyCreated,t-1,t-2);
 db.prepare('INSERT INTO portal_key_limits VALUES(?,?,?)').run('expired-bucket',t-172801,10);
 const priorLive=db.prepare('SELECT COUNT(*) AS n FROM portal_key_sessions WHERE expires>?').get(t).n;
 await prune(env);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_key_resolutions WHERE expires<?').get(t).n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_key_challenges WHERE expires<?').get(t).n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_key_sessions WHERE id=?').get(past).n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_key_sessions WHERE expires>?').get(t).n,priorLive);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_key_accounts WHERE id=?').get(schedAccount).n,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM portal_key_limits WHERE bucket='expired-bucket'").get().n,0);
 assert(db.prepare('SELECT COUNT(*) n FROM portal_key_limits WHERE window>?').get(t-86400).n>0);
 // One exact verified login event despite concurrent correct code requests.
 db.exec('DELETE FROM portal_key_limits');
 const race=await issued(third,'192.0.2.20');
 const beforeRace=noticeCalls.length,acceptedBefore=noticeAccepted.size;
 noticeFailure=true; // remote accepted opaque enqueue, acknowledgement lost
 const locationCf={city:'Kolkata',region:'West Bengal',country:'IN',ip:'203.0.113.8',latitude:'22.5',longitude:'88.3'};
 const concurrent=await Promise.all([check(race.token,race.code,'192.0.2.20',locationCf),check(race.token,race.code,'192.0.2.20',locationCf)]);
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,400]);
 assert.equal(noticeCalls.length,beforeRace+1);
 assert.equal(noticeAccepted.size,acceptedBefore+1);
 assert.match(concurrent.find(r=>r.status===200).headers.get('set-cookie'),/HttpOnly/);
 const retained=db.prepare('SELECT * FROM portal_auth_notice_receipts').all();
 assert.equal(retained.length,1);assert.equal(retained[0].id,noticeCalls.at(-1));assert.equal(retained[0].attempts,1);assert.deepEqual(JSON.parse(retained[0].details_json),{schema:4,city:'Kolkata',country:'IN',email:third.email});
 const serialized=JSON.stringify(retained);for(const secretValue of [third.key,third.proof,race.token,race.code,locationCf.region,locationCf.ip,locationCf.latitude,locationCf.longitude])assert(!serialized.includes(secretValue));
 noticeFailure=false;t+=301;await prune(env);
 assert.equal(noticeCalls.at(-1),retained[0].id,'retry exact opaque id only');assert.equal(noticeCalls.length,beforeRace+2);
 assert.equal(noticeAccepted.size,acceptedBefore+1,'retry is deduplicated by receiver');
 assert.equal(db.prepare('SELECT count(*) n FROM portal_auth_notice_receipts').get().n,0);
 // Final current-grant revocation defeats even a committed session candidate.
 const revoked=await issued(fourth,'192.0.2.21'),priorCalls=noticeCalls.length;
 const savedGrant=rpc.workflowKeyGrant;let grants=0;rpc.workflowKeyGrant=async b=>++grants===2?null:savedGrant(b);
 await invalid(await check(revoked.token,revoked.code,'192.0.2.21'));rpc.workflowKeyGrant=savedGrant;
 assert.equal(noticeCalls.length,priorCalls,'failed post-commit grant recheck emits nothing');
 assert.equal(db.prepare('SELECT count(*) n FROM portal_auth_notice_receipts').get().n,0);
 // Acknowledged provider delivery is not sufficient if the registered key
 // is rotated during the legacy send itself. Discard the stale challenge
 // rather than exposing a code screen that can never be authenticated.
 db.exec('DELETE FROM portal_key_limits');
 const generationBefore=fourth.keyCreated;mutateDuringSend=()=>{fourth.keyCreated='fixture-rotated-after-mail'};
 const deliveryRace=await begin(fourth,'192.0.2.23');mutateDuringSend=null;fourth.keyCreated=generationBefore;
 assert.equal(deliveryRace.status,503);assert.equal((await deliveryRace.json()).challenge,undefined);
 assert.equal(deliveryRace.headers.get('set-cookie'),null);
 assert.equal(db.prepare("SELECT count(*) n FROM portal_key_challenges WHERE email=? AND status='sending'").get(fourth.email).n,0);
 // Streaming provider responses are not trusted to declare Content-Length.
 // A response beyond the actual byte cap must be canceled before dispatch.
 let pulls=0,cancelled=false,providerCalls=0;
 const oversized=new ReadableStream({pull(controller){pulls++;controller.enqueue(new Uint8Array(32768))},cancel(){cancelled=true}});
 await assert.rejects(sendCode(env,'target@example.test','123456','login',async()=>{providerCalls++;return new Response(oversized)}),/Email response unavailable/);
 assert(cancelled);assert(pulls<=4);assert.equal(providerCalls,1,'oversized sender profile must not send mail');
 // Bounded existing daily prune: only expired, unlocked operation fields.
 const profileAccount=i=>'profile-prune-'+String(i).padStart(4,'0');
 const addAccount=db.prepare('INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,created,updated) VALUES(?,?,?,?,?,?)');
 const addProfile=db.prepare('INSERT INTO portal_server_profiles(account_id,operation_token_hash,operation_hash,operation_phase,operation_expires,lease_token,lease_until,updated) VALUES(?,?,?,?,?,?,?,?)');
 db.exec('BEGIN');
 for(let i=0;i<503;i++){
  const id=profileAccount(i);addAccount.run(id,id+'@example.test','googledrive_'+id,sha(id),t,t);addProfile.run(id,'a'.repeat(64),'b'.repeat(64),'profile-put',i===501?t+60:t-1,i===502?'active-lease':null,i===502?t+60:0,t);
 }
 const kept=profileAccount(0);
 db.prepare('UPDATE portal_server_profiles SET storage_identity=?,folder_id=?,username=?,profile_revision=2,avatar_revision=1,manifest_id=?,manifest_sha256=?,manifest_size=100 WHERE account_id=?').run('c'.repeat(64),'private-folder','CommittedUser','manifest','d'.repeat(64),kept);
 db.prepare("INSERT INTO portal_server_profile_objects(account_id,kind,revision,sha256,size,mime,file_id,attempted,verified) VALUES(?,'profile',2,?,100,'application/json','manifest',1,1)").run(kept,'d'.repeat(64));
 db.prepare('INSERT INTO portal_key_account_profiles(account_id,username,updated) VALUES(?,?,?)').run(kept,'LegacyUser',t);
 db.exec('COMMIT');
 const committedBefore=db.prepare('SELECT storage_identity,folder_id,username,profile_revision,avatar_revision,manifest_id,manifest_sha256,manifest_size,updated FROM portal_server_profiles WHERE account_id=?').get(kept);
 const objectsBefore=db.prepare('SELECT * FROM portal_server_profile_objects').all();
 const pointersBefore=db.prepare('SELECT * FROM pointer_outbox').all();
 const legacyBefore=db.prepare('SELECT * FROM portal_key_account_profiles WHERE account_id=?').get(kept);
 await prune(env);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_server_profiles WHERE operation_expires=0 AND operation_token_hash IS NULL AND operation_hash IS NULL AND operation_phase IS NULL').get().n,500);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_server_profiles WHERE operation_expires>0').get().n,3);
 await prune(env);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_server_profiles WHERE operation_expires=0').get().n,501);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_server_profiles WHERE operation_expires>0').get().n,2);
 assert.equal(db.prepare('SELECT operation_phase FROM portal_server_profiles WHERE account_id=?').get(profileAccount(501)).operation_phase,'profile-put');
 assert.equal(db.prepare('SELECT operation_phase FROM portal_server_profiles WHERE account_id=?').get(profileAccount(502)).operation_phase,'profile-put');
 assert.deepEqual(db.prepare('SELECT storage_identity,folder_id,username,profile_revision,avatar_revision,manifest_id,manifest_sha256,manifest_size,updated FROM portal_server_profiles WHERE account_id=?').get(kept),committedBefore);
 assert.deepEqual(db.prepare('SELECT * FROM portal_server_profile_objects').all(),objectsBefore);
 assert.deepEqual(db.prepare('SELECT * FROM pointer_outbox').all(),pointersBefore);
 assert.deepEqual(db.prepare('SELECT * FROM portal_key_account_profiles WHERE account_id=?').get(kept),legacyBefore);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_server_profiles').get().n,503);
 // Expired receipt pruning keeps fresh successful state untouched.
 const dead=randomToken(16);db.prepare('INSERT INTO portal_auth_notice_receipts(id,created,next_attempt,attempts) VALUES(?,?,?,?)').run(dead,t-86401,t-86401,0);
 await prune(env);assert.equal(db.prepare('SELECT count(*) n FROM portal_auth_notice_receipts').get().n,0);
 assert.deepEqual(authenticationLocation(undefined,'Raw <bad@example.test>'),{schema:4,city:null,country:null,email:null});
 for(const malformed of ['.test@example.test','test.@example.test','te..st@example.test'])assert.equal(authenticationLocation(null,malformed).email,null);
 assert.deepEqual(authenticationLocation({city:'@everyone',region:'<script>',country:'IN1',ip:'203.0.113.8',latitude:22.5,longitude:88.3}),{schema:4,city:null,country:null,email:null});
 assert.deepEqual(authenticationLocation({city:'São Paulo',region:'Île-de-France',country:'BR'}),{schema:4,city:'São Paulo',country:'BR',email:null});
 console.log('PASS: fresh successful auth notices only, no wrong/replay/race/revocation leakage; opaque retry preserves login and deduplicates lost acknowledgement.');
 console.log('PASS: ten verified key sends and OTP attempts, boundary/cross-IP/replay guards, malformed/wrong proof, rotation, acknowledged delivery, provider caps, no plaintext credentials.');
}finally{Date.now=realNow;globalThis.fetch=realFetch;db.close()}
