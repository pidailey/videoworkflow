-- The existing destination remains generic until its administrator opts in.
ALTER TABLE discord_notification_config ADD COLUMN details_enabled INTEGER NOT NULL DEFAULT 0 CHECK(details_enabled IN (0,1));
-- Event-time, bounded workflow metadata is transient; terminal rows clear it.
ALTER TABLE discord_notice_outbox ADD COLUMN details_json TEXT CHECK(details_json IS NULL OR length(details_json)<=4096);
