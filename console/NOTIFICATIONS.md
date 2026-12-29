# Console Discord notification operations

[Console source and setup](README.md). Read only the relevant operation.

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
Enable details only in a trusted channel. Run notices use Discord’s native text-only Containers. Authentication success uses a native yellow-accent embed with the existing public Pidailey icon in the top-left author position, a short Auth Success title and creator footer. The logo is the same fixed public asset for all authentication notifications; no user-specific image or tracking link is included. The existing generic setting remains available; rebinding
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
