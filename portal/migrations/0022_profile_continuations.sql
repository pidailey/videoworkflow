-- Bounded human profile mutation: one provider operation per invocation.
-- Only a successful exact private phase yields the next one-use token.
ALTER TABLE portal_server_profiles ADD COLUMN operation_token_hash TEXT;
ALTER TABLE portal_server_profiles ADD COLUMN operation_hash TEXT;
ALTER TABLE portal_server_profiles ADD COLUMN operation_phase TEXT;
ALTER TABLE portal_server_profiles ADD COLUMN operation_expires INTEGER NOT NULL DEFAULT 0;
