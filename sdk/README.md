# Pidailey Workflow Python SDK

Version 0.1.1 is the dependency-free, synchronous Python 3.10+ client for the
existing Workflow account portal. It uses the same email/password and one-time
code flow as the website, with the approved shared-run projection.

## Install

From this checkout:

```sh
python -m pip install ./sdk
```

Or install directly from the GitHub repository:

```sh
python -m pip install 'git+https://github.com/pidailey/videoworkflow.git#subdirectory=sdk'
```

For a reproducible installation, replace the branch with the reviewed full
commit SHA (append `@<commit-sha>` before `#subdirectory=sdk`). For a released version on the Python Package Index, use

```sh
python -m pip install pidailey-workflow
```

Git installations remain available for unreleased commits.

## Use

Check portal readiness without an account:

```python
from pidailey_workflow import WorkflowClient

client = WorkflowClient()
print(client.readiness())
```

Sign in interactively, then read authorized run status:

```python
from getpass import getpass
from pidailey_workflow import WorkflowClient

client = WorkflowClient(timeout=30)
email = input("Email: ").strip()
challenge = client.begin_login(email, getpass("Password: "))
client.verify(challenge, getpass("Six-digit email code: "))
try:
    workspace = client.workspace()
    if workspace["status"] == "approved":
        for run in workspace["runs"]:
            print(run["name"], run["format"], run["steps"])
    else:
        print("Awaiting owner approval")
finally:
    client.logout()
```

For new accounts, use `begin_signup(email, password)` instead of
`begin_login`. Receiving a challenge alone does not confirm mail delivery.
A verified registration remains pending until the owner approves it.
`list_runs()` returns the current shared summaries, and
`run_status(name)` returns a matching summary or `None`.

## Boundaries and errors

- The default HTTPS origin is the separate Workflow portal, not the private
  owner Console. Passwords and codes are submitted only to the selected origin;
  the session is kept in memory. No redirect or automatic retry is followed.
  Only use a custom origin you control and trust with your credentials.
- The SDK sends a descriptive versioned User-Agent (not a browser impersonation), as required by Cloudflare for API clients on workers.dev.
- The server must grant access. Sign-up or successful OTP verification alone
  grants no access to shared runs. Revocation and expired sessions are enforced
  server-side. There are no local approval overrides.
- This release does not provide remote run creation, artifact downloads,
  OAuth browser sign-in, production approvals, or other owner actions.
  The current portal API does not provide remote run writes or private artifacts;
  existing authorized agents must use the workflow controller according to
  [agent policy](../AGENTS.md).
- Catch `WorkflowError` for request failures. `HTTPStatusError.status` gives
  the HTTP status, `AuthenticationError` indicates a denied authenticated
  request, and `RateLimitError.retry_after` gives the server delay in seconds
  when supplied. `TransportError` and `ProtocolError` indicate connectivity
  and response validation problems. Errors omit response bodies and secrets.
  Authentication requests must never be retried automatically.

## Develop

```sh
python -m pip install ./sdk
python -m unittest discover -s sdk/tests -v
```

Tests use synthetic passwords, codes and mock responses; they do not send
email or require credentials. No private run data is used. The hosted
portal and its approval logic remain unchanged.
