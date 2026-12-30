-- Reserve before contacting Composio. A scoped session may initiate one
-- external link, and redeem one deferred URI, while current.
CREATE TABLE portal_social_oauth_runtime (
 runtime_id TEXT PRIMARY KEY CHECK(length(runtime_id)=64 AND runtime_id NOT GLOB '*[^0-9a-f]*'),
 account_id TEXT NOT NULL REFERENCES portal_key_accounts(id) ON DELETE CASCADE CHECK(length(account_id)=22),
 account_revision INTEGER NOT NULL CHECK(account_revision>0),
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64 AND owner_ref NOT GLOB '*[^0-9a-f]*'),
 session_hash TEXT NOT NULL UNIQUE CHECK(length(session_hash)=64 AND session_hash NOT GLOB '*[^0-9a-f]*'),
 platform TEXT NOT NULL CHECK(platform IN ('youtube','tiktok','instagram','facebook')),
 project TEXT NOT NULL CHECK(substr(project,1,3)='pr_' AND length(project) BETWEEN 4 AND 183),
 config TEXT NOT NULL CHECK(substr(config,1,3)='ac_' AND length(config) BETWEEN 4 AND 183),
 verifier_url TEXT NOT NULL CHECK(substr(verifier_url,1,8)='https://' AND length(verifier_url) BETWEEN 25 AND 400),
 issued INTEGER NOT NULL CHECK(issued>0),
 expires INTEGER NOT NULL CHECK(expires=issued+600),
 phase TEXT NOT NULL DEFAULT 'reserved' CHECK(phase IN ('reserved','linked','redeeming','verified')),
 connection TEXT UNIQUE CHECK(connection IS NULL OR (substr(connection,1,3)='ca_' AND length(connection) BETWEEN 4 AND 183)),
 state_hash TEXT UNIQUE CHECK(state_hash IS NULL OR (length(state_hash)=64 AND state_hash NOT GLOB '*[^0-9a-f]*')),
 callback_claim_hash TEXT UNIQUE CHECK(callback_claim_hash IS NULL OR (length(callback_claim_hash)=64 AND callback_claim_hash NOT GLOB '*[^0-9a-f]*')),
 UNIQUE(account_id,platform),
 CHECK((phase='reserved' AND connection IS NULL AND state_hash IS NULL AND callback_claim_hash IS NULL) OR
       (phase='linked' AND connection IS NOT NULL AND state_hash IS NOT NULL AND callback_claim_hash IS NULL) OR
       (phase IN ('redeeming','verified') AND connection IS NOT NULL AND state_hash IS NOT NULL AND callback_claim_hash IS NOT NULL))
);
CREATE INDEX portal_social_oauth_runtime_expire ON portal_social_oauth_runtime(expires);
-- The URI digest is a one-use safety tombstone, not the raw callback/session
-- URI, token or user identity. It survives expiry and logout so an ambiguous
-- external redemption is never repeated across new attempts. Do not prune
-- without a verified upper bound on the provider URI acceptance lifetime.
CREATE TABLE portal_social_oauth_callback_claims (
 uri_hash TEXT PRIMARY KEY CHECK(length(uri_hash)=64 AND uri_hash NOT GLOB '*[^0-9a-f]*'),
 runtime_id TEXT NOT NULL UNIQUE CHECK(length(runtime_id)=64 AND runtime_id NOT GLOB '*[^0-9a-f]*'),
 claimed INTEGER NOT NULL CHECK(claimed>0)
);
CREATE TRIGGER portal_social_oauth_runtime_immutable BEFORE UPDATE ON portal_social_oauth_runtime
WHEN NEW.runtime_id<>OLD.runtime_id OR NEW.account_id<>OLD.account_id OR NEW.account_revision<>OLD.account_revision OR
 NEW.owner_ref<>OLD.owner_ref OR NEW.session_hash<>OLD.session_hash OR NEW.platform<>OLD.platform OR
 NEW.project<>OLD.project OR NEW.config<>OLD.config OR NEW.verifier_url<>OLD.verifier_url OR
 NEW.issued<>OLD.issued OR NEW.expires<>OLD.expires OR
 NOT ((OLD.phase='reserved' AND NEW.phase='linked') OR (OLD.phase='linked' AND NEW.phase='redeeming') OR (OLD.phase='redeeming' AND NEW.phase='verified')) OR
 (OLD.connection IS NOT NULL AND NEW.connection IS NOT OLD.connection) OR
 (OLD.state_hash IS NOT NULL AND NEW.state_hash IS NOT OLD.state_hash) OR
 (OLD.callback_claim_hash IS NOT NULL AND NEW.callback_claim_hash IS NOT OLD.callback_claim_hash)
BEGIN SELECT RAISE(ABORT,'invalid social OAuth transition'); END;
CREATE TRIGGER portal_social_oauth_callback_immutable BEFORE UPDATE ON portal_social_oauth_callback_claims
BEGIN SELECT RAISE(ABORT,'immutable callback claim'); END;
CREATE TRIGGER portal_social_oauth_callback_keep BEFORE DELETE ON portal_social_oauth_callback_claims
BEGIN SELECT RAISE(ABORT,'callback replay receipt required'); END;
CREATE TRIGGER portal_social_oauth_clear_actor AFTER UPDATE OF revision,status,access,email,owner_ref,drive_profile ON portal_key_accounts
WHEN NEW.revision<>OLD.revision OR NEW.status<>OLD.status OR NEW.access<>OLD.access OR NEW.email<>OLD.email OR NEW.owner_ref<>OLD.owner_ref OR NEW.drive_profile<>OLD.drive_profile
BEGIN DELETE FROM portal_social_oauth_runtime WHERE account_id=NEW.id; END;
CREATE TRIGGER portal_social_oauth_logout AFTER DELETE ON portal_key_sessions
BEGIN DELETE FROM portal_social_oauth_runtime WHERE session_hash=OLD.id; END;
CREATE TRIGGER portal_social_oauth_drop_attempt AFTER DELETE ON portal_social_oauth_runtime
WHEN OLD.state_hash IS NOT NULL
BEGIN DELETE FROM portal_social_link_attempts WHERE state_hash=OLD.state_hash; END;
CREATE TRIGGER portal_social_oauth_attempt_consumed AFTER DELETE ON portal_social_link_attempts
BEGIN DELETE FROM portal_social_oauth_runtime WHERE state_hash=OLD.state_hash; END;
