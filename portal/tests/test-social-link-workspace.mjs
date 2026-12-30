// Actual route handler + real SQLite + exact fake provider. No external calls.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createSocialLinkWorkspace,socialLinkContext} from '../worker/social-link-workspace.js';
import {sessionHash,cookie} from '../worker/auth.js';
const origin='https://workflow.example.test',project='pr_fixture',config='ac_tiktok',connection='ca_fixture',account='R'.repeat(22),email='member@example.test',ownerRef='a'.repeat(64),profile='googledrive_fixture',keyCreated='generation-1',token=Buffer.alloc(32,22).toString('base64url'),subject='creator_123';
const raw=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const db={prepare(sql){const p=(params=[])=>({bind(...a){return p(a)},first:async()=>raw.prepare(sql).get(...params)??null,all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}),_run:()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return p()},async batch(stmts){raw.exec('BEGIN');try{const result=stmts.map(s=>s._run());raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}}};
const now=()=>Math.floor(Date.now()/1000),grant={profile,email,keyCreated,ownerRef,access:'full'};
let allowed=true,proof=true,status='INITIATED',calls=[],issued=false,completed=false,display='Verified Creator',revokeOnConfigRead=false;
const env={WORKFLOW_DB:db,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'e'.repeat(64),WORKFLOW_COMPOSIO_PROJECT_ID:project,WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID:project,SERVER_DRIVE_COMPOSIO_PROJECT_ID:project,CONSOLE_SHARED:{workflowKeyGrant:async()=>allowed?grant:null},SOCIAL_OAUTH_STATE_SECRET:'d'.repeat(64),SOCIAL_ACCOUNT_LINK_ENABLED:'true',SOCIAL_CALLBACK_VERIFIER_ENABLED:'true',SOCIAL_MANAGED_OAUTH_READY:'true',SOCIAL_COMPOSIO_PROJECT_ID:project,SOCIAL_COMPOSIO_API_KEY:'fixture-scope-key-0123456789',SOCIAL_TIKTOK_AUTH_CONFIG_ID:config,SOCIAL_CALLBACK_VERIFIER_URL:origin+'/api/social-link/callback',SOCIAL_VERIFIER_READBACK:{async readProjectVerifier(p,u){assert.equal(p,project);assert.equal(u,origin+'/api/social-link/callback');return {source:'provider_project_readback',mode:'composio_deferred_oauth',enabled:proof,project:p,url:u,observedAt:now()}}}};
raw.prepare("INSERT INTO portal_key_accounts VALUES(?,?,?,?, 'approved','full',1,?,?)").run(account,email,profile,ownerRef,now(),now());raw.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sessionHash(env,token),account,keyCreated,now()+3600,now());
const user='pidailey-upload-'+account;
const pin=()=>({id:connection,user_id:user,auth_config:{id:config,auth_scheme:'OAUTH2',is_disabled:false},toolkit:{slug:'tiktok'},status,account_type:'PRIVATE',is_disabled:false,state:{authScheme:'OAUTH2',val:{status:'ACTIVE',scope:'user.info.basic,video.upload',open_id:subject,access_token:'DO_NOT_EXPOSE'}},requested_scopes:['video.upload','user.info.basic']});
const out=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
const fetcher=async (url,init)=>{
 const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(init.headers['x-api-key'],env.SOCIAL_COMPOSIO_API_KEY);calls.push(u.pathname);
 if(u.pathname.endsWith('/auth_configs/'+config)){if(revokeOnConfigRead){allowed=false;revokeOnConfigRead=false}return out({id:config,toolkit:{slug:'tiktok'},name:'tiktok_users',status:'ENABLED',auth_scheme:'OAUTH2'})}
 if(u.pathname.endsWith('/connected_accounts/link')){assert.equal(issued,false);issued=true;assert.equal(JSON.parse(init.body).user_id,user);return out({connected_account_id:connection,redirect_url:'https://connect.composio.dev/link/lk_fixture',expires_at:new Date(Date.now()+3600000).toISOString()},201)}
 if(u.pathname.endsWith('/connected_accounts/complete_auth')){assert.equal(completed,false);completed=true;assert.equal(JSON.parse(init.body).session_uri,'opaque-session-uri-fixture');assert.equal(JSON.parse(init.body).user_id,user);status='ACTIVE';return out({connected_account_id:connection,toolkit_slug:'tiktok'})}
 if(u.pathname.endsWith('/connected_accounts/'+connection)){assert.equal(issued,true);return out(pin())}
 if(u.pathname.endsWith('/connected_accounts')){assert.equal(u.searchParams.get('user_ids'),user);assert.equal(u.searchParams.get('connected_account_ids'),connection);return out({items:[pin()],total_items:1,total_pages:1,next_cursor:null})}
 if(u.pathname.endsWith('/tools/execute/proxy')){assert.equal(JSON.parse(init.body).connected_account_id,connection);return out({status:200,data:{error:{code:'ok'},data:{user:{open_id:subject,display_name:display}}}})}
 throw Error('Unexpected provider call');
};
const workspace=createSocialLinkWorkspace({fetcher});
const req=(path,b,opts={})=>new Request(origin+'/api/social-link/'+path,{method:b===undefined?'GET':'POST',headers:{...(opts.noCookie?{}:{cookie:cookie(token).split(';')[0]+(opts.invite?'; __Host-pidailey_enrollment=fixture':'')}),...(b===undefined?{}:{origin:opts.cross?'https://other.test':origin,'content-type':'application/json'})},...(b===undefined?{}:{body:JSON.stringify(b)})});
const call=(p,b,o)=>workspace(req(p,b,o),env);
const payload=async(r,code=200)=>{const v=await r.json();assert.equal(r.status,code,JSON.stringify(v));assert(!JSON.stringify(v).includes('DO_NOT_EXPOSE'));return v};
try{
 env.SOCIAL_MANAGED_OAUTH_READY='false';const disabled=await payload(await call('status'));assert.equal(disabled.providers.tiktok.state,'unavailable');assert.equal(calls.length,0);await payload(await call('start',{platform:'tiktok',confirmed:true}),503);assert.equal(calls.length,0);env.SOCIAL_MANAGED_OAUTH_READY='true';
 await payload(await call('start',{platform:'tiktok',confirmed:true},{noCookie:true}),401);await payload(await call('start',{platform:'tiktok',confirmed:true},{cross:true}),403);
 const ownSecret=env.SOCIAL_OAUTH_STATE_SECRET;env.SOCIAL_OAUTH_STATE_SECRET=env.WORKFLOW_AUTH_SECRET;
 assert.equal((await payload(await call('status'))).providers.tiktok.state,'unavailable');assert.equal(calls.length,0);env.SOCIAL_OAUTH_STATE_SECRET=ownSecret;
 proof=false;assert.equal((await payload(await call('status'))).providers.tiktok.state,'unavailable');await payload(await call('start',{platform:'tiktok',confirmed:true}),503);assert.equal(calls.length,0);proof=true;
 assert.equal((await payload(await call('status'))).providers.tiktok.state,'unlinked');
 await payload(await call('start',{platform:'tiktok',confirmed:true},{invite:true}),403);await payload(await call('status',undefined,{invite:true}),403);assert.equal(calls.length,0);
 // A current managed-service attempt under the same authenticated session
 // prevents any social account reads/initiation through the shared callback.
 raw.prepare("INSERT INTO portal_managed_oauth_attempts(runtime_id,account_id,account_revision,owner_ref,session_hash,actor_role,service,project,config,toolkit,user_id,verifier_url,issued,expires) VALUES(?,?,?,?,?,'owner',?,?,?,?,?,?,?,?)").run('f'.repeat(64),account,1,ownerRef,sessionHash(env,token),'storage',project,'ac_service','googledrive','pidailey-service-'+'b'.repeat(64),env.SOCIAL_CALLBACK_VERIFIER_URL,now(),now()+600);
 await payload(await call('start',{platform:'tiktok',confirmed:true}),403);await payload(await call('status'),403);assert.equal(calls.length,0);raw.prepare('DELETE FROM portal_managed_oauth_attempts').run();
 // Console grant loss during the awaited provider config read must stop
 // before the non-idempotent /link. Logout clears that durable reservation.
 revokeOnConfigRead=true;
 await payload(await call('start',{platform:'tiktok',confirmed:true}),503);
 assert.equal(issued,false);assert.equal(calls.filter(x=>x.endsWith('/connected_accounts/link')).length,0);
 raw.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(sessionHash(env,token));
 assert.equal(raw.prepare('SELECT COUNT(*) n FROM portal_social_oauth_runtime').get().n,0);
 allowed=true;raw.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sessionHash(env,token),account,keyCreated,now()+3600,now());
 const start=await payload(await call('start',{platform:'tiktok',confirmed:true}));assert.equal(start.redirect_url,'https://connect.composio.dev/link/lk_fixture');assert.equal(start.connection_id,undefined);
 await payload(await call('start',{platform:'tiktok',confirmed:true}),403);
 // Wrong purpose/cookie and malformed/surplus callback input cannot redeem.
 await payload(await call('complete',{session_uri:'opaque-session-uri-fixture'},{invite:true}),403);
 await payload(await call('complete',{session_uri:'opaque-session-uri-fixture',user_id:'attacker'}),400);
 const choice=await payload(await call('complete',{session_uri:'opaque-session-uri-fixture'}));
 assert.deepEqual(choice,{state:'review',platform:'tiktok',choices:[{id:subject,label:display}]});
 assert.equal(raw.prepare('SELECT COUNT(*) n FROM portal_social_links').get().n,0);
 await payload(await call('complete',{session_uri:'opaque-session-uri-fixture'}),503);assert.equal(calls.filter(x=>x.endsWith('/complete_auth')).length,1);
 const beforeMixed=calls.length;
 await payload(await call('review',{target:subject},{invite:true}),403);
 await payload(await call('confirm',{target:subject,digest:'b'.repeat(64),confirmed:true},{invite:true}),403);
 assert.equal(calls.length,beforeMixed);
 await payload(await call('review',{target:'wrong'}),503);
 const review=await payload(await call('review',{target:subject}));assert.equal(review.target,subject);assert.equal(review.email_matched,false);
 await payload(await call('confirm',{target:subject,digest:'b'.repeat(64),confirmed:true}),503);
 const link=await payload(await call('confirm',{target:subject,digest:review.digest,confirmed:true}));assert.deepEqual(link,{state:'linked',platform:'tiktok',label:display,email_matched:false});
 const linked=await payload(await call('status'));assert.deepEqual(linked.providers.tiktok,{state:'linked',label:display,email_matched:false,upload_available:false});
 assert(!JSON.stringify(linked).includes(connection));assert(!JSON.stringify(linked).includes(subject));
 const privateCtx=await socialLinkContext(req('status'),env,'tiktok',{fetcher});assert.equal(privateCtx.link.connection,connection);assert.equal(privateCtx.identity.target,subject);assert.equal(await privateCtx.current(),true);
 await assert.rejects(socialLinkContext(req('status',undefined,{invite:true}),env,'tiktok',{fetcher}));
 proof=false;await assert.rejects(socialLinkContext(req('status'),env,'tiktok',{fetcher}));proof=true;
 raw.prepare('UPDATE portal_social_links SET label=? WHERE account_id=?').run('Changed label',account);await assert.rejects(privateCtx.current());raw.prepare('UPDATE portal_social_links SET label=? WHERE account_id=?').run(display,account);
 allowed=false;await assert.rejects(privateCtx.current());await payload(await call('status'),401);assert.equal(raw.prepare('SELECT COUNT(*) n FROM portal_social_links').get().n,1);
 console.log('PASS actual social link route: disabled gate, same-origin/current user, exact purpose, one callback, provider-confirmed selection, explicit consent, no raw data or publishing');
}finally{raw.close()}
