-- Native resumable session receipt is encrypted by the provider and stays in
-- private orchestration metadata. Quota is reserved before provider allocation.
CREATE TABLE IF NOT EXISTS orch_native_uploads (
 upload_id TEXT PRIMARY KEY,
 job_id TEXT NOT NULL, lease_epoch INTEGER NOT NULL, account_id TEXT NOT NULL,
 run_id TEXT NOT NULL, source_head TEXT NOT NULL, source_revision INTEGER NOT NULL,
 creation_instance TEXT NOT NULL, creator_id TEXT NOT NULL, storage_identity TEXT NOT NULL,
 folder_id TEXT NOT NULL, container_id TEXT NOT NULL, kind TEXT NOT NULL,
 filename TEXT NOT NULL, mime_type TEXT NOT NULL,
 sha256 TEXT NOT NULL, md5 TEXT NOT NULL, size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 536870912),
 public_safe INTEGER NOT NULL CHECK(public_safe IN (0,1)),
 file_id TEXT, receipt TEXT, receipt_expires_ms INTEGER, offset INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL CHECK(status IN ('preparing','reserved','starting','uploading','ready')),
 view_link TEXT, lock_token TEXT, lock_until INTEGER, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orch_native_upload_job ON orch_native_uploads(job_id,lease_epoch);
CREATE INDEX IF NOT EXISTS orch_native_upload_pending ON orch_native_uploads(status,creation_instance);
CREATE TABLE IF NOT EXISTS orch_native_upload_chunks (
 upload_id TEXT NOT NULL REFERENCES orch_native_uploads(upload_id),
 chunk_index INTEGER NOT NULL, sha256 TEXT NOT NULL, size_bytes INTEGER NOT NULL,
 PRIMARY KEY(upload_id,chunk_index)
);
CREATE TRIGGER IF NOT EXISTS orch_native_upload_metadata_immutable
 BEFORE UPDATE OF upload_id,job_id,lease_epoch,account_id,run_id,source_head,source_revision,creation_instance,creator_id,storage_identity,folder_id,container_id,kind,filename,mime_type,sha256,md5,size_bytes,public_safe,created_at ON orch_native_uploads
 BEGIN SELECT RAISE(ABORT,'immutable upload scope'); END;
CREATE TRIGGER IF NOT EXISTS orch_native_upload_ready_immutable
 BEFORE UPDATE ON orch_native_uploads WHEN OLD.status='ready' BEGIN SELECT RAISE(ABORT,'immutable uploaded artifact'); END;
CREATE TRIGGER IF NOT EXISTS orch_native_upload_chunk_immutable_update
 BEFORE UPDATE ON orch_native_upload_chunks BEGIN SELECT RAISE(ABORT,'immutable chunk digest'); END;
CREATE TRIGGER IF NOT EXISTS orch_native_upload_chunk_immutable_delete
 BEFORE DELETE ON orch_native_upload_chunks BEGIN SELECT RAISE(ABORT,'immutable chunk digest'); END;
