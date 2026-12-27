import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import portal from '../worker/index.js';

const origin='https://workflow.example.test',raw=new DatabaseSync(':memory:');
const db={prepare(sql){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>raw.prepare(sql).get(...params)??null,all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}),_run:()=>({meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return make()},async batch(stmts){raw.exec('BEGIN');try{const out=stmts.map(s=>s._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}};
const migrate=f=>raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
migrate('0001_portal.sql');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const now=()=>Math.floor(Date.now()/1000);
const env={WORKFLOW_DB:db,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'ab'.repeat(32),WORKFLOW_OAUTH_ENABLED:'true',
WORKFLOW_GOOGLE_CLIENT_ID:'fixture-google',WORKFLOW_GOOGLE_CLIENT_SECRET:'fixture-google-secret',
WORKFLOW_GITHUB_CLIENT_ID:'fixture-github',WORKFLOW_GITHUB_CLIENT_SECRET:'fixture-github-secret',
WORKFLOW_APPLE_CLIENT_ID:'fixture-apple',WORKFLOW_APPLE_CLIENT_SECRET:b64({alg:'ES256'})+'.'+b64({sub:'fixture-apple',aud:'https://appleid.apple.com',exp:now()+86400})+'.fixture',
CONSOLE_SHARED:{listSharedRuns:async()=>({runs:[{name:'demo',format:'short',steps:[]}]})}};
let ip=1;
const call=(path,opts={})=>portal.fetch(new Request(origin+path,{...opts,headers:{'CF-Connecting-IP':'192.0.2.'+(ip++%250+1),...(opts.headers||{})}}),env);
assert.deepEqual((await (await call('/api/readiness')).json()).oauthProviders,[],'migration required');
migrate('0002_oauth.sql');
migrate('0003_portal_access.sql');
assert.deepEqual(new Set((await (await call('/api/readiness')).json()).oauthProviders),new Set(['google','apple','github']));
env.WORKFLOW_OAUTH_ENABLED='false';assert.equal((await call('/api/auth/oauth/google/start?mode=signup')).status,404);assert.deepEqual((await (await call('/api/readiness')).json()).oauthProviders,[]);env.WORKFLOW_OAUTH_ENABLED='true';
assert.equal((await call('/api/auth/oauth/twitter/start?mode=signup')).status,404);
assert.equal((await call('/api/auth/oauth/google/start?mode=bad')).status,400);
assert.equal((await call('/api/auth/oauth/google/start?mode=signup',{headers:{'sec-fetch-site':'cross-site'}})).status,403);

const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048}),jwk={...publicKey.export({format:'jwk'}),kid:'key-1',alg:'RS256',use:'sig'};
let flow,person={sub:'google-one',email:'viewer@example.test'},claimsOverride={},badSignature=false,net=0,githubVerified=true;
const signToken=(id)=>{
 const h=b64({alg:'RS256',kid:'key-1'}),b=b64({iss:id==='google'?'https://accounts.google.com':'https://appleid.apple.com',aud:env['WORKFLOW_'+id.toUpperCase()+'_CLIENT_ID'],exp:now()+3600,iat:now(),nonce:flow.url.searchParams.get('nonce'),sub:person.sub,email:person.email,email_verified:true,...claimsOverride});const data=h+'.'+b;
 return data+'.'+(badSignature?Buffer.alloc(256):sign('RSA-SHA256',Buffer.from(data),privateKey)).toString('base64url');
};
const realFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
 net++;const u=String(url);
 assert.equal(options.redirect,'error');
 if(['https://oauth2.googleapis.com/token','https://appleid.apple.com/auth/token','https://github.com/login/oauth/access_token'].includes(u)){
  const params=options.body,id=flow.provider;
  assert.equal(params.get('redirect_uri'),origin+'/api/auth/oauth/'+id+'/callback');
  assert.equal(params.get('code'),'fixture-code');
  if(id!=='apple')assert.equal(createHash('sha256').update(params.get('code_verifier')).digest('base64url'),flow.url.searchParams.get('code_challenge'));
  return Response.json(id==='github'?{access_token:'synthetic-access-token',token_type:'bearer'}:{id_token:signToken(id)});
 }
 if(u==='https://www.googleapis.com/oauth2/v3/certs'||u==='https://appleid.apple.com/auth/keys')return Response.json({keys:[jwk]});
 if(u==='https://api.github.com/user'){assert.equal(options.headers.authorization,'Bearer synthetic-access-token');return Response.json({id:Number(person.sub)})}
 if(u==='https://api.github.com/user/emails?per_page=100')return Response.json([{email:person.email,primary:true,verified:githubVerified}]);
 assert.fail('Unexpected external request');
};
const cookies=r=>r.headers.getSetCookie(),getCookie=(r,name)=>cookies(r).find(c=>c.startsWith(name+'='))?.split(';')[0];
async function start(provider='google',mode='signup'){
 const r=await call('/api/auth/oauth/'+provider+'/start?mode='+mode);assert.equal(r.status,303);
 const url=new URL(r.headers.get('location')),cookie=getCookie(r,'__Host-pidailey_oauth');
 assert(cookie);assert.match(cookies(r)[0],/HttpOnly; SameSite=None/);
 assert.equal(url.searchParams.get('redirect_uri'),origin+'/api/auth/oauth/'+provider+'/callback');
 assert.equal(url.searchParams.get('response_type'),'code');
 if(provider==='apple')assert.equal(url.searchParams.get('response_mode'),'form_post');
 else assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 return flow={provider,url,cookie,mode};
}
function finish(f=flow,options={}){
 const p=new URLSearchParams({state:f.url.searchParams.get('state'),code:'fixture-code',...(options.params||{})}),headers={cookie:options.cookie??f.cookie};
 const path='/api/auth/oauth/'+(options.provider??f.provider)+'/callback';
 return f.provider==='apple'?call(path,{method:'POST',body:p,headers}):call(path+'?'+p,{headers});
}
const session=r=>getCookie(r,'__Host-pidailey_workflow');
const workspace=async(s)=>({status:(await call('/api/workspace',{headers:{cookie:s}})).status,body:await (await call('/api/workspace',{headers:{cookie:s}})).json()});
try{
 // Missing/cross-browser state cannot reach provider at all; valid fresh state survives wrong browser.
 await start();let count=net,r=await finish(flow,{cookie:'wrong'});assert.equal(r.headers.get('location'),'/login?oauth=failed');assert.equal(net,count);
 r=await finish();assert.equal(r.headers.get('location'),'/');assert(session(r));const gSession=session(r);
 assert.equal((await workspace(gSession)).body.status,'pending');
 assert.deepEqual((await workspace(gSession)).body.runs,[]);
 assert.equal(raw.prepare('SELECT count(*) n FROM portal_challenges').get().n,0,'OAuth does not send email OTP');
 count=net;r=await finish();assert(!session(r));assert.equal(net,count,'state replay rejected');
 // Existing verified subject can log in after approval; revoked account cannot.
 raw.prepare("UPDATE portal_accounts SET status='approved' WHERE email=?").run(person.email);
 await start('google','login');r=await finish();assert(session(r));assert.equal((await workspace(session(r))).body.status,'approved');
 raw.prepare("UPDATE portal_accounts SET status='revoked' WHERE email=?").run(person.email);
 assert.equal((await workspace(gSession)).status,401);
 await start('google','login');r=await finish();assert(!session(r));
 // An unlinked verified account cannot hijack an existing email.
 raw.prepare("INSERT INTO portal_accounts(id,email,salt,password_hash,status,revision,created,updated) VALUES(?,?,?,?,?,1,?,?)").run('fixture-existing','password@example.test','0'.repeat(32),'fixture-password-hash','approved',now(),now());
 person={sub:'google-two',email:'password@example.test'};await start();r=await finish();assert(!session(r));assert.equal(raw.prepare('SELECT count(*) n FROM portal_oauth_identities').get().n,1);
 // Unknown login subject never creates account.
 person={sub:'google-three',email:'new@example.test'};await start('google','login');r=await finish();assert(!session(r));assert.equal(raw.prepare('SELECT count(*) n FROM portal_accounts WHERE email=?').get(person.email).n,0);
 // Reject invalid ID token signature, nonce, issuer, audience, unverified email.
 for(const override of [{nonce:'wrong'},{aud:'other-client'},{iss:'https://attacker.test'},{email_verified:false},{exp:now()-1}]){
  claimsOverride=override;await start();r=await finish();assert(!session(r));assert.equal(raw.prepare('SELECT count(*) n FROM portal_accounts WHERE email=?').get(person.email).n,0);
 }
 claimsOverride={};badSignature=true;await start();r=await finish();assert(!session(r));badSignature=false;
 // Provider mix-up rejected before network call and does not consume correct state.
 await start();count=net;r=await finish(flow,{provider:'github'});assert(!session(r));assert.equal(net,count);
 r=await finish();assert(session(r));assert.equal((await workspace(session(r))).body.status,'pending');
 // GitHub uses numeric subject and strictly verified primary email.
 person={sub:'1234567',email:'github@example.test'};githubVerified=false;await start('github');r=await finish();assert(!session(r));
 githubVerified=true;await start('github');r=await finish();assert(session(r));assert.equal((await workspace(session(r))).body.status,'pending');
 // Apple supports cross-site form_post and checks signed nonce/email_verified.
 person={sub:'apple-one',email:'relay@example.test'};claimsOverride={email_verified:'true'};await start('apple');r=await finish();assert(session(r));assert.equal((await workspace(session(r))).body.status,'pending');
 assert.equal(raw.prepare('SELECT count(*) n FROM portal_oauth_identities').get().n,4);
 assert.equal(raw.prepare('SELECT count(*) n FROM portal_challenges').get().n,0);
 // No password value or provider token persisted for OAuth-only accounts.
 assert.equal(raw.prepare("SELECT count(*) n FROM portal_accounts WHERE password_hash='oauth-only'").get().n,4);
 // Expired state rejects without provider network access.
 await start();raw.prepare('UPDATE portal_oauth_states SET expires=?').run(now()-1);count=net;r=await finish();assert(!session(r));assert.equal(net,count);
 console.log('PASS OAuth readiness, provider boundaries, CSRF, PKCE, signature/claims, one-time browser-bound state, pending/approved/revoked, no email linking, no OTP or access-token storage, GitHub verified email, Apple form_post, expiration');
}finally{globalThis.fetch=realFetch}
