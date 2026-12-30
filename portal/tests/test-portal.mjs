import './test-profile.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash,pbkdf2Sync} from 'node:crypto';
import portal from '../worker/index.js';
import consoleWorker from '../../console/worker/index.js';
import {WorkflowSharedRuns,projectSharedRuns,portalAdminApi} from '../../console/worker/workflow-portal.js';
import {sendCode} from '../worker/mail.js';
import {currentRun} from '../../console/scripts/current-run-fixture.mjs';
import {resolveWorkflowKey} from '../../console/worker/workflow-key-auth.js';
import {applyRoster} from '../../console/worker/studio.js';
await import('./test-visual-quality.mjs');
await import('./test-auth-retries.mjs');
await import('./test-email-auth.mjs');
await import('./test-email-activation-recovery.mjs');
await import('./test-drive-enrollments.mjs');
await import('./test-drive-provisioning.mjs');
await import('./test-composio-drive-webhook.mjs');
await import('./test-key-registration.mjs');
const origin='https://workflow.example.test',consoleOrigin='https://console.pidailey.workers.dev';
// Public monitor endpoint intentionally has no database/account dependency.
{const env={WORKFLOW_ORIGIN:origin,get WORKFLOW_DB(){throw Error('healthz must not access database')},get SENTRY_DSN(){throw Error('healthz must not emit telemetry')}};for(const method of ['GET','HEAD']){const r=await portal.fetch(new Request(origin+'/healthz',{method}),env);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(await r.text(),method==='GET'?'ok':'')}for(const [url,method] of [[origin+'/healthz?x=1','GET'],[origin+'/healthz','POST'],['https://unrelated.test/healthz','GET']])assert.equal((await portal.fetch(new Request(url,{method}),env)).status,404);assert.equal((await portal.fetch(new Request('https://workflow.pidailey.workers.dev/healthz'),{})).status,200);}

function binding(raw){return {prepare(sql){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>raw.prepare(sql).get(...params)??null,all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}),_run:()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return make()},async batch(stmts){raw.exec('BEGIN');try{let out=[];for(let s of stmts)out.push(s._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}}}
const praw=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())praw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));const pDB=binding(praw);
const craw=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../../console/migrations/',import.meta.url)).sort())craw.exec(readFileSync(new URL('../../console/migrations/'+f,import.meta.url),'utf8'));const cDB=binding(craw);
const now=()=>Math.floor(Date.now()/1000),sha=x=>createHash('sha256').update(x).digest('hex');
const master=Buffer.alloc(32,17).toString('base64url'),ownerId=sha(master),owner={scope:'owner',id:ownerId,role:'full',profile:null};craw.prepare('INSERT INTO owner_sessions(id,expires) VALUES(?,?)').run(ownerId,now()+3600);
const cenv={DB:cDB,WORKFLOW_DB:pDB,WORKFLOW_OWNER_EMAIL:'owner@example.test'};
const demo=currentRun({run:'demo-run',topic:'private title',format:'short',revision:9,doneThrough:'01-reference'});
// The complete current graph is required at both projection boundaries. Seed
// raw private fields and a non-authoritative agent hint to verify redaction.
demo.steps['01-reference'].artifact='PRIVATE_FILE';
demo.steps['03-production'].agent='SECRET_AGENT';demo.steps['03-production'].note='SECRET_INFO';
demo.manual_assignments['03-production']=null;demo.assignment_log=demo.assignment_log.filter(a=>a.step!=='03-production');
demo.ownerEmail='private@example.test';demo.media='https://drive.google.com/secret';
craw.prepare('INSERT INTO workspace(id,payload,updated) VALUES(?,?,?)').run('workflow',JSON.stringify({runs:[demo]}),new Date().toISOString());
const shared=new WorkflowSharedRuns({},cenv);
const email='viewer@example.test',profile='googledrive_fixture_viewer',key=Buffer.alloc(32,78).toString('base64url'),salt=sha('Pidailey Drive key v1:'+email),proof=pbkdf2Sync(key,'Pidailey Studio key v1:'+salt,600000,32,'sha256').toString('base64url');
const ownerEmail='owner@example.test',ownerProfile='googledrive_owner_fixture',ownerKey=Buffer.alloc(32,81).toString('base64url'),ownerSalt=sha('Pidailey Drive key v1:'+ownerEmail),ownerProof=pbkdf2Sync(ownerKey,'Pidailey Studio key v1:'+ownerSalt,600000,32,'sha256').toString('base64url');
await applyRoster(cDB,{roster:[{id:profile,email,label:'Fixture'},{id:ownerProfile,email:ownerEmail,label:'Owner'}],drives:[{id:profile,email,label:'Fixture',files:[]},{id:ownerProfile,email:ownerEmail,label:'Owner',files:[]}]});
craw.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(profile,email,sha(proof),'folder','key-file','generation-1');
craw.prepare('INSERT INTO monitor_permissions VALUES(?,?,?,?)').run(profile,email,'none',new Date().toISOString());
craw.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(ownerProfile,ownerEmail,sha(ownerProof),'owner-root','owner-key','owner-generation');
craw.prepare('INSERT INTO monitor_permissions VALUES(?,?,?,?)').run(ownerProfile,ownerEmail,'full',new Date().toISOString());
shared.resolveWorkflowKey=checks=>resolveWorkflowKey(cenv,checks,async (_,rows)=>rows.map(r=>({profile:r.profile,size:44,sha:sha((r.profile===ownerProfile?ownerKey:key)+'\n')})));
const overridden=data=>({workflowKeyGrant:shared.workflowKeyGrant.bind(shared),...data});

let sends=[],allowSend=true,sender='youtube.pidailey@gmail.com';const realFetch=globalThis.fetch;
globalThis.fetch=async(url,opts)=>{assert.match(String(url),/^https:\/\/backend\.composio\.dev\/api\/v3\.1\/tools\/execute\/(GMAIL_GET_PROFILE|GMAIL_SEND_EMAIL)$/);let req=JSON.parse(opts.body);assert.equal(req.connected_account_id,'fixture-connection');assert.equal(req.user_id,'fixture-user');if(String(url).endsWith('GMAIL_GET_PROFILE'))return Response.json({successful:true,data:{emailAddress:sender}});assert.equal(req.arguments.from_email,'youtube.pidailey@gmail.com');assert.equal(req.arguments.extra_recipients,undefined);assert.equal(req.arguments.include_signature,false);assert.equal(req.arguments.is_html,true);assert.equal(req.arguments.subject,'Pidailey Workflow verification code');assert.match(req.arguments.body,/Pidailey Workflow/);assert.doesNotMatch(req.arguments.body,/Subhajit Workflow/);assert.match(req.arguments.body,/<table[^>]*role="presentation"/);assert.match(req.arguments.body,/https:\/\/workflow\.pidailey\.workers\.dev\/brand\.png/);assert.match(req.arguments.body,/#000000/);assert.match(req.arguments.body,/Expires in 10 minutes/);if(!allowSend)return Response.json({successful:false,error:'fixture offline'});let m=req.arguments.body.match(/code is: (\d{6})/);assert(m);sends.push({email:req.arguments.recipient_email,code:m[1],text:req.arguments.body});return Response.json({successful:true,data:{id:'fixture-sent'}})};
const env={WORKFLOW_OWNER_EMAIL:'owner@example.test',WORKFLOW_DB:pDB,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'a3'.repeat(32),WORKFLOW_EMAIL_AUTH_ENABLED:'true',WORKFLOW_COMPOSIO_API_KEY:'fixture-key-not-real',WORKFLOW_COMPOSIO_USER_ID:'fixture-user',WORKFLOW_GMAIL_CONNECTION_ID:'fixture-connection',CONSOLE_SHARED:shared};
function call(path,method='GET',body,session,opts={}){return portal.fetch(new Request(origin+path,{method,headers:{...(method==='POST'?{'content-type':'application/json',origin}:{}),'CF-Connecting-IP':'192.0.2.1',...(session?{cookie:session}:{}),...opts},body:body===undefined?undefined:JSON.stringify(body)}),env)}
let ownerSession;
function admin(path='/api/workflow-portal/users',method='GET',body,who,opts={}){if(path==='/api/workflow-portal/users')return call('/api/users',method,body,who===undefined?ownerSession:who,opts);if(who===undefined)who='__Host-pidailey_key='+master;return consoleWorker.fetch(new Request(consoleOrigin+path,{method,headers:{...(method==='POST'?{'content-type':'application/json',origin:consoleOrigin}:{}),...(who?{cookie:who}:{}),...opts},body:body===undefined?undefined:JSON.stringify(body)}),cenv)}
async function beginKey(k=key,options={}){const a=await call('/api/auth/key/resolve','POST',{key:k,filename:'auth.subhajitkey'},undefined,options);if(a.status!==200)return a;const b=await a.json();assert.equal(b.salt,salt);return call('/api/auth/key/start','POST',{challenge:b.challenge,proof},undefined,options)}

try{
 const page=await call('/');assert.equal(page.status,200);assert.equal((await call('/api/workspace')).status,401);
 assert.equal((await call('/api/workspace','GET',undefined,'__Host-pidailey_key='+master)).status,401,'master cookie cannot sign into portal');
 assert.equal((await call('/api/auth/signup','POST',{email,password:'retired'})).status,404);assert.equal((await call('/api/auth/login','POST',{email,password:'retired'})).status,404);
 assert.equal((await call('/api/auth/key/resolve','POST',{key,filename:'auth.subhajitkey'},undefined,{origin:'https://example.test'})).status,403);assert.equal(sends.length,0);
 assert.equal((await call('/api/auth/key/resolve','POST',{key,filename:'wrong.txt'})).status,401);
 assert.equal((await call('/api/auth/key/resolve','POST',{key:key+'  ',filename:'auth.subhajitkey'})).status,401);
 assert.equal((await call('/api/auth/key/resolve','POST',{key:key+'\n\n',filename:'auth.subhajitkey'})).status,401);
 env.WORKFLOW_EMAIL_AUTH_ENABLED='false';assert.equal((await beginKey()).status,503);env.WORKFLOW_EMAIL_AUTH_ENABLED='true';
 assert.deepEqual(await (await call('/api/readiness')).json(),{authToken:true,emailCode:true});
 const ownerResolution=await(await call('/api/auth/key/resolve','POST',{key:ownerKey,filename:'auth.subhajitkey'})).json();
 assert.equal(ownerResolution.scheme,'pbkdf2-sha256-600000-v1');
 const ownerStart=await call('/api/auth/key/start','POST',{challenge:ownerResolution.challenge,proof:ownerProof});assert.equal(ownerStart.status,202);
 const ownerChallenge=(await ownerStart.json()).challenge;
 const ownerLogin=await call('/api/auth/key/verify','POST',{challenge:ownerChallenge,code:sends.at(-1).code});assert.equal(ownerLogin.status,200);
 ownerSession=ownerLogin.headers.get('set-cookie').split(';')[0];assert.equal((await(await call('/api/workspace','GET',undefined,ownerSession)).json()).can_admin_users,true);
 sends=[];praw.prepare('DELETE FROM portal_key_limits').run();

 const enrollmentId='Z'.repeat(22);praw.prepare("INSERT INTO portal_drive_enrollments(id,email,provider_profile,auth_config_id,status,access,revision,created,updated,last_seen) VALUES(?,?,?,?,'pending','none',1,?,?,?)").run(enrollmentId,email,profile,'ac_fixture',now(),now(),now());
 praw.prepare('INSERT INTO portal_drive_connection_authorizations(id,enrollment_id,email,provider_profile,auth_config_id,from_revision,created) VALUES(?,?,?,?,?,?,?)').run('connection-fixture',enrollmentId,email,profile,'ac_fixture',1,now());
 let r=await beginKey(key+'\n');assert.equal(r.status,202);let j=await r.json();assert.equal(sends.length,1);assert.equal(sends[0].email,email);assert.equal(j.email,email);assert(!JSON.stringify(j).includes(sends[0].code));assert.equal(praw.prepare('SELECT COUNT(*) n FROM portal_key_accounts WHERE email=?').get(email).n,0);
 let code=sends[0].code;assert.equal((await call('/api/auth/key/verify','POST',{challenge:j.challenge,code:code==='000000'?'111111':'000000'})).status,400);assert.equal(praw.prepare('SELECT attempts FROM portal_key_challenges').get().attempts,1);
 let pair=await Promise.all([call('/api/auth/key/verify','POST',{challenge:j.challenge,code}),call('/api/auth/key/verify','POST',{challenge:j.challenge,code})]);assert.deepEqual(pair.map(x=>x.status).sort(),[200,400]);let first=pair.find(x=>x.status===200);let session=first.headers.get('set-cookie').split(';')[0];assert.match(first.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);assert(!JSON.stringify(praw.prepare('SELECT * FROM portal_key_accounts WHERE email=?').get(email)).includes(key));assert.equal(praw.prepare('SELECT COUNT(*) n FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE a.email=?').get(email).n,1);
 assert.equal(praw.prepare('SELECT id FROM portal_key_accounts WHERE email=?').get(email).id,enrollmentId);assert.equal(praw.prepare('SELECT status FROM portal_drive_enrollments WHERE id=?').get(enrollmentId).status,'registered');
 let pending=await(await call('/api/workspace','GET',undefined,session)).json();assert.equal(pending.status,'approved');assert.equal(pending.access,'none');assert.equal((await call('/api/resources','GET',undefined,session)).status,403);assert.equal((await call('/api/api-monitor','GET',undefined,session)).status,403);assert.deepEqual(pending.runs,[]);
 assert.equal((await admin(undefined,'GET',undefined,'')).status,401);assert.equal((await admin(undefined,'POST',{action:'approve',confirmed:true,id:'A'.repeat(22),revision:1},undefined,{origin:'https://evil.test'})).status,403);
 let approvedList=await admin();assert.equal(approvedList.status,200);let l=await approvedList.json();assert.equal(l.accounts.length,2);const a=l.accounts.find(x=>x.email===email);assert.equal(a.status,'approved');assert.equal(a.protected,false);
 assert.equal((await portalAdminApi(new Request(consoleOrigin+'/api/workflow-portal/users'),cenv,{scope:'drive',role:'full',id:'a'.repeat(64)},null)).status,403);
 craw.prepare("UPDATE monitor_permissions SET mode='full' WHERE profile=?").run(profile);
 r=await admin(undefined,'POST',{id:a.id,action:'access',revision:a.revision,confirmed:true,access:'read_only'});assert.equal(r.status,200);
 const summary=await(await call('/api/workspace','GET',undefined,session)).json();assert.equal(summary.status,'approved');assert.equal(summary.access,'read_only');assert.equal((await call('/api/resources','GET',undefined,session)).status,403);assert.deepEqual(summary.runs,[{name:'demo-run',format:'short',version:7,revision:9,draft_handoff:'not_required',steps:[
  {id:'01-reference',state:'done',agent:'ChatGPT',required_agent:'ChatGPT',deps:[]},
  {id:'02-voiceover',state:'pending',agent:'Gemini',required_agent:'Gemini',deps:['01-reference']},
  {id:'03-production',state:'pending',agent:'Unassigned',required_agent:'ChatGPT',deps:['02-voiceover']},
  {id:'04-upload',state:'pending',agent:'Claude',required_agent:'Claude',deps:['03-production']}
 ]}]);assert(!JSON.stringify(summary).includes('SECRET_AGENT'));assert(!JSON.stringify(summary).includes('private@example.test'));assert(!JSON.stringify(summary).includes('https://drive.google.com/secret'));assert(!JSON.stringify(summary).includes('PRIVATE_FILE'));assert(!JSON.stringify(summary).includes('private title'));assert(!JSON.stringify(summary).includes('SECRET_INFO'));assert.equal(projectSharedRuns('not-json'),null);
 // Second projection preserves only safe canonical revision/mode for
 // both apps' post-commit freshness fence; no receipt, raw proof or identities.
 // Exact conditional body and grant, no stored response or auth bypass.
 const ws=await call('/api/workspace','GET',undefined,session),tag=ws.headers.get('etag'),wsText=await ws.text();
 assert.match(tag,/^"[a-f0-9]{64}"$/);assert.match(ws.headers.get('cache-control'),/no-store/);
 const unchanged=await call('/api/workspace','GET',undefined,session,{'If-None-Match':tag});assert.equal(unchanged.status,304);assert.equal(await unchanged.text(),'');
 assert.equal((await call('/api/workspace','GET',undefined,undefined,{'If-None-Match':tag})).status,401);
 const sourceRow=craw.prepare("SELECT payload FROM workspace WHERE id='workflow'").get();
 const changed={runs:[currentRun({run:'demo-run',topic:'private title',format:'short',revision:10,doneThrough:'02-voiceover'})]};
 craw.prepare("UPDATE workspace SET payload=? WHERE id='workflow'").run(JSON.stringify(changed));
 const updated=await call('/api/workspace','GET',undefined,session,{'If-None-Match':tag});assert.equal(updated.status,200);assert.notEqual(updated.headers.get('etag'),tag);assert.equal((await updated.json()).runs[0].steps[1].state,'done');
 craw.prepare("UPDATE workspace SET payload=? WHERE id='workflow'").run(sourceRow.payload);
 const ownerDash=await admin('/api/dashboard'),ownerTag=ownerDash.headers.get('etag'),ownerText=await ownerDash.text();assert.match(ownerTag,/^"[a-f0-9]{64}"$/);
 const ownerUnchanged=await admin('/api/dashboard','GET',undefined,'__Host-pidailey_key='+master,{'If-None-Match':ownerTag});assert.equal(ownerUnchanged.status,304);assert.equal(await ownerUnchanged.text(),'');
 assert.equal((await admin('/api/dashboard','GET',undefined,'',{'If-None-Match':ownerTag})).status,401);
 console.log('PASS: authenticated exact ETag, changed source invalidation, denied anonymous matching validator; unchanged bodies '+Buffer.byteLength(wsText)+' and '+Buffer.byteLength(ownerText)+' bytes -> 0');
 // Retired graph records fail closed instead of leaking a legacy workflow.
 for(const version of [5,6]){
  env.CONSOLE_SHARED=overridden({listSharedRuns:async()=>({runs:[{name:'retired',format:'short',version,revision:9,private_receipt:'DO_NOT_COPY',steps:[{id:'01-reference',state:'pending',agent:'ChatGPT',assignment_mode:'manual_external',receipt:'SECRET'}]}]})});
  const retired=await call('/api/workspace','GET',undefined,session);assert.equal(retired.status,503);assert(!/SECRET|DO_NOT_COPY|retired/.test(await retired.text()));
 }
 const runV9={name:'native-current',format:'clip',version:9,revision:2,private_receipt:'DO_NOT_COPY',steps:[
  {id:'01-autoclip',state:'pending',agent:'Muse',required_agent:'Muse',deps:[],assignment_mode:'manual_external',receipt:'PRIVATE_NATIVE'},
  {id:'02-upload',state:'pending',agent:'Claude',required_agent:'Claude',deps:['01-autoclip'],assignment_mode:'fake'}
 ]};
 env.CONSOLE_SHARED=overridden({listSharedRuns:async()=>({runs:[runV9]})});
 const currentWorkspace=await call('/api/workspace','GET',undefined,session);assert.equal(currentWorkspace.status,200);const currentView=await currentWorkspace.json();
 assert.deepEqual(currentView.runs,[{name:'native-current',format:'clip',version:9,revision:2,steps:[
  {id:'01-autoclip',state:'pending',agent:'Muse',required_agent:'Muse',deps:[],assignment_mode:'manual_external'},
  {id:'02-upload',state:'pending',agent:'Claude',required_agent:'Claude',deps:['01-autoclip']}
 ]}]);
 assert(!/PRIVATE_NATIVE|DO_NOT_COPY|fake/.test(JSON.stringify(currentView)));
 runV9.steps[0].state='skipped';assert.equal((await call('/api/workspace','GET',undefined,session)).status,503,'required current intake cannot be skipped');
 runV9.steps[0].state='pending';runV9.steps[0].agent='Gemini';const alternate=await call('/api/workspace','GET',undefined,session);assert.equal(alternate.status,200);assert.equal((await alternate.json()).runs[0].steps[0].agent,'Gemini');delete runV9.steps[0].assignment_mode;assert.equal((await call('/api/workspace','GET',undefined,session)).status,503,'nondefault without manual external receipt mode fails closed');runV9.steps[0].assignment_mode='manual_external';
 runV9.steps[0].agent='Muse';runV9.steps[1].deps=[];assert.equal((await call('/api/workspace','GET',undefined,session)).status,503,'wrong current dependency fails closed');
 runV9.steps[1].deps=['01-autoclip'];runV9.steps.pop();assert.equal((await call('/api/workspace','GET',undefined,session)).status,503,'missing current stage fails closed');
 env.CONSOLE_SHARED=shared;
 assert.equal((await admin(undefined,'POST',{id:a.id,action:'revoke',revision:a.revision,confirmed:true})).status,409);
 assert.equal((await call('/api/resources')).status,401);assert.equal((await call('/api/api-monitor')).status,401);assert.equal((await call('/api/uptime-monitor')).status,401);assert.equal(await shared.apiMonitorSnapshot({id:'A'.repeat(22),revision:1,sessionHash:'a'.repeat(64)}),null);
 const change=(revision,access)=>admin(undefined,'POST',{id:a.id,action:'access',revision,confirmed:true,access});
 assert.equal((await change(2,'root')).status,400);
 assert.equal((await change(1,'full')).status,409);
 assert.equal((await change(2,'full')).status,200);
 // Handoff proxy has a distinct larger bound, Full session + same-origin
 // checks, and returns only the authenticated RPC result; other lifecycle
 // calls keep their existing request/status limits.
 const transport={action:'handoff-put',bytes_base64:'A'.repeat(150000)};let transportCalls=0;
 env.CONSOLE_SHARED=overridden({handoffRequest:async(body,auth)=>{
  transportCalls++;assert.deepEqual(body,transport);assert.equal(auth.id,a.id);assert.match(auth.sessionHash,/^[a-f0-9]{64}$/);
  return {status:202,body:{pending:true}}
 }});
 assert.equal((await call('/api/run-handoff','POST',transport)).status,401);
 assert.equal((await call('/api/run-handoff','GET',undefined,session)).status,403);
 assert.equal((await call('/api/run-handoff','POST',transport,session,{origin:'https://evil.test'})).status,403);
 assert.equal((await call('/api/run-handoff','POST',transport,session,{'content-type':'application/json-invalid'})).status,400);
 assert.equal((await call('/api/run-handoff','POST',transport,session,{'content-type':'application/jsonp'})).status,400);
 assert.equal((await call('/api/run-lifecycle','POST',transport,session)).status,413);
 assert.equal(transportCalls,0);
 const transportPending=await call('/api/run-handoff','POST',transport,session,{'content-type':'application/json; charset=utf-8'});assert.equal(transportPending.status,202);assert.deepEqual(await transportPending.json(),{pending:true});
 env.CONSOLE_SHARED=overridden({handoffRequest:async()=>{praw.prepare("UPDATE portal_key_accounts SET access='read_only' WHERE id=?").run(a.id);return {status:200,body:{receipt:'PRIVATE'}}}});
 const transportDenied=await call('/api/run-handoff','POST',transport,session);assert.equal(transportDenied.status,403);assert(!JSON.stringify(await transportDenied.json()).includes('PRIVATE'));
 assert.equal((await call('/api/run-handoff','POST',transport,session)).status,403);
 praw.prepare("UPDATE portal_key_accounts SET access='full' WHERE id=?").run(a.id);env.CONSOLE_SHARED=shared;

 assert.deepEqual(await (await call('/api/resources','GET',undefined,session)).json(),{status:'pending'});
 const stamp=new Date().toISOString();
 craw.prepare('INSERT INTO workspace(id,payload,updated) VALUES(?,?,?)').run('composio_usage',JSON.stringify({schema:2,source:'dashboard_observation',observedAt:stamp,accounts:[{id:'account-1',observedAt:stamp,toolCallsTotal:7,toolCallsPeriod:'last_7_days',walletBalanceUsdCents:200,private:'DO_NOT_COPY'}]}),stamp);
 const api=await call('/api/api-monitor','GET',undefined,session);assert.equal(api.status,200);const apiData=await api.json();assert.equal(apiData.composioUsage.accounts[0].toolCallsTotal,7);assert.equal(apiData.composioUsage.accounts[0].walletBalanceUsdCents,200);assert(!JSON.stringify(apiData).includes('DO_NOT_COPY'));assert.equal(apiData.providerCapabilities.schema,1);assert.equal(apiData.providerCapabilities.items.find(x=>x.id==='youtube').activity,undefined);assert.equal(apiData.providerCapabilities.items.find(x=>x.id==='composio').status,'observed');

 craw.prepare('INSERT INTO workspace(id,payload,updated) VALUES(?,?,?)').run('cloudflare_stats',JSON.stringify({status:'ok',checkedAt:'2026-12-26T00:00:00Z',workers:{count:3,today:{requests:42,cost:100},items:[{name:'PRIVATE_NAME',url:'https://private.example.test'}]},d1:{count:2,storageBytes:1024,items:[{name:'PRIVATE_DB'}]},deployments:[{at:'2026-12-26T00:00:00Z',source:'api',message:'PRIVATE_NOTE'}],cron:[{schedule:'0 * * * *'}],sources:{provider:'Direct scoped metadata API'},composioUsage:{secret:'PRIVATE'}}),'2026-12-26T00:00:01Z');
 const result=await (await call('/api/resources','GET',undefined,session)).json();assert.equal(result.status,'ok');assert.deepEqual(result.workers,{count:3,today:{requests:42}});assert.deepEqual(result.d1,{count:2,storageBytes:1024});assert.deepEqual(result.cron,{count:1});assert(!JSON.stringify(result).includes('PRIVATE'));assert(!JSON.stringify(result).includes('https:'));assert(!('sources' in result));
 // Uptime monitor: exact Full account RPC proof, strict projection and replay-safe revalidation.
 const uptimeFixture={status:'ok',observedAt:'2026-12-29T20:00:00Z',stale:false,secret:'DO_NOT_COPY',monitors:[{service:'console',status:'up',intervalSeconds:300,uptime7d:99.2,uptime30d:100,responseMs:31,lastIncidentAt:null,lastIncidentState:null,id:'PRIVATE_PROVIDER_ID'},{service:'house',status:'pending',intervalSeconds:300,uptime7d:100,uptime30d:100,responseMs:0,lastIncidentAt:null,lastIncidentState:null}]};
 env.CONSOLE_SHARED=overridden({uptimeMonitorSnapshot:async auth=>{assert.equal(auth.id,a.id);assert(Number.isSafeInteger(auth.revision));assert.match(auth.sessionHash,/^[a-f0-9]{64}$/);return uptimeFixture}});
 let uptime=await call('/api/uptime-monitor','GET',undefined,session);assert.equal(uptime.status,200);let savedUptime=await uptime.json();assert.equal(savedUptime.monitors[0].uptime7d,99.2);assert.equal(savedUptime.monitors[1].uptime7d,null);assert(!JSON.stringify(savedUptime).includes('PRIVATE'));assert(!JSON.stringify(savedUptime).includes('DO_NOT_COPY'));
 env.CONSOLE_SHARED=overridden({uptimeMonitorSnapshot:async()=>{praw.prepare("UPDATE portal_key_accounts SET access='read_only' WHERE id=?").run(a.id);return uptimeFixture}});assert.equal((await call('/api/uptime-monitor','GET',undefined,session)).status,403);assert.equal((await call('/api/uptime-monitor','GET',undefined,session)).status,403);praw.prepare("UPDATE portal_key_accounts SET access='full' WHERE id=?").run(a.id);env.CONSOLE_SHARED=shared;
 // The private RPC proof is mandatory; a Portal downgrade during the read must reject the response.
 env.CONSOLE_SHARED=overridden({apiMonitorSnapshot:async auth=>{assert.equal(auth.id,a.id);assert.match(auth.sessionHash,/^[a-f0-9]{64}$/);praw.prepare("UPDATE portal_key_accounts SET access='read_only' WHERE id=?").run(a.id);return {status:'ok',composioUsage:{accounts:[]}}}});
 assert.equal((await call('/api/api-monitor','GET',undefined,session)).status,403);praw.prepare("UPDATE portal_key_accounts SET access='full' WHERE id=?").run(a.id);env.CONSOLE_SHARED=shared;
 // Role mutation during a service call must reject the snapshot even when it was initially authorized.
 env.CONSOLE_SHARED=overridden({sharedResources:async()=>{assert.equal((await change(3,'none')).status,200);return {status:'ok',workers:{count:1}}}});
 assert.equal((await call('/api/resources','GET',undefined,session)).status,403);env.CONSOLE_SHARED=shared;
 assert.deepEqual((await (await call('/api/workspace','GET',undefined,session)).json()).runs,[]);
 assert.equal((await call('/api/resources','GET',undefined,session)).status,403);
 assert.equal((await change(4,'read_only')).status,200);
 env.CONSOLE_SHARED=overridden({listSharedRuns:async()=>{assert.equal((await change(5,'none')).status,200);return {runs:[{name:'demo',steps:[]}]}}});
 assert.equal((await call('/api/workspace','GET',undefined,session)).status,403);env.CONSOLE_SHARED=shared;
 assert.equal((await change(6,'read_only')).status,200);

 // Retired credential API and wrong key never dispatch email; a revoked local
 // account always denies login, even with a valid current Drive key proof.
 praw.prepare('DELETE FROM portal_key_limits').run();
 assert.equal((await beginKey(Buffer.alloc(32,79).toString('base64url'))).status,401);assert.equal(sends.length,1);
 assert.equal((await call('/api/auth/key/start','POST',{challenge:'A'.repeat(43),proof})).status,401);assert.equal(sends.length,1);
 r=await beginKey();assert.equal(r.status,202);j=await r.json();assert.equal(sends.length,2);assert.match(sends[1].text,/sign-in/);assert.equal((await call('/api/auth/key/verify','POST',{challenge:j.challenge,code:sends[1].code})).status,200);
 let replay=await call('/api/auth/key/verify','POST',{challenge:j.challenge,code:sends[1].code});assert.equal(replay.status,400);
 // The current Console role is an independent hard ceiling.
 craw.prepare("UPDATE monitor_permissions SET mode='none' WHERE profile=?").run(profile);
 assert.deepEqual((await(await call('/api/workspace','GET',undefined,session)).json()).runs,[]);
 craw.prepare("UPDATE monitor_permissions SET mode='full' WHERE profile=?").run(profile);
 r=await admin(undefined,'POST',{id:a.id,action:'revoke',revision:7,confirmed:true});assert.equal(r.status,200);assert.equal((await call('/api/workspace','GET',undefined,session)).status,401);assert.equal(praw.prepare('SELECT COUNT(*) n FROM portal_key_sessions s JOIN portal_key_accounts a ON a.id=s.account_id WHERE a.email=?').get(email).n,0);
 praw.prepare('DELETE FROM portal_key_limits').run();
 assert.equal((await beginKey()).status,401);assert.equal(sends.length,2);
 // Explicit reapproval permits a new key+OTP login, never old cookies.
 assert.equal((await admin(undefined,'POST',{id:a.id,action:'approve',access:'read_only',revision:8,confirmed:true})).status,200);
 assert.equal((await call('/api/workspace','GET',undefined,session)).status,401);
 r=await beginKey();assert.equal(r.status,202);j=await r.json();assert.equal(sends.length,3);
 const freshLogin=await call('/api/auth/key/verify','POST',{challenge:j.challenge,code:sends[2].code});assert.equal(freshLogin.status,200);
 const freshCookie=freshLogin.headers.get('set-cookie').split(';')[0];assert.notEqual(freshCookie,session);
 const freshWorkspace=await (await call('/api/workspace','GET',undefined,freshCookie)).json();assert.equal(freshWorkspace.access,'read_only');
 assert.equal((await call('/api/workspace','GET',undefined,session)).status,401);assert.equal((await call('/api/users','GET',undefined,freshCookie)).status,403);
 // Key generation rotation invalidates prior sessions without changing the
 // stable portal account identity that lifecycle ownership relies on.
 craw.prepare("UPDATE drive_access_keys SET created='generation-2' WHERE profile=?").run(profile);
 assert.equal((await call('/api/workspace','GET',undefined,freshCookie)).status,401);
 r=await beginKey();assert.equal(r.status,202);j=await r.json();const rotated=await call('/api/auth/key/verify','POST',{challenge:j.challenge,code:sends.at(-1).code});assert.equal(rotated.status,200);
 assert.equal(praw.prepare('SELECT id FROM portal_key_accounts WHERE drive_profile=?').get(profile).id,a.id);
 // A verified provider alias reconnect preserves the stable registered root
 // and portal identity, but old alias sessions cannot survive.
 const newProfile='googledrive_fixture_reconnected',oldCookie=rotated.headers.get('set-cookie').split(';')[0];
 const originalOwnerRef=praw.prepare('SELECT owner_ref FROM portal_key_accounts WHERE id=?').get(a.id).owner_ref;
 await applyRoster(cDB,{roster:[{id:newProfile,email,label:'Reconnected'}],drives:[{id:newProfile,email,label:'Reconnected',files:[]}]});
 craw.prepare('UPDATE drive_access_keys SET profile=? WHERE profile=?').run(newProfile,profile);
 craw.prepare('INSERT INTO monitor_permissions VALUES(?,?,?,?)').run(newProfile,email,'full',new Date().toISOString());
 assert.equal((await call('/api/workspace','GET',undefined,oldCookie)).status,401);
 r=await beginKey();assert.equal(r.status,202);j=await r.json();
 // Neither valid key proof nor an incorrect OTP is enough to reassign.
 assert.equal(praw.prepare('SELECT drive_profile FROM portal_key_accounts WHERE id=?').get(a.id).drive_profile,profile);
 assert.equal((await call('/api/auth/key/verify','POST',{challenge:j.challenge,code:sends.at(-1).code==='000000'?'111111':'000000'})).status,400);
 const reconnected=await call('/api/auth/key/verify','POST',{challenge:j.challenge,code:sends.at(-1).code});assert.equal(reconnected.status,200);
 const rebound=praw.prepare('SELECT id,drive_profile,owner_ref,access FROM portal_key_accounts WHERE id=?').get(a.id);
 assert.deepEqual({...rebound},{id:a.id,drive_profile:newProfile,owner_ref:originalOwnerRef,access:'read_only'});
 assert.equal(praw.prepare('SELECT COUNT(*) n FROM portal_key_sessions WHERE account_id=?').get(a.id).n,1);
 assert.equal((await call('/api/workspace','GET',undefined,oldCookie)).status,401);
 const newCookie=reconnected.headers.get('set-cookie').split(';')[0];
 assert.equal((await (await call('/api/workspace','GET',undefined,newCookie)).json()).access,'read_only');
 // Matching address or matching provider alias alone is NOT identity proof
 // if the registered root changes. Do not silently transfer access.
 craw.prepare("UPDATE drive_access_keys SET folder_id='other-root' WHERE profile=?").run(newProfile);
 assert.equal((await call('/api/workspace','GET',undefined,newCookie)).status,401);
 assert.equal((await beginKey()).status,401);
 assert.equal(praw.prepare('SELECT owner_ref FROM portal_key_accounts WHERE id=?').get(a.id).owner_ref,originalOwnerRef);
 sender='wrong@example.test';await assert.rejects(sendCode(env,'target@example.test','123456','login'),/Sender identity/);sender='youtube.pidailey@gmail.com';
 console.log('PASS: registered Drive key+OTP, fail closed, valid sender, fresh accounts, current grants, redaction, replay/race, revocation and key generation isolation.');
}finally{globalThis.fetch=realFetch;praw.close();craw.close()}
