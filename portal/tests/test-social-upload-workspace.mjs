// Real D1 transaction semantics and journal through HTTP review/confirm/status.
// Provider execution is a fixture; no account OAuth or actual media is sent.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createSocialUploadWorkspace} from '../worker/social-upload-workspace.js';
import {checkpointSocialPublication} from '../worker/social-upload-journal.js';
import {sessionHash,cookie} from '../worker/auth.js';
const raw=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
let interruptOptions=false;
const db={prepare(sql){const p=(params=[])=>({bind(...a){return p(a)},first:async()=>raw.prepare(sql).get(...params)??null,all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>{if(interruptOptions&&sql.startsWith('INSERT OR IGNORE INTO portal_social_upload_options'))throw Error('fixture lost options write');return {success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}},_run:()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return p()},async batch(stmts){raw.exec('BEGIN');try{const result=stmts.map(s=>s._run());raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}}};
const origin='https://workflow.example.test',project='pr_fixture',account='U'.repeat(22),email='u@example.test',owner_ref='a'.repeat(64),profile='googledrive_fixture',generation='g1',token=Buffer.alloc(32,71).toString('base64url');
const epoch=Math.floor(Date.now()/1000);let t=epoch,live=true,changed=false,dispatch=0,targetLabel='Verified channel',holdWriting=false,policyModes=['private'];
const actor={id:account,email,owner_ref,revision:1,status:'approved',access:'full',drive_profile:profile,key_created:generation};
const link={account_id:account,account_revision:1,owner_ref,platform:'youtube',project,config:'ac_fixture',connection:'ca_fixture',user_id:'pidailey-upload-'+account,subject:'google_subject',target:'UC'+'x'.repeat(22),callback_receipt:'b'.repeat(64)};
const env={WORKFLOW_DB:db,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'1'.repeat(64),WORKFLOW_COMPOSIO_PROJECT_ID:project,WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID:project,SERVER_DRIVE_COMPOSIO_PROJECT_ID:project,CONSOLE_SHARED:{workflowKeyGrant:async()=>live?{email,profile,keyCreated:generation,ownerRef:owner_ref,access:'full'}:null,nativeMediaPublicationScope:async()=>null},SOCIAL_ACCOUNT_LINK_ENABLED:'true',SOCIAL_CALLBACK_VERIFIER_ENABLED:'true',SOCIAL_MANAGED_OAUTH_READY:'true',SOCIAL_OAUTH_STATE_SECRET:'2'.repeat(64),SOCIAL_COMPOSIO_PROJECT_ID:project,SOCIAL_VERIFIER_READBACK:{readProjectVerifier:async()=>null},SOCIAL_UPLOAD_ENABLED:'true',NATIVE_FINAL_MEDIA_BROKER_ENABLED:'1',SERVER_DRIVE_SOCIAL_MEDIA_READ_ENABLED:'1',SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED:'1',NATIVE_FINAL_MEDIA_JOURNAL:{resolveNativeMediaJournal:async()=>null},SOCIAL_UPLOAD_POLICY_VERIFIER:{readPublicationPolicy:async()=>null}};
const sid=sessionHash(env,token);
raw.prepare("INSERT INTO portal_key_accounts VALUES(?,?,?,?, 'approved','full',1,?,?)").run(account,email,profile,owner_ref,epoch,epoch);
raw.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sid,account,generation,epoch+7200,epoch);
raw.prepare('INSERT INTO portal_social_links(account_id,account_revision,owner_ref,platform,project,config,connection,user_id,subject,target,label,email_matched,callback_verified_at,link_attempt_hash,callback_receipt,linked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(account,1,owner_ref,link.platform,project,link.config,link.connection,link.user_id,link.subject,link.target,'Verified channel',1,epoch,'c'.repeat(64),link.callback_receipt,epoch);
const input={platform:'youtube',run:'run-fixture',creation_instance:'d'.repeat(32),expected_head:'e'.repeat(40),expected_revision:21,mode:'private',disclosures:{made_for_kids:false,altered_synthetic:true}};
const source=s=>({source:{account_id:account,account_revision:1,owner_ref,run:s.run,creation_instance:s.creation_instance,source_head:s.expected_head,source_revision:s.expected_revision,final_review_sha256:'1'.repeat(64),approval_scope_sha256:'2'.repeat(64),storage_identity:'3'.repeat(64),artifact_id:'4'.repeat(64),file_id:'file_fixture',artifact_generation:'generation_fixture',artifact_sha256:changed?'6'.repeat(64):'5'.repeat(64),artifact_size:1024,mime_type:'video/mp4',metadata_sha256:'7'.repeat(64)},metadata:{title:'Video',description:'Reviewed description',tags:['test'],summary:'Summary'},filename:'final.mp4',md5:'8'.repeat(32),duration_ms:40000,proof:'journal_and_review_verified',physical_verified:false});
const contextFactory=async(req,ev,p)=>{assert.equal(ev,env);assert.equal(p,'youtube');assert(req.headers.get('cookie')===cookie(token).split(';')[0]);return {actor,sid,db,link,identity:{label:targetLabel},current:async()=>{if(!live)throw Error('revoked');return true}}};
const sourceFactory=async(ev,s,auth)=>{assert.equal(ev,env);assert.deepEqual(s,{run:s.run,creation_instance:input.creation_instance,expected_head:input.expected_head,expected_revision:input.expected_revision});assert.deepEqual(auth,{id:account,revision:1,sessionHash:sid});return source(s)};
const policyFactory=async()=>({modes:[...policyModes],category_id:'22',category_label:'People & Blogs'});
const adapter=async({x,job,lease,leaseMode})=>{
 dispatch++;assert.equal(leaseMode,'work');assert.equal(x.options.disclosures.altered_synthetic,true);assert.equal(x.m.value.privacyStatus,'private');
 const writing=await checkpointSocialPublication(db,{...lease,now:t,patch:{phase:'writing',release:false}});if(holdWriting)return;
 await checkpointSocialPublication(db,{...lease,now:t,expectedVersion:writing.version,patch:{phase:'submitted',release:true,provider_media_id:'abcdefghijk',offset:job.artifact_size}});
};
const ws=createSocialUploadWorkspace({clock:()=>t*1000,fetcher:async()=>{throw Error('No provider calls')},contextFactory,sourceFactory,policyFactory,readMedia:async(e,s,a,r,{expectedSource})=>({bytes:new Uint8Array(expectedSource.artifact_size),start:0,end:expectedSource.artifact_size-1,size:expectedSource.artifact_size,mime:'video/mp4',sourcePin:{...expectedSource}}),adapter});
const request=(path,b,opts={})=>new Request(origin+'/api/social-upload/'+path,{method:'POST',headers:{origin:opts.cross?'https://evil.test':origin,cookie:cookie(token).split(';')[0],'content-type':'application/json'},body:JSON.stringify(b)});
async function call(path,b,expected=200,opts){const r=await ws(request(path,b,opts),env),j=await r.json();assert.equal(r.status,expected,JSON.stringify(j));return j}
try{
 env.SOCIAL_UPLOAD_ENABLED='false';await call('review',input,503);env.SOCIAL_UPLOAD_ENABLED='true';
 await call('review',input,403,{cross:true});await call('review',{...input,disclosures:{made_for_kids:false}},400);
 const review=(await call('review',input)).review;assert.deepEqual(review.disclosures,input.disclosures);assert.equal(review.category_label,'People & Blogs');assert.equal(dispatch,0);
 await call('confirm',{...input,digest:'9'.repeat(64),confirmed:true},409);
 const altered={...input,disclosures:{made_for_kids:true,altered_synthetic:true}};await call('confirm',{...altered,digest:review.digest,confirmed:true},409);assert.equal(dispatch,0);
 changed=true;await call('confirm',{...input,digest:review.digest,confirmed:true},409);changed=false;
 targetLabel='Changed channel';await call('confirm',{...input,digest:review.digest,confirmed:true},409);targetLabel='Verified channel';
 policyModes=[];await call('confirm',{...input,digest:review.digest,confirmed:true},403);policyModes=['private'];
 t+=601;await call('confirm',{...input,digest:review.digest,confirmed:true},409);assert.equal(dispatch,0);
 const fresh=(await call('review',input)).review;
 const j=await call('confirm',{...input,digest:fresh.digest,confirmed:true});assert.equal(j.phase,'submitted');assert.equal(j.size,1024);assert.equal(dispatch,1);assert(!JSON.stringify(j).includes(link.connection));
 await call('confirm',{...input,digest:fresh.digest,confirmed:true},409);assert.equal(dispatch,1);
 const newer=(await call('review',input)).review;const duplicate=await call('confirm',{...input,digest:newer.digest,confirmed:true});assert.equal(duplicate.job_id,j.job_id);assert.equal(dispatch,1);
 const status=await call('status',{job_id:j.job_id});assert.equal(status.phase,'submitted');
 await call('continue',{job_id:j.job_id},409);assert.equal(dispatch,1);
 // Crash between reservation and immutable options. A later fresh exact
 // review repairs that receipt without starting a second operation.
 const orphan={...input,run:'orphan-options'};
 const orphanReview=(await call('review',orphan)).review;
 interruptOptions=true;await call('confirm',{...orphan,digest:orphanReview.digest,confirmed:true},503);interruptOptions=false;
 assert.equal(dispatch,1);const orphanJob=raw.prepare("SELECT job_id FROM portal_social_upload_jobs WHERE run=?").get(orphan.run).job_id;
 const repairedReview=(await call('review',orphan)).review;
 const repaired=await call('confirm',{...orphan,digest:repairedReview.digest,confirmed:true});assert.equal(repaired.phase,'reserved');assert.equal(repaired.job_id,orphanJob);assert.equal(dispatch,1);
 assert.equal((await call('continue',{job_id:orphanJob})).phase,'submitted');assert.equal(dispatch,2);
 // Expired writing lease with no provider receipt becomes uncertain, never
 // another work lease. Actual ambiguous provider completion is not inferred.
 const crash={...input,run:'crash-write'};
 const crashReview=(await call('review',crash)).review;
 holdWriting=true;const writing=await call('confirm',{...crash,digest:crashReview.digest,confirmed:true});holdWriting=false;
 assert.equal(writing.phase,'writing');assert.equal(dispatch,3);
 await call('continue',{job_id:writing.job_id},409);
 t+=121;const uncertain=await call('continue',{job_id:writing.job_id});assert.equal(uncertain.phase,'uncertain');assert.equal(uncertain.attention,true);assert.equal(dispatch,3);
 // Live session predicate prevents stale review inserts even if the mocked
 // context retains an old in-memory actor after an independent logout.
 raw.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(sid);
 await call('review',{...input,run:'stale-session'},503);
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM portal_social_upload_reviews WHERE session_hash=?").get(sid).n,0);
 live=false;await call('status',{job_id:j.job_id},401);
 console.log('PASS social upload HTTP controller: exact digest/expiry/disclosures/source, scoped consent and durable dedupe, terminal receipt, no replay or external calls');
}finally{raw.close()}
