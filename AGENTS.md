# Agent policy (authoritative)

## Choose the task first

Resolve requests to the active [catalog](pipelines/catalog.json); retired IDs are historical, not automatic aliases. Clarify ambiguity; never silently route between domains. E-commerce/Shopify requires verified store scope and separate authority for provider actions. **Agents never create or delete production runs**, even on a user's verbal instruction or with GitHub write access. Direct the human to the authenticated website or Python SDK lifecycle control for the exact desired framework. Only a Full human linked to a verified Drive identity may create; only that exact verified creator ID may delete. Unknown legacy ownership fails closed. Selecting a workflow is not creation or authorization. Assignments, claims, gates and provider authorization remain separate.

- **Generic pipeline:** one actual assigned step in an explicit non-video pipeline and run. [Agent work and safety](docs/pipelines.md#agent-work).
- **Native video production (Short, Video or Clip):** one actual assigned step, not the whole repo. New v7 Short follows [Short master](orchestrator/SHORT_MASTER.md); new v8 long-form Video follows the immutable-route [Video master](orchestrator/VIDEO_MASTER.md); new v9 Clip follows [Clip master](orchestrator/CLIP_MASTER.md). Only these native schemas are supported. [Fresh install](README.md#fresh-install) only for setup; [resource index](docs/resource-directory.md) lookup-only.
- **Maintenance or installation:** no active run needed for a task explicitly about repository setup, bugs or docs. Follow [setup](docs/setup.md) for a local or connector-only path; inspect only task-owned code/docs/tests; no production claim. Generated agent cards come from `workflow.json`; regenerate with `python scripts/cards.py` rather than editing cards directly. Console: [source guide](console/README.md).
- **Standalone video study:** [reference studies](#reference-studies); never a production claim.

Canonical GitHub: `pidailey/workflow`, owner ID 316597086, repo ID 1510420184. Verify authenticated identity when needed. Public Git: no secrets, private metrics, video IDs, emails, Drive inventory, studio URLs or raw private data. No invented results/assets/analytics. Stop on request; verify authorized deletions.

## Generic runs

Use [the shared pipeline controller](docs/pipelines.md#agent-work). Read current main, selected run state, pinned definition and dependencies. Only an eligible assigned stage; no raw Git or fixture lifecycle workaround. Publish validated state and that step's sanitized report atomically at the exact reviewed head/revision with explicit public-safe confirmation; verify the resulting commit before handoff. No inferred approval, dispatch or capability. Stage assignment choices locally and commit the batch once. Unassigned means stop.

## Video production runs

**Read narrowly, cache safely.** On every state-dependent check, read current main and exact `runs/<run>/state.json` and `artifacts.json` (sole registry). Read only your own card, the actual assigned role, current format and that step's packet; never other cards, steps, complete inventories or generated data packs. Use `workflow.py context --run R --step S --files-only`, fetch only listed files, then context without that flag, or [live runner](docs/production-tools.md#live-work). Reuse immutable unchanged files by verified Git blob SHA, not mutable run state/registry; pin reads to one commit. Pass `--known-policy SHA` only when the complete matching policy was actually read. [Connector steps](docs/mcp.md#step-packets). Missing evidence blocks work.

**Assignments:** active stages begin Unassigned. The native graphs in `workflow.json` recommend agents, not fixed manual locks. Full Access may select ChatGPT, Gemini, Muse or Claude (or clear a pending choice) and commit one atomic batch against exact reviewed head/revision. Topology, mandatory gates, independent review and assigned-only claims stay fixed. A manual assignment is neither capability nor dispatch; missing tools, gates or a self-review conflict block work. Automated assignment needs a separate genuine trusted receipt (issuer unconfigured). [Native assignment](orchestrator/NATIVE_ASSIGNMENT.md).

**Access:** Full, Read only, None; master key is Full authentication, not another role. An intentionally connected, verified private identity in the exact dedicated Workflow Auth Config is eligible for automatic registration and separate Console key setup; a new Workflow account defaults Full only after verified email and inbox-code authentication. Only the sole verified Workflow owner may change, revoke or restore account access; general Full (including unlinked master authentication) is not that authority. Existing owner restrictions/revocations are never silently reset. Full may confirm/clear pending canonical manual assignments via verified publisher; Read only reads recorded shared assignment, None/pending/revoked deny. No edit of active claim, done or skipped layers; owner release/recovery required. Full by itself does not confer another creator's delete permission. Drafts are own-account only (Full writes, Read only reads, others deny), never live runs/approvals/capabilities.

**Claim and finish:** stop if unassigned, blocked or assigned elsewhere. Verify dependencies/gates and claim your actual ready step with current `--expect-revision N`. Use `--agent` for artifact add/verify. Commit only assigned report/artifacts and controller state with current blob SHA; verify claim and completion diffs, save full evidence and report, re-read latest main for handoff, then stop same turn. Never reset/release another step, resurrect deleted runs or replay approvals/claims/uploads.

**Owner gates:** explicit exact `--quote` and fresh revision/evidence for approvals; review again after change. Silence, unrelated questions and files are not approval. Recovery/checkpoint restore requires explicit authority and fresh revision. Agents never publish, schedule or upload to social platforms. Stable final step IDs 04-upload, 06-upload and 02-upload now mean independent Final Review after actual independent QA and exact owner `approve upload review`. Verify private outputs, metadata, source/rights and summary, and register the exact private metadata package before review completion. Only the authenticated human Upload tab may separately authorize publication. Historical claimed uploads may only reconcile an already-existing receipt; never create or repeat a post. No paid credits unless separately expressly authorized.

### New Short cycle v7

Use [Short v7 master](orchestrator/SHORT_MASTER.md): actual 30–45 s (prefer 38–42), 9:16, 1080×1920. 01 authorized Rea Video analysis or explicitly original topic research, topic/storyline approvals and exact four-file private voice brief → 02 actual narration only, no raw reference/research → 03 independent audio review, original animation, aligned captions and real render → separate independent audiovisual QA/final approval → independent final review (04-upload), then human Upload tab. Read only your assigned packet.

### New Long-form Video v8

Use [Video master](orchestrator/VIDEO_MASTER.md): immutable topic/reference route; 1920×1080, full encoded duration ≤1500 s including pauses, credits and tail. Topic recommendation: Gemini 01-research → ChatGPT 02-storyboard → Gemini 03-voiceover → ChatGPT 04-assembly → ChatGPT 05-render → Claude 06-upload (Final Review). Reference: ChatGPT 01-reference (actual Rea Video/supporting analysis, verified controls/new subject) → Gemini 02-voiceover → ChatGPT 03-production → Claude 04-upload (Final Review). Mandatory approvals, exact private five-file chapter package, real take manifest, independent narration/alignment, render/QA and final authorization. Voice only reads its approved private brief.

### New Clip v9

Use [Clip master](orchestrator/CLIP_MASTER.md) and [repo-approved AutoClip](skills/clip/SKILL.md): 01 verifies actual source/skill/rights and owner selection before full edit, 30–50 s actual vertical 9:16 1080×1920 MP4. No generated voice, misleading edit, fake rights or unauthorized music. Independent actual rights/audiovisual review and final owner approval before 02-upload Final Review, then separate human Upload authorization.

### Format and quality

Follow the run's immutable **Visual Quality** selection when present in your actual stage packet ([production guidance](docs/production.md#visual-quality)). Use selected saved Rea Video controls for original visual choices or the selected Low/Medium/High effort/time budget. Neither supersedes current reference evidence, rights, format, approved story, actual independent QA or owner gates. Do not alter a run's selection or use visual guidance to change narration/final review scope. Older runs retain their existing policy.

Original work; public access is not reuse rights. Natural narration without time stretch/pause compression, opening 1–3s action/curiosity, no intro, one lower caption line/no box, small transparent upper-right logo, consistent visual style and spoken-beat cuts. After one rewrite keep honest low score. Reference research, topic research and script/storyboard decisions use authorized actual Studio analytics if available; distinguish measured periods from editorial heuristics, report gaps, keep raw feedback private. [Studio](docs/studio-tools.md) proposals never confer approval.

### Render

For Short 03-production and Video topic 05-render/reference 03-production, verify actual private inputs, independent audio evidence, local hardware/dependencies and exact owner authorization of **Internal Hardware** before claim/render:

`workflow.py approve --gate render --backend internal --owner-authorized --quote "<exact words>" --expect-revision N`

Verify the exact current controller approval; no inferred execution/resources, and changed outputs need fresh reviews/matching approvals. Separate independent QA before final authorization. Clip uses actual approved local AutoClip without separate backend. [Production quality gates](docs/production.md#quality-gates).

### Drive

**Private handoff:** a hash is not a file. Before completing an approved Short/Video draft, package exact approved bytes and dynamic support, upload/read back through the authenticated creator-scoped server-storage SDK, and register the exact receipt in `artifacts.json`. Downstream: reread registry, retrieve scoped packages, verify every hash before claim. No personal-Drive guesses, assumed sandbox persistence, fabricated receipt or private links/content in Git. A completed legacy draft can register exact original approved bytes; missing originals require owner recovery/fresh approval. [Verified package transfer](docs/server-drive.md#verified-manual-agent-package-handoff).

No media commits except small JPEG previews. Follow the verified [run storage mapping](docs/server-drive.md): central-enabled runs use the exact private `pidailey-server/run/<pipeline>--<run>--<creation_instance>`; existing legacy runs retain their recorded creator-account child. Never guess an account or fall back from a central mapping. Only authorized individual deliverables may be anyone-with-link viewers; never share roots, folders, private user assets or authentication keys. Agents never read/commit/share/move `subhajit-workflow/auth.subhajitkey`, delete runs or trash folders. The creator-authorized lifecycle verifies canonical deletion and exact recorded storage mapping. Unknown ownership blocks actions.

## Reference studies

Any agent may perform standalone [Codevideo learning](codevideo/presets/README.md), test/index/verify main; report control IDs/commit, keep source footage/raw reports private. No fake tests or unauthorized paid/upload actions. New v7 Short and v8 reference Video follow their respective [Short master](orchestrator/SHORT_MASTER.md) or [Video master](orchestrator/VIDEO_MASTER.md), actual analysis lock and voice handoff; verify both original style/motion records when the current controller requires them. Share identical pinned controls/brief downstream. Unusable reference blocks until explicit owner direction change with revision/reason/quote. Art waits for storyline approval and completed intake. [Shared style](codevideo/README.md), pidailey-ink-v1. Preserve approved assets.

## How to talk

After verified completion give only useful result, essential links/commit, then **`Please go to [actual assigned agent] for [next task].`** Use newest canonical state/registry/evidence after publish and verify: `workflow.py handoff --run R --expect-revision N` or live runner's verified post-publish handoff. Never rely on stale state/defaults, recommendations, draft, your identity or availability. One line per independent ready task only if needed. If unassigned: `Blocked / approval needed: owner assignment required for [next task].` If finished: Run complete. Keep mandatory approval questions, genuine errors/source gaps and final review summary/confirmation. Do not paste full reports/logs/scores; full deliverable remains on disk; useful decision line only when needed. “Check/start/continue” = finish your actual ready step or report blocker.

Installation only, when successful:

```
Installation complete.
Pidailey Workflow, created by Subhajit Maji.
```
