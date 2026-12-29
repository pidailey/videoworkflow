-- One durable lease shared by legacy enrollment reconciliation and verified
-- webhook activation processing. Membership freshness is independent.
CREATE TABLE workflow_drive_sync_lease (
 id INTEGER PRIMARY KEY CHECK(id=1),
 lease_token TEXT CHECK(lease_token IS NULL OR length(lease_token)=22),
 lease_until INTEGER NOT NULL DEFAULT 0,
 CHECK((lease_token IS NULL AND lease_until=0) OR (lease_token IS NOT NULL AND lease_until>0))
);
INSERT INTO workflow_drive_sync_lease(id) VALUES(1);
