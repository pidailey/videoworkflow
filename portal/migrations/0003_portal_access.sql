-- A pre-existing approved account retains only the shared runs it already saw.
ALTER TABLE portal_accounts ADD COLUMN access TEXT NOT NULL DEFAULT 'none' CHECK(access IN ('none','read_only','full'));
UPDATE portal_accounts SET access='read_only' WHERE status='approved';
CREATE TRIGGER portal_clear_nonapproved_access AFTER UPDATE OF status ON portal_accounts
WHEN NEW.status!='approved' AND NEW.access!='none'
BEGIN
 UPDATE portal_accounts SET access='none' WHERE id=NEW.id;
END;
