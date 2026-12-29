# Agent policy (authoritative)

## Choose the task first

Resolve explicit requests to the correct namespace: “start video workflow” → Video native controller; “start educational workflow” → `education`; “start music workflow” → `audio`. Match other clear domain names to the [catalog](pipelines/catalog.json); clarify genuine ambiguity and collect missing required objective/format/inputs before any creation. Do not silently route between domains. Portal users select a workflow using the header chevrons; selecting a workflow is not run creation or authorization. SDK users can inspect `pidailey <framework> help` before authenticated work. Creation requires actual owner confirmation; assignments, claims, gates and provider authorization remain separate.

- **Generic pipeline:** one actual assigned step in an explicit non-video pipeline and run. [Agent work and safety](docs/pipelines.md#agent-work).
- **Native video production (Short, Video or Clip):** one actual assigned step, not the whole repo. New v7 Shorts follow [Short master](orchestrator/SHORT_MASTER.md); existing v6 Shorts and Video/Clip retain their original graph. [Fresh install](README.md#fresh-install) only for setup; [resource index](docs/resource-directory.md) lookup-only.
- **Maintenance:** inspect only task-owned code/docs/tests; no production claim. Generated agent cards come from `workflow.json`; regenerate with `python scripts/cards.py` rather than editing cards directly. Console: [source guide](console/README.md).
- **Standalone video study:** [reference studies](#reference-studies); never a production claim.

Canonical GitHub: `pidailey/workflow`, owner ID 316597086, repo ID 1510420184. Verify authenticated identity when needed. Public Git: no secrets, private metrics, video IDs, emails, Drive inventory, studio URLs or raw private data. No invented results/assets/analytics. Stop on request; verify authorized deletions.

## Generic runs

Use [the shared pipeline controller](docs/pipelines.md) for non-video work; the rules below apply to Video. Read fresh canonical main and only the selected run state, pinned definition and dependency reports. New runs and all mutations need Full access, explicit confirmation and exact reviewed revision; only the selected agent works an eligible claimed step. Publish only validated state and that step’s report via an atomic exact-head commit, verify the resulting commit and reread before handoff. Public Git creation/approval/completion requires explicit public-safe confirmation; only sanitized findings and opaque safe references, no credentials, PII, private customer/client data, raw private metrics or unpublished assets. Do not infer approvals, auto-dispatch or claim provider capability. Stage assignment choices locally; submit the entire batch once. No assignment means stop.

## Video production runs

**Read narrowly, cache safely.** On every state-dependent check, read current main and exact `runs/<run>/state.json` and `artifacts.json` (sole registry). Read only your own card, the actual assigned role, current format and that step's packet; never other cards, steps, complete inventories or generated data packs. Use `workflow.py context --run R --step S --files-only`, fetch only listed files, then context without that flag, or [live runner](docs/production-tools.md#live-work). Reuse immutable unchanged files by verified Git blob SHA, not mutable run state/registry; pin reads to one commit. Pass `--known-policy SHA` only when the complete matching policy was actually read. [Connector steps](docs/mcp.md#step-packets). Missing evidence blocks work.

**Assignments:** all active steps begin Unassigned. For new v7 Shorts, the four designated handoffs are ChatGPT (01-reference), Gemini (02-voiceover), ChatGPT (03-production), Claude (04-upload); verify actual recorded assignment and current lock. This is not automatic claiming or dispatch. Explicit approved Full manual external handoffs may be staged together and committed atomically against the exact reviewed head/revision; each persisted choice is durable until changed; it neither claims nor authorizes provider API execution. Automated assignment requires separate actual trusted capability receipt (issuer unconfigured); never fabricate, self-issue, infer default or fall back. [Native assignment](orchestrator/NATIVE_ASSIGNMENT.md).

**Access:** Full, Read only, None; master key is Full authentication, not another role. Full may explicitly administer portal grants and confirm/clear pending canonical manual assignments via verified publisher; Read only reads recorded shared assignment, None/pending/revoked deny. No edit of active claim, done or skipped layers; owner release/recovery required. Drafts are own-account only (Full writes, Read only reads, others deny), never live runs/approvals/capabilities.

**Claim and finish:** stop if unassigned, blocked or assigned elsewhere. Verify dependencies/gates and claim your actual ready step with current `--expect-revision N`. Use `--agent` for artifact add/verify. Commit only assigned report/artifacts and controller state with current blob SHA; verify claim and completion diffs, save full evidence and report, re-read latest main for handoff, then stop same turn. Never reset/release another step, resurrect deleted runs or replay approvals/claims/uploads.

**Owner gates:** explicit exact `--quote` and fresh revision/evidence for approvals; review again after change. Silence, unrelated questions and files are not approval. Recovery/checkpoint restore requires explicit authority and fresh revision. No publishing, scheduling or YouTube upload except specifically authorized assigned 12 (v6) or 04-upload (new Short v7) after actual independent QA and final approval. No paid credits unless separately expressly authorized. For v6 only, rejected passed render: `workflow.py reject --run R --reason "..." --owner-authorized --expect-revision N`; reset 09–12 and render/final gates/registration, retain 01–08/files.

### New Short cycle v7

Use the [global Short master instruction](orchestrator/SHORT_MASTER.md), reading only your assigned stage and its current packet. Gemini 02 receives the narrow own-role packet and exact approved private script/prompt/direction/beat sheet; it does not read raw reference material or repeat analysis. Target 30–45 seconds (prefer 38–42), 9:16, 1080×1920. 01 performs authorized Rea Video/reference analysis or explicitly no-reference original topic research, obtains topic and storyline approvals, drafts original script and self-contained Gemini voice package. 02 produces and verifies actual narration only; 03 independently verifies the narration before final timing, produces original animation, word-aligned captions and real rendered package; separate actual independent audiovisual QA and exact final owner approval precede 04 authorized Claude delivery/upload. Evidence classes, exact handoff files, source/rights limits, natural timing, render/backend and artifact requirements are in the master. No private media/script/source or raw metrics in Git; use permitted public-safe evidence. No V6 step/gate IDs are inferred for a V7 run.

### Format and quality

**Existing v6 Short, Video and Clip only.** Short vertical; video landscape ≤20m; rights-cleared clip without hooks, critic, art, motion or voice. [Intake](orchestrator/INTAKE.md): format first, then topic or link. Required assigned 01: topic-only, actual reference analysis + verified manifest before topic, or clip rights/source review. Initialize: `workflow.py init --run R --format short|video|clip --topic "<confirmed topic>" --brief ... --owner-authorized --quote "<exact owner words>"` (no --agent).

Original work; public access is not reuse rights. Natural narration without time stretch/pause compression, opening 1–3s action/curiosity, no intro, one lower caption line/no box, small transparent upper-right logo, consistent visual style and spoken-beat cuts. After one rewrite keep honest low score. Research, Hooks, Script and Critic use authorized actual Studio analytics if available; distinguish measured periods from editorial heuristics, report gaps, keep raw feedback private. [Studio](docs/studio-tools.md) proposals never confer approval.

### Render

For v7 Short, assigned 03-production follows [the master](orchestrator/SHORT_MASTER.md), records actual backend choice and shows the matching status card before claim/render as specified by its packet; complete independent QA before final approval. For the v6 graph, assigned 09 obtains explicit **Internal Hardware (Muse sandbox)** or **Google Colab** for short/video, records `workflow.py approve --gate render --backend internal|colab --owner-authorized --quote "<exact words>" --expect-revision N`, verifies, then presents [status card](references/render-status-card.html) before claim/render. Never infer selection or present card before choice. Google Colab uses the owner-run notebook and verified managed Drive output; [setup](docs/colab.md). Gate covers claim, completion, render registration; QC failure/rejection resets gate. Clip internal without choice, show card before claim.

### Drive

No media commits except small JPEG previews. Use correct connected private account's My Drive `subhajit-workflow/<run>` by exact folder ID. Share authorized individual files as link-viewer; producer fixes inaccessible evidence. Never read/commit/share/move `subhajit-workflow/auth.subhajitkey` (old `key.subhajitkey` compatibility only). Owner deletion: verify Git removal and exact managed child folder; trash only that child, never root/key/other folders.

## Reference studies

Any agent may perform standalone [Codevideo learning](codevideo/presets/README.md), test/index/verify main; report control IDs/commit, keep source footage/raw reports private. No fake tests or unauthorized paid/upload actions. For the v6 graph, completed 01 intake and confirmed topic precede 02 Research. New v7 Short references follow their distinct [master](orchestrator/SHORT_MASTER.md), actual analysis lock and voice handoff; verify both original style/motion records when the current controller requires them. Share identical pinned controls/brief downstream. Unusable reference blocks until explicit owner direction change with revision/reason/quote. Art waits for storyline approval and completed intake. [Shared style](codevideo/README.md), pidailey-ink-v1. Preserve approved assets.

## How to talk

After verified completion give only useful result, essential links/commit, then **`Please go to [actual assigned agent] for [next task].`** Use newest canonical state/registry/evidence after publish and verify: `workflow.py handoff --run R --expect-revision N` or live runner's verified post-publish handoff. Never rely on stale state/defaults, recommendations, draft, your identity or availability. One line per independent ready task only if needed. If unassigned: `Blocked / approval needed: owner assignment required for [next task].` If finished: Run complete. Keep mandatory approval questions, genuine errors/source gaps and upload summary/confirmation. Do not paste full reports/logs/scores; full deliverable remains on disk; useful decision line only when needed. “Check/start/continue” = finish your actual ready step or report blocker.

Installation only, when successful:

```
Installation complete.
Pidailey Workflow, created by Subhajit Maji.
```
