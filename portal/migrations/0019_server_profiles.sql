-- Add-only private profile storage journal. Existing usernames/BLOBs and
-- revision triggers remain untouched; never advertise an unverified object.
CREATE TABLE portal_server_profiles (
 account_id TEXT PRIMARY KEY REFERENCES portal_key_accounts(id) ON DELETE CASCADE,
 storage_identity TEXT, folder_id TEXT UNIQUE, folder_attempted INTEGER NOT NULL DEFAULT 0 CHECK(folder_attempted IN (0,1)),
 lease_token TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
 username TEXT, profile_revision INTEGER, avatar_revision INTEGER,
 manifest_id TEXT UNIQUE, manifest_sha256 TEXT, manifest_size INTEGER,
 avatar_id TEXT UNIQUE, avatar_sha256 TEXT, avatar_size INTEGER, avatar_mime TEXT,
 updated INTEGER NOT NULL,
 CHECK(storage_identity IS NULL OR (length(storage_identity)=64 AND storage_identity NOT GLOB '*[^a-f0-9]*')),
 CHECK(username IS NULL OR (length(username) BETWEEN 3 AND 32 AND substr(username,1,1) GLOB '[A-Za-z0-9]' AND username NOT GLOB '*[^A-Za-z0-9_.-]*')),
 CHECK((manifest_id IS NULL AND profile_revision IS NULL AND avatar_revision IS NULL AND manifest_sha256 IS NULL AND manifest_size IS NULL) OR
 (manifest_id IS NOT NULL AND storage_identity IS NOT NULL AND folder_id IS NOT NULL AND typeof(profile_revision)='integer' AND profile_revision BETWEEN 1 AND 9007199254740991 AND typeof(avatar_revision)='integer' AND avatar_revision BETWEEN 1 AND profile_revision AND manifest_sha256 IS NOT NULL AND length(manifest_sha256)=64 AND manifest_sha256 NOT GLOB '*[^a-f0-9]*' AND typeof(manifest_size)='integer' AND manifest_size BETWEEN 1 AND 4096)),
 CHECK((avatar_id IS NULL AND avatar_sha256 IS NULL AND avatar_size IS NULL AND avatar_mime IS NULL) OR
 (manifest_id IS NOT NULL AND avatar_id IS NOT NULL AND avatar_sha256 IS NOT NULL AND length(avatar_sha256)=64 AND avatar_sha256 NOT GLOB '*[^a-f0-9]*' AND typeof(avatar_size)='integer' AND avatar_size BETWEEN 1 AND 1048576 AND avatar_mime IS NOT NULL AND avatar_mime IN ('image/jpeg','image/png','image/webp')))
);
CREATE TABLE portal_server_profile_objects (
 account_id TEXT NOT NULL REFERENCES portal_server_profiles(account_id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('profile','avatar')), revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64 AND sha256 NOT GLOB '*[^a-f0-9]*'), size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 1048576),
 mime TEXT NOT NULL, file_id TEXT NOT NULL UNIQUE,
 attempted INTEGER NOT NULL DEFAULT 0 CHECK(attempted IN (0,1)),
 verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1) AND verified<=attempted),
 CHECK((kind='profile' AND mime='application/json' AND size<=4096) OR (kind='avatar' AND mime IN ('image/jpeg','image/png','image/webp'))),
 PRIMARY KEY(account_id,kind,revision,sha256)
);
