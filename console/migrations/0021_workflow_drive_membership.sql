-- Private verified dedicated provider membership, separate from the legacy
-- Console roster. Disconnection never changes a stored logical grant.
CREATE TABLE workflow_drive_membership (
 profile TEXT PRIMARY KEY, email TEXT NOT NULL, folder_id TEXT NOT NULL,
 key_created TEXT NOT NULL, observed_at INTEGER NOT NULL,
 connected INTEGER NOT NULL CHECK(connected IN (0,1)),
 managed INTEGER NOT NULL DEFAULT 0 CHECK(managed IN (0,1))
);
CREATE INDEX workflow_drive_membership_fresh ON workflow_drive_membership(observed_at,connected);
