-- Apply only to the Workflow portal database. Never to Console.
CREATE TABLE portal_oauth_states (
 id TEXT PRIMARY KEY, browser_hash TEXT NOT NULL, provider TEXT NOT NULL CHECK(provider IN ('google','github','apple')),
 mode TEXT NOT NULL CHECK(mode IN ('login','signup')), nonce TEXT NOT NULL, verifier TEXT NOT NULL,
 expires INTEGER NOT NULL
);
CREATE INDEX portal_oauth_states_expire ON portal_oauth_states(expires);
CREATE TABLE portal_oauth_identities (
 provider TEXT NOT NULL CHECK(provider IN ('google','github','apple')), subject_hash TEXT NOT NULL,
 account_id TEXT NOT NULL UNIQUE REFERENCES portal_accounts(id) ON DELETE CASCADE,
 PRIMARY KEY(provider,subject_hash)
);
