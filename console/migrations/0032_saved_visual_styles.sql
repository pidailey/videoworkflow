-- Immutable creator-private pointers only. Control records/provenance live in drive_db.
CREATE TABLE saved_visual_styles (
 creator_id TEXT NOT NULL,
 style_id TEXT NOT NULL,
 name TEXT NOT NULL,
 style_sha256 TEXT NOT NULL,
 md5 TEXT NOT NULL,
 size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 65536),
 storage_identity TEXT NOT NULL,
 file_id TEXT,
 status TEXT NOT NULL CHECK(status IN ('pending','reserved','writing','ready')),
 created INTEGER NOT NULL,
 updated INTEGER NOT NULL,
 lease_token TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(creator_id,style_id),
 UNIQUE(file_id)
);
CREATE INDEX saved_visual_styles_owner_ready ON saved_visual_styles(creator_id,status,created);
CREATE TRIGGER saved_visual_styles_immutable BEFORE UPDATE ON saved_visual_styles
 WHEN NEW.creator_id<>OLD.creator_id OR NEW.style_id<>OLD.style_id OR NEW.name<>OLD.name
 OR NEW.style_sha256<>OLD.style_sha256 OR NEW.md5<>OLD.md5 OR NEW.size<>OLD.size
 OR NEW.storage_identity<>OLD.storage_identity OR NEW.created<>OLD.created
 OR (OLD.file_id IS NOT NULL AND NEW.file_id IS NOT OLD.file_id)
 OR (OLD.status='ready' AND NEW.status<>'ready')
 BEGIN SELECT RAISE(ABORT,'immutable style pointer'); END;
