-- Private bounded relay reuses the existing immutable upload quota and
-- ready pointer trigger. Old native rows retain their exact transport.
ALTER TABLE orch_native_uploads ADD COLUMN transport TEXT NOT NULL DEFAULT 'native' CHECK(transport IN ('native','relay'));
CREATE TRIGGER orch_artifact_transport_immutable BEFORE UPDATE OF transport ON orch_native_uploads
 BEGIN SELECT RAISE(ABORT,'immutable upload transport'); END;
