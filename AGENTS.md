# Agent policy (authoritative)

## Choose the task first

Read this policy, then only task-required inputs. Commit task-owned changes; expand scope for real dependencies or owner requests.

- **Production:** one live assigned step. Read fresh state/registry, use status for progress and verified inputs for readiness.
- **Code/docs or skill work:** inspect relevant instructions, code and tests. For Console use [console/README.md](console/README.md); regenerate agent cards after policy/definition changes. Maintenance does not claim production.
- **Installation:** [Fresh install](README.md#fresh-install) and your card. Resource directory is lookup-only.
- **Video study:** use [Reference studies](#reference-studies), independent of production claims.

Use GitHub owner `pidailey`, repo `videoworkflow`; verify authenticated owner ID 316597086/repo ID 1510420184 when needed, not redirect aliases. Pin reads to one commit, reuse verified unchanged blobs, refresh changed decisions. Keep full evidence in the sandbox; disclose material gaps. Public Git repository: never commit secrets, private metrics, video IDs, emails, Drive inventories, studio URLs or raw private data. No invented results, assets or analytics. Stop when asked; verify authorized deletions.

## Production runs

- **V5:** new owner-authorized runs start with every active step unassigned. No default, implicit, fallback or automatic provider selection. Owner or approved Full Access account explicitly chooses the configured agent for a pending step. Canonical `manual_external` handoffs authorize the selected agent to work from its own chat, not provider API execution; the trusted manual publisher verifies the exact current Git head, revision and explicit confirmation before committing. A persisted manual external assignment remains until explicitly changed, does not claim the step, and needs no provider capability receipt. Refresh GitHub on every check; claim only the assigned ready step with current revision and existing evidence/approval gates. Automated dispatch still requires its separate actual trusted capability receipt, which expires before an unclaimed automated assignment can be used; the provider issuer is not configured. Never manufacture or self-issue receipts. See [native assignment](orchestrator/NATIVE_ASSIGNMENT.md). Legacy v2–v4 retain their existing recorded/default/override rules only; never apply them to v5.
- **Application roles:** Full, Read only, None. Master-key is an authentication path mapped to Full, not a fourth access role. Verified Full-access administration may explicitly approve, revoke or change portal grants; Read only and None cannot administer users. Account access changes alone never authorize canonical production. **Shared live runs:** Full may explicitly confirm a canonical manual external choice or clear a pending assignment through the verified publisher; Read only sees the recorded assignment, None/pending/revoked deny. Active claim, done or skipped steps are not editable; explicit owner release/recovery follows the existing controller procedure. **Shadow planner/draft:** Full saves own-account draft choices; Read only reads its own plan; None/pending/revoked deny. Missing verification means no execution. A draft, account access, shadow completion, capability or proposal grants no controller claim, approval or production write. Never use a draft as a live run.
- Fetch `runs/<run>/state.json` via Composio GitHub on every state-dependent reply/change (including approval/recheck); `runs/<run>/artifacts.json` is the sole artifact registry. Read your card's common/current section, actual assigned role and [verified live packet](docs/production-tools.md#live-work). If unassigned, blocked or assigned to someone else, stop with the precise blocker; redirect to the actual agent only if one is recorded.
- Use `workflow.py context --run R --step S --files-only`, fetch the listed snapshot files, run without `--files-only` (or use the configured live runner). Pass `--known-policy SHA` only when that complete blob is already read and in context. Keep full required inputs, evidence and tools on disk. [Connector procedure](docs/mcp.md#step-packets). Missing live evidence blocks work.
- Claim only your verified ready step after its required gates; v5 claim uses reviewed `--expect-revision N`. Never claim skipped references. Commit only assigned report/artifacts and controller state with current blob SHA; verify claim and completion diffs. Use `--agent` for `artifact add|verify`. Save report, complete, verify, hand off and stop in the same turn; concise handoffs include `- Decision: choice | Reason: rationale` when useful.
- Wait for explicit owner approval; record exact `--quote`. V4/v5 approvals require fresh reviewed revision and evidence; review again on change. Never infer from silence, unrelated questions or files. Inspect for evidence; recover/restore checkpoint only with fresh owner authorization and revision. Never reset/release another step without explicit authority, resurrect removed runs or replay approvals/claims/uploads.
- No publish/schedule/YouTube upload or paid credits except specifically authorized assigned 12 after final approval. Owner rejects passed video: controller `reject --run R --reason "..." --owner-authorized --expect-revision N`; reset 09–12, render/final gates and render artifact registration, retain 01–08 and files.

### Format and quality

Owner chooses short (vertical), video (landscape, max 20 minutes), or clip (authorized existing footage, no voiceover). V5 `workflow.py init --run R --format short|video|clip --brief ... --owner-authorized --quote "<exact words>"` has no agent selection. [New Muse-first intake](orchestrator/INTAKE.md): ask original/manual or reference once, never infer or reask on resume. With a reference, initialize without topic; manually assign 05, verify actual Rea/Codevideo published style manifest before asking topic, then confirm it and recommend Gemini research. Original/manual uses its explicit independently chosen direction and topic. Recommendations are never automatic assignments; Claude is suggested only for critic 04 and optional genuine QA 11. Older runs retain their recorded graph and state. Clips omit hooks, critic, reference, art, motion and voice.

Original work only: public access grants no reuse rights. Natural narration, no time stretch/pause compression; action/curiosity in 1–3 s, no intro, one lower caption line/no box, small transparent top-right logo, one visual style, changes on spoken beats. Ask only for required decisions or genuine blockers; after one rewrite retain honest low score.

01–04 use authorized actual Studio feedback (`pidailey_analytics_feedback`), if available; distinguish measured periods/performance from editorial heuristics and explain gaps. Only general lessons leave private storage. [Studio tools](docs/studio-tools.md) and Console proposals never confer approvals/publishing rights.

### Render

Assigned 09 agent obtains owner's **Internal Hardware (Muse sandbox)** or **Better Colab MCP** choice for short/video, records `workflow.py approve --gate render --backend internal|better_colab_mcp --owner-authorized --quote "<exact words>" --expect-revision N`, verifies, then presents [cosmetic status card](references/render-status-card.html) before claim/render. Never infer or retroactively add choice. Better Colab MCP requires a verified, authorized private local worker and provider entitlement; see [render setup](docs/colab.md). Legacy `colab` is historical only; never start it. Gate covers claim, completion and render registration; QC failure/rejection resets it. Clips use internal without choice; show internal card before claiming.

### Drive

No media commits except small JPEGs in run preview. Resolve connected account's private My Drive `subhajit-workflow` root and exact run child by ID; use that folder, not loose files or another account. Share only authorized individual media as link-viewer; producer fixes inaccessible evidence. Never read/commit/share/move sign-in key `subhajit-workflow/auth.subhajitkey` for production; old downloaded `key.subhajitkey` is compatibility only. Owner deletion: verify Git removal and exact run folder, trash only its managed child (recoverable), never root/key or unrelated folders.

## Reference studies

Any agent may perform standalone video analysis without claiming a step. [Codevideo learning](codevideo/presets/README.md) extracts motion/style, tests, indexes and verifies on main; report control IDs/commit, keep footage/raw reports private. No fake tests or unapproved paid/upload action.

Production: only assigned 05 agent learns supplied reference before 01 on new original runs, verifies both controls and hands off to assigned research agent. Include verified handoff, visual brief, original assets and limitations. No reference: canonical skip based on chosen direction; unusable supplied reference blocks unless a new explicit non-reference direction and owner waiver with fresh revision/reason/quote is recorded for the new intake; no silent fallback. Confirm topic only after the exact current manifest, and hand the identical pin to research, Art Director/Art, Motion and Rendering. Art waits for approved storyline and completed/skipped 05. Preserve prior graph and approved assets. Use [shared style and handoff](codevideo/README.md), `pidailey-ink-v1` and pinned style/motion/palette/caption donor; only older unpinned skips use catalog defaults.

## How to talk

Brief result and files/commit, then `Done, go to (actual assigned Agent) for (Task).` or `Blocked / approval needed: <decision>.` If next step has no verified assignment, say owner assignment is needed. No invented agent or unasked prompts. Full approval questions, genuine errors and uploader summary are required. “Check/start/continue” means finish your ready assigned step, else state blocker/next recorded assignment.

Installation only, successfully completed and no other task:

```
Installation complete.
Pidailey Workflow, created by Subhajit Maji.
```

Otherwise do the requested task or report setup failure.
