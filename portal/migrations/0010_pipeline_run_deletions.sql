-- Private permanent run-ID retirement guards. An explicitly reviewed
-- deletion reserves its exact namespace before Git CAS. Unknown outcomes
-- remain pending and block reuse; only a verified deletion receipt can
-- finalize a guard. No provider, creator, Drive or previous history changes.
CREATE TABLE portal_pipeline_run_deletions (
 pipeline TEXT NOT NULL CHECK(length(pipeline) BETWEEN 1 AND 64 AND substr(pipeline,1,1) GLOB '[a-z0-9]' AND pipeline NOT GLOB '*[^a-z0-9-]*' AND pipeline NOT IN ('constructor','__proto__')),
 run TEXT NOT NULL CHECK(length(run) BETWEEN 1 AND 64 AND substr(run,1,1) GLOB '[a-z0-9]' AND run NOT GLOB '*[^a-z0-9-]*' AND run NOT IN ('constructor','__proto__')),
 reservation_id TEXT NOT NULL UNIQUE CHECK(length(reservation_id)=32 AND reservation_id NOT GLOB '*[^0-9a-f]*'),
 source_head TEXT NOT NULL CHECK(length(source_head)=40 AND source_head NOT GLOB '*[^0-9a-f]*'),
 source_revision INTEGER NOT NULL CHECK(typeof(source_revision)='integer' AND source_revision BETWEEN 1 AND 1000),
 creation_instance TEXT CHECK(creation_instance IS NULL OR (length(creation_instance)=32 AND creation_instance NOT GLOB '*[^0-9a-f]*')),
 state_sha256 TEXT NOT NULL CHECK(length(state_sha256)=64 AND state_sha256 NOT GLOB '*[^0-9a-f]*'),
 review_sha256 TEXT NOT NULL CHECK(length(review_sha256)=64 AND review_sha256 NOT GLOB '*[^0-9a-f]*'),
 account_id TEXT NOT NULL CHECK(length(account_id)=22 AND account_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 grant_revision INTEGER NOT NULL CHECK(typeof(grant_revision)='integer' AND grant_revision>=1),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified')),
 deletion_commit TEXT,
 created INTEGER NOT NULL CHECK(typeof(created)='integer' AND created>=0),
 verified INTEGER,
 PRIMARY KEY(pipeline,run),
 CHECK((status='pending' AND deletion_commit IS NULL AND verified IS NULL)
    OR (status='verified' AND deletion_commit IS NOT NULL AND length(deletion_commit)=40 AND deletion_commit NOT GLOB '*[^0-9a-f]*' AND deletion_commit<>source_head AND typeof(verified)='integer' AND verified>=created))
);
CREATE TRIGGER portal_pipeline_delete_pending_insert BEFORE INSERT ON portal_pipeline_run_deletions
WHEN NEW.status<>'pending'
BEGIN SELECT RAISE(ABORT,'deletion guard must be reserved'); END;
CREATE TRIGGER portal_pipeline_delete_finalize_only BEFORE UPDATE ON portal_pipeline_run_deletions
WHEN NOT (OLD.status='pending' AND NEW.status='verified'
 AND NEW.pipeline IS OLD.pipeline AND NEW.run IS OLD.run AND NEW.reservation_id IS OLD.reservation_id
 AND NEW.source_head IS OLD.source_head AND NEW.source_revision IS OLD.source_revision
 AND NEW.creation_instance IS OLD.creation_instance AND NEW.state_sha256 IS OLD.state_sha256
 AND NEW.review_sha256 IS OLD.review_sha256 AND NEW.account_id IS OLD.account_id
 AND NEW.grant_revision IS OLD.grant_revision AND NEW.created IS OLD.created)
BEGIN SELECT RAISE(ABORT,'immutable run-ID retirement guard'); END;
CREATE TRIGGER portal_pipeline_delete_immutable BEFORE DELETE ON portal_pipeline_run_deletions
BEGIN SELECT RAISE(ABORT,'immutable run-ID retirement guard'); END;
