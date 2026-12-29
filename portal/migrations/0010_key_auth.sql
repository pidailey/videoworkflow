-- Additive stage in the dedicated Workflow portal D1. No credential, grant,
-- profile, session, challenge or rate record is copied from the retired flow.
-- The verified Drive profile/key generation and Console role are authoritative.
CREATE TABLE portal_key_accounts (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, drive_profile TEXT NOT NULL UNIQUE,
 owner_ref TEXT NOT NULL UNIQUE CHECK(length(owner_ref)=64 AND owner_ref NOT GLOB '*[^0-9a-f]*'),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','revoked')),
 access TEXT NOT NULL DEFAULT 'none' CHECK(access IN ('none','read_only','full')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0), created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX portal_key_accounts_status_id ON portal_key_accounts(status,id);
CREATE TABLE portal_key_resolutions (
 id TEXT PRIMARY KEY, drive_profile TEXT NOT NULL, email TEXT NOT NULL,
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64 AND owner_ref NOT GLOB '*[^0-9a-f]*'), key_created TEXT NOT NULL,
 expires INTEGER NOT NULL, consumed_nonce TEXT, created INTEGER NOT NULL
);
CREATE INDEX portal_key_resolutions_expire ON portal_key_resolutions(expires);
CREATE INDEX portal_key_resolutions_generation ON portal_key_resolutions(owner_ref,key_created);
CREATE TABLE portal_key_challenges (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL, email TEXT NOT NULL,
 drive_profile TEXT NOT NULL, owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64 AND owner_ref NOT GLOB '*[^0-9a-f]*'), key_created TEXT NOT NULL, code_hash TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('sending','sent','failed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 10),
 expires INTEGER NOT NULL, consumed_nonce TEXT, created INTEGER NOT NULL
);
CREATE INDEX portal_key_challenges_expire ON portal_key_challenges(expires);
CREATE INDEX portal_key_challenges_email ON portal_key_challenges(email,created);
CREATE INDEX portal_key_challenges_generation ON portal_key_challenges(owner_ref,key_created);
CREATE TABLE portal_key_sessions (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES portal_key_accounts(id),
 key_created TEXT NOT NULL, expires INTEGER NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX portal_key_sessions_account ON portal_key_sessions(account_id);
CREATE INDEX portal_key_sessions_expire ON portal_key_sessions(expires);
CREATE TABLE portal_key_limits (bucket TEXT NOT NULL, window INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(bucket,window));
CREATE INDEX portal_key_limits_window ON portal_key_limits(window);
CREATE TRIGGER portal_key_revoke_sessions AFTER UPDATE OF status ON portal_key_accounts
WHEN NEW.status='revoked' AND OLD.status!='revoked'
BEGIN DELETE FROM portal_key_sessions WHERE account_id=NEW.id; END;
CREATE TRIGGER portal_key_clear_nonapproved_access AFTER UPDATE OF status ON portal_key_accounts
WHEN NEW.status!='approved' AND NEW.access!='none'
BEGIN UPDATE portal_key_accounts SET access='none' WHERE id=NEW.id; END;
CREATE TABLE portal_key_account_profiles (
 account_id TEXT PRIMARY KEY REFERENCES portal_key_accounts(id) ON DELETE CASCADE,
 username TEXT, avatar_mime TEXT, avatar_bytes BLOB, updated INTEGER NOT NULL,
 profile_revision INTEGER NOT NULL DEFAULT 1 CHECK(profile_revision BETWEEN 1 AND 9007199254740991),
 avatar_revision INTEGER NOT NULL DEFAULT 1 CHECK(avatar_revision BETWEEN 1 AND 9007199254740991),
 CHECK(username IS NULL OR (
  typeof(username)='text' AND length(username) BETWEEN 3 AND 32
  AND substr(username,1,1) GLOB '[A-Za-z0-9]'
  AND username NOT GLOB '*[^A-Za-z0-9_.-]*'
 )),
 CHECK((avatar_mime IS NULL AND avatar_bytes IS NULL) OR (
  avatar_mime IS NOT NULL AND avatar_bytes IS NOT NULL
  AND avatar_mime IN ('image/jpeg','image/png','image/webp')
  AND typeof(avatar_bytes)='blob' AND length(avatar_bytes) BETWEEN 1 AND 524288
 ))
);
CREATE TRIGGER portal_key_profile_version_after_change
AFTER UPDATE OF username,avatar_mime,avatar_bytes ON portal_key_account_profiles
WHEN NEW.username IS NOT OLD.username OR NEW.avatar_mime IS NOT OLD.avatar_mime OR NEW.avatar_bytes IS NOT OLD.avatar_bytes
BEGIN
 UPDATE portal_key_account_profiles
 SET profile_revision=OLD.profile_revision+1,
     avatar_revision=OLD.avatar_revision+CASE WHEN NEW.avatar_mime IS NOT OLD.avatar_mime OR NEW.avatar_bytes IS NOT OLD.avatar_bytes THEN 1 ELSE 0 END
 WHERE account_id=NEW.account_id;
END;
CREATE TABLE portal_key_access_actions (
 id TEXT PRIMARY KEY, actor_kind TEXT NOT NULL CHECK(actor_kind IN ('portal','console_drive','console_master')),
 actor_ref TEXT NOT NULL CHECK(length(actor_ref)=64),
 target_id TEXT NOT NULL REFERENCES portal_key_accounts(id),
 action TEXT NOT NULL CHECK(action IN ('approve','access','revoke')),
 from_status TEXT NOT NULL CHECK(from_status IN ('pending','approved','revoked')),
 from_access TEXT NOT NULL CHECK(from_access IN ('none','read_only','full')),
 from_revision INTEGER NOT NULL CHECK(from_revision>0),
 to_status TEXT NOT NULL CHECK(to_status IN ('approved','revoked')),
 to_access TEXT NOT NULL CHECK(to_access IN ('none','read_only','full')),
 to_revision INTEGER NOT NULL CHECK(to_revision=from_revision+1),
 created INTEGER NOT NULL,
 CHECK((action='approve' AND from_status!='approved' AND to_status='approved') OR
       (action='access' AND from_status='approved' AND to_status='approved' AND from_access!=to_access) OR
       (action='revoke' AND from_status!='revoked' AND to_status='revoked' AND to_access='none'))
);
CREATE INDEX portal_key_access_audit_target ON portal_key_access_actions(target_id,to_revision);
CREATE TRIGGER portal_key_access_audit_apply AFTER INSERT ON portal_key_access_actions
BEGIN
 UPDATE portal_key_accounts SET status=NEW.to_status,access=NEW.to_access,revision=NEW.to_revision,updated=NEW.created
 WHERE id=NEW.target_id AND status=NEW.from_status AND access=NEW.from_access AND revision=NEW.from_revision;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'portal key account changed') END;
 DELETE FROM portal_key_sessions WHERE account_id=NEW.target_id AND NEW.to_status='revoked';
END;
CREATE TRIGGER portal_key_access_audit_immutable_update BEFORE UPDATE ON portal_key_access_actions
BEGIN SELECT RAISE(ABORT,'immutable key access audit'); END;
CREATE TRIGGER portal_key_access_audit_immutable_delete BEFORE DELETE ON portal_key_access_actions
BEGIN SELECT RAISE(ABORT,'immutable key access audit'); END;
