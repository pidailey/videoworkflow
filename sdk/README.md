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
`pidailey-workflow==1.0.0`, and adds the `pidailey` command without duplicating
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

Login prompts for email, password and an emailed six-digit code. The owner
must approve the account and set its access level before operational commands
become available. Passwords and codes are hidden when the terminal supports
secure input; credentials and session tokens are not stored on disk.

- `help`: available syntax, command descriptions, and examples.
- `readiness`: public server connectivity and verification availability only.
- `login`: authenticate and enter an interactive session.
- `workspace` / `list-runs`: shared authorized run summaries.
- `status RUN`: one eligible run and its recorded step states.
- `assignments [RUN]`: recorded AI agent assignments and step states.
- `resources`: authorized aggregate resource monitor (Full access only).
- `logout`: revoke an active session and clear it from memory.

Read-only accounts can inspect the shared runs and recorded assignments.
Full access adds the server-authorized aggregate resource monitor. None,
pending and revoked accounts cannot access operational data. No role grants
production mutations, private Console credentials, private provider identities
or approval capabilities through the package. The separate private Console
retains its existing master/Drive authentication.

## Python API

```python
from getpass import getpass
from pidailey_workflow import WorkflowClient

client = WorkflowClient()
challenge = client.begin_login(input("Email: "), getpass("Password: "))
client.verify(challenge, getpass("Six-digit email code: "))
try:
    workspace = client.workspace()
    if workspace["status"] == "approved" and workspace["access"] != "none":
        print(client.list_runs())
        print(client.assignments())
        if workspace["access"] == "full":
            print(client.resources())
finally:
    client.logout()
```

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
