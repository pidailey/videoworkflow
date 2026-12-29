-- An ACTIVE, private connection in the exact dedicated Auth Config is the
-- authorization. This receipt is separate from manual owner decisions.
CREATE TABLE portal_drive_connection_authorizations (
 id TEXT PRIMARY KEY, enrollment_id TEXT NOT NULL UNIQUE REFERENCES portal_drive_enrollments(id),
 email TEXT NOT NULL, provider_profile TEXT NOT NULL, auth_config_id TEXT NOT NULL,
 from_revision INTEGER NOT NULL CHECK(from_revision>0), created INTEGER NOT NULL,
 account_id TEXT REFERENCES portal_key_accounts(id), account_owner_ref TEXT,
 CHECK((account_id IS NULL AND account_owner_ref IS NULL) OR
       (account_id=enrollment_id AND length(account_owner_ref)=64))
);
CREATE TRIGGER portal_drive_connection_authorization_apply AFTER INSERT ON portal_drive_connection_authorizations
BEGIN
 UPDATE portal_drive_enrollments
 SET status=CASE WHEN NEW.account_id IS NULL THEN 'accepted' ELSE 'registered' END,
     access='full',revision=revision+1,updated=NEW.created
 WHERE id=NEW.enrollment_id AND email=NEW.email AND provider_profile=NEW.provider_profile
   AND auth_config_id=NEW.auth_config_id AND revision=NEW.from_revision AND access='none'
   AND (status='pending' OR (status='registered' AND NEW.account_id IS NOT NULL))
   AND NOT EXISTS(SELECT 1 FROM portal_drive_enrollment_actions WHERE target_id=NEW.enrollment_id);
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'connection authorization changed') END;
 UPDATE portal_key_accounts SET status='approved',access='full',revision=revision+1,updated=NEW.created
 WHERE id=NEW.account_id AND email=NEW.email AND owner_ref=NEW.account_owner_ref
   AND status='pending' AND access='none'
   AND NOT EXISTS(SELECT 1 FROM portal_key_access_actions WHERE target_id=NEW.account_id);
 SELECT CASE WHEN NEW.account_id IS NOT NULL AND changes()!=1 THEN RAISE(ABORT,'account authorization changed') END;
END;
CREATE TRIGGER portal_drive_connection_authorization_immutable_update BEFORE UPDATE ON portal_drive_connection_authorizations
BEGIN SELECT RAISE(ABORT,'immutable connection authorization'); END;
CREATE TRIGGER portal_drive_connection_authorization_immutable_delete BEFORE DELETE ON portal_drive_connection_authorizations
BEGIN SELECT RAISE(ABORT,'immutable connection authorization'); END;
