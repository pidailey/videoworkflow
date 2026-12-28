# Pidailey

Official short-name installer for the Pidailey Workflow Python package.

```sh
python -m pip install pidailey
pidailey
pidailey help
pidailey login
```

An installation includes the exact tested implementation, `pidailey-workflow==1.3.0`.
The original command `pidailey-workflow` and module invocation
`python -m pidailey_workflow` continue to work.

```python
from pidailey_workflow import WorkflowClient
```

The `pidailey` distribution contains no duplicate runtime modules. It declares
the implementation as a dependency and adds the shorter console command.
Authentication and owner-approved access restrictions are enforced by the existing
Workflow portal; installation does not create or approve an account.

See [SDK documentation](https://github.com/pidailey/videoworkflow/tree/main/sdk)
for API methods, login, resources, and the role-specific commands.

Created by Subhajit Maji.
