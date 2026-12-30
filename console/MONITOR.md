# Console API Monitor and saved provider observations

[Console source and setup](README.md). Read only the relevant operation.

## API Monitor

The global authenticated API Monitor presents twenty-one uniformly sized provider logo cards grouped by category. Select a card to disclose only its own saved measurements, supported monitoring capabilities, and controls. **Open dashboard** is a separate fixed provider link inside each card. Google Drive and Gmail have their own cards; Google Cloud APIs retains other Google sub-tool observations; there is no collapsed explanatory copy. The Console and Workflow use identical card and presentation modules. Automatic saved-monitor reads occur only when a provider disclosure intersects a visible viewport, with a bounded cadence, shared snapshot and cancellation on collapse, route or visibility loss. Explicit Refresh reads saved observations only, except for the separately authorized, visible UptimeRobot detail described below. This avoids idle dashboard requests, not essential background workflow/authentication/notification or protective quota checks. Unknown observations remain unavailable, and stale values remain labeled. Resource Monitor retains detailed infrastructure metrics and its separate explicit provider sync; Discord notification controls retain existing permissions. A provider card is not proof of an active connection or billable entitlement. Auth0, GitLab, Google Analytics, Hugging Face, Instagram, Sentry and TikTok have fixed dashboard links and connection-metadata capabilities; the Discord user account is distinct from bot delivery. Configured Auth Configs or reported account counts alone do not prove a connected account. Auth0 is identity-provider navigation only; no Auth0 authentication migration, management API polling, health, quota or billing observation is implied. Existing Workflow email-code authentication remains unchanged. Local icons need no external request ([icon sources](../LICENSES.md#api-provider-directory-icons)). Disabled experimental AI gateway controls remain retired; their backend boundary is unchanged ([optional gateway](../docs/ai-gateway.md)).

## UptimeRobot service availability

The existing owner-scoped private Composio account supplies read-only monitor observations for the three registered public service URLs: Console and Workflow `/healthz` (GET/HEAD edge reachability only), and House's public page. The health endpoints return no account data and do not call databases or providers. The 300-second external monitor cadence is independent of dashboard requests. The existing UptimeRobot card and Resource Monitor use `GET /api/uptime-monitor` only while the relevant view is visible and authorized; shared server cache and durable five-minute cooldown avoid duplicate reads across viewers. Console Full and Read-only retain existing monitor privileges; Workflow requires Full. A private named RPC rechecks the Portal session. Only the three service names, state, verified uptime, response time, incident state/timestamp and observed time are projected, never raw monitor IDs, credentials, personal fields or provider reasons. Missing, pending, stale or unavailable values are identified rather than inferred. No autonomous cron refresh, paid plan or new Worker is required. The external service's dashboard remains available through Open dashboard.

Configure these four **Console Worker** bindings together using the selected private Platform UptimeRobot Auth Config and its verified connected account:

- `UPTIMEROBOT_COMPOSIO_API_KEY` — private project-scoped execution key (Connected accounts: Read only; Tool execution (Legacy): Write only).
- `UPTIMEROBOT_COMPOSIO_USER_ID` — exact Composio runtime user ID.
- `UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID` — exact `ac_…` Auth Config ID.
- `UPTIMEROBOT_COMPOSIO_CONNECTION_ID` — exact `ca_…` connected-account ID, not its display name or legacy word ID.

The request verifies the complete private toolkit/config/user scope, unique pinned active account and enabled configuration before executing only `UPTIMEROBOT_GET_MONITORS`. Other connections cannot be selected automatically. There is no fallback to generic `COMPOSIO_API_KEY`, `COMPOSIO_USER_ID`, `CLOUDFLARE_CONNECTION_ID` or For You connections; do not configure those legacy bindings for UptimeRobot. In a consolidated project, they can enable an unrelated legacy all-Drive account scan. Leave the monitor unavailable until all four bindings and the intended monitor identities are verified. Existing health endpoints and other Cloudflare metadata monitors do not require these bindings.

The cache keeps its fixed bounded workspace record and lease. It includes only an opaque digest of the configured user/config/account, not the actual IDs or key. Old unscoped snapshots and observations from another configuration are unavailable, even during the existing five-minute cooldown. The selected account's last verified public metrics may be shown as stale during transient provider errors; provider-confirmed identity mismatch invalidates the matching cache. Values remain private in Cloudflare secret configuration, not Git, browser storage, documentation, or logs.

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

## Provider capability coverage

The existing monitor snapshot additionally returns a bounded
`providerCapabilities` schema 1 list. Every provider and Google/vidIQ
sub-tool has a fixed identifier, a numeric-observation status
(`observed`, `stale`, or `unavailable`), a fixed explanatory reason and
the original observation timestamp when available. Connection metadata
is separate, with its own timestamp and staleness; an authorized
Composio connection does not prove provider API health, quota, or usage.
Missing inputs remain unavailable and never become zero. Existing
provider measurements stay in their original typed projections.

The existing canonical Console owner and verified Full monitor scopes
may read the saved connector registry, and Console Full/Read-only
and Workflow verified Full scopes may read aggregate local project
Gmail/Discord delivery counts for the last 30 days. The single bounded
D1 supplement reads only counts/statuses: accepted means the provider
accepted the request, not inbox delivery, and neither journal is a
provider API call meter. No recipient, message, channel, event, or
connection identifier is returned. Only the canonical Console owner
receives aggregate saved YouTube views and observed video count, using
the recorded ingestion timestamp, not live API usage or quota; no
video identifier or title is selected or returned. Revocation and
role checks remain the existing pre-read and post-read guard.

Google per-project API quota telemetry needs an authorized project
monitoring source ([Google Workspace quota dashboard](https://developers.google.com/workspace/guides/quota-dashboard),
[YouTube Data API quotas](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits)).
A delegated content OAuth account does not establish that access.
Neon's staged SQL writer is not a management API credential;
[Neon consumption data](https://neon.com/docs/introduction/usage-calculations)
requires its own authorized project-management scope. OCI usage,
GoatCounter analytics reads likewise require authorized sources that are not established by a link
or pixel. PyPI's standard JSON API expressly does not return actual
download counts; its separate [usage dataset](https://docs.pypi.org/api/bigquery/)
is not activated here. Provider links do not create or authorize
connections, paid quota, or extra API traffic. A capability's
unavailability must not cause automatic external polling or retries.
