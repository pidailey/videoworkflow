# Pidailey Workflow

One workspace, 16 active pipeline domains. Video retains its production controller; the 15 other domains use the shared [pipeline engine and catalog](docs/pipelines.md). Each framework has seven domain-specific views, available even before a run exists. The Workflow portal starts with no selection; use its header chevrons to choose or switch frameworks. Only the chosen workflow’s links appear; account, resource/API and user controls stay global. Portal and Console sign-in and framework views use the native Video dashboard’s compact, responsive visual style with directional navigation transitions. [View functions](docs/pipelines.md#framework-navigation).

## Agents: start here

Read [AGENTS.md](AGENTS.md), **only your own card and the current assigned role**. Choose the correct domain: [generic pipeline tasks](docs/pipelines.md#agent-work) or the native Video/Short/Clip [exact step packet](docs/mcp.md#step-packets). Read the relevant master sections required by your actual assigned packet: [Short v7](orchestrator/SHORT_MASTER.md), [Video v8](orchestrator/VIDEO_MASTER.md) or [Clip v9](orchestrator/CLIP_MASTER.md). Re-read canonical main + run state/registry on each state-dependent check; cache only verified unchanged immutable files by Git blob SHA. Do not scan the resource directory or other agents' tasks. No assignment means stop. Agents never create or delete runs; only a verified Full linked human uses the website or SDK to create, and only the exact creator may delete.

[Gemini](agents/gemini.md) · [ChatGPT](agents/chatgpt.md) · [Claude](agents/claude.md) · [Muse](agents/muse.md)

## Fresh install

Only your capability setup: [Gemini](agents/gemini.md#your-setup-only-yours) · [ChatGPT](agents/chatgpt.md#your-setup-only-yours) · [Claude](agents/claude.md#your-setup-only-yours) · [Muse](agents/muse.md#your-setup-only-yours).

- Local agent checkout and role-scoped checks: [pidailey/workflow (main)](https://github.com/pidailey/workflow/tree/main), [setup](docs/setup.md), [dependency checker](scripts/setup.py), [versions](VERSIONS.md), [dependencies](scripts/deps.json).
- Human website or SDK: [Workflow](https://workflow.pidailey.workers.dev/) · [Python setup](sdk/README.md#install). Only verified human lifecycle controls create/delete runs; agent work begins with an existing assignment.
- Connector without checkout: [Composio procedure](docs/mcp.md). Generic pipeline work: [checkout, commands and GitHub CAS](docs/pipelines.md#agent-work). Keep credentials private.
- Production assets: [requirements](docs/production.md), [manifest](references/assets-manifest.md), [restore assets](scripts/fetch-assets.sh), [fonts](codevideo/assets/font.py).
- Standalone analysis: [Rea Video](references/rea-video.md), [Codevideo setup](codevideo/README.md#setup), [learn/verify](codevideo/presets/README.md). Any agent may study authorized video; production intake (01) requires actual assignment and its schema-specific packet.

## Video production workflow

New Short v7 follows the [global Short master instruction](orchestrator/SHORT_MASTER.md): 01 ChatGPT reference/original script → 02 Gemini voiceover → 03 ChatGPT production → independent actual QA and final owner approval → 04 Claude upload. Target 30–45 seconds, preferably 38–42, 9:16. All locks begin Unassigned; actual confirmed assignment, owner gates, evidence and artifact verification are still required.

New [long-form Video v8](orchestrator/VIDEO_MASTER.md): landscape 1920×1080, maximum 25 minutes (1500 s including every frame, pause and tail); immutable topic route (Gemini research → ChatGPT storyboard → Gemini chapter voiceover → ChatGPT assembly → ChatGPT render → Claude upload) or reference route (ChatGPT actual reference/script → Gemini chapter voiceover → ChatGPT production → Claude upload). Exact owner topic/storyline/render/final gates and independent actual QA are required; no automatic assignment or dispatch.

New [Clip v9](orchestrator/CLIP_MASTER.md): Muse handles the whole verified rights-authorized AutoClip edit and playable 30–50 second vertical result using the repo-approved Pidailey AutoClip skill. Claude handles only the final explicitly authorized upload after independent audiovisual/rights review. All stages begin Unassigned.

[Intake](orchestrator/INTAKE.md): select Short, Video (topic or reference route), or Clip, then the authorized topic/source. Reference analysis and source/rights checks require actual evidence before the relevant owner checkpoint. No automatic assignment. Only these native schemas are supported.

**Run creation:** in Runs, select Create run, enter a Run ID, choose Short/Video/Clip and Original (Topic) or Reference (YouTube URL). The exact reviewed intake and confirmation remain required.

**Assignments:** all steps start Unassigned. Approved Full can stage pending shared assignments locally, then press Commit once to publish all changes atomically against the reviewed GitHub main and revision; unchanged selections do not write. Selected agent works in its own chat, checks fresh state and claims only ready assigned work. Assignment persists until explicitly changed; it is not automated execution or a claim. Read-only cannot write; None is denied. Assignments lists only real runs. The four supported agents can be selected for pending stages; recommended ordering is guidance, not a dispatch or capability grant. [Assignment policy](orchestrator/NATIVE_ASSIGNMENT.md).

After verified completion: useful result + links, then `Please go to [actual assigned agent] for [next task].` Verify latest canonical handoff; if Unassigned, ask the owner. Keep required approvals, evidence gaps, errors and upload confirmation; full report stays in its file.

## Who does what

Read **only your assigned role** (the controller packet determines current schema, format, prerequisites, skills and evidence), not every link.

New Short v7 roles: [01 ChatGPT reference/script](roles/short/01-reference.md), [02 Gemini voiceover](roles/short/02-voiceover.md), [03 ChatGPT production](roles/short/03-production.md), [04 Claude upload](roles/short/04-upload.md).

New Video v8 topic route: [01 Gemini research](roles/video/topic/01-research.md) · [02 ChatGPT storyboard](roles/video/topic/02-storyboard.md) · [03 Gemini voiceover](roles/video/topic/03-voiceover.md) · [04 ChatGPT assembly](roles/video/topic/04-assembly.md) · [05 ChatGPT render](roles/video/topic/05-render.md) · [06 Claude upload](roles/video/topic/06-upload.md).

New Video v8 reference route: [01 ChatGPT reference/script](roles/video/reference/01-reference.md) · [02 Gemini voiceover](roles/video/reference/02-voiceover.md) · [03 ChatGPT production](roles/video/reference/03-production.md) · [04 Claude upload](roles/video/reference/04-upload.md).

New Clip v9: [01 Muse AutoClip](roles/clip/01-autoclip.md) · [02 Claude upload](roles/clip/02-upload.md).

[Current workflow](workflow.json) · [Controller](scripts/workflow.py) · [Skills](skills/README.md) · [Short](templates/short/README.md) · [Video](templates/video/README.md) · [Clip](templates/clip/README.md)

## Animation style

[Codevideo](codevideo/README.md) · [Style and motion catalog](codevideo/presets/index.json) · [Reference learning and verification](codevideo/presets/README.md). Use original assets; assigned reference intake passes the same verified style/motion/palette/caption evidence through its schema-specific packet to production. [Style library](codevideo/presets/README.md#style-library).

## Owner use

- **Create/delete:** the human signs in to the [website](portal/README.md) or [Python SDK](sdk/README.md), chooses the framework and exact run, reviews main/revision and confirms. Creation requires a verified Full linked Drive identity, uses the selected template (Short v7, Video v8 topic/reference or Clip v9 for Video), and starts every layer Unassigned. Only the exact verified creator ID can delete; unknown legacy ownership fails closed. No agent controller lifecycle or direct Git write workaround.
- Stage pending live assignments in Full Console/Workflow, then press Commit once. Unchanged selections do not write; conflicts require fresh review before retry.
- Handoff: `python3 scripts/workflow.py handoff --run R --expect-revision N` after fetching exact current run. [Live runner](docs/production-tools.md#live-work).
- Approve with exact owner quote and reviewed revision. For Short v7 03 and Video v8 topic 05/reference 03, record explicit owner approval of **Internal Hardware** (`--backend internal`) before claim/render. Verify actual authorized available local dependencies and inputs; no paid or remote fallback. Clip uses local AutoClip without a render-backend choice.
- Recovery/rejection and final upload require independent actual owner approvals. [Full policy](AGENTS.md).

## Studio toolkit and console

[Console](console/README.md) · [Workflow portal](portal/README.md) · [Native sync](docs/console-sync.md) · [Studio tools](docs/studio-tools.md) · [Python SDK](sdk/README.md). Use `pidailey module workflow` for 15 workflow frameworks or `pidailey module e-commerce` for Shopify. The E-commerce workflow prepares reviewed tasks; no Shopify connection or live store changes are implied. The SDK has guided terminal navigation and secure remembered sessions. Sign in with `pidailey login`: enter the verified registered email, then the six-digit inbox code. Entries are visible; use a private, unrecorded terminal. Workflow has no signup, password, auth-file upload or written-key login. Console retains its separate private key authentication. Only verified private connections in the dedicated Drive Auth Config are eligible, independent of the separate For You connector. New connections provision automatically and default Full Workflow access after verified email and inbox-code authentication; no routine acceptance step. The sole verified owner administers access, and existing restrictions/revocations survive reconciliation. Normal visible workflow refresh 30s; saved assignment refresh is action-based, hidden/offline pauses. Manual canonical write uses server-side GitHub credential and explicit revision-checked confirmation. The Platform consolidation targets the single `backend` project; see [provider names and boundaries](docs/naming.md) for exact Config labels and independent verification requirements.

**Uptime monitoring:** Console and Workflow have a minimal public `/healthz` response (GET/HEAD only), while House uses its public page. UptimeRobot checks these endpoints every five minutes. The existing API Monitor UptimeRobot card and Resource Monitor show verified uptime, response time and incident observations when an authorized provider read succeeds. The new `uptimerobot_analytics` exact-account cutover must be independently verified before relying on it. Detailed provider reads happen only on visible monitoring views with a shared, bounded five-minute observation cache; no new Worker, cron, paid feature or public secret is required. Pending/unavailable data is not treated as healthy. Edge health is reachability, not proof of authenticated workflow execution or dependencies.

[Private orchestration](orchestrator/README.md) is a planning/queue boundary, not proof of provider execution. Actual automated provider receipt issuer and [Drive broker](orchestrator/DRIVE_BROKER.md) need authorized integration. No paid or fake fallback. [Issuer](orchestrator/ISSUER.md).

### Google Drive organization

Use the exact [run storage mapping](docs/server-drive.md). Central `pidailey-server` storage requires independent verification of its existing provider lineage before cutover to `google_db`; existing legacy runs retain their mapped creator-account child. Only intended approved individual deliverables may be anyone-with-link viewers; roots, private assets and authentication keys stay private. Only the exact verified creator can authorize deletion or repair; no central-to-legacy fallback. [Rules](docs/console-sync.md).

## Resource directory

[Complete resource index](docs/resource-directory.md) — lookup only. [Testing](.github/workflows/ci.yml) · [Licenses](LICENSES.md).
