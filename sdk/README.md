# Pidailey Python SDK

Created by **Subhajit Maji**. A Python 3.10+ SDK and interactive terminal
interface for Pidailey workspace services, files and production workflows. The package never grants access
itself; account registration and current access levels are evaluated on the server.

## Install

```sh
python -m pip install --upgrade pidailey
python -m pidailey_workflow version
pidailey
```

The `pidailey` distribution includes the SDK and CLI directly. The official Python keyring library enables secure session persistence using a native OS credential store, where supported; it is installed automatically. The import `pidailey_workflow`, executable alias `pidailey-workflow`, and `python -m pidailey_workflow` remain supported.

For an existing installation from the earlier split packages, use a clean virtual environment or remove the old packages before installing the verified consolidated release:

```sh
python -m pip uninstall pidailey pidailey-workflow subhajit-workflow
python -m pip install --upgrade pidailey
```

Do not install the old distributions alongside the consolidated package or uninstall them after installing it; shared files can be removed. If this occurs, reinstall the consolidated package. The old package names are not part of the consolidated release.

In a real interactive terminal, `pidailey` opens a guided home menu; press Enter to open your workspace. Existing script/no-terminal invocations retain the exact installation confirmation:

```text
Installation complete.
Python package created by Subhajit Maji.
```

If the executable is not on your terminal's PATH, use `python -m pidailey_workflow`
(including iPhone terminals) with the same commands. Check the installed
release with `python -m pip show pidailey` or `python -m pidailey_workflow version`;
`pidailey readiness` checks live sign-in availability without sending email.

From the root of an exact reviewed source checkout, use
`python -m pip install --upgrade ./sdk`. Source version 1.5.7 adds platform
services, background triggers, private files and server-issued roles alongside the existing workflows. Use the public install only after its
matching release is verified.

## Everyday commands

| Goal | Command |
|---|---|
| See what can run without an AI API | `pidailey services` |
| Count sample text in a private job | `pidailey services run text.stats --text "Hello world" --request-id sample-count-01` |
| Read a job's actual result | `pidailey jobs show JOB_ID` |
| Run an approved graph from JSON | `pidailey jobs create job.json --request-id graph-sample-01` |
| List your schedules and webhooks | `pidailey triggers` |
| Upload a small private file | `pidailey files upload notes.txt --collection Research` |
| Download without overwriting | `pidailey files download FILE_ID new-copy.txt` |
| Review a file's private recipients | `pidailey files recipients FILE_ID` |

Use `--input-file` instead of `--text` for private data: it reads one JSON value without putting your content in shell history. Each submit prints a request ID. If the answer is lost, retry the **same** definition and ID, rather than creating a duplicate. Inspect `job.status` and the actual output, not the HTTP code alone. For example, with an already signed-in `WorkflowClient`:

```python
submission = client.run_service("text.stats", "Hello world", idempotency_key="sample-count-01")
job = submission["job"]
if job["status"] == "completed":
    print(job["output"])  # {'words': 2, 'characters': 11, 'lines': 1}
```

Use `pidailey jobs approve JOB_ID STEP REVISION` only after reviewing a waiting step. Use `pidailey triggers create daily_utc job.json` for a midnight UTC schedule, or `pidailey triggers create webhook job.json --signing-key-out NEW_FILE` for a private signed webhook. The key goes only into a new private file on your computer, not command output. Its replay cannot display the key again. Repeated runs require the configured server timer or sender, not an open terminal. [Job definitions, limits and triggers](../docs/platform-services.md).

Private Files accept 1 byte–1 MiB. `pidailey files share FILE_ID REVISION` asks you to confirm the verified recipient; `unshare` revokes only that recipient. An unavailable storage provider is not silently replaced. [Files and storage policy](../docs/platform-files.md). This area is separate from Video's private Drive handoffs.

**Access:** A verified User can use their own workspace; reads and writes still honor the underlying account grant. Admin and Owner can see technical resources; only the verified Owner can manage Admin appointments via `pidailey admins`. Full workflow access alone does not confer a platform role. No management role grants ownership of another user's run or makes a human session an agent.

**Optional models:** No model key is needed to run built-in services. On an owner-authorized computer with a supported, preinstalled Ollama model, use `pidailey local-model status MODEL FULL_DIGEST`. `local-model generate` asks before local execution and accepts a private UTF-8 `--prompt-file`. It does not install models, invoke a hosted fallback or forward a Portal credential to the local runtime.

For a hosted request, an authorized Admin or Owner can run `pidailey byok-model generate PROVIDER MODEL --prompt-file prompt.txt`. The CLI names the provider, model and potential charge before sending. Supply your own key through a private process secret: `PIDAILEY_BYOK_OPENAI_KEY`, `PIDAILEY_BYOK_ANTHROPIC_KEY` or `PIDAILEY_BYOK_GOOGLE_KEY`. Never put the key in the prompt, a CLI argument, Git, or a shared shell history. Only the named provider receives the request. No agent tools, automatic retries or paid fallback. The Console's private references are separate from desktop keys. [Supported models and limits](../docs/ai-gateway.md).

## A friendlier terminal

Run `pidailey` to open the guided home on a real terminal. The compact left-aligned Pidailey mark appears with a true round golden dot and a curved, eased entrance; reduced-motion and limited terminals use a static mark. Open the workspace and select Workflow or E-commerce, then a framework or feature. Each workflow has a Runs menu,
agent assignments, and its own command help. Verified Full-access creators can create reviewed runs in all 16 current workflows and delete only their own runs after an exact source/revision review. Run lists show the creator label, or Unknown for historical runs without verified ownership. A private Video assignment draft is never a canonical run. Existing assignment and operational commands retain their
revision and approval gates. Interactive cards show real progress and agents;
animations indicate actual waiting, never fake processing. Redirected output
retains the original JSON/CLI compatibility and emits no terminal escapes.
For a terminal with reduced motion, set `PIDAILEY_REDUCED_MOTION=1`; set
`NO_COLOR=1` to disable colors or `PIDAILEY_OUTPUT=json` to force JSON output.
No graphical desktop or expensive terminal framework is required.

## Module help

`pidailey module` or `pidailey module list` lists only Workflow and E-commerce.
Inspect their scoped features and commands without signing in:

```sh
pidailey module workflow
pidailey module workflow video
pidailey module workflow education help
pidailey module e-commerce
pidailey module e-commerce shopify help
pidailey account help
```

Shopify is the E-commerce planning workflow (canonical ID `e-commerce`). It does
not authorize direct storefront, order or payment operations. Help, login,
readiness, logout, account, resources and version remain global. Existing
direct retained framework commands stay compatible. Retired domains do not
resolve or reroute historical run IDs: choose Research for knowledge tasks,
Data Analysis for BI, Marketing for social/SEO, Documents for localization,
or Projects for productivity explicitly when starting a new run.

## Generic pipeline domains

The universal client supports 15 non-video domains (14 Workflow frameworks and
Shopify), alongside native Video. Installation does not grant access or dispatch
agents. See [generic agent work](../docs/pipelines.md#agent-work).

```text
pidailey module workflow education list-runs
pidailey module workflow education definition
pidailey module workflow education run RUN
pidailey module workflow education view RUN VIEW
pidailey module workflow education report RUN STEP
pidailey module workflow education release RUN REVISION STEP AGENT
pidailey module workflow education create RUN OBJECTIVE INPUTS_JSON --public-safe
pidailey module workflow education delete RUN
pidailey module workflow video create RUN short TOPIC BRIEF --public-safe
pidailey module workflow video delete RUN
pidailey module workflow video repair-list
pidailey module workflow video repair-drive RUN [--creation-instance ID]
pidailey module workflow education assign RUN REVISION CHANGES_JSON
pidailey module workflow education claim RUN REVISION STEP AGENT
pidailey module workflow education complete RUN REVISION STEP AGENT REPORT --public-safe
pidailey module workflow education approve RUN REVISION STEP QUOTE --public-safe
```

Replace `education` with a retained Workflow ID, or use `pidailey module e-commerce shopify`.
Only Builder accepts `--definition-json JSON`; see [custom definitions](../docs/pipelines.md#builder-custom-definitions)
for dependency, UTF-8 and inert URL validation. `view RUN VIEW` or direct
`VIEW RUN` aliases expose agents, recovery, quality, handoffs, review, analytics
or reports. Report reads verify SHA-256. Release recovers an existing claim,
retains the selected agent and clears stale approval.

`pipeline-resolve REQUEST` resolves exact domain names or documented synonyms,
optionally with start/open/select/create and workflow/pipeline. Ambiguity is
rejected. “Start educational workflow” selects Education; “start music workflow”
selects Audio. Video resolves its native route. No authentication, creation or
dispatch occurs; both authorization flags are false.

Writes require Full access, explicit confirmation and reviewed IDs/revisions.
Create/Delete additionally require the verified linked creator identity, current
source head and exact displayed phrase. Create/approve/complete require
`public_safe=True` or `--public-safe`. Git is public: omit private records,
credentials, personal data, unpublished assets and raw private metrics. Use opaque
safe references; quotes must be the owner's actual authorization.

A committed change with pending storage work must not be retried as a Git
mutation. Only an explicit healthy central-storage continuation response permits
up to four storage-only follow-ups under the same reviewed action and active
creator scope. Generic pending, changed source, auth loss and ambiguous failure
never trigger automatic repair. Use `repair-drive` after a fresh review; for deleted runs, supply the
instance ID returned by Delete or `repair-list`. The server selects the recorded
storage mode and run instance; the SDK takes no managed-storage provider
credentials, folder IDs or upload URLs.

Methods: `pipelines()`, `pipeline_run(pipeline,run)`, `run_lifecycle()`,
`create_pipeline_run(...,expected_head=...,public_safe=True,confirmed=False)`,
`delete_run(...,expected_head=...,expected_revision=...,confirmed=False)`,
`assign_pipeline_agents(...,expected_revision=...,confirmed=False)`,
`claim_pipeline_step`, `complete_pipeline_step` and `approve_pipeline_step`.
Only pass `confirmed=True` after the actual reviewed authorization.

## Video and account commands

```sh
python -m pidailey_workflow help
python -m pidailey_workflow login
```

Sign in with your registered email address. Enter the six-digit code delivered
to your inbox; no signup, password or key file is required. Existing owner-set
roles and revocations remain authoritative. Use a private terminal: the
`Email` and `CODE` entries are visible while typing or pasting. Avoid screen
sharing or terminal recording; never pass codes as command arguments. Authentication
shows animated status; redirected input works without animation. Unavailable
accounts return `INVALID_CREDENTIALS` without disclosing account details.
The SDK never saves the email or code. After verified sign-in it
can remember only the current HTTPS session in Windows Credential Locker,
macOS Keychain, the native Apple Keychain in compatible iOS/iPadOS Python hosts,
or a supported Linux Secret Service. Every new command rechecks
the server's current session and account role; expiry, revocation and access
changes are not bypassed. The server session has a fixed seven-day maximum,
not a renewal on every command. If no supported secure store is available
(e.g. Linux containers without Secret Service or iOS hosts without Keychain access), the CLI uses an
in-memory session and signs out when finished. No plaintext cache is created.
Use `pidailey logout` to revoke the saved session. For a temporary sign-in on
a shared device, set `PIDAILEY_NO_REMEMBER=1`; it does not read or replace an existing saved session. Inside the interactive app,
Exit closes it while keeping the valid remembered session; Sign out clears it.
The Python API remains in-memory unless the calling application manages its
own session explicitly.

If submission stalls, `pidailey readiness` checks public service connectivity
without sending a verification email. A timed-out verification request may
already have reached the server; wait for email before retrying.

- `help`: framework module list.
- `readiness`: public server connectivity and verification availability only.
- `login`: authenticate and enter an interactive session.
- `video list-runs`: shared Video run summaries.
- `account workspace`: approved workspace and Video run summaries.
- `video status RUN`: one eligible run and its recorded step states.
- `video assignments [RUN]`: recorded AI agent assignments and step states.
- `account resources`: aggregate resource monitor for verified Admin or Owner.
- `video plan RUN`: read your account-scoped plan and exact live-source review when available (Read only or Full).
- `video draft FORMAT`: create/refresh your separate unassigned current Short v7, Video v8 (explicit `--route topic|reference`) or Clip v9 draft (Full; confirm).
- `video assign RUN STEP AGENT PLAN_REV SOURCE_REV [--source-review REVIEW]`: save a reviewed private shadow choice (Full; confirm; never canonical).
- `video assign-live RUN STEP AGENT SOURCE_REV SOURCE_REVIEW`: record a canonical manual handoff for a pending shared run (Full; confirm; no automatic dispatch). Use the explicit agent name or `Unassigned` to clear.
- `account users [all] [CURSOR]`: one page of account status (Workflow owner; default all).
- `account restore ID REV ROLE`: restore a previously revoked portal user with the chosen role (Workflow owner; confirm).
- `account set-user-access ID REV ROLE`: change an approved portal user's role (Workflow owner; confirm).
- `account revoke-user ID REV`: revoke one portal account and its sessions (Workflow owner; confirm).
- `logout`: revoke the current server session and clear the saved credential.

Read-only accounts can inspect shared runs, recorded assignments and their own
account-scoped plan. Full workflow access adds own shadow planning and explicitly confirmed canonical manual handoffs; it does not grant monitoring or administrator rights. Technical monitoring requires an Admin or Owner capability. Only the verified registered Owner can administer portal accounts, regardless of another user's Full access. None, pending
and revoked accounts cannot access operational data. Every change requires an
explicit selection and confirmation, fresh server role checks and the reviewed
plan/account revision where applicable. A conflict requires refreshing and
reviewing; the package never retries a mutation automatically.

The shadow planner does not start production runs, dispatch agents, grant
canonical approvals, access artifacts, or make native assignments. A separate
canonical manual handoff records the explicitly chosen agent in the shared run;
it never claims a layer or enables paid provider execution. A genuine current
GitHub publication is required before the method reports success. The separate
private Console retains its existing master/Drive authentication.

### Plan and user management

Inside `pidailey login`, the guided menu or explicit commands select separate all-Unassigned private drafts (Full; confirm):

| Command | Exact draft ID |
|---|---|
| `draft short` | `draft-current-short-v7` |
| `draft video --route topic` | `draft-current-video-v8-topic` |
| `draft video --route reference` | `draft-current-video-v8-reference` |
| `draft clip` | `draft-current-clip-v9` |

Video v8 requires the explicit immutable route; no silent fallback or downgrade. Read current source/schema/route and required agents as returned by the reviewed plan. No native run creation or automatic assignment.

Use `plan DRAFT_ID` to inspect the actual `plan_revision`, `source_revision`, layers, required and recorded agents and availability. Choose only the designated eligible agent for each step. For example, review and substitute actual revisions first:

```text
assign draft-current-short-v7 01-reference ChatGPT PLAN_REV SOURCE_REV
```

No example is a default selection, real assignment or capability. Only use the returned reviewed revisions.
Planned choices need separate canonical review and may be unverified. No agent
is dispatched. The CLI asks for exact `CONFIRM` before a draft or assignment change.

For a shared run, `plan RUN` returns its actual graph and current
`source_revision`, `source_review`, recorded `canonical_agent`, and
`manual_available` when the server has the required GitHub publication capability.
The two web interfaces stage multiple pending changes and publish them atomically with Commit. The existing SDK/CLI retains the explicit single-role action for compatibility. Review the pending layer and its exact source. Only then use:

```text
assign-live RUN STEP AGENT SOURCE_REV SOURCE_REVIEW
```

Replace all placeholders with the displayed run, pending step, actual eligible
agent (designated by the current Short v7, Video v8 or Clip v9 step), and reviewed source fields; use
`Unassigned` only to explicitly clear a pending choice. Do not use a draft or
reuse stale review data. The canonical handoff requires `CONFIRM`, fresh Full
access, and the server's exact-head write guard. A failed, unavailable or
ambiguous result requires a fresh plan review; no automatic retry. A confirmed
response explicitly says `execution_authorized: false`. Private shadow choices
against a live plan still use `assign ... --source-review REVIEW`, not
`assign-live`. Neither operation starts an AI model, purchases API credits,
or substitutes a different agent.

The verified Workflow owner can use `users` (all), or `users all` and the
returned `next` cursor for another page. Copy the intended account ID and its
current revision from the listing. The roles are `full`, `read_only`, `none`.
For example, use `restore ACCOUNT_ID REVISION read_only` only after reviewing a revoked target. Each restoration, permission change or revocation asks for explicit
`CONFIRM`. New registered accounts onboard automatically; pending registration rows (`awaiting_key`) have no active session until verification. The owner's own account is protected from revocation or demotion. The CLI refreshes live authority after each change.
These operations affect only the Workflow portal account system.

## Python API

```python
from pidailey_workflow import WorkflowClient

client = WorkflowClient()
challenge = client.begin_login(input("Email: "))
client.verify(challenge["challenge"], input("CODE: ").strip())
try:
    workspace = client.workspace()
    if workspace["status"] == "approved" and workspace["access"] != "none":
        print(client.list_runs())
        print(client.assignments())
        if workspace.get("capabilities", {}).get("view_technical") is True:
            print(client.resources())
        if workspace.get("can_admin_users") is True:
            print(client.list_users("pending"))
finally:
    client.logout()
```

The methods `assignment_plan(run)`, `create_assignment_draft(format, route=..., confirmed=True)` (explicit topic/reference route for current Video v8; omit route for Short/Clip),
`assign_agent(run, assignment_id, agent_id, expected_plan_revision=...,
expected_source_revision=..., expected_source_review=..., confirmed=True)`
(the source review is only supplied for a live private plan),
`assign_live_agent(run, assignment_id, agent_id, expected_source_revision=...,
expected_source_review=..., confirmed=True)` (use `None` to explicitly clear),
`list_users(status, after=...)` and
`update_user(account_id, revision=..., action=..., access=..., confirmed=True)`
use the same role-scoped portal routes; user administration requires an exact owner capability from the current server session. Review the exact account or plan before
passing literal `confirmed=True`; omit `access` for revoke. The server remains
authoritative and independently validates roles, revision and account scope.
For `assign_live_agent`, copy both review fields directly from the reviewed
`assignment_plan(run)`; never guess or regenerate them.

Email verification resolves the current registered account; owner overrides and revocations remain enforceable. Workspace operations use the approved Portal,
not the private Console. Explicit optional model requests use only the selected isolated local/provider endpoint and never forward the Portal session. The SDK sends a descriptive versioned User-Agent,
never pretending to be a browser or weakening protections. Assigned or
claimed step status is recorded workflow state, not live model telemetry.

## Errors and development

Catch `WorkflowError` for request or role failures. `HTTPStatusError.status`
identifies HTTP status; `RateLimitError.retry_after` gives a retry delay
when present. Sign-in and verification-code requests are never automatically retried.

```sh
python -m pip install ./sdk
python -m unittest discover -s sdk/tests -v
```

Tests use synthetic credentials and mock responses; no email or live account
writes. The separate backend enforces role checks on every operation.
