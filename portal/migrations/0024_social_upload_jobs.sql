-- Durable, creator-scoped social publication journal. This migration alone
-- enables no route, provider calls or scheduling. Preserve dedupe tombstones,
-- including failed/ambiguous attempts, across account or connection changes.
CREATE TABLE portal_social_upload_jobs (
 job_id TEXT PRIMARY KEY CHECK(length(job_id)=64 AND job_id NOT GLOB '*[^0-9a-f]*'),
 scope_hash TEXT NOT NULL UNIQUE CHECK(length(scope_hash)=64 AND scope_hash NOT GLOB '*[^0-9a-f]*'),
 account_id TEXT NOT NULL CHECK(length(account_id)=22),
 account_revision INTEGER NOT NULL CHECK(account_revision>0),
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64 AND owner_ref NOT GLOB '*[^0-9a-f]*'),
 platform TEXT NOT NULL CHECK(platform IN ('youtube','tiktok','instagram','facebook')),
 project TEXT NOT NULL, config TEXT NOT NULL, connection TEXT NOT NULL,
 user_id TEXT NOT NULL, subject TEXT NOT NULL, target TEXT NOT NULL,
 link_receipt TEXT NOT NULL CHECK(length(link_receipt)=64 AND link_receipt NOT GLOB '*[^0-9a-f]*'),
 run TEXT NOT NULL, creation_instance TEXT NOT NULL CHECK(length(creation_instance)=32),
 source_head TEXT NOT NULL CHECK(length(source_head)=40),
 source_revision INTEGER NOT NULL CHECK(source_revision>0),
 final_review_sha256 TEXT NOT NULL CHECK(length(final_review_sha256)=64),
 approval_scope_sha256 TEXT NOT NULL CHECK(length(approval_scope_sha256)=64),
 storage_identity TEXT NOT NULL CHECK(length(storage_identity)=64),
 artifact_id TEXT NOT NULL CHECK(length(artifact_id)=64),
 file_id TEXT NOT NULL, artifact_generation TEXT NOT NULL,
 artifact_sha256 TEXT NOT NULL CHECK(length(artifact_sha256)=64),
 artifact_size INTEGER NOT NULL CHECK(artifact_size>0 AND artifact_size<=536870912),
 mime_type TEXT NOT NULL CHECK(mime_type='video/mp4'),
 metadata_sha256 TEXT NOT NULL CHECK(length(metadata_sha256)=64),
 mode TEXT NOT NULL CHECK((platform='youtube' AND mode IN ('private','unlisted','public')) OR
   (platform='tiktok' AND mode='draft') OR (platform='instagram' AND mode='published') OR
   (platform='facebook' AND mode IN ('draft','published'))),
 consent_hash TEXT NOT NULL CHECK(length(consent_hash)=64),
 consent_at INTEGER NOT NULL, consent_expires INTEGER NOT NULL CHECK(consent_expires>consent_at AND consent_expires<=consent_at+86400),
 phase TEXT NOT NULL DEFAULT 'reserved' CHECK(phase IN ('reserved','ready','writing','uploading','processing','uncertain','submitted','draft','inbox-delivered','published','failed','cancelled')),
 offset INTEGER NOT NULL DEFAULT 0 CHECK(offset>=0 AND offset<=artifact_size),
 provider_operation_id TEXT CHECK(provider_operation_id IS NULL OR length(provider_operation_id) BETWEEN 1 AND 180),
 provider_media_id TEXT CHECK(provider_media_id IS NULL OR length(provider_media_id) BETWEEN 1 AND 180),
 encrypted_session TEXT CHECK(encrypted_session IS NULL OR (platform='youtube' AND length(encrypted_session) BETWEEN 32 AND 5000 AND substr(encrypted_session,1,3)='v1.')),
 last_error TEXT CHECK(last_error IS NULL OR last_error IN ('interrupted_write','provider_unconfirmed','provider_rejected','session_expired','source_changed','consent_expired','cancelled')),
 lease_token_hash TEXT CHECK(lease_token_hash IS NULL OR length(lease_token_hash)=64),
 lease_mode TEXT CHECK(lease_mode IS NULL OR lease_mode IN ('work','reconcile')),
 lease_until INTEGER NOT NULL DEFAULT 0 CHECK(lease_until>=0),
 lease_epoch INTEGER NOT NULL DEFAULT 0 CHECK(lease_epoch>=0),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created INTEGER NOT NULL, updated INTEGER NOT NULL CHECK(updated>=created),
 CHECK((lease_token_hash IS NULL AND lease_mode IS NULL AND lease_until=0) OR (lease_token_hash IS NOT NULL AND lease_mode IS NOT NULL AND lease_until>0)),
 CHECK(phase NOT IN ('published','failed','cancelled') OR (lease_token_hash IS NULL AND encrypted_session IS NULL)),
 CHECK(phase<>'writing' OR (lease_mode='work' AND lease_token_hash IS NOT NULL)),
 UNIQUE(owner_ref,platform,target,run,creation_instance,artifact_sha256)
);
CREATE INDEX portal_social_upload_owner ON portal_social_upload_jobs(account_id,updated);
-- Job identity/approval is never rewritten after insertion. Retain one small
-- dedupe row, not a full metadata duplicate or old OAuth/session credentials.
CREATE TRIGGER portal_social_upload_scope_immutable BEFORE UPDATE ON portal_social_upload_jobs
WHEN NEW.job_id<>OLD.job_id OR NEW.scope_hash<>OLD.scope_hash OR
 NEW.account_id<>OLD.account_id OR NEW.account_revision<>OLD.account_revision OR NEW.owner_ref<>OLD.owner_ref OR
 NEW.platform<>OLD.platform OR NEW.project<>OLD.project OR NEW.config<>OLD.config OR
 NEW.connection<>OLD.connection OR NEW.user_id<>OLD.user_id OR NEW.subject<>OLD.subject OR NEW.target<>OLD.target OR NEW.link_receipt<>OLD.link_receipt OR
 NEW.run<>OLD.run OR NEW.creation_instance<>OLD.creation_instance OR NEW.source_head<>OLD.source_head OR
 NEW.source_revision<>OLD.source_revision OR NEW.final_review_sha256<>OLD.final_review_sha256 OR
 NEW.approval_scope_sha256<>OLD.approval_scope_sha256 OR NEW.storage_identity<>OLD.storage_identity OR
 NEW.artifact_id<>OLD.artifact_id OR NEW.file_id<>OLD.file_id OR NEW.artifact_generation<>OLD.artifact_generation OR
 NEW.artifact_sha256<>OLD.artifact_sha256 OR NEW.artifact_size<>OLD.artifact_size OR NEW.mime_type<>OLD.mime_type OR
 NEW.metadata_sha256<>OLD.metadata_sha256 OR NEW.mode<>OLD.mode OR
 NEW.consent_hash<>OLD.consent_hash OR NEW.consent_at<>OLD.consent_at OR NEW.consent_expires<>OLD.consent_expires OR NEW.created<>OLD.created
BEGIN SELECT RAISE(ABORT,'immutable publication intent'); END;
CREATE TRIGGER portal_social_upload_no_regression BEFORE UPDATE ON portal_social_upload_jobs
WHEN NEW.offset<OLD.offset OR NEW.version<>OLD.version+1 OR NEW.updated<OLD.updated OR
 NEW.lease_epoch<OLD.lease_epoch OR NEW.lease_epoch>OLD.lease_epoch+1 OR
 (OLD.provider_operation_id IS NOT NULL AND NEW.provider_operation_id IS NOT OLD.provider_operation_id) OR
 (OLD.provider_media_id IS NOT NULL AND NEW.provider_media_id IS NOT OLD.provider_media_id) OR
 OLD.phase IN ('published','failed','cancelled')
BEGIN SELECT RAISE(ABORT,'publication checkpoint regression'); END;
-- An upload may have completed remotely even if a local acknowledgement was
-- lost. Deleting this row would allow accidental duplicate publication.
CREATE TRIGGER portal_social_upload_keep_dedupe BEFORE DELETE ON portal_social_upload_jobs
BEGIN SELECT RAISE(ABORT,'publication dedupe receipt required'); END;
