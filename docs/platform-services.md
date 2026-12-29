# Private platform services

The Workflow Portal and Python SDK share the same authenticated job API. These jobs run bounded, deterministic utilities **without a model, provider credential or hosted AI API**. They are not Video runs, agent assignments, proof of a provider action, or permission to send mail, modify a shop, publish media or deploy code.

## Run one service

1. Open **Services**, choose a utility and provide its input.
2. Select **Run service** and open the result in **Runs**.
3. If the network drops, retry the identical request with the same request key. Using that key for different input returns a conflict instead of running something unintended.

| ID | Input | Output |
| --- | --- | --- |
| `text.stats` | String | Words (whitespace-separated), Unicode code points and lines (CRLF, CR or LF). Empty text has zero lines. |
| `json.project` | Array of records; `options.fields` required | Records containing the selected columns in order; missing values become null. |
| `json.csv` | Array of records; optional `options.fields` | CSV text with CRLF record separators. By default, headers come from the first row. Nested cells are rejected. Quotes are escaped and text starting with a spreadsheet formula is neutralized. |
| `text.sha256` | String | SHA-256 checksum of the UTF-8 bytes, as lowercase hex. |
| `json.format` | JSON value | Human-readable JSON text. |

All normal routes below start with `/api/platform`. Use an existing authorized Portal session. Mutations require the Portal's exact Origin, `Content-Type: application/json`, and write access. The server derives the account identity from that session, never from the body. Manual mutations recheck the current linked grant and require the same unexpired session and account binding in the database write itself. Read-only members may inspect their own jobs but cannot start or approve one. No admin can impersonate another creator through these routes.

**Example:** `POST /api/platform/jobs`

```json
{"idempotency_key":"studio-test-0001","service":"text.stats","input":"Hello world"}
```

A new run returns HTTP 201. Its `job.output` is `{"words":2,"characters":11,"lines":1}`. A matching retry returns 200 with the same job and `replayed:true`. If the outcome is uncertain, check Runs before creating another key.

- `GET /services`: executable services with input examples, account-available trigger kinds, and `can_run` / `can_create_triggers` flags.
- `GET /jobs`: up to 64 recent unexpired job summaries from the signed-in account.
- `GET /jobs/<id>`: private result, revision and actual state of each step. Unknown and other users' IDs are not disclosed.
- `POST /jobs/<id>/approve`: supply `{"step_id":"render","revision":1}` using the actual pending step and reviewed revision. Only the job's own account can approve. Stale revisions and steps that are not waiting are rejected.

Jobs may be `completed`, `waiting_approval` or `failed`; inspecting the HTTP status alone is not a success check. A service error is stored as a safe reason, not a fabricated output. Step results and inputs needed for a pending decision are private Portal data. Completed requests discard the original input from their stored definition; the requested output itself can contain the input. Records are readable for seven days, then inaccessible and pruned. Request-key deduplication is not perpetual after expiry.

## Compose steps

Use `steps` **instead of** `service`, with 1–12 unique step IDs. The engine validates references and rejects cycles before it creates a job. Independent ready branches run in bounded waves of four. Native asynchronous work such as checksum generation can overlap; CPU-bound JavaScript still runs on the Worker event loop, not remote workers or GPUs.

```json
{
  "idempotency_key": "studio-graph-0001",
  "input": "Hello world",
  "steps": [
    {"id":"count","service":"text.stats"},
    {"id":"render","service":"json.format","from":"count",
     "when":{"step":"count","field":"words","equals":2},
     "requires_approval":true}
  ]
}
```

`from` omitted or `"input"` reads the original value. A step ID reads that result; a list of step IDs joins their outputs in an object keyed by ID. `depends_on` adds ordering without changing the input. `when` compares an actual scalar field using exact equality, with no expression evaluation. A false condition or skipped dependency skips that branch. A pending approval does not stall unrelated ready steps. When every branch is done or skipped, a single terminal step supplies the result; multiple terminals return an object by step ID. Changing a definition creates a new request rather than amending an accepted job.

## Schedules and incoming webhooks

`GET /triggers` lists the account's records. Create a trigger only to delegate repeated, bounded utility work for that account: `POST /triggers` takes a normal job definition plus `kind:"daily_utc"` or `kind:"webhook"` and a fresh request key. The creator and verified connection generation are pinned. Before executing, the service checks local account status/revision, effective access and the live linked-account grant; it will not execute on an ambiguous, inactive or changed identity. `POST /triggers/<id>/disable` with the reviewed `revision` stops new deliveries.

- **Daily UTC:** first eligible at the next UTC midnight; runs on a configured Portal scheduled event, not an open browser. One job per trigger per UTC date, including duplicate timer deliveries. After a missed interval only the current slot can run; old days are not replayed. `next_due` is an ISO UTC time, not evidence that a job already ran.
- **Webhook:** initial creation returns `trigger.path` and a one-time `signing_secret` with the `whsec_` prefix. Transfer it privately to the intended sender. It is not stored in the registry, returned by listings, or shown on idempotent replay. If it is lost, disable the trigger and create a new one. Every request to this account-specific endpoint supplies a new JSON `{"input":...}`; the example input from setup is not saved for that webhook.
- **Authentication:** only [Standard Webhooks v1](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md) signed JSON deliveries are supported here. Use `webhook-id` (8–96 alphanumerics, underscores or hyphens), `webhook-timestamp` (Unix seconds), and `webhook-signature`. The recipient checks the raw payload and a five-minute freshness window before looking up an active trigger. Retries use the same delivery ID and body with a fresh signature; reused IDs with different input conflict. The response acknowledges the job ID without returning its private output. Ordinary browser cookies, unsigned posts and arbitrary provider payload formats are not accepted.
- For operators: an independent 32-byte `PLATFORM_WEBHOOK_SECRET` (64 hex digits) may be used for trigger signing-key derivation; otherwise the configured high-entropy Portal root is used with a dedicated derivation domain. Rotating this root invalidates old signatures. Handle it as a Worker secret, never in source, logs, SDK profiles or the public website.

New manual request keys are 8–96 ASCII letters, digits, hyphens or underscores. Payloads are bounded: 32 KiB raw HTTP body, 16 KiB input JSON, 512 records, 32 selected columns, 24 KiB per step output, 64 KiB combined state. Quotas: 60 valid signed deliveries/minute per webhook, 64 new jobs/account in a rolling day, 12 active triggers/account, and 6 active daily timers across the deployment. No paid scheduler, model or external action is provisioned by these endpoints.

## Operating boundaries

Apply the additive Portal migration before routing requests. Keep the dedicated native Video controller, approvals, creator lifecycle and artifact storage independent. A trigger never creates or edits a canonical Video/generic run. Never place private job inputs or webhook secrets in public Git or analytics. Retain exact-key replay and revision fences on all mutations: a prior state read is not a substitute for a guarded write. This follows [D1's transaction semantics](https://developers.cloudflare.com/d1/sql-api/sql-statements/), the [scheduledTime contract](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/) and [idempotent workflow step guidance](https://developers.cloudflare.com/workflows/build/rules-of-workflows/).

Run these checks from the repository root:
- `node --experimental-sqlite portal/tests/test-platform-services.mjs` exercises the state machine, signed ingress, timing, quotas, account/session fencing and storage lifetime.
- `node --import ./console/scripts/test-workers-runtime.mjs --experimental-sqlite portal/tests/test-platform-service-entry.mjs` exercises the same production Portal HTTP entrypoint used by the website and SDK.

Both use synthetic accounts, in-memory databases and local requests; they do not send a live webhook or create a production job.
