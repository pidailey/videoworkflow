import assert from 'node:assert/strict';
import {prepareSocialLink,validateSocialLink,socialConfirmationDigest,socialConfig,socialUserId,reserveSocialAttempt,recordSocialCallbackCompletion,commitSocialLink} from '../worker/social-account-link.js';
import {projectUploadWorkspace} from '../worker/upload-workspace.js';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
const raw=new DatabaseSync(':memory:');
raw.exec('PRAGMA foreign_keys=ON');
for(const file of readdirSync(new URL('../migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
const db={prepare(sql){const make=(params=[])=>({bind(...p){return make(p)},_run(){return {success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}},async run(){return this._run()}});return make()},async batch(stmts){raw.exec('BEGIN');try{const out=stmts.map(s=>s._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}};
const actor={id:'A'.repeat(22),owner_ref:'a'.repeat(64),revision:1,email:'person@example.test',status:'approved',access:'full'};
const sessionHash='a'.repeat(64),nonce='b'.repeat(64),now=10000,connection='ca_first';
const verifierUrl='https://workflow.example.test/api/social-link/callback';
const scope={platform:'instagram',project:'pr_test',config:'ac_test',verifierUrl,verifier:{source:'provider_project_readback',project:'pr_test',url:verifierUrl,mode:'composio_deferred_oauth',enabled:true,observedAt:now}};
function seed(a,sid){raw.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,'approved','full',?,?,?)").run(a.id,a.email,'drive-'+a.id,a.owner_ref,a.revision,now,now);raw.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sid,a.id,'generation',now+3600,now)}
const attempt=await prepareSocialLink(actor,sessionHash,scope,connection,nonce,now);
const account={id:connection,project_id:scope.project,user_id:socialUserId(actor.id),auth_config:{id:scope.config,is_disabled:false},toolkit:{slug:scope.platform},status:'ACTIVE',account_type:'PRIVATE',is_disabled:false};
const identity={platform:scope.platform,connection,subject:'123456789',target:'123456789',label:'Creator',source:'provider',authorized:true,email_unavailable:true,account_type:'CREATOR'};
const unverified={actor,sessionHash,scope,attempt,nonce,account,identity,now:now+1,consent:{confirmed:true,digest:await socialConfirmationDigest({actor,scope,attempt,identity,emailMatched:false})}};
await assert.rejects(validateSocialLink(unverified)); // Merely active is not proof of who completed OAuth.
for(const bad of [undefined,{...scope.verifier,enabled:false},{...scope.verifier,observedAt:now-300},{...scope.verifier,project:'pr_other'},{...scope.verifier,url:'https://evil.example.test/api/social-link/callback'},{...scope.verifier,source:'local_config'}])await assert.rejects(prepareSocialLink(actor,sessionHash,{...scope,verifier:bad},connection,nonce,now));
await assert.rejects(prepareSocialLink({...actor,email:null},sessionHash,scope,connection,nonce,now));
seed(actor,sessionHash);
const raced=await Promise.allSettled(Array.from({length:8},()=>reserveSocialAttempt(db,attempt,now)));
assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);
// Same authenticated session may have only one pending external link; the
// provider's verifier callback includes no toolkit/connection identifier.
const alternateScope={...scope,platform:'tiktok',config:'ac_tiktok'};
const alternate=await prepareSocialLink(actor,sessionHash,alternateScope,'ca_alternate','1'.repeat(64),now);
await assert.rejects(reserveSocialAttempt(db,alternate,now));
const completion={source:'composio_complete_auth',httpStatus:200,project:scope.project,userId:socialUserId(actor.id),response:{connected_account_id:connection,toolkit_slug:scope.platform},sessionUriHash:'e'.repeat(64)};
for(const bad of [{httpStatus:400},{source:'callback_query'},{project:'pr_other'},{userId:'user_other'},{response:{...completion.response,connected_account_id:'ca_other'}},{response:{...completion.response,toolkit_slug:'facebook'}},{sessionUriHash:'raw-session-uri'}])await assert.rejects(recordSocialCallbackCompletion(db,{...unverified,completion:{...completion,...bad}}));
assert.equal(raw.prepare('SELECT callback_receipt FROM portal_social_link_attempts').get().callback_receipt,null);
const callbacks=await Promise.allSettled(Array.from({length:8},()=>recordSocialCallbackCompletion(db,{...unverified,completion})));
assert.equal(callbacks.filter(r=>r.status==='fulfilled').length,1);
const verified=callbacks.find(r=>r.status==='fulfilled').value;
const consent={confirmed:true,digest:await socialConfirmationDigest({actor,scope,attempt:verified,identity,emailMatched:false})};
const input={...unverified,attempt:verified,consent};
assert.equal((await validateSocialLink(input)).email_matched,false);
for(const change of [
 {actor:{...actor,id:'B'.repeat(22)}},{actor:{...actor,owner_ref:'b'.repeat(64)}},{actor:{...actor,email:null}},{sessionHash:'c'.repeat(64)},{now:now+600},{nonce:'c'.repeat(64)},
 {attempt:{...verified,callback_receipt:'a'.repeat(64)}},{attempt:{...verified,callback_verified_at:now+2}},{attempt:{...verified,callback_session_hash:'4'.repeat(64)}},
 {account:{...account,id:'ca_other'}},{account:{...account,user_id:'pg-test'}},{account:{...account,status:'DROPPED'}},{account:{...account,is_disabled:undefined}},{account:{...account,is_disabled:true}},{account:{...account,account_type:'SHARED'}},{account:{...account,account_type:undefined}},{account:{...account,project_id:undefined}},
 {account:{...account,auth_config:{id:'ac_other',is_disabled:false}}},{account:{...account,auth_config:{id:scope.config,is_disabled:true}}},{account:{...account,auth_config:{id:scope.config}}},{identity:{...identity,target:'other'}},{identity:{...identity,label:'Other'}},{identity:{...identity,account_type:'PERSONAL'}},{identity:{...identity,subject:'999999'}},
 {identity:{...identity,email:'other@example.test',email_verified:true}},{identity:{...identity,email_unavailable:false}},{consent:{...consent,confirmed:false}},{consent:unverified.consent}
])await assert.rejects(validateSocialLink({...input,...change}));
const confirms=await Promise.allSettled(Array.from({length:8},()=>commitSocialLink(db,input)));
assert.equal(confirms.filter(r=>r.status==='fulfilled').length,1);
assert.equal(raw.prepare('SELECT count(*) n FROM portal_social_links').get().n,1);
assert.equal(raw.prepare('SELECT count(*) n FROM portal_social_link_attempts').get().n,0);
assert.equal(raw.prepare('SELECT callback_receipt,owner_ref,account_revision FROM portal_social_links').get().callback_receipt,verified.callback_receipt);
const actor2={...actor,id:'B'.repeat(22),owner_ref:'b'.repeat(64),email:'other@example.test'},sid2='c'.repeat(64),nonce2='d'.repeat(64),conn2='ca_second';
seed(actor2,sid2);
const attempt2=await prepareSocialLink(actor2,sid2,scope,conn2,nonce2,now),account2={...account,id:conn2,user_id:socialUserId(actor2.id)},identity2={...identity,connection:conn2};
await reserveSocialAttempt(db,attempt2,now);
const input2={...input,actor:actor2,sessionHash:sid2,nonce:nonce2,attempt:attempt2,account:account2,identity:identity2,completion:{...completion,userId:socialUserId(actor2.id),response:{...completion.response,connected_account_id:conn2},sessionUriHash:'f'.repeat(64)}};
const verify2=await recordSocialCallbackCompletion(db,input2);
const consent2={confirmed:true,digest:await socialConfirmationDigest({actor:actor2,scope,attempt:verify2,identity:identity2,emailMatched:false})};
await assert.rejects(commitSocialLink(db,{...input2,attempt:verify2,consent:consent2}));
raw.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(sid2);
assert.equal(raw.prepare('SELECT count(*) n FROM portal_social_link_attempts').get().n,0);
// Email-matching provider must have a fresh, independently completed attempt.
const youtube={...scope,platform:'youtube',config:'ac_youtube'},ytconn='ca_youtube',ynonce='2'.repeat(64),yat=await prepareSocialLink(actor,sessionHash,youtube,ytconn,ynonce,now),ya={...account,id:ytconn,auth_config:{id:youtube.config,is_disabled:false},toolkit:{slug:'youtube'}},yi={...identity,connection:ytconn,platform:'youtube',target:'UC'+'A'.repeat(22),email:actor.email.toUpperCase(),email_verified:true};
await reserveSocialAttempt(db,yat,now);
const ybase={...input,scope:youtube,nonce:ynonce,attempt:yat,account:ya,identity:yi,completion:{...completion,response:{connected_account_id:ytconn,toolkit_slug:'youtube'},sessionUriHash:'3'.repeat(64)}};
const yverified=await recordSocialCallbackCompletion(db,ybase);
const yc={confirmed:true,digest:await socialConfirmationDigest({actor,scope:youtube,attempt:yverified,identity:yi,emailMatched:true})};
const y={...ybase,attempt:yverified,consent:yc};
assert.equal((await validateSocialLink(y)).email_matched,true);
await assert.rejects(validateSocialLink({...y,identity:{...yi,email_verified:false}}));
await assert.rejects(validateSocialLink({...y,identity:{...yi,email:undefined}}));
// A local account identity change invalidates the durable attempt even if
// the caller kept its old trusted provider response and an unchanged revision.
raw.prepare('UPDATE portal_key_accounts SET email=? WHERE id=?').run('changed@example.test',actor.id);
assert.equal(raw.prepare('SELECT count(*) n FROM portal_social_link_attempts').get().n,0);
await assert.rejects(commitSocialLink(db,y));
const env={SOCIAL_ACCOUNT_LINK_ENABLED:'true',SOCIAL_CALLBACK_VERIFIER_ENABLED:'true',SOCIAL_CALLBACK_VERIFIER_URL:verifierUrl,WORKFLOW_ORIGIN:'https://workflow.example.test',SOCIAL_COMPOSIO_PROJECT_ID:'pr_test',SOCIAL_YOUTUBE_AUTH_CONFIG_ID:'ac_youtube',SOCIAL_COMPOSIO_API_KEY:'fake-key-'.repeat(4)};
assert.equal(socialConfig(env,'youtube').config,'ac_youtube');
for(const bad of [{SOCIAL_ACCOUNT_LINK_ENABLED:'false'},{SOCIAL_CALLBACK_VERIFIER_ENABLED:'false'},{SOCIAL_CALLBACK_VERIFIER_URL:'https://evil.example.test/api/social-link/callback'},{WORKFLOW_COMPOSIO_API_KEY:env.SOCIAL_COMPOSIO_API_KEY},{SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID:'ac_youtube'},{SOCIAL_TIKTOK_AUTH_CONFIG_ID:'ac_youtube'},{SOCIAL_TIKTOK_AUTH_CONFIG_ID:''}])assert.throws(()=>socialConfig({...env,...bad},'youtube'));
const candidate={run:'test-run',format:'short',revision:1,creation_instance:'a'.repeat(32),source_head:'b'.repeat(40),upload_step:'04-upload',state:'done',reason:'approved_review_pending_media',final_output_recorded:true,review_recorded:true,final_approval_recorded:true,review_verified:true,final_approved:true,media_available:true,preview_url:'https://example.test/secret',upload_available:true,secret:'never'};
const out=projectUploadWorkspace({available:true,candidates:[candidate],providers:{youtube:{status:'verified',account_label:'untrusted'}}});
assert.equal(out.candidates[0].preview_url,null);assert.equal(out.candidates[0].upload_available,false);assert.equal(out.candidates[0].media_available,false);assert(!JSON.stringify(out).includes('secret'));assert.equal(out.providers.youtube.status,'unavailable');
assert.throws(()=>projectUploadWorkspace({available:true,candidates:[candidate,candidate]}));
console.log('Social account: deferred verifier readback, one-time completion+confirmation under contention, exact owner/project/session, duplicate target, revocation and conservative upload projection passed.');
