import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import fs from 'node:fs';
import {HOOK_URL,EVENT,projectActivation,receiveDriveActivation,drainDriveWake,pruneDriveWakes,connectionDigest} from '../worker/composio-drive-webhook.js';import {bootstrapDriveHook} from '../worker/composio-drive-bootstrap.js';import {sealedHookStorage} from '../worker/drive-hook-seal.js';
const makeDb=file=>{const raw=new DatabaseSync(':memory:');raw.exec(fs.readFileSync(new URL(file,import.meta.url),'utf8'));const db={prepare(sql){const p=(args=[])=>({bind(...v){return p(v)},first:async()=>raw.prepare(sql).get(...args)??null,run:async()=>({meta:raw.prepare(sql).run(...args)})});return p()}};return {raw,db}};
const portal=makeDb('../migrations/0018_drive_activation_webhook.sql');const config={projectId:'pr_test',authConfig:'ac_test',userId:'fixture-user',secret:'signed-test-secret-abcdef123456789'};let clock=Date.now(),n=0;
const event=()=>({id:'msg_fixture_'+(++n),timestamp:new Date(clock).toISOString(),type:EVENT,metadata:{project_id:config.projectId},data:{id:'ca_fixture',toolkit:{slug:'googledrive'},auth_config:{id:config.authConfig,is_disabled:false},status:'ACTIVE',is_disabled:false,state:{val:{token:'DO_NOT_RETAIN_FIXTURE_TOKEN'}},data:{headers:{authorization:'DO_NOT_RETAIN_FIXTURE_HEADER'}},params:{key:'DO_NOT_RETAIN_FIXTURE_KEY'}}});
async function req(e,{stamp=Math.floor(clock/1000),secret=config.secret,id=e.id,version='V3',mutate=false,url=HOOK_URL}={}){const body=JSON.stringify(e),prefix=id+'.'+stamp+'.',key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']),sig=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(prefix+body)))));return new Request(url,{method:'POST',headers:{'content-type':'application/json','webhook-id':id,'webhook-timestamp':String(stamp),'webhook-signature':'v1,'+sig,'x-composio-webhook-version':version},body:mutate?body+' ':body})}
const e=event(),a=await projectActivation(await req(e),config,clock);assert.equal(a.status,202);assert.equal(a.target,await connectionDigest(e.data.id));assert(!JSON.stringify(a).includes(e.data.id));assert.equal((await projectActivation(await req(e,{mutate:true}),config,clock)).status,403);assert.equal((await projectActivation(await req(e,{stamp:Math.floor(clock/1000)-301}),config,clock)).status,403);assert.equal((await projectActivation(await req(e,{secret:'invalid-fixture-secret'}),config,clock)).status,403);assert.equal((await projectActivation(await req(e,{id:'msg_other'}),config,clock)).status,403);assert.equal((await projectActivation(await req(e,{version:'V2'}),config,clock)).status,403);for(const change of [{...e,type:'composio.connected_account.expired'},{...e,data:{...e.data,user_id:'wrong'}},{...e,data:{...e.data,account_type:'SHARED'}},{...e,data:{...e.data,auth_config:{id:'ac_other',is_disabled:false}}},{...e,data:{...e.data,toolkit:{slug:'gmail'}}},{...e,data:{...e.data,status:'INACTIVE'}},{...e,data:{...e.data,is_disabled:true}}])assert.equal((await projectActivation(await req(change),config,clock)).status,204);assert.equal((await projectActivation(await req({...e,metadata:{project_id:'pr_wrong'}}),config,clock)).status,403);assert.equal((await projectActivation(await req({...e,data:{...e.data,data:{large:'a'.repeat(262145)}}}),config,clock)).status,413);
let kicks=0,waiters=[];const ctx={waitUntil:p=>waiters.push(p)};for(let i=0;i<2;i++)assert.equal((await receiveDriveActivation(await req(e),{WORKFLOW_DB:portal.db},ctx,{config,bindingHash:'a'.repeat(64),kick:()=>kicks++,clock:()=>clock})).status,204);await Promise.all(waiters);assert.equal(kicks,2,'due duplicate can recover a missed waitUntil; only queue lease authorizes work');const r=portal.raw.prepare('SELECT * FROM workflow_drive_wakes').all();assert.equal(r.length,1);assert(!JSON.stringify(r).includes('DO_NOT_RETAIN'));assert(!JSON.stringify(r).includes(e.data.id));let calls=0;assert.equal((await drainDriveWake(portal.db,async target=>{calls++;assert.equal(target,a.target);return false},()=>clock,null,'a'.repeat(64))).status,'pending');assert.equal((await drainDriveWake(portal.db,async()=>{calls++;return true},()=>clock,null,'a'.repeat(64))).status,'idle');clock+=121000;assert.equal((await receiveDriveActivation(await req(e),{WORKFLOW_DB:portal.db},ctx,{config,bindingHash:'a'.repeat(64),kick:()=>kicks++,clock:()=>clock})).status,204);await Promise.all(waiters);assert.equal(kicks,3);assert.equal((await drainDriveWake(portal.db,async()=>{calls++;return true},()=>clock,null,'a'.repeat(64))).status,'done');assert.equal(calls,2);assert.equal((await receiveDriveActivation(await req(e),{WORKFLOW_DB:portal.db},ctx,{config,bindingHash:'a'.repeat(64),kick:()=>kicks++,clock:()=>clock})).status,204);await Promise.all(waiters);assert.equal(kicks,3,'done receipt does not wake');assert.equal((await drainDriveWake(portal.db,async()=>{calls++;return true},()=>clock,null,'a'.repeat(64))).status,'idle');clock+=86401000;await pruneDriveWakes(portal.db,()=>clock);assert.equal(portal.raw.prepare('SELECT COUNT(*) n FROM workflow_drive_wakes').get().n,0);
const sealed=sealedHookStorage(portal.db,'fixture-auth-secret-abcdefghijklmnopqrstuvwxyz',config);assert.equal(await sealed.load(),null);await sealed.persistSecret(config.secret);assert.equal(await sealed.load(),config.secret);assert(!JSON.stringify(portal.raw.prepare('SELECT * FROM workflow_drive_hook_secret').get()).includes(config.secret));await sealed.persistSecret(config.secret);await assert.rejects(sealed.persistSecret('new-fixture-secret-1234567'));await assert.rejects(sealedHookStorage(portal.db,'fixture-auth-secret-abcdefghijklmnopqrstuvwxyz',{...config,authConfig:'ac_wrong'}).load());const old=portal.raw.prepare('SELECT ciphertext FROM workflow_drive_hook_secret').get().ciphertext;portal.raw.prepare('UPDATE workflow_drive_hook_secret SET ciphertext=?').run((old[0]==='A'?'B':'A')+old.slice(1));await assert.rejects(sealed.load());portal.raw.prepare('UPDATE workflow_drive_hook_secret SET ciphertext=?').run(old);
let subscriptions=[],writes=0,saves=0,createClaim=false;const sub={id:'5b307f15-135a-4933-b650-beb46315b859',webhook_url:HOOK_URL,version:'V3',enabled_events:[EVENT],secret:config.secret};const respond=(body,status=200)=>Response.json(body,{status});const fetcher=async(url,o)=>{assert(url.startsWith('https://backend.composio.dev/api/v3.1/webhook_subscriptions'));if(url.endsWith('/event_types'))return respond({items:[{event_type:EVENT,supported_versions:['V3']}]});if(o.method==='POST'){writes++;assert.deepEqual(JSON.parse(o.body),{webhook_url:HOOK_URL,enabled_events:[EVENT],version:'V3'});subscriptions=[sub];return respond(sub,201)}return respond({items:subscriptions,total_items:subscriptions.length,next_cursor:null})};const opts={apiKey:'fake-project-key-abcdef123456',isSetupAuthorized:async()=>true,persistSecret:async s=>{assert.equal(s,config.secret);saves++},withSetupLease:async f=>f(),claimCreateIntent:async()=>{if(createClaim)return false;createClaim=true;return true},fetcher};assert.equal((await bootstrapDriveHook({...opts,isSetupAuthorized:async()=>false})).status,'blocked');subscriptions=[{...sub,webhook_url:'https://otherwise.invalid'}];assert.equal((await bootstrapDriveHook(opts)).status,'conflict');assert.equal(writes,0);subscriptions=[];assert.deepEqual(await bootstrapDriveHook(opts),{status:'ready',created:true});assert.deepEqual(await bootstrapDriveHook(opts),{status:'ready',created:false});assert.equal(writes,1);assert.equal(saves,2);subscriptions=[];createClaim=false;const uncertain=await bootstrapDriveHook({...opts,fetcher:async(u,o)=>{if(o.method==='POST'){writes++;subscriptions=[sub];throw Error('lost acknowledgement')}return fetcher(u,o)}});assert.equal(uncertain.status,'uncertain');assert.deepEqual(await bootstrapDriveHook(opts),{status:'ready',created:false});assert.equal(writes,2);subscriptions=[];assert.equal((await bootstrapDriveHook(opts)).status,'uncertain');assert.equal(writes,2);console.log('PASS signed raw HMAC, event/time/project/config scope, sensitive projection, durable dedup/retry/TTL/lease, sealed secret tamper/config rejection and no-overwrite bootstrap/recovery. Synthetic only.');

// Runtime orchestration must distinguish exact setup readiness and a real signed activation.
import {bootstrapDriveHook as setupRuntime,driveHookStatus,handleDriveHook,runDriveWake} from '../worker/drive-hook-runtime.js';
const runtime=makeDb('../migrations/0018_drive_activation_webhook.sql');
const env={WORKFLOW_DB:runtime.db,WORKFLOW_AUTH_SECRET:'ab'.repeat(32),WORKFLOW_DRIVE_COMPOSIO_API_KEY:'fixture-private-drive-project-key',WORKFLOW_DRIVE_COMPOSIO_USER_ID:config.userId,WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID:config.authConfig};
let privateCalls=0,postAttempts=0,remote=[];
const remoteFixture=async(url,o)=>{privateCalls++;assert.equal(o.headers['x-api-key'],env.WORKFLOW_DRIVE_COMPOSIO_API_KEY);if(url.endsWith('/event_types'))return respond({items:[{event_type:EVENT,supported_versions:['V3']}]});if(o.method==='POST'){postAttempts++;assert.equal(runtime.raw.prepare('SELECT create_attempted FROM workflow_drive_hook_setup').get().create_attempted,1);remote=[sub];return respond(sub,201)}return respond({items:remote,total_items:remote.length,next_cursor:null})};
assert.equal((await setupRuntime(env,remoteFixture,async scope=>scope.projectId===config.projectId&&scope.authConfig===config.authConfig&&scope.userId===config.userId)).status,'blocked');assert.equal(privateCalls,0);
runtime.raw.prepare("UPDATE workflow_drive_hook_setup SET project_id=?,auth_config_id=?,provider_user_id=?,state='pending'").run(config.projectId,config.authConfig,config.userId);
assert.equal((await driveHookStatus(env)).bootstrapPending,true);
assert.equal((await setupRuntime({...env,WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID:'pr_wrong'},remoteFixture,async()=>true)).status,'blocked');assert.equal((await setupRuntime({...env,WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID:'ac_wrong'},remoteFixture,async()=>true)).status,'blocked');assert.equal(privateCalls,0);
assert.equal((await setupRuntime(env,remoteFixture,async scope=>scope.projectId===config.projectId&&scope.authConfig===config.authConfig&&scope.userId===config.userId)).status,'ready');assert.equal(postAttempts,1);
let ready=await driveHookStatus(env);assert.equal(ready.ready,true);assert.equal(ready.verified,false);assert.equal(ready.bootstrapPending,false);assert.equal(ready.due,false);
assert.equal((await setupRuntime(env,remoteFixture,async scope=>scope.projectId===config.projectId&&scope.authConfig===config.authConfig&&scope.userId===config.userId)).status,'ready');assert.equal(postAttempts,1);
assert.equal((await driveHookStatus({...env,WORKFLOW_DRIVE_COMPOSIO_API_KEY:'different-fixture-private-key'})).ready,false);
assert(!JSON.stringify(runtime.raw.prepare('SELECT * FROM workflow_drive_hook_secret').get()).includes(config.secret));
clock=Date.now();const signed=event();let rpcCalls=0,releaseRpc;env.CONSOLE_SHARED={reconcileDriveActivation:async target=>{rpcCalls++;assert.equal(target,await connectionDigest(signed.data.id));return await new Promise(resolve=>releaseRpc=resolve)}};
const promises=[],runtimeCtx={waitUntil:p=>promises.push(p)};
assert.equal((await handleDriveHook(await req(signed,{secret:'wrong-secret-abcdef123456'}),env,runtimeCtx)).status,403);
assert.equal((await driveHookStatus(env)).verified,false);assert.equal(rpcCalls,0);
assert.equal((await handleDriveHook(await req(signed),env,runtimeCtx)).status,204);
assert.equal((await driveHookStatus(env)).verified,true);
while(!releaseRpc)await new Promise(r=>setTimeout(r,1));assert.equal(rpcCalls,1);
assert.equal((await handleDriveHook(await req(signed),env,runtimeCtx)).status,204);
assert.equal((await handleDriveHook(await req({...signed,data:{...signed.data,id:'ca_conflict'}}),env,runtimeCtx)).status,503);
assert.equal((await runDriveWake(env)).status,'idle');
releaseRpc(true);await Promise.all(promises);assert.equal(rpcCalls,1);
const wakes=runtime.raw.prepare('SELECT * FROM workflow_drive_wakes').all();assert.equal(wakes.length,1);assert.equal(wakes[0].status,'done');assert(!JSON.stringify(wakes).includes('DO_NOT_RETAIN'));assert(!JSON.stringify(wakes).includes(signed.data.id));
// One durable create attempt survives a lost acknowledgement even when
// provider listing remains empty. Never create a second subscription.
const ambiguous=makeDb('../migrations/0018_drive_activation_webhook.sql'),ambEnv={...env,WORKFLOW_DB:ambiguous.db};
ambiguous.raw.prepare("UPDATE workflow_drive_hook_setup SET project_id=?,auth_config_id=?,provider_user_id=?,state='pending'").run(config.projectId,config.authConfig,config.userId);
let ambiguousPosts=0;
const ambiguousFetcher=async(url,o)=>{if(url.endsWith('/event_types'))return respond({items:[{event_type:EVENT,supported_versions:['V3']}]});if(o.method==='POST'){ambiguousPosts++;throw Error('simulated network cut before acknowledgement')}return respond({items:[],total_items:0,next_cursor:null})};
assert.equal((await setupRuntime(ambEnv,ambiguousFetcher,async()=>true)).status,'uncertain');
ambiguous.raw.prepare('UPDATE workflow_drive_hook_setup SET next_attempt=0').run();
assert.equal((await setupRuntime(ambEnv,ambiguousFetcher,async()=>true)).status,'uncertain');assert.equal(ambiguousPosts,1);
assert.equal(ambiguous.raw.prepare('SELECT create_attempted FROM workflow_drive_hook_setup').get().create_attempted,1);
ambiguous.raw.prepare('UPDATE workflow_drive_hook_setup SET next_attempt=0').run();
const recovered=async(url,o)=>{assert.equal(o.method,'GET');return respond({items:[sub],total_items:1,next_cursor:null})};
assert.equal((await setupRuntime(ambEnv,recovered,async()=>true)).status,'ready');assert.equal((await driveHookStatus(ambEnv)).verified,false);assert.equal(ambiguousPosts,1);
// Existing unrelated subscription is never overwritten or reconfigured.
const conflict=makeDb('../migrations/0018_drive_activation_webhook.sql'),confEnv={...env,WORKFLOW_DB:conflict.db};conflict.raw.prepare("UPDATE workflow_drive_hook_setup SET project_id=?,auth_config_id=?,provider_user_id=?,state='pending'").run(config.projectId,config.authConfig,config.userId);
let conflictCalls=0;
assert.equal((await setupRuntime(confEnv,async(url,o)=>{conflictCalls++;assert.equal(o.method,'GET');return respond({items:[{...sub,webhook_url:'https://unrelated.invalid'}],total_items:1,next_cursor:null})},async()=>true)).status,'conflict');assert.equal(conflictCalls,1);assert.equal((await driveHookStatus(confEnv)).ready,false);assert.equal((await driveHookStatus(confEnv)).bootstrapPending,false);
console.log('PASS private runtime exact scope/owner arm, one-time setup, signed durable activation before acknowledgement, hash-only RPC and dedup, ambiguous no-repost recovery, conflict no-overwrite.');

// Combined private Console/Portal D1 schemas. Tests the actual leased RPC
// path, not a provider body or an anonymous/browser action.
import {WorkflowSharedRuns} from '../../console/worker/workflow-portal.js';
import {runDriveEnrollmentSchedule,withDriveSyncLease,recoverWorkflowEmailGrant,reconcileWorkflowEnrollmentBackfill,runDriveEnrollmentBackfill} from '../../console/worker/workflow-drive-enrollments.js';
function allMigrations(path){
 const raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON');const folder=new URL(path,import.meta.url);
 for(const file of fs.readdirSync(folder).filter(x=>x.endsWith('.sql')).sort())raw.exec(fs.readFileSync(new URL(file,folder),'utf8'));
 const db={prepare(sql){const make=(args=[])=>({bind(...a){return make(a)},first:async()=>raw.prepare(sql).get(...args)??null,all:async()=>({results:raw.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}),_run:()=>({meta:{changes:Number(raw.prepare(sql).run(...args).changes)}})});return make()},async batch(stmts){raw.exec('BEGIN');try{const out=stmts.map(s=>s._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}};
 return {raw,db};
}
const consoleFixture=allMigrations('../../console/migrations/'),portalFixture=allMigrations('../migrations/'),cd=consoleFixture.raw,pd=portalFixture.raw;
const scopedEmail='new-user@example.test',scopedProfile='googledrive_exact_target_fixture',targetDigest=await connectionDigest('ca_exact_target_fixture'),bindingHash='b'.repeat(64);
const now=()=>Math.floor(Date.now()/1000),full=()=>({configured:true,authConfig:config.authConfig,identities:[{profile:scopedProfile,email:scopedEmail}]});
let schedulerStatus={ready:true,verified:false,bootstrapPending:false,due:false,state:'ready',established:true},scanCalls=0,bootstrapCalls=0,drainCalls=0,targetCalls=0,provisionCalls=0,targetRoster=full(),holdTarget=null,allowProvision=false;
const consoleEnv={DB:consoleFixture.db,WORKFLOW_DB:portalFixture.db,WORKFLOW_OWNER_EMAIL:'owner@example.test',WORKFLOW_DRIVE_PROVIDER:{
 driveHookStatus:async()=>schedulerStatus,
 bootstrapDriveHook:async()=>{bootstrapCalls++;schedulerStatus={...schedulerStatus,ready:true,bootstrapPending:false,state:'ready',established:true}},
 drainDriveWake:async()=>{drainCalls++},
 discoverDriveIdentities:async()=>{scanCalls++;return {configured:true,authConfig:config.authConfig,identities:[]}},
 discoverDriveHookTarget:async digest=>{targetCalls++;assert.equal(digest,targetDigest);if(holdTarget)await holdTarget;return targetRoster},
 keyMetadata:async rows=>{assert.deepEqual(rows,[{profile:scopedProfile,email:scopedEmail,folder_id:'fixture-root',key_file_id:'fixture-file'}]);return [{profile:scopedProfile,size:44,sha:'e'.repeat(64)}]},
 provisionDriveEnrollment:async id=>{provisionCalls++;if(!allowProvision)return null;const e=pd.prepare('SELECT * FROM portal_drive_enrollments WHERE id=?').get(id);assert.equal(e.email,scopedEmail);return {enrollmentId:id,revision:e.revision,email:scopedEmail,providerProfile:scopedProfile,authConfig:config.authConfig,folder_id:'fixture-root',key_file_id:'fixture-file',key_created:'fixture-generation',verifier:'c'.repeat(64),scheme:'sha256-token-v2'}}
 }};
const hh=Date.parse('2026-12-29T12:30:00Z'),off=Date.parse('2026-12-29T12:32:00Z');
await runDriveEnrollmentSchedule(consoleEnv,hh);assert.equal(scanCalls,0,'no periodic roster scan even before verified activation');
await runDriveEnrollmentSchedule(consoleEnv,off);assert.equal(scanCalls,0);
schedulerStatus={...schedulerStatus,due:true,verified:true};await runDriveEnrollmentSchedule(consoleEnv,off);assert.equal(drainCalls,1);assert.equal(scanCalls,0);
assert.equal((await runDriveEnrollmentSchedule(consoleEnv,hh)).status,'event_driven');assert.equal(scanCalls,0,'verified activation preserves event-only enrollment');
schedulerStatus={ready:false,verified:false,bootstrapPending:true,due:false,state:'pending',established:false};await runDriveEnrollmentSchedule(consoleEnv,hh);assert.equal(bootstrapCalls,1);assert.equal(scanCalls,0,'authorized bootstrap does not discover members');
schedulerStatus={ready:false,verified:false,bootstrapPending:false,due:false,state:'disabled',established:false};await runDriveEnrollmentSchedule(consoleEnv,hh);assert.equal(scanCalls,0);
await runDriveEnrollmentSchedule(consoleEnv,off);assert.equal(scanCalls,0);
for(const state of ['unavailable','unconfigured','ready','unknown']){schedulerStatus={ready:false,verified:false,bootstrapPending:false,due:false,state,established:state==='unavailable'?null:true};await runDriveEnrollmentSchedule(consoleEnv,hh);assert.equal(scanCalls,0,'unexpected enrollment scan during '+state)}
schedulerStatus=null;await runDriveEnrollmentSchedule(consoleEnv,hh);assert.equal(scanCalls,0);
// Simulate the real missed-first-event failure: a dedicated identity exists,
// but no signed receipt was delivered. Explicit login recovery uses the same exact
// provider roster, immutable authorization, private provisioning and role path.
const missedConsole=allMigrations('../../console/migrations/'),missedPortal=allMigrations('../migrations/');
const missedStatus={ready:true,verified:false,bootstrapPending:false,due:false,state:'ready',established:true};
let missedScans=0,missedProvisions=0;
const missedEnv={DB:missedConsole.db,WORKFLOW_DB:missedPortal.db,WORKFLOW_OWNER_EMAIL:'owner@example.test',WORKFLOW_DRIVE_PROVIDER:{
 driveHookStatus:async()=>missedStatus,
 discoverDriveIdentities:async()=>{missedScans++;return full()},
 provisionDriveEnrollment:async id=>{missedProvisions++;const e=missedPortal.raw.prepare('SELECT * FROM portal_drive_enrollments WHERE id=?').get(id);assert.equal(e.email,scopedEmail);return {enrollmentId:id,revision:e.revision,email:scopedEmail,providerProfile:scopedProfile,authConfig:config.authConfig,folder_id:'fixture-root',key_file_id:'fixture-file',key_created:'fixture-generation',verifier:'c'.repeat(64),scheme:'sha256-token-v2'}}
}};
const recoveryAt=Math.floor(Date.now()/1800000)*1800000;
assert.equal(missedPortal.raw.prepare('SELECT COUNT(*) n FROM workflow_drive_wakes').get().n,0);
await runDriveEnrollmentSchedule(missedEnv,recoveryAt);
assert.equal(missedScans,0);assert.equal(missedProvisions,0);
assert.equal(await recoverWorkflowEmailGrant(missedEnv,'unknown@example.test'),null);assert.equal(missedScans,1);assert.equal(missedProvisions,0);
const grants=await Promise.all(Array.from({length:8},()=>recoverWorkflowEmailGrant(missedEnv,scopedEmail)));
assert(grants.some(g=>g?.email===scopedEmail),'explicit exact login recovery must produce current registered grant');
assert.equal(missedScans,2);assert.equal(missedProvisions,1);
const recoveredEnrollment=missedPortal.raw.prepare('SELECT email,access,key_ready_at FROM portal_drive_enrollments WHERE email=?').get(scopedEmail);
assert.equal(recoveredEnrollment.email,scopedEmail);assert.equal(recoveredEnrollment.access,'full');assert(recoveredEnrollment.key_ready_at);
assert.equal(missedConsole.raw.prepare('SELECT COUNT(*) n FROM drive_access_keys WHERE email=?').get(scopedEmail).n,1);
assert.equal((await recoverWorkflowEmailGrant(missedEnv,scopedEmail))?.email,scopedEmail);assert.equal(missedProvisions,1,'idempotent recovery must not recreate the key');
assert.equal(await recoverWorkflowEmailGrant(missedEnv,'owner@example.test'),null);
assert.equal((await reconcileWorkflowEnrollmentBackfill(missedEnv,{id:'A'.repeat(22),revision:1,sessionHash:'a'.repeat(64)},true)).status,'blocked');
assert.equal(missedScans,2,'unauthorized owner backfill cannot scan');
missedStatus.verified=true;await runDriveEnrollmentSchedule(missedEnv,recoveryAt);assert.equal(missedScans,2,'no periodic fallback after verified subscription');
assert.equal(missedPortal.raw.prepare('SELECT COUNT(*) n FROM workflow_drive_wakes').get().n,0,'reconciliation must not forge signed activation receipts');
// Explicit durable backfill for already connected identities after the exact
// rearmed hook. It is not an ACTIVE receipt and never runs without intent.
const backC=allMigrations('../../console/migrations/'),backP=allMigrations('../migrations/');
const backIdentities=[{email:'a-backfill@example.test',profile:'googledrive_back_a'},{email:'b-backfill@example.test',profile:'googledrive_back_b'}];
let backReads=0,backProvisions=0;
const backStatus={ready:true,verified:false,bootstrapPending:false,due:false,state:'ready',established:true};
const backEnv={DB:backC.db,WORKFLOW_DB:backP.db,WORKFLOW_OWNER_EMAIL:'owner@example.test',WORKFLOW_DRIVE_PROVIDER:{
 driveHookStatus:async()=>backStatus,
 discoverDriveIdentities:async()=>{backReads++;return {configured:true,authConfig:config.authConfig,identities:backIdentities}},
 provisionDriveEnrollment:async id=>{backProvisions++;const r=backP.raw.prepare('SELECT * FROM portal_drive_enrollments WHERE id=?').get(id);return {enrollmentId:id,revision:r.revision,email:r.email,providerProfile:r.provider_profile,authConfig:config.authConfig,folder_id:'root-'+r.provider_profile,key_file_id:'file-'+r.provider_profile,key_created:'fixture-generation',verifier:'c'.repeat(64),scheme:'sha256-token-v2'}}
}};
backP.raw.prepare("UPDATE workflow_drive_hook_setup SET project_id=?,auth_config_id=?,provider_user_id=?,state='ready'").run(config.projectId,config.authConfig,config.userId);
backP.raw.prepare("INSERT INTO workflow_drive_hook_secret(id,binding_hash,iv,ciphertext) VALUES(1,?,?,?)").run(bindingHash,'x'.repeat(16),'x'.repeat(40));
await runDriveEnrollmentSchedule(backEnv,recoveryAt);assert.equal(backReads,0);
function armBack(id,project=config.projectId){const t=now();backC.raw.prepare('INSERT INTO workflow_drive_enrollment_backfill(id,project_id,auth_config_id,provider_user_id,created,expires,next_attempt) VALUES(?,?,?,?,?,?,?)').run(id,project,config.authConfig,config.userId,t,t+86400,t)}
armBack('c'.repeat(64),'pr_wrong');assert.equal((await runDriveEnrollmentBackfill(backEnv,backStatus)).status,'scope_changed');assert.equal(backReads,0);
backC.raw.prepare("UPDATE workflow_drive_enrollment_backfill SET status='failed',completed=? WHERE id=?").run(now(),'c'.repeat(64));
armBack('d'.repeat(64));
assert.equal((await runDriveEnrollmentBackfill(backEnv,{...backStatus,ready:false})).status,'idle');assert.equal(backReads,0);
await runDriveEnrollmentSchedule(backEnv,recoveryAt);
assert.equal(backReads,1);assert.equal(backProvisions,1);
let backRow=backC.raw.prepare("SELECT * FROM workflow_drive_enrollment_backfill WHERE id=?").get('d'.repeat(64));
assert.equal(backRow.status,'pending');assert.equal(backRow.binding_hash,bindingHash);
await runDriveEnrollmentSchedule(backEnv,recoveryAt);assert.equal(backReads,1,'retry must wait');
backC.raw.prepare('UPDATE workflow_drive_enrollment_backfill SET next_attempt=? WHERE id=?').run(now(),'d'.repeat(64));
await runDriveEnrollmentSchedule(backEnv,recoveryAt);
backRow=backC.raw.prepare("SELECT * FROM workflow_drive_enrollment_backfill WHERE id=?").get('d'.repeat(64));
assert.equal(backRow.status,'done');assert.equal(backReads,2);assert.equal(backProvisions,2);
assert.equal(backC.raw.prepare('SELECT COUNT(*) n FROM drive_access_keys').get().n,2);
await runDriveEnrollmentSchedule(backEnv,recoveryAt);assert.equal(backReads,2,'terminal backfill must not rescan');
assert.equal(backP.raw.prepare('SELECT COUNT(*) n FROM workflow_drive_wakes').get().n,0,'no synthetic activation from backfill');
// Shared lease covers both schedule and webhook; late old-token release
// cannot clear a new lease, and work guard detects expired/replaced token.
let releaseLease,oldGuard;
const leased=withDriveSyncLease(consoleEnv,async guard=>{oldGuard=guard;return await new Promise(resolve=>releaseLease=resolve)});
while(!releaseLease)await Promise.resolve();assert(await oldGuard());assert.equal((await withDriveSyncLease(consoleEnv,async()=>assert.fail('overlap'))).acquired,false);
cd.prepare('UPDATE workflow_drive_sync_lease SET lease_until=? WHERE id=1').run(now()-1);
let releaseReplacement;
const replacement=withDriveSyncLease(consoleEnv,async guard=>{assert(await guard());return await new Promise(resolve=>releaseReplacement=resolve)});
while(!releaseReplacement)await Promise.resolve();assert.equal(await oldGuard(),false);releaseLease(true);await leased;assert(cd.prepare('SELECT lease_token FROM workflow_drive_sync_lease').get().lease_token);releaseReplacement(true);await replacement;assert.equal(cd.prepare('SELECT lease_token FROM workflow_drive_sync_lease').get().lease_token,null);
const shared=new WorkflowSharedRuns({},consoleEnv);
assert.equal(await shared.reconcileDriveActivation('not-a-digest'),false);assert.equal(await shared.reconcileDriveActivation(targetDigest),false);assert.equal(targetCalls,0);
pd.prepare("INSERT INTO workflow_drive_wakes(id,target,binding_hash,created,next_attempt,status,attempts,lease,lease_until) VALUES(?,?,?,?,?,'pending',0,NULL,0)").run('d'.repeat(64),targetDigest,bindingHash,now(),now());
assert.equal(await shared.reconcileDriveActivation(targetDigest),false);assert.equal(targetCalls,0);
pd.prepare("UPDATE workflow_drive_wakes SET status='working',attempts=1,lease='fixture-token',lease_until=?").run(now()+600);
pd.prepare("UPDATE workflow_drive_hook_setup SET project_id=?,auth_config_id=?,provider_user_id=?,state='ready'").run(config.projectId,config.authConfig,config.userId);
pd.prepare("INSERT INTO workflow_drive_hook_secret(id,binding_hash,iv,ciphertext) VALUES(1,?,?,?)").run(bindingHash,'x'.repeat(16),'x'.repeat(40));
pd.prepare('UPDATE workflow_drive_wakes SET binding_hash=?').run('f'.repeat(64));assert.equal(await shared.reconcileDriveActivation(targetDigest),false);assert.equal(targetCalls,0);pd.prepare('UPDATE workflow_drive_wakes SET binding_hash=?').run(bindingHash);
targetRoster={...full(),identities:[]};assert.equal(await shared.reconcileDriveActivation(targetDigest),false,'activation target absent may mean propagation; bounded receipt retry required');assert.equal(pd.prepare('SELECT COUNT(*) n FROM portal_drive_enrollments').get().n,0);
targetRoster={...full(),authConfig:'ac_wrong'};assert.equal(await shared.reconcileDriveActivation(targetDigest),false);assert.equal(pd.prepare('SELECT COUNT(*) n FROM portal_drive_enrollments').get().n,0);targetRoster=full();
assert.equal(await shared.reconcileDriveActivation(targetDigest),false,'key not yet ready requires retry');assert.equal(targetCalls,3);
let enrolled=pd.prepare('SELECT * FROM portal_drive_enrollments WHERE email=?').get(scopedEmail);assert(enrolled);assert.equal(enrolled.access,'full');assert.equal(enrolled.key_ready_at,null);assert.equal(scanCalls,0);
allowProvision=true;assert.equal(await shared.reconcileDriveActivation(targetDigest),true);enrolled=pd.prepare('SELECT * FROM portal_drive_enrollments WHERE email=?').get(scopedEmail);assert(enrolled.key_ready_at);assert.equal(cd.prepare('SELECT COUNT(*) n FROM drive_access_keys WHERE email=?').get(scopedEmail).n,1);assert.equal(cd.prepare('SELECT mode FROM monitor_permissions WHERE profile=?').get(scopedProfile).mode,'full');
const doneCalls=provisionCalls;
// Same verified target does not regenerate existing root/key.
assert.equal(await shared.reconcileDriveActivation(targetDigest),true);assert.equal(provisionCalls,doneCalls);
cd.prepare("UPDATE monitor_permissions SET mode='none' WHERE profile=?").run(scopedProfile);
assert.equal(await shared.reconcileDriveActivation(targetDigest),true);assert.equal(cd.prepare('SELECT mode FROM monitor_permissions WHERE profile=?').get(scopedProfile).mode,'none');
pd.prepare("UPDATE workflow_drive_wakes SET status='done',lease=NULL,lease_until=0").run();
assert.equal(await shared.reconcileDriveActivation(targetDigest),false);assert.equal(provisionCalls,doneCalls);
assert.equal(scanCalls,0);assert.equal(pd.prepare('SELECT COUNT(*) n FROM portal_drive_enrollments').get().n,1);
console.log('PASS explicit login and durable one-time backfill recovery, event-only scheduler, pending bootstrap/due retry, shared lease CAS, active receipt-only target RPC, exact key readiness, idempotency and retained manual restriction.');

// Real provider named method wiring with fake HTTP responses. Scope
// owner, exact private Drive config and duplicate-email guards apply before
// the subscription API and independently before a target can be used.
import {bootstrapDriveEnrollmentHook,discoverDriveHookTarget} from '../worker/drive-provider.js';
import portalWorker from '../worker/index.js';
const providerFixture=makeDb('../migrations/0018_drive_activation_webhook.sql');
const ownerMail='verified-owner@example.test',providerEnv={...env,WORKFLOW_DB:providerFixture.db,WORKFLOW_ORIGIN:new URL(HOOK_URL).origin,WORKFLOW_OWNER_EMAIL:ownerMail};
const arm=()=>providerFixture.raw.prepare("UPDATE workflow_drive_hook_setup SET project_id=?,auth_config_id=?,provider_user_id=?,state='pending',next_attempt=0").run(config.projectId,config.authConfig,config.userId);arm();
const actualTarget='ca_fixture_user',actualOwner='ca_fixture_owner',aliasTarget='googledrive_fixture_user',aliasOwner='googledrive_fixture_owner';
const account=(id,word_id)=>({id,word_id,user_id:config.userId,toolkit:{slug:'googledrive'},auth_config:{id:config.authConfig,is_disabled:false},status:'ACTIVE',is_disabled:false,experimental:{account_type:'PRIVATE'}});
let accounts=[account(actualTarget,aliasTarget)],emailMap={[actualTarget]:'target@example.test',[actualOwner]:ownerMail},providerSubs=[],providerLists=0,providerAbout=0,subscriptionReads=0,subscriptionWrites=0;
const providerFetch=async(url,o)=>{
 const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(o.headers['x-api-key'],providerEnv.WORKFLOW_DRIVE_COMPOSIO_API_KEY);
 if(u.pathname.endsWith('/connected_accounts')){providerLists++;assert.equal(u.searchParams.get('auth_config_ids'),config.authConfig);assert.equal(u.searchParams.get('user_ids'),config.userId);assert.equal(u.searchParams.get('account_type'),'PRIVATE');return respond({items:accounts,next_cursor:null})}
 if(u.pathname.endsWith('/GOOGLEDRIVE_GET_ABOUT')){providerAbout++;const d=JSON.parse(o.body);assert.equal(d.user_id,config.userId);assert.deepEqual(d.arguments,{fields:'user(emailAddress)'});return respond({successful:true,data:{user:{emailAddress:emailMap[d.connected_account_id]}}})}
 assert(u.pathname.includes('/webhook_subscriptions'));
 if(u.pathname.endsWith('/event_types'))return respond({items:[{event_type:EVENT,supported_versions:['V3']}]});
 if(o.method==='POST'){subscriptionWrites++;providerSubs=[sub];return respond(sub,201)}
 subscriptionReads++;return respond({items:providerSubs,total_items:providerSubs.length,next_cursor:null});
};
assert.equal((await bootstrapDriveEnrollmentHook(providerEnv,providerFetch)).status,'blocked');assert.equal(subscriptionReads+subscriptionWrites,0);
assert.equal((await driveHookStatus(providerEnv)).ready,false);
accounts=[account(actualTarget,aliasTarget),account(actualOwner,aliasOwner)];arm();
assert.equal((await bootstrapDriveEnrollmentHook(providerEnv,providerFetch)).status,'ready');assert.equal(subscriptionWrites,1);assert.equal((await driveHookStatus(providerEnv)).established,true);
const actualTargetDigest=await connectionDigest(actualTarget);let beforeLists=providerLists,beforeAbout=providerAbout;
assert.deepEqual(await discoverDriveHookTarget(providerEnv,actualTargetDigest,providerFetch),{configured:true,authConfig:config.authConfig,identities:[{profile:aliasTarget,email:'target@example.test'}]});assert.equal(providerLists-beforeLists,1);assert.equal(providerAbout-beforeAbout,2);
emailMap[actualOwner]='target@example.test';await assert.rejects(discoverDriveHookTarget(providerEnv,actualTargetDigest,providerFetch));emailMap[actualOwner]=ownerMail;
accounts=[account(actualOwner,aliasOwner)];beforeAbout=providerAbout;assert.deepEqual(await discoverDriveHookTarget(providerEnv,actualTargetDigest,providerFetch),{configured:true,authConfig:config.authConfig,identities:[]});assert.equal(providerAbout-beforeAbout,0);
await assert.rejects(discoverDriveHookTarget({...providerEnv,WORKFLOW_DRIVE_COMPOSIO_API_KEY:'different-provider-fixture-key'},actualTargetDigest,providerFetch));
assert.equal((await portalWorker.fetch(new Request(HOOK_URL),providerEnv,{waitUntil(){assert.fail('unexpected scheduled work')}})).status,404);
clock=Date.now();const routed=event();assert.equal((await portalWorker.fetch(await req(routed,{url:HOOK_URL+'?extra=1'}),providerEnv,{waitUntil(){assert.fail('unexpected signed query route')}})).status,404);
assert.equal((await portalWorker.fetch(await req(routed),providerEnv,{waitUntil(){throw Error('synthetic scheduling interruption')}})).status,204);
assert.equal(providerFixture.raw.prepare('SELECT COUNT(*) n FROM workflow_drive_wakes').get().n,1);
console.log('PASS actual private provider scope verified before subscription API, exact owner and private config, one roster read, duplicate email rejection, complete absent target, real POST route durable acknowledgement and no GET/query side effect.');

// Optional setup-only key, first prove exact Auth Config via that key;
// never replace runtime key for discovery or encryption.
const alternate=makeDb('../migrations/0018_drive_activation_webhook.sql'),altEnv={...env,WORKFLOW_DB:alternate.db,WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID:config.projectId,WORKFLOW_DRIVE_WEBHOOK_SETUP_API_KEY:'fixture-setup-key-abcdefghijklmnopqrstuvwxyz'};
alternate.raw.prepare("UPDATE workflow_drive_hook_setup SET project_id=?,auth_config_id=?,provider_user_id=?,state='pending'").run(config.projectId,config.authConfig,config.userId);
let altCalls=[],altSubs=[],altPosts=0,proofId='ac_wrong';
const altFetcher=async(url,o)=>{
 const u=new URL(url);altCalls.push([u.pathname,o.method,o.headers['x-api-key']===altEnv.WORKFLOW_DRIVE_WEBHOOK_SETUP_API_KEY]);
 if(o.headers['x-api-key']===env.WORKFLOW_DRIVE_COMPOSIO_API_KEY){assert.equal(o.method,'GET');return respond({},403)}
 assert.equal(o.headers['x-api-key'],altEnv.WORKFLOW_DRIVE_WEBHOOK_SETUP_API_KEY);
 if(u.pathname.includes('/auth_configs/'))return respond({id:proofId,toolkit:{slug:'googledrive'},status:'ENABLED',auth_scheme:'OAUTH2'});
 if(u.pathname.endsWith('/event_types'))return respond({items:[{event_type:EVENT,supported_versions:['V3']}]});
 if(o.method==='POST'){altPosts++;altSubs=[sub];return respond(sub,201)}
 return respond({items:altSubs,total_items:altSubs.length,next_cursor:null});
};
assert.equal((await setupRuntime(altEnv,altFetcher,async()=>true)).status,'blocked');
assert.equal(altPosts,0);assert.equal(altCalls.length,2);
alternate.raw.prepare("UPDATE workflow_drive_hook_setup SET state='pending',next_attempt=0").run();
proofId=config.authConfig;
assert.equal((await setupRuntime(altEnv,altFetcher,async()=>true)).status,'ready');assert.equal(altPosts,1);
const withoutSetup={...altEnv};delete withoutSetup.WORKFLOW_DRIVE_WEBHOOK_SETUP_API_KEY;
assert.equal((await driveHookStatus(withoutSetup)).ready,true,'seal uses only runtime key');
assert.equal((await driveHookStatus({...withoutSetup,WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID:'pr_wrong'})).ready,false);
assert.equal((await driveHookStatus({...withoutSetup,WORKFLOW_DRIVE_COMPOSIO_API_KEY:'changed-runtime-key-abcdefghijklmnop'})).ready,false);
console.log('PASS setup-only fallback private exact config proof, sealed runtime key continuity, explicit project mismatch, due redelivery.');

// A signing secret may only be returned once. The first successful creation
// must seal exact ID and secret BEFORE any list readback can fail.
const once=makeDb('../migrations/0018_drive_activation_webhook.sql'),onceEnv={...env,WORKFLOW_DB:once.db,WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID:config.projectId};
once.raw.prepare("UPDATE workflow_drive_hook_setup SET project_id=?,auth_config_id=?,provider_user_id=?,state='pending'").run(config.projectId,config.authConfig,config.userId);
const {secret:onceSecret,...onceMetadata}=sub;let onceCreated=false,onceWrites=0,onceReads=0,onceDetail=0,onceFailRead=true,onceConflict=false;
const onceFetcher=async(url,o)=>{
 if(url.endsWith('/event_types'))return respond({items:[{event_type:EVENT,supported_versions:['V3']}]});
 if(o.method==='POST'){onceWrites++;onceCreated=true;return respond(sub,201)}
 if(url.endsWith('/'+sub.id)){onceDetail++;return respond(onceMetadata)}
 onceReads++;
 if(onceCreated&&onceFailRead){assert(once.raw.prepare('SELECT ciphertext FROM workflow_drive_hook_secret').get()?.ciphertext,'secret must already be sealed before readback');throw Error('simulated readback loss')}
 return respond({items:onceCreated?[onceConflict?{...onceMetadata,id:'different-subscription-id'}:onceMetadata]:[],total_items:onceCreated?1:0,next_cursor:null});
};
assert.equal((await setupRuntime(onceEnv,onceFetcher,async()=>true)).status,'uncertain');
assert.equal(onceWrites,1);assert.equal((await driveHookStatus(onceEnv)).ready,false);
assert(!JSON.stringify(once.raw.prepare('SELECT * FROM workflow_drive_hook_secret').get()).includes(onceSecret));
once.raw.prepare('UPDATE workflow_drive_hook_setup SET next_attempt=0').run();onceFailRead=false;onceConflict=true;
assert.equal((await setupRuntime(onceEnv,onceFetcher,async()=>true)).status,'conflict');assert.equal(onceWrites,1);
once.raw.prepare("UPDATE workflow_drive_hook_setup SET next_attempt=0,state='pending'").run();onceConflict=false;
assert.equal((await setupRuntime(onceEnv,onceFetcher,async()=>true)).status,'ready');assert.equal(onceWrites,1);assert.equal(onceDetail,0,'existing sealed ID permits metadata-only recovery');
assert.equal((await driveHookStatus(onceEnv)).ready,true);

const getOnly=makeDb('../migrations/0018_drive_activation_webhook.sql'),getEnv={...onceEnv,WORKFLOW_DB:getOnly.db};
getOnly.raw.prepare("UPDATE workflow_drive_hook_setup SET project_id=?,auth_config_id=?,provider_user_id=?,state='pending',create_attempted=1").run(config.projectId,config.authConfig,config.userId);
let exactGetSecret=false,exactGetReads=0;
const getFetcher=async(url,o)=>{
 assert.equal(o.method,'GET');
 if(url.endsWith('/'+sub.id)){exactGetReads++;return respond(exactGetSecret?sub:onceMetadata)}
 return respond({items:[onceMetadata],total_items:1,next_cursor:null});
};
assert.equal((await setupRuntime(getEnv,getFetcher,async()=>true)).status,'uncertain');
assert.equal((await driveHookStatus(getEnv)).ready,false);
assert.equal(getOnly.raw.prepare('SELECT COUNT(*) n FROM workflow_drive_hook_secret').get().n,0);
getOnly.raw.prepare('UPDATE workflow_drive_hook_setup SET next_attempt=0').run();exactGetSecret=true;
assert.equal((await setupRuntime(getEnv,getFetcher,async()=>true)).status,'ready');
assert.equal(exactGetReads,2);assert.equal((await driveHookStatus(getEnv)).ready,true);
console.log('PASS once-returned signing secret durably captured before readback, sealed ID mismatch rejection, metadata-only recovery and exact GET-only existing subscription recovery.');
