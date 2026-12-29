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
CREATE TRIGGER pointer_run_publish AFTER UPDATE OF status ON server_run_drive WHEN NEW.status IN ('active','trashed') AND NEW.status<>OLD.status
BEGIN
 INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) VALUES('run_folder',json_array(NEW.pipeline,NEW.run,NEW.creation_instance),'drive',CASE WHEN NEW.status='active' THEN NEW.storage_identity END,CASE WHEN NEW.status='active' THEN NEW.folder_id END,NULL,NULL,NULL,NULL,NULL,CASE WHEN NEW.status='trashed' THEN 1 ELSE 0 END) ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
 INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) VALUES('run_manifest',json_array(NEW.pipeline,NEW.run,NEW.creation_instance),'drive',CASE WHEN NEW.status='active' THEN NEW.storage_identity END,CASE WHEN NEW.status='active' THEN json_extract(NEW.layout_json,'$.manifest') END,NULL,NULL,NULL,'run_folder',json_array(NEW.pipeline,NEW.run,NEW.creation_instance),CASE WHEN NEW.status='trashed' THEN 1 ELSE 0 END) ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
END;
INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) SELECT 'run_folder',json_array(r.pipeline,r.run,r.creation_instance),'drive',CASE WHEN r.status='active' THEN r.storage_identity END,CASE WHEN r.status='active' THEN r.folder_id END,NULL,NULL,NULL,NULL,NULL,CASE WHEN r.status='trashed' THEN 1 ELSE 0 END FROM server_run_drive r WHERE r.status IN ('active','trashed') ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) SELECT 'run_manifest',json_array(r.pipeline,r.run,r.creation_instance),'drive',CASE WHEN r.status='active' THEN r.storage_identity END,CASE WHEN r.status='active' THEN json_extract(r.layout_json,'$.manifest') END,NULL,NULL,NULL,'run_folder',json_array(r.pipeline,r.run,r.creation_instance),CASE WHEN r.status='trashed' THEN 1 ELSE 0 END FROM server_run_drive r WHERE r.status IN ('active','trashed') ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
