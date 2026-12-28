# Pidailey Workflow

## Agents: start here

[Fresh install](#fresh-install) only for setup. [Choose the task first](AGENTS.md#choose-the-task-first); active run: own card + [step-specific packet](docs/mcp.md#step-packets). Directory is lookup-only.

Standalone study: any agent, [Rea Video](references/rea-video.md), [Codevideo setup](codevideo/README.md#setup), [learning and verification](codevideo/presets/README.md). Production uses assigned [05](roles/05-reference.md) only.

[Roles and skills](#who-does-what) · [Codevideo](#shared-animation-style) · [Owner commands](#owner-use) · [Resource directory](#resource-directory) · [Studio](#studio-toolkit-and-console)

## Fresh install

Own card/capability setup only; private keys stay local. No v5 assignment implied.

| Agent | Instructions | Setup |
|---|---|---|
| Gemini | [Gemini card](agents/gemini.md) | [Capability setup](agents/gemini.md#your-setup-only-yours) |
| ChatGPT | [ChatGPT card](agents/chatgpt.md) | [Capability setup](agents/chatgpt.md#your-setup-only-yours) |
| Claude | [Claude card](agents/claude.md) | [Capability setup](agents/claude.md#your-setup-only-yours) · [Setup script](scripts/setup-claude.sh) |
| Muse/Subhajit | [Muse card](agents/muse.md) | [Capability setup](agents/muse.md#your-setup-only-yours) |

- **With a checkout** use [setup instructions](docs/setup.md), the [dependency checker](scripts/setup.py), [dependency versions](scripts/deps.json) and [pinned upstreams](VERSIONS.md).
- **With a connector** follow [GitHub without a checkout](docs/mcp.md) and the [Codevideo connector procedure](codevideo/presets/README.md#github-through-composio) for video analysis.
- **For production** see [production requirements](docs/production.md), [asset manifest](references/assets-manifest.md), [asset restoration](scripts/fetch-assets.sh), [font restoration](codevideo/assets/font.py) and [logo](assets/Pidailey-logo.png.b64).
- **For video analysis** install [Rea Video](references/rea-video.md#install-isolated-per-machine) from the [pinned source](https://github.com/JuneYaooo/rea-video/tree/f5226aeb83968d03dc2f6a557e119accb34c44e9). The [learning command](codevideo/presets/README.md#one-command-after-setup) needs GitHub write access.

Installation-only: use the exact [reply](AGENTS.md#how-to-talk). Otherwise complete the assigned task.

## Production workflow

Owner creates a v5 run with every active step unassigned. An approved Full Access account may explicitly confirm a pending canonical manual external assignment on the exact current head/revision. The selected agent works from its own chat after a fresh GitHub check and explicit claim; this handoff is durable, not a provider API capability. Automated assignments still require a separate trusted capability receipt; the provider issuer is not wired. Never infer a default or use a draft as live work. Existing v2–v4 runs retain their original recorded assignment rules.

Short/video require explicit visual direction (reference, saved style, original or defaults); creative reference precedes research. Clips use rights-cleared existing footage and a separate six-step graph. Owner approves topic, storyline, render backend (short/video), and final upload. The assigned 09 agent shows the recorded backend card before claim/render. The assigned 12 agent presents the checked video and offers download/upload/both; download alone leaves upload open. Explicit upload words and exact scheduled date/time/timezone are required.

## Who does what

The [workflow definition](workflow.json) defines steps and gates, not automatic v5 assignments. Follow your actual recorded assignment, [controller](scripts/workflow.py), [manual assignment policy](orchestrator/NATIVE_ASSIGNMENT.md), [skills](skills/README.md) and live packet. No assignment means stop.

| Role | Formats | Resources |
|---|---|---|
| [01 Research](roles/01-researcher.md) | All | [Topic research](skills/yt_viral/SKILL.md) · [Shorts](skills/vyral_youtube_shorts/SKILL.md) · [Clips](skills/clip/SKILL.md) |
| [02 Hooks](roles/02-hook.md) | Short/video | [Script](skills/yt_script/SKILL.md) · [Hooks](skills/vyral_hooks/SKILL.md) |
| [03 Script or clip plan](roles/03-script.md) | All | [Script](skills/yt_script/SKILL.md) · [Short form](skills/vyral_short_form/SKILL.md) · [Clips](skills/clip/SKILL.md) |
| [04 Critic](roles/04-critic.md) | Short/video | [Retention](skills/yt_retention/SKILL.md) · [Script](skills/yt_script/SKILL.md) |
| [05 Reference](roles/05-reference.md) | Short/video | [Learning](codevideo/presets/README.md) · [Handoff](codevideo/presets/README.md#production-handoff) |
| [06 Art](roles/06-art.md) | Short/video | [Animation](skills/short/SKILL.md) · [Art plan](codevideo/examples/plan.json) |
| [07 Voice](roles/07-voice.md) | Short/video | [Voice setup](agents/gemini.md#your-setup-only-yours) |
| [08 Motion](roles/08-motion.md) | Short/video | [Animation](skills/short/SKILL.md) · [Timing](codevideo/motion/timeline.mjs) |
| [09 Render and QA](roles/09-render-qa.md) | All | [FFmpeg](skills/ffmpeg_skill/SKILL.md) · [Animation](skills/short/SKILL.md) · [Clips](skills/clip/SKILL.md) |
| [10 Packaging](roles/10-package.md) | All | [Packaging](skills/yt_package/SKILL.md) · [Captions](skills/vyral_captions_and_ctas/SKILL.md) |
| [11 Quality check](roles/11-quality-check.md) | All | [Production checks](docs/production.md) |
| [12 Upload](roles/12-upload.md) | All | [Approval policy](AGENTS.md) · [Drive folders](docs/mcp.md#managed-drive-folder-convention) |

## Shared animation style

[Codevideo](codevideo/README.md): shared rigs, camera/gesture controls, analysis, word-timed plan and examples. New work has original cast, settings, art and motion. Follow [handoff row](codevideo/README.md#handoffs); supplied reference activates 05.

Standalone study: [one learning procedure](codevideo/presets/README.md), test/index/verify controls on main. [Catalog](codevideo/presets/index.json) retains shared defaults; footage and full reports stay private.

Format notes live in [Short](templates/short/README.md), [Video](templates/video/README.md) and [Clip](templates/clip/README.md).

| Task | Direct links |
|---|---|
| Analyze and store | [Study guide](codevideo/README.md#visual-research) · [Learning command](codevideo/learn.py) · [Rea adapter](codevideo/analysis/rea.py) · [Extractor](codevideo/analysis/extract.py) · [Study notes](codevideo/analysis/README.md) · [Benchmark](codevideo/analysis/benchmark.json) |
| Find and apply presets | [Catalog](codevideo/presets/index.json) · [Reuse](codevideo/presets/README.md#reuse) · [Resolver](codevideo/presets/catalog.mjs) · [Test renders](codevideo/presets/verify.mjs) |
| Default controls | [Motion library](codevideo/motion/learned/) · [Default motion](codevideo/motion/learned/motion-0708975ed38fb9b0.json) · [Style library](codevideo/styles/learned/) · [Default style](codevideo/styles/learned/style-8eac53b09642abad.json) |
| Draw original art | [Style guide](codevideo/styles/README.md) · [Ink settings](codevideo/styles/ink.json) · [Assets](codevideo/assets/) · [Character rig](codevideo/assets/actor.mjs) · [Layers](codevideo/assets/layers.mjs) |
| Animate | [Episode guide](codevideo/README.md#building-a-new-episode) · [Motion](codevideo/motion/) · [Curves](codevideo/motion/curves.mjs) · [Scene](codevideo/motion/scene.mjs) · [Camera and stage](codevideo/motion/stage.mjs) · [Plan checker](codevideo/check.mjs) |
| Try examples | [Sample plan](codevideo/examples/plan.json) · [Word alignment](codevideo/examples/alignment.json) · [Demo](codevideo/examples/demo.mjs) · [Worlds](codevideo/examples/worlds.mjs) · [Frame sheets](codevideo/examples/proof.mjs) |
| Verify | [Kit tests](codevideo/tests/kit.test.mjs) · [Preset tests](codevideo/tests/presets.test.mjs) · [Render tests](codevideo/tests/render.test.mjs) |

## Style library

Owner Console Video review or private desk Styles: preview/mix/export. [Library guide](codevideo/presets/README.md#style-library), [catalog manager](codevideo/library.py).

## Owner use

New Shorts/Videos: [Muse-first intake and reference-style pin](orchestrator/INTAKE.md). Ask original/manual or reference first; reference analysis and verified publication must precede topic confirmation, then recommend Gemini research. Recommendations never assign, claim, probe or dispatch. Claude is suggested only for 04 critic and optional 11 QA.

- Initialize: `python3 scripts/workflow.py init --run R --format short|video|clip --brief "..." --owner-authorized --quote "<exact owner words>"`. For short/video use `--reference URL`, `--direction saved --selection FILE`, `--direction original` or explicit `--direction default`; video can set `--minutes N`. No `--agent` on v5 init.
- Prepare reviewed automated intent (read-only): `python3 scripts/workflow.py assignment-intent --run R --step STEP --agent AGENT --owner-authorized --quote "<exact owner words>" --expect-head SHA --expect-revision N`. `assign` requires the same inputs plus a genuine private `--receipt-file`. The provider issuer is not configured: no fabricated receipts, no automatic fallback. For manual external handoff use the Full Access live-run assignment control (requires the configured trusted publisher); the manual receipt and intent mode are separate. See [native assignment](orchestrator/NATIVE_ASSIGNMENT.md).
- `python3 scripts/workflow.py next --run R` reports current readiness; unassigned means owner selection required.
- Approve: `python3 scripts/workflow.py approve --run R --gate topic|storyline|final --owner-authorized --quote "<exact words>" --expect-revision N`; render gate also requires `--backend internal|better_colab_mcp`. Better Colab MCP is conditional on authorized local setup and entitlement, not a free cloud execution promise.
- Recovery/rejection/finish require owner authorization, fresh revision and controller evidence. Legacy v2–v4 only: recorded covers via `reassign`; never use old defaults/cover to assign v5.
- The private shadow orchestrator is deployed with public routes/previews disabled; portal and Console planner gateways are deployed. No live provider execution or automatic assignment. Both the [private native receipt issuer](orchestrator/ISSUER.md) and [Drive artifact broker](orchestrator/DRIVE_BROKER.md) have code and synthetic tests only: real provider accounts, verified capability/administrative authority, and exact Drive account/folder OAuth mapping remain unconfigured. See [Orchestrator](orchestrator/README.md) and [canonical bridge](orchestrator/BRIDGE.md). The published [Python SDK](sdk/README.md) exposes approved read-only status/aggregate monitoring after email/password/OTP; plan APIs are separate. Application access has three roles (Full, Read only, None). Full user administration is deployed for approval and grant management through verified master/Drive or portal sessions; no separate owner role. Both app implementations support explicit Full-account pre-run drafts (Short/Video/Clip), initially all Unassigned, with no run or dispatch; Read only can view an existing own plan. Console draft parity has passed focused gateway/UI tests. Synthetic role and gateway tests passed; live public entrypoints and unauthenticated private-route denial were verified. Authenticated device/real account approval remains untested. Canonical production approval and receipt requirements remain independent.
- **Run assignment controls:** an explicit Full Access confirmation can save or clear a pending shared live-run manual external assignment on canonical main through the trusted publisher. The same recorded choice is visible to approved readers; None cannot read or mutate it. It does not automatically claim or execute a layer. Private pre-run drafts remain separate and never create a live run. The ordinary visible view refreshes every 30 seconds. Saved assignments have no idle assignment API polling, expiry or repeated GitHub writes; explicit edit refreshes its own review and explicit changes or clears use a single scoped mutation. Hidden/offline panels pause. See [assignment policy](orchestrator/NATIVE_ASSIGNMENT.md).

## Resource directory

| Area | Direct links |
|---|---|
| Workflow | [Agent policy](AGENTS.md) · [Step definitions](workflow.json) · [Run files](runs/README.md) · [Scripts](scripts/README.md) · [Controller](scripts/workflow.py) · [Manual assignment policy](scripts/assignment_policy.py) · [Private render provenance verifier](scripts/render_provenance.py) · [Style manifest verifier](scripts/style_manifest.py) · [Card generator](scripts/cards.py) · [Tests](tests/) · [CI](.github/workflows/ci.yml) · [Review template](.github/pull_request_template.md) |
| Assets and research | [Assets](assets/README.md) · [References](references/README.md) · [Benchmarks](references/benchmarks.md) · [Benchmark data](memory/benchmarks.json) · [Retention lessons](memory/retention-lessons.md) · [Memory tool](scripts/memory.py) |
| Rendering | [Better Colab MCP guide](docs/colab.md) · [Clip setup](skills/clip/scripts/run.sh) · [Clip editor](skills/clip/scripts/clip.py) |
| Animation tools | [Node dependencies](skills/short/package.json) · [Lockfile](skills/short/package-lock.json) · [Alignment](skills/short/scripts/align_words.py) · [Cues](skills/short/scripts/b-word-cues.mjs) · [Motion kit](skills/short/scripts/b-code-motion-kit.mjs) · [Mixer](skills/short/scripts/b-audio-mixer.mjs) |
| Studio | [Toolkit](docs/studio-tools.md) · [Commands](scripts/studio_tools.py) · [Studio presets](templates/studio-presets.json) · [Blueprint guide](docs/release-41.md) · [Validator](scripts/blueprint.py) |
| Console | [Workflow portal setup](portal/README.md) · [Console setup](console/README.md) · [Synchronization](docs/console-sync.md) · [Exact snapshots](docs/immutable-snapshot.md) · [Notifications](docs/email-notifications.md) · [AI Gateway](docs/ai-gateway.md) |
| Private orchestration | [Issuer setup (unconfigured)](orchestrator/ISSUER.md) · [Private Drive broker (unconfigured)](orchestrator/DRIVE_BROKER.md) |
| Python SDK | [Installation and usage](sdk/README.md) |
| Dependencies | [Versions](VERSIONS.md) · [Licenses](LICENSES.md) · [Open Sans](https://deb.debian.org/debian/pool/main/f/fonts-open-sans/) |

<details>
<summary>Supporting skill guides, worksheets and tools</summary>

Load only the material called for by the assigned step.

- **FFmpeg references** · [Devices](skills/ffmpeg_skill/references/devices.md) · [Flags](skills/ffmpeg_skill/references/flags.md) · [Gotchas](skills/ffmpeg_skill/references/gotchas.md) · [Report](skills/ffmpeg_skill/references/report.md) · [Requests](skills/ffmpeg_skill/references/requests.md) · [Scripts](skills/ffmpeg_skill/references/scripts.md) · [Timestamps](skills/ffmpeg_skill/references/timestamps.md) · [Workflow](skills/ffmpeg_skill/references/workflow.md)
- **Legacy art references** · [B2 colorful hand-drawn](skills/short/references/b2-colorful-handdrawn.md)
- **Caption worksheets** · [Bait check](skills/vyral_captions_and_ctas/assets/bait-check.md) · [On-screen text spec](skills/vyral_captions_and_ctas/assets/on-screen-text-spec.md)
- **Caption references** · [Anti-patterns](skills/vyral_captions_and_ctas/references/anti-patterns.md) · [Caption craft](skills/vyral_captions_and_ctas/references/caption-craft.md) · [CTAs that work](skills/vyral_captions_and_ctas/references/ctas-that-work.md) · [Hashtag reality](skills/vyral_captions_and_ctas/references/hashtag-reality.md) · [On-screen text](skills/vyral_captions_and_ctas/references/on-screen-text.md) · [Pinned comments](skills/vyral_captions_and_ctas/references/pinned-comments.md)
- **Hook worksheets** · [Hook checklist](skills/vyral_hooks/assets/hook-checklist.md) · [Three-layer worksheet](skills/vyral_hooks/assets/three-layer-worksheet.md)
- **Hook references** · [Hook anti-patterns](skills/vyral_hooks/references/hook-anti-patterns.md) · [Hook archetypes](skills/vyral_hooks/references/hook-archetypes.md) · [Three-layer hook](skills/vyral_hooks/references/three-layer-hook.md)
- **Short-form assets** · [Carousel outline](skills/vyral_short_form/assets/carousel-outline.md) · [Hook checklist](skills/vyral_short_form/assets/hook-checklist.md) · [Script template](skills/vyral_short_form/assets/script-template.md)
- **Short-form references** · [Formats](skills/vyral_short_form/references/formats.md) · [Hooks](skills/vyral_short_form/references/hooks.md) · [Metrics honesty](skills/vyral_short_form/references/metrics-honesty.md) · [Platforms](skills/vyral_short_form/references/platforms.md) · [Retention](skills/vyral_short_form/references/retention.md)
- **YouTube Shorts assets** · [Shorts script template](skills/vyral_youtube_shorts/assets/shorts-script-template.md) · [Shorts VVSA checklist](skills/vyral_youtube_shorts/assets/shorts-vvsa-checklist.md)
- **YouTube Shorts references** · [Shorts anti-patterns](skills/vyral_youtube_shorts/references/shorts-anti-patterns.md) · [Shorts monetization](skills/vyral_youtube_shorts/references/shorts-monetization.md) · [Shorts retention](skills/vyral_youtube_shorts/references/shorts-retention.md) · [Shorts search and shelf](skills/vyral_youtube_shorts/references/shorts-search-and-shelf.md) · [Shorts to long-form funnel](skills/vyral_youtube_shorts/references/shorts-to-longform-funnel.md)
- **Research and review** · [Rank clips](skills/yt_viral/swipe.py) · [Hook scoring](skills/yt_script/hookscore.py) · [Hook data](skills/yt_script/hooks.json) · [Retention](skills/yt_retention/retention.py) · [Dead air](skills/yt_retention/deadair.py) · [Titles](skills/yt_package/title.py)

</details>

<details>
<summary>FFmpeg troubleshooting by topic</summary>

- **Picture and cuts** · [HDR and colour](skills/ffmpeg_skill/references/gotchas.md#hdr-and-colour) · [Alpha channels](skills/ffmpeg_skill/references/gotchas.md#alpha-channels) · [Log footage](skills/ffmpeg_skill/references/gotchas.md#log-footage) · [Keyframe cuts](skills/ffmpeg_skill/references/gotchas.md#keyframe-cuts) · [Variable frame rate](skills/ffmpeg_skill/references/gotchas.md#variable-frame-rate)
- **Audio and timing** · [Sync, multicam and drift](skills/ffmpeg_skill/references/gotchas.md#sync-multicam-and-drift) · [Loudness and ambience](skills/ffmpeg_skill/references/gotchas.md#loudness-and-ambience) · [Audio-only recipes](skills/ffmpeg_skill/references/gotchas.md#audio-only-recipes)
- **Captions and framing** · [Captions, fonts and text order](skills/ffmpeg_skill/references/gotchas.md#captions-fonts-and-text-order) · [Fonts by script](skills/ffmpeg_skill/references/gotchas.md#fonts-by-script) · [Emoji](skills/ffmpeg_skill/references/gotchas.md#emoji) · [Reframing, fps and duration](skills/ffmpeg_skill/references/gotchas.md#reframing-fps-and-duration) · [Platform safe zones](skills/ffmpeg_skill/references/gotchas.md#platform-safe-zones) · [Dimensions and rotation](skills/ffmpeg_skill/references/gotchas.md#dimensions-and-rotation)
- **Editing** · [Highlights](skills/ffmpeg_skill/references/gotchas.md#highlights) · [Chaining and speed](skills/ffmpeg_skill/references/gotchas.md#chaining-and-speed)

</details>

<details>
<summary>Upstream projects and provider documentation</summary>

- **Sources** · [Rea Video](https://github.com/JuneYaooo/rea-video) · [YouTube skills](https://github.com/Jakeschincariol/youtube-agent-skill) · [Content skills](https://github.com/vyralcontent/content-skills) · [FFmpeg skill](https://github.com/kajisho5/ffmpeg-skill) · [Color grading](https://github.com/kajisho5/color-grading-skill) · [Legacy assets](https://github.com/doorlessai/stickman-video-director)
- **GitHub** · [Git trees](https://docs.github.com/en/rest/git/trees) · [OIDC](https://docs.github.com/en/actions/reference/security/oidc) · [Billing](https://docs.github.com/en/actions/concepts/billing-and-usage) · [Scheduled events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- **Connections** · [Composio permissions](https://docs.composio.dev/reference/authenticating-to-composio/project-api-key-permissions) · [Cloudflare permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)

</details>

## Studio toolkit and console

[Quick guide](docs/production-tools.md) · [Detailed reference](docs/production-reference.md) · [Live runner](pidailey/live.py) · [Private review desk](pidailey/desk.html) · [Integration tests](tests/test_pidailey.py)

[Studio toolkit](docs/studio-tools.md): editorial tools, private drafts, measured QA/retention and provider planning. [Console](console/README.md) and [historical blueprint validator](docs/release-41.md) save or validate proposals, not canonical state. Inspect/recover only with current evidence and authority.

## Companion app

Private Console: workflow status, QA, recovery, Drive profiles, measured analytics. Git controller is authoritative; proposals never grant assignment or automatic publishing. Keep feedback/metrics private and report unavailable evidence.

[Console synchronization](docs/console-sync.md): source reads, setup, failures and access.

### Google Drive organization

Use exact connected account’s private `subhajit-workflow/<run-id>/`. Never touch root `auth.subhajitkey`; legacy downloaded `key.subhajitkey` is compatibility only. Trash only verified deleted run child. [Account/folder rules](docs/console-sync.md).

Additional references: [render-status-card.html](references/render-status-card.html)
