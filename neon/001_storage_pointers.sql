-- Apply only to the independently verified pidailey_pointer_database Neon
-- project/branch using its migration owner, never a browser client.
-- This is a secondary index, not an account, authorization or run ledger.
BEGIN;
CREATE SCHEMA IF NOT EXISTS pidailey_private;
CREATE TABLE IF NOT EXISTS pidailey_private.storage_pointers (
 kind text NOT NULL CHECK(kind ~ '^[a-z][a-z0-9_]{0,39}$'),
 scope_hash text NOT NULL CHECK(scope_hash ~ '^[a-f0-9]{64}$'),
 generation bigint NOT NULL CHECK(generation BETWEEN 1 AND 9007199254740991),
 provider text NOT NULL CHECK(provider ~ '^[a-z][a-z0-9_]{0,23}$'),
 storage_identity text CHECK(storage_identity IS NULL OR storage_identity ~ '^[a-f0-9]{64}$'),
 target_id text CHECK(target_id IS NULL OR target_id ~ '^[-_A-Za-z0-9]{1,180}$'),
 checksum_sha256 text CHECK(checksum_sha256 IS NULL OR checksum_sha256 ~ '^[a-f0-9]{64}$'),
 size_bytes bigint CHECK(size_bytes IS NULL OR size_bytes BETWEEN 1 AND 9007199254740991),
 source_revision bigint CHECK(source_revision IS NULL OR source_revision BETWEEN 1 AND 9007199254740991),
 parent_scope_hash text CHECK(parent_scope_hash IS NULL OR parent_scope_hash ~ '^[a-f0-9]{64}$'),
 tombstone boolean NOT NULL,
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(kind,scope_hash),
 CHECK((checksum_sha256 IS NULL)=(size_bytes IS NULL)),
 CHECK((tombstone AND storage_identity IS NULL AND target_id IS NULL AND checksum_sha256 IS NULL AND size_bytes IS NULL)
       OR (NOT tombstone AND storage_identity IS NOT NULL AND target_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS storage_pointers_parent_idx ON pidailey_private.storage_pointers(parent_scope_hash) WHERE parent_scope_hash IS NOT NULL;
REVOKE ALL ON TABLE pidailey_private.storage_pointers FROM PUBLIC;
COMMIT;
-- Independently provision a dedicated non-owner login role, with no other
-- project privileges, then grant only:
-- GRANT USAGE ON SCHEMA pidailey_private TO pidailey_pointer_writer;
-- GRANT SELECT, INSERT, UPDATE ON pidailey_private.storage_pointers TO pidailey_pointer_writer;
-- No DELETE/TRUNCATE/DDL privileges: tombstones are retained for stale fencing.
