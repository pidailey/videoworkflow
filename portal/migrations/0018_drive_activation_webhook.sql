CREATE TABLE workflow_drive_wakes (
 id TEXT PRIMARY KEY CHECK(length(id)=64 AND id NOT GLOB '*[^a-f0-9]*'),
 target TEXT NOT NULL CHECK(length(target)=64 AND target NOT GLOB '*[^a-f0-9]*'),
 binding_hash TEXT NOT NULL CHECK(length(binding_hash)=64 AND binding_hash NOT GLOB '*[^a-f0-9]*'),
 created INTEGER NOT NULL CHECK(created>=0),
 next_attempt INTEGER NOT NULL CHECK(next_attempt>=created),
 status TEXT NOT NULL CHECK(status IN ('pending','working','done','failed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 lease TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0,
 CHECK((status='working')=(lease IS NOT NULL))
);
CREATE INDEX workflow_drive_wakes_due ON workflow_drive_wakes(status,next_attempt,created);
CREATE INDEX workflow_drive_wakes_age ON workflow_drive_wakes(created);
CREATE TABLE workflow_drive_hook_secret (
 id INTEGER PRIMARY KEY CHECK(id=1),
 binding_hash TEXT NOT NULL CHECK(length(binding_hash)=64 AND binding_hash NOT GLOB '*[^a-f0-9]*'),
 iv TEXT NOT NULL CHECK(length(iv)=16),
 ciphertext TEXT NOT NULL CHECK(length(ciphertext) BETWEEN 40 AND 4096)
);

-- Only an explicit operator-approved private database change may arm setup.
-- The scoped identity is configuration, not a retained webhook payload.
CREATE TABLE workflow_drive_hook_setup (
 id INTEGER PRIMARY KEY CHECK(id=1),
 project_id TEXT CHECK(project_id IS NULL OR (length(project_id) BETWEEN 4 AND 183 AND substr(project_id,1,3)='pr_' AND project_id NOT GLOB '*[^A-Za-z0-9_-]*')),
 auth_config_id TEXT CHECK(auth_config_id IS NULL OR (length(auth_config_id) BETWEEN 4 AND 183 AND substr(auth_config_id,1,3)='ac_' AND auth_config_id NOT GLOB '*[^A-Za-z0-9_-]*')),
 provider_user_id TEXT CHECK(provider_user_id IS NULL OR length(provider_user_id) BETWEEN 1 AND 200),
 state TEXT NOT NULL DEFAULT 'disabled' CHECK(state IN ('disabled','pending','uncertain','ready','conflict','unsupported','blocked')),
 create_attempted INTEGER NOT NULL DEFAULT 0 CHECK(create_attempted IN (0,1)),
 setup_attempts INTEGER NOT NULL DEFAULT 0 CHECK(setup_attempts BETWEEN 0 AND 5),
 next_attempt INTEGER NOT NULL DEFAULT 0 CHECK(next_attempt>=0),
 lease TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0 CHECK(lease_until>=0),
 verified_at INTEGER CHECK(verified_at IS NULL OR verified_at>=0),
 CHECK(state='disabled' OR (project_id IS NOT NULL AND auth_config_id IS NOT NULL AND provider_user_id IS NOT NULL))
);
INSERT INTO workflow_drive_hook_setup(id) VALUES(1);
