-- New authority, not a translation of legacy workflow access. Start empty.
-- Bind to the exact approved account and its private stable registration root.
CREATE TABLE platform_admin_grants (
 account_id TEXT PRIMARY KEY, owner_ref TEXT NOT NULL,
 profile TEXT NOT NULL, email TEXT NOT NULL, folder_id TEXT NOT NULL, account_revision INTEGER NOT NULL CHECK(account_revision>=1),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 revision INTEGER NOT NULL CHECK(revision>=1), updated INTEGER NOT NULL,
 actor_ref TEXT NOT NULL CHECK(length(actor_ref)=64)
);
CREATE UNIQUE INDEX platform_admin_exact_owner ON platform_admin_grants(owner_ref);
CREATE TABLE platform_admin_audit (
 account_id TEXT NOT NULL, revision INTEGER NOT NULL, enabled INTEGER NOT NULL,
 actor_ref TEXT NOT NULL, changed INTEGER NOT NULL,
 PRIMARY KEY(account_id,revision)
);
CREATE TRIGGER platform_admin_created AFTER INSERT ON platform_admin_grants BEGIN
 INSERT INTO platform_admin_audit VALUES(NEW.account_id,NEW.revision,NEW.enabled,NEW.actor_ref,NEW.updated);
END;
CREATE TRIGGER platform_admin_changed AFTER UPDATE ON platform_admin_grants BEGIN
 INSERT INTO platform_admin_audit VALUES(NEW.account_id,NEW.revision,NEW.enabled,NEW.actor_ref,NEW.updated);
END;
CREATE TRIGGER platform_admin_audit_no_update BEFORE UPDATE ON platform_admin_audit BEGIN
 SELECT RAISE(ABORT,'immutable platform role history');
END;
CREATE TRIGGER platform_admin_audit_no_delete BEFORE DELETE ON platform_admin_audit BEGIN
 SELECT RAISE(ABORT,'immutable platform role history');
END;
-- An identity change cannot reactivate a previously granted account. A new
-- role decision is required after disconnection or root reassociation.
CREATE TRIGGER platform_admin_disconnect AFTER UPDATE OF active,email ON drive_profiles
WHEN NEW.active!=1 OR lower(NEW.email)!=lower(OLD.email) BEGIN
 UPDATE platform_admin_grants SET enabled=0,revision=revision+1,updated=unixepoch(),actor_ref=printf('%064d',0) WHERE profile=OLD.id AND enabled=1;
END;
CREATE TRIGGER platform_admin_identity_replaced AFTER UPDATE OF profile,email,folder_id ON drive_access_keys
WHEN NEW.profile!=OLD.profile OR NEW.email!=OLD.email OR NEW.folder_id!=OLD.folder_id BEGIN
 UPDATE platform_admin_grants SET enabled=0,revision=revision+1,updated=unixepoch(),actor_ref=printf('%064d',0) WHERE profile=OLD.profile AND enabled=1;
END;
CREATE TRIGGER platform_admin_identity_removed AFTER DELETE ON drive_access_keys BEGIN
 UPDATE platform_admin_grants SET enabled=0,revision=revision+1,updated=unixepoch(),actor_ref=printf('%064d',0) WHERE profile=OLD.profile AND enabled=1;
END;
CREATE TRIGGER platform_admin_membership_lost AFTER UPDATE OF connected ON workflow_drive_membership
WHEN NEW.connected=0 AND OLD.connected=1 BEGIN
 UPDATE platform_admin_grants SET enabled=0,revision=revision+1,updated=unixepoch(),actor_ref=printf('%064d',0) WHERE profile=OLD.profile AND enabled=1;
END;
