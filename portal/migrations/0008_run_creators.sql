-- Private attribution receipts, never included in GitHub state or public archives.
CREATE TABLE portal_run_creators (
 pipeline TEXT NOT NULL CHECK(length(pipeline) BETWEEN 1 AND 64 AND substr(pipeline,1,1) GLOB '[a-z0-9]' AND pipeline NOT GLOB '*[^a-z0-9-]*' AND pipeline NOT IN ('constructor','__proto__')),
 run TEXT NOT NULL CHECK(length(run) BETWEEN 1 AND 64 AND substr(run,1,1) GLOB '[a-z0-9]' AND run NOT GLOB '*[^a-z0-9-]*' AND run NOT IN ('constructor','__proto__')),
 creation_instance TEXT NOT NULL CHECK(length(creation_instance)=32 AND creation_instance NOT GLOB '*[^0-9a-f]*'),
 actor_kind TEXT NOT NULL CHECK(actor_kind IN ('portal','console_master','console_drive')),
 account_id TEXT,
 actor_ref TEXT,
 base_head TEXT NOT NULL CHECK(length(base_head)=40 AND base_head NOT GLOB '*[^0-9a-f]*'),
 state_sha256 TEXT NOT NULL CHECK(length(state_sha256)=64 AND state_sha256 NOT GLOB '*[^0-9a-f]*'),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified')),
 creation_commit TEXT,
 created INTEGER NOT NULL CHECK(typeof(created)='integer' AND created>=0),
 verified INTEGER,
 PRIMARY KEY(pipeline,run,creation_instance),
 CHECK((actor_kind='portal' AND account_id IS NOT NULL AND length(account_id)=22 AND account_id NOT GLOB '*[^A-Za-z0-9_-]*' AND actor_ref IS NULL)
    OR (actor_kind='console_master' AND account_id IS NULL AND actor_ref IS NULL)
    OR (actor_kind='console_drive' AND account_id IS NULL AND actor_ref IS NOT NULL AND length(actor_ref)=64 AND actor_ref NOT GLOB '*[^0-9a-f]*')),
 CHECK((status='pending' AND creation_commit IS NULL AND verified IS NULL)
    OR (status='verified' AND creation_commit IS NOT NULL AND length(creation_commit)=40 AND creation_commit NOT GLOB '*[^0-9a-f]*' AND creation_commit<>base_head AND typeof(verified)='integer' AND verified>=created))
);
CREATE TRIGGER portal_run_creator_pending_insert BEFORE INSERT ON portal_run_creators
WHEN NEW.status<>'pending'
BEGIN SELECT RAISE(ABORT,'creator receipt must be reserved'); END;
CREATE TRIGGER portal_run_creator_finalize_only BEFORE UPDATE ON portal_run_creators
WHEN NOT (OLD.status='pending' AND NEW.status='verified'
 AND NEW.pipeline IS OLD.pipeline AND NEW.run IS OLD.run AND NEW.creation_instance IS OLD.creation_instance
 AND NEW.actor_kind IS OLD.actor_kind AND NEW.account_id IS OLD.account_id AND NEW.actor_ref IS OLD.actor_ref
 AND NEW.base_head IS OLD.base_head AND NEW.state_sha256 IS OLD.state_sha256 AND NEW.created IS OLD.created)
BEGIN SELECT RAISE(ABORT,'immutable creator receipt'); END;
CREATE TRIGGER portal_run_creator_immutable_delete BEFORE DELETE ON portal_run_creators
BEGIN SELECT RAISE(ABORT,'immutable creator receipt'); END;
