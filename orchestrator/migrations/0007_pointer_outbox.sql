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
CREATE TRIGGER pointer_native_artifact_publish AFTER UPDATE OF status ON orch_native_uploads WHEN NEW.status='ready' AND OLD.status<>'ready'
BEGIN
 INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) VALUES('artifact_file',json_array(NEW.upload_id),'drive',NEW.storage_identity,NEW.file_id,NEW.sha256,NEW.size_bytes,NULLIF(NEW.source_revision,0),'run_folder',json_array('video',NEW.run_id,NEW.creation_instance),0) ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
END;
CREATE TRIGGER pointer_artifact_manifest_publish AFTER INSERT ON orch_artifact_manifests WHEN EXISTS(SELECT 1 FROM orch_central_transfer_scopes WHERE transfer_id=NEW.transfer_id)
BEGIN
 INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) VALUES('artifact_manifest',json_array(NEW.artifact_id),'drive',(SELECT storage_identity FROM orch_central_transfer_scopes WHERE transfer_id=NEW.transfer_id),NEW.storage_ref,NEW.sha256,NEW.size_bytes,NULLIF(NEW.source_revision,0),'run_folder',json_array('video',NEW.run_id,(SELECT creation_instance FROM orch_central_transfer_scopes WHERE transfer_id=NEW.transfer_id)),0) ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
END;
INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) SELECT 'artifact_file',json_array(r.upload_id),'drive',r.storage_identity,r.file_id,r.sha256,r.size_bytes,NULLIF(r.source_revision,0),'run_folder',json_array('video',r.run_id,r.creation_instance),0 FROM orch_native_uploads r WHERE r.status='ready' AND r.file_id IS NOT NULL ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone) SELECT 'artifact_manifest',json_array(r.artifact_id),'drive',s.storage_identity,r.storage_ref,r.sha256,r.size_bytes,NULLIF(r.source_revision,0),'run_folder',json_array('video',r.run_id,s.creation_instance),0 FROM orch_artifact_manifests r JOIN orch_central_transfer_scopes s ON s.transfer_id=r.transfer_id WHERE 1 ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=excluded.storage_identity,target_id=excluded.target_id,checksum_sha256=excluded.checksum_sha256,size_bytes=excluded.size_bytes,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=excluded.tombstone,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
CREATE TRIGGER pointer_artifact_file_delete AFTER DELETE ON orch_native_uploads WHEN OLD.status='ready'
BEGIN
 INSERT INTO pointer_outbox(kind,scope_key,provider,storage_identity,target_id,checksum_sha256,size_bytes,source_revision,parent_kind,parent_scope,tombstone)
 VALUES('artifact_file',json_array(OLD.upload_id),'drive',NULL,NULL,NULL,NULL,NULLIF(OLD.source_revision,0),'run_folder',json_array('video',OLD.run_id,OLD.creation_instance),1) ON CONFLICT(kind,scope_key) DO UPDATE SET provider=excluded.provider,storage_identity=NULL,target_id=NULL,checksum_sha256=NULL,size_bytes=NULL,source_revision=excluded.source_revision,parent_kind=excluded.parent_kind,parent_scope=excluded.parent_scope,tombstone=1,generation=pointer_outbox.generation+1,attempts=0,next_attempt=0,lease_token=NULL,lease_until=0;
END;
