-- Private monotonic profile/photo versions. Existing own-account APIs remain
-- unchanged. Timestamp alone cannot separate multiple changes in one second.
ALTER TABLE portal_account_profiles ADD COLUMN profile_revision INTEGER NOT NULL DEFAULT 1
 CHECK(profile_revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE portal_account_profiles ADD COLUMN avatar_revision INTEGER NOT NULL DEFAULT 1
 CHECK(avatar_revision BETWEEN 1 AND 9007199254740991);
CREATE TRIGGER portal_profile_version_after_change
AFTER UPDATE OF username,avatar_mime,avatar_bytes ON portal_account_profiles
WHEN NEW.username IS NOT OLD.username OR NEW.avatar_mime IS NOT OLD.avatar_mime OR NEW.avatar_bytes IS NOT OLD.avatar_bytes
BEGIN
 UPDATE portal_account_profiles
 SET profile_revision=OLD.profile_revision+1,
     avatar_revision=OLD.avatar_revision+CASE WHEN NEW.avatar_mime IS NOT OLD.avatar_mime OR NEW.avatar_bytes IS NOT OLD.avatar_bytes THEN 1 ELSE 0 END
 WHERE account_id=NEW.account_id;
END;
