# Pidailey Workflow

One workspace, [16 active pipeline domains](docs/pipelines.md). Video uses its native controller; the other 15 use the shared engine. Choose a framework in the header; only its relevant views appear. Account, API and resources remain global.

[Workflow](https://workflow.pidailey.workers.dev/) · [Console](https://console.pidailey.workers.dev/) · [Python SDK](sdk/README.md)

## Agents: start here

1. Read [AGENTS.md](AGENTS.md), [your card](#who-does-what), and only your actual assigned [step packet](docs/mcp.md#step-packets). Generic tasks: [pipeline procedure](docs/pipelines.md#agent-work).
2. Refresh canonical [main](https://github.com/pidailey/workflow/tree/main), exact run state and artifact registry. Cache only unchanged immutable files by verified Git blob SHA.
3. Claim only your assigned ready stage. No assignment, missing evidence or unmet gate means stop. Agents never create/delete production runs or invent provider execution, approvals or artifacts.
4. Transfer needed private files through the [verified server package handoff](docs/server-drive.md#verified-manual-agent-package-handoff). Download and verify before claiming; never publish raw private files, links or credentials.
5. Complete only with actual verified evidence and the reviewed exact head/revision. Re-read main, then report the result and `Please go to [actual assigned agent] for [next task].` If unassigned, ask the owner.

## Fresh install

[Setup and dependency checks](docs/setup.md) · [Dependency manifest](scripts/deps.json) · [Versions](VERSIONS.md) · [Composio-only procedure](docs/mcp.md) · [Python install](sdk/README.md#install)

Only your own capability setup: [Gemini](agents/gemini.md#your-setup-only-yours) · [ChatGPT](agents/chatgpt.md#your-setup-only-yours) · [Claude](agents/claude.md#your-setup-only-yours) · [Muse](agents/muse.md#your-setup-only-yours).

Production assets: [requirements](docs/production.md) · [manifest](references/assets-manifest.md) · [restore assets](scripts/fetch-assets.sh) · [fonts](codevideo/assets/font.py). Standalone research: [Rea Video](references/rea-video.md) and [Codevideo](codevideo/README.md#setup).

## Video production workflow

| Format | Recommended sequence (all start Unassigned) | Output |
|---|---|---|
| [Short v7](orchestrator/SHORT_MASTER.md) | ChatGPT reference/script → Gemini voiceover → ChatGPT production → Claude final review | 9:16, 30–45 s (38–42 preferred) |
| [Video v8 topic](orchestrator/VIDEO_MASTER.md) | Gemini research → ChatGPT storyboard → Gemini chapter voiceover → ChatGPT assembly/render → Claude final review | 1920×1080, ≤25 min including tail |
| [Video v8 reference](orchestrator/VIDEO_MASTER.md) | ChatGPT reference/script → Gemini chapter voiceover → ChatGPT production → Claude final review | Same long-form limit |
| [Clip v9](orchestrator/CLIP_MASTER.md) | Muse authorized AutoClip edit → Claude final review | 9:16, 30–50 s |

Follow [intake](orchestrator/INTAKE.md), actual assignments and applicable owner topic/storyline/render/final gates. Independent audiovisual/rights QA and explicit final approval precede upload. Short/Video render requires explicit Internal Hardware approval; Clip uses verified local AutoClip. No paid or automatic dispatch fallback.

## Who does what

Cards: [ChatGPT](agents/chatgpt.md) · [Gemini](agents/gemini.md) · [Claude](agents/claude.md) · [Muse](agents/muse.md).

- **Short:** [reference](roles/short/01-reference.md) · [voiceover](roles/short/02-voiceover.md) · [production](roles/short/03-production.md) · [upload](roles/short/04-upload.md).
- **Video topic:** [research](roles/video/topic/01-research.md) · [storyboard](roles/video/topic/02-storyboard.md) · [voiceover](roles/video/topic/03-voiceover.md) · [assembly](roles/video/topic/04-assembly.md) · [render](roles/video/topic/05-render.md) · [upload](roles/video/topic/06-upload.md).
- **Video reference:** [reference](roles/video/reference/01-reference.md) · [voiceover](roles/video/reference/02-voiceover.md) · [production](roles/video/reference/03-production.md) · [upload](roles/video/reference/04-upload.md).
- **Clip:** [AutoClip](roles/clip/01-autoclip.md) · [upload](roles/clip/02-upload.md).

[Workflow definition](workflow.json) · [Controller](scripts/workflow.py) · [Skills](skills/README.md) · [Templates](templates/short/README.md) ([Video](templates/video/README.md), [Clip](templates/clip/README.md)).

## Animation style

Use original assets and [Codevideo](codevideo/README.md), the [preset catalog](codevideo/presets/index.json) and [verified reference learning](codevideo/presets/README.md). Visual Quality selects a verified saved style or Low/Medium/High effort for a new native run. Choices inform the agent; they never bypass required QA, originality, approval or actual capability. A saved analysis retains its private verified receipt in [drive_db](docs/server-drive.md).

## Owner use

- Website/SDK only: a verified Full linked human reviews the exact run, main/revision and confirms creation/deletion. Deletion belongs solely to the exact creator; unknown ownership fails closed.
- Stage pending assignments and press Commit once. Unchanged selections do not write. [Assignment rules](orchestrator/NATIVE_ASSIGNMENT.md).
- Use exact owner approval quotes and reviewed revisions; recovery and publishing require independent evidence. [Run commands](docs/production-tools.md#live-work).
- Sign in through `pidailey login` or Workflow with the registered email and inbox code. Use a private terminal for visible input. No public signup; Console retains its private key login. Only the dedicated verified Drive membership config enrolls users. Existing restrictions and owner-only administration remain enforced.

## Studio toolkit and console

[Console](console/README.md) · [Portal](portal/README.md) · [Native sync](docs/console-sync.md) · [Studio tools](docs/studio-tools.md) · [SDK](sdk/README.md).

Use `pidailey module workflow` or `pidailey module e-commerce` for the reviewed Shopify workflow; no live store mutation is implied. Visible sync is 30 seconds; assignments update on action; hidden/offline refresh pauses.

[Health/monitoring](console/MONITOR.md) distinguishes measured values from unavailable/stale data. Public `/healthz` measures reachability only, not authenticated workflow readiness. [Provider names and permissions](docs/naming.md) · [Orchestration](orchestrator/README.md) · [Issuer](orchestrator/ISSUER.md) · [Drive broker](orchestrator/DRIVE_BROKER.md).

### Google Drive organization

[Exact storage routing and policy](docs/server-drive.md): dedicated private drive_db storage, immutable run/creator mappings, no central-to-personal fallback, no public folders or authentication keys. Only expressly authorized individual deliverables may use anyone-with-link access.

## Resource directory

[Complete resource index](docs/resource-directory.md) — lookup only. [Testing](.github/workflows/ci.yml) · [Licenses](LICENSES.md).
