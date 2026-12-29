-- Exact dedicated project identities appear pending before any key exists.
-- Enrollment is not an account/session/grant; owner acceptance precedes setup.
CREATE TABLE portal_drive_enrollments (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, provider_profile TEXT NOT NULL UNIQUE,
 auth_config_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','revoked','registered')),
 access TEXT NOT NULL DEFAULT 'none' CHECK(access IN ('none','read_only','full')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0), created INTEGER NOT NULL, updated INTEGER NOT NULL, last_seen INTEGER NOT NULL,
 CHECK(status IN ('accepted','registered') OR access='none')
);
CREATE INDEX portal_drive_enrollments_status ON portal_drive_enrollments(status,id);
CREATE TABLE portal_drive_enrollment_actions (
 id TEXT PRIMARY KEY, actor_kind TEXT NOT NULL CHECK(actor_kind IN ('portal','console_drive','console_master')),
 actor_ref TEXT NOT NULL CHECK(length(actor_ref)=64), target_id TEXT NOT NULL REFERENCES portal_drive_enrollments(id),
 action TEXT NOT NULL CHECK(action IN ('approve','access','revoke')),
 from_status TEXT NOT NULL CHECK(from_status IN ('pending','accepted','revoked')),
 from_access TEXT NOT NULL CHECK(from_access IN ('none','read_only','full')), from_revision INTEGER NOT NULL,
 to_status TEXT NOT NULL CHECK(to_status IN ('accepted','revoked')),
 to_access TEXT NOT NULL CHECK(to_access IN ('none','read_only','full')), to_revision INTEGER NOT NULL CHECK(to_revision=from_revision+1),
 created INTEGER NOT NULL,
 CHECK((action='approve' AND from_status!='accepted' AND to_status='accepted') OR
       (action='access' AND from_status='accepted' AND to_status='accepted' AND from_access!=to_access) OR
       (action='revoke' AND from_status!='revoked' AND to_status='revoked' AND to_access='none'))
);
CREATE TRIGGER portal_drive_enrollment_action_apply AFTER INSERT ON portal_drive_enrollment_actions
BEGIN
 UPDATE portal_drive_enrollments SET status=NEW.to_status,access=NEW.to_access,revision=NEW.to_revision,updated=NEW.created
 WHERE id=NEW.target_id AND status=NEW.from_status AND access=NEW.from_access AND revision=NEW.from_revision;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'enrollment changed') END;
END;
CREATE TRIGGER portal_drive_enrollment_action_immutable_update BEFORE UPDATE ON portal_drive_enrollment_actions
BEGIN SELECT RAISE(ABORT,'immutable enrollment audit'); END;
CREATE TRIGGER portal_drive_enrollment_action_immutable_delete BEFORE DELETE ON portal_drive_enrollment_actions
BEGIN SELECT RAISE(ABORT,'immutable enrollment audit'); END;
