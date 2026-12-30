import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createYouTubeIdentityProvider,youtubeRequestedScopes} from '../worker/social-identity-youtube.js';
import {createSocialOAuthProvider} from '../worker/social-oauth-provider.js';
import {prepareSocialLink} from '../worker/social-account-link.js';

const ms=1800000000000,issued=ms/1000,key='synthetic-private-project-key-12345',project='pr_exact',config='ac_exact',id='A'.repeat(22),user='pidailey-upload-'+id,conn='ca_exact',target='UC'+'A'.repeat(22),subject='123456789012345678901',email='owner@example.test',platform='youtube',verifierUrl='https://workflow.example.test/api/social-link/callback';
const origin='https://backend.composio.dev',base='/api/v3.1',proxy=origin+base+'/tools/execute/proxy';
const requested=['openid','email','https://www.googleapis.com/auth/youtube.readonly','https://www.googleapis.com/auth/youtube.upload'];
const denied=p=>assert.rejects(p,e=>e.message==='YouTube identity or required permissions unavailable.');
async function fixture(){
 const actor={id,owner_ref:'a'.repeat(64),revision:1,email,status:'approved',access:'full'};
 const scope={platform,project,config,key,verifierUrl,verifier:{source:'provider_project_readback',mode:'composio_deferred_oauth',enabled:true,project,url:verifierUrl,observedAt:issued}};
 const account={id:conn,auth_config:{id:config,auth_scheme:'OAUTH2',is_disabled:false},toolkit:{slug:platform},status:'ACTIVE',experimental:{account_type:'PRIVATE'},is_disabled:false,authScheme:'OAUTH2',requested_scopes:[...requested],state:{val:{access_token:'secret-provider-token-do-not-export'}}};
 const replies={auth:{id:config,toolkit:{slug:platform},name:'youtube_users',auth_scheme:'OAUTH2',status:'ENABLED'},get:account,list:{items:[structuredClone(account)],total_items:1,total_pages:1,next_cursor:null},userinfo:{status:200,data:{sub:subject,email,email_verified:true,picture:'sensitive',name:'sensitive'}},channels:{status:200,data:{kind:'youtube#channelListResponse',pageInfo:{totalResults:1,resultsPerPage:1},items:[{id:target,snippet:{title:'Exact channel'}}]}}};
 // Generate the local attempt scope with the real shared implementation.
 const attempt={...await prepareSocialLink(actor,'b'.repeat(64),scope,conn,'c'.repeat(64),issued),callback_verified_at:issued,callback_session_hash:'d'.repeat(64),callback_receipt:'e'.repeat(64)};
 const linked={account_id:id,account_revision:1,owner_ref:actor.owner_ref,platform,project,config,connection:conn,user_id:user,subject,target,label:'Exact channel',email_matched:1,callback_verified_at:issued,callback_receipt:'e'.repeat(64),link_attempt_hash:attempt.state_hash,linked_at:issued};
 let current=true,clock=ms,afterCall=null;
 const seen=[],fetcher=async(raw,opts)=>{
  const u=new URL(raw);assert.equal(u.origin,origin);assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.equal(opts.headers['x-api-key'],key);assert.ok(opts.signal instanceof AbortSignal);
  let type;
  if(raw===proxy){
   assert.equal(opts.method,'POST');const req=JSON.parse(opts.body);assert.deepEqual(Object.keys(req).sort(),['connected_account_id','endpoint','method','user_id']);
   assert.equal(req.connected_account_id,conn);assert.equal(req.user_id,user);assert.equal(req.method,'GET');
   const endpoint=new URL(req.endpoint);
   if(endpoint.hostname==='openidconnect.googleapis.com'){assert.equal(req.endpoint,'https://openidconnect.googleapis.com/v1/userinfo');type='userinfo'}
   else{assert.equal(endpoint.hostname,'www.googleapis.com');assert.equal(endpoint.pathname,'/youtube/v3/channels');assert.equal(endpoint.searchParams.get('mine'),'true');assert.equal(endpoint.searchParams.get('part'),'id,snippet');assert.equal(endpoint.searchParams.get('maxResults'),'2');assert.equal(endpoint.searchParams.has('id'),false);type='channels'}
  }else{
   assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);
   type=u.pathname===base+'/auth_configs/'+config?'auth':u.pathname===base+'/connected_accounts/'+conn?'get':u.pathname===base+'/connected_accounts'?'list':null;
   assert.ok(type);
   if(type==='list'){assert.equal(u.searchParams.get('connected_account_ids'),conn);assert.equal(u.searchParams.get('user_ids'),user);assert.equal(u.searchParams.get('auth_config_ids'),config);assert.equal(u.searchParams.get('toolkit_slugs'),platform);assert.equal(u.searchParams.get('account_type'),'PRIVATE')}
  }
  seen.push(type);const entry=replies[type];if(afterCall)afterCall(type);
  if(entry instanceof Error)throw entry;
  return entry instanceof Response?entry:Response.json(entry);
 };
 const oauthProvider=createSocialOAuthProvider({scope,actor,fetcher,now:()=>clock});
 const provider=createYouTubeIdentityProvider({scope,actor,oauthProvider,fetcher,now:()=>clock,recheck:async()=>{if(current instanceof Error)throw current;return current}});
 return {actor,scope,attempt,linked,replies,seen,provider,oauthProvider,set current(v){current=v},set clock(v){clock=v},set afterCall(v){afterCall=v}};
}
test('strict requested permissions are not equivalent to actual write permission',()=>{
 assert.deepEqual(youtubeRequestedScopes(requested),[...requested].sort());
 assert.deepEqual(youtubeRequestedScopes(requested.map(x=>x==='email'?'https://www.googleapis.com/auth/userinfo.email':x)),requested.map(x=>x==='email'?'https://www.googleapis.com/auth/userinfo.email':x).sort());
 for(const bad of [undefined,[],requested.filter(x=>x!=='openid'),requested.filter(x=>x!=='email'),requested.slice(0,-1),[...requested,'email'],[...requested,'bad scope'],[...requested,'a'.repeat(201)]])assert.throws(()=>youtubeRequestedScopes(bad));
});
test('actual OAuth account lookup then exact provider UserInfo and selected mine channel, no secret projection',async()=>{
 const f=await fixture(),out=await f.provider.identity(f.attempt,target);
 assert.deepEqual(out,{platform,connection:conn,subject,target,label:'Exact channel',source:'provider',authorized:true,email,email_verified:true});
 assert.deepEqual(f.seen,['auth','get','list','userinfo','channels','auth','get','list']);
 assert.deepEqual(await f.provider.choices(f.attempt),[{target,label:'Exact channel'}]);
 assert.deepEqual(await f.provider.identity(f.linked,target),out);
 assert.equal(Object.hasOwn(out,'oauthScopesVerified'),false);
 assert.equal(JSON.stringify(out).includes('secret'),false);
});
test('provider claims, exact account scope, requested permissions and channel ambiguity fail closed',async()=>{
 for(const change of [
  f=>delete f.replies.get.requested_scopes,f=>f.replies.get.requested_scopes=requested.slice(0,-1),
  f=>f.replies.userinfo.data.email='other@example.test',f=>f.replies.userinfo.data.email_verified=false,f=>delete f.replies.userinfo.data.email_verified,f=>f.replies.userinfo.data.sub='',
  f=>f.replies.userinfo.status=401,f=>f.replies.channels.status=403,f=>f.replies.channels.data.items=[],f=>f.replies.channels.data.items.push({id:'UC'+'B'.repeat(22),snippet:{title:'Other'}}),f=>f.replies.channels.data.nextPageToken='pagination',f=>f.replies.channels.data.pageInfo.totalResults=2,
  f=>f.replies.channels.data.items[0].id='not-a-channel',f=>f.replies.channels.data.items[0].snippet.title='bad\u202e',f=>f.replies.get.status='EXPIRED',f=>f.replies.list.items[0].user_id='other',f=>f.replies.get.experimental.account_type='SHARED'
 ]){const f=await fixture();change(f);await denied(f.provider.identity(f.attempt,target))}
});
test('durable callback account, session revision, verified subject and target are pinned',async()=>{
 const changes=[{account_id:'Z'.repeat(22)},{account_revision:2},{owner_ref:'b'.repeat(64)},{project:'pr_other'},{config:'ac_other'},{user_id:'other'},{connection:'ca_other/path'},{callback_receipt:'0'.repeat(64)},{expires:issued}];
 for(const change of changes){const f=await fixture();await denied(f.provider.identity({...f.attempt,...change},target));assert.deepEqual(f.seen,[])}
 let f=await fixture();await denied(f.provider.identity(f.linked,'UC'+'Z'.repeat(22)));f=await fixture();await denied(f.provider.identity({...f.linked,subject:'changed'},target));f=await fixture();await denied(f.provider.identity({...f.linked,email_matched:0},target));assert.deepEqual(f.seen,[]);
 for(const revoked of [false,{id,revision:2},new Error('private recheck error')]){f=await fixture();f.current=revoked;await denied(f.provider.identity(f.attempt,target));assert.deepEqual(f.seen,[])}
 f=await fixture();f.afterCall=type=>{if(type==='userinfo')f.current=false};await denied(f.provider.identity(f.attempt,target));assert.ok(!f.seen.includes('channels'));
 f=await fixture();f.afterCall=type=>{if(type==='channels')f.replies.get.requested_scopes=[...requested,'new_scope']};await denied(f.provider.identity(f.attempt,target));
});
test('malformed provider payload, outer transport error and oversized response never leak provider text',async()=>{
 const bad=[new Error('sensitive-token'),new Response('sensitive',{status:403}),new Response('sensitive',{status:200,headers:{'content-type':'text/html'}}),new Response('x'.repeat(64001),{status:200,headers:{'content-type':'application/json'}}),Response.json({status:200,data:{error:'sensitive'}}),Response.json({status:200,data:{sub:subject,email,email_verified:true},binary_data:{base64:'secret'}})];
 for(const entry of bad){const f=await fixture();f.replies.userinfo=entry;await denied(f.provider.identity(f.attempt,target));assert.ok(!f.seen.includes('channels'))}
});
