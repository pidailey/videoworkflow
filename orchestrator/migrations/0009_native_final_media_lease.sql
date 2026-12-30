-- Capture actual assigned job/lease evidence only as an immutable native
-- private video receipt becomes ready, inside the existing fenced CAS.
-- No backfill: an earlier ready row cannot establish its historical lease.
CREATE TABLE orch_native_media_lease_receipts (
 upload_id TEXT PRIMARY KEY CHECK(length(upload_id)=64),
 job_id TEXT NOT NULL CHECK(length(job_id)=32),
 account_id TEXT NOT NULL, run_id TEXT NOT NULL, step_id TEXT NOT NULL, agent TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0), selection_revision INTEGER NOT NULL CHECK(selection_revision>0),
 lease_epoch INTEGER NOT NULL CHECK(lease_epoch>0), claimed_at INTEGER NOT NULL CHECK(claimed_at>0),
 source_head TEXT NOT NULL CHECK(length(source_head)=40), source_revision INTEGER NOT NULL CHECK(source_revision>0),
 input_digest TEXT NOT NULL CHECK(length(input_digest)=64),
 creation_instance TEXT NOT NULL CHECK(length(creation_instance)=32), creator_id TEXT NOT NULL CHECK(length(creator_id)=64)
);
CREATE TRIGGER orch_native_media_lease_capture AFTER UPDATE OF status ON orch_native_uploads
WHEN NEW.status='ready' AND OLD.status='uploading' AND NEW.transport='native' AND NEW.public_safe=0 AND NEW.kind='videos' AND NEW.mime_type='video/mp4' AND NEW.offset=NEW.size_bytes
BEGIN
 INSERT INTO orch_native_media_lease_receipts(upload_id,job_id,account_id,run_id,step_id,agent,generation,selection_revision,lease_epoch,claimed_at,source_head,source_revision,input_digest,creation_instance,creator_id)
 SELECT NEW.upload_id,j.job_id,j.account_id,j.run_id,j.step_id,j.agent,j.generation,j.selection_revision,j.lease_epoch,j.claimed_at,j.source_head,j.source_revision,j.input_digest,NEW.creation_instance,NEW.creator_id
 FROM orch_jobs j JOIN orch_steps s ON s.account_id=j.account_id AND s.run_id=j.run_id AND s.step_id=j.step_id
 WHERE j.job_id=NEW.job_id AND j.account_id=NEW.account_id AND j.run_id=NEW.run_id AND j.lease_epoch=NEW.lease_epoch
 AND j.source_head=NEW.source_head AND j.source_revision=NEW.source_revision AND j.state='leased' AND j.claimed_at<=NEW.created_at AND j.lease_expires_at>NEW.created_at
 AND s.generation=j.generation AND s.agent=j.agent AND s.canonical_agent=j.agent AND s.selection_revision=j.selection_revision AND s.input_digest=j.input_digest AND s.selection_authorized=1 AND s.agent_verified=1;
END;
CREATE TRIGGER orch_native_media_lease_immutable BEFORE UPDATE ON orch_native_media_lease_receipts BEGIN SELECT RAISE(ABORT,'immutable native media lease proof'); END;
CREATE TRIGGER orch_native_media_lease_keep BEFORE DELETE ON orch_native_media_lease_receipts BEGIN SELECT RAISE(ABORT,'preserve native media lease proof'); END;
CREATE INDEX orch_native_media_lookup ON orch_native_uploads(run_id,creation_instance,creator_id,filename,sha256,size_bytes) WHERE status='ready' AND kind='videos';
