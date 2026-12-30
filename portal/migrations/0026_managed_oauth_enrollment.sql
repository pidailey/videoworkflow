-- Isolated invitation-only enrollment; never create a normal login session
-- or grant access from an OAuth callback. Existing membership is untouched.
CREATE TABLE portal_managed_enrollment_invitations (
 id TEXT PRIMARY KEY CHECK(length(id)=64 AND id NOT GLOB '*[^0-9a-f]*'),
 token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
 owner_id TEXT NOT NULL REFERENCES portal_key_accounts(id) ON DELETE CASCADE,
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64 AND owner_ref NOT GLOB '*[^0-9a-f]*'),
 owner_revision INTEGER NOT NULL CHECK(owner_revision>0),
 email TEXT NOT NULL UNIQUE CHECK(email=lower(email) AND length(email) BETWEEN 3 AND 254),
 project TEXT NOT NULL, auth_config TEXT NOT NULL, provider_user_id TEXT NOT NULL, verifier_url TEXT NOT NULL,
 issued INTEGER NOT NULL CHECK(issued>0), expires INTEGER NOT NULL CHECK(expires=issued+86400),
 phase TEXT NOT NULL DEFAULT 'open' CHECK(phase IN ('open','verified','link_reserved','linked','callback_claimed','callback_verified')),
 sends INTEGER NOT NULL DEFAULT 0 CHECK(sends BETWEEN 0 AND 3),
 otp_verified_at INTEGER,
 connection TEXT UNIQUE,
 callback_claim_hash TEXT UNIQUE,
 callback_verified_at INTEGER,
 CHECK((phase='open' AND otp_verified_at IS NULL) OR (phase<>'open' AND otp_verified_at>=issued AND otp_verified_at<expires)),
 CHECK((phase IN ('open','verified','link_reserved') AND connection IS NULL) OR (phase IN ('linked','callback_claimed','callback_verified') AND connection IS NOT NULL)),
 CHECK((phase IN ('callback_claimed','callback_verified') AND callback_claim_hash IS NOT NULL) OR
       (phase NOT IN ('callback_claimed','callback_verified') AND callback_claim_hash IS NULL)),
 CHECK((phase='callback_verified' AND callback_verified_at>=otp_verified_at AND callback_verified_at<expires) OR (phase!='callback_verified' AND callback_verified_at IS NULL))
);
CREATE INDEX portal_managed_enrollment_invite_expire ON portal_managed_enrollment_invitations(expires);
CREATE TABLE portal_managed_enrollment_otps (
 invitation_id TEXT PRIMARY KEY REFERENCES portal_managed_enrollment_invitations(id) ON DELETE CASCADE,
 challenge_id TEXT NOT NULL UNIQUE CHECK(length(challenge_id)=64 AND challenge_id NOT GLOB '*[^0-9a-f]*'),
 code_hash TEXT NOT NULL CHECK(length(code_hash)=64 AND code_hash NOT GLOB '*[^0-9a-f]*'),
 issued INTEGER NOT NULL CHECK(issued>0), expires INTEGER NOT NULL CHECK(expires=issued+600),
 status TEXT NOT NULL CHECK(status IN ('sending','sent')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5)
);
CREATE TABLE portal_managed_enrollment_sessions (
 id TEXT PRIMARY KEY CHECK(length(id)=64 AND id NOT GLOB '*[^0-9a-f]*'),
 invitation_id TEXT NOT NULL UNIQUE REFERENCES portal_managed_enrollment_invitations(id) ON DELETE CASCADE,
 issued INTEGER NOT NULL CHECK(issued>0), expires INTEGER NOT NULL CHECK(expires=issued+900)
);
CREATE INDEX portal_managed_enrollment_session_expire ON portal_managed_enrollment_sessions(expires);
CREATE TABLE portal_managed_enrollment_daily (
 day INTEGER PRIMARY KEY, invites INTEGER NOT NULL CHECK(invites BETWEEN 1 AND 12)
);
-- Keep one minimal durable successful authorization/effect receipt, never
-- OTPs, invite tokens, callback URIs, browser cookies or provider credentials.
CREATE TABLE portal_managed_enrollment_proofs (
 invitation_id TEXT PRIMARY KEY CHECK(length(invitation_id)=64),
 owner_id TEXT NOT NULL, owner_ref TEXT NOT NULL, owner_revision INTEGER NOT NULL CHECK(owner_revision>0),
 email TEXT NOT NULL UNIQUE, project TEXT NOT NULL, auth_config TEXT NOT NULL, provider_user_id TEXT NOT NULL,
 provider_profile TEXT NOT NULL UNIQUE, connection_hash TEXT NOT NULL UNIQUE CHECK(length(connection_hash)=64),
 otp_verified_at INTEGER NOT NULL, callback_verified_at INTEGER NOT NULL, created INTEGER NOT NULL,
 revoked_at INTEGER CHECK(revoked_at IS NULL OR revoked_at>=created),
 CHECK(created>=callback_verified_at AND callback_verified_at>=otp_verified_at)
);
CREATE TRIGGER portal_managed_enrollment_invite_immutable BEFORE UPDATE ON portal_managed_enrollment_invitations
WHEN NEW.id<>OLD.id OR NEW.token_hash<>OLD.token_hash OR NEW.owner_id<>OLD.owner_id OR NEW.owner_ref<>OLD.owner_ref OR NEW.owner_revision<>OLD.owner_revision OR NEW.email<>OLD.email OR NEW.project<>OLD.project OR NEW.auth_config<>OLD.auth_config OR NEW.provider_user_id<>OLD.provider_user_id OR NEW.verifier_url<>OLD.verifier_url OR NEW.issued<>OLD.issued OR NEW.expires<>OLD.expires OR NEW.sends<OLD.sends OR NEW.sends>OLD.sends+1 OR
 NOT ((NEW.phase=OLD.phase AND OLD.phase='open' AND NEW.sends=OLD.sends+1) OR (OLD.phase='open' AND NEW.phase='verified') OR (OLD.phase='verified' AND NEW.phase='link_reserved') OR (OLD.phase='link_reserved' AND NEW.phase='linked') OR (OLD.phase='linked' AND NEW.phase='callback_claimed') OR (OLD.phase='callback_claimed' AND NEW.phase='callback_verified')) OR (OLD.otp_verified_at IS NOT NULL AND NEW.otp_verified_at IS NOT OLD.otp_verified_at) OR (OLD.connection IS NOT NULL AND NEW.connection IS NOT OLD.connection) OR (OLD.callback_claim_hash IS NOT NULL AND NEW.callback_claim_hash IS NOT OLD.callback_claim_hash)
BEGIN SELECT RAISE(ABORT,'invalid enrollment transition'); END;
CREATE TRIGGER portal_managed_enrollment_proof_immutable BEFORE UPDATE ON portal_managed_enrollment_proofs
WHEN NEW.invitation_id<>OLD.invitation_id OR NEW.owner_id<>OLD.owner_id OR NEW.owner_ref<>OLD.owner_ref OR NEW.owner_revision<>OLD.owner_revision OR NEW.email<>OLD.email OR NEW.project<>OLD.project OR NEW.auth_config<>OLD.auth_config OR NEW.provider_user_id<>OLD.provider_user_id OR NEW.provider_profile<>OLD.provider_profile OR NEW.connection_hash<>OLD.connection_hash OR NEW.otp_verified_at<>OLD.otp_verified_at OR NEW.callback_verified_at<>OLD.callback_verified_at OR NEW.created<>OLD.created OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
BEGIN SELECT RAISE(ABORT,'immutable enrollment proof'); END;
CREATE TRIGGER portal_managed_enrollment_proof_keep BEFORE DELETE ON portal_managed_enrollment_proofs
BEGIN SELECT RAISE(ABORT,'enrollment proof required'); END;
CREATE TRIGGER portal_managed_enrollment_owner_changed AFTER UPDATE OF revision,status,access,email,owner_ref,drive_profile ON portal_key_accounts
WHEN NEW.revision<>OLD.revision OR NEW.status<>OLD.status OR NEW.access<>OLD.access OR NEW.email<>OLD.email OR NEW.owner_ref<>OLD.owner_ref OR NEW.drive_profile<>OLD.drive_profile
BEGIN DELETE FROM portal_managed_enrollment_invitations WHERE owner_id=NEW.id; END;
