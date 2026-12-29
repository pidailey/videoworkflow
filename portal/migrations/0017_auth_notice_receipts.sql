-- Temporary opaque cross-Worker notification receipts, independent of auth secrets.
CREATE TABLE portal_auth_notice_receipts (
 id TEXT PRIMARY KEY CHECK(length(id)=22 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
 created INTEGER NOT NULL CHECK(typeof(created)='integer' AND created>=0),
 next_attempt INTEGER NOT NULL CHECK(typeof(next_attempt)='integer' AND next_attempt>=created),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 details_json TEXT CHECK(details_json IS NULL OR (typeof(details_json)='text' AND length(details_json)<=1024))
);
CREATE INDEX portal_auth_notice_due ON portal_auth_notice_receipts(next_attempt,created);
