-- Central storage is separate from historical creator-owned Drive mappings.
-- The creator receipt and its canonical creation commit are immutable; a
-- provider identity/folder ID can be bound once only to this exact generation.
CREATE TABLE server_run_drive (
 pipeline TEXT NOT NULL, run TEXT NOT NULL,
 creation_instance TEXT NOT NULL CHECK(length(creation_instance)=32 AND creation_instance NOT GLOB '*[^0-9a-f]*'),
 creator_id TEXT NOT NULL CHECK(length(creator_id)=64 AND creator_id NOT GLOB '*[^0-9a-f]*'),
 source_head TEXT NOT NULL CHECK(length(source_head)=40 AND source_head NOT GLOB '*[^0-9a-f]*'),
 storage_identity TEXT CHECK(storage_identity IS NULL OR (length(storage_identity)=64 AND storage_identity NOT GLOB '*[^0-9a-f]*')),
 folder_id TEXT CHECK(folder_id IS NULL OR (length(folder_id) BETWEEN 1 AND 180 AND folder_id NOT GLOB '*[^-A-Za-z0-9_]*')),
 layout_json TEXT CHECK(layout_json IS NULL OR (length(layout_json) BETWEEN 2 AND 2048 AND json_valid(layout_json) AND json_type(layout_json)='object')),
 layout_attempted INTEGER NOT NULL DEFAULT 0 CHECK(layout_attempted IN (0,1)),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','trashed')),
 create_attempted INTEGER NOT NULL DEFAULT 0 CHECK(create_attempted IN (0,1)),
 lease_token TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 PRIMARY KEY(pipeline,run,creation_instance),
 CHECK(folder_id IS NULL OR storage_identity IS NOT NULL),
 CHECK(create_attempted=0 OR folder_id IS NOT NULL),
 CHECK(layout_json IS NULL OR folder_id IS NOT NULL),
 CHECK(layout_attempted=0 OR layout_json IS NOT NULL),
 CHECK(status!='active' OR (storage_identity IS NOT NULL AND folder_id IS NOT NULL AND layout_json IS NOT NULL))
);
CREATE UNIQUE INDEX server_run_drive_folder ON server_run_drive(storage_identity,folder_id) WHERE folder_id IS NOT NULL;
CREATE TRIGGER server_run_drive_immutable BEFORE UPDATE ON server_run_drive
WHEN NEW.pipeline IS NOT OLD.pipeline OR NEW.run IS NOT OLD.run OR NEW.creation_instance IS NOT OLD.creation_instance
 OR NEW.creator_id IS NOT OLD.creator_id OR NEW.source_head IS NOT OLD.source_head OR NEW.created IS NOT OLD.created
 OR (OLD.storage_identity IS NOT NULL AND NEW.storage_identity IS NOT OLD.storage_identity)
 OR (OLD.folder_id IS NOT NULL AND NEW.folder_id IS NOT OLD.folder_id)
 OR (OLD.create_attempted=1 AND NEW.create_attempted<>1)
 OR (OLD.layout_json IS NOT NULL AND NEW.layout_json IS NOT OLD.layout_json)
 OR (OLD.layout_attempted=1 AND NEW.layout_attempted<>1)
 OR (OLD.status='trashed' AND NEW.status<>'trashed')
BEGIN SELECT RAISE(ABORT,'immutable central storage receipt'); END;
CREATE TRIGGER server_run_drive_no_delete BEFORE DELETE ON server_run_drive
BEGIN SELECT RAISE(ABORT,'retain central storage receipt'); END;
-- Enforce mode exclusivity even across an overlapping old Worker release.
CREATE TRIGGER server_run_drive_no_legacy BEFORE INSERT ON server_run_drive
WHEN EXISTS(SELECT 1 FROM creator_run_drive l WHERE l.pipeline=NEW.pipeline AND l.run=NEW.run AND l.creation_instance=NEW.creation_instance)
BEGIN SELECT RAISE(ABORT,'existing legacy storage receipt'); END;
CREATE TRIGGER creator_run_drive_no_server BEFORE INSERT ON creator_run_drive
WHEN EXISTS(SELECT 1 FROM server_run_drive s WHERE s.pipeline=NEW.pipeline AND s.run=NEW.run AND s.creation_instance=NEW.creation_instance)
BEGIN SELECT RAISE(ABORT,'existing central storage receipt'); END;
