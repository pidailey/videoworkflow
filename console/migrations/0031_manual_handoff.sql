-- Durable immutable, private run-package pointers. Never store package bytes,
-- raw URLs, credentials, or a public provider file ID in canonical Git.
CREATE TABLE manual_run_handoff (
 pipeline TEXT NOT NULL CHECK(pipeline='video'),
 run TEXT NOT NULL,
 creation_instance TEXT NOT NULL CHECK(length(creation_instance)=32 AND creation_instance NOT GLOB '*[^0-9a-f]*'),
 step TEXT NOT NULL,
 sha256 TEXT NOT NULL CHECK(length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
 md5 TEXT NOT NULL CHECK(length(md5)=32 AND md5 NOT GLOB '*[^0-9a-f]*'),
 size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 1048576),
 creator_id TEXT NOT NULL CHECK(length(creator_id)=64 AND creator_id NOT GLOB '*[^0-9a-f]*'),
 agent TEXT NOT NULL,
 claimed_at TEXT NOT NULL,
 storage_identity TEXT NOT NULL CHECK(length(storage_identity)=64 AND storage_identity NOT GLOB '*[^0-9a-f]*'),
 file_id TEXT NOT NULL CHECK(length(file_id) BETWEEN 1 AND 180 AND file_id NOT GLOB '*[^-A-Za-z0-9_]*'),
 status TEXT NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','ready')),
 lease_token TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 PRIMARY KEY(pipeline,run,creation_instance,step,sha256,agent,claimed_at)
);
CREATE UNIQUE INDEX manual_run_handoff_file ON manual_run_handoff(storage_identity,file_id);
CREATE TRIGGER manual_run_handoff_immutable BEFORE UPDATE ON manual_run_handoff
WHEN NEW.pipeline IS NOT OLD.pipeline OR NEW.run IS NOT OLD.run OR NEW.creation_instance IS NOT OLD.creation_instance
 OR NEW.step IS NOT OLD.step OR NEW.sha256 IS NOT OLD.sha256 OR NEW.md5 IS NOT OLD.md5 OR NEW.size IS NOT OLD.size
 OR NEW.creator_id IS NOT OLD.creator_id OR NEW.agent IS NOT OLD.agent OR NEW.claimed_at IS NOT OLD.claimed_at
 OR NEW.storage_identity IS NOT OLD.storage_identity OR NEW.file_id IS NOT OLD.file_id OR NEW.created IS NOT OLD.created
 OR (OLD.status='ready' AND NEW.status<>'ready')
BEGIN SELECT RAISE(ABORT,'immutable manual handoff pointer'); END;
CREATE TRIGGER manual_run_handoff_no_delete BEFORE DELETE ON manual_run_handoff
BEGIN SELECT RAISE(ABORT,'retain manual handoff pointer'); END;
