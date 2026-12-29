-- No old authorization is inferred, reset or promoted. Preserve the rows and
-- receipts themselves; only new technical refresh requests get this stamp.
ALTER TABLE requests ADD COLUMN actor_platform TEXT
 CHECK(actor_platform IS NULL OR (json_valid(actor_platform) AND json_type(actor_platform)='object'));
