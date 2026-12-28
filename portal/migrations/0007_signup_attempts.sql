-- Apply atomically to the Workflow portal D1 before deploying auth.js.
-- Preserve all challenges, including live/sending/consumed and existing counts.
CREATE TABLE portal_challenges_next (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL, email TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('signup','login')),
 salt TEXT, password_hash TEXT, code_hash TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('sending','sent','failed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND CASE WHEN purpose='signup' THEN 10 ELSE 5 END),
 expires INTEGER NOT NULL, consumed_nonce TEXT, created INTEGER NOT NULL
);
INSERT INTO portal_challenges_next(id,account_id,email,purpose,salt,password_hash,code_hash,status,attempts,expires,consumed_nonce,created)
SELECT id,account_id,email,purpose,salt,password_hash,code_hash,status,attempts,expires,consumed_nonce,created FROM portal_challenges;
DROP TABLE portal_challenges;
ALTER TABLE portal_challenges_next RENAME TO portal_challenges;
CREATE INDEX portal_challenges_expire ON portal_challenges(expires);
CREATE INDEX portal_challenges_email ON portal_challenges(email,purpose,created);
