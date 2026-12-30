// Trusted TikTok identity entry point. All transport is synthetic; no OAuth
// tokens, provider activity or publication on real accounts.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createTikTokIdentityProvider} from '../worker/social-identity-tiktok.js';
const epoch=1800000000000,issued=epoch/1000,origin='https://backend.composio.dev',base='/api/v3.1',accountId='A'.repeat(22),user='pidailey-upload-'+accountId,connection='ca_exact',config='ac_exact',project='pr_exact',platform='tiktok',url='https://workflow.example.test/api/social-link/callback',key='test-project-secret-key-0123456789',openId='creator_AB-01';
const deny=p=>assert.rejects(p,{message:'TikTok account or draft authorization unavailable.'});
function fixture(){
 const actor={id:accountId,owner_ref:'a'.repeat(64),revision:1,email:'example@example.test',status:'approved',access:'full'};
 const scope={platform,project,config,key,verifierUrl:url,verifier:{source:'provider_project_readback',mode:'composio_deferred_oauth',enabled:true,project,url,observedAt:issued}};
 const account={id:connection,user_id:user,auth_config:{id:config,auth_scheme:'OAUTH2',is_disabled:false},toolkit:{slug:platform},status:'ACTIVE',experimental:{account_type:'PRIVATE'},is_disabled:false,authScheme:'OAUTH2',state:{authScheme:'OAUTH2',val:{status:'ACTIVE',open_id:openId,scope:'video.upload,user.info.basic',access_token:'synthetic-private-token'}}};
 const replies={auth:{id:config,toolkit:{slug:platform},name:'tiktok_users',status:'ENABLED',auth_scheme:'OAUTH2'},get:account,list:{items:[structuredClone(account)],total_items:1,total_pages:1,next_cursor:null},profile:{status:200,data:{data:{user:{open_id:openId,display_name:'Test creator',email:'untrusted@example.test'}},error:{code:'ok'}},headers:{Authorization:'must-not-leak'}}};
 const attempt={state_hash:'b'.repeat(64),account_id:actor.id,account_revision:actor.revision,owner_ref:actor.owner_ref,session_hash:'c'.repeat(64),platform,project,config,connection,user_id:user,verifier_url:url,issued,expires:issued+600,callback_verified_at:issued,callback_session_hash:'d'.repeat(64),callback_receipt:'e'.repeat(64)};
 const seen=[],state={active:true,change:null,checks:0};
 const options={scope,actor,now:()=>epoch,recheck:async a=>{assert.deepEqual(a,actor);state.checks++;return state.active},fetcher:async(raw,init)=>{
  const u=new URL(raw);assert.equal(u.origin,origin);assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.headers['x-api-key'],key);assert.ok(init.signal instanceof AbortSignal);
  const kind=u.pathname===base+'/auth_configs/'+config?'auth':u.pathname===base+'/connected_accounts/'+connection?'get':u.pathname===base+'/connected_accounts'?'list':u.pathname===base+'/tools/execute/proxy'?'profile':null;
  assert.ok(kind);assert.equal(init.method,kind==='profile'?'POST':'GET');
  if(kind==='list'){assert.equal(u.searchParams.get('user_ids'),user);assert.equal(u.searchParams.get('connected_account_ids'),connection);assert.equal(u.searchParams.get('auth_config_ids'),config);assert.equal(u.searchParams.get('account_type'),'PRIVATE');assert.equal(u.searchParams.get('statuses'),'ACTIVE')}
  if(kind==='profile')assert.deepEqual(JSON.parse(init.body),{connected_account_id:connection,user_id:user,endpoint:'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',method:'GET'});
  else assert.equal(init.body,undefined);
  seen.push(kind);state.change?.(kind,seen,replies,state);const d=replies[kind];
  if(d instanceof Error)throw d;
  return d instanceof Response?d:Response.json(d);
 }};
 return {options,replies,attempt,seen,state,get provider(){return createTikTokIdentityProvider(options)}};
}
test('exact completed callback, provider scope/open_id and readback; never trust email field',async()=>{
 const f=fixture(),result=await f.provider.identity(f.attempt);
 assert.deepEqual(result,{platform,connection,subject:openId,target:openId,label:'Test creator',source:'provider',authorized:true,email:null,email_unavailable:true,granted_scopes:['user.info.basic','video.upload']});
 assert.deepEqual(f.seen,['auth','get','list','get','profile','auth','get','list','get']);
 assert(f.state.checks>=f.seen.length*2);
 assert(!JSON.stringify(result).includes('token')&&!JSON.stringify(result).includes('must-not-leak'));
 const link={...f.attempt,link_attempt_hash:f.attempt.state_hash,linked_at:issued,subject:openId,target:openId};delete link.state_hash;
 assert.equal((await f.provider.identity(link)).subject,openId);
 await deny(f.provider.identity({...link,subject:'different',target:'different'}));
});
test('no browser identity, unknown granted scope or broad direct scope accepted',async()=>{
 for(const patch of [
  f=>delete f.replies.get.state.val.scope,
  f=>{delete f.replies.get.state.val.scope;f.replies.get.state.val.requested_scopes='video.upload,user.info.basic'},
  f=>f.replies.get.state.val.scope='video.upload',
  f=>f.replies.get.state.val.scope='video.upload,user.info.basic,video.publish',
  f=>f.replies.get.state.val.scope='video.upload,video.upload,user.info.basic',
  f=>f.replies.get.state.val.status='EXPIRED',
  f=>delete f.replies.get.state.val.open_id,
  f=>f.replies.get.state.val.open_id='different',
  f=>f.replies.get.status='EXPIRED',
  f=>f.replies.get.user_id='other',
  f=>f.replies.get.experimental.account_type='SHARED',
  f=>f.replies.get.auth_config.id='ac_other',
  f=>f.replies.get.project_id='pr_other',
  f=>f.replies.list.next_cursor='more',
  f=>f.replies.profile.status=403,
  f=>f.replies.profile.data.error.code='scope_not_authorized',
  f=>f.replies.profile.data.data.user.open_id='different',
  f=>f.replies.profile.data.data.user.display_name='bad\u202Elabel',
  f=>f.replies.profile=new Response('X'.repeat(256001),{headers:{'content-type':'application/json'}}),
  f=>f.replies.profile=new Response('notjson',{status:502}),
 ]){const f=fixture();patch(f);await deny(f.provider.identity(f.attempt))}
 const f=fixture();await deny(f.provider.identity({...f.attempt,account_revision:2}));await deny(f.provider.identity({...f.attempt,owner_ref:'f'.repeat(64)}));await deny(f.provider.identity({...f.attempt,connection:'ca_other'}));assert(!f.seen.includes('profile'));
});
test('revocation or provider grant mutation while reading identity never returns success',async()=>{
 for(const change of [
  (kind,seen,replies,state)=>{if(kind==='profile')state.active=false},
  (kind,seen,replies)=>{if(kind==='profile')replies.get.state.val.scope='user.info.basic'},
  (kind,seen,replies)=>{if(kind==='profile')replies.get.state.val.open_id='changed-id'},
  (kind,seen,replies)=>{if(kind==='profile')replies.list.items[0].user_id='other'},
 ]){const f=fixture();f.state.change=change;await deny(f.provider.identity(f.attempt))}
 const f=fixture();f.state.active=false;await deny(f.provider.identity(f.attempt));assert.deepEqual(f.seen,[]);
});
