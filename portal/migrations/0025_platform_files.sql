-- Additive private Files catalog. D1 stores authorization/metadata, never file bytes.
-- Existing run folders, private profile storage and Neon pointers are not migrated.
CREATE TABLE IF NOT EXISTS platform_file_spaces(
 owner_id TEXT PRIMARY KEY REFERENCES portal_key_accounts(id),
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64),
 storage_identity TEXT NOT NULL CHECK(length(storage_identity)=64),
 folder_id TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS platform_files(
 id TEXT PRIMARY KEY CHECK(length(id)=32),
 owner_id TEXT NOT NULL REFERENCES platform_file_spaces(owner_id),
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64),
 request_id TEXT NOT NULL CHECK(length(request_id)=32),
 request_digest TEXT NOT NULL CHECK(length(request_digest)=64),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 collection TEXT NOT NULL DEFAULT '' CHECK(length(collection)<=80),
 mime_type TEXT NOT NULL CHECK(length(mime_type) BETWEEN 3 AND 127),
 size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 1048576),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 object_id TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL CHECK(state IN ('pending','ready')),
 revision INTEGER NOT NULL CHECK(revision>0),
 attempted INTEGER NOT NULL DEFAULT 0 CHECK(attempted IN (0,1)),
 lease_token TEXT,lease_until INTEGER,
 created INTEGER NOT NULL,updated INTEGER NOT NULL,
 UNIQUE(owner_id,request_id)
);
CREATE INDEX IF NOT EXISTS platform_files_owner_cursor ON platform_files(owner_id,id);
CREATE TABLE IF NOT EXISTS platform_file_grants(
 file_id TEXT NOT NULL REFERENCES platform_files(id),
 recipient_id TEXT NOT NULL REFERENCES portal_key_accounts(id),
 recipient_ref TEXT NOT NULL CHECK(length(recipient_ref)=64),
 created INTEGER NOT NULL,
 PRIMARY KEY(file_id,recipient_id)
);
CREATE INDEX IF NOT EXISTS platform_files_recipient_cursor ON platform_file_grants(recipient_id,file_id);
CREATE TRIGGER IF NOT EXISTS platform_file_granted AFTER INSERT ON platform_file_grants
BEGIN UPDATE platform_files SET revision=revision+1,updated=unixepoch() WHERE id=NEW.file_id; END;
CREATE TRIGGER IF NOT EXISTS platform_file_revoked AFTER DELETE ON platform_file_grants
BEGIN UPDATE platform_files SET revision=revision+1,updated=unixepoch() WHERE id=OLD.file_id; END;
