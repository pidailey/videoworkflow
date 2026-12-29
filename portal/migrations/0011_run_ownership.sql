-- Additive; no inferred owner or migration from retired password accounts.
-- Creator identity is the exact verified linked Drive identity; this receipt
-- remains private and only the approved safe creator ID/label may be projected.
CREATE TABLE run_ownership (
 pipeline TEXT NOT NULL CHECK(length(pipeline) BETWEEN 1 AND 64 AND substr(pipeline,1,1) GLOB '[a-z0-9]' AND pipeline NOT GLOB '*[^a-z0-9-]*' AND pipeline NOT IN ('constructor','__proto__')),
 run TEXT NOT NULL CHECK(length(run) BETWEEN 1 AND 100 AND run NOT GLOB '*[^A-Za-z0-9_-]*' AND run NOT IN ('constructor','__proto__')),
 creation_instance TEXT NOT NULL CHECK(length(creation_instance)=32 AND creation_instance NOT GLOB '*[^0-9a-f]*'),
 creator_id TEXT NOT NULL CHECK(length(creator_id)=64 AND creator_id NOT GLOB '*[^0-9a-f]*'),
 drive_profile TEXT NOT NULL CHECK(length(drive_profile) BETWEEN 1 AND 160),
 base_head TEXT NOT NULL CHECK(length(base_head)=40 AND base_head NOT GLOB '*[^0-9a-f]*'),
 state_sha256 TEXT NOT NULL CHECK(length(state_sha256)=64 AND state_sha256 NOT GLOB '*[^0-9a-f]*'),
 created INTEGER NOT NULL CHECK(typeof(created)='integer' AND created>=0),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified')),
 creation_commit TEXT,
 verified INTEGER,
 PRIMARY KEY(pipeline,run,creation_instance),
 CHECK((status='pending' AND creation_commit IS NULL AND verified IS NULL)
    OR (status='verified' AND creation_commit IS NOT NULL AND length(creation_commit)=40 AND creation_commit NOT GLOB '*[^0-9a-f]*' AND creation_commit<>base_head AND typeof(verified)='integer' AND verified>=created))
);
CREATE INDEX run_ownership_verified_lookup ON run_ownership(pipeline,run,status);
CREATE TRIGGER run_ownership_pending_insert BEFORE INSERT ON run_ownership
WHEN NEW.status<>'pending'
BEGIN SELECT RAISE(ABORT,'run ownership must be reserved'); END;
CREATE TRIGGER run_ownership_finalize_only BEFORE UPDATE ON run_ownership
WHEN NOT (OLD.status='pending' AND NEW.status='verified'
 AND NEW.pipeline IS OLD.pipeline AND NEW.run IS OLD.run AND NEW.creation_instance IS OLD.creation_instance
 AND NEW.creator_id IS OLD.creator_id AND NEW.drive_profile IS OLD.drive_profile
 AND NEW.base_head IS OLD.base_head AND NEW.state_sha256 IS OLD.state_sha256 AND NEW.created IS OLD.created)
BEGIN SELECT RAISE(ABORT,'immutable run ownership receipt'); END;
CREATE TRIGGER run_ownership_immutable_delete BEFORE DELETE ON run_ownership
BEGIN SELECT RAISE(ABORT,'immutable run ownership receipt'); END;

-- Independent immutable deletion evidence; a run may be recreated with a new
-- creation instance, never by overwriting its prior ownership/deletion receipt.
CREATE TABLE run_ownership_deletions (
 pipeline TEXT NOT NULL,
 run TEXT NOT NULL,
 creation_instance TEXT NOT NULL,
 creator_id TEXT NOT NULL CHECK(length(creator_id)=64 AND creator_id NOT GLOB '*[^0-9a-f]*'),
 base_head TEXT NOT NULL CHECK(length(base_head)=40 AND base_head NOT GLOB '*[^0-9a-f]*'),
 deletion_commit TEXT NOT NULL CHECK(length(deletion_commit)=40 AND deletion_commit NOT GLOB '*[^0-9a-f]*' AND deletion_commit<>base_head),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>=0),
 deleted INTEGER NOT NULL CHECK(typeof(deleted)='integer' AND deleted>=0),
 PRIMARY KEY(pipeline,run,creation_instance),
 FOREIGN KEY(pipeline,run,creation_instance) REFERENCES run_ownership(pipeline,run,creation_instance)
);
CREATE TRIGGER run_ownership_deletions_verified_insert BEFORE INSERT ON run_ownership_deletions
WHEN NOT EXISTS(SELECT 1 FROM run_ownership o
 WHERE o.pipeline=NEW.pipeline AND o.run=NEW.run AND o.creation_instance=NEW.creation_instance
 AND o.creator_id=NEW.creator_id AND o.status='verified' AND o.verified<=NEW.deleted)
BEGIN SELECT RAISE(ABORT,'deletion requires exact verified creator and instance'); END;
CREATE TRIGGER run_ownership_deletions_immutable_update BEFORE UPDATE ON run_ownership_deletions
BEGIN SELECT RAISE(ABORT,'immutable run deletion receipt'); END;
CREATE TRIGGER run_ownership_deletions_immutable_delete BEFORE DELETE ON run_ownership_deletions
BEGIN SELECT RAISE(ABORT,'immutable run deletion receipt'); END;
