import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {WorkflowSharedRuns} from '../worker/workflow-portal.js';
import {workflowKeyGrant,recoverRegisteredWorkflowEmailGrant,refreshWorkflowKeyMembershipForIdentity,portalSessionGrant} from '../worker/workflow-key-auth.js';
import worker from '../worker/index.js';
const db=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const adapter=raw=>({prepare(sql){const q=(params=[])=>({bind(...p){return q(p)},first:async()=>raw.prepare(sql).get(...params)??null,all:async()=>({results:raw.prepare(sql).all(...params)}),_run(){return {success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}},async run(){return this._run()}});return q()},async batch(stmts){raw.exec('BEGIN');try{const result=stmts.map(s=>s._run());raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}}});
const DB=adapter(db);
const env={DB,WORKFLOW_DRIVE_PROVIDER:{}},shared=new WorkflowSharedRuns({},env),legacy=new WorkflowSharedRuns({},{DB});
const now=Date.now(),stamp=new Date(now).toISOString(),email='member@example.test',profile='googledrive_member',folder='private-folder',key='generation-1';
const read=()=>shared.workflowEmailGrant(email),exec=(sql,...params)=>db.prepare(sql).run(...params);
exec("INSERT INTO workspace(id,payload,updated) VALUES('drive_roster','{}',?)",stamp);
exec("INSERT INTO drive_profiles(id,email,payload,updated,label,active) VALUES(?,?, '{}',?,'Member',1)",profile,email,stamp);
exec('INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)',profile,email,'a'.repeat(64),folder,'private-key-file',key);
exec('INSERT INTO monitor_permissions(profile,email,mode,updated) VALUES(?,?,?,?)',profile,email,'full',stamp);
assert.equal(await read(),null,'legacy workspace roster alone is not dedicated membership');
exec('INSERT INTO workflow_drive_membership(profile,email,folder_id,key_created,observed_at,connected,managed) VALUES(?,?,?,?,?,1,1)',profile,email,folder,key,now);
const ownerRef=createHash('sha256').update(JSON.stringify(['workflow-run-creator-v1',folder,email])).digest('hex');
const expected={profile,email,keyCreated:key,ownerRef,access:'full',scheme:'pbkdf2-sha256-600000-v1'};
assert.deepEqual(await read(),expected);assert.deepEqual(await workflowKeyGrant(env,expected),expected);
assert.equal(await legacy.workflowEmailGrant(email),null,'dedicated service binding required');
for(const bad of [null,1,{},[],email.toUpperCase(),` ${email}`,`${email}\n`,'me\u0000@example.test','unknown@example.test','a'.repeat(250)+'@x.test'])assert.equal(await shared.workflowEmailGrant(bad),null);
for(const mode of ['read_only','none','full']){exec('UPDATE monitor_permissions SET mode=? WHERE profile=?',mode,profile);assert.equal((await read()).access,mode)}
for(const [column,value,reset] of [['connected',0,1],['managed',0,1],['observed_at',now-36*60000,now],['observed_at',now+60000,now],['folder_id','wrong',folder],['email','other@example.test',email],['key_created','wrong',key]]){exec(`UPDATE workflow_drive_membership SET ${column}=? WHERE profile=?`,value,profile);assert.equal(await read(),null,column);exec(`UPDATE workflow_drive_membership SET ${column}=? WHERE profile=?`,reset,profile)}
exec('UPDATE drive_profiles SET active=0 WHERE id=?',profile);assert.equal(await read(),null);exec('UPDATE drive_profiles SET active=1 WHERE id=?',profile);
exec("INSERT INTO drive_profiles(id,email,payload,updated,label,active) VALUES('googledrive_conflict',?, '{}',?,'Conflict',1)",email.toUpperCase(),stamp);assert.equal(await read(),null,'ambiguous active normalized identity');
exec("UPDATE drive_profiles SET active=0 WHERE id='googledrive_conflict'");assert.deepEqual(await read(),expected);
exec("INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES('googledrive_conflict',?,?,'other-folder','other-key','generation-other')",email.toUpperCase(),'b'.repeat(64));assert.equal(await read(),null,'ambiguous registered normalized email, even if inactive');
exec("DELETE FROM drive_access_keys WHERE profile='googledrive_conflict'");
exec("UPDATE drive_access_keys SET created='generation-2' WHERE profile=?",profile);assert.equal(await read(),null,'stale generation cannot authorize');assert.equal(await workflowKeyGrant(env,expected),null);
exec("UPDATE workflow_drive_membership SET key_created='generation-2' WHERE profile=?",profile);const rotated=await read();assert.deepEqual(rotated,{...expected,keyCreated:'generation-2'});assert.equal(rotated.ownerRef,ownerRef);
assert.equal(await new WorkflowSharedRuns({},{...env,DB:{prepare(){throw Error('synthetic unavailable')}}}).workflowEmailGrant(email),null);
for(const path of ['/workflowEmailGrant','/api/workflowEmailGrant','/api/auth/email/grant']){const response=await worker.fetch(new Request('https://console.pidailey.workers.dev'+path),env);assert.notEqual(response.status,200);assert(!(await response.text()).includes(ownerRef))}
// Actual provider key metadata is available, not merely a stale roster.
// Missed cron no longer turns an already verified connected identity into
// an unregistered account. Concurrent login/session checks share one read.
let metadataCalls=0,providerState='connected',duringRead=null;
env.WORKFLOW_DRIVE_PROVIDER.keyMetadata=async rows=>{
 metadataCalls++;
 assert.deepEqual(rows,[{profile,email,folder_id:folder,key_file_id:'private-key-file'}],'exact registered identity only');
 if(duringRead)await duringRead();
 await new Promise(r=>setTimeout(r,2));
 if(providerState==='error')throw Error('synthetic unavailable');
 return providerState==='connected'?[{profile,size:43,sha:'c'.repeat(64)}]:[];
};
const stale=()=>exec('UPDATE workflow_drive_membership SET observed_at=? WHERE profile=?',Date.now()-36*60000,profile);
const generation2={...expected,keyCreated:'generation-2'};
stale();const before=metadataCalls;
const refreshed=await Promise.all(Array.from({length:8},(_,i)=>i%2?read():workflowKeyGrant(env,generation2)));
assert(refreshed.every(x=>x?.keyCreated==='generation-2'&&x.ownerRef===ownerRef));assert.equal(metadataCalls,before+1);
assert.equal(await read().then(x=>x.access),'full');assert.equal(metadataCalls,before+1);
// Unknown addresses are never sent to provider, and duplicate registered
// normalized emails cannot trigger read-through even when membership is stale.
assert.equal(await recoverRegisteredWorkflowEmailGrant(env,'unknown@example.test'),null);
exec("INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES('googledrive_conflict',?,?,'other-folder','other-key','generation-other')",email.toUpperCase(),'b'.repeat(64));
stale();assert.equal(await recoverRegisteredWorkflowEmailGrant(env,email),null);assert.equal(metadataCalls,before+1);
exec("DELETE FROM drive_access_keys WHERE profile='googledrive_conflict'");
// Fresh negative is passive denial, not a provider lookup per session poll.
// A rate-limited explicit login may recover an actual provider reconnect.
exec('UPDATE workflow_drive_membership SET connected=0,observed_at=? WHERE profile=?',Date.now(),profile);
assert.equal(await read(),null);assert.equal(await workflowKeyGrant(env,generation2),null);assert.equal(metadataCalls,before+1);
assert.deepEqual(await recoverRegisteredWorkflowEmailGrant(env,email),generation2);assert.equal(metadataCalls,before+2);
// A complete disconnected provider result stays fail closed and is bounded.
// Signed activation may bypass that local backoff and restore exact account.
exec('UPDATE workflow_drive_membership SET connected=0,observed_at=? WHERE profile=?',Date.now(),profile);
providerState='disconnected';assert.equal(await recoverRegisteredWorkflowEmailGrant(env,email),null);assert.equal(metadataCalls,before+3);
assert.equal(await recoverRegisteredWorkflowEmailGrant(env,email),null);assert.equal(metadataCalls,before+3);
providerState='connected';
exec("INSERT INTO drive_profiles(id,email,payload,updated,label,active) VALUES('unrelated-invalid-profile','unrelated@example.test','{}',?,'Other',1)",stamp);
exec("INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES('unrelated-invalid-profile','unrelated@example.test',?,'other-folder','other-key','other-generation')",'d'.repeat(64));
assert.deepEqual(await refreshWorkflowKeyMembershipForIdentity(env,{email,profile:'googledrive_new_provider_alias'}),{status:'connected'});assert.equal(metadataCalls,before+4);
assert.deepEqual(await read(),generation2);
// An older provider observation must not authorize a replaced key generation.
exec('UPDATE drive_access_keys SET created=? WHERE profile=?','generation-3',profile);stale();
duringRead=()=>exec('UPDATE drive_access_keys SET created=? WHERE profile=?','generation-4',profile);
assert.equal(await recoverRegisteredWorkflowEmailGrant(env,email),null);assert.equal(metadataCalls,before+5);
assert.equal(await workflowKeyGrant(env,{...expected,keyCreated:'generation-3'}),null);
duringRead=null;assert.equal((await recoverRegisteredWorkflowEmailGrant(env,email)).keyCreated,'generation-4');assert.equal(metadataCalls,before+6);
// Dedicated membership may restore an exact inactive logical registry alias,
// but only after rechecking its same private root/key and current generation.
exec('UPDATE drive_access_keys SET created=? WHERE profile=?','generation-5',profile);
exec('UPDATE drive_profiles SET active=0 WHERE id=?',profile);
assert.equal((await recoverRegisteredWorkflowEmailGrant(env,email)).keyCreated,'generation-5');assert.equal(db.prepare('SELECT active FROM drive_profiles WHERE id=?').get(profile).active,1);assert.equal(metadataCalls,before+7);
// Provider failure is not connectivity, and repeated attempts are bounded.
exec('UPDATE drive_access_keys SET created=? WHERE profile=?','generation-6',profile);
providerState='error';assert.equal(await recoverRegisteredWorkflowEmailGrant(env,email),null);assert.equal(metadataCalls,before+8);
assert.equal(await recoverRegisteredWorkflowEmailGrant(env,email),null);assert.equal(metadataCalls,before+8);
// A session deleted/revoked while the exact provider is in flight is not
// resurrected by a successful membership result.
const pdb=new DatabaseSync(':memory:');pdb.exec(readFileSync(new URL('../../portal/migrations/0010_key_auth.sql',import.meta.url),'utf8'));
const sessionHash='b'.repeat(64),accountId='A'.repeat(22),sec=Math.floor(Date.now()/1000);
pdb.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,'approved','full',1,?,?)").run(accountId,email,profile,ownerRef,sec,sec);
pdb.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash,accountId,'generation-7',sec+1000,sec);
exec('UPDATE drive_access_keys SET created=? WHERE profile=?','generation-7',profile);
providerState='connected';duringRead=()=>pdb.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(sessionHash);
assert.equal(await portalSessionGrant({...env,WORKFLOW_DB:adapter(pdb)},{id:accountId,revision:1,sessionHash}),null);assert.equal(metadataCalls,before+9);pdb.close();
// The provider read can also race an owner lifecycle revocation. Registry
// deletion/tombstone wins before observation writes, not a stale cached grant.
exec('UPDATE drive_access_keys SET created=? WHERE profile=?','generation-8',profile);
duringRead=()=>exec("INSERT INTO drive_key_lifecycle(email,profile,folder_id,key_file_id,key_created,job,status,updated) VALUES(?,?,?,?,?,?,'revoke_pending',?)",email,profile,folder,'private-key-file','generation-8','synthetic-revoke',stamp);
assert.equal(await recoverRegisteredWorkflowEmailGrant(env,email),null);assert.equal(metadataCalls,before+10);
assert.equal(await recoverRegisteredWorkflowEmailGrant(env,email),null);assert.equal(metadataCalls,before+10);
assert.equal(db.prepare('SELECT count(*) n FROM drive_access_keys WHERE profile=?').get(profile).n,0);
console.log('PASS: exact on-demand stale membership, eight-way single-flight, explicit reconnect, target-only signed refresh, key rotation/revocation and local session race fences.');
db.close();console.log('PASS: private dedicated email grant exact identity, fresh bound generation, role, uniqueness, fail-closed, no public grant route or verifier.');
