# Canonical names and private references

Use exact labels in setup/diagnostics; verify provider IDs privately. Labels imply neither identity nor authorization. Never expose credentials, account emails, real IDs, signed URLs, private folder links or codes in public Git, chat, logs or screenshots; do not rename existing resources for cosmetic alignment.

## Provider projects and account boundaries

Production target: one Composio **Platform** project `backend`. Retire previous `auth`/`database` routes only after dependencies and replacement are verified. Consolidation changes neither run/data ownership, roles nor canonical catalog.

| Core integration | Exact Auth Config label in `backend` | Routing and migration status |
|---|---|---|
| Workflow email code | `gmail_code` | Fixed Gmail sender; separate from Drive membership. Updated routing; verify full inbox-code login. |
| Workflow membership | `google_users` | Private roster: email eligibility + separate Console keys. Updated routing; verify roster and event subscription. |
| Central Drive storage | `google_db` | Storage-only (`drive_db` role), never authentication roster. One separately verified account; verify lineage cutover, preserve receipts. |
| Service uptime | `uptimerobot_analytics` | Intended read-only monitor; verify exact-account routing independently of login. |
| Hosting/operations | `cloudflare_host` | Management only; native scoped metadata path stays independent. |
| Repository source | `github_source` | Source integration; native exact-revision publisher/reader unchanged without verified migration. |
| Pointer operations | `neon_db` | Management, not SQL runtime; private pointer writer and D1 authority independent. |

Other observed Auth Config labels (inventory, not enabled capabilities):

| Category | Exact Auth Config labels |
|---|---|
| Database management | `cloudflare_db` |
| Source and output | `gitlab_output` |
| Messaging | `discord_user`, `discord_bot_token` |
| Analytics and diagnostics | `google_analytics`, `sentry_webtest` |
| Models | `hugging_face_models` |
| Social | Existing singular `youtube_user`, `instagram_user`, `tiktok_user`; intended plural labels in [Upload setup](social-upload.md#accounts). Facebook requires an independent config. |

A listed Config may lack active connections or hold disconnected records. Labels do not prove auth type/scope/readiness/authority. Preserve separately authorized integrations; explicitly test and wire optional capabilities. No payment/publishing authorization implied. BigQuery deferred.

Distinct private references: generated Platform project `pr_…`, project API key, provider user ID, Auth Config `ac_…`, connected-account `ca_…`, provider account/owner permission ID. Project names, toolkit slugs (`googledrive`/`gmail`), registered identities and display names are not substitutes. Routing user ≠ Pidailey identity/role; For You never grants production membership/storage.

Separate least-privilege purpose keys; no common full-access/org-wide key. [Scoped key permissions](https://docs.composio.dev/reference/authenticating-to-composio/project-api-key-permissions) restrict endpoints, [not specific tools/accounts](https://docs.composio.dev/docs/governance/action-permissions). Pin intended connection or authoritative Config roster, provider identity and fixed allowlist per operation. Shared project ≠ shared trust; purpose keys alone cannot recreate former project isolation. Never weaken identity checks/bootstrap/rebind to accommodate a replacement.

Cloudflare `workflow`/`console`: separate sessions/D1 authorization. Neon index secondary; `neon_db` does not supply actual private SQL connection. [Migration](console-sync.md#owner-setup-private-backend-only) · [Storage](server-drive.md).

## Binding names (values private)

Keep exact binding names; replace only privately verified values in authorized secret stores/service bindings, never source/browser config. Never select by label. Project migration does not rotate app auth/session secrets or replace SQL, D1 or GitHub bindings.

| Operation | Exact bindings |
|---|---|
| Workflow Gmail code | `WORKFLOW_COMPOSIO_API_KEY`, `WORKFLOW_COMPOSIO_USER_ID`, `WORKFLOW_GMAIL_CONNECTION_ID`, `WORKFLOW_AUTH_SECRET`; `WORKFLOW_EMAIL_AUTH_ENABLED` is a separate gate. `gmail_code` key: required Tool execution (Legacy) write only. |
| Workflow membership | `WORKFLOW_DRIVE_COMPOSIO_API_KEY`, `WORKFLOW_DRIVE_COMPOSIO_USER_ID`, `WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID`; exact verified `google_users` roster; runtime Connected accounts read + Tool execution (Legacy) write. Separate webhook authorization. |
| Server Drive identity (lineage cutover pending) | `SERVER_DRIVE_COMPOSIO_API_KEY`, `SERVER_DRIVE_COMPOSIO_PROJECT_ID`, `SERVER_DRIVE_COMPOSIO_USER_ID`, `SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID`, `SERVER_DRIVE_COMPOSIO_CONNECTION_ID`, `SERVER_DRIVE_OWNER_PERMISSION_ID`. |
| Central Drive continuity | `SERVER_DRIVE_IDENTITY_LINEAGE`, `WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID`, `WORKFLOW_COMPOSIO_PROJECT_ID`; Pin old/new private routes, physical namespace + completed bootstrap journal. See [lineage procedure](server-drive.md). |
| UptimeRobot (optional until verified) | `UPTIMEROBOT_COMPOSIO_API_KEY`, `UPTIMEROBOT_COMPOSIO_USER_ID`, `UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID`, `UPTIMEROBOT_COMPOSIO_CONNECTION_ID`. No generic legacy scanner. |
| Server Drive private staging | `SERVER_DRIVE_COMPOSIO_STAGING_HOST`; Pinned exact `temp.<32hex>.r2.cloudflarestorage.com` for verified Composio Files R2 response; never arbitrary host/URL. |
| Server Drive bootstrap (operator-only) | `SERVER_DRIVE_BOOTSTRAP_OPERATOR_TOKEN`, `SERVER_DRIVE_BOOTSTRAP_EXPIRES_AT`; one-use private named RPC, never public HTTP. |
| Server Drive folders (preserve verified IDs) | `SERVER_DRIVE_ROOT_ID`, `SERVER_DRIVE_RUN_ROOT_ID`, `SERVER_DRIVE_USER_ASSETS_ROOT_ID`, `SERVER_DRIVE_TEMP_ROOT_ID`. |
| Neon external index (separate SQL runtime) | `NEON_POINTER_DATABASE_URL`, `NEON_POINTER_EXPECTED_HOST`, `NEON_POINTER_DB_NAME`, `NEON_POINTER_DB_ROLE`; one private Portal credential, non-owner writer role `pidailey_pointer_writer`. |
| D1 / private services | Console `DB`, Portal `WORKFLOW_DB`, orchestration `ORCHESTRATION_DB`; `WORKFLOW_DRIVE_PROVIDER` and `CONSOLE_SHARED` are distinct scoped service bindings. |

Independent storage gates: `SERVER_DRIVE_STORAGE_ENABLED`, `SERVER_DRIVE_PROFILE_STORAGE_ENABLED`, `SERVER_DRIVE_BOOTSTRAP_ENABLED`, `SERVER_DRIVE_RESUMABLE_PRIVATE_ENABLED`, `SERVER_ARTIFACT_RESOLVER_ENABLED`, `CENTRAL_ARTIFACT_MODE`, `CENTRAL_NATIVE_UPLOAD_MODE`, `CENTRAL_RELAY_UPLOAD_MODE`, `SERVER_DRIVE_RELAY_PRIVATE_ENABLED`, `NEON_POINTERS_ENABLED`. [Activation conditions](server-drive.md), not labels. Flags do not prove transfer, link permission or index writes. Central-storage key: used endpoints only (Connected accounts read, Tool execution (Legacy) + Proxy execute (Legacy) write), fixed account/owner/folder validation. Replacement project/key does not establish mapping/receipt portability.

## Runs, folders and file references

- Catalog slugs are exact domain IDs: display E-commerce, ID `e-commerce`, feature `shopify`. Agents: `ChatGPT`, `Gemini`, `Claude`, `Muse`; labels don't prove assignment.
- New IDs concise lowercase hyphenated, non-sensitive. Generic `[a-z0-9][a-z0-9-]{0,63}`; native Video `[A-Za-z0-9][A-Za-z0-9_-]{0,99}`, reserve `draft-`. No historical remapping/renaming; creation instance + verified creator distinguish reuse. Controller rejects reserved object keys.
- Legacy Drive: exact verified creator `subhajit-workflow/<run-id>/`; `subhajit-workflow/auth.subhajitkey` is separate owner-private Console authentication, never transfer/Workflow email sign-in.
- Central namespace: `pidailey-server/run/<pipeline>--<run>--<creation_instance>/` (children `thumbnails/`, `captions/`, `packages/`, `videos/`, `temporary/`, `run-details.json`); `pidailey-server/user_assets/` (opaque 22-character account ID, immutable `profile-<revision>-<SHA256>.json` or `avatar-<revision>-<SHA256>.<ext>`), `pidailey-server/temporary/`. Labels never change verification contracts. Provider IDs + creation instance + scoped receipts authoritative; central never falls back to legacy folder. Private roots/user assets owner-only, temporary files no public links. Only independently verified intended output + explicit owner approval permits non-discoverable viewer link; no blanket sharing/guessed links.
- Canonical native registry: `runs/<run>/state.json` and `artifacts.json`; generic paths per [controller](pipelines.md#agent-work). Private media outside Git; retain verified SHA-256, size, current revision and public-safe opaque artifact refs, no raw private links.
- Staged Neon `pidailey_private.storage_pointers`: opaque scope hashes, monotonic generation, tombstones, provider object IDs. D1 owns authorization/ownership/durable journals. No names/emails, credentials, raw links or bytes in index. Labels/stale pointers never authorize provider operations.
