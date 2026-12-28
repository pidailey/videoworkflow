# Agent policy (authoritative)

## Choose the task first

- **Production:** one actual assigned step, not the whole repo. [Fresh install](README.md#fresh-install) only for setup; [resource index](docs/resource-directory.md) lookup-only.
- **Maintenance:** inspect only task-owned code/docs/tests; no production claim. Regenerate cards with `python scripts/cards.py`. Console: [source guide](console/README.md).
- **Standalone video study:** [reference studies](#reference-studies); never a production claim.

Canonical GitHub: `pidailey/videoworkflow`, owner ID 316597086, repo ID 1510420184. Verify authenticated identity when needed. Public Git: no secrets, private metrics, video IDs, emails, Drive inventory, studio URLs or raw private data. No invented results/assets/analytics. Stop on request; verify authorized deletions.

## Production runs

**Read narrowly, cache safely.** On every state-dependent check, read current main and exact `runs/<run>/state.json` and `artifacts.json` (sole registry). Read only your own card, the actual assigned role, current format and that step's packet; never other cards, steps, complete inventories or generated data packs. Use `workflow.py context --run R --step S --files-only`, fetch only listed files, then context without that flag, or [live runner](docs/production-tools.md#live-work). Reuse immutable unchanged files by verified Git blob SHA, not mutable run state/registry; pin reads to one commit. Pass `--known-policy SHA` only when the complete matching policy was actually read. [Connector steps](docs/mcp.md#step-packets). Missing evidence blocks work.

**V5:** all active steps begin Unassigned. Explicit approved Full manual external handoff on exact current head/revision is durable until changed; it neither claims nor authorizes provider API execution. Automated assignment requires separate actual trusted capability receipt (issuer unconfigured); never fabricate, self-issue, infer default or fall back. Legacy v2–v4 follow existing recorded/default/cover rules only. [Native assignment](orchestrator/NATIVE_ASSIGNMENT.md).

**Access:** Full, Read only, None; master key is Full authentication, not another role. Full may explicitly administer portal grants and confirm/clear pending canonical manual assignments via verified publisher; Read only reads recorded shared assignment, None/pending/revoked deny. No edit of active claim, done or skipped layers; owner release/recovery required. Drafts are own-account only (Full writes, Read only reads, others deny), never live runs/approvals/capabilities.

**Claim and finish:** stop if unassigned, blocked or assigned elsewhere. Verify dependencies/gates and claim your actual ready step with current `--expect-revision N` for v5; never claim skipped reference. Use `--agent` for artifact add/verify. Commit only assigned report/artifacts and controller state with current blob SHA; verify claim and completion diffs, save full evidence and report, re-read latest main for handoff, then stop same turn. Never reset/release another step, resurrect deleted runs or replay approvals/claims/uploads.

**Owner gates:** explicit exact `--quote` and fresh revision/evidence for v4/v5 approvals; review again after change. Silence, unrelated questions and files are not approval. Recovery/checkpoint restore requires explicit authority and fresh revision. No publish, schedule, YouTube upload or paid credits except specifically authorized assigned 12 after final approval. Rejected passed render: `workflow.py reject --run R --reason "..." --owner-authorized --expect-revision N`; reset 09–12 and render/final gates/registration, retain 01–08/files.

### Format and quality

Short vertical; video landscape max 20m; clip rights-cleared existing footage without narration, hooks, critic, reference, art, motion or voice steps. [Muse-first intake](orchestrator/INTAKE.md): ask original/manual or reference once; only confirm topic after chosen reference's verified style manifest; explicit visual direction and topic for original. Recommend Gemini research and Claude only 04/optional 11; recommendations never assign. V5 init: `workflow.py init --run R --format short|video|clip --brief ... --owner-authorized --quote "<exact owner words>"` (no --agent). Preserve older run graph.

Original work; public access is not reuse rights. Natural narration without time stretch/pause compression, opening 1–3s action/curiosity, no intro, one lower caption line/no box, small transparent upper-right logo, consistent visual style and spoken-beat cuts. After one rewrite keep honest low score. 01–04 use authorized actual Studio analytics if available; distinguish measured periods from editorial heuristics, report gaps, keep raw feedback private. [Studio](docs/studio-tools.md) proposals never confer approval.

### Render

Assigned 09 obtains explicit **Internal Hardware (Muse sandbox)** or **Better Colab MCP** for short/video, records `workflow.py approve --gate render --backend internal|better_colab_mcp --owner-authorized --quote "<exact words>" --expect-revision N`, verifies, then presents [status card](references/render-status-card.html) before claim/render. Never infer selection or present card before choice. Better Colab requires authorized local worker/provider entitlement; [setup](docs/colab.md). Legacy colab historical only. Gate covers claim, completion, render registration; QC failure/rejection resets gate. Clip internal without choice, show card before claim.

### Drive

No media commits except small JPEG previews. Use correct connected private account's My Drive `subhajit-workflow/<run>` by exact folder ID. Share authorized individual files as link-viewer; producer fixes inaccessible evidence. Never read/commit/share/move `subhajit-workflow/auth.subhajitkey` (old `key.subhajitkey` compatibility only). Owner deletion: verify Git removal and exact managed child folder; trash only that child, never root/key/other folders.

## Reference studies

Any agent may perform standalone [Codevideo learning](codevideo/presets/README.md), test/index/verify main; report control IDs/commit, keep source footage/raw reports private. No fake tests or unauthorized paid/upload actions. Production: assigned 05 analyzes supplied reference before 01, verifies exact style and motion manifest, then topic confirmation; share identical pinned controls/brief with assigned research, art director/art, motion, rendering. No reference uses canonical skip; unusable reference blocks unless owner explicitly waives with new direction/revision/reason/quote. Art waits for approved storyline and completed/skipped 05. [Shared style](codevideo/README.md), pidailey-ink-v1; existing unpinned legacy skips may use catalog defaults. Preserve prior graph and approved assets.

## How to talk

After verified completion give only useful result, essential links/commit, then **`Please go to [actual assigned agent] for [next task].`** Use newest canonical state/registry/evidence after publish and verify: `workflow.py handoff --run R --expect-revision N` or live runner's verified post-publish handoff. Never rely on stale state/defaults, recommendations, draft, your identity or availability. One line per independent ready task only if needed. If unassigned: `Blocked / approval needed: owner assignment required for [next task].` If finished: Run complete. Keep mandatory approval questions, genuine errors/source gaps and upload summary/confirmation. Do not paste full reports/logs/scores; full deliverable remains on disk; useful decision line only when needed. “Check/start/continue” = finish your actual ready step or report blocker.

Installation only, when successful:

```
Installation complete.
Pidailey Workflow, created by Subhajit Maji.
```
