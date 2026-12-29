-- DESTRUCTIVE, dedicated Workflow portal D1 ONLY. Apply in one D1 batch
-- AFTER the additive 0010/0011 schema is verified, both replacement Workers
-- are serving the new Drive key/OTP contract, and legacy routes are disabled.
-- Explicit owner-authorized retirement of old email/password accounts and the
-- records belonging to that auth flow. Never copy them to the new tables.
-- Child tables first; independent historical portal_run_creators is retained.
DROP TABLE portal_access_actions;
DROP TABLE portal_account_profiles;
DROP TABLE portal_sessions;
DROP TABLE portal_challenges;
DROP TABLE portal_limits;
DROP TABLE portal_accounts;
