-- Legacy registrations keep their exact PBKDF2-600000 verifier and generation.
-- Only a newly generated high-entropy random token explicitly receives v2.
CREATE TABLE drive_key_proof_schemes (
 email TEXT NOT NULL, folder_id TEXT NOT NULL, key_created TEXT NOT NULL,
 scheme TEXT NOT NULL CHECK(scheme='sha256-token-v2'),
 PRIMARY KEY(email,folder_id,key_created)
);
-- A generation replacement never accidentally inherits a prior scheme.
CREATE TRIGGER drive_key_proof_scheme_retire_update
AFTER UPDATE OF email,folder_id,created ON drive_access_keys
WHEN OLD.email!=NEW.email OR OLD.folder_id!=NEW.folder_id OR OLD.created!=NEW.created
BEGIN DELETE FROM drive_key_proof_schemes WHERE email=OLD.email AND folder_id=OLD.folder_id AND key_created=OLD.created; END;
CREATE TRIGGER drive_key_proof_scheme_retire_delete
AFTER DELETE ON drive_access_keys
BEGIN DELETE FROM drive_key_proof_schemes WHERE email=OLD.email AND folder_id=OLD.folder_id AND key_created=OLD.created; END;
