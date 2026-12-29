-- Reuse the existing exact role-install/revert journal, but a provider
-- connection is never attributed to a human owner approval.
ALTER TABLE workflow_owner_role_installations ADD COLUMN authorization_source TEXT NOT NULL
 DEFAULT 'manual_owner' CHECK(authorization_source IN ('manual_owner','provider_connection'));
CREATE TRIGGER workflow_connection_role_guard BEFORE INSERT ON workflow_owner_role_installations
WHEN NEW.authorization_source='provider_connection'
BEGIN
 SELECT CASE WHEN NEW.approval_kind!='enrollment' OR NEW.mode!='full'
   OR (NEW.outcome='applied' AND EXISTS(SELECT 1 FROM monitor_permissions WHERE profile=NEW.profile))
 THEN RAISE(ABORT,'connection authorization cannot overwrite access') END;
END;
