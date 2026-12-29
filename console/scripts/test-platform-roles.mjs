// Exact legacy wire format + platform authority, exercised by real Worker fetch with two D1 databases.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../worker/index.js';
import {WorkflowSharedRuns} from '../worker/workflow-portal.js';
import {DELEGATED_CLAIM_SQL,DELEGATED_PREAPPLY_SQL} from '../worker/console-roles.js';
import {applyRoster} from '../worker/studio.js';
import {platformRoleFixture} from './platform-role-fixture.mjs';
const raw=new DatabaseSync(':memory:'),dir=new URL('../migrations/',import.meta.url);
for(const f of readdirSync(dir).filter(f=>f.endsWith('.sql')).sort())raw.exec(readFileSync(new URL(f,dir),'utf8'));
let afterRead=null,beforeWrite=null;
const DB={prepare(sql){const q=raw.prepare(sql),bind=(...v)=>({first:async()=>{const r=q.get(...v);afterRead?.(sql);return r},all:async()=>({results:q.all(...v)}),run:async()=>{beforeWrite?.(sql);return {meta:q.run(...v)}}});return {bind,...bind()}},batch:async items=>{raw.exec('BEGIN');try{const out=[];for(const s of items)out.push(await s.run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}};
const env={DB},hash=x=>createHash('sha256').update(x).digest('hex'),token=n=>Buffer.alloc(32,n).toString('base64url'),base='https://console.pidailey.workers.dev',admins='/api/platform/admins';
const profiles=['owner','writer','reader','user'].map(x=>({id:'googledrive_fixture_'+x,email:x+'@example.test',label:x}));
await applyRoster(DB,{roster:profiles,drives:[]});
const proofs=new Map();for(const [i,p] of profiles.entries()){
 const proof=token(i+11);proofs.set(p.id,proof);raw.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(p.id,p.email,hash(proof),'root-'+p.id,'file-'+p.id,'gen-'+p.id);
 raw.prepare("INSERT INTO monitor_permissions VALUES(?,?,?,?)").run(p.id,p.email,i===2?'read_only':'full',new Date().toISOString());
}
const [O,A,B,U]=profiles,fx=platformRoleFixture(env,raw,profiles,{owner:O}),rpc=new WorkflowSharedRuns({},env);
const call=(p,method='GET',data,cookie='',extra={})=>worker.fetch(new Request(base+p,{method,headers:{...(method==='POST'?{origin:base,'content-type':'application/json'}:{}),...(cookie?{cookie}:{}),...extra},body:data===undefined?undefined:JSON.stringify(data)}),env);
const login=async p=>{const res=await call('/auth/drive-unlock','POST',{email:p.email,proof:proofs.get(p.id)});assert.equal(res.status,200);return res.headers.get('set-cookie').split(';')[0]};
const [o,a,b,u]=await Promise.all(profiles.map(login));
const master=token(99);raw.prepare('INSERT INTO owner_sessions VALUES(?,?)').run(hash(master),Math.floor(Date.now()/1000)+300);const m='__Host-pidailey_key='+master;
const get=async (path,who,status=200)=>{const r=await call(path,'GET',undefined,who);assert.equal(r.status,status,path);return r.json()};
const dash=who=>get('/api/dashboard',who),id=p=>fx.map.get(p.id).id,change=(p,role,rev)=>({account_id:id(p),role,expected_revision:rev,confirmed:true});
const challenge=async(who,action,payload)=>{raw.prepare("DELETE FROM auth_rate WHERE id LIKE 'stepup:%'").run();return call('/api/security/step-up/challenge','POST',{action,payloadHash:hash(JSON.stringify(payload))},who)};
const action=async (payload,p=O,who=o)=>{const c=await challenge(who,admins,payload);if(c.status!==200)return c;const code=(await c.json()).challenge;return call(admins,'POST',payload,who,{'X-Console-Step-Up':code,'X-Console-Step-Up-Proof':proofs.get(p.id)})};
assert.deepEqual((await dash(o)).capabilities,{use_workspace:true,view_technical:true,manage_technical:true,manage_admins:true});
assert.equal((await dash(o)).platform_role,'owner');assert.equal((await dash(m)).platform_role,'admin');assert.equal((await dash(m)).can_admin_users,false);
for(const [who,wire] of [[a,'full'],[b,'read_only'],[u,'full']]){const v=await dash(who);assert.equal(v.platform_role,'user');assert.equal(v.role,wire);assert.equal(v.capabilities.use_workspace,true);assert.equal(v.capabilities.view_technical,false);assert.equal(v.monitorAccess,'none');await get('/api/reliability',who,403);await get(admins,who,403)}
assert.equal((await action(change(A,'admin',0),A,a)).status,403);
await get(admins,m,403);assert.equal((await call(admins,'POST',change(A,'admin',0),m)).status,403);
assert.equal((await call(admins,'POST',change(A,'admin',0),o)).status,403,'fresh Owner step-up is required');
const initial=await get(admins,o);assert.equal(initial.accounts.length,4);assert.equal(initial.next,null);assert(initial.accounts.every(r=>Object.keys(r).sort().join(',')==='email,id,platform_role,revision'));
assert.equal((await action(change(O,'admin',0))).status,403);assert.equal((await action({...change(A,'admin',0),role:'owner'})).status,400);
assert.equal((await action({...change(A,'admin',0),confirmed:false})).status,403);
const granted=await action(change(A,'admin',0));assert.equal(granted.status,200,await granted.clone().text());assert.deepEqual(await granted.json(),{ok:true,platform_role:'admin',revision:1});
assert.equal((await dash(a)).platform_role,'admin');assert.equal((await dash(a)).capabilities.manage_admins,false);await get('/api/reliability',a);await get(admins,a,403);
assert.equal((await action(change(B,'admin',0),A,a)).status,403);assert.equal((await action(change(A,'user',0))).status,409);
assert.equal((await action(change(B,'admin',0))).status,200);const reader=await dash(b);assert.equal(reader.platform_role,'admin');assert.equal(reader.role,'read_only');assert.equal(reader.monitorAccess,'read_only');assert.equal(reader.capabilities.manage_technical,true);
assert.equal((await call('/api/native-sync','POST',{source:'drive'},b)).status,403,'role does not widen an older read-only workflow or monitor-write grant');
assert.equal((await rpc.sharedResources({})),null);assert.equal((await rpc.platformPrincipal({})),null);
const liveBefore=raw.prepare('SELECT count(*) n FROM platform_admin_audit').get().n;
assert.throws(()=>raw.prepare('UPDATE platform_admin_audit SET enabled=0').run(),/immutable/);
const foreign=await call(admins,'POST',change(A,'user',1),o,{origin:'https://example.test'});assert.equal(foreign.status,403);assert.equal(raw.prepare('SELECT count(*) n FROM platform_admin_audit').get().n,liveBefore);
// A queued technical refresh is not a durable grant. The coordinator must use
// the live two-D1 check, and migration 0033 never promotes old unstamped work.
const queue=await call('/api/request','POST',{kind:'refresh',value:'accounts',profile:'workspace',confirmed:true},a);
assert.equal(queue.status,200,await queue.clone().text());const job=(await queue.json()).id;
const r=raw.prepare('SELECT * FROM requests WHERE id=?').get(job),claim='synthetic-claim-1';
assert.equal(JSON.parse(r.actor_platform).account,id(A));
assert.equal(await rpc.preapplyPlatformRefresh(job,claim),null);
assert(raw.prepare(DELEGATED_CLAIM_SQL).get(claim,r.id,r.profile,r.run,r.revision,r.kind,r.value,r.created,''));
assert.equal(raw.prepare(DELEGATED_PREAPPLY_SQL).get(job,claim),undefined,'old raw SQL does not authorize a pending technical refresh');
assert.equal((await rpc.preapplyPlatformRefresh(job,claim)).id,job);
assert.equal(await rpc.preapplyPlatformRefresh(job,'unrelated-claim'),null);
raw.prepare('UPDATE requests SET actor_platform=NULL WHERE id=?').run(job);
assert.equal(await rpc.preapplyPlatformRefresh(job,claim),null,'an old unstamped request cannot reach external dispatch');
raw.prepare('UPDATE requests SET actor_platform=? WHERE id=?').run(r.actor_platform,job);
assert.equal((await action(change(A,'user',1))).status,200);assert.equal((await dash(a)).platform_role,'user');await get('/api/reliability',a,403);
assert.equal(await rpc.preapplyPlatformRefresh(job,claim),null,'demoted same-session Admin loses delayed technical dispatch');
assert.equal((await action(change(A,'admin',2))).status,200);
assert.equal(await rpc.preapplyPlatformRefresh(job,claim),null,'a later regrant cannot revive old work');
// Portal account revision changes after the technical data read but before the browser receives it.
// The existing Console full grant and still-live cookie cannot release the privileged response.
afterRead=sql=>{if(sql.includes('COUNT(*) n FROM owner_sessions')){afterRead=null;fx.portal.prepare('UPDATE portal_key_accounts SET revision=revision+1 WHERE id=?').run(id(A))}};
const stale=await call('/api/reliability','GET',undefined,a);assert.equal(stale.status,403);assert(!Object.hasOwn(await stale.json(),'sessionInfo'));
assert.equal((await dash(a)).platform_role,'user');
raw.prepare('UPDATE drive_profiles SET active=0 WHERE id=?').run(B.id);assert.equal(raw.prepare('SELECT enabled FROM platform_admin_grants WHERE account_id=?').get(id(B)).enabled,0);
assert.equal(raw.prepare('SELECT count(*) n FROM platform_admin_audit').get().n,5);
assert.equal((await get(admins+'?after='+id(U),o)).accounts.some(x=>x.id===id(U)),false);
console.log('PASS platform roles: two real D1s; default User, explicitly granted Admin, sole linked Owner; role CAS, immutable audit, account ceilings, grant/revocation races, private monitor and no unauthenticated shared RPC');
