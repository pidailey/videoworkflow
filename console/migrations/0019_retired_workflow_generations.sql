-- Bounded private handoff for cross-D1 cleanup. Only verified terminal Drive
-- key operations create an event. Processed events are removed after confirmed
-- Workflow deletion; the original non-secret operation receipts remain.
CREATE TABLE workflow_retired_generations (
 source TEXT NOT NULL CHECK(source IN ('rotation','revocation')),
 receipt_id TEXT NOT NULL CHECK(length(receipt_id) BETWEEN 1 AND 160),
 profile TEXT NOT NULL CHECK(length(profile) BETWEEN 1 AND 160),
 email TEXT NOT NULL CHECK(length(email) BETWEEN 3 AND 254 AND email=lower(email)),
 folder_id TEXT NOT NULL CHECK(length(folder_id) BETWEEN 1 AND 160 AND folder_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 key_created TEXT NOT NULL CHECK(length(key_created) BETWEEN 1 AND 100),
 replacement_created TEXT,
 recorded TEXT NOT NULL,
 PRIMARY KEY(source,receipt_id),
 CHECK((source='rotation' AND replacement_created IS NOT NULL AND replacement_created<>key_created)
    OR (source='revocation' AND replacement_created IS NULL))
);
CREATE INDEX workflow_retired_generations_order ON workflow_retired_generations(recorded,source,receipt_id);
CREATE TRIGGER workflow_retired_generation_immutable BEFORE UPDATE ON workflow_retired_generations
BEGIN SELECT RAISE(ABORT,'immutable verified generation event'); END;
-- The generation is part of the exact registered-root identity, not inferred
-- from a display email or current provider's connection alias.
CREATE TRIGGER workflow_retired_rotation AFTER UPDATE OF status ON drive_key_rotations
WHEN OLD.status='processing' AND NEW.status='completed'
BEGIN
 INSERT OR IGNORE INTO workflow_retired_generations(source,receipt_id,profile,email,folder_id,key_created,replacement_created,recorded)
 SELECT 'rotation',NEW.id,NEW.profile,NEW.email,NEW.folder_id,NEW.key_created,NEW.next_created,NEW.updated
 WHERE NEW.next_created IS NOT NULL AND NEW.next_created<>NEW.key_created
 AND EXISTS(SELECT 1 FROM drive_access_keys k WHERE k.profile=NEW.profile AND k.email=NEW.email AND k.folder_id=NEW.folder_id AND k.key_file_id=NEW.key_file_id AND k.created=NEW.next_created)
 AND NOT EXISTS(SELECT 1 FROM drive_access_keys k WHERE k.email=NEW.email AND k.folder_id=NEW.folder_id AND k.created=NEW.key_created);
END;
CREATE TRIGGER workflow_retired_revocation AFTER UPDATE OF status ON drive_key_lifecycle
WHEN OLD.status='revoke_pending' AND NEW.status='revoked'
BEGIN
 INSERT OR IGNORE INTO workflow_retired_generations(source,receipt_id,profile,email,folder_id,key_created,replacement_created,recorded)
 SELECT 'revocation',NEW.job,NEW.profile,NEW.email,NEW.folder_id,NEW.key_created,NULL,NEW.updated
 WHERE NOT EXISTS(SELECT 1 FROM drive_access_keys k WHERE k.email=NEW.email AND k.folder_id=NEW.folder_id AND k.created=NEW.key_created);
END;
-- Existing terminal receipts are already authoritative. Do not infer new
-- revocations from missing profiles, pending jobs, or changed rosters.
INSERT OR IGNORE INTO workflow_retired_generations(source,receipt_id,profile,email,folder_id,key_created,replacement_created,recorded)
SELECT 'rotation',r.id,r.profile,r.email,r.folder_id,r.key_created,r.next_created,r.updated FROM drive_key_rotations r
WHERE r.status='completed' AND r.next_created IS NOT NULL AND r.next_created<>r.key_created
AND NOT EXISTS(SELECT 1 FROM drive_access_keys k WHERE k.email=r.email AND k.folder_id=r.folder_id AND k.created=r.key_created);
INSERT OR IGNORE INTO workflow_retired_generations(source,receipt_id,profile,email,folder_id,key_created,replacement_created,recorded)
SELECT 'revocation',l.job,l.profile,l.email,l.folder_id,l.key_created,NULL,l.updated FROM drive_key_lifecycle l
WHERE l.status='revoked'
AND NOT EXISTS(SELECT 1 FROM drive_access_keys k WHERE k.email=l.email AND k.folder_id=l.folder_id AND k.created=l.key_created);
