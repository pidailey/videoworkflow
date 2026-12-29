# Console access and key operations

[Console source and setup](README.md). Read only the relevant operation.

## Console access policy

Console master-key/Drive authentication is unchanged; Workflow uses the verified registered Drive email and inbox code with separate [portal session policy](../portal/README.md). Workflow uses the selected dedicated Drive Auth Config and the current authoritative grants; shared visual styling does not share sessions or broaden permissions. An explicit planner choice is private draft metadata only, not a native assignment or production approval; [receipt policy](../orchestrator/NATIVE_ASSIGNMENT.md).

### Platform roles and workflow grants

The API publishes **User**, **Admin** and **Owner** through the additive
`platform_role` and server-computed `capabilities` fields. Never authorize from
a label, cached client state, email input, a request body, or a prior session.

| Operation | Verified User | Admin | Verified Owner |
| --- | --- | --- | --- |
| Use own eligible workspace, jobs and files | Yes, within the account grant | Same | Same |
| Use native Video and assigned workflows | Existing grants, creator identity and production gates apply to **every** role | Same | Same |
| View API and resource monitors, tools and account-scoped model configuration | No | Yes | Yes |
| Change technical configuration | No | Allowed technical controls, fresh proof where required | Yes |
| Grant/revoke Admin, manage identities or recover the master credential | No | No | Yes, verified Owner only |

**Admin is opt-in.** A new or previously verified non-owner is User until the
sole verified linked Owner acts. Migration `0031_platform_admins.sql` starts
with no Admin grants and never promotes legacy Full/Read-only users. The
Owner is the live approved registered identity matching the private owner
binding with the effective full grant; the Console master credential provides
technical maintenance/recovery, not a linked Owner, role delegation, or run
ownership. No self-promotion, client privilege field or email-only bypass.

`GET /api/platform/admins[?after=<account_id>]` on either canonical host
returns a bounded Owner-only page with each account ID, email, platform role
and independent role revision. To explicitly grant or remove the Admin role,
POST `{account_id, role:"admin"|"user", expected_revision, confirmed:true}`
on that same host. Console mutations also require fresh action-bound key proof.
Each write checks revision and exact registration, records a durable audit, and
rechecks actor/target; a stale or unverifiable decision is rejected. Never
insert a role directly into D1 in place of this operation.

Older clients keep `role`/`access` wire values `full`, `read_only`, `none`.
These are **workflow grants, not platform roles**. The narrower current Console
and Portal grants apply; denied/pending/revoked membership cannot open a
workspace, and no grant makes someone the creator of another person's run.
Keep creator-only deletion, agent locks, approved artifacts, review and
publishing gates intact. An explicitly promoted Admin's older technical
interfaces still honor an existing read-only ceiling (e.g. numeric aliases
rather than private account addresses); no old technical route admits a User.

The server uses the active account, unique registration, current key generation,
stable root, session, verified Drive membership and current role. Requests
recheck before returning sensitive results. An integration with unavailable
authority cannot infer Admin or Owner. A profile disconnect or change does not
restore an old Admin assignment; same registered identity key rotation still
requires a new valid session. Requests, model settings, notifications and
recovery require their own action-specific authorization. No private credential
appears in the role API or role-change audit.

### Fresh confirmation for delegated Full

Here and in legacy technical procedures below, **delegated Full** is a
workflow grant ceiling on an independently authorized platform principal. It
is not a way to acquire an Admin role or Owner-only capability.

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
master proof; only the linked verified Owner can use `POST /api/security/recover-owner` with
`{confirmed:true,newProof,newSalt}` and the above fresh own key confirmation.
The new key is generated locally. The current master verifier revision
must still match the challenge, and the replacement compare-and-swap
atomically revokes prior master sessions; no master session or old key is
returned. Master recovery does not revoke other Drive sessions or modify
their keys. Selected or bulk session revocation is explicitly confirmed;
the authorized Owner can revoke master sessions without obtaining its credential.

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
3. For a delegated **technical refresh**, call the private named binding
   `WorkflowSharedRuns.preapplyPlatformRefresh(id,claimId)` immediately before
   dispatch. Its account and grant stamp (migration 0033) must match both
   live databases. Missing stamp or private binding means no dispatch. This
   is a read check, not approval to issue an external request. Historical
   run-specific approvals have a separate gate: run `DELEGATED_PREAPPLY_SQL`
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

Existing workflow access can be updated only through its established, verified
Owner workflow-access procedure. That separate decision never assigns Admin.
A new release must not seed or translate technical access from existing rows.

### Confirmed Drive key lifecycle

The existing Console technical key lifecycle is separate from sole-owner Workflow account administration. In Users, the verified linked Owner (or the existing master maintenance principal) may explicitly confirm
**Revoke Key** for one verified active Drive account. The canonical
cookie-authenticated technical API
atomically removes that exact registration and its sessions, records a durable
email-identity tombstone, and queues a private managed-key cleanup. No owner
key or unrelated account is changed. The existing Users maintenance refresh
reports saved lifecycle status; it does not contact Drive. The endpoint
`GET /api/drive-key/lifecycle` returns only account status and an opaque
revision. The authorized maintenance actor submits a same-origin
`POST /api/drive-key/lifecycle` with exactly
`{profile,action:"revoke"|"generate",revision,confirmed:true}`.
Stale roster or revision, concurrent rotation, disconnection, lost session or
changed technical permission blocks a new request. An explicitly authorized Admin may view the safe status but cannot submit either action. General Users cannot read this technical view.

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
General Users and unauthenticated visitors cannot read it. A verified Owner may explicitly revoke master sessions; Drive Full requires fresh own-key confirmation. No master credential is disclosed. Metadata cascades away on session deletion and is
pruned daily at UTC midnight for expired or invalid registrations; no session
history is maintained.


### Canonical manual handoff setup

The Console Worker alone holds the GitHub write credential `GITHUB_TOKEN` (fine-grained token restricted preferably to this repository, Contents read/write and Metadata read) and an independent 32-byte lowercase-hex secret `MANUAL_HANDOFF_AUTH_SECRET`. Neither is stored in Git, browser code, the Portal, logs or a response. Never reuse a webhook, snapshot, orchestration or provider key. The supported Portal private service binding forwards the already confirmed scoped action; Console independently rechecks the session. A live Full-account selection stages locally, with no write. Commit verifies repository identity, head, revision, native state and every staged choice; one atomic expected-head GitHub commit is read back before success. Identical persisted choices are no-ops. A stale or conflicting batch is rejected, not partially published. No recurring assignment poll, write or capability probe; ordinary visible workflow sync stays 30 seconds. Manual handoffs remain durable until manually changed; pending-only, not automatic claim or dispatch. Missing credential, changed source, permissions or unresolved publication fails closed. Readiness is a read-only metadata check, not write permission verification.
