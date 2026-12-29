-- Read-path acceleration only. Retain all analytics/history/event rows.
CREATE INDEX IF NOT EXISTS analytics_history_recent ON analytics_history(updated DESC);
CREATE INDEX IF NOT EXISTS handoffs_recent ON handoffs(created DESC,id DESC);

-- Terminal push receipts still fence duplicate delivery. Their notification
-- text is no longer required after accepted/failed: retain the composite ID,
-- status, attempts, result and timestamps; erase only its transient payload.
-- Existing terminal rows are scrubbed by bounded scheduled maintenance rather
-- than an unbounded write migration. Pending/sending payloads remain intact.
CREATE TRIGGER IF NOT EXISTS push_delivery_payload_terminal_update
AFTER UPDATE OF status ON push_deliveries
WHEN NEW.status IN ('accepted','failed') AND NEW.payload<>'{}'
BEGIN
 UPDATE push_deliveries SET payload='{}' WHERE event_id=NEW.event_id AND subscription_id=NEW.subscription_id;
END;
CREATE TRIGGER IF NOT EXISTS push_delivery_payload_terminal_insert
AFTER INSERT ON push_deliveries
WHEN NEW.status IN ('accepted','failed') AND NEW.payload<>'{}'
BEGIN
 UPDATE push_deliveries SET payload='{}' WHERE event_id=NEW.event_id AND subscription_id=NEW.subscription_id;
END;
