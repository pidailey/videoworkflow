-- Private Console D1: durable exact run-instance Drive ownership.
-- Old managed folders are not inferred, moved, shared or deleted by this table.
CREATE TABLE IF NOT EXISTS creator_run_drive (
 pipeline TEXT NOT NULL, run TEXT NOT NULL, creation_instance TEXT NOT NULL CHECK(length(creation_instance)=32),
 creator_id TEXT NOT NULL CHECK(length(creator_id)=64), profile TEXT NOT NULL, root_id TEXT NOT NULL,
 folder_name TEXT NOT NULL, folder_id TEXT, status TEXT NOT NULL DEFAULT 'pending'
   CHECK(status IN ('pending','active','trashed')),
 create_attempted INTEGER NOT NULL DEFAULT 0 CHECK(create_attempted IN (0,1)), lease_token TEXT, lease_until INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL,
 PRIMARY KEY(pipeline,run,creation_instance)
);
CREATE UNIQUE INDEX IF NOT EXISTS creator_run_drive_folder ON creator_run_drive(folder_id) WHERE folder_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS creator_run_drive_name ON creator_run_drive(root_id,folder_name) WHERE status!='trashed';
