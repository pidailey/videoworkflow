# Pidailey Workflow

## Agents: start here

Read [AGENTS.md](AGENTS.md), **only your own card and the current assigned role**, then the [exact step packet](docs/mcp.md#step-packets). Re-read canonical main + run state/registry on each state-dependent check; cache only verified unchanged immutable files by Git blob SHA. Do not scan the resource directory or other agents' tasks. No assignment means stop.

[Gemini](agents/gemini.md) · [ChatGPT](agents/chatgpt.md) · [Claude](agents/claude.md) · [Muse/Subhajit](agents/muse.md)

## Fresh install

Only your capability setup: [Gemini](agents/gemini.md#your-setup-only-yours) · [ChatGPT](agents/chatgpt.md#your-setup-only-yours) · [Claude](agents/claude.md#your-setup-only-yours) · [Muse](agents/muse.md#your-setup-only-yours).

- Checkout: [setup](docs/setup.md), [dependency checker](scripts/setup.py), [versions](VERSIONS.md), [dependencies](scripts/deps.json).
- Connector without checkout: [Composio procedure](docs/mcp.md). Keep credentials private.
- Production assets: [requirements](docs/production.md), [manifest](references/assets-manifest.md), [restore assets](scripts/fetch-assets.sh), [fonts](codevideo/assets/font.py).
- Standalone analysis: [Rea Video](references/rea-video.md), [Codevideo setup](codevideo/README.md#setup), [learn/verify](codevideo/presets/README.md). Any agent may study authorized video; production intake (01 in v6; 05 in earlier runs) requires assignment.

## Production workflow

V6 [01 Intake](orchestrator/INTAKE.md): format first (short, landscape video ≤20m, rights-cleared clip), then topic or YouTube link. Intake is required, with real Rea Video analysis and verified controls for animation references, rights/source checks for clip footage. No automatic assignment.

**V5–v6:** all steps start Unassigned. Approved Full can explicitly save/clear a pending shared manual handoff on exact current GitHub main and revision; unchanged saves do not write. Selected agent works in its own chat, checks fresh state and claims only ready assigned work. Assignment persists until explicitly changed; it is not automated execution or a claim. Read-only cannot write; None is denied. Private drafts are separate. [Assignment policy](orchestrator/NATIVE_ASSIGNMENT.md). V2–v5 retain their original IDs and graphs; v2–v4 retain historical assignment rules.

After verified completion: useful result + links, then `Please go to [actual assigned agent] for [next task].` Verify latest canonical handoff; if Unassigned, ask the owner. Keep required approvals, evidence gaps, errors and upload confirmation; full report stays in its file.

## Who does what

Read **only your assigned role** (the controller packet determines current format, prerequisites, skills and evidence), not every link.

| ID | Role |
|---|---|
| 01 | [Reference / Intake](roles/v6/01-reference.md) |
| 02 | [Research](roles/v6/02-researcher.md) |
| 03 | [Hooks](roles/v6/03-hook.md) |
| 04 | [Script / clip plan](roles/v6/04-script.md) |
| 05 | [Critic](roles/v6/05-critic.md) |
| 06 | [Art](roles/06-art.md) |
| 07 | [Voice](roles/07-voice.md) |
| 08 | [Motion](roles/08-motion.md) |
| 09 | [Render & QA](roles/09-render-qa.md) |
| 10 | [Packaging](roles/10-package.md) |
| 11 | [Quality check](roles/11-quality-check.md) |
| 12 | [Upload](roles/12-upload.md) |

[Current workflow](workflow.json) · [Historical v2–v5 graph](workflow-v5.json) · [Controller](scripts/workflow.py) · [Skills](skills/README.md) · [Short](templates/short/README.md) · [Video](templates/video/README.md) · [Clip](templates/clip/README.md)

## Animation style

[Codevideo](codevideo/README.md) · [Style and motion catalog](codevideo/presets/index.json) · [Reference learning and verification](codevideo/presets/README.md). Use original assets; assigned reference intake hands the same pinned style/motion/palette/caption evidence to art, motion and rendering. [Style library](codevideo/presets/README.md#style-library).

## Owner use

- Initialize: `python3 scripts/workflow.py init --run R --format short|video|clip --topic "<confirmed topic>" --brief "..." --owner-authorized --quote "<exact words>"`. Short/video choose `--reference URL` without a topic, `--direction original|default` or `--direction saved --selection FILE`; video may specify minutes. No v5/v6 --agent. In v6 explicitly select the 01 intake agent after authorized initialization.
- Assign pending live steps in Full Console/Workflow; apply/remove once per explicit change. Unchanged assignments never repeat GitHub writes or idle assignment polling.
- Handoff: `python3 scripts/workflow.py handoff --run R --expect-revision N` after fetching exact current run. [Live runner](docs/production-tools.md#live-work).
- Approve with exact owner quote and reviewed revision. Render: **Internal Hardware** or **Better Colab MCP**, then [status card](references/render-status-card.html) before claim/render. Colab requires verified authorized entitlement/local setup.
- Recovery/rejection and final upload require independent actual owner approvals. [Full policy](AGENTS.md).

## Studio toolkit and console

[Console](console/README.md) · [Workflow portal](portal/README.md) · [Native sync](docs/console-sync.md) · [Studio tools](docs/studio-tools.md) · [Python SDK](sdk/README.md). Normal visible workflow refresh 30s; saved assignment refresh is action-based, hidden/offline pauses. Manual canonical write uses server-side GitHub credential and explicit revision-checked confirmation. Historical runs remain supported.

[Private orchestration](orchestrator/README.md) is a planning/queue boundary, not proof of provider execution. Actual automated provider receipt issuer and [Drive broker](orchestrator/DRIVE_BROKER.md) need authorized integration; [Better Colab](docs/colab.md) live execution requires genuine entitlement. No paid or fake fallback. [Issuer](orchestrator/ISSUER.md).

### Google Drive organization

Use exact private account's `subhajit-workflow/<run-id>/`. Never touch root authentication key; trash only a verified owner-deleted run's managed child. [Rules](docs/console-sync.md).

## Resource directory

[Complete resource index](docs/resource-directory.md) — lookup only. [Testing](.github/workflows/ci.yml) · [Licenses](LICENSES.md).
