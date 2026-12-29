-- Private one-time server namespace journal. No credentials or auth/owner
-- account changes. The generated Drive IDs are reserved durably before POST.
CREATE TABLE server_drive_bootstrap (
 id INTEGER PRIMARY KEY CHECK(id=1),
 binding_hash TEXT NOT NULL CHECK(length(binding_hash)=64 AND binding_hash NOT GLOB '*[^0-9a-f]*'),
 my_root_id TEXT NOT NULL CHECK(length(my_root_id) BETWEEN 1 AND 180 AND my_root_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 root_id TEXT, run_id TEXT, assets_id TEXT, temp_id TEXT,
 state TEXT NOT NULL CHECK(state IN ('pending','ready','conflict')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 10),
 lease_token TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 CHECK((lease_token IS NULL AND lease_until=0) OR (length(lease_token)=32 AND lease_token NOT GLOB '*[^0-9a-f]*' AND lease_until>0)),
 CHECK((root_id IS NULL AND run_id IS NULL AND assets_id IS NULL AND temp_id IS NULL) OR (
  root_id IS NOT NULL AND run_id IS NOT NULL AND assets_id IS NOT NULL AND temp_id IS NOT NULL AND
  length(root_id) BETWEEN 1 AND 180 AND root_id NOT GLOB '*[^A-Za-z0-9_-]*' AND
  length(run_id) BETWEEN 1 AND 180 AND run_id NOT GLOB '*[^A-Za-z0-9_-]*' AND
  length(assets_id) BETWEEN 1 AND 180 AND assets_id NOT GLOB '*[^A-Za-z0-9_-]*' AND
  length(temp_id) BETWEEN 1 AND 180 AND temp_id NOT GLOB '*[^A-Za-z0-9_-]*' AND
  root_id<>run_id AND root_id<>assets_id AND root_id<>temp_id AND run_id<>assets_id AND run_id<>temp_id AND assets_id<>temp_id AND
  my_root_id NOT IN (root_id,run_id,assets_id,temp_id))),
 CHECK(state!='ready' OR root_id IS NOT NULL)
);

-- Bounded, non-secret one-time operator admission receipt. A lost private
-- RPC response requires a fresh owner-authorized token, not an automatic retry.
CREATE TABLE server_drive_bootstrap_operator (
 token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
 expires_at INTEGER NOT NULL, consumed_at INTEGER NOT NULL,
 CHECK(expires_at>consumed_at AND expires_at-consumed_at<=900)
);
