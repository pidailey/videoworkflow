# Optional private Drive artifact broker (not enabled)

The existing shadow collaboration module requires a private broker and a current account/job lease. This optional adapter is separate from [central run storage](../docs/server-drive.md); the new storage namespace does not enable this broker. This adapter adds a **code-only** direct Google Drive implementation; no live storage, token, account mapping, route, file upload or provider execution is configured.

## Existing connector versus private transport

The Console's verified Drive mirror uses exact private managed folder IDs and read-only metadata tools. Composio binary upload tools require a file-staging `s3key` documented as publicly accessible; this is not a verified private binary channel for the Worker. Do not expose artifacts or reuse existing Console/Drive key files to make this work. A connected Drive account alone is not authorization for server writes.

Provision separately, with explicit account consent:

- A private OAuth credential provider returning a short-lived access token for the **exact authorized personal Drive account**. Prefer `drive.file` and explicitly select/authorize the managed folders; broader Drive scope only by separate approval. Do not copy tokens or keys into Git, logs, browser code or metadata.
- Account/run ACL mapping with confirmed account identity, current mapping revision and exact private folder IDs: My Drive → `subhajit-workflow` → exact run ID → owner-only `workflow-private-artifacts`. The owner/provisioning coordinator creates/authorizes this child, not the broker. No matching by email alone, no portal Full/Read-only role shortcut, no fallback root.
- Dedicated private orchestration D1 migration `0003_drive_broker.sql`, no existing Console/portal DB mutation. Configure an internal broker/runner only; no public URL/download or production registry endpoint.
- Verified execution budget and storage quota. Default seal cap eight 1 MiB chunks to bound external requests; larger transfers require a tested private broker runtime with available capacity before raising the cap (maximum 512 chunks). No paid storage/subscription is assumed or provisioned.

## Integrity and boundaries

`createDriveArtifactBroker({db,resolveStorage,fetcher,digestFactory,maxSealChunks})` is injected into `createCollaboration` only after real configuration. Identity and folder ownership/parent/ACL are checked each operation; root, run and broker child must be private owner-only personal Drive. All requests target the fixed Google endpoint, no arbitrary URLs, redirects, share, overwrite or delete APIs. Generated Drive IDs are durably reserved for idempotent immutable chunks; each retry reads and checks existing bytes. Seal independently streams each exact receipt and verifies full SHA-256 and size; the seal stores an opaque logical chunk-set reference, not a single MP4 or a public link. Drive owners may externally edit files, so every read rechecks the chunk hash. No unverified canonical proof is fabricated. Lease release/supersession during external work can leave private orphan chunks; no automatic destructive cleanup.

Actual canonical workflow artifact registration still requires controller-approved artifact evidence, authorized final media and native verification; shadow manifests/receipts never complete a production step or grant approvals.

References: [Google Drive upload/idempotent generated IDs](https://developers.google.com/workspace/drive/api/guides/manage-uploads), [Google Drive permission list](https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/list), [Workers streaming DigestStream](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/).
