import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import portal from '../worker/index.js';
import {mac,randomToken} from '../worker/crypto.js';

const db=new DatabaseSync(':memory:');
const migration=name=>readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())if(f<'0007')db.exec(migration(f));
const epoch=1800*1_000_000;
let t=epoch,fetches=0,sends=[];
const realNow=Date.now,realFetch=globalThis.fetch;
const origin='https://workflow.example.test',secret='a3'.repeat(32),password='Synthetic retry-password 123';
const first='first@example.test',second='second@example.test',third='third@example.test';
const bucket=(kind,value)=>kind+':'+mac(secret,kind==='verify-challenge'?'challenge':kind,value);
const row=token=>db.prepare('SELECT * FROM portal_challenges WHERE id=?').get(mac(secret,'challenge',token));
function binding(raw){return {prepare(sql){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>raw.prepare(sql).get(...params)??null,run:async()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}),_run:()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return make()},async batch(stmts){raw.exec('BEGIN');try{const out=stmts.map(s=>s._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}}}
const env={WORKFLOW_DB:binding(db),WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:secret,WORKFLOW_EMAIL_AUTH_ENABLED:'true',WORKFLOW_COMPOSIO_API_KEY:'fixture-key',WORKFLOW_COMPOSIO_USER_ID:'fixture-user',WORKFLOW_GMAIL_CONNECTION_ID:'fixture-connection'};
const request=(path,body,ip='192.0.2.1',headers={})=>portal.fetch(new Request(origin+'/api/auth/'+path,{method:'POST',headers:{origin,'content-type':'application/json','CF-Connecting-IP':ip,...headers},body:JSON.stringify(body)}),env);
const begin=(email,ip,headers)=>request('signup',{email,password},ip,headers);
const check=(challenge,code,ip)=>request('verify',{challenge,code},ip);
const wrong=code=>code==='000000'?'111111':'000000';
async function rejected(r){
 assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'600');
 assert.deepEqual(await r.json(),{error:'Too many attempts. Try again later.'});
 assert.equal(r.headers.get('set-cookie'),null);
}
async function invalid(r){
 assert.equal(r.status,400);assert.deepEqual(await r.json(),{error:'The code is invalid or expired. Reload the page to request a new code.'});
 assert.equal(r.headers.get('set-cookie'),null);
}
async function issued(email,ip){
 const r=await begin(email,ip),j=await r.json();
 assert.equal(r.status,202);assert.equal(j.ok,true);assert.match(j.challenge,/^[A-Za-z0-9_-]{43}$/);
 const sent=sends.at(-1);assert.equal(sent.email,email);assert(!JSON.stringify(j).includes(sent.code));
 assert.equal(row(j.challenge).status,'sent');return {token:j.challenge,code:sent.code};
}
try{
 // Exercise the exact migration with live, expired, sending, failed and
 // consumed rows, and unrelated account/session/rate-limit state.
 db.prepare("INSERT INTO portal_accounts(id,email,salt,password_hash,status,revision,created,updated,access) VALUES(?,?,?,?,'approved',4,?,?, 'read_only')").run('legacy','legacy@example.test','salt','hash',t,t);
 db.prepare('INSERT INTO portal_sessions(id,account_id,expires,created) VALUES(?,?,?,?)').run('legacy-session','legacy',t+900,t);
 db.prepare('INSERT INTO portal_limits(bucket,window,count) VALUES(?,?,?)').run('legacy-bucket',t,3);
 const insert=db.prepare("INSERT INTO portal_challenges(id,account_id,email,purpose,salt,password_hash,code_hash,status,attempts,expires,consumed_nonce,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
 for(const [name,purpose,status,attempts,expiry,nonce] of [['live-signup','signup','sent',5,t+60,null],['live-login','login','sent',5,t+60,null],['sending','signup','sending',0,t+60,null],['failed','signup','failed',0,t+60,null],['consumed','signup','sent',2,t+60,'fixture-nonce'],['expired','signup','sent',4,t-1,null]])insert.run(name,'legacy','legacy@example.test',purpose,status==='failed'||nonce?null:'salt',status==='failed'||nonce?null:'hash','fixture-code',status,attempts,expiry,nonce,t);
 const tables=['portal_challenges','portal_sessions','portal_accounts','portal_limits'],snapshot=()=>tables.map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY 1').all());
 const before=snapshot();
 const indexes=()=>db.prepare("SELECT name,sql FROM sqlite_master WHERE type='index' AND tbl_name='portal_challenges' AND sql IS NOT NULL ORDER BY name").all();
 const previousIndexes=indexes();
 db.exec('BEGIN');try{db.exec(migration('0007_signup_attempts.sql'));db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
 assert.deepEqual(snapshot(),before);assert.deepEqual(indexes(),previousIndexes);
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 db.exec("UPDATE portal_challenges SET attempts=10 WHERE id='live-signup'");
 assert.throws(()=>db.exec("UPDATE portal_challenges SET attempts=11 WHERE id='live-signup'"),/CHECK constraint failed/);
 assert.throws(()=>db.exec("UPDATE portal_challenges SET attempts=6 WHERE id='live-login'"),/CHECK constraint failed/);

 Date.now=()=>t*1000;
 globalThis.fetch=async(url,opts)=>{
  fetches++;assert.match(String(url),/^https:\/\/backend\.composio\.dev\/api\/v3\.1\/tools\/execute\/(GMAIL_GET_PROFILE|GMAIL_SEND_EMAIL)$/);
  const call=JSON.parse(opts.body);assert.equal(call.connected_account_id,'fixture-connection');assert.equal(call.user_id,'fixture-user');
  if(String(url).endsWith('GMAIL_GET_PROFILE'))return Response.json({successful:true,data:{emailAddress:'youtube.pidailey@gmail.com'}});
  const a=call.arguments;assert.equal(a.from_email,'youtube.pidailey@gmail.com');assert.equal(a.is_html,true);assert.equal(a.include_signature,false);
  const code=a.body.match(/code is: (\d{6})/)[1];sends.push({email:a.recipient_email,code});return Response.json({successful:true,data:{id:'fixture-mail'}});
 };

 // Ten genuine requests from one IP+email, all with acknowledged mock sends.
 let latest;
 for(let i=1;i<=10;i++){latest=await issued(first,'192.0.2.1');assert.equal(sends.length,i)}
 assert.equal(fetches,20);
 await rejected(await begin(first,'192.0.2.1'));     // both guards exhausted
 await rejected(await begin(first,'192.0.2.200'));   // email guard across IPs
 await rejected(await begin(third,'192.0.2.1'));     // IP guard across emails
 assert.equal(sends.length,10);assert.equal(fetches,20);
 for(let i=1;i<10;i++){await invalid(await check(latest.token,wrong(latest.code),'192.0.2.1'));assert.equal(row(latest.token).attempts,i)}
 const tenth=await check(latest.token,latest.code,'192.0.2.1');
 assert.equal(tenth.status,200);assert.match(tenth.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
 assert.equal(row(latest.token).attempts,9);assert(row(latest.token).consumed_nonce);
 const account=db.prepare('SELECT id,status,access FROM portal_accounts WHERE email=?').get(first);
 assert.deepEqual({...account},{id:account.id,status:'pending',access:'none'});
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_sessions WHERE account_id=?').get(account.id).n,1);
 await rejected(await check(latest.token,latest.code,'192.0.2.1'));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_sessions WHERE account_id=?').get(account.id).n,1);

 // Real unconsumed challenge: ten wrong submissions span an ordinary fixed
 // window boundary; a correct eleventh is still rate-limited, not accepted.
 t=epoch+599;const another=await issued(second,'192.0.2.2');
 await invalid(await check(another.token,wrong(another.code),'192.0.2.2'));
 t+=2;
 for(let i=2;i<=10;i++)await invalid(await check(another.token,wrong(another.code),'192.0.2.2'));
 assert.equal(row(another.token).attempts,10);
 await rejected(await check(another.token,another.code,'192.0.2.3'));
 assert.equal(row(another.token).consumed_nonce,null);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM portal_accounts WHERE email=?').get(second).n,0);
 // Synthetic challenge (unknown/duplicate) is subject to exactly the same
 // public per-token response and atomic quota, even with parallel callers.
 const fake=randomToken(),outs=await Promise.all(Array.from({length:12},()=>check(fake,'111111','192.0.2.4')));
 assert.equal(outs.filter(r=>r.status===400).length,10);assert.equal(outs.filter(r=>r.status===429).length,2);
 for(const r of outs)if(r.status===400)await invalid(r);else await rejected(r);
 assert.equal(row(fake),undefined);
 assert.equal(db.prepare('SELECT count FROM portal_limits WHERE bucket=?').get(bucket('verify-challenge',fake)).count,10);
 assert(!JSON.stringify(db.prepare('SELECT bucket FROM portal_limits').all()).includes(fake));

 // A previously issued OTP remains expired after its rate bucket ages out.
 t+=600;await invalid(await check(another.token,another.code,'192.0.2.5'));
 assert.equal(row(another.token).consumed_nonce,null);

 // Login safeguards are not relaxed. The same ten-submission opaque token
 // guard still denies the eleventh, while a real login stops after five guesses.
 t=epoch+1800;
 const login=await request('login',{email:first,password},'192.0.2.6');
 assert.equal(login.status,202);const loginToken=(await login.json()).challenge,loginCode=sends.at(-1).code;
 for(let i=1;i<=5;i++)await invalid(await check(loginToken,wrong(loginCode),'192.0.2.6'));
 assert.equal(row(loginToken).attempts,5);await invalid(await check(loginToken,loginCode,'192.0.2.6'));
 assert.equal(row(loginToken).consumed_nonce,null);
 for(let i=0;i<4;i++)await invalid(await check(loginToken,loginCode,'192.0.2.6'));
 await rejected(await check(loginToken,loginCode,'192.0.2.6'));
 const strict={'x-pidailey-login-mode':'strict'};
 for(let i=1;i<=3;i++)assert.equal((await request('login',{email:'missing@example.test',password},'192.0.2.7',strict)).status,401);
 await rejected(await request('login',{email:'missing@example.test',password},'192.0.2.7',strict));

 // Global sending quota and existing verification-IP cap are independent.
 db.prepare("UPDATE portal_limits SET count=29 WHERE bucket='global-mail' AND window=?").run(Math.floor(t/86400)*86400);
 const previous=sends.length;await issued(third,'192.0.2.8');assert.equal(sends.length,previous+1);
 const capped=await begin('fourth@example.test','192.0.2.9');assert.equal(capped.status,202);assert.equal(row((await capped.json()).challenge),undefined);assert.equal(sends.length,previous+1);
 const guardedIp='192.0.2.10';
 db.prepare('INSERT INTO portal_limits(bucket,window,count) VALUES(?,?,29)').run('verify-ip:'+mac(secret,'ip',guardedIp),Math.floor(t/600)*600);
 await invalid(await check(randomToken(),'111111',guardedIp));
 await rejected(await check(randomToken(),'111111',guardedIp));
 console.log('PASS: atomic migration preserves all challenge rows/indexes, first ten signup sends/verification submissions succeed as appropriate, eleventh 429 uniformly, tenth correct code creates pending/none only, login/IP/provider guards and expiry remain bounded.');
}finally{Date.now=realNow;globalThis.fetch=realFetch;db.close()}
