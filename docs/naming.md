# Canonical names and private references

Use these exact names in setup guides and diagnostics. A friendly label is not identity or authorization. Verify exact provider-generated IDs privately; do not paste credentials, account emails, real IDs, signed URLs, private folder links or verification codes into public Git, chat, logs or screenshots. Do not rename existing resources just to match a label.

## Provider projects and account boundaries

The production integration target is one Composio **Platform** project named `backend`. The earlier `auth` and `database` projects remain during the transition; an old name or connection must not be deleted until its dependencies and replacement have been verified. Consolidating the project is not a change to run ownership, application access roles, provider data ownership or the canonical workflow catalog.

| Core integration | Exact Auth Config label in `backend` | Routing and migration status |
|---|---|---|
| Workflow email code | `gmail_code` | Fixed Gmail sender and connection, separate from Drive membership. Exact routing bindings updated; a complete inbox-code sign-in still needs verification. |
| Workflow membership | `google_users` | Exact private Drive roster for email eligibility and separate Console key registration. Routing bindings updated; verify authoritative roster and event subscription under the new binding. |
| Central Drive storage | `google_db` | Storage-only connection, never a member of the authentication roster. One separately verified storage account; storage lineage cutover requires its own verification and existing receipts must be preserved. |
| Service uptime | `uptimerobot_analytics` | Intended read-only monitor connection; exact-account routing cutover must be verified independently of sign-in. |
| Hosting/operations | `cloudflare_host` | Management integration; the existing narrowly scoped native Cloudflare metadata path remains independent. |
| Repository source | `github_source` | Source integration; not a replacement for the existing exact-revision GitHub publisher or native reader without a separate verified migration. |
| Pointer operations | `neon_db` | Management connection; not the Neon SQL runtime. The private SQL pointer writer and D1 authority remain independent. |

Other observed Auth Config labels are an inventory of intended connections, not enabled workflow capabilities:

| Category | Exact Auth Config labels |
|---|---|
| Database management | `cloudflare_db` |
| Source and output | `gitlab_output` |
| Messaging | `discord_user`, `discord_bot_token` |
| Analytics and diagnostics | `google_analytics`, `sentry_webtest` |
| Models | `hugging_face_models` |
| Social | `youtube_user`, `instagram_user`, `tiktok_user` |

Some configurations have no active connection or have disconnected records. A friendly label (including a label mentioning a token) does not establish its authentication type, scopes, readiness or authority. Existing separately authorized integrations may continue; no new capability, paid service or ability to publish is implied by this inventory. Optional integrations must be tested and wired explicitly. BigQuery is deferred.

Composio Platform project (generated `pr_…` ID), project API key, provider user ID, Auth Config ID (`ac_…`), connected-account ID (`ca_…`) and provider account/owner permission ID are different references. A project name, toolkit slug (`googledrive` or `gmail`), registered identity and owner display name cannot substitute for any ID. A Composio routing user, even one shared by multiple connections, is not a Pidailey user or role. The separate **For You** connector never grants production membership or storage scope.

Use distinct, least-privilege purpose keys, not a common full-access or organization-wide key. [Scoped key permissions](https://docs.composio.dev/reference/authenticating-to-composio/project-api-key-permissions) restrict endpoints, [not individual tools or accounts](https://docs.composio.dev/docs/governance/action-permissions). Each Worker operation must additionally pin the exact intended connection or authoritative Auth Config roster, provider identity and fixed operation allowlist. A shared project is not the same as a shared trust boundary; a role-specific key alone does not recreate previous project isolation. Do not weaken identity checks, bootstrap or rebind old storage solely to accommodate a new project or key.

The canonical Cloudflare Workers remain `workflow` and `console`, with separate sessions/databases and D1 authorization. The separate Neon SQL pointer index remains secondary; its actual private connection is not inferred from `neon_db`. See [native sync and migration](console-sync.md#owner-setup-private-backend-only) and [storage mapping](server-drive.md).

## Binding names (values private)

Use exact existing environment names; never choose a secret by display name. Keep the canonical bindings stable while replacing their privately verified values. Server values belong in an authorized secret store or private service bindings, not source or browser configuration. A project migration does not rotate independent session/authentication secrets or replace SQL, D1 or GitHub bindings.

| Operation | Exact bindings |
|---|---|
| Workflow Gmail code | `WORKFLOW_COMPOSIO_API_KEY`, `WORKFLOW_COMPOSIO_USER_ID`, `WORKFLOW_GMAIL_CONNECTION_ID`, `WORKFLOW_AUTH_SECRET`; `WORKFLOW_EMAIL_AUTH_ENABLED` is a separate gate. Use the separate `gmail_code` key with only required Tool execution (Legacy) write permission. |
| Workflow membership | `WORKFLOW_DRIVE_COMPOSIO_API_KEY`, `WORKFLOW_DRIVE_COMPOSIO_USER_ID`, `WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID`; use only the selected verified private `google_users` roster; minimum runtime permissions are Connected accounts read and Tool execution (Legacy) write. Webhook subscription setup has its own authorization. |
| Server Drive identity (lineage cutover pending) | `SERVER_DRIVE_COMPOSIO_API_KEY`, `SERVER_DRIVE_COMPOSIO_PROJECT_ID`, `SERVER_DRIVE_COMPOSIO_USER_ID`, `SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID`, `SERVER_DRIVE_COMPOSIO_CONNECTION_ID`, `SERVER_DRIVE_OWNER_PERMISSION_ID`. |
| Central Drive continuity | `SERVER_DRIVE_IDENTITY_LINEAGE`, `WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID`, `WORKFLOW_COMPOSIO_PROJECT_ID`; privately pin the previous and active provider routes, physical namespace and completed bootstrap journal. See [lineage procedure](server-drive.md). |
| UptimeRobot (optional until verified) | `UPTIMEROBOT_COMPOSIO_API_KEY`, `UPTIMEROBOT_COMPOSIO_USER_ID`, `UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID`, `UPTIMEROBOT_COMPOSIO_CONNECTION_ID`. Do not enable the generic legacy scanner to monitor uptime. |
| Server Drive private staging | `SERVER_DRIVE_COMPOSIO_STAGING_HOST`; exact pinned `temp.<32hex>.r2.cloudflarestorage.com` host when the verified Composio Files response uses R2; never an arbitrary host or URL. |
| Server Drive bootstrap (operator-only) | `SERVER_DRIVE_BOOTSTRAP_OPERATOR_TOKEN`, `SERVER_DRIVE_BOOTSTRAP_EXPIRES_AT`; one-use private named RPC, never public HTTP. |
| Server Drive folders (preserve verified IDs) | `SERVER_DRIVE_ROOT_ID`, `SERVER_DRIVE_RUN_ROOT_ID`, `SERVER_DRIVE_USER_ASSETS_ROOT_ID`, `SERVER_DRIVE_TEMP_ROOT_ID`. |
| Neon external index (separate SQL runtime) | `NEON_POINTER_DATABASE_URL`, `NEON_POINTER_EXPECTED_HOST`, `NEON_POINTER_DB_NAME`, `NEON_POINTER_DB_ROLE`; one private Portal credential, non-owner writer role `pidailey_pointer_writer`. |
| D1 / private services | Console `DB`, Portal `WORKFLOW_DB`, orchestration `ORCHESTRATION_DB`; `WORKFLOW_DRIVE_PROVIDER` and `CONSOLE_SHARED` are distinct scoped service bindings. |

Storage gates remain independent: `SERVER_DRIVE_STORAGE_ENABLED`, `SERVER_DRIVE_PROFILE_STORAGE_ENABLED`, `SERVER_DRIVE_BOOTSTRAP_ENABLED`, `SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED`, `SERVER_ARTIFACT_RESOLVER_ENABLED`, `CENTRAL_ARTIFACT_MODE`, `CENTRAL_NATIVE_UPLOAD_MODE`, `CENTRAL_RELAY_UPLOAD_MODE`, `SERVER_DRIVE_RELAY_PRIVATE_ENABLED`, `NEON_POINTERS_ENABLED`. Their exact activation conditions belong in the storage deployment guide, not provider labels. No setup flag implies working transfer, public-link permission or live index writes. The central-storage key requires only the provider endpoints actually used (Connected accounts read, Tool execution (Legacy) and Proxy execute (Legacy) write for the existing storage transport); fixed account/owner/folder validation remains mandatory. A replacement project/key is not proof that an existing storage mapping or transfer receipt is portable.

## Runs, folders and file references

- Domain IDs are the exact active catalog slugs. Display `E-commerce`; use `e-commerce` as ID and `shopify` as its internal feature. Keep canonical role names `ChatGPT`, `Gemini`, `Claude`, `Muse`; never infer a live assignment from labels.
- Use non-sensitive, concise lowercase hyphenated run IDs for new work. Generic IDs must match `[a-z0-9][a-z0-9-]{0,63}`; native Video retains `[A-Za-z0-9][A-Za-z0-9_-]{0,99}` with `draft-` reserved. Never rename or remap a historical canonical run ID; creation instance and verified creator distinguish reuse. Unsafe reserved object keys are rejected by the controller.
- Current legacy Drive mapping: `subhajit-workflow/<run-id>/` in the exact verified creator account. `subhajit-workflow/auth.subhajitkey` is a separate owner-private Console authentication file; never use it for artifact transfer or Workflow email sign-in.
- Staged central namespace: `pidailey-server/run/<pipeline>--<run>--<creation_instance>/`, `pidailey-server/user_assets/`, `pidailey-server/temporary/`. Run children: `thumbnails/`, `captions/`, `packages/`, `videos/`, `temporary/`, `run-details.json`; account assets use an opaque 22-character account ID and immutable `profile-<revision>-<SHA256>.json` or `avatar-<revision>-<SHA256>.<ext>`. Friendly labels do not rename these verification contracts. The provider-generated folder/file IDs, immutable creation instance and scoped receipts are authoritative; names are for navigation. A central mapping never falls back to a legacy creator folder. Private roots and user assets remain owner-only; temporary objects never get public links. Only an independently verified intended output with explicit owner approval may receive a non-discoverable viewer link; no generic sharing or guessed link.
- Canonical Git state and report paths remain controller-defined. Native `runs/<run>/state.json` and `artifacts.json` are the current registry; generic paths are pinned by the exact [pipeline controller](pipelines.md#agent-work). Keep private media bytes outside Git. Retain verified SHA-256, size, current revision and only public-safe opaque references in canonical artifacts, not raw private links.
- The staged Neon index uses `pidailey_private.storage_pointers` and opaque scoped hashes, monotonic pointer generation, tombstones and provider object IDs; D1 holds current authorization, ownership and durable journals. Names/emails, credential data, raw links and bytes stay out of the index. Never use display labels or a stale pointer to authorize a provider operation.
