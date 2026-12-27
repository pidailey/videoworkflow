-- New dedicated private shadow database; no existing databases altered.
CREATE TABLE IF NOT EXISTS orch_runs (
  account_id TEXT NOT NULL,run_id TEXT NOT NULL,head TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>=0),state_digest TEXT NOT NULL,
  snapshot_digest TEXT NOT NULL,observed_at INTEGER NOT NULL,ingest_token TEXT NOT NULL,
  agents_json TEXT NOT NULL,PRIMARY KEY(account_id,run_id)
);
CREATE TABLE IF NOT EXISTS orch_steps (
  account_id TEXT NOT NULL,run_id TEXT NOT NULL,step_id TEXT NOT NULL,
  generation INTEGER NOT NULL CHECK(generation>=1),agent TEXT,canonical_agent TEXT,
  selection_revision INTEGER,selection_authorized INTEGER NOT NULL CHECK(selection_authorized IN (0,1)),
  state TEXT NOT NULL CHECK(state IN ('pending','claimed','done','skipped','blocked','failed','cancelled')),
  ready INTEGER NOT NULL CHECK(ready IN (0,1)),input_digest TEXT NOT NULL,
  gate_state TEXT NOT NULL CHECK(gate_state IN ('not_required','approved','pending','blocked')),
  evidence_verified INTEGER NOT NULL CHECK(evidence_verified IN (0,1)),
  agent_verified INTEGER NOT NULL CHECK(agent_verified IN (0,1)),
  layer_id TEXT NOT NULL,deps_json TEXT NOT NULL,snapshot_token TEXT NOT NULL,blocked_reason TEXT,
  CHECK((agent IS NULL AND selection_authorized=0 AND selection_revision IS NULL AND ready=0 AND agent_verified=0)
     OR (agent IS NOT NULL AND canonical_agent=agent AND selection_authorized=1 AND selection_revision>0)),
  PRIMARY KEY(account_id,run_id,step_id),
  FOREIGN KEY(account_id,run_id) REFERENCES orch_runs(account_id,run_id)
);
CREATE TABLE IF NOT EXISTS orch_jobs (
  job_id TEXT PRIMARY KEY,account_id TEXT NOT NULL,run_id TEXT NOT NULL,step_id TEXT NOT NULL,
  agent TEXT NOT NULL,generation INTEGER NOT NULL CHECK(generation>=1),
  selection_revision INTEGER NOT NULL CHECK(selection_revision>0),
  state TEXT NOT NULL CHECK(state IN ('queued','leased','retry_wait','shadow_done','dead','superseded')),
  lease_epoch INTEGER NOT NULL DEFAULT 0 CHECK(lease_epoch>=0),lease_hash TEXT,
  lease_expires_at INTEGER NOT NULL DEFAULT 0,input_digest TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK(max_attempts BETWEEN 1 AND 5),
  available_at INTEGER NOT NULL,claimed_at INTEGER,source_head TEXT NOT NULL,
  source_revision INTEGER NOT NULL CHECK(source_revision>=0),result_digest TEXT,last_failure TEXT,
  finished_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
  UNIQUE(account_id,run_id,step_id,generation),
  FOREIGN KEY(account_id,run_id,step_id) REFERENCES orch_steps(account_id,run_id,step_id)
);
CREATE INDEX IF NOT EXISTS orch_jobs_ready ON orch_jobs(account_id,run_id,agent,state,available_at,created_at);
CREATE INDEX IF NOT EXISTS orch_jobs_expiry ON orch_jobs(account_id,run_id,state,lease_expires_at);
-- A plan is private to the verified account; it never changes the controller.
CREATE TABLE IF NOT EXISTS orch_plans (
  account_id TEXT NOT NULL,run_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=1),
  source_revision INTEGER NOT NULL CHECK(source_revision>=0),source_snapshot_token TEXT NOT NULL,
  update_token TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(account_id,run_id),
  FOREIGN KEY(account_id,run_id) REFERENCES orch_runs(account_id,run_id)
);
CREATE TABLE IF NOT EXISTS orch_plan_assignments (
  account_id TEXT NOT NULL,run_id TEXT NOT NULL,step_id TEXT NOT NULL,planned_agent TEXT NOT NULL,
  source_generation INTEGER NOT NULL CHECK(source_generation>=1),
  source_revision INTEGER NOT NULL CHECK(source_revision>=0),
  selection_revision INTEGER NOT NULL CHECK(selection_revision>=1),updated_at INTEGER NOT NULL,
  PRIMARY KEY(account_id,run_id,step_id),
  FOREIGN KEY(account_id,run_id) REFERENCES orch_plans(account_id,run_id),
  FOREIGN KEY(account_id,run_id,step_id) REFERENCES orch_steps(account_id,run_id,step_id)
);
