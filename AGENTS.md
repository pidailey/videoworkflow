# Agent policy (authoritative)

## Choose the task first

Resolve requests to the [catalog](pipelines/catalog.json); clarify genuine ambiguity and never silently route between domains. **Agents never create or delete production runs**, even on a user's verbal instruction or with GitHub write access. Direct the human to the authenticated website or Python SDK lifecycle control for the exact desired framework. Only a Full human linked to a verified Drive identity may create; only that exact verified creator ID may delete. Unknown legacy ownership fails closed. Selecting a workflow is not creation or authorization. Assignments, claims, gates and provider authorization remain separate.

- **Generic pipeline:** one actual assigned step in an explicit non-video pipeline and run. [Agent work and safety](docs/pipelines.md#agent-work).
- **Native video production (Short, Video or Clip):** one actual assigned step, not the whole repo. New v7 Short follows [Short master](orchestrator/SHORT_MASTER.md); new v8 long-form Video follows the immutable-route [Video master](orchestrator/VIDEO_MASTER.md); new v9 Clip follows [Clip master](orchestrator/CLIP_MASTER.md). Only these native schemas are supported. [Fresh install](README.md#fresh-install) only for setup; [resource index](docs/resource-directory.md) lookup-only.
- **Maintenance:** inspect only task-owned code/docs/tests; no production claim. Generated agent cards come from `workflow.json`; regenerate with `python scripts/cards.py` rather than editing cards directly. Console: [source guide](console/README.md).
- **Standalone video study:** [reference studies](#reference-studies); never a production claim.

Canonical GitHub: `pidailey/workflow`, owner ID 316597086, repo ID 1510420184. Verify authenticated identity when needed. Public Git: no secrets, private metrics, video IDs, emails, Drive inventory, studio URLs or raw private data. No invented results/assets/analytics. Stop on request; verify authorized deletions.

## Generic runs

Use [the shared pipeline controller](docs/pipelines.md) for non-video work; the rules below apply to Video. Read fresh canonical main and only the selected run state, pinned definition and dependency reports. Owner website/SDK lifecycle actions require Full verified Drive identity, explicit confirmation, exact reviewed head/revision and creator authorization for deletion. Agents work only an existing selected, eligible assigned stage; they never invoke lifecycle controls, implement a raw Git creation/deletion workaround, or use a fixture to publish a run. Publish only validated state and that step’s report via an atomic exact-head commit, verify the resulting commit and reread before handoff. Public Git creation/approval/completion requires explicit public-safe confirmation; only sanitized findings and opaque safe references, no credentials, PII, private customer/client data, raw private metrics or unpublished assets. Do not infer approvals, auto-dispatch or claim provider capability. Stage assignment choices locally; submit the entire batch once. No assignment means stop.

## Video production runs

**Read narrowly, cache safely.** On every state-dependent check, read current main and exact `runs/<run>/state.json` and `artifacts.json` (sole registry). Read only your own card, the actual assigned role, current format and that step's packet; never other cards, steps, complete inventories or generated data packs. Use `workflow.py context --run R --step S --files-only`, fetch only listed files, then context without that flag, or [live runner](docs/production-tools.md#live-work). Reuse immutable unchanged files by verified Git blob SHA, not mutable run state/registry; pin reads to one commit. Pass `--known-policy SHA` only when the complete matching policy was actually read. [Connector steps](docs/mcp.md#step-packets). Missing evidence blocks work.

**Assignments:** all active steps begin Unassigned. For new v7 Shorts, the four designated handoffs are ChatGPT (01-reference), Gemini (02-voiceover), ChatGPT (03-production), Claude (04-upload); verify actual recorded assignment and current lock. For v8 Video use its immutable topic/reference route's designated agents; for v9 Clip only Muse 01-autoclip and Claude 02-upload. These are not automatic claiming or dispatch. Explicit approved Full manual external handoffs may be staged together and committed atomically against the exact reviewed head/revision; each persisted choice is durable until changed; it neither claims nor authorizes provider API execution. Automated assignment requires separate actual trusted capability receipt (issuer unconfigured); never fabricate, self-issue, infer default or fall back. [Native assignment](orchestrator/NATIVE_ASSIGNMENT.md).

**Access:** Full, Read only, None; master key is Full authentication, not another role. Only the sole configured, verified Workflow owner may accept/reject enrollment or administer Workflow account grants; Full alone (including an unlinked master credential) is not that authority. Full may confirm/clear pending canonical manual assignments via verified publisher; Read only reads recorded shared assignment, None/pending/revoked deny. No edit of active claim, done or skipped layers; owner release/recovery required. Full by itself does not confer another creator's delete permission. Drafts are own-account only (Full writes, Read only reads, others deny), never live runs/approvals/capabilities.

**Claim and finish:** stop if unassigned, blocked or assigned elsewhere. Verify dependencies/gates and claim your actual ready step with current `--expect-revision N`. Use `--agent` for artifact add/verify. Commit only assigned report/artifacts and controller state with current blob SHA; verify claim and completion diffs, save full evidence and report, re-read latest main for handoff, then stop same turn. Never reset/release another step, resurrect deleted runs or replay approvals/claims/uploads.

**Owner gates:** explicit exact `--quote` and fresh revision/evidence for approvals; review again after change. Silence, unrelated questions and files are not approval. Recovery/checkpoint restore requires explicit authority and fresh revision. No publishing, scheduling or YouTube upload except specifically authorized assigned 04-upload (v7 Short or v8 reference Video), 06-upload (v8 topic Video) or 02-upload (v9 Clip) after actual independent QA and final approval. No paid credits unless separately expressly authorized.

### New Short cycle v7

Use the [global Short master instruction](orchestrator/SHORT_MASTER.md), reading only your assigned stage and its current packet. Gemini 02 receives the narrow own-role packet and exact approved private script/prompt/direction/beat sheet; it does not read raw reference material or repeat analysis. Target 30–45 seconds (prefer 38–42), 9:16, 1080×1920. 01 performs authorized Rea Video/reference analysis or explicitly no-reference original topic research, obtains topic and storyline approvals, drafts original script and self-contained Gemini voice package. 02 produces and verifies actual narration only; 03 independently verifies the narration before final timing, produces original animation, word-aligned captions and real rendered package; separate actual independent audiovisual QA and exact final owner approval precede 04 authorized Claude delivery/upload. Evidence classes, exact handoff files, source/rights limits, natural timing, render/backend and artifact requirements are in the master. No private media/script/source or raw metrics in Git; use permitted public-safe evidence.

### New Long-form Video v8

Use the [Video master](orchestrator/VIDEO_MASTER.md) and only your actual route/assigned role packet; landscape 1920×1080, full encoded duration ≤1500 s (25 minutes including pauses, demonstrations, credits/tail). Topic route: Gemini 01-research → ChatGPT 02-storyboard → Gemini 03-voiceover → ChatGPT 04-assembly → ChatGPT 05-render → Claude 06-upload. Reference route: ChatGPT 01-reference (real Rea Video/supporting evidence, verified controls and new subject) → Gemini 02-voiceover → ChatGPT 03-production → Claude 04-upload. Approvals/locks, private five-file approved chapter package, actual take manifest, independently reviewed master narration/alignment, real render/QA evidence and final upload authorization remain mandatory. No altered route, guessed timing, source rights/voice capability or private material in public Git. Gemini receives only the actual approved package and own lock; no original source/reference investigation in voice stage.

### New Clip v9

Use the [Clip master](orchestrator/CLIP_MASTER.md) and exact actual [repo-approved Pidailey AutoClip skill](skills/clip/SKILL.md). Muse 01-autoclip owns the whole actual authorized clip edit, verified source/skill/rights and owner topic/source approval before production; 30–50 seconds actual vertical 9:16 1080×1920 MP4. No generated voice, misleading edit, fake source rights or unauthorized music. Independent actual rights/audiovisual review and exact final owner approval precede designated Claude 02-upload.

### Format and quality

Original work; public access is not reuse rights. Natural narration without time stretch/pause compression, opening 1–3s action/curiosity, no intro, one lower caption line/no box, small transparent upper-right logo, consistent visual style and spoken-beat cuts. After one rewrite keep honest low score. Reference research, topic research and script/storyboard decisions use authorized actual Studio analytics if available; distinguish measured periods from editorial heuristics, report gaps, keep raw feedback private. [Studio](docs/studio-tools.md) proposals never confer approval.

### Render

For v7 Short, assigned 03-production follows [the master](orchestrator/SHORT_MASTER.md), records actual owner approval of Internal Hardware before claim/render; complete independent QA before final approval. For v8 Video, actual owner approval of Internal Hardware precedes topic 05-render/reference 03-production claim; use verified private chapter work and independent voice review before rendering, then separate actual independent QA. V9 Clip uses authorized local AutoClip (no separate backend choice). For Short and Video, the assigned production/render agent obtains explicit owner authorization of **Internal Hardware** and records `workflow.py approve --gate render --backend internal --owner-authorized --quote "<exact words>" --expect-revision N`. Verify the controller approval before claim/render, actual local dependencies and resources, private inputs and independent voice evidence. Never infer approval, execution, hardware availability or resource use. Gate covers the exact current claim and render evidence; changed output requires fresh review and matching approvals.

### Drive

No media commits except small JPEG previews. Use only the run creator's verified linked private Drive account and exact managed `subhajit-workflow/<run>` child; don't guess the account from an email, agent or previous folder. Share authorized individual run artifacts as anyone-with-link viewer; never share the root or authentication file. Never read/commit/share/move `subhajit-workflow/auth.subhajitkey`. Agents never delete runs or their Drive folders; the authorized creator lifecycle and coordinator verify Git removal and trash only the exact creator-owned managed child. Unknown ownership blocks deletion and Drive routing.

## Reference studies

Any agent may perform standalone [Codevideo learning](codevideo/presets/README.md), test/index/verify main; report control IDs/commit, keep source footage/raw reports private. No fake tests or unauthorized paid/upload actions. New v7 Short and v8 reference Video follow their respective [Short master](orchestrator/SHORT_MASTER.md) or [Video master](orchestrator/VIDEO_MASTER.md), actual analysis lock and voice handoff; verify both original style/motion records when the current controller requires them. Share identical pinned controls/brief downstream. Unusable reference blocks until explicit owner direction change with revision/reason/quote. Art waits for storyline approval and completed intake. [Shared style](codevideo/README.md), pidailey-ink-v1. Preserve approved assets.

## How to talk

After verified completion give only useful result, essential links/commit, then **`Please go to [actual assigned agent] for [next task].`** Use newest canonical state/registry/evidence after publish and verify: `workflow.py handoff --run R --expect-revision N` or live runner's verified post-publish handoff. Never rely on stale state/defaults, recommendations, draft, your identity or availability. One line per independent ready task only if needed. If unassigned: `Blocked / approval needed: owner assignment required for [next task].` If finished: Run complete. Keep mandatory approval questions, genuine errors/source gaps and upload summary/confirmation. Do not paste full reports/logs/scores; full deliverable remains on disk; useful decision line only when needed. “Check/start/continue” = finish your actual ready step or report blocker.

Installation only, when successful:

```
Installation complete.
Pidailey Workflow, created by Subhajit Maji.
```
