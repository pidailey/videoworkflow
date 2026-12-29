import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
const migrate=name=>db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
const tables=()=>db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>r.name);
const rows=table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all().map(r=>({...r}));
const count=table=>db.prepare('SELECT COUNT(*) n FROM '+table).get().n;
const n=1234567890,legacyId='L'.repeat(22),keyId='K'.repeat(22),creator='c'.repeat(64),ownerRef='a'.repeat(64);
for(const name of ['0001_portal.sql','0002_oauth.sql','0003_portal_access.sql','0004_portal_profiles.sql','0005_portal_access_audit.sql'])migrate(name);
// Historical OAuth retirement is reviewed independently of the new key flow.
assert.equal(count('portal_oauth_states'),0);assert.equal(count('portal_oauth_identities'),0);
const beforeOAuth=tables();
migrate('0006_retire_oauth.sql');
assert.deepEqual(tables(),beforeOAuth.filter(t=>!['portal_oauth_states','portal_oauth_identities'].includes(t)));
for(const name of ['0007_signup_attempts.sql','0008_run_creators.sql','0009_profile_revisions.sql'])migrate(name);
db.prepare('INSERT INTO portal_accounts(id,email,salt,password_hash,status,created,updated) VALUES(?,?,?,?,?,?,?)').run(legacyId,'legacy@example.invalid','fixture-old-salt','fixture-old-hash','pending',n,n);
db.prepare("INSERT INTO portal_access_actions(id,actor_kind,actor_ref,target_id,action,from_status,from_access,from_revision,to_status,to_access,to_revision,created) VALUES(?,'console_master',?,?,'approve','pending','none',1,'approved','full',2,?)").run('legacy-access','d'.repeat(64),legacyId,n);
db.prepare("INSERT INTO portal_account_profiles(account_id,username,avatar_mime,avatar_bytes,updated) VALUES(?,?,'image/png',?,?)").run(legacyId,'LegacyUser',new Uint8Array([1,2,3]),n);
db.prepare('INSERT INTO portal_sessions(id,account_id,expires,created) VALUES(?,?,?,?)').run('legacy-session',legacyId,n+3600,n);
db.prepare("INSERT INTO portal_challenges(id,account_id,email,purpose,salt,password_hash,code_hash,status,expires,created) VALUES(?,?,?,?,?,?,?,'sent',?,?)").run('legacy-challenge',legacyId,'legacy@example.invalid','signup','fixture-old-salt','fixture-old-hash','fixture-old-code-hash',n+600,n);
db.prepare('INSERT INTO portal_limits(bucket,window,count) VALUES(?,?,?)').run('legacy-limit',n,1);
db.prepare("INSERT INTO portal_run_creators(pipeline,run,creation_instance,actor_kind,account_id,base_head,state_sha256,created) VALUES('software','historical',?,'portal',?,?,?,?)").run('a'.repeat(32),legacyId,'b'.repeat(40),'c'.repeat(64),n);
db.prepare("UPDATE portal_run_creators SET status='verified',creation_commit=?,verified=? WHERE run='historical'").run('e'.repeat(40),n+1);
db.exec("CREATE TABLE unrelated_sentinel(id TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO unrelated_sentinel VALUES('preserve','not an auth record')");
const legacy=['portal_accounts','portal_sessions','portal_challenges','portal_limits','portal_access_actions','portal_account_profiles'];
const oldRows=Object.fromEntries(legacy.map(t=>[t,rows(t)]));
const historical=rows('portal_run_creators'), unrelated=rows('unrelated_sentinel');

// Phase one is additive. No copying old grants, verifier material, login or
// profile records to the new namespace; old Workers are unchanged before cutover.
migrate('0010_key_auth.sql');migrate('0011_run_ownership.sql');
for(const t of legacy)assert.deepEqual(rows(t),oldRows[t]);
for(const t of [...legacy.map(t=>t.replace('portal_','portal_key_')),'portal_key_resolutions','run_ownership','run_ownership_deletions'])assert.equal(count(t),0);
assert.deepEqual(rows('portal_run_creators'),historical);
assert.deepEqual(rows('unrelated_sentinel'),unrelated);
for(const t of ['portal_key_accounts','portal_key_challenges','portal_key_resolutions','portal_key_sessions']) {
 const cols=db.prepare('PRAGMA table_info('+t+')').all().map(x=>x.name);
 assert(!cols.includes('password_hash')&&!cols.includes('salt')&&!cols.includes('password'));
}
db.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,created,updated) VALUES(?,?,?,?,'approved','full',?,?)").run(keyId,'key@example.invalid','googledrive_fixture',ownerRef,n,n);
assert.throws(()=>db.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,created,updated) VALUES(?,?,?,?,?,?)").run('X'.repeat(22),'other@example.invalid','googledrive_fixture','b'.repeat(64),n,n));
db.prepare('INSERT INTO portal_key_resolutions(id,drive_profile,email,owner_ref,key_created,expires,created) VALUES(?,?,?,?,?,?,?)').run('new-resolution','googledrive_fixture','key@example.invalid',ownerRef,'key-generation',n+120,n);
db.prepare("INSERT INTO portal_key_challenges(id,account_id,email,drive_profile,owner_ref,key_created,code_hash,status,attempts,expires,created) VALUES(?,?,?,?,?,?,?,'sent',10,?,?)").run('new-challenge',keyId,'key@example.invalid','googledrive_fixture',ownerRef,'key-generation','fixture-new-code-hash',n+600,n);
assert.throws(()=>db.prepare("UPDATE portal_key_challenges SET attempts=11 WHERE id='new-challenge'").run());
db.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run('new-session',keyId,'key-generation',n+3600,n);
db.prepare('INSERT INTO portal_key_limits(bucket,window,count) VALUES(?,?,?)').run('new-limit',n,1);
db.prepare('INSERT INTO portal_key_account_profiles(account_id,username,updated) VALUES(?,?,?)').run(keyId,'KeyUser',n);
db.prepare("UPDATE portal_key_account_profiles SET username='KeyUser2' WHERE account_id=?").run(keyId);
assert.equal(db.prepare('SELECT profile_revision FROM portal_key_account_profiles WHERE account_id=?').get(keyId).profile_revision,2);
db.prepare("INSERT INTO portal_key_access_actions(id,actor_kind,actor_ref,target_id,action,from_status,from_access,from_revision,to_status,to_access,to_revision,created) VALUES(?,'console_master',?,?,'access','approved','full',1,'approved','read_only',2,?)").run('new-access','f'.repeat(64),keyId,n);
assert.deepEqual({...db.prepare('SELECT access,revision FROM portal_key_accounts WHERE id=?').get(keyId)},{access:'read_only',revision:2});
db.prepare("INSERT INTO run_ownership(pipeline,run,creation_instance,creator_id,drive_profile,base_head,state_sha256,created) VALUES('software','new-run',?,?,?,?,?,?)").run('1'.repeat(32),creator,'googledrive_fixture','2'.repeat(40),'3'.repeat(64),n);
assert.throws(()=>db.prepare("UPDATE run_ownership SET creator_id=? WHERE run='new-run'").run('4'.repeat(64)));
assert.throws(()=>db.prepare("UPDATE run_ownership SET status='verified',creation_commit=?,verified=? WHERE run='new-run'").run('2'.repeat(40),n+1),'cannot finalize to the base head');
db.prepare("UPDATE run_ownership SET status='verified',creation_commit=?,verified=? WHERE run='new-run'").run('5'.repeat(40),n+1);
assert.throws(()=>db.prepare("DELETE FROM run_ownership WHERE run='new-run'").run());
assert.throws(()=>db.prepare("UPDATE run_ownership SET drive_profile='replacement' WHERE run='new-run'").run());
const deleteReceipt=db.prepare("INSERT INTO run_ownership_deletions(pipeline,run,creation_instance,creator_id,base_head,deletion_commit,revision,deleted) VALUES('software','new-run',?,?,?,?,?,?)");
assert.throws(()=>deleteReceipt.run('1'.repeat(32),'6'.repeat(64),'7'.repeat(40),'8'.repeat(40),3,n+2),'wrong creator denied');
assert.throws(()=>deleteReceipt.run('0'.repeat(32),creator,'7'.repeat(40),'8'.repeat(40),3,n+2),'wrong instance denied');
assert.throws(()=>deleteReceipt.run('1'.repeat(32),creator,'7'.repeat(40),'7'.repeat(40),3,n+2),'same deletion/base commit denied');
deleteReceipt.run('1'.repeat(32),creator,'7'.repeat(40),'8'.repeat(40),3,n+2);
assert.throws(()=>deleteReceipt.run('1'.repeat(32),creator,'7'.repeat(40),'9'.repeat(40),3,n+2),'duplicate deletion denied');
assert.throws(()=>db.prepare("UPDATE run_ownership_deletions SET revision=8").run());
assert.throws(()=>db.prepare("DELETE FROM run_ownership_deletions").run());
const retained=['portal_key_accounts','portal_key_resolutions','portal_key_challenges','portal_key_sessions','portal_key_limits','portal_key_account_profiles','portal_key_access_actions','portal_run_creators','run_ownership','run_ownership_deletions','unrelated_sentinel'];
const expected=Object.fromEntries(retained.map(t=>[t,rows(t)]));

// Phase two must be submitted as one transactional D1 batch. A failed
// transaction cannot leave a partially retired schema.
db.exec('BEGIN');migrate('0012_retire_legacy_auth.sql');
assert.throws(()=>db.exec('DROP TABLE deliberately_missing_test_table'));
db.exec('ROLLBACK');
for(const t of legacy)assert.deepEqual(rows(t),oldRows[t]);
db.exec('BEGIN');migrate('0012_retire_legacy_auth.sql');db.exec('COMMIT');
for(const t of legacy)assert(!tables().includes(t),t+' retired');
for(const t of retained)assert.deepEqual(rows(t),expected[t],t+' preserved exactly');
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name GLOB 'portal_*' AND sql LIKE '%password_hash%'").get().n,0);
assert.equal(db.prepare("SELECT COUNT(*) n FROM portal_key_accounts WHERE email='legacy@example.invalid'").get().n,0);
assert.equal(db.prepare("SELECT COUNT(*) n FROM portal_key_sessions WHERE id='legacy-session'").get().n,0);
assert.throws(()=>db.prepare("DELETE FROM portal_run_creators WHERE run='historical'").run());
db.close();
console.log('Staged key/OTP and creator ownership migrations, transactional legacy auth retirement, exact preservation, foreign keys and immutable receipts passed.');
