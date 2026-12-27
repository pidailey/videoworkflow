-- Private, self-managed profile metadata in the Workflow portal D1 only.
-- No change to account grants, credentials, sessions or the owner Console.
CREATE TABLE IF NOT EXISTS portal_account_profiles (
 account_id TEXT PRIMARY KEY REFERENCES portal_accounts(id) ON DELETE CASCADE,
 username TEXT,
 avatar_mime TEXT,
 avatar_bytes BLOB,
 updated INTEGER NOT NULL,
 CHECK(username IS NULL OR (
  typeof(username)='text' AND length(username) BETWEEN 3 AND 32
  AND substr(username,1,1) GLOB '[A-Za-z0-9]'
  AND username NOT GLOB '*[^A-Za-z0-9_.-]*'
 )),
 CHECK((avatar_mime IS NULL AND avatar_bytes IS NULL) OR (
  avatar_mime IS NOT NULL AND avatar_bytes IS NOT NULL
  AND avatar_mime IN ('image/jpeg','image/png','image/webp')
  AND typeof(avatar_bytes)='blob' AND length(avatar_bytes) BETWEEN 1 AND 524288
 ))
);
