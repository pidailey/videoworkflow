import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import portal from '../worker/index.js';
import consoleWorker from '../../console/worker/index.js';
import {applyRoster} from '../../console/worker/studio.js';
import {sessionHash} from '../worker/auth.js';
const ownerEmail='owner@example.test',ownerProfile='googledrive_fixture_owner',ownerRef=createHash('sha256').update(JSON.stringify(['workflow-run-creator-v1','folder-0',ownerEmail])).digest('hex');
const fixtureOwner=p=>p===ownerProfile?ownerRef:createHash('sha256').update('fixture-owner:'+p).digest('hex');
const hash=x=>createHash('sha256').update(x).digest('hex'),token=n=>Buffer.alloc(32,n).toString('base64url'),id=n=>Buffer.alloc(16,n).toString('base64url'),now=()=>Math.floor(Date.now()/1000);
const p=new DatabaseSync(':memory:'),c=new DatabaseSync(':memory:');
function migrate(db,url){for(const f of readdirSync(url).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL(f,url),'utf8'))}
migrate(p,new URL('../migrations/',import.meta.url));migrate(c,new URL('../../console/migrations/',import.meta.url));
let beforeInsert=null;
function binding(raw){return {prepare(sql){const make=(params=[])=>({bind(...a){return make(a)},first:async()=>{if(raw===p&&sql.startsWith('INSERT INTO portal_key_access_actions')&&beforeInsert){const callback=beforeInsert;beforeInsert=null;await callback()}return raw.prepare(sql).get(...params)??null},all:async()=>({results:raw.prepare(sql).all(...params)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}),_run:()=>({meta:{changes:Number(raw.prepare(sql).run(...params).changes)}})});return make()},async batch(items){raw.exec('BEGIN');try{const out=items.map(x=>x._run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}}}
const pdb=binding(p),cdb=binding(c),origin='https://workflow.example.test',consoleOrigin='https://console.pidailey.workers.dev',env={WORKFLOW_DB:pdb,WORKFLOW_OWNER_EMAIL:ownerEmail,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'ab'.repeat(32),CONSOLE_SHARED:{workflowKeyGrant:async b=>b.keyCreated==='fixture-generation'&&b.profile.startsWith('googledrive_')?{...b,ownerRef:fixtureOwner(b.profile),access:'full'}:null}},cenv={DB:cdb,WORKFLOW_DB:pdb,WORKFLOW_OWNER_EMAIL:ownerEmail};
const fixture=(n,status,access)=>{const account=id(n),email=n===1?ownerEmail:'account'+n+'@example.test',profile=n===1?ownerProfile:'googledrive_'+account;p.prepare('INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,revision,created,updated,access) VALUES(?,?,?,?,?,1,?,?,?)').run(account,email,profile,fixtureOwner(profile),status,now(),now(),access);if(status!=='revoked')p.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sessionHash(env,token(n)),account,'fixture-generation',now()+3600,now());return {id:account,session:'__Host-pidailey_workflow='+token(n),email}};
let full=fixture(1,'approved','full'),read=fixture(2,'approved','read_only'),none=fixture(3,'approved','none'),pending=fixture(4,'pending','none'),second=fixture(5,'revoked','none'),third=fixture(6,'revoked','none'),restored=fixture(8,'revoked','none');
const request=(path,method,body,session,headers={})=>portal.fetch(new Request(origin+path,{method,headers:{...(method==='POST'?{origin,'content-type':'application/json'}:{}),...(session?{cookie:session}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)}),env);
const action=(target,access='full',revision=1,kind='approve')=>({id:target.id,action:kind,revision,confirmed:true,...(kind==='revoke'?{}:{access})});
const admin=(account,method='GET',body,query='',headers={})=>request('/api/users'+query,method,body,account?.session,headers);
assert.equal((await admin(null)).status,401);
for(const invalid of [undefined,'', 'OWNER@example.test',' owner@example.test','not-an-address']){env.WORKFLOW_OWNER_EMAIL=invalid;assert.equal((await admin(full)).status,403);assert.equal((await admin(full,'POST',action(second))).status,403)}env.WORKFLOW_OWNER_EMAIL=ownerEmail;
for(const a of [read,none,pending]){assert.equal((await admin(a)).status,403);assert.equal((await admin(a,'POST',action(second))).status,403)}
let list=await (await admin(full,'GET',undefined,'?status=pending')).json();
assert.equal(list.pendingCount,1);assert.equal(list.accounts.length,1);assert(list.accounts.every(a=>a.status==='pending'));
assert(!JSON.stringify(list).includes('fixture-hash'));assert(!JSON.stringify(list).includes('password'));
assert.equal((await admin(full,'GET',undefined,'?status=other')).status,400);
assert.equal((await admin(full,'POST',action(second), '',{origin:'https://evil.test'})).status,403);
assert.equal((await admin(full,'POST',{...action(second),confirmed:false})).status,400);
assert.equal((await admin(full,'POST',action(pending))).status,409,'untouched onboarding is not manually approved');
let r=await admin(full,'POST',action(restored));assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,status:'approved',access:'full',revision:2});
assert.equal((await admin(restored)).status,401,'restored account cannot resurrect prior sessions');p.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sessionHash(env,token(8)),restored.id,'fixture-generation',now()+3600,now());assert.equal((await admin(restored)).status,403,'newly Full restored cannot manage users');assert.equal((await admin(restored,'POST',action(second))).status,403);
assert.equal((await admin(full,'POST',action(pending))).status,409);
assert.equal((await(await admin(full,'GET',undefined,'?status=pending')).json()).pendingCount,1);
// Simulate actor losing Full between preflight and atomic target action. The
// D1 guard must reject the mutation, not merely reject the returned response.
beforeInsert=()=>p.prepare("UPDATE portal_key_accounts SET access='read_only',revision=revision+1 WHERE id=?").run(full.id);
assert.equal((await admin(full,'POST',action(second))).status,403);
assert.equal(p.prepare('SELECT status FROM portal_key_accounts WHERE id=?').get(second.id).status,'revoked');
assert.equal(p.prepare('SELECT COUNT(*) n FROM portal_key_access_actions').get().n,1);
p.prepare('UPDATE portal_key_accounts SET access=?,revision=revision+1 WHERE id=?').run('full',full.id);r=await admin(full,'POST',action(second,'read_only'));assert.equal(r.status,200);
assert.equal((await admin(second)).status,401);
const own=await admin(full,'POST',action(restored,'read_only',2,'access'));assert.equal(own.status,200);assert.equal((await admin(pending)).status,403);assert.equal((await admin(full,'POST',action(full,'none',3,'access'))).status,409,'exact owner account protected');
// Real Console master and Drive Full scope; current roster/key/session checks.
const masterToken=token(20),master='__Host-pidailey_key='+masterToken;
c.prepare('INSERT INTO owner_sessions VALUES(?,?)').run(hash(masterToken),now()+3600);
const profiles=[{id:ownerProfile,email:ownerEmail,label:'Verified owner'},{id:'googledrive_fixture_read',email:'read@example.test',label:'Fixture Read'},{id:'googledrive_fixture_none',email:'none@example.test',label:'Fixture None'},{id:'googledrive_fixture_full_other',email:'full@example.test',label:'Different Full'}];
const proof=token(30);await applyRoster(cdb,{roster:profiles,drives:profiles.map(x=>({...x,files:[]}))});
for(const [i,x] of profiles.entries()){const gen='generation-'+i;c.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(x.id,x.email,hash(proof),'folder-'+i,'key-'+i,gen);c.prepare('INSERT INTO monitor_permissions VALUES(?,?,?,?)').run(x.id,x.email,['full','read_only','none','full'][i],new Date().toISOString());c.prepare('INSERT INTO drive_access_sessions VALUES(?,?,?,?,?)').run(hash("drive:cookie:"+token(31+i)),x.id,x.email,gen,now()+3600)}
const cookies=profiles.map((_,i)=>'__Host-pidailey_drive='+token(31+i));
const call=(path,method='GET',body,cookie,headers={})=>consoleWorker.fetch(new Request(consoleOrigin+path,{method,headers:{...(method==='POST'?{origin:consoleOrigin,'content-type':'application/json'}:{}),...(cookie?{cookie}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)}),cenv);
const route='/api/workflow-portal/users';
assert.equal((await call(route)).status,401);
for(const invalid of [undefined,'', 'OWNER@example.test','not-an-address']){cenv.WORKFLOW_OWNER_EMAIL=invalid;assert.equal((await call(route,'GET',undefined,cookies[0])).status,403)}cenv.WORKFLOW_OWNER_EMAIL=ownerEmail;
assert.equal((await call(route,'GET',undefined,master)).status,403,'unlinked master is not proof of owner email');
assert.equal((await call(route,'GET',undefined,cookies[0])).status,200);
assert.equal((await call(route,'GET',undefined,cookies[1])).status,403);
assert.equal((await call(route,'GET',undefined,cookies[2])).status,403);assert.equal((await call(route,'GET',undefined,cookies[3])).status,403,'nonowner Drive Full cannot approve');
// The owner's dedicated membership remains authoritative when the legacy roster expires.
cenv.WORKFLOW_DRIVE_PROVIDER={};
c.prepare("INSERT INTO workflow_drive_membership(profile,email,folder_id,key_created,observed_at,connected,managed) VALUES(?,?,?,?,?,1,1)").run(ownerProfile,ownerEmail,'folder-0','generation-0',Date.now());
// Exact owner-only explicit account reconciliation. No provider contact for
// ambiguous paths, missing confirmation, master or general Full actors.
{
 const sync='/api/workflow-drive-sync';let scans=0,hooks=0;
 cenv.WORKFLOW_DRIVE_PROVIDER={driveHookStatus:async()=>{hooks++;return {ready:true,established:true,state:'ready'}},discoverDriveIdentities:async()=>{scans++;return {configured:true,authConfig:'ac_fixture',identities:[{email:ownerEmail,profile:ownerProfile}]}}};
 for(const who of [master,...cookies.slice(1)])assert.equal((await call(sync,'POST',{confirmed:true},who)).status,403);
 assert.equal((await call(sync,'GET',undefined,cookies[0])).status,403);
 assert.equal((await call(sync+'?force=1','POST',{confirmed:true},cookies[0])).status,403);
 assert.equal((await call(sync,'POST',{confirmed:true,scope:'other'},cookies[0])).status,400);
 assert.equal((await call(sync,'POST',{confirmed:false},cookies[0])).status,400);
 assert.equal((await call(sync,'POST',{confirmed:true},cookies[0],{origin:'https://evil.test'})).status,403);
 assert.equal(scans,0);assert.equal(hooks,0);
 const res=await call(sync,'POST',{confirmed:true},cookies[0]);
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{ok:true,status:'ok',checked:1,considered:0,provisioned:0});assert.equal(scans,1);assert.equal(hooks,1);
}
c.prepare("UPDATE workspace SET updated=? WHERE id='drive_roster'").run(new Date(Date.now()-90*60000).toISOString());
const ownerDashboard=await call('/api/dashboard','GET',undefined,cookies[0]);assert.equal(ownerDashboard.status,200);
const ownerView=await ownerDashboard.json();assert.equal(ownerView.roster.accessState,'paused');assert.equal(ownerView.actorAccessVerified,true);assert.equal(ownerView.can_admin_users,true);assert.equal(ownerView.can_sync_drive,true);
assert.equal((await call(route,'GET',undefined,cookies[0])).status,200);
const b=action(third,'full');
assert.equal((await call(route,'POST',b,cookies[0])).status,403,'Drive Full requires fresh own key proof');
const step=await call('/api/security/step-up/challenge','POST',{action:route,payloadHash:hash(JSON.stringify(b))},cookies[0]);assert.equal(step.status,200);
const challenge=(await step.json()).challenge,headers={'X-Console-Step-Up':challenge,'X-Console-Step-Up-Proof':proof};
r=await call(route,'POST',b,cookies[0],headers);assert.equal(r.status,200);assert.equal((await r.json()).access,'full');
assert.equal((await call(route,'POST',b,cookies[0],headers)).status,403,'one-time proof cannot replay');
assert.equal((await admin(third)).status,401,'restored account requires fresh login');p.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sessionHash(env,token(6)),third.id,'fixture-generation',now()+3600,now());assert.equal((await admin(third)).status,403,'Full workflow grantee is not owner');
assert.equal((await call(route,'GET',undefined,cookies[0])).status,200);
const logs=p.prepare('SELECT * FROM portal_key_access_actions').all();assert.equal(logs.length,4);assert(logs.every(x=>/^[a-f0-9]{64}$/.test(x.actor_ref)));
assert(logs.some(x=>x.actor_kind==='console_drive')&&logs.some(x=>x.actor_kind==='portal'));
assert(!JSON.stringify(logs).includes('@example.test'));assert(!JSON.stringify(logs).includes(token(1)));assert(!JSON.stringify(logs).includes(proof));
assert.throws(()=>p.exec("UPDATE portal_key_access_actions SET actor_ref='changed'"),/immutable/);
assert.throws(()=>p.exec("DELETE FROM portal_key_access_actions"),/immutable/);
assert.equal((await call(route,'POST',action(third,'none',2,'revoke'),master)).status,403);assert.equal((await admin(full,'POST',action(third,'none',2,'revoke'))).status,200);
assert.equal((await admin(third)).status,401,'revocation invalidates portal sessions');
assert.equal(p.prepare('SELECT COUNT(*) n FROM portal_key_sessions WHERE account_id=?').get(third.id).n,0);
assert.equal((await admin(full,'POST',action(third,'full',3))).status,200);
assert.equal((await admin(third)).status,401,'reapproval must never resurrect the revoked session');
assert.equal(p.prepare('SELECT COUNT(*) n FROM portal_key_sessions WHERE account_id=?').get(third.id).n,0);

assert.equal((await(await call(route,'GET',undefined,cookies[0])).json()).pendingCount,1);
// Role revoked after issuing fresh Drive step-up: no further access grants.
let fourth=fixture(7,'revoked','none'),next=action(fourth,'full'),s2=await call('/api/security/step-up/challenge','POST',{action:route,payloadHash:hash(JSON.stringify(next))},cookies[0]);assert.equal(s2.status,200);
c.prepare("UPDATE monitor_permissions SET mode='read_only',updated=? WHERE profile=?").run(new Date(Date.now()+5000).toISOString(),profiles[0].id);
assert.equal((await call(route,'POST',next,cookies[0],{'X-Console-Step-Up':(await s2.json()).challenge,'X-Console-Step-Up-Proof':proof})).status,403);
assert.equal(p.prepare('SELECT status FROM portal_key_accounts WHERE id=?').get(fourth.id).status,'revoked');
console.log('PASS sole verified owner account administration: atomic stale-role guard, linked Console owner step-up, master/nonowner Full/read-only/None denial, pending counts, CAS, protected owner, immutable audit, revocation');
