-- Portal database only. Full-role explicit access actions are immutable, private,
-- and the audit insertion and account CAS execute atomically in one transaction.
CREATE TABLE IF NOT EXISTS portal_access_actions (
 id TEXT PRIMARY KEY, actor_kind TEXT NOT NULL CHECK(actor_kind IN ('portal','console_drive','console_master')),
 actor_ref TEXT NOT NULL CHECK(length(actor_ref)=64),
 target_id TEXT NOT NULL REFERENCES portal_accounts(id),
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
CREATE INDEX IF NOT EXISTS portal_access_audit_target ON portal_access_actions(target_id,to_revision);
CREATE TRIGGER IF NOT EXISTS portal_access_audit_apply AFTER INSERT ON portal_access_actions
BEGIN
 UPDATE portal_accounts SET status=NEW.to_status,access=NEW.to_access,revision=NEW.to_revision,updated=NEW.created
 WHERE id=NEW.target_id AND status=NEW.from_status AND access=NEW.from_access AND revision=NEW.from_revision;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'portal account changed') END;
 -- Explicitly invalidate all target sessions within the same audited action.
 -- The original status-revocation trigger is retained as defense in depth.
 DELETE FROM portal_sessions WHERE account_id=NEW.target_id AND NEW.to_status='revoked';
END;
CREATE TRIGGER IF NOT EXISTS portal_access_audit_immutable_update BEFORE UPDATE ON portal_access_actions
BEGIN SELECT RAISE(ABORT,'immutable access audit'); END;
CREATE TRIGGER IF NOT EXISTS portal_access_audit_immutable_delete BEFORE DELETE ON portal_access_actions
BEGIN SELECT RAISE(ABORT,'immutable access audit'); END;
