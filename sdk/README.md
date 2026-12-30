# Pidailey Workflow Python package

Created by **Subhajit Maji**. Python 3.10+ SDK and guided CLI for [Workflow](https://workflow.pidailey.workers.dev/). The server, not the package, grants access and validates current roles. The SDK never dispatches agents.

## Install

```sh
python -m pip install --upgrade pidailey
python -m pidailey_workflow version
pidailey
```

The single distribution includes `pidailey_workflow`, the `pidailey` and
`pidailey-workflow` executables and the native OS keyring dependency. Use
`python -m pidailey_workflow` if the executables are not on PATH (including
iPhone terminals). Verify the installed release with `python -m pip show pidailey`;
use `python -m pip install --upgrade ./sdk` from an exact reviewed source checkout.

To migrate an old split-package installation, use a clean environment or run
`python -m pip uninstall pidailey pidailey-workflow subhajit-workflow` **before**
reinstalling `pidailey`. Do not keep or uninstall legacy packages alongside an
installed consolidated release; shared files may be removed. Reinstall if needed.

## A friendlier terminal

`pidailey` opens the guided menu in a real terminal; Enter opens the workspace.
The compact animated logo and waiting indicators represent actual operations;
limited terminals show a static logo. Menus expose Runs, agents and scoped
commands. Noninteractive launch retains:

```text
Installation complete.
Python package created by Subhajit Maji.
```

Set `PIDAILEY_REDUCED_MOTION=1`, `NO_COLOR=1` or `PIDAILEY_OUTPUT=json`
for reduced motion, no colors or JSON respectively. Redirected output uses no
terminal escape sequences. The CLI needs no graphical desktop.

## Module help

```sh
pidailey module list
pidailey module workflow
pidailey module workflow video
pidailey module workflow education help
pidailey module e-commerce
pidailey module e-commerce shopify help
pidailey account help
```

There are 15 Workflow frameworks and Shopify under E-commerce (canonical ID
`e-commerce`), 16 total. Direct retained framework commands remain compatible.
Shopify is planning-only, not direct storefront/orders/payments. Retired names
do not remap historical runs. For new runs use Research for knowledge, Data
Analysis for BI, Marketing for social/SEO, Documents for localization and Projects
for productivity. See the [domain catalog](https://github.com/pidailey/workflow/blob/main/docs/pipelines.md#domains).

`pipeline-resolve REQUEST` resolves exact documented names/synonyms without
sign-in; it neither creates nor dispatches. “Start educational workflow” maps to
Education and “start music workflow” to Audio; ambiguity is rejected.

## Video and account commands

Sign in using `pidailey login` with your registered Email and six-digit inbox
CODE. Both are visible on the terminal: avoid recording/sharing, and never pass a
code as a command argument. No signup, password or key file. Unavailable accounts
return `INVALID_CREDENTIALS` without exposing their details. Sign-in/verification
requests are never retried; for a timeout check your inbox and `pidailey readiness`
(public connectivity only, no email).

The CLI remembers only the current HTTPS session in supported Windows Credential
Locker, macOS or compatible Apple iOS/iPadOS Keychain, or Linux Secret Service.
The session has a fixed seven-day maximum; commands recheck expiry, revocation and
roles. Without a supported credential store, the session is in-memory and revoked
on exit. No plaintext cache, email or code is saved. Set
`PIDAILEY_NO_REMEMBER=1` for a temporary session without reading/replacing a
remembered one. Exit retains a valid remembered session; Sign out or
`pidailey logout` revokes and removes it.

Prefix the following commands with `pidailey`:

| Read / general | Purpose |
|---|---|
| `help`, `version`, `readiness`, `login`, `logout` | Local help/version, sign-in and session |
| `account workspace` | Approved workspace and native run summaries |
| `video list-runs`, `video run RUN`, `video status RUN` | Native run status |
| `video assignments [RUN]` | Recorded assignments and step states |
| `video plan RUN` | Own plan and exact live-source review |
| `account resources` | Authorized aggregate monitor (Full only) |
| `account users [all] [CURSOR]` | Verified owner only; paginated accounts |

Read-only users can inspect shared runs, recorded assignments and own plans.
Full access adds resources, reviewed private planning and manual handoffs;
verified linked creators can create runs and delete only their own.
Historical creator labels may be Unknown. Only the Workflow owner can administer
accounts. None, pending and revoked accounts cannot access operational data.
The separate private Console retains master/Drive authentication.

### Plan and user management

| Full-access, confirmed Video command | Effect |
|---|---|
| `video draft short` | `draft-current-short-v7` |
| `video draft video --route topic` | `draft-current-video-v8-topic` |
| `video draft video --route reference` | `draft-current-video-v8-reference` |
| `video draft clip` | `draft-current-clip-v9` |
| `video assign RUN STEP AGENT PLAN_REV SOURCE_REV [--source-review REVIEW]` | Private shadow choice |
| `video assign-live RUN STEP AGENT SOURCE_REV SOURCE_REVIEW` | Canonical manual assignment or `Unassigned` to clear |

Drafts are separate all-Unassigned private plans, not shared runs. Current
Video v8 requires its explicit immutable route. Use `plan RUN` for the actual
graph, eligible agent and reviewed `plan_revision`, `source_revision` and, for
live-source choices, `source_review`; never guess. The shadow planner cannot
assign canonically, access artifacts, start production or approve changes.
Canonical manual assignment requires a pending shared step,
`manual_available`, exact-head publication and fresh Full access. The websites
can batch choices via Commit; the SDK supports a confirmed single-role action.
Both ask `CONFIRM`, never authorize execution or dispatch, and require fresh
review after conflicts or uncertain outcomes.

| Sole-owner confirmed command | Effect |
|---|---|
| `account restore ID REV ROLE` | Restore previously revoked account |
| `account set-user-access ID REV ROLE` | Update approved account role |
| `account revoke-user ID REV` | Revoke account and its sessions |

Roles: `full`, `read_only`, `none`. Review the current target and revision from
`users all` (or its returned `next` cursor). Registered accounts onboard
automatically; pending `awaiting_key` rows have no active session. The owner is
protected against demotion/revocation; authority is refreshed after each change.

## Generic pipeline domains

Use prefix `pidailey module workflow education` (replace `education` with
another non-video framework ID, or use `pidailey module e-commerce shopify`).

| Command | Purpose |
|---|---|
| `list-runs`, `definition`, `run RUN`, `status RUN` | Scoped catalog and run |
| `view RUN VIEW` or `VIEW RUN` | Agents, recovery, quality, handoffs, review, analytics, reports |
| `report RUN STEP` | SHA-256 verified report |
| `create RUN OBJECTIVE INPUTS_JSON --public-safe` | Reviewed new run |
| `delete RUN` | Delete only creator-owned run |
| `repair-list`, `repair-drive RUN [--creation-instance ID]` | Reviewed managed storage repair |
| `assign RUN REVISION CHANGES_JSON` | Batch reviewed assignment |
| `claim RUN REVISION STEP AGENT` | Record actual manual claim |
| `complete RUN REVISION STEP AGENT REPORT --public-safe` | Record actual completion |
| `approve RUN REVISION STEP QUOTE --public-safe` | Record exact owner's approval |
| `release RUN REVISION STEP AGENT` | Recover claim; retain agent, clear stale approval |

Only Builder accepts `--definition-json JSON`; see [custom definitions](https://github.com/pidailey/workflow/blob/main/docs/pipelines.md#builder-custom-definitions), [agent work](https://github.com/pidailey/workflow/blob/main/docs/pipelines.md#agent-work)
and [owner run lifecycle](https://github.com/pidailey/workflow/blob/main/docs/pipelines.md#owner-run-lifecycle).

## Native run lifecycle

```sh
pidailey video create RUN short TOPIC BRIEF --public-safe
pidailey video create RUN video TOPIC BRIEF --route topic --minutes 8 --public-safe
pidailey video create RUN video TOPIC BRIEF --route reference --reference URL --public-safe
pidailey video delete RUN
pidailey video repair-list
pidailey video repair-drive RUN [--creation-instance ID]
```

Other native options: `clip` format; `--reference URL` for reference Short/Clip;
`--direction original|default` for eligible non-reference Short/Video;
`--minutes 1..25` for Video only. Reference Short uses an empty topic.
Create/Delete for all frameworks require verified creator identity, exact
current head/revision and displayed confirmation phrase. Create/approve/complete
require `--public-safe` (Python `public_safe=True`). Git is public: never include
credentials, private information, unpublished material or raw private metrics.
Only owner-authorized quotes and public-safe opaque references belong there.

A verified Git change with pending storage is not a reason to repeat the Git
mutation. Up to four storage-only continuations are permitted only after an
explicit healthy acknowledgment matching the same scope. Generic pending or
ambiguous outcomes require fresh review, not a blind retry. Deleted run repairs
use the exact instance returned by deletion or `repair-list`. No provider
credentials, folder IDs or upload URLs are needed. See [server storage](https://github.com/pidailey/workflow/blob/main/docs/server-drive.md).

### Private agent packages

Authenticated creators can use `pidailey handoff-put` and `pidailey handoff-get`
for native Short, Video and Clip only. The exact current run instance, reviewed
head/revision, checksum and producer claim epoch bind the package. Upload and
independent readback must attest the same epoch. See [verified package handoff](https://github.com/pidailey/workflow/blob/main/docs/server-drive.md#verified-manual-agent-package-handoff)
for exact syntax, limits and recovery; raw private URLs/credentials never enter Git.

### Visual Quality

```sh
pidailey video visual-styles
pidailey video save-style RUN "Rea Video"
pidailey video create RUN short TOPIC BRIEF --effort high --public-safe
pidailey video create RUN short TOPIC BRIEF --saved-style STYLE_ID --public-safe
```

The guided creation menu offers Default, Low, Medium, High and Saved style
(except saved style for source-only Clip). Effort is guidance, not a model,
compute allocation or automatic render setting. Saved styles are creator-private
and require a reviewed, completed reference analysis. Saving uses the exact
instance, head and revision without changing the run; creating pins the validated
controls and digest. Existing approvals are unchanged. See [Visual Quality](https://github.com/pidailey/workflow/blob/main/docs/production.md#visual-quality)
and [private reusable styles](https://github.com/pidailey/workflow/blob/main/docs/server-drive.md#reusable-analyzed-visual-styles).

## Python API

```python
from pidailey_workflow import WorkflowClient

client = WorkflowClient()
challenge = client.begin_login(input("Email: "))
client.verify(challenge["challenge"], input("CODE: ").strip())
try:
    print(client.list_runs())
    print(client.assignments())
finally:
    client.logout()
```

The Python API uses an in-memory session unless the calling application manages
it. Equivalent methods:

- **Reads:** `workspace()`, `list_runs()`, `assignments(name=None)`, `resources()`,
  `pipelines()`, `pipeline_run(pipeline,run)`, `run_lifecycle()`,
  `assignment_plan(run)`.
- **Lifecycle:** `create_video_run(..., expected_head=..., public_safe=True, confirmed=False)`,
  `create_pipeline_run(..., expected_head=..., public_safe=True, confirmed=False)`,
  `delete_run(..., expected_head=..., expected_revision=..., confirmed=False)`,
  `repair_run_drive(..., creation_instance=..., expected_head=..., expected_revision=..., confirmed=False)`.
- **Assignments/approvals:** `assign_pipeline_agents(..., expected_revision=..., confirmed=False)`,
  `claim_pipeline_step`, `complete_pipeline_step`, `approve_pipeline_step`;
  `create_assignment_draft(format, route=..., confirmed=False)`,
  `assign_agent(run, assignment_id, agent_id, expected_plan_revision=..., expected_source_revision=..., expected_source_review=..., confirmed=False)`,
  `assign_live_agent(run, assignment_id, agent_id, expected_source_revision=..., expected_source_review=..., confirmed=False)`.
  Only supply a source review for a live private plan; use `None` to clear a
  canonical assignment. Copy exact review fields from `assignment_plan(run)`.
- **Account owner:** `list_users(status, after=...)`,
  `update_user(account_id, revision=..., action=..., access=..., confirmed=False)`.
  Omit access for revoke; require current `can_admin_users`.
- **Private packages:** `handoff_put`, `handoff_get` (same verified contracts as CLI).
- **Visual Quality:** `visual_styles()`, `save_visual_style(run, creation_instance, expected_head, expected_revision, name, confirmed=False)`,
  `create_video_run(..., visual_quality={"mode":"effort","level":"high"})` or
  `visual_quality={"mode":"saved_style","style_id":STYLE_ID}`.

Pass literal `confirmed=True` only after actual human review. All operations use
the approved portal and a versioned User-Agent, never simulate a browser, claim
model telemetry or weaken authentication.

## Errors and development

Catch `WorkflowError` for request/role failures; `HTTPStatusError.status`
identifies HTTP status, and `RateLimitError.retry_after` the delay when present.
Tests use mock responses and synthetic credentials, not live account writes.

```sh
python -m pip install ./sdk
python -m unittest discover -s sdk/tests -v
```
