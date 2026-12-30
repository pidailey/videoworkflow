import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSocialOAuthProvider,validateSocialConnectUrl,validSocialSessionUri} from '../worker/social-oauth-provider.js';
const epoch=1800000000000,issued=epoch/1000,origin='https://backend.composio.dev',base='/api/v3.1',accountId='A'.repeat(22),user='pidailey-upload-'+accountId,connection='ca_exact',config='ac_exact',project='pr_exact',platform='instagram',url='https://workflow.example.test/api/social-link/callback',key='test-project-secret-key-0123456789',sessionUri='opaque:session-token/abc123';
const denied=p=>assert.rejects(p,/Social account connection unavailable or outside verified scope/);
function fixture(){
 const actor={id:accountId,owner_ref:'a'.repeat(64),revision:1,email:'example@example.test',status:'approved',access:'full'};
 const scope={platform,project,config,key,verifierUrl:url,verifier:{source:'provider_project_readback',mode:'composio_deferred_oauth',enabled:true,project,url,observedAt:issued}};
 const account={id:connection,user_id:user,auth_config:{id:config,auth_scheme:'OAUTH2',is_disabled:false},toolkit:{slug:platform},status:'INITIALIZING',experimental:{account_type:'PRIVATE'},is_disabled:false,authScheme:'OAUTH2',state:{val:{access_token:'provider-token-should-never-leak'}}};
 const replies={
  auth:{id:config,toolkit:{slug:platform},name:'instagram_users',status:'ENABLED',auth_scheme:'OAUTH2',credentials:{client_secret:'private-config-secret'}},
  link:{connected_account_id:connection,redirect_url:'https://connect.composio.dev/link/lk_provider',link_token:'private-link-token',expires_at:new Date(epoch+3600000).toISOString(),experimental:{account_type:'PRIVATE'}},
  get:account,list:{items:[structuredClone(account)],total_items:1,total_pages:1,next_cursor:null},
  complete:{connected_account_id:connection,toolkit_slug:platform,token:'provider-token'}
 };
 const attempt={state_hash:'b'.repeat(64),account_id:actor.id,account_revision:actor.revision,owner_ref:actor.owner_ref,session_hash:'c'.repeat(64),platform,project,config,connection,user_id:user,verifier_url:url,issued,expires:issued+600,callback_verified_at:null,callback_session_hash:null,callback_receipt:null};
 const seen=[],options={scope,actor,now:()=>epoch,authorizeWrite:async()=>true,fetcher:async(raw,init)=>{
  const u=new URL(raw);assert.equal(u.origin,origin);assert.ok(u.pathname.startsWith(base));assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.headers['x-api-key'],key);assert.equal(init.headers.accept,'application/json');assert.ok(init.signal instanceof AbortSignal);
  const kind=u.pathname===base+'/auth_configs/'+config?'auth':u.pathname===base+'/connected_accounts/link'?'link':u.pathname===base+'/connected_accounts/complete_auth'?'complete':u.pathname===base+'/connected_accounts/'+connection?'get':u.pathname===base+'/connected_accounts'?'list':null;
  assert.ok(kind,'unknown path '+u.pathname);assert.equal(init.method,['link','complete'].includes(kind)?'POST':'GET');
  if(kind==='link')assert.deepEqual(JSON.parse(init.body),{auth_config_id:config,user_id:user,callback_url:url,experimental:{account_type:'PRIVATE'}});
  if(kind==='complete')assert.deepEqual(JSON.parse(init.body),{session_uri:sessionUri,user_id:user});
  if(kind==='list'){assert.equal(u.searchParams.get('connected_account_ids'),connection);assert.equal(u.searchParams.get('auth_config_ids'),config);assert.equal(u.searchParams.get('user_ids'),user);assert.equal(u.searchParams.get('toolkit_slugs'),platform);assert.equal(u.searchParams.get('statuses'),replies.get.status);assert.equal(u.searchParams.get('account_type'),'PRIVATE');assert.equal(u.searchParams.get('limit'),'2')}
  if(init.method==='POST')assert.equal(init.headers['content-type'],'application/json');else assert.equal(init.body,undefined);
  seen.push(kind);const d=replies[kind];
  if(d instanceof Error)throw d;
  if(d instanceof Response)return d;
  return new Response(JSON.stringify(d),{status:kind==='link'?201:200,headers:{'content-type':'application/json; charset=utf-8'}});
 }};
 return {actor,scope,options,replies,attempt,seen,get provider(){return createSocialOAuthProvider(options)}};
}
function completed(f){
 f.replies.get.status='ACTIVE';f.replies.list.items[0].status='ACTIVE';
 return {...f.attempt,callback_verified_at:issued,callback_session_hash:'d'.repeat(64),callback_receipt:'e'.repeat(64)};
}
test('only documented Connect Link host, path and scheme; URI is opaque data',()=>{
 for(const p of ['ln_example','lk_example'])assert.equal(validateSocialConnectUrl('https://connect.composio.dev/link/'+p),'https://connect.composio.dev/link/'+p);
 for(const invalid of ['http://connect.composio.dev/link/lk_abc','https://evil.test/link/lk_abc','https://connect.composio.dev.evil.test/link/lk_abc','https://user@connect.composio.dev/link/lk_abc','https://connect.composio.dev:443/link/lk_abc','https://connect.composio.dev/link/lk_abc?next=https://evil.test','https://connect.composio.dev/link/lk_abc#x','https://connect.composio.dev/link/%6ck_abc','https://connect.composio.dev/link/lk_a/b','https://backend.composio.dev/link/lk_abc','https://connect.composio.dev/link/lk_abc/../lk_def',' https://connect.composio.dev/link/lk_abc'])assert.throws(()=>validateSocialConnectUrl(invalid));
 for(const invalid of ['',null,42,'foo short','foo\r\nbar','a'.repeat(4097)])assert.equal(validSocialSessionUri(invalid),false);
 assert.equal(validSocialSessionUri(sessionUri),true);
});
test('private hosted link is verified and projected without provider credentials',async()=>{
 const f=fixture(),out=await f.provider.link();
 assert.deepEqual(f.seen,['auth','link','auth','get','list']);
 assert.deepEqual(out,{connectionId:connection,redirectUrl:'https://connect.composio.dev/link/lk_provider',expiresAt:issued+600});
 assert.ok(!JSON.stringify(out).includes('secret'));assert.ok(!JSON.stringify(out).includes('link_token'));
});
test('deferred complete returns only exact acknowledgment plus URI hash; no guessing ACTIVE',async()=>{
 const f=fixture(),out=await f.provider.complete(f.attempt,sessionUri);
 assert.deepEqual(f.seen,['auth','get','list','complete']);
 assert.equal(out.source,'composio_complete_auth');assert.equal(out.httpStatus,200);assert.equal(out.userId,user);assert.equal(out.project,project);assert.deepEqual(out.response,{connected_account_id:connection,toolkit_slug:platform});
 assert.equal(out.sessionUriHash,Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sessionUri))).toString('hex'));assert.ok(!JSON.stringify(out).includes(sessionUri));assert.ok(!JSON.stringify(out).includes('provider-token'));
 const done=completed(f);await denied(f.provider.complete(done,sessionUri));await denied(f.provider.complete(f.attempt,sessionUri));assert.equal(f.seen.filter(x=>x==='complete').length,1);
});
test('account lookup requires durable callback scope and exact user-filtered private current connection',async()=>{
 const f=fixture(),done=completed(f);
 // GET's deprecated user_id may be absent; exact list owner filter remains
 // mandatory; normalizer adds only trusted project/config/owner pins.
 delete f.replies.get.user_id;delete f.replies.list.items[0].user_id;
 const connected=await f.provider.account(done);
 assert.deepEqual(f.seen,['auth','get','list']);
 assert.deepEqual(connected,{id:connection,project_id:project,user_id:user,auth_config:{id:config,auth_scheme:'OAUTH2',is_disabled:false},toolkit:{slug:platform},status:'ACTIVE',account_type:'PRIVATE',is_disabled:false});
 assert.ok(!JSON.stringify(connected).includes('token'));
 await denied(f.provider.account(f.attempt));
 const receipt={...done,link_attempt_hash:done.state_hash,linked_at:issued};delete receipt.state_hash;
 assert.deepEqual(await f.provider.account(receipt),connected);
});
test('inactive, wrong user/project/config, or shared account and ambiguous list fail closed',async()=>{
 for(const change of [
  f=>f.replies.get.user_id='wrong-user',f=>f.replies.get.project_id='pr_other',f=>f.replies.get.auth_config.id='ac_wrong',f=>f.replies.get.auth_config.is_disabled=true,
  f=>f.replies.get.is_disabled=undefined,f=>f.replies.get.experimental.account_type='SHARED',f=>f.replies.get.account_type='SHARED',f=>delete f.replies.get.experimental,
  f=>f.replies.get.status='EXPIRED',f=>f.replies.get.id='ca_wrong',f=>f.replies.get.toolkit.slug='facebook',f=>f.replies.list.items[0].user_id='different',
  f=>f.replies.list.items[0].auth_config.project_id='pr_other',f=>f.replies.list.items[0].experimental.account_type='SHARED',f=>f.replies.list.items.push(f.replies.list.items[0]),f=>f.replies.list.items=[],f=>f.replies.list.next_cursor='more',
  f=>f.replies.list.total_items=2,f=>f.replies.list.total_pages=2
 ]){const f=fixture(),done=completed(f);change(f);await denied(f.provider.account(done))}
});
test('proof-gated exact current config and actor, provider writes not attempted when unavailable',async()=>{
 for(const change of [
  f=>f.scope.verifier.enabled=false,f=>f.scope.verifier.observedAt=issued-300,f=>f.scope.verifier.project='pr_other',f=>f.scope.verifier.url='https://evil.test/api/social-link/callback',f=>f.scope.verifier.source='operator_flag',f=>f.scope.key='bad',f=>f.actor.email=null,f=>f.actor.access='read_only',f=>f.actor.owner_ref='0'.repeat(64),
 ]){const f=fixture();change(f);assert.throws(()=>f.provider);assert.equal(f.seen.length,0);}
 for(const change of [f=>f.replies.auth.name='other',f=>f.replies.auth.id='ac_wrong',f=>f.replies.auth.auth_scheme='API_KEY',f=>f.replies.auth.status='DISABLED',f=>f.replies.auth.toolkit.slug='facebook',f=>f.replies.auth.project_id='pr_other']){
  const f=fixture();change(f);await denied(f.provider.link());assert.deepEqual(f.seen,['auth']);
 }
});
test('noncanonical link response and mismatched complete acknowledgment never returned',async()=>{
 for(const change of [f=>f.replies.link.redirect_url='https://evil.test/link/lk_x',f=>f.replies.link.connected_account_id='ca_/abc',f=>f.replies.link.experimental.account_type='SHARED',f=>f.replies.link.expires_at=new Date(epoch-1000).toISOString(),f=>f.replies.link.expires_at='tomorrow',f=>f.replies.link.project_id='pr_other']){
  const f=fixture();change(f);await denied(f.provider.link());assert.ok(!f.seen.includes('complete'));
 }
 for(const change of [f=>f.replies.complete.connected_account_id='ca_wrong',f=>f.replies.complete.toolkit_slug='facebook',f=>f.replies.complete=Error('private raw provider message')]){
  const f=fixture();change(f);await denied(f.provider.complete(f.attempt,sessionUri));assert.equal(f.seen.filter(x=>x==='complete').length,1);
 }
});
test('wrong/expired local attempt or link is blocked before any network call',async()=>{
 for(const change of [{owner_ref:'b'.repeat(64)},{account_id:'B'.repeat(22)},{account_revision:2},{user_id:'wrong'},{connection:'ca_bad/path'},{project:'pr_wrong'},{config:'ac_other'},{platform:'facebook'},{verifier_url:'https://evil.test/api/social-link/callback'},{issued:issued-600,expires:issued},{callback_receipt:'f'.repeat(64)}]){
  const f=fixture();await denied(f.provider.complete({...f.attempt,...change},sessionUri));assert.equal(f.seen.length,0);
 }
 const f=fixture();await denied(f.provider.complete(f.attempt,'\nsecret'));assert.equal(f.seen.length,0);
});
test('bounded JSON response; non-2xx, non-JSON, malformed, invalid UTF8 and oversize fail with sanitized errors',async()=>{
 for(const response of [
  new Response(JSON.stringify({private:'sensitive'}),{status:401,headers:{'content-type':'application/json'}}),
  new Response(JSON.stringify({private:'sensitive'}),{status:200,headers:{'content-type':'text/html'}}),
  new Response('{bad json',{status:200,headers:{'content-type':'application/json'}}),
  new Response(new Uint8Array([0xff,0xfe,0xfd]),{status:200,headers:{'content-type':'application/json'}}),
  new Response('a'.repeat(256001),{status:200,headers:{'content-type':'application/json'}}),
  new Response('{}',{status:200,headers:{'content-type':'application/json','content-length':'999999'}}),
  new Response('{}',{status:302,headers:{'content-type':'application/json','location':'https://evil.test'}}),
 ]){const f=fixture();f.replies.auth=response;await denied(f.provider.link());assert.deepEqual(f.seen,['auth']);}
 const f=fixture();f.replies.auth=Error('private-key-and-token');await denied(f.provider.link());assert.deepEqual(f.seen,['auth']);
});
test('in-flight actor/scope mutation cannot alter key, config or user',async()=>{
 const f=fixture(),p=f.provider;f.scope.key='wrong-key';f.scope.config='ac_other';f.actor.id='B'.repeat(22);f.actor.revision=2;
 assert.equal((await p.link()).connectionId,connection);
});

import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {prepareSocialLink,reserveSocialAttempt,recordSocialCallbackCompletion,socialConfirmationDigest,commitSocialLink} from '../worker/social-account-link.js';
test('isolated actual durable social-link contract consumes provider receipt and sanitized account',async()=>{
 const f=fixture(),p=f.provider,raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON');
 for(const file of readdirSync(new URL('../migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const db={prepare(sql){const make=(params=[])=>({bind(...args){return make(args)},_run(){return {success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}},async run(){return this._run()}});return make()},async batch(stmts){raw.exec('BEGIN');try{const out=stmts.map(s=>s._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}};
 raw.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,'approved','full',1,?,?)").run(f.actor.id,f.actor.email,'drive-account',f.actor.owner_ref,issued,issued);
 const sid='c'.repeat(64),nonce='b'.repeat(64);raw.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sid,f.actor.id,'generation',issued+3600,issued);
 const hosted=await p.link(),attempt=await prepareSocialLink(f.actor,sid,f.scope,hosted.connectionId,nonce,issued);
 await reserveSocialAttempt(db,attempt,issued);
 const completion=await p.complete(attempt,sessionUri);
 const input={actor:f.actor,sessionHash:sid,scope:f.scope,attempt,nonce,now:issued,completion};
 const verified=await recordSocialCallbackCompletion(db,input);
 completed(f);
 const account=await p.account(verified),identity={platform,connection,subject:'123456',target:'123456',label:'Creator',source:'provider',authorized:true,email_unavailable:true,account_type:'CREATOR'};
 const consent={confirmed:true,digest:await socialConfirmationDigest({actor:f.actor,scope:f.scope,attempt:verified,identity,emailMatched:false})};
 const link=await commitSocialLink(db,{...input,attempt:verified,account,identity,consent});
 assert.deepEqual(link,{platform:'instagram',label:'Creator',email_matched:false});assert.equal(raw.prepare('SELECT count(*) n FROM portal_social_link_attempts').get().n,0);
 const record=raw.prepare('SELECT * FROM portal_social_links').get();assert.equal(record.connection,connection);assert.equal(record.owner_ref,f.actor.owner_ref);assert.ok(!JSON.stringify(record).includes(sessionUri));raw.close();
});
