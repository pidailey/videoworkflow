-- Immutable private mapping: no provider file/folder IDs or bearer secrets.
CREATE TABLE IF NOT EXISTS orch_central_transfer_scopes (
 transfer_id TEXT PRIMARY KEY REFERENCES orch_transfers(transfer_id),
 creation_instance TEXT NOT NULL CHECK(length(creation_instance)=32),
 creator_id TEXT NOT NULL CHECK(length(creator_id)=64),
 storage_identity TEXT NOT NULL CHECK(length(storage_identity)=64)
);
CREATE TRIGGER IF NOT EXISTS orch_central_scope_immutable_update BEFORE UPDATE ON orch_central_transfer_scopes BEGIN SELECT RAISE(ABORT,'immutable storage scope'); END;
CREATE TRIGGER IF NOT EXISTS orch_central_scope_immutable_delete BEFORE DELETE ON orch_central_transfer_scopes BEGIN SELECT RAISE(ABORT,'immutable storage scope'); END;
