-- A single private provider staging attempt for each immutable social job.
-- No presigned URL or API credential is persisted. Ambiguity is a tombstone,
-- not permission to allocate a new object or replay a PUT.
CREATE TABLE portal_social_stage (
 job_id TEXT PRIMARY KEY REFERENCES portal_social_upload_jobs(job_id),
 scope_hash TEXT NOT NULL CHECK(length(scope_hash)=64),
 consent_hash TEXT NOT NULL CHECK(length(consent_hash)=64),
 policy_hash TEXT NOT NULL CHECK(length(policy_hash)=64),
 tool_slug TEXT NOT NULL CHECK(tool_slug IN ('INSTAGRAM_POST_IG_USER_MEDIA','FACEBOOK_PUBLISH_PAGE_REEL','TIKTOK_UPLOAD_VIDEO')),
 filename TEXT NOT NULL CHECK(length(filename) BETWEEN 5 AND 120),
 size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 4194304),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 md5 TEXT NOT NULL CHECK(length(md5)=32),
 duration_ms INTEGER NOT NULL CHECK(duration_ms BETWEEN 1 AND 600000),
 state TEXT NOT NULL CHECK(state IN ('reserved','allocated','putting','verified','uncertain')),
 lease_epoch INTEGER NOT NULL CHECK(lease_epoch>0),
 created INTEGER NOT NULL,
 updated INTEGER NOT NULL CHECK(updated>=created),
 provider_file_id TEXT UNIQUE,
 storage_key TEXT UNIQUE,
 expires_ms INTEGER,
 integrity TEXT CHECK(integrity IS NULL OR integrity IN ('s3-sha256','s3-single-put-md5')),
 CHECK((state='reserved' AND provider_file_id IS NULL AND storage_key IS NULL AND expires_ms IS NULL AND integrity IS NULL) OR
       (state IN ('allocated','putting','verified') AND provider_file_id IS NOT NULL AND storage_key IS NOT NULL AND expires_ms>0 AND
          ((state='verified' AND integrity IS NOT NULL) OR (state<>'verified' AND integrity IS NULL))) OR
       (state='uncertain' AND integrity IS NULL))
);
CREATE TRIGGER portal_social_stage_immutable BEFORE UPDATE ON portal_social_stage
WHEN NEW.job_id<>OLD.job_id OR NEW.scope_hash<>OLD.scope_hash OR NEW.consent_hash<>OLD.consent_hash OR NEW.policy_hash<>OLD.policy_hash OR NEW.tool_slug<>OLD.tool_slug OR NEW.filename<>OLD.filename OR NEW.size_bytes<>OLD.size_bytes OR NEW.sha256<>OLD.sha256 OR NEW.md5<>OLD.md5 OR NEW.duration_ms<>OLD.duration_ms OR NEW.lease_epoch<>OLD.lease_epoch OR NEW.created<>OLD.created OR NEW.updated<OLD.updated OR
 (OLD.provider_file_id IS NOT NULL AND NEW.provider_file_id IS NOT OLD.provider_file_id) OR
 (OLD.storage_key IS NOT NULL AND NEW.storage_key IS NOT OLD.storage_key) OR
 (OLD.expires_ms IS NOT NULL AND NEW.expires_ms IS NOT OLD.expires_ms) OR
 NOT ((OLD.state='reserved' AND NEW.state IN ('allocated','uncertain')) OR (OLD.state='allocated' AND NEW.state IN ('putting','uncertain')) OR (OLD.state='putting' AND NEW.state IN ('verified','uncertain')))
BEGIN SELECT RAISE(ABORT,'immutable staging receipt'); END;
CREATE TRIGGER portal_social_stage_keep BEFORE DELETE ON portal_social_stage
BEGIN SELECT RAISE(ABORT,'staging dedupe receipt required'); END;
