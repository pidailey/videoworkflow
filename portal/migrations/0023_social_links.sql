-- Publishing account links are private. No provider secrets, OAuth codes,
-- raw session URIs or raw email copies. Never infer a link from an alias.
CREATE TABLE portal_social_link_attempts (
 state_hash TEXT PRIMARY KEY CHECK(length(state_hash)=64 AND state_hash NOT GLOB '*[^0-9a-f]*'),
 account_id TEXT NOT NULL REFERENCES portal_key_accounts(id) ON DELETE CASCADE CHECK(length(account_id)=22 AND account_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 account_revision INTEGER NOT NULL CHECK(account_revision>0),
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64 AND owner_ref NOT GLOB '*[^0-9a-f]*'),
 session_hash TEXT NOT NULL CHECK(length(session_hash)=64 AND session_hash NOT GLOB '*[^0-9a-f]*'),
 platform TEXT NOT NULL CHECK(platform IN ('youtube','tiktok','instagram','facebook')),
 project TEXT NOT NULL CHECK(substr(project,1,3)='pr_' AND length(project) BETWEEN 4 AND 183 AND project NOT GLOB '*[^A-Za-z0-9_-]*'),
 config TEXT NOT NULL CHECK(substr(config,1,3)='ac_' AND length(config) BETWEEN 4 AND 183 AND config NOT GLOB '*[^A-Za-z0-9_-]*'),
 connection TEXT NOT NULL UNIQUE CHECK(substr(connection,1,3)='ca_' AND length(connection) BETWEEN 4 AND 183 AND connection NOT GLOB '*[^A-Za-z0-9_-]*'),
 user_id TEXT NOT NULL CHECK(user_id='pidailey-upload-'||account_id),
 verifier_url TEXT NOT NULL CHECK(length(verifier_url) BETWEEN 25 AND 400 AND substr(verifier_url,1,8)='https://'),
 issued INTEGER NOT NULL CHECK(issued>0), expires INTEGER NOT NULL CHECK(expires=issued+600),
 callback_verified_at INTEGER,
 callback_session_hash TEXT UNIQUE,
 callback_receipt TEXT UNIQUE,
 CHECK((callback_verified_at IS NULL AND callback_session_hash IS NULL AND callback_receipt IS NULL) OR
 (callback_verified_at IS NOT NULL AND callback_verified_at>=issued AND callback_verified_at<expires
 AND callback_session_hash IS NOT NULL AND length(callback_session_hash)=64 AND callback_session_hash NOT GLOB '*[^0-9a-f]*'
 AND callback_receipt IS NOT NULL AND length(callback_receipt)=64 AND callback_receipt NOT GLOB '*[^0-9a-f]*')),
 UNIQUE(account_id,platform), UNIQUE(session_hash)
);
CREATE INDEX portal_social_attempt_expire ON portal_social_link_attempts(expires);
CREATE TABLE portal_social_links (
 account_id TEXT NOT NULL REFERENCES portal_key_accounts(id) ON DELETE CASCADE,
 account_revision INTEGER NOT NULL CHECK(account_revision>0),
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64 AND owner_ref NOT GLOB '*[^0-9a-f]*'),
 platform TEXT NOT NULL CHECK(platform IN ('youtube','tiktok','instagram','facebook')),
 project TEXT NOT NULL, config TEXT NOT NULL, connection TEXT NOT NULL UNIQUE,
 user_id TEXT NOT NULL CHECK(user_id='pidailey-upload-'||account_id),
 subject TEXT NOT NULL, target TEXT NOT NULL, label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 120),
 email_matched INTEGER NOT NULL CHECK(email_matched IN (0,1)) CHECK(platform IN ('instagram','tiktok') OR email_matched=1),
 callback_verified_at INTEGER NOT NULL CHECK(callback_verified_at>0),
 link_attempt_hash TEXT NOT NULL UNIQUE CHECK(length(link_attempt_hash)=64 AND link_attempt_hash NOT GLOB '*[^0-9a-f]*'),
 callback_receipt TEXT NOT NULL UNIQUE CHECK(length(callback_receipt)=64 AND callback_receipt NOT GLOB '*[^0-9a-f]*'),
 linked_at INTEGER NOT NULL CHECK(linked_at>=callback_verified_at),
 PRIMARY KEY(account_id,platform), UNIQUE(platform,subject), UNIQUE(platform,target),
 CHECK(platform NOT IN ('instagram','tiktok') OR subject=target)
);
-- Changes to account identity/generation or role invalidate outstanding
-- attempts; durable links retain their exact revision/owner scope and need a
-- separate fresh reauthorization before use if that scope changes.
CREATE TRIGGER portal_social_clear_attempts AFTER UPDATE OF revision,status,access,email,owner_ref,drive_profile ON portal_key_accounts
WHEN NEW.revision<>OLD.revision OR NEW.status<>OLD.status OR NEW.access<>OLD.access OR NEW.email<>OLD.email OR NEW.owner_ref<>OLD.owner_ref OR NEW.drive_profile<>OLD.drive_profile
BEGIN DELETE FROM portal_social_link_attempts WHERE account_id=NEW.id; END;
CREATE TRIGGER portal_social_logout_attempts AFTER DELETE ON portal_key_sessions
BEGIN DELETE FROM portal_social_link_attempts WHERE session_hash=OLD.id; END;
