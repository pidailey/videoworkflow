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
`pidailey-workflow==1.1.0`, and adds the `pidailey` command without duplicating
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
`python -m pip install ./sdk`.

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
- `plan RUN`: read your own account-scoped shadow plan (Read only or Full).
- `draft FORMAT`: create/refresh your unassigned short, video or clip draft (Full; confirm).
- `assign RUN STEP AGENT PLAN_REV SOURCE_REV`: save a reviewed shadow choice (Full; confirm).
- `users [pending|all] [CURSOR]`: one page of account status (Full; default pending).
- `approve-user ID REV ROLE`: approve a pending or revoked portal user with the chosen role (Full; confirm).
- `set-user-access ID REV ROLE`: change an approved portal user's role (Full; confirm).
- `revoke-user ID REV`: revoke one portal account and its sessions (Full; confirm).
- `logout`: revoke an active session and clear it from memory.

Read-only accounts can inspect shared runs, recorded assignments and their own
account-scoped plan. Full access adds the server-authorized aggregate resource
monitor, own shadow planning and portal account administration. None, pending
and revoked accounts cannot access operational data. Every change requires an
explicit selection and confirmation, fresh server role checks and the reviewed
plan/account revision where applicable. A conflict requires refreshing and
reviewing; the package never retries a mutation automatically.

The shadow planner does not start production runs, dispatch agents, grant
canonical approvals, access artifacts, or make native assignments. The
separate private Console retains its existing master/Drive authentication.

### Plan and user management

Inside `pidailey login`, use `draft short` (Full) to create an all-Unassigned
account draft. `plan draft-short` returns its current `plan_revision`,
`source_revision`, layers, assignments and candidate agent availability.
Choose an eligible agent explicitly and use the returned revisions, for example:

```text
assign draft-short 01-research Gemini 0 0
```

Only use the displayed revisions; the example is not a default selection.
Planned choices need separate canonical review and may be unverified. No agent
is dispatched. The CLI asks for exact `CONFIRM` before a draft or assignment change.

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
expected_source_revision=..., confirmed=True)`, `list_users(status, after=...)` and
`update_user(account_id, revision=..., action=..., access=..., confirmed=True)`
use the same role-scoped portal routes. Review the exact account or plan before
passing literal `confirmed=True`; omit `access` for revoke. The server remains
authoritative and independently validates roles, revision and account scope.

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
