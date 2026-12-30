-- Explicit one-time operator-authorized enrollment recovery, not a webhook
-- receipt, periodic scanner or authority to override prior role decisions.
CREATE TABLE workflow_drive_enrollment_backfill (
 id TEXT PRIMARY KEY CHECK(length(id)=64 AND id NOT GLOB '*[^0-9a-f]*'),
 project_id TEXT NOT NULL CHECK(substr(project_id,1,3)='pr_' AND length(project_id) BETWEEN 4 AND 183),
 auth_config_id TEXT NOT NULL CHECK(substr(auth_config_id,1,3)='ac_' AND length(auth_config_id) BETWEEN 4 AND 183),
 provider_user_id TEXT NOT NULL CHECK(length(provider_user_id) BETWEEN 1 AND 200),
 binding_hash TEXT CHECK(binding_hash IS NULL OR (length(binding_hash)=64 AND binding_hash NOT GLOB '*[^0-9a-f]*')),
 created INTEGER NOT NULL CHECK(created>0),
 expires INTEGER NOT NULL CHECK(expires=created+86400),
 next_attempt INTEGER NOT NULL CHECK(next_attempt>=created),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','working','done','failed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 16),
 lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
 completed INTEGER,
 CHECK((status='working' AND lease IS NOT NULL AND lease_until>0) OR (status!='working' AND lease IS NULL AND lease_until=0)),
 CHECK((status IN ('done','failed') AND completed IS NOT NULL) OR (status IN ('pending','working') AND completed IS NULL))
);
CREATE UNIQUE INDEX workflow_drive_one_active_backfill ON workflow_drive_enrollment_backfill((1)) WHERE status IN ('pending','working');
CREATE INDEX workflow_drive_enrollment_backfill_due ON workflow_drive_enrollment_backfill(status,next_attempt);
CREATE TRIGGER workflow_drive_backfill_immutable BEFORE UPDATE ON workflow_drive_enrollment_backfill
WHEN NEW.id<>OLD.id OR NEW.project_id<>OLD.project_id OR NEW.auth_config_id<>OLD.auth_config_id OR NEW.provider_user_id<>OLD.provider_user_id OR NEW.created<>OLD.created OR NEW.expires<>OLD.expires OR (OLD.binding_hash IS NOT NULL AND NEW.binding_hash IS NOT OLD.binding_hash) OR NEW.attempts<OLD.attempts OR NEW.attempts>OLD.attempts+1 OR OLD.status IN ('done','failed')
BEGIN SELECT RAISE(ABORT,'immutable enrollment backfill intent'); END;
