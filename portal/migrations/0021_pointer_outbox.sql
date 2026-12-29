-- Non-authoritative, coalesced durable outbox. Keep generation after ack
-- so a delayed upload/retry can never replace a newer pointer/tombstone.
CREATE TABLE pointer_outbox (
 kind TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 40),
 scope_key TEXT NOT NULL CHECK(length(scope_key) BETWEEN 2 AND 512),
 provider TEXT NOT NULL CHECK(provider='drive'),
 storage_identity TEXT, target_id TEXT, checksum_sha256 TEXT, size_bytes INTEGER,
 source_revision INTEGER, parent_kind TEXT, parent_scope TEXT,
 tombstone INTEGER NOT NULL CHECK(tombstone IN (0,1)),
 generation INTEGER NOT NULL DEFAULT 1 CHECK(generation BETWEEN 1 AND 9007199254740991),
 ack_generation INTEGER NOT NULL DEFAULT 0 CHECK(ack_generation BETWEEN 0 AND generation),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 16),
 next_attempt INTEGER NOT NULL DEFAULT 0,
 lease_token TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(kind,scope_key),
 CHECK((checksum_sha256 IS NULL)=(size_bytes IS NULL)),
 CHECK((parent_kind IS NULL)=(parent_scope IS NULL)),
 CHECK((tombstone=1 AND storage_identity IS NULL AND target_id IS NULL AND checksum_sha256 IS NULL AND size_bytes IS NULL)
 OR (tombstone=0 AND storage_identity IS NOT NULL AND target_id IS NOT NULL))
);
CREATE INDEX pointer_outbox_due ON pointer_outbox(next_attempt,kind,scope_key) WHERE ack_generation<generation;
CREATE TRIGGER pointer_profile_publish AFTER UPDATE OF manifest_id ON portal_server_profiles WHEN NEW.manifest_id IS NOT NULL AND NEW.manifest_id IS NOT OLD.manifest_id
BEGIN
 INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) VALUES('profile_manifest',json_array(NEW.account_id),'drive',NEW.storage_identity,NEW.manifest_id,NEW.manifest_sha256,NEW.manifest_size,NEW.profile_revision,NULL,NULL,0) ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
END;
CREATE TRIGGER pointer_profile_avatar_publish AFTER UPDATE OF avatar_id,manifest_id ON portal_server_profiles WHEN NEW.manifest_id IS NOT NULL AND NEW.avatar_id IS NOT OLD.avatar_id
BEGIN
 INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) VALUES('profile_avatar',json_array(NEW.account_id),'drive',CASE WHEN NEW.avatar_id IS NULL THEN NULL ELSE NEW.storage_identity END,CASE WHEN NEW.avatar_id IS NULL THEN NULL ELSE NEW.avatar_id END,CASE WHEN NEW.avatar_id IS NULL THEN NULL ELSE NEW.avatar_sha256 END,CASE WHEN NEW.avatar_id IS NULL THEN NULL ELSE NEW.avatar_size END,NEW.avatar_revision,'profile_manifest',json_array(NEW.account_id),CASE WHEN NEW.avatar_id IS NULL THEN 1 ELSE 0 END) ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
END;
CREATE TRIGGER pointer_profile_delete AFTER DELETE ON portal_server_profiles WHEN OLD.manifest_id IS NOT NULL
BEGIN
 INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) VALUES('profile_manifest',json_array(OLD.account_id),'drive',NULL,NULL,NULL,NULL,NULL,NULL,NULL,1) ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
 INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) VALUES('profile_avatar',json_array(OLD.account_id),'drive',NULL,NULL,NULL,NULL,NULL,'profile_manifest',json_array(OLD.account_id),1) ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
END;
INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) SELECT 'profile_manifest',json_array(r.account_id),'drive',r.storage_identity,r.manifest_id,r.manifest_sha256,r.manifest_size,r.profile_revision,NULL,NULL,0 FROM portal_server_profiles r WHERE r.manifest_id IS NOT NULL ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) SELECT 'profile_avatar',json_array(r.account_id),'drive',CASE WHEN r.avatar_id IS NULL THEN NULL ELSE r.storage_identity END,CASE WHEN r.avatar_id IS NULL THEN NULL ELSE r.avatar_id END,CASE WHEN r.avatar_id IS NULL THEN NULL ELSE r.avatar_sha256 END,CASE WHEN r.avatar_id IS NULL THEN NULL ELSE r.avatar_size END,r.avatar_revision,'profile_manifest',json_array(r.account_id),CASE WHEN r.avatar_id IS NULL THEN 1 ELSE 0 END FROM portal_server_profiles r WHERE r.manifest_id IS NOT NULL AND r.avatar_id IS NOT NULL ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
