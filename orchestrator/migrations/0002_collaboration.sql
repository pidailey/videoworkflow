-- Shadow collaboration metadata only. Git controller remains canonical.
CREATE TABLE IF NOT EXISTS orch_transfers (
 transfer_id TEXT PRIMARY KEY, job_id TEXT NOT NULL, account_id TEXT NOT NULL, run_id TEXT NOT NULL, step_id TEXT NOT NULL,
 generation INTEGER NOT NULL, lease_epoch INTEGER NOT NULL, agent TEXT NOT NULL, input_digest TEXT NOT NULL,
 sha256 TEXT NOT NULL, size_bytes INTEGER NOT NULL CHECK(size_bytes>0),
 mime_type TEXT NOT NULL, chunk_size INTEGER NOT NULL CHECK(chunk_size>0),
 source_revision INTEGER NOT NULL, source_head TEXT NOT NULL, source_artifact_ids TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS orch_transfer_chunks (
 transfer_id TEXT NOT NULL REFERENCES orch_transfers(transfer_id), chunk_index INTEGER NOT NULL CHECK(chunk_index>=0),
 sha256 TEXT NOT NULL, size_bytes INTEGER NOT NULL CHECK(size_bytes>0), storage_ref TEXT NOT NULL,
 created_at INTEGER NOT NULL, PRIMARY KEY(transfer_id,chunk_index)
);
CREATE TABLE IF NOT EXISTS orch_artifact_manifests (
 artifact_id TEXT PRIMARY KEY, transfer_id TEXT NOT NULL UNIQUE REFERENCES orch_transfers(transfer_id),
 job_id TEXT NOT NULL,account_id TEXT NOT NULL,run_id TEXT NOT NULL,step_id TEXT NOT NULL,generation INTEGER NOT NULL,lease_epoch INTEGER NOT NULL,
 agent TEXT NOT NULL,input_digest TEXT NOT NULL,sha256 TEXT NOT NULL,size_bytes INTEGER NOT NULL CHECK(size_bytes>0),
 mime_type TEXT NOT NULL, storage_ref TEXT NOT NULL, source_head TEXT NOT NULL, source_revision INTEGER NOT NULL,
 source_artifact_ids TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orch_artifact_run ON orch_artifact_manifests(account_id,run_id,step_id,generation);
CREATE TABLE IF NOT EXISTS orch_context_packets (
 context_id TEXT PRIMARY KEY,job_id TEXT NOT NULL,account_id TEXT NOT NULL,run_id TEXT NOT NULL,step_id TEXT NOT NULL,
 generation INTEGER NOT NULL,lease_epoch INTEGER NOT NULL,agent TEXT NOT NULL,input_digest TEXT NOT NULL,
 source_head TEXT NOT NULL,source_revision INTEGER NOT NULL,base_context_id TEXT,
 files_json TEXT NOT NULL,artifact_ids TEXT NOT NULL,created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orch_context_run ON orch_context_packets(account_id,run_id,step_id,agent);
CREATE TABLE IF NOT EXISTS orch_file_proposals (
 proposal_id TEXT PRIMARY KEY,context_id TEXT NOT NULL REFERENCES orch_context_packets(context_id),
 job_id TEXT NOT NULL,account_id TEXT NOT NULL,run_id TEXT NOT NULL,step_id TEXT NOT NULL,generation INTEGER NOT NULL,
 lease_epoch INTEGER NOT NULL,agent TEXT NOT NULL,input_digest TEXT NOT NULL,
 source_head TEXT NOT NULL,source_revision INTEGER NOT NULL,changes_json TEXT NOT NULL,created_at INTEGER NOT NULL
);
-- No mutation or deletion of accepted evidence. Cleanup/retention requires an explicit future audited migration.
CREATE TRIGGER IF NOT EXISTS orch_manifest_immutable_update BEFORE UPDATE ON orch_artifact_manifests BEGIN SELECT RAISE(ABORT,'immutable manifest'); END;
CREATE TRIGGER IF NOT EXISTS orch_manifest_immutable_delete BEFORE DELETE ON orch_artifact_manifests BEGIN SELECT RAISE(ABORT,'immutable manifest'); END;
CREATE TRIGGER IF NOT EXISTS orch_context_immutable_update BEFORE UPDATE ON orch_context_packets BEGIN SELECT RAISE(ABORT,'immutable context'); END;
CREATE TRIGGER IF NOT EXISTS orch_context_immutable_delete BEFORE DELETE ON orch_context_packets BEGIN SELECT RAISE(ABORT,'immutable context'); END;
CREATE TRIGGER IF NOT EXISTS orch_proposal_immutable_update BEFORE UPDATE ON orch_file_proposals BEGIN SELECT RAISE(ABORT,'immutable proposal'); END;
CREATE TRIGGER IF NOT EXISTS orch_proposal_immutable_delete BEFORE DELETE ON orch_file_proposals BEGIN SELECT RAISE(ABORT,'immutable proposal'); END;
CREATE TRIGGER IF NOT EXISTS orch_transfer_immutable_update BEFORE UPDATE ON orch_transfers BEGIN SELECT RAISE(ABORT,'immutable transfer'); END;
CREATE TRIGGER IF NOT EXISTS orch_transfer_immutable_delete BEFORE DELETE ON orch_transfers BEGIN SELECT RAISE(ABORT,'immutable transfer'); END;
CREATE TRIGGER IF NOT EXISTS orch_chunk_immutable_update BEFORE UPDATE ON orch_transfer_chunks BEGIN SELECT RAISE(ABORT,'immutable chunk'); END;
CREATE TRIGGER IF NOT EXISTS orch_chunk_immutable_delete BEFORE DELETE ON orch_transfer_chunks BEGIN SELECT RAISE(ABORT,'immutable chunk'); END;
