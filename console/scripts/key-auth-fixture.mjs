import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sessionHash} from '../../portal/worker/auth.js';

// Test-only fixtures use real migration schemas and separate registered Drive
// grants. A Portal session alone cannot supply its own current Drive grant.
export function keyPortalSchema(raw){
 for(const name of ['0008_run_creators.sql','0010_key_auth.sql','0011_run_ownership.sql','0013_drive_enrollments.sql','0014_drive_provisioning.sql','0015_drive_connection_authorizations.sql','0016_profile_avatar_limit.sql','0017_auth_notice_receipts.sql','0019_server_profiles.sql']){
  raw.exec(readFileSync(new URL('../../portal/migrations/'+name,import.meta.url),'utf8'));
 }
}
export function minimalDriveSchema(raw){
 // The existing assignment fixture provides its own workspace table.
 raw.exec("CREATE TABLE drive_profiles(id TEXT PRIMARY KEY,email TEXT NOT NULL,payload TEXT NOT NULL,updated TEXT NOT NULL,label TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1)");
 for(const name of ['0005_drive_access.sql','0011_monitor_permissions.sql','0020_drive_key_proof_scheme.sql','0021_workflow_drive_membership.sql','0022_workflow_owner_role_install.sql'])raw.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
}
export function driveFixture(raw,{profile,email,access='full',generation='fixture-key-generation',proof='a'.repeat(43)}){
 const stamp=new Date().toISOString();
 raw.prepare("INSERT OR REPLACE INTO workspace(id,payload,updated) VALUES('drive_roster','{}',?)").run(stamp);
 raw.prepare("INSERT INTO drive_profiles(id,email,payload,updated,label,active) VALUES(?,?,?,?,?,1)").run(profile,email,'{}',stamp,'Fixture');
 raw.prepare('INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)').run(profile,email,createHash('sha256').update(proof).digest('hex'),'folder-'+profile,'key-'+profile,generation);
 raw.prepare('INSERT INTO monitor_permissions(profile,email,mode,updated) VALUES(?,?,?,?)').run(profile,email,access,stamp);
 const ownerRef=createHash('sha256').update(JSON.stringify(['workflow-run-creator-v1','folder-'+profile,email.toLowerCase()])).digest('hex');
 return {profile,email,generation,ownerRef};
}
export function portalSessionFixture(raw,env,{id,email,profile,generation='fixture-key-generation',ownerRef,access='full',status='approved',cookie}){
 const now=Math.floor(Date.now()/1000);
 raw.prepare('INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,?,?,1,?,?)').run(id,email,profile,ownerRef,status,access,now,now);
 raw.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash(env,cookie),id,generation,now+3600,now);
}
