# Pidailey Workflow account portal

Separate public `workflow` Worker/D1 at https://workflow.pidailey.workers.dev/; Console retains its private master/Drive authentication. Never share sessions or databases. Verify release readiness and actual behavior separately.

## Access and authentication

- Separate /login and /signup. Email/password, six-digit 10-minute single-use OTP from exactly verified `youtube.pidailey@gmail.com`; five attempts, hashed challenges/session tokens, no plaintext/password logging. Password KDF: six sequential PBKDF2-HMAC-SHA256 stages of 100,000 iterations with separated salts plus secret prehash (600,000 total); do not weaken. Signup cannot overwrite account. Failed send creates no usable challenge; generic invalid credential response.
- Three logical roles: **Full** (user approval/revocation/access management, bounded resources, own draft planner), **Read only** (sanitized shared runs/recorded assignments, own plan read), **None** (no operational data). Pending/new/revoked also receive no operational data. Legacy approved retain read-only until explicit change. Revocation invalidates sessions. No automatic grants by domain, email or connector identity. Full administration is deployed for both verified portal Full and Console Full (master-key or Drive); no separate owner access role. The dedicated portal access-audit migration is applied. Synthetic role/revocation tests passed; public login/signup and unauthenticated private-route denial verified. No real user grant was changed during deployment; authenticated device/approval testing remains outstanding.
- Host-only HttpOnly Secure SameSite cookies. Portal has no Console DB binding; named internal `WorkflowSharedRuns` RPC returns strict projection, role/session/revision rechecked after reads. Console optional `WORKFLOW_DB` manages portal accounts only. Full admin: GET `/api/users?status=pending|all&after=...` (Console `/api/workflow-portal/users`) returns `{accounts,next,pendingCount}`; same-origin POST `{id,revision,action:approve|access|revoke,confirmed:true,access?}` explicitly sets grants, CAS checks revision and records a private immutable audit. Console Drive Full requires fresh own-key step-up. Read only/None/pending/revoked admin denied. No credentials, raw Console records, private topics/files/links or canonical production approvals returned.
- Same-origin bounded JSON and password/email validation, hashed email/IP rate limits, daily 30 OTP cap (not provider billing guarantee), bounded prune cron. Unconfigured app/failed providers deny; no alternate sender or test bypass.

## Profile and private draft planner

Self profile deployed: public login/signup/readiness respond, unauthenticated profile/workspace/resources deny 401. Offline profile/role/auth regressions pass; signed-in live profile mutation not tested.

- `GET /api/profile` → username|null, hasAvatar. Same-origin POST JSON `{username:string|null}`; ASCII 3–32 starts alphanumeric, then letters/digits/dot/underscore/hyphen; null clears. `GET /api/profile/avatar` image or 404; `POST` static JPEG/PNG/WebP ≤512 KiB, ≤2048×2048; DELETE clears. Verified active pending/None/approved may edit own profile only. No public lookup or remote arbitrary URLs.
- Private orchestrator Worker and its database are deployed with public routes/previews disabled; portal planner gateway is deployed. No connected automatic provider dispatch or capability receipt issuer; explicit canonical manual handoffs use the Console publisher. Full planning behavior: Full creates own unassigned blueprint (`POST /api/assignment-blueprint?format=short|video|clip`, `{confirmed:true}`). Full/Read only GET own `/api/assignment-plan?run=...`; Full POST same URL with `{assignment_id,agent_id,expected_plan_revision,expected_source_revision,confirmed:true}`. Stale 409; unconfigured 503. Pending/None/revoked deny. Server-signed account scope, no browser account selector. A saved choice is a private draft, not a native assignment, approval, provider execution or claim. For an actual v5 live run, approved Full may instead explicitly POST /api/manual-assignment?run=... to publish a pending layer handoff or clear using the exact review token and source revision; the trusted private Console binding independently validates the action and commits canonical GitHub state. Readers see the recorded shared choice. Assignments persist until explicitly changed without idle assignment polling, API writes or automated execution. The ordinary visible run view refreshes every 30 seconds. See [orchestrator](../orchestrator/README.md) and [native assignment](../orchestrator/NATIVE_ASSIGNMENT.md).

## Deployment prerequisites (private)

1. Existing dedicated portal D1 only: apply reviewed new migrations (new DB in order `0001_portal.sql`, `0002_oauth.sql`, `0003_portal_access.sql`, `0004_portal_profiles.sql`, `0005_portal_access_audit.sql`). 0005 adds the atomic private access audit; 0003 adds roles, approved legacy read-only; no migration touches Console DB. Preserve existing Console master/encryption/Drive bindings/routes/cron; provision optional Console `WORKFLOW_DB` portal reference and portal `CONSOLE_SHARED` named entrypoint. Exact origin, no preview URLs, no public secret/config.
2. `WORKFLOW_AUTH_SECRET` 32 random bytes/64 hex, private server secret; rotating invalidates existing password verification/sessions. Scoped `WORKFLOW_COMPOSIO_API_KEY`, `WORKFLOW_COMPOSIO_USER_ID`, `WORKFLOW_GMAIL_CONNECTION_ID`: exact authorized Gmail identity, least-privilege tool-execution access only, no org-wide/Console key reuse. Verify GMAIL_GET_PROFILE then GMAIL_SEND_EMAIL to submitted recipient; no chat secrets.
3. Enable `WORKFLOW_EMAIL_AUTH_ENABLED=true` only after configuration/sender/quota and scoped checks. Real consented test signup→OTP→pending→Full-authorized approval→read→logout/new login→revoke. Check runtime hashing load, no paid upgrade without permission. Tests use synthetic inputs only. If unavailable disable/report blocker; rollback reviewed Worker changes without deleting accounts.
4. Portal/Console planner gateway service bindings `ORCHESTRATION_PORTAL_AUTH_SECRET`, `ORCHESTRATION_SERVICE`, `ORCHESTRATION_ORIGIN`, only server-side/account-bound. Console gateway has a separate private key and verified per-principal scope. Full plans map to technical planner; Read only to viewer. Never use portal credentials to sign coordinator/agent or controller receipt tokens.

## Optional social sign-in

Verified Google/GitHub/Apple identities can create pending account without OTP; approval by a verified Full actor still required; never link existing account by email. After migration + actual provider setup, set `WORKFLOW_OAUTH_ENABLED=true`; configure dedicated identity-only `WORKFLOW_GOOGLE_CLIENT_ID` / `WORKFLOW_GOOGLE_CLIENT_SECRET` (GITHUB, APPLE equivalents) privately. Callback `https://workflow.pidailey.workers.dev/api/auth/oauth/{provider}/callback`. Google openid/email, GitHub verified primary email, Apple email/form_post and rotating signed client secret. Incomplete config hidden/disabled; no paid enrollment, fake identity or guessed keys.

## Local test

```sh
node --import ./console/scripts/test-workers-runtime.mjs portal/tests/test-portal.mjs
node --import ./console/scripts/test-workers-runtime.mjs portal/tests/test-oauth.mjs
node --import ./console/scripts/test-workers-runtime.mjs portal/tests/test-portal-ui.mjs
(cd console && npm test)
```

Synthetic databases/provider responses, separate auth, no real email or live account writes. Verify actual release independently.

References: [Workers RPC](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/), [Node crypto](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/), [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Composio execution](https://docs.composio.dev/reference/api-reference/tools/postToolsExecuteByToolSlug).
