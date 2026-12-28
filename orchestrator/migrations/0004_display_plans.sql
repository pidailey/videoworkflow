-- Private choices for real displayed native runs. Not canonical assignments.
-- Disjoint from orch_plans, orch_plan_assignments, leases and receipt issuance.
CREATE TABLE IF NOT EXISTS orch_display_plans (
 account_id TEXT NOT NULL,run_id TEXT NOT NULL,generation INTEGER NOT NULL CHECK(generation>=1),
 revision INTEGER NOT NULL CHECK(revision>=1),source_revision INTEGER NOT NULL CHECK(source_revision>=1),
 source_head TEXT NOT NULL,source_digest TEXT NOT NULL,observed_at INTEGER NOT NULL,
 update_token TEXT NOT NULL,updated_at INTEGER NOT NULL,
 PRIMARY KEY(account_id,run_id,generation)
);
CREATE TABLE IF NOT EXISTS orch_display_selections (
 account_id TEXT NOT NULL,run_id TEXT NOT NULL,generation INTEGER NOT NULL,step_id TEXT NOT NULL,
 planned_agent TEXT NOT NULL,source_revision INTEGER NOT NULL CHECK(source_revision>=1),
 source_digest TEXT NOT NULL,selection_revision INTEGER NOT NULL CHECK(selection_revision>=1),
 updated_at INTEGER NOT NULL,PRIMARY KEY(account_id,run_id,generation,step_id),
 FOREIGN KEY(account_id,run_id,generation) REFERENCES orch_display_plans(account_id,run_id,generation)
);
