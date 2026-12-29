# Canonical names and private references

Use these exact names in setup guides and diagnostics. A friendly label is not identity or authorization. Verify exact provider-generated IDs privately; do not paste credentials, account emails, real IDs, signed URLs, private folder links or verification codes into public Git, chat, logs or screenshots. Do not rename existing resources just to match a label.

## Provider projects and account boundaries

| Purpose / friendly label | Exact project name | Authority / status |
|---|---|---|
| Email OTP | `email_auth` | Dedicated Gmail sender; separate from Drive identity. `email_otp` may be a mailbox/workspace label, not the project name. |
| Social accounts | `social_accounts` | Existing project; label alone does not prove a workflow integration or account authority. |
| Drive authentication users | `drive_auth_users` | Dedicated private Drive membership and Console key registration. |
| Pidailey Server storage | `pidailey_server` | Dedicated Auth Config `pidailey_server_drive`; staged central namespace, default off pending verified activation. One authorized storage account, not pooled quota. |
| Neon pointers database | `pidailey_pointer_database` | Existing production branch / `neondb`; secondary pointer index only; writer LOGIN verified and private Workflow secret bindings installed; feature staged and disabled, activation and writes unverified. |
| Workflow / Console | `workflow` / `console` | Exact Cloudflare Worker names. Separate live databases/sessions and permissions; D1 remains authoritative. |

Composio **Platform** project (generated `pr_…` ID), project API key, user ID, Auth Config ID (`ac_…`), connected-account ID (`ca_…`) and provider account/owner permission ID are different references. A project name, toolkit slug (`googledrive` or `gmail`), registered identity and owner display name cannot substitute for any ID. The separate **For You** connector never grants production membership or storage scope. Keep project and configuration names as readable labels; exact bindings and verified registrations determine scope.

## Binding names (values private)

Use exact existing environment names; never choose a secret by display name. Server values belong in an authorized secret store or private service bindings, not source or browser configuration.

| Operation | Exact bindings |
|---|---|
| Workflow Gmail code | `WORKFLOW_COMPOSIO_API_KEY`, `WORKFLOW_COMPOSIO_USER_ID`, `WORKFLOW_GMAIL_CONNECTION_ID`, `WORKFLOW_AUTH_SECRET`; `WORKFLOW_EMAIL_AUTH_ENABLED` is a separate gate. |
| Workflow membership | `WORKFLOW_DRIVE_COMPOSIO_API_KEY`, `WORKFLOW_DRIVE_COMPOSIO_USER_ID`, `WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID`; use only the selected verified private roster. |
| Server Drive identity (staged) | `SERVER_DRIVE_COMPOSIO_API_KEY`, `SERVER_DRIVE_COMPOSIO_PROJECT_ID`, `SERVER_DRIVE_COMPOSIO_USER_ID`, `SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID`, `SERVER_DRIVE_COMPOSIO_CONNECTION_ID`, `SERVER_DRIVE_OWNER_PERMISSION_ID`. |
| Server Drive private staging | `SERVER_DRIVE_COMPOSIO_STAGING_HOST`; exact pinned `temp.<32hex>.r2.cloudflarestorage.com` host when the verified Composio Files response uses R2; never an arbitrary host or URL. |
| Server Drive bootstrap (operator-only) | `SERVER_DRIVE_BOOTSTRAP_OPERATOR_TOKEN`, `SERVER_DRIVE_BOOTSTRAP_EXPIRES_AT`; one-use private named RPC, never public HTTP. |
| Server Drive folders (staged) | `SERVER_DRIVE_ROOT_ID`, `SERVER_DRIVE_RUN_ROOT_ID`, `SERVER_DRIVE_USER_ASSETS_ROOT_ID`, `SERVER_DRIVE_TEMP_ROOT_ID`. |
| Neon external index (staged) | `NEON_POINTER_DATABASE_URL`, `NEON_POINTER_EXPECTED_HOST`, `NEON_POINTER_DB_NAME`, `NEON_POINTER_DB_ROLE`; one private Portal credential, non-owner writer role `pidailey_pointer_writer`. |
| D1 / private services | Console `DB`, Portal `WORKFLOW_DB`, orchestration `ORCHESTRATION_DB`; `WORKFLOW_DRIVE_PROVIDER` and `CONSOLE_SHARED` are distinct scoped service bindings. |

Staged storage gates remain independent: `SERVER_DRIVE_STORAGE_ENABLED`, `SERVER_DRIVE_PROFILE_STORAGE_ENABLED`, `SERVER_DRIVE_BOOTSTRAP_ENABLED`, `SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED`, `SERVER_ARTIFACT_RESOLVER_ENABLED`, `CENTRAL_ARTIFACT_MODE`, `CENTRAL_NATIVE_UPLOAD_MODE`, `CENTRAL_RELAY_UPLOAD_MODE`, `SERVER_DRIVE_RELAY_PRIVATE_ENABLED`, `NEON_POINTERS_ENABLED`. Their exact activation conditions belong in the storage deployment guide, not provider labels. No setup flag implies working transfer, public-link permission or live index writes.

## Runs, folders and file references

- Domain IDs are the exact active catalog slugs. Display `E-commerce`; use `e-commerce` as ID and `shopify` as its internal feature. Keep canonical role names `ChatGPT`, `Gemini`, `Claude`, `Muse`; never infer a live assignment from labels.
- Use non-sensitive, concise lowercase hyphenated run IDs for new work. Generic IDs must match `[a-z0-9][a-z0-9-]{0,63}`; native Video retains `[A-Za-z0-9][A-Za-z0-9_-]{0,99}` with `draft-` reserved. Never rename or remap a historical canonical run ID; creation instance and verified creator distinguish reuse. Unsafe reserved object keys are rejected by the controller.
- Current legacy Drive mapping: `subhajit-workflow/<run-id>/` in the exact verified creator account. `subhajit-workflow/auth.subhajitkey` is a separate owner-private Console authentication file; never use it for artifact transfer or Workflow email sign-in.
- Staged central namespace: `pidailey-server/run/<pipeline>--<run>--<creation_instance>/`, `pidailey-server/user_assets/`, `pidailey-server/temporary/`. Run children: `thumbnails/`, `captions/`, `packages/`, `videos/`, `temporary/`, `run-details.json`; account assets use an opaque 22-character account ID and immutable `profile-<revision>-<SHA256>.json` or `avatar-<revision>-<SHA256>.<ext>`. Friendly labels do not rename these verification contracts. The provider-generated folder/file IDs, immutable creation instance and scoped receipts are authoritative; names are for navigation. A central mapping never falls back to a legacy creator folder. Private roots and user assets remain owner-only; temporary objects never get public links. Only an independently verified intended output with explicit owner approval may receive a non-discoverable viewer link; no generic sharing or guessed link.
- Canonical Git state and report paths remain controller-defined. Native `runs/<run>/state.json` and `artifacts.json` are the current registry; generic paths are pinned by the exact [pipeline controller](pipelines.md#agent-work). Keep private media bytes outside Git. Retain verified SHA-256, size, current revision and only public-safe opaque references in canonical artifacts, not raw private links.
- The staged Neon index uses `pidailey_private.storage_pointers` and opaque scoped hashes, monotonic pointer generation, tombstones and provider object IDs; D1 holds current authorization, ownership and durable journals. Names/emails, credential data, raw links and bytes stay out of the index. Never use display labels or a stale pointer to authorize a provider operation.
