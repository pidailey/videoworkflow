import './test-profile.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import portal from '../worker/index.js';
import consoleWorker from '../../console/worker/index.js';
import {WorkflowSharedRuns,projectSharedRuns,portalAdminApi} from '../../console/worker/workflow-portal.js';
import {sendCode} from '../worker/mail.js';
import {currentRun} from '../../console/scripts/current-run-fixture.mjs';
import {hashPassword,PASSWORD_ITERATIONS} from '../worker/crypto.js';
await import('./test-auth-retries.mjs');
assert.equal(PASSWORD_ITERATIONS,600000);
assert.equal(await hashPassword('Synthetic-password-012345','0123456789abcdef0123456789abcdef','a'.repeat(64)),'f5b4c8363c09dd525f6bf4dc32d92e1e73d032dddc3c01253462be37e7373ecb','six sequential native stages match independent vector');
const origin='https://workflow.example.test',consoleOrigin='https://console.pidailey.workers.dev';
function binding(raw){return {prepare(sql){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>raw.prepare(sql).get(...params)??null,all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}),_run:()=>({success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return make()},async batch(stmts){raw.exec('BEGIN');try{let out=[];for(let s of stmts)out.push(s._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}}}
const praw=new DatabaseSync(':memory:');praw.exec(readFileSync(new URL('../migrations/0001_portal.sql',import.meta.url),'utf8'));praw.exec(readFileSync(new URL('../migrations/0003_portal_access.sql',import.meta.url),'utf8'));praw.exec(readFileSync(new URL('../migrations/0005_portal_access_audit.sql',import.meta.url),'utf8'));praw.exec(readFileSync(new URL('../migrations/0007_signup_attempts.sql',import.meta.url),'utf8'));const pDB=binding(praw);
const craw=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../../console/migrations/',import.meta.url)).sort())craw.exec(readFileSync(new URL('../../console/migrations/'+f,import.meta.url),'utf8'));const cDB=binding(craw);
const now=()=>Math.floor(Date.now()/1000),sha=x=>createHash('sha256').update(x).digest('hex');
const master=Buffer.alloc(32,17).toString('base64url'),ownerId=sha(master),owner={scope:'owner',id:ownerId,role:'full',profile:null};craw.prepare('INSERT INTO owner_sessions(id,expires) VALUES(?,?)').run(ownerId,now()+3600);
const cenv={DB:cDB,WORKFLOW_DB:pDB};
const demo=currentRun({run:'demo-run',topic:'private title',format:'short',revision:9,doneThrough:'01-reference'});
// The complete current graph is required at both projection boundaries. Seed
// raw private fields and a non-authoritative agent hint to verify redaction.
demo.steps['01-reference'].artifact='PRIVATE_FILE';
demo.steps['03-production'].agent='SECRET_AGENT';demo.steps['03-production'].note='SECRET_INFO';
demo.manual_assignments['03-production']=null;demo.assignment_log=demo.assignment_log.filter(a=>a.step!=='03-production');
demo.ownerEmail='private@example.test';demo.media='https://drive.google.com/secret';
craw.prepare('INSERT INTO workspace(id,payload,updated) VALUES(?,?,?)').run('workflow',JSON.stringify({runs:[demo]}),new Date().toISOString());
const shared=new WorkflowSharedRuns({},cenv);
let sends=[],allowSend=true,sender='youtube.pidailey@gmail.com';const realFetch=globalThis.fetch;
globalThis.fetch=async(url,opts)=>{assert.match(String(url),/^https:\/\/backend\.composio\.dev\/api\/v3\.1\/tools\/execute\/(GMAIL_GET_PROFILE|GMAIL_SEND_EMAIL)$/);let req=JSON.parse(opts.body);assert.equal(req.connected_account_id,'fixture-connection');assert.equal(req.user_id,'fixture-user');if(String(url).endsWith('GMAIL_GET_PROFILE'))return Response.json({successful:true,data:{emailAddress:sender}});assert.equal(req.arguments.from_email,'youtube.pidailey@gmail.com');assert.equal(req.arguments.extra_recipients,undefined);assert.equal(req.arguments.include_signature,false);assert.equal(req.arguments.is_html,true);assert.equal(req.arguments.subject,'Pidailey Workflow verification code');assert.match(req.arguments.body,/Pidailey Workflow/);assert.doesNotMatch(req.arguments.body,/Subhajit Workflow/);assert.match(req.arguments.body,/<table[^>]*role="presentation"/);assert.match(req.arguments.body,/https:\/\/workflow\.pidailey\.workers\.dev\/brand\.png/);assert.match(req.arguments.body,/#000000/);assert.match(req.arguments.body,/Expires in 10 minutes/);if(!allowSend)return Response.json({successful:false,error:'fixture offline'});let m=req.arguments.body.match(/code is: (\d{6})/);assert(m);sends.push({email:req.arguments.recipient_email,code:m[1],text:req.arguments.body});return Response.json({successful:true,data:{id:'fixture-sent'}})};
const env={WORKFLOW_DB:pDB,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'a3'.repeat(32),WORKFLOW_EMAIL_AUTH_ENABLED:'true',WORKFLOW_COMPOSIO_API_KEY:'fixture-key-not-real',WORKFLOW_COMPOSIO_USER_ID:'fixture-user',WORKFLOW_GMAIL_CONNECTION_ID:'fixture-connection',CONSOLE_SHARED:shared};
function call(path,method='GET',body,session,opts={}){return portal.fetch(new Request(origin+path,{method,headers:{...(method==='POST'?{'content-type':'application/json',origin}:{}),'CF-Connecting-IP':'192.0.2.1',...(session?{cookie:session}:{}),...opts},body:body===undefined?undefined:JSON.stringify(body)}),env)}
function admin(path='/api/workflow-portal/users',method='GET',body,who='__Host-pidailey_key='+master,opts={}){return consoleWorker.fetch(new Request(consoleOrigin+path,{method,headers:{...(method==='POST'?{'content-type':'application/json',origin:consoleOrigin}:{}),...(who?{cookie:who}:{}),...opts},body:body===undefined?undefined:JSON.stringify(body)}),cenv)}
const pass='test-only long password 789',email='viewer@example.test';
try{
 const page=await call('/');assert.equal(page.status,200);assert.match(await page.text(),/Log in/);assert.equal((await call('/api/workspace')).status,401);
 assert.equal((await call('/api/workspace','GET',undefined,'__Host-pidailey_key='+master)).status,401,'master cookie cannot sign into portal');
 assert.equal((await call('/api/auth/signup','POST',{email,password:pass},undefined,{origin:'https://example.test'})).status,403);assert.equal(sends.length,0);
 env.WORKFLOW_EMAIL_AUTH_ENABLED='false';assert.equal((await call('/api/auth/signup','POST',{email,password:pass})).status,503);env.WORKFLOW_EMAIL_AUTH_ENABLED='true';
 let r=await call('/api/auth/signup','POST',{email,password:pass});assert.equal(r.status,202);let j=await r.json();assert.equal(sends.length,1);assert.equal(sends[0].email,email);assert(!JSON.stringify(j).includes(sends[0].code));assert.equal(praw.prepare('SELECT COUNT(*) n FROM portal_accounts').get().n,0);
 let code=sends[0].code;assert.equal((await call('/api/auth/verify','POST',{challenge:j.challenge,code:code==='000000'?'111111':'000000'})).status,400);assert.equal(praw.prepare('SELECT attempts FROM portal_challenges').get().attempts,1);
 let pair=await Promise.all([call('/api/auth/verify','POST',{challenge:j.challenge,code}),call('/api/auth/verify','POST',{challenge:j.challenge,code})]);assert.deepEqual(pair.map(x=>x.status).sort(),[200,400]);let first=pair.find(x=>x.status===200);let session=first.headers.get('set-cookie').split(';')[0];assert.match(first.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);assert(!JSON.stringify(praw.prepare('SELECT * FROM portal_accounts').get()).includes(pass));assert.equal(praw.prepare('SELECT COUNT(*) n FROM portal_sessions').get().n,1);
 let pending=await(await call('/api/workspace','GET',undefined,session)).json();assert.equal(pending.status,'pending');assert.equal(pending.access,'none');assert.equal((await call('/api/resources','GET',undefined,session)).status,403);assert.deepEqual(pending.runs,[]);
 assert.equal((await admin(undefined,'GET',undefined,'')).status,401);assert.equal((await admin(undefined,'POST',{action:'approve',confirmed:true,id:'A'.repeat(22),revision:1},undefined,{origin:'https://evil.test'})).status,403);
 let approvedList=await admin();assert.equal(approvedList.status,200);let l=await approvedList.json();assert.equal(l.accounts.length,1);const a=l.accounts[0];assert.equal(a.status,'pending');assert.deepEqual(Object.keys(a).sort(),['access','created','email','id','revision','status','updated']);
 assert.equal((await portalAdminApi(new Request(consoleOrigin+'/api/workflow-portal/users'),cenv,{scope:'drive',role:'full',id:'a'.repeat(64)},null)).status,403);
 r=await admin(undefined,'POST',{id:a.id,action:'approve',revision:a.revision,confirmed:true,access:'read_only'});assert.equal(r.status,200);
 const summary=await(await call('/api/workspace','GET',undefined,session)).json();assert.equal(summary.status,'approved');assert.equal(summary.access,'read_only');assert.equal((await call('/api/resources','GET',undefined,session)).status,403);assert.deepEqual(summary.runs,[{name:'demo-run',format:'short',version:7,revision:9,steps:[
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
  env.CONSOLE_SHARED={listSharedRuns:async()=>({runs:[{name:'retired',format:'short',version,revision:9,private_receipt:'DO_NOT_COPY',steps:[{id:'01-reference',state:'pending',agent:'ChatGPT',assignment_mode:'manual_external',receipt:'SECRET'}]}]})};
  const retired=await call('/api/workspace','GET',undefined,session);assert.equal(retired.status,503);assert(!/SECRET|DO_NOT_COPY|retired/.test(await retired.text()));
 }
 const runV9={name:'native-current',format:'clip',version:9,revision:2,private_receipt:'DO_NOT_COPY',steps:[
  {id:'01-autoclip',state:'pending',agent:'Muse',required_agent:'Muse',deps:[],assignment_mode:'manual_external',receipt:'PRIVATE_NATIVE'},
  {id:'02-upload',state:'pending',agent:'Claude',required_agent:'Claude',deps:['01-autoclip'],assignment_mode:'fake'}
 ]};
 env.CONSOLE_SHARED={listSharedRuns:async()=>({runs:[runV9]})};
 const currentWorkspace=await call('/api/workspace','GET',undefined,session);assert.equal(currentWorkspace.status,200);const currentView=await currentWorkspace.json();
 assert.deepEqual(currentView.runs,[{name:'native-current',format:'clip',version:9,revision:2,steps:[
  {id:'01-autoclip',state:'pending',agent:'Muse',required_agent:'Muse',deps:[],assignment_mode:'manual_external'},
  {id:'02-upload',state:'pending',agent:'Claude',required_agent:'Claude',deps:['01-autoclip']}
 ]}]);
 assert(!/PRIVATE_NATIVE|DO_NOT_COPY|fake/.test(JSON.stringify(currentView)));
 runV9.steps[0].state='skipped';assert.equal((await call('/api/workspace','GET',undefined,session)).status,503,'required current intake cannot be skipped');
 runV9.steps[0].state='pending';runV9.steps[0].agent='Gemini';assert.equal((await call('/api/workspace','GET',undefined,session)).status,503,'wrong fixed role fails closed');
 runV9.steps[0].agent='Muse';runV9.steps[1].deps=[];assert.equal((await call('/api/workspace','GET',undefined,session)).status,503,'wrong current dependency fails closed');
 runV9.steps[1].deps=['01-autoclip'];runV9.steps.pop();assert.equal((await call('/api/workspace','GET',undefined,session)).status,503,'missing current stage fails closed');
 env.CONSOLE_SHARED=shared;
 assert.equal((await admin(undefined,'POST',{id:a.id,action:'revoke',revision:a.revision,confirmed:true})).status,409);
 assert.equal((await call('/api/resources')).status,401);
 const change=(revision,access)=>admin(undefined,'POST',{id:a.id,action:'access',revision,confirmed:true,access});
 assert.equal((await change(2,'root')).status,400);
 assert.equal((await change(1,'full')).status,409);
 assert.equal((await change(2,'full')).status,200);
 assert.deepEqual(await (await call('/api/resources','GET',undefined,session)).json(),{status:'pending'});
 craw.prepare('INSERT INTO workspace(id,payload,updated) VALUES(?,?,?)').run('cloudflare_stats',JSON.stringify({status:'ok',checkedAt:'2026-12-26T00:00:00Z',workers:{count:3,today:{requests:42,cost:100},items:[{name:'PRIVATE_NAME',url:'https://private.example.test'}]},d1:{count:2,storageBytes:1024,items:[{name:'PRIVATE_DB'}]},deployments:[{at:'2026-12-26T00:00:00Z',source:'api',message:'PRIVATE_NOTE'}],cron:[{schedule:'0 * * * *'}],sources:{provider:'Direct scoped metadata API'},composioUsage:{secret:'PRIVATE'}}),'2026-12-26T00:00:01Z');
 const result=await (await call('/api/resources','GET',undefined,session)).json();assert.equal(result.status,'ok');assert.deepEqual(result.workers,{count:3,today:{requests:42}});assert.deepEqual(result.d1,{count:2,storageBytes:1024});assert.deepEqual(result.cron,{count:1});assert(!JSON.stringify(result).includes('PRIVATE'));assert(!JSON.stringify(result).includes('https:'));assert(!('sources' in result));
 // Role mutation during a service call must reject the snapshot even when it was initially authorized.
 env.CONSOLE_SHARED={sharedResources:async()=>{assert.equal((await change(3,'none')).status,200);return {status:'ok',workers:{count:1}}}};
 assert.equal((await call('/api/resources','GET',undefined,session)).status,403);env.CONSOLE_SHARED=shared;
 assert.deepEqual((await (await call('/api/workspace','GET',undefined,session)).json()).runs,[]);
 assert.equal((await call('/api/resources','GET',undefined,session)).status,403);
 assert.equal((await change(4,'read_only')).status,200);
 env.CONSOLE_SHARED={listSharedRuns:async()=>{assert.equal((await change(5,'none')).status,200);return {runs:[{name:'demo',steps:[]}]}}};
 assert.equal((await call('/api/workspace','GET',undefined,session)).status,403);env.CONSOLE_SHARED=shared;
 assert.equal((await change(6,'read_only')).status,200);

 // Signup never resets an existing password; wrong login never sends a code.
 praw.prepare('DELETE FROM portal_limits').run();let duplicate=await call('/api/auth/signup','POST',{email,password:'different secure password'});assert.equal(duplicate.status,202);assert.equal(sends.length,1);assert.equal((await call('/api/auth/login','POST',{email,password:'incorrect secure password'})).status,202);assert.equal(sends.length,1);
 // Strict CLI login is opt-in with fixed codes, no private account fields,
 // and keeps browser/signup behavior, CSRF, OTP and owner checks unchanged.
 const strict={'x-pidailey-login-mode':'strict'};
 const invalidPair={error:'INVALID_CREDENTIALS'};
 praw.prepare('DELETE FROM portal_limits').run();
 const beforeInvalid=praw.prepare('SELECT COUNT(*) n FROM portal_challenges').get().n;
 for(const [payload,error] of [[{email,password:'incorrect secure password'},'INCORRECT_PASSWORD'],[{email:'missing@example.test',password:pass},'EMAIL_NOT_REGISTERED']]){
  const failure=await call('/api/auth/login','POST',payload,undefined,strict);
  assert.equal(failure.status,401);assert.deepEqual(await failure.json(),{error});
  assert.equal(failure.headers.get('cache-control'),'no-store');assert.equal(failure.headers.get('set-cookie'),null);
 }
 assert.equal(sends.length,1);assert.equal(praw.prepare('SELECT COUNT(*) n FROM portal_challenges').get().n,beforeInvalid);
 assert.equal((await call('/api/auth/login','POST',{email,password:pass},undefined,{...strict,origin:'https://evil.test'})).status,403);
 assert.equal((await call('/api/auth/signup','POST',{email,password:pass},undefined,strict)).status,202);
 praw.prepare('DELETE FROM portal_limits').run();
 r=await call('/api/auth/login','POST',{email,password:pass},undefined,strict);assert.equal(r.status,202);j=await r.json();assert.equal(sends.length,2);assert.match(sends[1].text,/sign-in/);assert.equal((await call('/api/auth/verify','POST',{challenge:j.challenge,code:sends[1].code})).status,200);
 let replay=await call('/api/auth/verify','POST',{challenge:j.challenge,code:sends[1].code});assert.equal(replay.status,400);
 r=await admin(undefined,'POST',{id:a.id,action:'revoke',revision:7,confirmed:true});assert.equal(r.status,200);assert.equal((await call('/api/workspace','GET',undefined,session)).status,401);assert.equal(praw.prepare('SELECT COUNT(*) n FROM portal_sessions').get().n,0);
 praw.prepare('DELETE FROM portal_limits').run();
 let revoked=await call('/api/auth/login','POST',{email,password:pass},undefined,strict);assert.equal(revoked.status,401);assert.deepEqual(await revoked.json(),invalidPair);assert.equal(sends.length,2);
 for(let i=0;i<2;i++){let rejected=await call('/api/auth/login','POST',{email,password:pass},undefined,strict);assert.equal(rejected.status,401);assert.deepEqual(await rejected.json(),invalidPair)}
 assert.equal((await call('/api/auth/login','POST',{email,password:pass},undefined,strict)).status,429);assert.equal(sends.length,2);
 // Explicit reapproval permits a new credential+OTP login, never old cookies.
 assert.equal((await admin(undefined,'POST',{id:a.id,action:'approve',access:'read_only',revision:8,confirmed:true})).status,200);
 assert.equal((await call('/api/workspace','GET',undefined,session)).status,401);
 assert.equal(praw.prepare('SELECT COUNT(*) n FROM portal_sessions WHERE account_id=?').get(a.id).n,0);
 praw.prepare('DELETE FROM portal_limits').run();
 r=await call('/api/auth/login','POST',{email,password:pass},undefined,strict);assert.equal(r.status,202);j=await r.json();assert.equal(sends.length,3);
 const freshLogin=await call('/api/auth/verify','POST',{challenge:j.challenge,code:sends[2].code});assert.equal(freshLogin.status,200);
 const freshCookie=freshLogin.headers.get('set-cookie').split(';')[0];assert.notEqual(freshCookie,session);
 const freshWorkspace=await (await call('/api/workspace','GET',undefined,freshCookie)).json();assert.equal(freshWorkspace.access,'read_only');
 assert.equal((await call('/api/workspace','GET',undefined,session)).status,401);
 assert.equal((await call('/api/users','GET',undefined,freshCookie)).status,403);

 praw.prepare('DELETE FROM portal_limits').run();r=await call('/api/auth/signup','POST',{email:'other@example.test',password:pass});let other=await r.json();let wrong=sends.at(-1).code==='111111'?'222222':'111111';for(let i=0;i<10;i++)assert.equal((await call('/api/auth/verify','POST',{challenge:other.challenge,code:wrong})).status,400);const exhausted=await call('/api/auth/verify','POST',{challenge:other.challenge,code:sends.at(-1).code});assert.equal(exhausted.status,429);assert.equal(exhausted.headers.get('retry-after'),'600');
 sender='wrong@example.test';await assert.rejects(sendCode(env,'target@example.test','123456','signup'),/Sender identity/);sender='youtube.pidailey@gmail.com';
 console.log('PASS: isolated portal signup + login OTP, fail closed when unconfigured, verified sender, password hash, no pre-approval runs, Full-role approval, redaction, bounded attempts, replay/race, revocation and scope isolation.');
}finally{globalThis.fetch=realFetch;praw.close();craw.close()}
