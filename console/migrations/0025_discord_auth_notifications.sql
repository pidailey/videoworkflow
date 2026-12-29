-- Widen category mask and outbox enum only; apply atomically. Preserve prior
-- opt-ins, destination, setup, current generation, cooldown, and delivery rows.
CREATE TABLE discord_notification_config_v2 (
 id INTEGER PRIMARY KEY CHECK(id=1),
 generation INTEGER NOT NULL DEFAULT 1 CHECK(generation>=1),
 guild_id TEXT,
 channel_id TEXT,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 category_mask INTEGER NOT NULL DEFAULT 0 CHECK(category_mask BETWEEN 0 AND 63),
 setup_hash TEXT,
 setup_session TEXT,
 setup_expires INTEGER,
 last_interaction TEXT,
 cooldown_until INTEGER NOT NULL DEFAULT 0,
 updated INTEGER NOT NULL DEFAULT 0,
 setup_scope TEXT NOT NULL DEFAULT 'owner' CHECK(setup_scope IN ('owner','drive')),
 setup_role_updated TEXT,
 details_enabled INTEGER NOT NULL DEFAULT 0 CHECK(details_enabled IN (0,1)),
 CHECK((guild_id IS NULL)=(channel_id IS NULL)),
 CHECK(enabled=0 OR (channel_id IS NOT NULL AND category_mask>0))
);
INSERT INTO discord_notification_config_v2 SELECT * FROM discord_notification_config;
DROP TABLE discord_notification_config;
ALTER TABLE discord_notification_config_v2 RENAME TO discord_notification_config;
CREATE TABLE discord_notice_outbox_v2 (
 event_id TEXT PRIMARY KEY CHECK(length(event_id) BETWEEN 1 AND 256),
 generation INTEGER NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('run_connected','stage_completed','handoff','approval_waiting','workflow_complete','authentication_success','test')),
 status TEXT NOT NULL CHECK(status IN ('pending','sending','accepted','uncertain','failed','cancelled')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 created INTEGER NOT NULL,
 updated INTEGER NOT NULL,
 next_attempt INTEGER NOT NULL,
 details_json TEXT CHECK(details_json IS NULL OR (length(details_json)<=4096 AND (category<>'authentication_success' OR (length(details_json)<=1024 AND json_valid(details_json) AND json_extract(details_json,'$.schema') IS 4))))
);
INSERT INTO discord_notice_outbox_v2 SELECT * FROM discord_notice_outbox;
DROP TABLE discord_notice_outbox;
ALTER TABLE discord_notice_outbox_v2 RENAME TO discord_notice_outbox;
CREATE INDEX discord_notice_due ON discord_notice_outbox(status,next_attempt,created);
CREATE INDEX discord_notice_created ON discord_notice_outbox(created);
