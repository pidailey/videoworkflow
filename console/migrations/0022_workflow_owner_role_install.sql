-- A once-only audit of an explicit, verified Workflow owner role decision.
-- Existing non-None Console role is preserved; no implicit grant/replay.
CREATE TABLE workflow_owner_role_installations (
 id TEXT PRIMARY KEY, approval_kind TEXT NOT NULL CHECK(approval_kind IN ('enrollment','account')),
 approval_id TEXT NOT NULL, profile TEXT NOT NULL, email TEXT NOT NULL,
 folder_id TEXT NOT NULL, key_created TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('read_only','full')),
 approval_created INTEGER NOT NULL, installed_at TEXT NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('applied','preserved')),
 UNIQUE(approval_kind,approval_id)
);
CREATE TRIGGER workflow_owner_role_install_apply AFTER INSERT ON workflow_owner_role_installations
WHEN NEW.outcome='applied'
BEGIN
 INSERT INTO monitor_permissions(profile,email,mode,updated)
 SELECT NEW.profile,NEW.email,NEW.mode,NEW.installed_at
 WHERE EXISTS(SELECT 1 FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email JOIN workflow_drive_membership d ON d.profile=k.profile AND d.email=k.email AND d.folder_id=k.folder_id AND d.key_created=k.created WHERE k.profile=NEW.profile AND k.email=NEW.email AND k.folder_id=NEW.folder_id AND k.created=NEW.key_created AND d.connected=1 AND d.observed_at BETWEEN unixepoch()*1000-2100000 AND unixepoch()*1000+5000)
 AND NOT EXISTS(SELECT 1 FROM monitor_permissions m WHERE m.profile=NEW.profile AND (m.email!=NEW.email OR m.mode!='none' OR strftime('%s',m.updated) IS NULL OR CAST(strftime('%s',m.updated) AS INTEGER)>NEW.approval_created))
 ON CONFLICT(profile) DO UPDATE SET mode=excluded.mode,updated=excluded.updated WHERE monitor_permissions.email=excluded.email AND monitor_permissions.mode='none';
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'Workflow role changed') END;
END;
CREATE TRIGGER workflow_owner_role_install_immutable_update BEFORE UPDATE ON workflow_owner_role_installations
BEGIN SELECT RAISE(ABORT,'immutable role installation'); END;
CREATE TRIGGER workflow_owner_role_install_immutable_delete BEFORE DELETE ON workflow_owner_role_installations
BEGIN SELECT RAISE(ABORT,'immutable role installation'); END;
CREATE TABLE workflow_owner_role_reverts (
 installation_id TEXT PRIMARY KEY REFERENCES workflow_owner_role_installations(id),
 reverted_at TEXT NOT NULL
);
CREATE TRIGGER workflow_owner_role_revert_apply AFTER INSERT ON workflow_owner_role_reverts
BEGIN
 UPDATE monitor_permissions SET mode='none',updated=NEW.reverted_at
 WHERE EXISTS(SELECT 1 FROM workflow_owner_role_installations i WHERE i.id=NEW.installation_id AND i.outcome='applied' AND i.profile=monitor_permissions.profile AND i.email=monitor_permissions.email AND i.mode=monitor_permissions.mode AND i.installed_at=monitor_permissions.updated);
END;
CREATE TRIGGER workflow_owner_role_revert_immutable_update BEFORE UPDATE ON workflow_owner_role_reverts
BEGIN SELECT RAISE(ABORT,'immutable role revert'); END;
CREATE TRIGGER workflow_owner_role_revert_immutable_delete BEFORE DELETE ON workflow_owner_role_reverts
BEGIN SELECT RAISE(ABORT,'immutable role revert'); END;

-- Durable post-CAS confirmation. An interrupted cross-D1 recheck is safely
-- resumed, not mistaken for a fully confirmed grant.
CREATE TABLE workflow_owner_role_confirmations (
 installation_id TEXT PRIMARY KEY REFERENCES workflow_owner_role_installations(id),
 confirmed_at TEXT NOT NULL
);
CREATE TRIGGER workflow_owner_role_confirm_immutable_update BEFORE UPDATE ON workflow_owner_role_confirmations
BEGIN SELECT RAISE(ABORT,'immutable role confirmation'); END;
CREATE TRIGGER workflow_owner_role_confirm_immutable_delete BEFORE DELETE ON workflow_owner_role_confirmations
BEGIN SELECT RAISE(ABORT,'immutable role confirmation'); END;
