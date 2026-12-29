# Private Files

Files is a human workspace service, separate from the native Video production artifact broker. It does not grant agents a run, publish files, make a Drive folder public, or migrate existing files.

## What users can do

A currently verified member can list their own files and files shared directly with their account. A member with write access can reserve and upload a private file, rename it, change its collection label, or grant and revoke read access for a specific verified recipient. An Admin or Owner cannot read another member’s private Files merely because of their platform role. Existing read-only membership remains read-only. A recipient cannot modify, reshare, or list recipients. Recipient revocation prevents future reads through the app, not recovery of bytes already downloaded.

Catalog metadata is private to Portal D1; file bytes use the dedicated private Drive through the existing Composio connection, **not** D1, Neon, GitHub or a public bucket. Neon’s existing secondary pointers are not a permission source. Provider objects are immutable; changing a display name or collection never moves a run folder or changes a provider ACL. An explicit grant authorizes the app to serve verified bytes to that signed-in member. It never exposes a Drive ID, credential, presigned staging URL or public link.

## Portal API

All routes are under `/api/platform/files`. Use the existing Portal session; all writes require the exact Portal Origin. The response field `owned` refers to the authenticated principal, never a body-supplied owner.

| Method and path | Request or result |
|---|---|
| `GET /` (canonical path: `/api/platform/files`) | `files`, `next_cursor`, `uploads_available`, `max_file_bytes`. Supply the previous opaque, account-bound `?cursor=` to continue; a bounded scan may return an empty page with a continuation when older shares are no longer accessible. |
| `POST /uploads` | JSON: `request_id` (32 lowercase hex), `name`, `collection`, `mime_type`, `size_bytes`, `sha256`. Same key and input reuses the same reservation; changed input conflicts. |
| `GET /{id}` | Metadata: `id,name,collection,mime_type,size_bytes,sha256,revision,owned,state`. Pending items are visible only to their creator. |
| `PUT /{id}/content` | Exact declared bytes, `application/octet-stream`. After private verified readback changes `pending` to `ready`; repeats reconcile the same object. |
| `GET /{id}/content` | Streams the checked bytes as an attachment, not inline content. Includes `Content-Length` and `X-Content-SHA256`. |
| `PATCH /{id}` | Creator only. JSON: `revision,name,collection`. |
| `GET /{id}/shares` | Creator only. Lists existing named recipients and current revision, not a directory of all members. |
| `POST /{id}/shares`; `DELETE /{id}/shares` | Creator only. JSON: `revision,recipient_email`. Grant or revoke app-only read access. No anonymous links or provider-share fallback. |

One file is 1 byte to **1 MiB**. File names are at most 120 characters and collections at most 80; they are NFC-normalized labels, not paths. A reservation starts at revision 1. The owner can retain the same upload ID after a lost response and retry with identical bytes; never generate a new remote identity for an ambiguous write. Unstarted reservations older than a day may be cleared only for their creator on a subsequent reservation. Any attempted object remains journaled. Caps are 256 reservations/files per account, 2,048 globally and 24 recipients per file, additionally limited by the provider’s verified free quota and headroom. No general file deletion, bulk share or unbounded media transport is implied; large native media transfers retain their separate contract.

## Activation and recovery

1. Apply additive Portal migration `0025_platform_files.sql`. Nothing is moved or deleted by this migration.
2. Keep `PLATFORM_FILES_STORAGE_ENABLED` unset unless the dedicated Drive account, Composio project, owner, root hierarchy, owner-only permissions, free capacity and exact isolated staging host have been verified. An existing profile or Video upload setting is **not** authorization for this new transport. See [server Drive](server-drive.md).
3. Pin the opaque identity digest from the trusted private `serverStorageIdentity` result in `PLATFORM_FILES_STORAGE_IDENTITY`. Use only the already-verified private R2 staging host. Neither value is accepted from clients. The service rechecks the actual identity and root permissions; mere presence of bindings cannot grant access.
4. Before production activation, exercise the release candidate with a separately authorized isolated test account, private test location and test D1. Reserve, upload and download a small non-sensitive canary; verify checksum, size, exact parent and owner-only ACL; verify that only a named, currently verified recipient can read while a grant is active and cannot after revocation. Verify fail-closed disabled, mismatched identity/ACL and low-quota cases using fixtures. Never use a real user file or ordinary run to stage a canary.
5. If the canary or explicit activation is missing, keep byte operations disabled: an empty catalog means no accessible metadata, not an empty Drive. The list reports `uploads_available:false`; a byte operation returns HTTP 503 `storage_unavailable`. Do not fall back to personal Drive, temporary public files, a paid API, or bytes in D1. Disabling the gate preserves catalog receipts and private grants, which the exact creator can still revoke. Permanent provider deletion/retention and model API keys are outside this file surface.

Synthetic coverage: `node portal/tests/test-platform-files.mjs` and `node portal/tests/test-server-storage-provider.mjs`. A green fixture is not evidence of production transfer.
