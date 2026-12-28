# Pidailey Workflow Python package

Created by **Subhajit Maji**. A dependency-free Python 3.10+ SDK and command-line
interface for the existing Workflow website. The package never grants access
itself; account approval and access levels are evaluated on the server.

## Install

```sh
python -m pip install pidailey
pidailey
```

The short installer depends on the exact tested implementation,
`pidailey-workflow==1.3.0`, and adds the `pidailey` command without duplicating
runtime modules. Existing `pidailey-workflow` installations and
`python -m pidailey_workflow` remain supported.

The first CLI invocation shows:

```text
Installation complete.
Python package created by Subhajit Maji.
```

Use `pidailey-workflow` where executable entry points are supported, or
`python -m pidailey_workflow` (including on iPhone terminals).

For an exact reviewed source checkout, use
`python -m pip install ./sdk`. Version 1.3.0 supports the reference-first video workflow and universal pipeline commands. Existing installs can upgrade after the matching public release; the live-manual assignment method remains explicit and revision-bound.

## Generic pipeline domains

The universal client in this checkout supports the 20 non-video domains alongside the existing Video commands. Use the matching published SDK release when it is verified, or install the reviewed source with `python -m pip install ./sdk`. Installation does not grant access or permit automatic agent dispatch. See [generic agent work](../docs/pipelines.md#agent-work).

```text
pidailey pipelines
pidailey pipeline-run PIPELINE RUN
pidailey pipeline-create PIPELINE RUN OBJECTIVE INPUTS_JSON QUOTE --public-safe [--definition-json JSON]
pidailey pipeline-assign PIPELINE RUN REVISION CHANGES_JSON
pidailey pipeline-claim PIPELINE RUN REVISION STEP AGENT
pidailey pipeline-complete PIPELINE RUN REVISION STEP AGENT REPORT --public-safe
pidailey pipeline-approve PIPELINE RUN REVISION STEP QUOTE --public-safe
```

Run these commands in the authenticated session using exact IDs and revisions. Writes require Full access and explicit CONFIRM; create/approve/complete additionally require separate public-safe acknowledgment. The Git repository is public: never send private records, credentials, PII, unpublished assets or raw private metrics. Use opaque safe references for authorized private evidence. Quotes must be the owner’s actual authorization. The corresponding client methods are `pipelines()`, `pipeline_run(pipeline,run)`, `create_pipeline_run(...,public_safe=True,confirmed=False)`, `assign_pipeline_agents(...,expected_revision=...,confirmed=False)`, `claim_pipeline_step`, `complete_pipeline_step`, and `approve_pipeline_step`. Create, approve and complete methods require `public_safe=True` and the same content restriction. Never set confirmation true without the actual reviewed authorization.

## Commands

```sh
python -m pidailey_workflow help
python -m pidailey_workflow login
```

Login prompts for email, password and an emailed six-digit code. The owner or a Full administrator
must approve the account and set its access level before operational commands
become available. Password and code input are visible, including on iPhone
terminals; use a private terminal and avoid sharing the screen. Press Return
to submit; an ASCII spinner appears during authentication requests in
interactive TTYs. Non-TTY input is supported without animation. Strict package login returns `EMAIL_NOT_REGISTERED` for an unknown email or
`INCORRECT_PASSWORD` for an incorrect password on an active account. Other
rejections remain `INVALID_CREDENTIALS`. Requests are rate-limited; browser
login retains its generic challenge behavior. A verification challenge does
not guarantee mail delivery. The package
does not print, save, or accept credentials as command-line arguments; sessions
remain in memory.

If submission stalls, `pidailey readiness` checks public service connectivity
without sending a verification email. A timed-out verification request may
already have reached the server; wait for email before retrying.

- `help`: available syntax, command descriptions, and examples.
- `readiness`: public server connectivity and verification availability only.
- `login`: authenticate and enter an interactive session.
- `workspace` / `list-runs`: shared authorized run summaries.
- `status RUN`: one eligible run and its recorded step states.
- `assignments [RUN]`: recorded AI agent assignments and step states.
- `resources`: authorized aggregate resource monitor (Full access only).
- `plan RUN`: read your account-scoped plan and exact live-source review when available (Read only or Full).
- `draft FORMAT`: create/refresh your unassigned short, video or clip draft (Full; confirm).
- `assign RUN STEP AGENT PLAN_REV SOURCE_REV [--source-review REVIEW]`: save a reviewed private shadow choice (Full; confirm; never canonical).
- `assign-live RUN STEP AGENT SOURCE_REV SOURCE_REVIEW`: record a canonical manual handoff for a pending shared run (Full; confirm; no automatic dispatch). Use the explicit agent name or `Unassigned` to clear.
- `users [pending|all] [CURSOR]`: one page of account status (Full; default pending).
- `approve-user ID REV ROLE`: approve a pending or revoked portal user with the chosen role (Full; confirm).
- `set-user-access ID REV ROLE`: change an approved portal user's role (Full; confirm).
- `revoke-user ID REV`: revoke one portal account and its sessions (Full; confirm).
- `logout`: revoke an active session and clear it from memory.

Read-only accounts can inspect shared runs, recorded assignments and their own
account-scoped plan. Full access adds the server-authorized aggregate resource
monitor, own shadow planning, explicitly confirmed canonical manual handoffs,
and portal account administration. None, pending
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

Inside `pidailey login`, use `draft short` (Full) to create an all-Unassigned
reference-first account draft. `plan draft-current-short` returns its current `plan_revision`,
`source_revision`, layers, assignments and candidate agent availability.
Choose an eligible agent explicitly and use the returned revisions, for example:

```text
assign draft-current-short 01-reference Gemini 0 0
```

Use `draft short`, `draft video` or `draft clip`. Only use the displayed revisions; the example is not a default selection.
Planned choices need separate canonical review and may be unverified. No agent
is dispatched. The CLI asks for exact `CONFIRM` before a draft or assignment change.

For a shared run, `plan RUN` returns its actual graph and current
`source_revision`, `source_review`, recorded `canonical_agent`, and
`manual_available` when the server has the required GitHub publication capability.
The two web interfaces stage multiple pending changes and publish them atomically with Commit. The existing SDK/CLI retains the explicit single-role action for compatibility. Review the pending layer and its exact source. Only then use:

```text
assign-live RUN STEP AGENT SOURCE_REV SOURCE_REVIEW
```

Replace all placeholders with the displayed run, pending step, chosen configured
agent (ChatGPT, Claude, Gemini, or Muse/Subhajit), and actual review fields; use
`Unassigned` only to explicitly clear a pending choice. Do not use a draft or
reuse stale review data. The canonical handoff requires `CONFIRM`, fresh Full
access, and the server's exact-head write guard. A failed, unavailable or
ambiguous result requires a fresh plan review; no automatic retry. A confirmed
response explicitly says `execution_authorized: false`. Private shadow choices
against a live plan still use `assign ... --source-review REVIEW`, not
`assign-live`. Neither operation starts an AI model, purchases API credits,
or substitutes a different agent.

Full portal administrators can use `users pending`, or `users all` and the
returned `next` cursor for another page. Copy the intended account ID and its
current revision from the listing. The roles are `full`, `read_only`, `none`.
For example, use `approve-user ACCOUNT_ID REVISION read_only` after reviewing
the target. Each approval, permission change or revocation asks for explicit
`CONFIRM`; no role is auto-granted. If an administrator revokes or demotes
their own account, the CLI refreshes their access before further commands.
These operations affect only the Workflow portal account system.

## Python API

```python
from pidailey_workflow import WorkflowClient

client = WorkflowClient()
challenge = client.begin_login(input("Email: "), input("Password: "))
client.verify(challenge, input("CODE: ").strip())
try:
    workspace = client.workspace()
    if workspace["status"] == "approved" and workspace["access"] != "none":
        print(client.list_runs())
        print(client.assignments())
        if workspace["access"] == "full":
            print(client.resources())
            print(client.list_users("pending"))
finally:
    client.logout()
```

The methods `assignment_plan(run)`, `create_assignment_draft(format, confirmed=True)`,
`assign_agent(run, assignment_id, agent_id, expected_plan_revision=...,
expected_source_revision=..., expected_source_review=..., confirmed=True)`
(the source review is only supplied for a live private plan),
`assign_live_agent(run, assignment_id, agent_id, expected_source_revision=...,
expected_source_review=..., confirmed=True)` (use `None` to explicitly clear),
`list_users(status, after=...)` and
`update_user(account_id, revision=..., action=..., access=..., confirmed=True)`
use the same role-scoped portal routes. Review the exact account or plan before
passing literal `confirmed=True`; omit `access` for revoke. The server remains
authoritative and independently validates roles, revision and account scope.
For `assign_live_agent`, copy both review fields directly from the reviewed
`assignment_plan(run)`; never guess or regenerate them.

`begin_signup(email,password)` requests account registration; verification
alone does not approve access. All operations use the existing approved portal,
not the private Console. The SDK sends a descriptive versioned User-Agent,
never pretending to be a browser or weakening protections. Assigned or
claimed step status is recorded workflow state, not live model telemetry.

## Errors and development

Catch `WorkflowError` for request or role failures. `HTTPStatusError.status`
identifies HTTP status; `RateLimitError.retry_after` gives a retry delay
when present. Login and OTP are never automatically retried.

```sh
python -m pip install ./sdk
python -m unittest discover -s sdk/tests -v
```

Tests use synthetic credentials and mock responses; no email or live account
writes. The separate backend enforces role checks on every operation.
