-- Exact one-file reader grants for the selected current reviewed output.
-- No raw email, provider credentials, public URLs or folder permissions.
-- A non-idempotent permission creation is never replayed after ambiguous
-- dispatch. Readback may complete a known grant; expired pre-dispatch
-- reservations (no external call) can be explicitly requested again.
CREATE TABLE upload_drive_readers (
 grant_id TEXT PRIMARY KEY CHECK(length(grant_id)=64 AND grant_id NOT GLOB '*[^0-9a-f]*'),
 run TEXT NOT NULL,
 creation_instance TEXT NOT NULL CHECK(length(creation_instance)=32 AND creation_instance NOT GLOB '*[^0-9a-f]*'),
 creator_id TEXT NOT NULL CHECK(length(creator_id)=64 AND creator_id NOT GLOB '*[^0-9a-f]*'),
 creation_commit TEXT NOT NULL CHECK(length(creation_commit)=40 AND creation_commit NOT GLOB '*[^0-9a-f]*'),
 storage_identity TEXT NOT NULL CHECK(length(storage_identity)=64 AND storage_identity NOT GLOB '*[^0-9a-f]*'),
 folder_id TEXT NOT NULL, container_id TEXT NOT NULL, file_id TEXT NOT NULL,
 artifact_sha256 TEXT NOT NULL CHECK(length(artifact_sha256)=64 AND artifact_sha256 NOT GLOB '*[^0-9a-f]*'),
 filename TEXT NOT NULL CHECK(length(filename) BETWEEN 5 AND 120),
 size_bytes INTEGER NOT NULL CHECK(size_bytes>0 AND size_bytes<=15000000000),
 attempt_head TEXT NOT NULL CHECK(length(attempt_head)=40 AND attempt_head NOT GLOB '*[^0-9a-f]*'),
 attempt_revision INTEGER NOT NULL CHECK(attempt_revision>0),
 recipient_digest TEXT NOT NULL CHECK(length(recipient_digest)=64 AND recipient_digest NOT GLOB '*[^0-9a-f]*'),
 state TEXT NOT NULL CHECK(state IN ('reserved','attempting','uncertain','ready')),
 lease_token TEXT CHECK(lease_token IS NULL OR length(lease_token)=32),
 lease_until INTEGER NOT NULL DEFAULT 0 CHECK(lease_until>=0),
 created INTEGER NOT NULL, updated INTEGER NOT NULL CHECK(updated>=created),
 UNIQUE(storage_identity,file_id,creator_id,recipient_digest),
 CHECK((state IN ('reserved','attempting') AND lease_token IS NOT NULL AND lease_until>0) OR (state IN ('reserved','uncertain','ready') AND lease_token IS NULL AND lease_until=0))
);
CREATE TRIGGER upload_drive_reader_scope_immutable BEFORE UPDATE ON upload_drive_readers
WHEN NEW.grant_id<>OLD.grant_id OR NEW.run<>OLD.run OR NEW.creation_instance<>OLD.creation_instance OR
 NEW.creator_id<>OLD.creator_id OR NEW.creation_commit<>OLD.creation_commit OR NEW.storage_identity<>OLD.storage_identity OR
 NEW.folder_id<>OLD.folder_id OR NEW.container_id<>OLD.container_id OR NEW.file_id<>OLD.file_id OR
 NEW.artifact_sha256<>OLD.artifact_sha256 OR NEW.filename<>OLD.filename OR NEW.size_bytes<>OLD.size_bytes OR NEW.recipient_digest<>OLD.recipient_digest OR NEW.created<>OLD.created OR NEW.updated<OLD.updated OR
 (OLD.state<>'reserved' AND (NEW.attempt_head<>OLD.attempt_head OR NEW.attempt_revision<>OLD.attempt_revision))
BEGIN SELECT RAISE(ABORT,'immutable private-reader intent'); END;
CREATE TRIGGER upload_drive_reader_no_replay BEFORE UPDATE ON upload_drive_readers
WHEN (OLD.state IN ('attempting','uncertain','ready') AND NEW.state='reserved')
 OR (OLD.state IN ('uncertain','ready') AND NEW.state='attempting')
 OR (OLD.state='ready' AND NEW.state<>'ready')
BEGIN SELECT RAISE(ABORT,'private-reader grant must not replay'); END;
CREATE TRIGGER upload_drive_reader_keep_receipt BEFORE DELETE ON upload_drive_readers
WHEN OLD.state<>'reserved'
BEGIN SELECT RAISE(ABORT,'private-reader grant receipt required'); END;
