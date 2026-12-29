-- Account-private deterministic jobs; never mirror payloads, signing keys or
-- outputs into public Git, shared analytics, or native Video run records.
CREATE TABLE IF NOT EXISTS platform_service_jobs (
 id TEXT PRIMARY KEY NOT NULL,
 account_id TEXT NOT NULL REFERENCES portal_key_accounts(id) ON DELETE CASCADE,
 owner_ref TEXT NOT NULL,
 request_key TEXT NOT NULL,
 request_digest TEXT NOT NULL CHECK(length(request_digest)=64),
 trigger_kind TEXT NOT NULL CHECK(trigger_kind IN ('manual','schedule','webhook')),
 trigger_id TEXT,
 status TEXT NOT NULL CHECK(status IN ('completed','waiting_approval','failed')),
 revision INTEGER NOT NULL CHECK(revision>0),
 spec_json TEXT NOT NULL, state_json TEXT NOT NULL, approvals_json TEXT NOT NULL,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 UNIQUE(account_id,owner_ref,request_key)
);
CREATE INDEX IF NOT EXISTS platform_jobs_owner_time ON platform_service_jobs(account_id,owner_ref,created_at DESC,id);
CREATE INDEX IF NOT EXISTS platform_jobs_expiry ON platform_service_jobs(expires_at,id);
CREATE TABLE IF NOT EXISTS platform_service_triggers (
 id TEXT PRIMARY KEY NOT NULL,
 account_id TEXT NOT NULL REFERENCES portal_key_accounts(id) ON DELETE CASCADE,
 account_revision INTEGER NOT NULL CHECK(account_revision>0),
 owner_ref TEXT NOT NULL,
 key_created TEXT NOT NULL,
 request_key TEXT NOT NULL, request_digest TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('daily_utc','webhook')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 spec_json TEXT NOT NULL, created_at INTEGER NOT NULL, next_due INTEGER,
 UNIQUE(account_id,owner_ref,request_key)
);
CREATE INDEX IF NOT EXISTS platform_triggers_owner ON platform_service_triggers(account_id,owner_ref,created_at DESC,id);
CREATE INDEX IF NOT EXISTS platform_triggers_due ON platform_service_triggers(enabled,kind,next_due);
-- A durable authorization is never silently transferred across reassignment,
-- revocation, or a new account generation. Release its schedule capacity too.
CREATE TRIGGER IF NOT EXISTS platform_service_invalidate_delegations
AFTER UPDATE OF status, access, revision, owner_ref, drive_profile ON portal_key_accounts
WHEN NEW.status<>OLD.status OR NEW.access<>OLD.access OR NEW.revision<>OLD.revision OR NEW.owner_ref<>OLD.owner_ref OR NEW.drive_profile<>OLD.drive_profile
BEGIN
 UPDATE platform_service_triggers SET enabled=0,revision=revision+1,spec_json='{}' WHERE account_id=NEW.id AND enabled=1;
END;
-- Steady traffic also drains expired rows instead of relying on one daily
-- sweep to keep up with a growing number of registered human accounts.
CREATE TRIGGER IF NOT EXISTS platform_jobs_incremental_expiry
AFTER INSERT ON platform_service_jobs
BEGIN
 DELETE FROM platform_service_jobs WHERE id IN
 (SELECT id FROM platform_service_jobs WHERE expires_at<=NEW.created_at ORDER BY expires_at LIMIT 2);
END;
