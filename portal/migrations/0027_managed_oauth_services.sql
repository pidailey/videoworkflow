-- Optional owner-only managed service provisioning. These private receipts
-- never activate a runtime provider binding or alter existing OAuth accounts.
CREATE TABLE portal_managed_oauth_attempts (
 runtime_id TEXT PRIMARY KEY CHECK(length(runtime_id)=64 AND runtime_id NOT GLOB '*[^0-9a-f]*'),
 account_id TEXT NOT NULL REFERENCES portal_key_accounts(id) ON DELETE CASCADE,
 account_revision INTEGER NOT NULL CHECK(account_revision>0), owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64 AND owner_ref NOT GLOB '*[^a-f0-9]*'),
 session_hash TEXT NOT NULL UNIQUE CHECK(length(session_hash)=64 AND session_hash NOT GLOB '*[^0-9a-f]*'),
 actor_role TEXT NOT NULL CHECK(actor_role='owner'),
 service TEXT NOT NULL UNIQUE CHECK(length(service) BETWEEN 2 AND 64 AND service NOT GLOB '*[^a-z0-9-]*'),
 project TEXT NOT NULL CHECK(substr(project,1,3)='pr_' AND length(project) BETWEEN 4 AND 183),
 config TEXT NOT NULL CHECK(substr(config,1,3)='ac_' AND length(config) BETWEEN 4 AND 183),
 toolkit TEXT NOT NULL CHECK(length(toolkit) BETWEEN 2 AND 80 AND toolkit NOT GLOB '*[^a-z0-9_-]*'),
 user_id TEXT NOT NULL UNIQUE CHECK(substr(user_id,1,17)='pidailey-service-' AND length(user_id)=81),
 verifier_url TEXT NOT NULL CHECK(substr(verifier_url,1,8)='https://' AND length(verifier_url) BETWEEN 25 AND 400),
 issued INTEGER NOT NULL CHECK(issued>0), expires INTEGER NOT NULL CHECK(expires=issued+600),
 phase TEXT NOT NULL DEFAULT 'reserved' CHECK(phase IN ('reserved','linked','redeeming','verified')),
 connection TEXT UNIQUE CHECK(connection IS NULL OR (substr(connection,1,3)='ca_' AND length(connection) BETWEEN 4 AND 183)),
 callback_uri_hash TEXT UNIQUE CHECK(callback_uri_hash IS NULL OR (length(callback_uri_hash)=64 AND callback_uri_hash NOT GLOB '*[^0-9a-f]*')),
 callback_at INTEGER,callback_receipt TEXT UNIQUE CHECK(callback_receipt IS NULL OR (length(callback_receipt)=64 AND callback_receipt NOT GLOB '*[^0-9a-f]*')),
 CHECK((phase='reserved' AND connection IS NULL AND callback_uri_hash IS NULL AND callback_at IS NULL AND callback_receipt IS NULL) OR
 (phase='linked' AND connection IS NOT NULL AND callback_uri_hash IS NULL AND callback_at IS NULL AND callback_receipt IS NULL) OR
 (phase='redeeming' AND connection IS NOT NULL AND callback_uri_hash IS NOT NULL AND callback_at IS NULL AND callback_receipt IS NULL) OR
 (phase='verified' AND connection IS NOT NULL AND callback_uri_hash IS NOT NULL AND callback_at>=issued AND callback_at<expires AND callback_receipt IS NOT NULL))
);
CREATE INDEX portal_managed_oauth_attempt_expiry ON portal_managed_oauth_attempts(expires);
CREATE TABLE portal_managed_oauth_links (
 service TEXT PRIMARY KEY, project TEXT NOT NULL, config TEXT NOT NULL UNIQUE, toolkit TEXT NOT NULL,
 connection TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL UNIQUE,
 initiator_account_id TEXT NOT NULL, initiator_revision INTEGER NOT NULL, initiator_owner_ref TEXT NOT NULL,
 approved_by TEXT NOT NULL, approved_revision INTEGER NOT NULL, approved_owner_ref TEXT NOT NULL,
 attempt_id TEXT NOT NULL UNIQUE, callback_receipt TEXT NOT NULL UNIQUE, consent_digest TEXT NOT NULL UNIQUE,
 linked_at INTEGER NOT NULL CHECK(linked_at>0)
);
CREATE TRIGGER portal_managed_oauth_attempt_immutable BEFORE UPDATE ON portal_managed_oauth_attempts
WHEN NEW.runtime_id<>OLD.runtime_id OR NEW.account_id<>OLD.account_id OR NEW.account_revision<>OLD.account_revision OR NEW.owner_ref<>OLD.owner_ref OR NEW.session_hash<>OLD.session_hash OR NEW.actor_role<>OLD.actor_role OR NEW.service<>OLD.service OR NEW.project<>OLD.project OR NEW.config<>OLD.config OR NEW.toolkit<>OLD.toolkit OR NEW.user_id<>OLD.user_id OR NEW.verifier_url<>OLD.verifier_url OR NEW.issued<>OLD.issued OR NEW.expires<>OLD.expires OR
 NOT ((OLD.phase='reserved' AND NEW.phase='linked') OR (OLD.phase='linked' AND NEW.phase='redeeming') OR (OLD.phase='redeeming' AND NEW.phase='verified')) OR
 (OLD.connection IS NOT NULL AND NEW.connection IS NOT OLD.connection) OR (OLD.callback_uri_hash IS NOT NULL AND NEW.callback_uri_hash IS NOT OLD.callback_uri_hash) OR (OLD.callback_at IS NOT NULL AND NEW.callback_at IS NOT OLD.callback_at) OR (OLD.callback_receipt IS NOT NULL AND NEW.callback_receipt IS NOT OLD.callback_receipt)
BEGIN SELECT RAISE(ABORT,'invalid managed OAuth transition'); END;
CREATE TRIGGER portal_managed_oauth_link_immutable BEFORE UPDATE ON portal_managed_oauth_links BEGIN SELECT RAISE(ABORT,'immutable managed OAuth receipt'); END;
CREATE TRIGGER portal_managed_oauth_link_keep BEFORE DELETE ON portal_managed_oauth_links BEGIN SELECT RAISE(ABORT,'preserve managed OAuth receipt for explicit recovery'); END;
-- One normal signed-in Portal session cannot start multiple callback purposes.
-- Enrollment uses an independent restricted HMAC namespace/session; callback
-- dispatcher rejects mixed current cookies and claims in the existing global
-- portal_social_oauth_callback_claims table before redeeming any URI.
CREATE TRIGGER portal_managed_oauth_no_social_session BEFORE INSERT ON portal_managed_oauth_attempts
WHEN EXISTS(SELECT 1 FROM portal_social_oauth_runtime WHERE session_hash=NEW.session_hash AND expires>NEW.issued) OR EXISTS(SELECT 1 FROM portal_social_link_attempts WHERE session_hash=NEW.session_hash AND expires>NEW.issued)
BEGIN SELECT RAISE(ABORT,'another OAuth purpose is active in session'); END;
CREATE TRIGGER portal_social_oauth_no_managed_session BEFORE INSERT ON portal_social_oauth_runtime
WHEN EXISTS(SELECT 1 FROM portal_managed_oauth_attempts WHERE session_hash=NEW.session_hash AND expires>NEW.issued)
BEGIN SELECT RAISE(ABORT,'another OAuth purpose is active in session'); END;
CREATE TRIGGER portal_social_link_no_managed_session BEFORE INSERT ON portal_social_link_attempts
WHEN EXISTS(SELECT 1 FROM portal_managed_oauth_attempts WHERE session_hash=NEW.session_hash AND expires>NEW.issued)
BEGIN SELECT RAISE(ABORT,'another OAuth purpose is active in session'); END;
CREATE TRIGGER portal_managed_oauth_clear_actor AFTER UPDATE OF revision,status,access,email,owner_ref,drive_profile ON portal_key_accounts
WHEN NEW.revision<>OLD.revision OR NEW.status<>OLD.status OR NEW.access<>OLD.access OR NEW.email<>OLD.email OR NEW.owner_ref<>OLD.owner_ref OR NEW.drive_profile<>OLD.drive_profile
BEGIN DELETE FROM portal_managed_oauth_attempts WHERE account_id=NEW.id; END;
CREATE TRIGGER portal_managed_oauth_logout AFTER DELETE ON portal_key_sessions BEGIN DELETE FROM portal_managed_oauth_attempts WHERE session_hash=OLD.id; END;

