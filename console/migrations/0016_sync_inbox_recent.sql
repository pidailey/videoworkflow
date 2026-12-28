-- Read the recent reliability receipts in index order instead of sorting history.
CREATE INDEX IF NOT EXISTS sync_inbox_recent ON sync_inbox(updated DESC);
