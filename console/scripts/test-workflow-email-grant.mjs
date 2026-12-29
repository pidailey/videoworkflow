import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {WorkflowSharedRuns} from '../worker/workflow-portal.js';
import {workflowKeyGrant} from '../worker/workflow-key-auth.js';
import worker from '../worker/index.js';
const db=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const DB={prepare(sql){const q=(params=[])=>({bind(...p){return q(p)},first:async()=>db.prepare(sql).get(...params)??null,all:async()=>({results:db.prepare(sql).all(...params)})});return q()}};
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
db.close();console.log('PASS: private dedicated email grant exact identity, fresh bound generation, role, uniqueness, fail-closed, no public grant route or verifier.');
