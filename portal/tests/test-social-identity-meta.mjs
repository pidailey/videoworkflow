import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMetaIdentityProvider} from '../worker/social-identity-meta.js';
const owner='A'.repeat(22),user='pidailey-upload-'+owner,key='project-private-test-key-123456',conn='ca_exact',project='pr_exact',scopeConfig='ac_exact',profile='123456789',page='987654321',second='333333333',denied=p=>assert.rejects(p,/Meta account identity unavailable or outside verified scope/);
const GRANTS=['email','pages_show_list','pages_read_engagement','pages_manage_posts'];
function fixture(platform='instagram'){
 const scope={platform,project,config:scopeConfig,key};
 const actor={id:owner,owner_ref:'f'.repeat(64),revision:1,status:'approved',access:'full',email:'person@example.test'};
 const value={account_id:owner,owner_ref:actor.owner_ref,account_revision:1,platform,project,config:scopeConfig,user_id:user,connection:conn,callback_receipt:'e'.repeat(64),callback_verified_at:1700000000};
 const account={id:conn,project_id:project,user_id:user,auth_config:{id:scopeConfig,auth_scheme:'OAUTH2',is_disabled:false},toolkit:{slug:platform},status:'ACTIVE',account_type:'PRIVATE',is_disabled:false};
 const replies={INSTAGRAM_GET_USER_INFO:{id:profile,username:'creator.name',account_type:'BUSINESS',access_token:'private-token'},FACEBOOK_GET_CURRENT_USER:{id:profile,email:actor.email,name:'Person'},FACEBOOK_LIST_PERMISSIONS:{data:GRANTS.map(permission=>({permission,status:'granted'}))},FACEBOOK_LIST_MANAGED_PAGES:{data:[{id:page,name:'Content Page',tasks:['CREATE_CONTENT'],access_token:'private-page-token'},{id:second,name:'Second Page',tasks:['CREATE_CONTENT','MODERATE']},{id:'55555555',name:'Viewer',tasks:['MODERATE']},{id:'44444444',name:'Missing tasks'}]}};
 const requests=[],seen={accounts:0,fences:0};
 const options={scope,actor,oauthProvider:{async account(v){assert.equal(v.connection,conn);seen.accounts++;return account}},recheck:async v=>{assert.equal(v.account_id,owner);seen.fences++;return true},fetcher:async(raw,init)=>{
  const u=new URL(raw);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.headers['x-api-key'],key);assert.equal(init.headers['content-type'],'application/json');assert.ok(init.signal instanceof AbortSignal);
  const slug=u.pathname.slice('/api/v3.1/tools/execute/'.length),body=JSON.parse(init.body);
  assert.equal(body.connected_account_id,conn);assert.equal(body.user_id,user);assert.deepEqual(Object.keys(body).sort(),['arguments','connected_account_id','user_id']);
  if(slug==='INSTAGRAM_GET_USER_INFO'){assert.deepEqual(body.arguments,{ig_user_id:'me',fields:'id,username,account_type'})}
  if(slug==='FACEBOOK_GET_CURRENT_USER')assert.deepEqual(body.arguments,{fields:'id,name,email'});
  if(slug==='FACEBOOK_LIST_PERMISSIONS')assert.deepEqual(body.arguments,{status:'granted'});
  if(slug==='FACEBOOK_LIST_MANAGED_PAGES'){assert.equal(body.arguments.user_id,'me');assert.equal(body.arguments.fields,'id,name,tasks');assert.equal(body.arguments.limit,25);assert.ok(!body.arguments.fields.includes('token'))}
  requests.push({slug,args:body.arguments});
  const data=replies[slug];assert.ok(data,'unexpected arbitrary tool '+slug);
  if(data instanceof Error)throw data;
  if(data instanceof Response)return data;
  return new Response(JSON.stringify({successful:true,data:typeof data==='function'?data(body.arguments):data}),{headers:{'content-type':'application/json'}});
 }};
 return {scope,actor,value,account,replies,requests,seen,options,get provider(){return createMetaIdentityProvider(options)}};
}
test('Instagram: authenticated exact professional self, email unavailable not guessed from alias',async()=>{
 const f=fixture(),p=f.provider;assert.deepEqual(await p.choices(f.value),[{target:profile,label:'@creator.name'}]);
 const identity=await p.identity(f.value,profile);
 assert.deepEqual(identity,{platform:'instagram',connection:conn,subject:profile,target:profile,label:'@creator.name',source:'provider',authorized:true,email:null,email_verified:false,email_unavailable:true,account_type:'BUSINESS'});
 assert.equal(f.requests.length,2);assert.equal(f.seen.accounts,4);assert.equal(f.seen.fences,12);assert.ok(!JSON.stringify(identity).includes('token'));
 await denied(p.identity(f.value,page));
});
test('Instagram: no personal account, invalid ID, or implicit email override',async()=>{
 for(const change of [{account_type:'PERSONAL'},{account_type:undefined},{id:undefined},{id:'ca_wrong'},{id:'0'},{username:'arbitrary<a>'},{email:'other@example.test',email_verified:true},{email:'person@example.test',email_verified:false}]){
  const f=fixture();Object.assign(f.replies.INSTAGRAM_GET_USER_INFO,change);await denied(f.provider.identity(f.value,profile));
 }
 const f=fixture();f.replies.INSTAGRAM_GET_USER_INFO.account_type='CREATOR';const i=await f.provider.identity(f.value,profile);assert.equal(i.account_type,'CREATOR');assert.equal(i.email,null);
 f.replies.INSTAGRAM_GET_USER_INFO.email='PERSON@example.test';f.replies.INSTAGRAM_GET_USER_INFO.email_verified=true;assert.equal((await f.provider.identity(f.value,profile)).email_verified,true);
});
test('Facebook: only verified current email and eligible explicit Page target; no secret metadata',async()=>{
 const f=fixture('facebook'),p=f.provider;
 assert.deepEqual(await p.choices(f.value),[{target:page,label:'Content Page'},{target:second,label:'Second Page'}]);
 const identity=await p.identity(f.value,second);
 assert.deepEqual(identity,{platform:'facebook',connection:conn,subject:profile,target:second,label:'Second Page',source:'provider',authorized:true,email:'person@example.test',email_verified:true,email_unavailable:false,page_authorized:true});
 assert.ok(!JSON.stringify(identity).includes('token'));assert.equal(f.seen.accounts,4);
 for(const t of [undefined,profile,'55555555','44444444','99999999'])await denied(p.identity(f.value,t));
});
test('Facebook: exact provider email and live publishing permissions mandatory',async()=>{
 for(const email of [undefined,null,'other@example.test','person+alias@example.test']){
  const f=fixture('facebook');f.replies.FACEBOOK_GET_CURRENT_USER.email=email;await denied(f.provider.choices(f.value));assert.deepEqual(f.requests.map(r=>r.slug),['FACEBOOK_GET_CURRENT_USER']);
 }
 const f=fixture('facebook');f.replies.FACEBOOK_GET_CURRENT_USER.email_verified=false;await denied(f.provider.choices(f.value));
 for(const missing of GRANTS){
  const f=fixture('facebook');f.replies.FACEBOOK_LIST_PERMISSIONS.data=f.replies.FACEBOOK_LIST_PERMISSIONS.data.filter(p=>p.permission!==missing);await denied(f.provider.choices(f.value));
  assert.deepEqual(f.requests.map(r=>r.slug),['FACEBOOK_GET_CURRENT_USER','FACEBOOK_LIST_PERMISSIONS']);
 }
 const declined=fixture('facebook');declined.replies.FACEBOOK_LIST_PERMISSIONS.data.find(p=>p.permission==='pages_manage_posts').status='declined';await denied(declined.provider.choices(declined.value));
});
test('Facebook: cursor-only bounded pagination, recheck selected membership and no duplicate targets',async()=>{
 const f=fixture('facebook'),p=f.provider;
 f.replies.FACEBOOK_LIST_MANAGED_PAGES=args=>args.after?{data:[{id:second,name:'Second Page',tasks:['CREATE_CONTENT']}]}:{data:[{id:page,name:'Content Page',tasks:['CREATE_CONTENT']}],paging:{next:'https://provider.example.invalid/do-not-follow',cursors:{after:'opaque_cursor'}}};
 assert.deepEqual(await p.choices(f.value),[{target:page,label:'Content Page'},{target:second,label:'Second Page'}]);
 assert.ok(f.requests.some(r=>r.slug==='FACEBOOK_LIST_MANAGED_PAGES'&&r.args.after==='opaque_cursor'));
 f.replies.FACEBOOK_LIST_MANAGED_PAGES={data:[{id:page,name:'Content Page',tasks:['CREATE_CONTENT']},{id:second,name:'Second Page',tasks:['MODERATE']}]};await denied(p.identity(f.value,second));
 f.replies.FACEBOOK_LIST_MANAGED_PAGES=args=>({data:[{id:args.after?second:page,name:'Page',tasks:['CREATE_CONTENT']}],paging:{next:'https://evil.example.invalid/never',cursors:{after:'same_cursor'}}});await denied(p.choices(f.value));
 f.replies.FACEBOOK_LIST_MANAGED_PAGES={data:[{id:page,name:'Page',tasks:['CREATE_CONTENT']},{id:page,name:'Duplicate',tasks:['CREATE_CONTENT']}]};await denied(p.choices(f.value));
});
test('wrong local owner, current actor, project or connection fail before any provider read',async()=>{
 for(const change of [{account_id:'B'.repeat(22)},{owner_ref:'a'.repeat(64)},{account_revision:2},{user_id:'wrong'},{connection:'ca_bad/path'},{project:'pr_other'},{config:'ac_other'},{callback_receipt:undefined},{callback_verified_at:0}]){
  const f=fixture();await denied(f.provider.choices({...f.value,...change}));assert.equal(f.seen.accounts,0);assert.equal(f.requests.length,0);
 }
 for(const change of [{project_id:'pr_other'},{user_id:'wrong'},{id:'ca_other'},{status:'DROPPED'},{account_type:'SHARED'},{is_disabled:true},{auth_config:{id:'ac_wrong',auth_scheme:'OAUTH2',is_disabled:false}}]){
  const f=fixture();Object.assign(f.account,change);await denied(f.provider.choices(f.value));assert.equal(f.requests.length,0);
 }
 const f=fixture();f.options.recheck=async()=>({...f.actor,revision:2});await denied(f.provider.choices(f.value));assert.equal(f.seen.accounts,0);
});
test('post-read recheck denies revoked account even when provider profile was valid',async()=>{
 const f=fixture();let live=true;const orig=f.options.fetcher;f.options.fetcher=async(...args)=>{const r=await orig(...args);live=false;return r};f.options.recheck=async()=>live;
 await denied(f.provider.choices(f.value));assert.equal(f.requests.length,1);
 const x=fixture();const lookup=x.options.oauthProvider.account;x.options.oauthProvider.account=async v=>{const pin=await lookup(v);return x.seen.accounts===2?{...pin,status:'DROPPED'}:pin};await denied(x.provider.choices(x.value));assert.equal(x.requests.length,1);
});
test('bounded provider JSON, exact no redirect, errors sanitized',async()=>{
 for(const response of [
  new Response('PRIVATE TOKEN',{status:401,headers:{'content-type':'application/json'}}),
  new Response(JSON.stringify({successful:true,data:{id:profile}}),{headers:{'content-type':'text/html'}}),
  new Response('not json',{headers:{'content-type':'application/json'}}),
  new Response('a'.repeat(256001),{headers:{'content-type':'application/json'}}),
  new Response('{}',{headers:{'content-type':'application/json','content-length':'999999'}}),
  new Response(new Uint8Array([0xff,0xfe]),{headers:{'content-type':'application/json'}}),
  new Response('{}',{status:302,headers:{'content-type':'application/json','location':'https://evil.test'}}),
  new Response(JSON.stringify({successful:false,error:'private-token',data:{}}),{headers:{'content-type':'application/json'}})
 ]){const f=fixture();f.replies.INSTAGRAM_GET_USER_INFO=response;await denied(f.provider.choices(f.value))}
 const f=fixture();f.replies.INSTAGRAM_GET_USER_INFO=Error('provider private key');await denied(f.provider.choices(f.value));
});
test('Committed Facebook link only revalidates its exact original subject and Page, not other writable Pages',async()=>{
 const f=fixture('facebook');
 const linked={...f.value,link_attempt_hash:'a'.repeat(64),subject:profile,target:page};
 assert.deepEqual(await f.provider.choices(linked),[{target:page,label:'Content Page'}]);
 assert.equal((await f.provider.identity(linked,page)).target,page);
 await denied(f.provider.identity(linked,second));
 await denied(f.provider.identity({...linked,subject:second},page));
 f.replies.FACEBOOK_LIST_MANAGED_PAGES.data[0].tasks=['MODERATE'];
 await denied(f.provider.identity(linked,page));
});
test('Committed Instagram link must preserve stable numeric provider subject',async()=>{
 const f=fixture(),linked={...f.value,link_attempt_hash:'a'.repeat(64),subject:profile,target:profile};
 assert.equal((await f.provider.identity(linked,profile)).subject,profile);
 f.replies.INSTAGRAM_GET_USER_INFO.id=second;
 await denied(f.provider.identity(linked,second));
 await denied(f.provider.identity(linked,profile));
});
