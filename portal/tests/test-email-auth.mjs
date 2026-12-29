// Exercise the actual Portal routes with synthetic SQLite and Gmail/Console fixtures only.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import portal from '../worker/index.js';
import {mac,randomToken} from '../worker/crypto.js';
const db=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const bind=raw=>({prepare(sql){const p=(args=[])=>({bind(...a){return p(a)},first:async()=>raw.prepare(sql).get(...args)??null,all:async()=>({results:raw.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}),_run:()=>({meta:{changes:Number(raw.prepare(sql).run(...args).changes)}})});return p()},async batch(stmts){raw.exec('BEGIN');try{const out=stmts.map(s=>s._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}});
const origin='https://workflow.example.test',secret='f2'.repeat(32),sha=s=>createHash('sha256').update(s).digest('hex');
const owner={email:'owner@example.test',profile:'googledrive_owner',keyCreated:'generation-1',ownerRef:sha('owner-root'),access:'full'},member={email:'member@example.test',profile:'googledrive_member',keyCreated:'generation-1',ownerRef:sha('member-root'),access:'full'};
const identities=new Map([owner,member].map(g=>[g.email,g]));
const env={WORKFLOW_DB:bind(db),WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:secret,WORKFLOW_EMAIL_AUTH_ENABLED:'true',WORKFLOW_OWNER_EMAIL:owner.email,WORKFLOW_COMPOSIO_API_KEY:'synthetic',WORKFLOW_COMPOSIO_USER_ID:'synthetic',WORKFLOW_GMAIL_CONNECTION_ID:'synthetic',CONSOLE_SHARED:null};
let emailCalls=0,keyCalls=0,notices=[],mail=[],failSend=false,mutateDuringSend=null;
const rpc={workflowEmailGrant:async email=>{emailCalls++;return identities.get(email)||null},workflowKeyGrant:async b=>{keyCalls++;const g=identities.get(b.email);return g?.profile===b.profile&&g.keyCreated===b.keyCreated?g:null},workflowKeyRebind:async()=>false,resolveWorkflowKey:async()=>{throw Error('Legacy key lookup must not be called')},verifyWorkflowKey:async()=>{throw Error('Legacy key proof must not be called')},listSharedRuns:async()=>({runs:[]}),authenticationNotice:async id=>{const receipt=db.prepare('SELECT details_json FROM portal_auth_notice_receipts WHERE id=?').get(id);notices.push(JSON.parse(receipt.details_json));return true}};
env.CONSOLE_SHARED=rpc;
const oldFetch=globalThis.fetch,oldNow=Date.now;let t=1800*1000000;
Date.now=()=>t*1000;
const call=(path,body,ip='192.0.2.7',cookie,headers={})=>portal.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{'CF-Connecting-IP':ip,...(cookie?{cookie}:{}),...(body===undefined?{}:{origin,'content-type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
const start=(email,ip,extra={})=>call('/api/auth/email/start',{email,...extra},ip);
const verify=(challenge,code,ip,mode='email')=>call('/api/auth/'+mode+'/verify',{challenge,code},ip);
const issued=async(email,ip)=>{const r=await start(email,ip);assert.equal(r.status,202,await r.clone().text());const b=await r.json();assert.deepEqual(Object.keys(b).sort(),['challenge','email','expiresIn','ok']);assert.match(b.challenge,/^[A-Za-z0-9_-]{43}$/);assert.equal(b.email,email.toLowerCase().trim());assert(b.expiresIn>0&&b.expiresIn<=600);return {token:b.challenge,code:mail.at(-1).code}};
const challengeRow=token=>db.prepare('SELECT * FROM portal_key_challenges WHERE id=?').get(mac(secret,'email-challenge',token));
const accountId=randomToken(16),session=randomToken(),oldId=mac(secret,'session',session);
const legacyCookie='__Host-pidailey_workflow='+session;
try{
 globalThis.fetch=async(url,opts)=>{assert.match(String(url),/^https:\/\/backend\.composio\.dev\/api\/v3\.1\/tools\/execute\/(GMAIL_GET_PROFILE|GMAIL_SEND_EMAIL)$/);const a=JSON.parse(opts.body).arguments;if(String(url).endsWith('GMAIL_GET_PROFILE'))return Response.json({successful:true,data:{emailAddress:'youtube.pidailey@gmail.com'}});assert.equal(a.is_html,true);assert.equal(a.from_email,'youtube.pidailey@gmail.com');assert.match(a.body,/active registered Drive account/);assert.doesNotMatch(a.body,/auth key|auth\.subhajitkey|connected Drive key/i);if(failSend)return Response.json({successful:false,error:'synthetic failure'});mail.push({email:a.recipient_email,code:a.body.match(/code is: (\d{6})/)[1]});mutateDuringSend?.();return Response.json({successful:true,data:{id:'synthetic-mail'}})};
 db.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?, 'approved','full',5,?,?)").run(accountId,owner.email,owner.profile,owner.ownerRef,t,t);
 db.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(oldId,accountId,owner.keyCreated,t+3600,t);
 db.prepare('INSERT INTO portal_key_account_profiles(account_id,username,updated) VALUES(?,?,?)').run(accountId,'ExistingOwner',t);
 assert.deepEqual(await (await call('/api/readiness')).json(),{authToken:true,emailCode:true});
 env.WORKFLOW_LEGACY_KEY_AUTH_ENABLED='false';assert.deepEqual(await (await call('/api/readiness')).json(),{authToken:false,emailCode:true});env.WORKFLOW_LEGACY_KEY_AUTH_ENABLED='true';
 const old=await call('/api/workspace',undefined,null,legacyCookie);assert.equal(old.status,200);const oldView=await old.json();assert.equal(oldView.access,'full');assert.equal(oldView.platform_role,'user');assert.equal(oldView.can_admin_users,false,'legacy identity without verified role RPC stays nondelegating');
 rpc.platformPrincipal=async auth=>{assert.equal(auth.id,accountId);assert.equal(auth.revision,5);assert.equal(auth.sessionHash,oldId);return {platform_role:'owner',capabilities:{use_workspace:true,view_technical:true,manage_technical:true,manage_admins:true}}};
 assert.equal((await (await call('/api/workspace',undefined,null,legacyCookie)).json()).can_admin_users,true);delete rpc.platformPrincipal;
 for(const bad of ['unknown@example.test','malformed','wrong@invalid'])assert.equal((await start(bad)).status,401);
 assert.equal((await start(owner.email,'192.0.2.8',{password:'must-not-be-read'})).status,401);
 assert.equal((await call('/api/auth/email/start',{email:owner.email},'192.0.2.8',null,{origin:'https://evil.example.test'})).status,403);assert.equal(mail.length,0);
 const first=await issued(' OWNER@EXAMPLE.TEST ','192.0.2.9');const r=challengeRow(first.token);assert(r&&r.code_hash===mac(secret,'email-otp',r.id+':'+first.code));assert(!JSON.stringify(r).includes(first.token));
 assert.equal((await verify(first.token,first.code,'192.0.2.9','key')).status,400);assert.equal(challengeRow(first.token).attempts,0);
 const legacyToken=randomToken(),legacyId=mac(secret,'key-challenge',legacyToken);db.prepare("INSERT INTO portal_key_challenges(id,account_id,email,drive_profile,owner_ref,key_created,code_hash,status,expires,created) VALUES(?,?,?,?,?,?,?,'sent',?,?)").run(legacyId,accountId,owner.email,owner.profile,owner.ownerRef,owner.keyCreated,mac(secret,'key-otp',legacyId+':123456'),t+600,t);
 assert.equal((await verify(legacyToken,'123456','192.0.2.9')).status,400);
 for(let i=0;i<9;i++)assert.equal((await verify(first.token,first.code==='000000'?'111111':'000000','192.0.2.9')).status,400);
 const ok=await verify(first.token,first.code,'192.0.2.9');assert.equal(ok.status,200);assert.match(ok.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);const newCookie=ok.headers.get('set-cookie').split(';')[0];assert.equal(challengeRow(first.token),undefined);assert.equal((await verify(first.token,first.code,'192.0.2.9')).status,429);assert.equal(notices.length,1);assert.equal(notices[0].email,owner.email);
 assert.equal(db.prepare('SELECT id FROM portal_key_accounts WHERE email=?').get(owner.email).id,accountId);assert.equal(db.prepare('SELECT username FROM portal_key_account_profiles WHERE account_id=?').get(accountId).username,'ExistingOwner');assert.equal((await call('/api/workspace',undefined,null,legacyCookie)).status,200);assert.equal((await call('/api/workspace',undefined,null,newCookie)).status,200);
 // Competing successful verifies yield at most one session and one notice.
 const race=await issued(owner.email,'192.0.2.10'),before=notices.length;const pair=await Promise.all([verify(race.token,race.code,'192.0.2.10'),verify(race.token,race.code,'192.0.2.11')]);assert.deepEqual(pair.map(x=>x.status).sort(),[200,400]);assert.equal(notices.length,before+1);
 const blocked=await issued(member.email,'192.0.2.12');identities.delete(member.email);assert.equal((await verify(blocked.token,blocked.code,'192.0.2.12')).status,400);assert.equal((await start(member.email,'192.0.2.12')).status,401);assert.equal(notices.length,before+1);identities.set(member.email,member);
 // Provider failure and membership changes never leave a usable code or reported delivery.
 failSend=true;assert.equal((await start(member.email,'192.0.2.13')).status,503);failSend=false;assert.equal(db.prepare("SELECT count(*) n FROM portal_key_challenges WHERE status='sending'").get().n,0);
 mutateDuringSend=()=>identities.delete(member.email);assert.equal((await start(member.email,'192.0.2.13')).status,503);mutateDuringSend=null;identities.set(member.email,member);
 const stale=await issued(member.email,'192.0.2.14');identities.set(member.email,{...member,keyCreated:'generation-2'});assert.equal((await verify(stale.token,stale.code,'192.0.2.14')).status,400);identities.set(member.email,member);
 // A grant lookup crossing the OTP deadline must fail at fresh CAS time, not the initial request timestamp.
 const nearExpiry=await issued(owner.email,'192.0.2.16');t+=599;const originalEmailGrant=rpc.workflowEmailGrant;
 rpc.workflowEmailGrant=async email=>{const g=await originalEmailGrant(email);t+=2;return g};assert.equal((await verify(nearExpiry.token,nearExpiry.code,'192.0.2.16')).status,400);rpc.workflowEmailGrant=originalEmailGrant;
 // Post-commit remote grant loss invalidates candidate session without notification.
 const finalRace=await issued(owner.email,'192.0.2.17');let checks=0;const sessionsBefore=db.prepare('SELECT count(*) n FROM portal_key_sessions').get().n,noticesBefore=notices.length;
 rpc.workflowEmailGrant=async email=>++checks===2?null:originalEmailGrant(email);const finalDenied=await verify(finalRace.token,finalRace.code,'192.0.2.17');assert.equal(finalDenied.status,400);assert.equal(finalDenied.headers.get('set-cookie'),null);rpc.workflowEmailGrant=originalEmailGrant;assert.equal(db.prepare('SELECT count(*) n FROM portal_key_sessions').get().n,sessionsBefore);assert.equal(notices.length,noticesBefore);
 // Local revocation during final remote check must not return a success cookie.
 const localRace=await issued(member.email,'192.0.2.18');checks=0;rpc.workflowEmailGrant=async email=>{const g=await originalEmailGrant(email);if(++checks===2)db.prepare("UPDATE portal_key_accounts SET status='revoked' WHERE email=?").run(email);return g};const localDenied=await verify(localRace.token,localRace.code,'192.0.2.18');assert.equal(localDenied.status,400);assert.equal(localDenied.headers.get('set-cookie'),null);rpc.workflowEmailGrant=originalEmailGrant;assert.equal(notices.length,noticesBefore);assert.equal((await start(member.email,'192.0.2.19')).status,401);
 db.prepare("UPDATE portal_key_accounts SET status='pending' WHERE email=?").run(member.email); // synthetic fixture restores fresh membership only after denial test
 const expiry=await issued(member.email,'192.0.2.15');t+=601;assert.equal((await verify(expiry.token,expiry.code,'192.0.2.15')).status,400);
 // Ten requests per email across IPs, and ten requests per IP across emails.
 db.exec('DELETE FROM portal_key_limits');const startCount=mail.length;
 for(let i=0;i<10;i++)await issued(member.email,'192.0.2.'+(30+i));assert.equal((await start(member.email,'192.0.2.80')).status,429);assert.equal(mail.length,startCount+10);
 for(let i=0;i<10;i++)assert.equal((await start('unknown'+i+'@example.test','192.0.2.90')).status,401);assert.equal((await start(owner.email,'192.0.2.90')).status,429);assert.equal(mail.length,startCount+10);
 assert(emailCalls>0&&keyCalls>0);
 console.log('PASS email-only Portal actual routes: domain-separated legacy challenges; normalized exact grant, unknown/revoked/rotation denial, mail ack, one-use/race, ten attempts, preserved owner/session/profile, auth notice only on success. Synthetic only.');
}finally{globalThis.fetch=oldFetch;Date.now=oldNow;db.close()}
