-- Private recovery journal: only one accepted identity can own a setup lease.
-- Raw auth token bytes and proof are never persisted.
ALTER TABLE portal_drive_enrollments ADD COLUMN key_ready_at INTEGER;
CREATE TABLE portal_drive_provisioning (
 enrollment_id TEXT PRIMARY KEY REFERENCES portal_drive_enrollments(id),
 email TEXT NOT NULL, auth_config_id TEXT NOT NULL,
 root_id TEXT, root_intent INTEGER NOT NULL DEFAULT 0 CHECK(root_intent IN (0,1)),
 key_intent INTEGER NOT NULL DEFAULT 0 CHECK(key_intent IN (0,1)), key_file_id TEXT,
 key_created TEXT, verifier TEXT CHECK(verifier IS NULL OR length(verifier)=64),
 sha43 TEXT CHECK(sha43 IS NULL OR length(sha43)=64),
 sha44 TEXT CHECK(sha44 IS NULL OR length(sha44)=64),
 sha45 TEXT CHECK(sha45 IS NULL OR length(sha45)=64),
 md543 TEXT CHECK(md543 IS NULL OR length(md543)=32),
 md544 TEXT CHECK(md544 IS NULL OR length(md544)=32),
 md545 TEXT CHECK(md545 IS NULL OR length(md545)=32),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified')),
 lease_token TEXT, lease_until INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL
);
