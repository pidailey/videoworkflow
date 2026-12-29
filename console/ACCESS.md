# Console access and key operations

[Console source and setup](README.md). Read only the relevant operation.

## Console access policy

Console master-key/Drive authentication is unchanged; Workflow uses the verified registered Drive email and inbox code with separate [portal session policy](../portal/README.md). Workflow uses the selected dedicated Drive Auth Config and the current authoritative grants; shared visual styling does not share sessions or broaden permissions. An explicit planner choice is private draft metadata only, not a native assignment or production approval; [receipt policy](../orchestrator/NATIVE_ASSIGNMENT.md).

There are exactly three viewer-facing roles. The existing master-key
credential is an internal authenticated principal with implicit Full access,
not a separate role. Registered Drive accounts keep their explicit grants.
Legacy Console roles remain their explicit grants; do not infer a changed roster or migrate them from unrelated connectors. An intentional verified private connection in the exact dedicated Auth Config starts automatic Workflow setup. New accounts default Full after successful verified email and inbox-code authentication; only the sole verified Workflow owner with current Full access may change, revoke or restore account access. Existing owner restrictions/revocations persist. Full alone and credentials unlinked to that owner do not authorize account administration.

- **Full**: all Console sections and authorized controls, including selected
  cross-profile workflow/inventory, technical accounts and key lifecycle,
  provider refresh, recovery, checkpoint export, notifications and session
  management. Current Drive role grants remain explicit; no retired credential or signup grant migration. Workflow setup is automatic for verified dedicated connections. Role management, revocation and restoration are sole-owner-only, not general Full controls. The separate human-only create/delete controls require a linked Full Drive identity, and Delete requires the exact verified creator ID. Master access or another creator's Full role alone is insufficient. Central [run storage](../docs/server-drive.md) uses a separate dedicated provider; it does not confer lifecycle or account permissions. Existing workflow revision, provider quota, review and
  confirmation gates still apply; no service/MCP or raw credentials.
- **Read-only**: all safe section views, existing workflow summary and own
  Drive inventory. No mutation or refresh. Numeric provider/Drive storage
  observations are available with aliases; private account emails and
  other users' session/device/location details are Full-only. Own saved
  planner draft may be read, not changed; private checkpoint export is Full.
- **None**: existing Workflow section view and own Drive inventory only.
  No Monitoring or Settings, no workflow mutation. Do not infer run
  access from mirrored Drive folders.

The server revalidates the exact Full Drive actor before setting `actorAccessVerified` in its dashboard response. A stale legacy roster still blocks unverified legacy identities but must not hide Monitoring or Users from an independently verified managed Full account. The global roster timestamp remains unchanged and visible as stale.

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


### Canonical manual handoff setup

The Console Worker alone holds the GitHub write credential `GITHUB_TOKEN` (fine-grained token restricted preferably to this repository, Contents read/write and Metadata read) and an independent 32-byte lowercase-hex secret `MANUAL_HANDOFF_AUTH_SECRET`. Neither is stored in Git, browser code, the Portal, logs or a response. Never reuse a webhook, snapshot, orchestration or provider key. The supported Portal private service binding forwards the already confirmed scoped action; Console independently rechecks the session. A live Full-account selection stages locally, with no write. Commit verifies repository identity, head, revision, native state and every staged choice; one atomic expected-head GitHub commit is read back before success. Identical persisted choices are no-ops. A stale or conflicting batch is rejected, not partially published. No recurring assignment poll, write or capability probe; ordinary visible workflow sync stays 30 seconds. Manual handoffs remain durable until manually changed; pending-only, not automatic claim or dispatch. Missing credential, changed source, permissions or unresolved publication fails closed. Readiness is a read-only metadata check, not write permission verification.
