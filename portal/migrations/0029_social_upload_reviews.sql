-- Short-lived explicit creator review and immutable provider disclosure intent.
-- No media, credentials, source links or provider responses are duplicated.
CREATE TABLE portal_social_upload_reviews (
 review_id TEXT PRIMARY KEY CHECK(length(review_id)=64 AND review_id NOT GLOB '*[^a-f0-9]*'),
 account_id TEXT NOT NULL REFERENCES portal_key_accounts(id) ON DELETE CASCADE,
 account_revision INTEGER NOT NULL CHECK(account_revision>0),
 session_hash TEXT NOT NULL REFERENCES portal_key_sessions(id) ON DELETE CASCADE,
 job_id TEXT NOT NULL CHECK(length(job_id)=64),
 scope_hash TEXT NOT NULL CHECK(length(scope_hash)=64),
 consent_hash TEXT NOT NULL CHECK(length(consent_hash)=64),
 source_metadata_sha256 TEXT NOT NULL CHECK(length(source_metadata_sha256)=64),
 options_json TEXT NOT NULL CHECK(length(options_json)<=512 AND json_valid(options_json)),
 created INTEGER NOT NULL, expires INTEGER NOT NULL CHECK(expires=created+600),
 UNIQUE(session_hash,job_id)
);
CREATE INDEX portal_social_upload_review_expiry ON portal_social_upload_reviews(expires);
CREATE TRIGGER portal_social_upload_review_immutable BEFORE UPDATE ON portal_social_upload_reviews
BEGIN SELECT RAISE(ABORT,'immutable publication review'); END;
CREATE TABLE portal_social_upload_options (
 job_id TEXT PRIMARY KEY REFERENCES portal_social_upload_jobs(job_id),
 source_metadata_sha256 TEXT NOT NULL CHECK(length(source_metadata_sha256)=64),
 options_json TEXT NOT NULL CHECK(length(options_json)<=512 AND json_valid(options_json))
);
CREATE TRIGGER portal_social_upload_options_immutable BEFORE UPDATE ON portal_social_upload_options
BEGIN SELECT RAISE(ABORT,'immutable publication disclosure'); END;
CREATE TRIGGER portal_social_upload_options_keep BEFORE DELETE ON portal_social_upload_options
BEGIN SELECT RAISE(ABORT,'publication disclosure receipt required'); END;
CREATE TRIGGER portal_social_upload_review_actor AFTER UPDATE OF revision,status,access,email,owner_ref,drive_profile ON portal_key_accounts
WHEN NEW.revision<>OLD.revision OR NEW.status<>OLD.status OR NEW.access<>OLD.access OR NEW.email<>OLD.email OR NEW.owner_ref<>OLD.owner_ref OR NEW.drive_profile<>OLD.drive_profile
BEGIN DELETE FROM portal_social_upload_reviews WHERE account_id=NEW.id; END;
