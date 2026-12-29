-- Widen only the private profile BLOB limit to 1 MiB. The migration runner
-- must apply this file atomically, preserving the exact existing rows and revisions.
CREATE TABLE portal_key_account_profiles_v2 (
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
  AND typeof(avatar_bytes)='blob' AND length(avatar_bytes) BETWEEN 1 AND 1048576
 ))
);
INSERT INTO portal_key_account_profiles_v2(account_id,username,avatar_mime,avatar_bytes,updated,profile_revision,avatar_revision)
 SELECT account_id,username,avatar_mime,avatar_bytes,updated,profile_revision,avatar_revision FROM portal_key_account_profiles;
DROP TABLE portal_key_account_profiles;
ALTER TABLE portal_key_account_profiles_v2 RENAME TO portal_key_account_profiles;
CREATE TRIGGER portal_key_profile_version_after_change
AFTER UPDATE OF username,avatar_mime,avatar_bytes ON portal_key_account_profiles
WHEN NEW.username IS NOT OLD.username OR NEW.avatar_mime IS NOT OLD.avatar_mime OR NEW.avatar_bytes IS NOT OLD.avatar_bytes
BEGIN
 UPDATE portal_key_account_profiles
 SET profile_revision=OLD.profile_revision+1,
     avatar_revision=OLD.avatar_revision+CASE WHEN NEW.avatar_mime IS NOT OLD.avatar_mime OR NEW.avatar_bytes IS NOT OLD.avatar_bytes THEN 1 ELSE 0 END
 WHERE account_id=NEW.account_id;
END;
