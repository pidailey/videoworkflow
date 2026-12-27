-- Independent account database: never bind the private Console DB here.
CREATE TABLE portal_accounts (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','revoked')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0), created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX portal_accounts_status_id ON portal_accounts(status,id);
CREATE TABLE portal_challenges (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL, email TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('signup','login')),
 salt TEXT, password_hash TEXT, code_hash TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('sending','sent','failed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 expires INTEGER NOT NULL, consumed_nonce TEXT, created INTEGER NOT NULL
);
CREATE INDEX portal_challenges_expire ON portal_challenges(expires);
CREATE INDEX portal_challenges_email ON portal_challenges(email,purpose,created);
CREATE TABLE portal_sessions (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES portal_accounts(id),expires INTEGER NOT NULL,created INTEGER NOT NULL
);
CREATE INDEX portal_sessions_account ON portal_sessions(account_id);
CREATE INDEX portal_sessions_expire ON portal_sessions(expires);
CREATE TABLE portal_limits (bucket TEXT NOT NULL, window INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(bucket,window));
CREATE INDEX portal_limits_window ON portal_limits(window);
CREATE TRIGGER portal_revoke_sessions AFTER UPDATE OF status ON portal_accounts
WHEN NEW.status='revoked' AND OLD.status!='revoked'
BEGIN DELETE FROM portal_sessions WHERE account_id=NEW.id; END;
