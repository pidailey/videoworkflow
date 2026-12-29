# Pidailey Studio console source

Authenticated Worker source and legacy static regression fixtures. Never commit deployment IDs, generated artifacts, account selectors, credentials, owner keys, private logs/provider payloads or user data.


The lock screen follows the authenticated dashboard’s compact visual style, while actual navigation and authenticated workspace arrival use directional slides. The framework views share the authenticated shell. Technical monitoring is limited to Admin/Owner, and role assignment to the linked verified Owner. Generic workflow panels follow the native Video dashboard’s compact run summaries, responsive stage and assignment rows, and consistent controls. The selected domain has seven domain-specific submenu entries, retained when no run exists. See [navigation and exact functions](../docs/pipelines.md#framework-navigation). Creator badges use a confirmed private creation receipt and the latest authorized Workflow profile, including validated static JPEG/PNG/WebP avatars up to 1 MiB (2048×2048), including Portal HEIC/HEIF converted locally to JPEG before upload; an unlinked or historical creator remains unknown. Visible badges refresh at most every 60 seconds, with bounded verification of 12 canonical candidates per list response; unverified entries are not attributed. Changed source head or failed verification clears stale badges until explicit refresh. The public Git state contains no profile identity. Verify additive Workflow 0010/0011/0013/0014 and Console 0018–0021 migrations before activating the key/ownership/enrollment-aware Workers; see the [staged retirement boundary](../portal/README.md#deployment-prerequisites-private). After irreversible legacy retirement, use only a compatible current-account release.
Production page visits use the same GoatCounter property as House. The first-party browser-only count uses fixed `/console` and static title, no current URL/referrer, account data, cookies or identifiers. DNT/GPC, automation, frames and non-production hosts are excluded; no third-party script runs in sign-in or dashboard pages. See [pixel protocol](https://www.goatcounter.com/help/pixel).

## Task-local starting points

- [Access and delegated actions](ACCESS.md) · [API Monitor and observed usage](MONITOR.md) · [Discord setup and delivery](NOTIFICATIONS.md). The detailed operational policies live in these focused guides; this page covers source, setup and deployment.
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

User is the default platform role; Admin has technical tools and monitoring, and only the verified linked Owner grants or removes Admin. Native run grants/ownership remain separate. See the [authorization matrix and API](ACCESS.md#platform-roles-and-workflow-grants).

### Fresh confirmation for delegated Full

[Current procedure](ACCESS.md#fresh-confirmation-for-delegated-full).

### Trusted coordinator cutover for delegated requests

[Current procedure](ACCESS.md#trusted-coordinator-cutover-for-delegated-requests).

## API Monitor

[Current procedure](MONITOR.md#api-monitor).

## Optional Composio dashboard observation

[Current procedure](MONITOR.md#optional-composio-dashboard-observation).

### Confirmed Drive key lifecycle

[Current procedure](ACCESS.md#confirmed-drive-key-lifecycle).

### Device/session information

[Current procedure](ACCESS.md#devicesession-information).

## Discord notification setup (disabled by default)

[Current procedure](NOTIFICATIONS.md#discord-notification-setup-disabled-by-default).

### Canonical manual handoff setup

[Current procedure](ACCESS.md#canonical-manual-handoff-setup).
