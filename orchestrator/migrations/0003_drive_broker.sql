-- Optional private broker metadata; never store OAuth tokens here.
-- Apply only to the dedicated orchestration database when a private broker is configured.
CREATE TABLE IF NOT EXISTS orch_drive_chunks (
 transfer_id TEXT NOT NULL REFERENCES orch_transfers(transfer_id),
 chunk_index INTEGER NOT NULL CHECK(chunk_index>=0), account_id TEXT NOT NULL,run_id TEXT NOT NULL,
 mapping_revision INTEGER NOT NULL CHECK(mapping_revision>=1), binding_digest TEXT NOT NULL,
 sha256 TEXT NOT NULL,size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 1048576),
 drive_id TEXT NOT NULL UNIQUE,storage_ref TEXT NOT NULL UNIQUE,created_at INTEGER NOT NULL,
 PRIMARY KEY(transfer_id,chunk_index)
);
CREATE TABLE IF NOT EXISTS orch_drive_seals (
 storage_ref TEXT PRIMARY KEY,transfer_id TEXT NOT NULL UNIQUE REFERENCES orch_transfers(transfer_id),
 account_id TEXT NOT NULL,run_id TEXT NOT NULL,mapping_revision INTEGER NOT NULL,binding_digest TEXT NOT NULL,
 sha256 TEXT NOT NULL,size_bytes INTEGER NOT NULL CHECK(size_bytes>0),chunks_digest TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS orch_drive_chunk_immutable_update BEFORE UPDATE ON orch_drive_chunks BEGIN SELECT RAISE(ABORT,'immutable broker chunk'); END;
CREATE TRIGGER IF NOT EXISTS orch_drive_chunk_immutable_delete BEFORE DELETE ON orch_drive_chunks BEGIN SELECT RAISE(ABORT,'immutable broker chunk'); END;
CREATE TRIGGER IF NOT EXISTS orch_drive_seal_immutable_update BEFORE UPDATE ON orch_drive_seals BEGIN SELECT RAISE(ABORT,'immutable broker seal'); END;
CREATE TRIGGER IF NOT EXISTS orch_drive_seal_immutable_delete BEFORE DELETE ON orch_drive_seals BEGIN SELECT RAISE(ABORT,'immutable broker seal'); END;
