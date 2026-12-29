import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHmac,randomBytes,createHash} from 'node:crypto';
import {sessionHash} from '../worker/auth.js';
import {handlePlatformServices as handle,runPlatformSchedules} from '../worker/platform-services.js';

const sqlite=new DatabaseSync(':memory:');sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE portal_key_accounts(id TEXT PRIMARY KEY,status TEXT,access TEXT,revision INTEGER,email TEXT,drive_profile TEXT,owner_ref TEXT);");
sqlite.exec("CREATE TABLE portal_key_sessions(id TEXT PRIMARY KEY,account_id TEXT,key_created TEXT,expires INTEGER); CREATE TABLE portal_key_limits(bucket TEXT,window INTEGER,count INTEGER,PRIMARY KEY(bucket,window));");
const migration=readFileSync(new URL('../migrations/0024_platform_services.sql',import.meta.url),'utf8');sqlite.exec(migration);sqlite.exec(migration);
let beforeRun=null;
const make=sql=>{const stmt=sqlite.prepare(sql);const bind=(...args)=>({first:async()=>stmt.get(...args)??null,all:async()=>({results:stmt.all(...args)}),run:async()=>{if(beforeRun)beforeRun(sql);return {meta:{changes:stmt.run(...args).changes}}}});return {bind}};
const db={prepare:make};
const origin='https://portal.example.test',prefix='/api/platform';
function account(id){return {id,status:'approved',access:'full',revision:1,email:id+'@example.test',drive_profile:'googledrive_'+id,owner_ref:id==='a'?'a'.repeat(64):'b'.repeat(64),key_created:'verified-generation'}}
const a=account('a'),b=account('b'),owners=[a,b];for(const u of owners)sqlite.prepare('INSERT INTO portal_key_accounts VALUES (?,?,?,?,?,?,?)').run(u.id,u.status,u.access,u.revision,u.email,u.drive_profile,u.owner_ref);
let unavailable=false,checks=0;
const env={WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'9'.repeat(64),WORKFLOW_DB:db,CONSOLE_SHARED:{async workflowKeyGrant(binding){checks++;if(unavailable)return null;const o=owners.find(x=>x.email===binding.email&&x.drive_profile===binding.profile&&x.key_created===binding.keyCreated);return !o?null:{profile:o.drive_profile,email:o.email,keyCreated:o.key_created,ownerRef:o.owner_ref,access:o.access}}}};
const tokens=Object.fromEntries(owners.map(o=>[o.id,randomBytes(32).toString('base64url')]));
function login(u){sqlite.prepare('INSERT OR REPLACE INTO portal_key_sessions VALUES(?,?,?,?)').run(sessionHash(env,tokens[u.id]),u.id,u.key_created,Math.floor(Date.now()/1000)+365*86400)}
for(const u of owners)login(u);
const realNow=Date.now;const DAY=86400;let t=Math.floor(realNow()/1000/ DAY)*DAY+120;Date.now=()=>t*1000;
async function call(path,method='GET',value,acct=a,more={}){const opt={method,headers:{...(acct?.id?{cookie:'__Host-pidailey_workflow='+tokens[acct.id]}:{}),...(method!=='GET'?{'content-type':'application/json',origin}:{}),...more}};if(value!==undefined)opt.body=typeof value==='string'?value:JSON.stringify(value);const response=await handle(new Request(origin+prefix+path,opt),env,{account:acct});return {s:response.status,b:await response.json()}}
const submit=(id,input,service='text.stats',extra={})=>call('/jobs','POST',{idempotency_key:id,input,service,...extra});
const list=await call('/services');assert.equal(list.s,200);assert.equal(list.b.services.length,5);assert.deepEqual(list.b.triggers,['manual','daily_utc','webhook']);
assert.equal((await call('/services','GET',undefined,null)).s,401);
assert.equal((await call('/services','GET',undefined,{...a,status:'revoked'})).s,403);
assert.equal((await call('/jobs','POST',{service:'text.stats',input:'sample',idempotency_key:'cross-test1'},a,{origin:'https://other.example'})).s,403);
assert.equal((await call('/jobs','POST',{service:'text.stats',input:'sample',idempotency_key:'read-test1'},{...a,access:'read_only'})).s,403);
const initial=await submit('unit-test-1','Hello world');assert.equal(initial.s,201);assert.equal(initial.b.job.status,'completed');assert.deepEqual(initial.b.job.output,{words:2,characters:11,lines:1});
const repeat=await submit('unit-test-1','Hello world');assert.equal(repeat.s,200);assert.equal(repeat.b.replayed,true);assert.equal(repeat.b.job.id,initial.b.job.id);
assert.equal((await submit('unit-test-1','different')).s,409);
const concurrent=await Promise.all([submit('parallel-key1','A'),submit('parallel-key1','A')]);assert.equal(concurrent[0].b.job.id,concurrent[1].b.job.id);assert.deepEqual(concurrent.map(r=>r.b.replayed).sort(),[false,true]);
assert.equal((await call('/jobs/'+initial.b.job.id,'GET',undefined,b)).s,404);assert.deepEqual((await call('/jobs','GET',undefined,b)).b.jobs,[]);
assert.equal((await submit('projections',[{x:1,y:2},{y:3}],'json.project',{options:{fields:['x']}})).b.job.output[1].x,null);
const csv=await submit('csv-test-1',[{a:' =sum(1,2)',b:'a"b'},{a:-9,b:'two'}],'json.csv',{options:{fields:['a','b']}});
assert.equal(csv.b.job.output,`"a","b"\r\n"' =sum(1,2)","a""b"\r\n"-9","two"`);
assert.equal((await submit('bad-type-1',[])).b.job.status,'failed');assert.equal((await submit('too-long-input','k'.repeat(17000))).s,400);
assert.equal((await call('/jobs','POST',{idempotency_key:'own-storage',input:'no',service:'text.stats',account_id:'b'})).s,400);
const steps=[{id:'joined',service:'json.format',from:['one','two'],requires_approval:true},{id:'one',service:'text.stats'},{id:'two',service:'json.format',when:{step:'one',field:'words',equals:2}}];
const multi=await call('/jobs','POST',{idempotency_key:'graph-test-1',input:'two words',steps});assert.equal(multi.s,201);assert.equal(multi.b.job.status,'waiting_approval');assert.equal(multi.b.job.steps[0].status,'waiting_approval');assert.deepEqual(multi.b.job.steps.slice(1).map(x=>x.status),['completed','completed']);assert.equal(multi.b.job.output,null);
const approvalPath='/jobs/'+multi.b.job.id+'/approve',approval={revision:1,step_id:'joined'};
assert.equal((await call(approvalPath,'POST',approval,b)).s,404);assert.equal((await call(approvalPath,'POST',{...approval,revision:20})).s,409);
const finished=await call(approvalPath,'POST',approval);assert.equal(finished.s,200);assert.equal(finished.b.job.status,'completed');assert.equal(finished.b.job.revision,2);assert.equal(JSON.parse(finished.b.job.output).one.words,2);
assert.equal((await call(approvalPath,'POST',approval)).s,409);
const skip=await call('/jobs','POST',{idempotency_key:'cond-test-1',input:'one',steps});assert.equal(skip.b.job.status,'completed');assert.equal(skip.b.job.steps[0].status,'skipped');assert.equal(skip.b.job.output,null);
assert.equal((await call('/jobs','POST',{idempotency_key:'cycle-test-1',input:'one',steps:[{id:'x',service:'json.format',from:'y'},{id:'y',service:'json.format',from:'x'}]})).s,400);
const parallel=await call('/jobs','POST',{idempotency_key:'two-roots',input:'test',steps:[{id:'first',service:'text.stats'},{id:'second',service:'json.format'}]});assert.deepEqual(Object.keys(parallel.b.job.output).sort(),['first','second']);
const trBody={idempotency_key:'webhook-trigger-1',service:'text.stats',kind:'webhook',input:'sample'};
const tr=await call('/triggers','POST',trBody);assert.equal(tr.s,201);assert.match(tr.b.signing_secret,/^whsec_/);assert.equal(tr.b.trigger.enabled,true);
const tid=tr.b.trigger.id;const secret=Buffer.from(tr.b.signing_secret.slice(6),'base64');
assert.equal((await call('/triggers','POST',trBody)).b.signing_secret,undefined);assert(!JSON.stringify((await call('/triggers')).b).includes(tr.b.signing_secret));
const trrow=sqlite.prepare('SELECT * FROM platform_service_triggers WHERE id=?').get(tid);assert(!JSON.stringify(trrow).includes(tr.b.signing_secret));assert(!JSON.stringify(trrow).includes(secret.toString('base64')));
async function hook(eid,bytes,opts={}){
 const timestamp=String(opts.timestamp??t),sig=opts.signature??('v1,'+createHmac('sha256',secret).update(eid+'.'+timestamp+'.').update(bytes).digest('base64'));
 const req=new Request(origin+prefix+'/hooks/'+tid,{method:'POST',headers:{'content-type':'application/json','webhook-id':eid,'webhook-timestamp':timestamp,'webhook-signature':sig,...opts.headers},body:bytes});
 const r=await handle(req,env,{});return {s:r.status,b:await r.json()};
}
const bytes=JSON.stringify({input:'Signed event'}),received=await hook('message-123',bytes);assert.equal(received.s,202);assert.equal(received.b.accepted,true);assert(!('job' in received.b));
assert.equal((await hook('message-123',bytes)).b.replayed,true);
assert.equal((await hook('message-123',JSON.stringify({input:'changed'}))).s,409);assert.equal((await hook('message-124',bytes,{timestamp:t-301})).s,401);
const n=checks;assert.equal((await hook('message-125',bytes,{signature:'v1,invalid'})).s,401);assert.equal(checks,n);
unavailable=true;assert.equal((await hook('message-126',bytes)).s,403);unavailable=false;
// Authentic duplicate deliveries are bounded before any costly grant resolution.
t+=60;for(let i=0;i<60;i++)assert.equal((await hook('message-123',bytes)).b.replayed,true);
const limitedCalls=checks;assert.equal((await hook('message-123',bytes)).s,429);assert.equal(checks,limitedCalls);t+=60;
const daily=await call('/triggers','POST',{...trBody,kind:'daily_utc',idempotency_key:'schedule-1'});assert.equal(daily.s,201);assert.equal(daily.b.trigger.signing_secret,undefined);
assert.equal((await runPlatformSchedules(env,t*1000)).processed,0);t+=DAY;assert.equal((await runPlatformSchedules(env,t*1000)).processed,1);assert.equal((await runPlatformSchedules(env,t*1000)).processed,0);
const jobrows=await call('/jobs');const sj=jobrows.b.jobs.find(j=>j.trigger==='schedule');assert(sj);assert.equal((await call('/jobs/'+sj.id)).b.job.output.words,1);
unavailable=true;t+=DAY;assert.equal((await runPlatformSchedules(env,t*1000)).processed,0);unavailable=false;
assert.equal((await call('/triggers/'+tid+'/disable','POST',{revision:1},b)).s,404);
const disabled=await call('/triggers/'+tid+'/disable','POST',{revision:1});assert.equal(disabled.s,200);assert.equal(disabled.b.trigger.enabled,false);assert.equal((await hook('message-127',bytes)).s,404);
// After missing three schedule ticks, only the current UTC day is admitted.
const prior=sqlite.prepare("SELECT COUNT(*) AS n FROM platform_service_jobs WHERE trigger_kind='schedule'").get().n;
t+=3*DAY;assert.equal((await runPlatformSchedules(env,t*1000)).processed,1);
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM platform_service_jobs WHERE trigger_kind='schedule'").get().n,prior+1);
assert.equal((await runPlatformSchedules(env,(t-2*DAY)*1000)).processed,0);
// One signed trigger cannot read another creator's job or retrieve any job body.
assert.equal((await call('/jobs/'+received.b.job_id,'GET',undefined,b)).s,404);
// Final-commit guards observe a logout after the prior successful live grant
// read. No business row is changed by that delayed, now invalid request.
const delSession=()=>sqlite.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(sessionHash(env,tokens.a));
const beforeMutation=(prefix,cb)=>{beforeRun=q=>{if(q.startsWith(prefix)){beforeRun=null;cb()}}};
const count=(table)=>sqlite.prepare('SELECT COUNT(*) AS n FROM '+table).get().n;
let size=count('platform_service_jobs');beforeMutation('INSERT INTO platform_service_jobs',delSession);
assert.equal((await submit('logout-job','x')).s,403);assert.equal(count('platform_service_jobs'),size);login(a);
size=count('platform_service_triggers');beforeMutation('INSERT INTO platform_service_triggers',delSession);
assert(![200,201].includes((await call('/triggers','POST',{...trBody,idempotency_key:'logout-create'})).s));assert.equal(count('platform_service_triggers'),size);login(a);
const waiting=await call('/jobs','POST',{idempotency_key:'logout-approve',input:'safe',steps:[{id:'hold',service:'text.stats',requires_approval:true}]});
beforeMutation('UPDATE platform_service_jobs SET revision',delSession);
assert.equal((await call('/jobs/'+waiting.b.job.id+'/approve','POST',{revision:1,step_id:'hold'})).s,409);
assert.equal(sqlite.prepare('SELECT revision FROM platform_service_jobs WHERE id=?').get(waiting.b.job.id).revision,1);login(a);
beforeMutation('UPDATE platform_service_triggers SET enabled=0',delSession);
assert.equal((await call('/triggers/'+daily.b.trigger.id+'/disable','POST',{revision:1})).s,409);
assert.equal(sqlite.prepare('SELECT enabled FROM platform_service_triggers WHERE id=?').get(daily.b.trigger.id).enabled,1);login(a);
// A different session may still exist for the same human; it cannot rescue a
// mutation bound to a session that was closed while the body was arriving.
const extraToken=randomBytes(32).toString('base64url');sqlite.prepare('INSERT INTO portal_key_sessions VALUES (?,?,?,?)').run(sessionHash(env,extraToken),a.id,a.key_created,t+DAY);
const delayed=new ReadableStream({pull(controller){delSession();controller.enqueue(new TextEncoder().encode(JSON.stringify({idempotency_key:'slow-request',service:'text.stats',input:'x'})));controller.close()}});
const late=await handle(new Request(origin+prefix+'/jobs',{method:'POST',duplex:'half',headers:{origin,cookie:'__Host-pidailey_workflow='+tokens.a,'content-type':'application/json'},body:delayed}),env,{account:a});
assert.equal(late.status,403);assert.equal(sqlite.prepare("SELECT 1 FROM platform_service_jobs WHERE request_key='manual:slow-request'").get(),undefined);login(a);
// Two independent native asynchronous checksums may be combined into a join.
const digestGraph=await call('/jobs','POST',{idempotency_key:'digest-graph',input:'fixture',steps:[{id:'l',service:'text.sha256'},{id:'r',service:'text.sha256'},{id:'out',service:'json.format',from:['l','r']}]});
const digest=createHash('sha256').update('fixture').digest('hex');assert.deepEqual(JSON.parse(digestGraph.b.job.output),{l:digest,r:digest});
// Disabling a delegate between authorization and the guarded job insertion
// must leave no new trigger execution.
const bDaily=await call('/triggers','POST',{...trBody,kind:'daily_utc',idempotency_key:'disable-race'},b);assert.equal(bDaily.s,201);t+=DAY;
await call('/triggers/'+daily.b.trigger.id+'/disable','POST',{revision:1});
beforeMutation('INSERT INTO platform_service_jobs',()=>sqlite.prepare('UPDATE platform_service_triggers SET enabled=0,revision=revision+1 WHERE id=?').run(bDaily.b.trigger.id));
assert.equal((await runPlatformSchedules(env,t*1000)).processed,0);
assert.equal(sqlite.prepare('SELECT 1 FROM platform_service_jobs WHERE trigger_id=?').get(bDaily.b.trigger.id),undefined);
// Rebind the same account ID to a different private owner. The bound rows do
// not become visible to the replacement identity, including idempotent keys.
const replacement={...b,owner_ref:'c'.repeat(64)},oldJob=await call('/jobs','POST',{idempotency_key:'reuse-linked-key',service:'text.stats',input:'old private data'},b);
sqlite.prepare('UPDATE portal_key_accounts SET owner_ref=? WHERE id=?').run(replacement.owner_ref,b.id);
owners[1]=replacement;
assert.deepEqual((await call('/jobs','GET',undefined,replacement)).b.jobs,[]);assert.equal((await call('/jobs/'+oldJob.b.job.id,'GET',undefined,replacement)).s,404);
assert.deepEqual((await call('/triggers','GET',undefined,replacement)).b.triggers,[]);
const newJob=await call('/jobs','POST',{idempotency_key:'reuse-linked-key',service:'text.stats',input:'new'},replacement);assert.equal(newJob.s,201);assert.notEqual(newJob.b.job.id,oldJob.b.job.id);
sqlite.prepare("UPDATE portal_key_accounts SET status='revoked',revision=2 WHERE id='a'").run();
assert.equal(sqlite.prepare("SELECT enabled FROM platform_service_triggers WHERE id=?").get(daily.b.trigger.id).enabled,0);assert.equal((await runPlatformSchedules(env,t*1000)).processed,0);
assert.equal((await submit('outdated-grant','old')).s,403);
// Results are no longer readable after seven days; cleanup never exposes them.
t+=8*DAY;assert.equal((await call('/jobs/'+newJob.b.job.id,'GET',undefined,replacement)).s,404);
assert.deepEqual((await call('/jobs','GET',undefined,replacement)).b.jobs,[]);await runPlatformSchedules(env,t*1000);
assert.equal(sqlite.prepare('SELECT 1 FROM platform_service_jobs WHERE id=?').get(newJob.b.job.id),undefined);
for(let i=0;i<64;i++){const r=await call('/jobs','POST',{idempotency_key:'daily-limit-'+i,service:'text.stats',input:'a'},replacement);assert.equal(r.s,201)}
assert.equal((await call('/jobs','POST',{idempotency_key:'daily-limit-extra',service:'text.stats',input:'a'},replacement)).s,429);
const okReplay=await call('/jobs','POST',{idempotency_key:'daily-limit-1',service:'text.stats',input:'a'},replacement);assert.equal(okReplay.s,200);assert.equal(okReplay.b.replayed,true);
for(let i=0;i<6;i++){const r=await call('/triggers','POST',{...trBody,kind:'daily_utc',idempotency_key:'scheduler-cap-'+i},replacement);assert.equal(r.s,201)}
assert.equal((await call('/triggers','POST',{...trBody,kind:'daily_utc',idempotency_key:'scheduler-cap-extra'},replacement)).s,409);
Date.now=realNow;sqlite.close();console.log('Platform private services: REST, durable replay, DAG joins/conditions/approval, signed webhooks, UTC schedules, revocation and isolation passed.');
