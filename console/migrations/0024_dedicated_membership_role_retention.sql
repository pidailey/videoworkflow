-- Old For You roster deactivation is not authoritative for a separately
-- verified exact dedicated registration. Preserve its stored role, not
-- access: all managed sessions still require fresh connected membership.
-- A real identity change/deletion still invalidates the role.
DROP TRIGGER monitor_permission_profile_changed;
CREATE TRIGGER monitor_permission_profile_changed
AFTER UPDATE OF id,email,active ON drive_profiles
WHEN OLD.id!=NEW.id OR lower(OLD.email)!=lower(NEW.email)
 OR (NEW.active!=1 AND NOT EXISTS(
  SELECT 1 FROM workflow_drive_membership d JOIN drive_access_keys k
   ON k.profile=d.profile AND k.email=d.email AND k.folder_id=d.folder_id AND k.created=d.key_created
  WHERE d.profile=OLD.id AND d.email=lower(OLD.email) AND d.managed=1
 ))
BEGIN
 DELETE FROM monitor_permissions WHERE profile=OLD.id;
END;
