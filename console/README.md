# Pidailey Studio console source

Authenticated Worker source and legacy static regression fixtures. Never commit deployment IDs, generated artifacts, account selectors, credentials, owner keys, private logs/provider payloads or user data.


The lock screen follows the authenticated dashboard’s compact visual style, while actual navigation and authenticated workspace arrival use directional slides. The framework views share the authenticated shell and global API Monitor, Resources and Users. Generic workflow panels follow the native Video dashboard’s compact run summaries, responsive stage and assignment rows, and consistent controls. The selected domain has seven domain-specific submenu entries, retained when no run exists. See [navigation and exact functions](../docs/pipelines.md#framework-navigation). Creator badges use a confirmed private creation receipt and the latest authorized Workflow profile, including validated static JPEG/PNG/WebP avatars up to 1 MiB (2048×2048), including Portal HEIC/HEIF converted locally to JPEG before upload; an unlinked or historical creator remains unknown. Visible badges refresh at most every 60 seconds, with bounded verification of 12 canonical candidates per list response; unverified entries are not attributed. Changed source head or failed verification clears stale badges until explicit refresh. The public Git state contains no profile identity. Verify additive Workflow 0010/0011/0013/0014 and Console 0018–0021 migrations before activating the key/ownership/enrollment-aware Workers; see the [staged retirement boundary](../portal/README.md#deployment-prerequisites-private). After irreversible legacy retirement, use only a compatible current-account release.
Production page visits use the same GoatCounter property as House. The first-party browser-only count uses fixed `/console` and static title, no current URL/referrer, account data, cookies or identifiers. DNT/GPC, automation, frames and non-production hosts are excluded; no third-party script runs in sign-in or dashboard pages. See [pixel protocol](https://www.goatcounter.com/help/pixel).

## Task-local starting points
Use the current Git blob hashes and open only the files for the requested change.
- Canonical Console, legacy redirect and retired Pages fixtures: [pages-alias/README.md](pages-alias/README.md).
- Sign-in, Drive key picker, session or API access: `worker/index.js`, `scripts/test-access.mjs` and `scripts/test-ui.mjs`; `scripts/build-pages.mjs` for the static lock page.
- Authenticated Console browser behavior: `worker/studio-client.js`; layout and style: `worker/studio-page.js` and `worker/studio-style.js`; static brand assets: `worker/studio-assets.js` (do not read huge asset literals for ordinary UI tasks). Use `worker/studio.js` only for its server routes, workspace data projection and push/MCP logic, with relevant `scripts/test-app.mjs` / `scripts/test-ui.mjs`. For Modules navigation or external launch, also inspect `scripts/build-pages.mjs` and the launch section in [sync/access docs](../docs/console-sync.md). The fixed game link is https://pidailey.github.io/house/. Console uses a separate origin; historical GitHub browser credentials may remain on devices; the restored redirect does not inspect or revoke them. Preserve the fixed link, no opener/referrer or credential parameters. See the linked docs.
- Account enrollment/provisioning: exact dedicated Drive roster and private Worker service binding; see [sync/access docs](../docs/console-sync.md#onboarding-key-replacement-and-owner-plans). Legacy Console setup/rotation: `scripts/drive_onboarding.py` or `scripts/drive_rotation.py`, matching Python tests. The canonical managed filename is `auth.subhajitkey`; .txt remains rejected.
- Native sync, reliability or mail: `worker/native-sync.js`, relevant `scripts/test-native-sync.mjs` / `scripts/test-reliability.mjs`, or `scripts/project_mail*.py` and its tests. Use [email docs](../docs/email-notifications.md) only for mail changes.
- Read run data only if required to reproduce the specific console issue; never claim or alter a production step during maintenance.

## Local verification
Use Node 22.15+ (Node 24 recommended) and Python 3.12+:
```sh
npm test
python -m unittest discover -s scripts -p 'test_*.py'
```
The test suite uses synthetic SQLite and provider fixtures, not real accounts.
`npm test` already generates the static regression assets in `pages/`;
run `node --import ./scripts/test-workers-runtime.mjs scripts/build-pages.mjs` separately only to regenerate those fixtures.
The generator uses the non-routable `https://studio.example.invalid` origin
and refuses a different `PIDAILEY_BACKEND_ORIGIN` before writing any assets.
The generated full static frontend is for legacy compatibility tests only,
not a production deployment or a recovery entrypoint.
The primary public entry is https://console.pidailey.workers.dev/ via the existing
Worker renamed in place to `console`. Preserve its existing D1 database and
secrets; the database name is not renamed. The former Pages projects are
retired from this deployment. Do not publish the generated static interface
over the restored GitHub root redirect. The public root now serves only a
fixed static redirect and fallback link, without scripts or credential
handling. The canonical Worker retains the narrow legacy bearer lock request
as compatibility; its UI and private APIs use the existing secure host-only
cookie and same-origin requests. See the linked redirect README.

## Owner style library

Video review embeds the shared [style editor](worker/style-library.js). Private save and load use the current profile’s revision-checked planner draft, including review notes. The library is available even without a run. Save a version before changing tabs. The hosted preview catalog comes from the repository at build time. Load a [fresh catalog](../codevideo/presets/README.md#style-library) for new studies or a private report for measured comparisons. Exports carry only controls. The run controller validates them against live files. Preparing a reference request contacts no provider and starts no run.

## Deployment

Worker module uploads must include the complete `worker/*.js` dependency graph and the exact repository style catalog at `codevideo/presets/index.json`. The four split `studio-*.js` modules are server-side static imports; their contents are emitted through the existing authenticated/public routes without additional browser fetches. For direct module upload, run `node scripts/package-worker.mjs <new-output-directory>` from this directory. It generates a flat upload package with a single ES module derived from the exact catalog, rewrites only that import in the upload copy, and prints the module list. Upload all listed modules as `application/javascript+module` with `main_module: index.js`. The script never deploys or rewrites source.
Copy `wrangler.example.toml` to an untracked local configuration. Configure
the actual database, allowed origin and provider-account selectors privately;
never embed a real selector in source. Apply migrations in order only to the
intended database; for an existing deployment apply verified new migrations
only, not historical migrations. Preserve existing owner, webhook and push
credentials, and bind all required scoped provider secrets through the host.
Direct Cloudflare metadata reads are optional and must be constrained to
the configured account. Check authenticated API and provider health before
claiming a source is available. See [sync and access documentation](../docs/console-sync.md).

Dedicated Workflow Drive enrollment retains its existing reconciliation before webhook readiness. Once established, verified activation events and bounded event retries replace the enrollment sweep even if the webhook is temporarily unavailable. Membership checks remain separate; see [sync and access documentation](../docs/console-sync.md). Legacy Console Drive accounts retain the authorized reconciliation coordinator. It runs `scripts/drive_onboarding.py` within the Composio
workbench with a fresh private active account roster and verified D1 selectors.
Key replacement is owner-confirmed for an explicit profile. The coordinator
runs `scripts/drive_rotation.py` inside the same workbench to process pending
requests: it verifies ownership and exact file identity, replaces the original
private key file, updates the one-way verifier only after file integrity
verification, and revokes prior sessions. Intermediate recovery journals store
only hashes, never raw keys. Do not retrieve or display key material.

The Console never auto-publishes or confers native approval. Private drafts save proposals for review. For a pending shared run, an explicit verified Full-account Commit publishes staged pending manual handoffs atomically at the exact reviewed revision using the dedicated trusted publisher. A role alone does not authorize a write; automatic provider execution still requires its separate capability verification.
Provider-dependent operations require already configured authorized sources.
The free-tier reference and observed quota counters are not a billing plan
verification. Unapproved costs must not be incurred.

The private provider registry uses a workspace metadata record named
`provider_registry`, schema 1, with an observation timestamp and an allowlisted
list of toolkit connection statuses and private-account counts. It is
projected and validated only through owner reliability routes. Never store
emails, selectors, OAuth tokens, or provider data in that record. A connected
toolkit is not proof of live API health, remaining quota or provider cost.

## Console access policy

Console master-key/Drive authentication is unchanged; Workflow uses the verified registered Drive email and inbox code with separate [portal session policy](../portal/README.md). Workflow uses the selected dedicated Drive Auth Config and the current authoritative grants; shared visual styling does not share sessions or broaden permissions. An explicit planner choice is private draft metadata only, not a native assignment or production approval; [receipt policy](../orchestrator/NATIVE_ASSIGNMENT.md).

There are exactly three viewer-facing roles. The existing master-key
credential is an internal authenticated principal with implicit Full access,
not a separate role. Registered Drive accounts keep their explicit grants.
Legacy Console roles remain their explicit grants; do not infer a changed roster or migrate them from unrelated connectors. An intentional verified private connection in the exact dedicated Auth Config starts automatic Workflow setup. New accounts default Full after successful verified email and inbox-code authentication; only the sole verified Workflow owner with current Full access may change, revoke or restore account access. Existing owner restrictions/revocations persist. Full alone and credentials unlinked to that owner do not authorize account administration.

- **Full**: all Console sections and authorized controls, including selected
  cross-profile workflow/inventory, technical accounts and key lifecycle,
  provider refresh, recovery, checkpoint export, notifications and session
  management. Current Drive role grants remain explicit; no retired credential or signup grant migration. Workflow setup is automatic for verified dedicated connections. Role management, revocation and restoration are sole-owner-only, not general Full controls. The separate human-only create/delete controls require a linked Full Drive identity, and Delete requires the exact verified creator ID. Master access or another creator's Full role alone is insufficient. Existing workflow revision, provider quota, review and
  confirmation gates still apply; no service/MCP or raw credentials.
- **Read-only**: all safe section views, existing workflow summary and own
  Drive inventory. No mutation or refresh. Numeric provider/Drive storage
  observations are available with aliases; private account emails and
  other users' session/device/location details are Full-only. Own saved
  planner draft may be read, not changed; private checkpoint export is Full.
- **None**: existing Workflow section view and own Drive inventory only.
  No Monitoring or Settings, no workflow mutation. Do not infer run
  access from mirrored Drive folders.

| Canonical browser route | Full | Read-only | None |
| --- | --- | --- | --- |
| GET /api/dashboard | All selected profiles | Own inventory + existing workflow | Own inventory + existing workflow |
| GET /api/cloudflare-stats, /api/native-sync, /api/reliability | Yes | Safe numeric/aggregate only | No |
| GET /api/monitor-permissions, /api/drive-key/rotations, /api/drive-key/lifecycle | Yes | View only | No |
| GET /api/planner-drafts | Selected profile | Own profile only | No |
| GET /api/workflow-portal/users | Sole verified Workflow owner only; eligible/setup-pending and registered Workflow accounts | No | No |
| POST /api/workflow-portal/users | Sole verified Workflow owner only; audited role changes, revocation/restoration, exact revision and fresh confirmation | No | No |
| GET /api/run-lifecycle | Verified current creator/ownership and readback | Authorized read only | No |
| POST /api/run-lifecycle | Human confirmed create; exact linked Full creator for delete | No | No |
| GET /api/assignment-plan | Own verified account | Own verified account | No |
| POST /api/assignment-plan | Own private draft/plan only, confirmed | No | No |
| POST /api/manual-assignment | Atomic staged pending live handoffs/clears, exact source review/revision | No | No |
| GET /api/manual-assignment/readiness | Explicit authenticated credential metadata check; never proves write | No | No |
| POST /api/assignment-blueprint (explicit schema/route format) | Create/open own unassigned pre-run plan, `{confirmed:true}` | No | No |
| GET /api/discord/notifications | Full setup status | Safe status, no guild/channel IDs | No |
| GET /api/reliability/checkpoint | Yes | No | No |
| POST /api/request, /api/planner-drafts, /api/native-sync, /api/reliability/retry, /api/push/*, /api/discord/verify | Explicit Full controls | No | No |
| POST role/key/session changes, master recovery, Discord setup/config/delete | Full + fresh action-bound proof for delegated Drive Full | No | No |
| POST /api/service/*, /api/sync, /api/roster or unsigned hooks | Never browser-authorized | No | No |

Console roles require the exact active registered identity and current key generation, valid session, unique active email and authoritative roster fresh within 70 minutes. Workflow email sign-in separately verifies current dedicated Config membership and registered grant; the user does not supply a key. A newly discovered exact dedicated connection authorizes setup, not a signed-in session or unrestricted external actions. Full does not impersonate the master credential:
each request retains its actual actor. Downgrades, disconnection, identity
reassociation, expired sessions and key replacement invalidate stale actions.
Same-identity ordinary key rotation retains role; a new identity defaults
to None. Explicit signing in with one credential retires only this browser's
alternate valid session/cookie; ambiguous dual live cookies cannot authorize
a dashboard or action.

Migration `0011_monitor_permissions.sql` remains the role table; migration
`0015_console_roles.sql` adds action-bound challenges, queued actor/target
evidence and claim columns, signed Discord setup actor scope, transactional
master-session invalidation, and device-scoped push handling. No existing
role, credential or provider binding is changed by the migration. Legacy
canonical master push subscriptions without a session association are paused
without deleting their rows/history. New Full opt-in is session-bound;
only the exact inactive prior endpoint and matching subscription keys can
rebind after explicit opt-in, with its undelivered old queue retired. Private
Site subscription actors remain unchanged. Migration `0016_sync_inbox_recent.sql` adds only a descending updated-time index for bounded recent inbox queries; existing data is unchanged.

### Fresh confirmation for delegated Full

Critical mutations require a second, fresh own registered Drive-key proof.
Use same-origin POST `/api/security/step-up/challenge` with
`{action,payloadHash}`, where the action is the exact allowlisted route and
payloadHash is SHA-256 of the final JSON request text. The two-minute
challenge and salt are returned once; derive proof locally using the
algorithm designated by that exact key generation. Existing PBKDF2 proof verifiers remain unchanged; the explicit high-entropy token proof scheme applies only to newly generated marked keys. Send the unchanged confirmed JSON
body to the selected action with `X-Console-Step-Up` and
`X-Console-Step-Up-Proof`. Only challenge hash, action/body digest, exact
actor role/key generation and expiry are retained; raw keys/proofs are
never stored, logged or echoed. Challenge and proof attempts have separate
bounded rate buckets. Missing, consumed, changed, expired or invalid proof
fails closed. Privileged write SQL separately checks the current live actor.

The master credential's existing rotate route still requires current
master proof; delegated Full can use `POST /api/security/recover-owner` with
`{confirmed:true,newProof,newSalt}` and the above fresh own key confirmation.
The new key is generated locally. The current master verifier revision
must still match the challenge, and the replacement compare-and-swap
atomically revokes prior master sessions; no master session or old key is
returned. Master recovery does not revoke other Drive sessions or modify
their keys. Selected or bulk session revocation is explicitly confirmed;
a delegated actor can revoke master sessions without obtaining its credential.

### Trusted coordinator cutover for delegated requests

Before enabling this release, install migration 0015 and update the existing
private coordinator (no new provider or schedule). The browser never receives
actor session hashes, target emails, internal claim IDs or key generations.
For discovery select the safe pending request fields plus
`actor_session IS NOT NULL AS delegated` and `actor_run_head`, retaining
legacy root rows and requiring `delegatedRequestGuard` from
`worker/console-roles.js`. Legacy private Site request status/resolve does
not expose delegated rows. The coordinator must:

1. Verify the exact existing approved request and target GitHub revision.
   Delegated run-specific requests pin exact observed GitHub HEAD, active
   run generation, revision and selected target identity/key generation.
   A fresh remote GitHub HEAD must equal the pin before applying; even
   unrelated HEAD drift requires a newly confirmed request. Account-only
   refresh has no run/HEAD pin.
2. Atomically claim a delegated pending request using
   `DELEGATED_CLAIM_SQL` with bindings
   `[claimId,id,profile,run,revision,kind,value,created,actor_run_head||'']`.
   Generate a random opaque claim ID; the claim expires after five minutes.
   No fallback to an unguarded update or legacy path.
3. Immediately before actual external apply, run `DELEGATED_PREAPPLY_SQL`
   with `[id,claimId]`, compare exact returned request and remote current
   HEAD/revision, and stop if missing/changed. The pre-apply check is the
   authority boundary; external GitHub mutation cannot be atomic with D1.
   A role change after dispatch cannot retract the in-flight operation.
4. On definitive result only, run `DELEGATED_RESOLVE_SQL` with
   `[status,result,id,claimId]` (terminal status only: applied, reviewed,
   blocked, cancelled; bounded sanitized result). Failure or ambiguity
   is blocked for explicit reconciliation, never blindly retried.
   Expired applying claims are automatically marked blocked, not pending.
   Existing owner-root pending requests retain their established flow.
   Role/session changes cancel stale pending delegated requests, and the
   existing cron checks bounded expired/changed requests.

The prior workflow approval gates, provider cooldown and quota guard remain.
No new external permission, cost, approval bypass or provider call is implied.

For an explicitly authorized initial deployment, an existing trusted D1
operator may seed only individually verified active registered identities.
No auto-grant or hardcoded identity is included in the migration. Bind the
observation timestamp, exact profile ID, normalized email, verified current
key-generation timestamp, and the same fresh-roster lower/upper time bounds:

```sql
INSERT INTO monitor_permissions(profile,email,mode,updated)
SELECT p.id,k.email,'full',?
FROM drive_profiles p
JOIN drive_access_keys k ON k.profile=p.id AND k.email=lower(p.email)
WHERE p.active=1 AND p.id=? AND k.email=? AND k.created=?
 AND EXISTS(SELECT 1 FROM workspace WHERE id='drive_roster'
   AND julianday(updated) BETWEEN julianday(?) AND julianday(?))
ON CONFLICT(profile) DO NOTHING;
```

Verify each intended grant and no other account. Do not overwrite later owner
role choices or infer grants from a connection list. No provider key, webhook
permission, or public CORS grant is created.

## API Monitor

The global authenticated monitor groups saved Composio usage and billing separately from observed Cloudflare, GitHub, vidIQ and Drive metrics. Refresh reads saved observations; it does not poll external providers or imply real-time metering. Unknown observations remain unavailable, and stale values are labeled. Resource Monitor retains detailed infrastructure metrics. Discord notification controls retain their existing permissions. The bottom **APIs / Providers** directory groups fixed dashboard links by category (including dedicated Database for Neon and Infrastructure for Cloudflare/Oracle Cloud); Neon and Oracle Cloud dashboard links do not enable integration or metering, and a tile is not proof of an active connection, quota or newly enabled integration. No external icon request is made at runtime ([icon sources](../LICENSES.md#api-provider-directory-icons)). Disabled experimental AI gateway preference controls are no longer shown; their backend boundary is unchanged ([optional gateway](../docs/ai-gateway.md)).

## Optional Composio dashboard observation

The existing authenticated, monitor-authorized `GET /api/cloudflare-stats` response has an additive
`composioUsage` field, either null (no valid observation) or a strict aggregate
projection from the independent `workspace` row `composio_usage`. It does not
modify `cloudflare_stats`, use the monitor as a provider polling endpoint, or
grant API/billing credentials. Only an existing authorized D1 coordinator may
store a verified dashboard read. There is no browser write route. This is an
observation of the dashboard, not live API usage telemetry; unknown amounts or
periods remain null. Platform figures have a different scope from For You.

The stored payload is JSON schema 2, at most 16,384 characters, with
`source: "dashboard_observation"`, canonical UTC ISO `observedAt` (including
seconds, optional milliseconds), and an `accounts` array of 1–20 independently
verified account observations. The root timestamp must equal the newest account
observation, not the current read time. Each account has a stable deliberately
assigned opaque ID (`account-1` through `account-20`, unique) and its own exact
`observedAt`; the ID is not a provider selector, email or connection ID. Never
invent an account or infer that a connection represents a separate billed account.
Each account includes only the verified aggregate fields `toolCallsTotal`,
`toolCallsPeriod`, `walletBalanceUsdCents`, `chargedLast30DaysUsdCents`, and
optional `platform` (verified Hobby plan, `monthlyToolCallLimit`,
`last7DaysToolCalls`). Counts and USD cent amounts must be nonnegative safe
integers up to 1 trillion; zero is valid, null is unknown. The tool-call period
is null or one of `dashboard_total_period_unspecified`,
`current_billing_period`, `lifetime`, `last_30_days`, `last_7_days` only when
supported by the observation. Do not infer a period or remaining quota. The
response always sets each account's `quotaRemaining: null` and marks account
observations older than 24 hours stale; it has no fabricated aggregate totals
or combined For You/Platform figures. The overall stale flag means at least one
account observation is stale. Invalid/duplicate account IDs, timestamps or
future observations (beyond 5 seconds clock tolerance) reject the snapshot.

Only if separately verified in the dashboard, an account may carry
`providerBreakdown`, `toolBreakdown` or `connectionBreakdown`, each a list of 1–20 distinct rows.
Provider rows use known toolkit slugs `provider`, `toolCalls` and verified
`period` (same enum or null); tool rows also include official uppercase
provider-prefixed `tool` slug, up to 80 characters. Connection rows instead
include a deliberately assigned nonpersonal `connectionAlias` from
`connection-1` through `connection-20`, unique within the provider. It is not a
connector ID or an email. Never infer per-connection usage from the connection
registry; no attribution is available without a verified breakdown. The projection accepts only
the fixed known toolkit allowlist. Do not use these fields for free-form
names, account IDs, arbitrary endpoint/command strings or provider metadata.
An absent or invalid breakdown is null, not zero or an inferred split.
No names, account identifiers, credential data, raw provider responses or
arbitrary strings should be stored or returned.

Using the existing trusted D1 connector, bind the validated JSON payload and
its exact observedAt to the following parameterized SQL; only newer
observations replace the row. No schema migration is required.

```sql
INSERT INTO workspace(id,payload,updated)
VALUES('composio_usage',?,?)
ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated
WHERE julianday(excluded.updated)>julianday(workspace.updated);
```

Do not query or modify any other workspace row as part of this update. When
no authorized measurement source is available, retain the last verified
observation with its original timestamp or show unknown.


Project email templates and account-safe delivery journal are documented in
[Email notifications](../docs/email-notifications.md). The coordinator may send
only event kinds and recipients explicitly authorized by the owner, from the
verified configured Gmail account. No separate provider charge or automatic
connection is authorized.

### Confirmed Drive key lifecycle

The existing Console technical key lifecycle is separate from sole-owner Workflow account administration. In Users, an authorized verified Full actor may explicitly confirm
**Revoke Key** for one verified active Drive account. The canonical
cookie-authenticated technical API
atomically removes that exact registration and its sessions, records a durable
email-identity tombstone, and queues a private managed-key cleanup. No owner
key or unrelated account is changed. The existing Users maintenance refresh
reports saved lifecycle status; it does not contact Drive. The endpoint
`GET /api/drive-key/lifecycle` returns only account status and an opaque
revision. The Full technical actor submits a same-origin
`POST /api/drive-key/lifecycle` with exactly
`{profile,action:"revoke"|"generate",revision,confirmed:true}`.
Stale roster or revision, concurrent rotation, disconnection, lost session or
changed technical permission blocks a new request. Read-only can view status
but cannot submit either action. None cannot read status.

Migration `0012_drive_key_lifecycle.sql` is additive and does not revoke or
generate any current key. Apply the migration and install the updated
coordinator/onboarding source before enabling the owner UI (pause the
coordinator during the cutover). Under its existing exclusive sync lease,
after successful authoritative D1 roster reconciliation, fetch the exact
trusted `scripts/drive_onboarding.py` and `scripts/drive_key_lifecycle.py`
source. Load onboarding as a separate Python module named
`drive_onboarding` (for example, a ModuleType in sys.modules populated with
the verified source), then load lifecycle in a separate namespace. Call
`process_key_lifecycle(roster,invoke,cf_account,account_id,database_id)`
before ordinary onboarding and rotation, passing only the freshly verified
complete active PRIVATE Composio Google Drive roster with
`active:true,private:true` and the existing exact-account sanitized invoker.
The executor checks the current D1 roster/identity/job again before provider
writes and registration. It may use only
`GOOGLEDRIVE_TRASH_FILE` for the exact recorded owner-only
`auth.subhajitkey` file ID in the exact owner-only
`subhajit-workflow` root; never permanently delete or trash folders.
Verify metadata and permission identity before mutation, and read back
the trashed state. Never download key content or disclose key material.

The tombstone blocks automatic onboarding even after reconnect. After the
exact trash is verified, **Generate Key** explicitly queues a new unique
key in that account's verified private root. The generation journal stores
only verifier, MD5, size and generation; registration and job completion
are atomic, and old sessions remain invalid. The raw secret exists only
in memory until the private file-create request. Same still-active
identity retains its prior monitor role but cannot use it without a valid
registration/session; existing disconnection/reassociation triggers remove
the role. No access is silently granted. No mail is sent for key lifecycle
requests. Pending/error states mean the Console is still locked for that
account. Reconnection with a new private connection ID supports an explicit
retry of pending revoke; generate after verified revoke checks the same
email/root. If a generation is interrupted after journaling but before an
observable file appears, it stays pending rather than blindly create a
second file. The coordinator may verify a matching file on a later sync;
manual owner-authorized recovery is required if none can be verified.

### Device/session information

Migration `0013_session_info.sql` adds bounded metadata subordinate to existing
sessions. Successful explicit owner and Drive authentication records login time
and coarse browser/device/OS classification; later successful browser access
updates last-seen at most once per five minutes per session. Existing sessions
may have unknown login or device information until observed; no history is
invented. Approximate city/region/country, when provided by the authenticated
request's Cloudflare edge metadata, describe the network connection, not GPS.
No raw user-agent, IP, coordinates, credentials, token-derived hash or browser
fingerprint is stored or exposed. Session IDs shown are unrelated random
display aliases. Metadata collection is best-effort and cannot block a valid
login. The existing technical reliability response carries a bounded list of
active sessions, including the owner, with an exact current-session indicator;
None and unauthenticated users cannot read it. A verified Full actor may explicitly revoke master sessions; Drive Full requires fresh own-key confirmation. No master credential is disclosed. Metadata cascades away on session deletion and is
pruned daily at UTC midnight for expired or invalid registrations; no session
history is maintained.


## Discord notification setup (disabled by default)

The fixed Discord bot identity check is available to Full. The separate
notification feature requires reviewed deployment of a **signed** Discord
Interactions endpoint, the exact public application ID and Ed25519 public key,
the updated published privacy notice, and explicit server configuration of
`DISCORD_NOTIFICATION_POLICY_READY=true` and `DISCORD_INTERACTIONS_READY=true`.
The private bot Worker retains its secret and receives only bounded generic
notification categories across all 16 active workflows, plus a bounded event-time run summary only after a Full administrator opts in for that bound channel. Run notices never include reports, topics, credentials, emails or arbitrary text. Authentication success is independently opt-in; only separately enabled details may include verified sign-in email and coarse location.

The fixed public policy is served at
https://console.pidailey.workers.dev/discord-privacy.html (GET/HEAD only; no
credentials, application data or network calls). The signed public ingress is
https://discord-interactions.pidailey.workers.dev/interactions. Register those
exact URLs in the Discord Developer Portal and verify them before enabling
the policy/interaction readiness flags. Private Worker registration additionally
requires the matching configured application ID/public verification key and
`DISCORD_SETUP_REGISTRATION_READY=true`. Keep these flags disabled until
both Portal links and the private Worker configuration are verified.

With configuration ready, Full explicitly clicks **Register /setup command**.
Delegated Full reconfirms with their own registered key, the master credential
uses its existing Full session. The private RPC first verifies the bot's
current application ID and public verification key, reads that application's
global commands and accepts an exactly equivalent guild-only command or
creates the fixed command only if absent. No edit/delete/bulk overwrite route.
Avoid concurrent external command edits: Discord's create API is an upsert by
name, so an unexpected HTTP 200 or ambiguous create is terminal uncertain,
never blindly retried. A durable workspace status prevents duplicate calls;
provider-confirmed rate limits or read-only preflight failure may be retried
only after the recorded delay and another explicit click. Conflict, blocked
or uncertain results require manual review, not automatic retry or reset.
Setup codes are unavailable until registration is verified; registration
itself does not bind a channel or send a message.


Full may generate a one-time five-minute code, opt in to categories, enable/disable notices, queue a test or delete local notification data; delegated Full requires the existing fresh action-bound proof. Read only can check safe status without server/channel identifiers. Run `/setup code:<code>` in the intended ordinary guild text
channel as a server administrator/Manage Guild member. The signed interaction
binds that exact channel and leaves notifications disabled until separately
enabled. Setup codes are shown once, stored only as hashes and cannot be reused.
Never paste a bot token into the Console or chat. Command registration is
explicit, verified and separate from channel binding or opt-in. The Console
never creates a Discord application, its credentials, the public ingress,
or a new notification schedule.

Deployment checkpoint (2026-12-26): the public privacy notice and signed
ingress were verified, and the fixed `/setup` command was registered. Channel
setup was deferred by the owner; registration does not enable notices.

Detailed native run notices are rendered as Discord cards with run ID, format, revision,
progress, completed step and actual canonical assigned agent, next assignment,
and approval/blocker status. Historical native runs without a verified creator receipt show Creator not recorded rather than guessing; notices do not infer ownership from a Git author or folder. See [creator lifecycle](../docs/pipelines.md#owner-run-lifecycle).
For new Video v8, format and graph size distinguish topic (six locks) and
reference (four locks); Clip v9 is the two-lock AutoClip workflow. Forward
event titles and opt-in Discord details use exact route stage labels and
reject unsupported formats/graphs and mismatched agent details; existing stored schema-1
event histories are unchanged. Generic workflow details use verified catalog labels, numbered steps, revision/progress and permitted agents, never the run name or raw inputs; custom stages use ordinal labels. No historical entries are regenerated or replayed.
Enable details only in a trusted channel. The card uses Discord’s native text-only Containers; no external media or
links are required. The existing generic setting remains available; rebinding
clears details consent. Event-time details are cleared on terminal delivery.
Notifications use verified workflow event IDs and the existing reconciliation lease. The optional `authentication_success` category uses a random opaque receipt, not a session identifier; only a newly successful explicit Workflow website, Python SDK or Console authentication qualifies. Failed, replayed or restored sessions, refreshes, rotations and ordinary access produce no notices. Authentication notices carry no run details, credentials, code, IP address or exact coordinates. Without details they are anonymous. Opted-in details may include the verified sign-in email and approximate city/country from trusted Cloudflare edge request metadata, if available; never raw input or a guessed master-account address. No tracking or fallback lookup. Email/location remain only in the short-lived delivery receipt and pending/in-progress outbox, then clear on delivery, cancellation or expiry. Only future selected events are queued; old category choices do not opt in to authentication automatically and no historical messages are backfilled. A test is explicitly confirmed and queued, not sent immediately.
The local journal distinguishes accepted, pending, uncertain, failed and
cancelled delivery; accepted is provider acceptance, not read receipt. Provider
rate limits are respected, ambiguous delivery is never automatically resent,
and stale generation jobs cannot move to a new channel. The existing daily
maintenance clears expired setup code hashes and prunes local delivery records
older than 30 days in bounded batches. The owner can explicitly delete stored
setup and journal records when no delivery is in flight. Local deletion does
not delete messages already accepted by Discord. No channel history or moderation.

Run `npm test` for the Node synthetic runtime/SQLite suite. Individual Worker
entrypoint tests use `node --import ./scripts/test-workers-runtime.mjs <test>`;
the runtime hook is test-only and is never part of the deployed Worker package.

Console Assignments supports durable canonical manual handoffs for verified live runs and separate Full-only pre-run draft creation (`POST /api/assignment-blueprint?format=current-short-v7|current-video-v8-topic|current-video-v8-reference|current-clip-v9`, exact `{confirmed:true}`). Full and Read only may GET their existing own exact schema/route `draft-current-...` via `/api/assignment-plan`; only Full can create or save confirmed revision-checked choices. All assignments start Unassigned. V7/V8/V9 accept only their actual designated pending role selections or explicit clearing. There is no automatic plan reuse across accounts, run creation, dispatch or native approval. Focused actual private Worker/gateway and UI tests passed for draft parity; existing live public entry and private-route denial were verified. Actual Full account read-only credential verification has passed; a live canonical write requires the owner-confirmed assignment action.

### Canonical manual handoff setup

The Console Worker alone holds the GitHub write credential `GITHUB_TOKEN` (fine-grained token restricted preferably to this repository, Contents read/write and Metadata read) and an independent 32-byte lowercase-hex secret `MANUAL_HANDOFF_AUTH_SECRET`. Neither is stored in Git, browser code, the Portal, logs or a response. Never reuse a webhook, snapshot, orchestration or provider key. The supported Portal private service binding forwards the already confirmed scoped action; Console independently rechecks the session. A live Full-account selection stages locally, with no write. Commit verifies repository identity, head, revision, native state and every staged choice; one atomic expected-head GitHub commit is read back before success. Identical persisted choices are no-ops. A stale or conflicting batch is rejected, not partially published. No recurring assignment poll, write or capability probe; ordinary visible workflow sync stays 30 seconds. Manual handoffs remain durable until manually changed; pending-only, not automatic claim or dispatch. Missing credential, changed source, permissions or unresolved publication fails closed. Readiness is a read-only metadata check, not write permission verification.
