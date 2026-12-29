# Running without a persistent checkout (Composio MCP)

## Choose the right workspace

Verified humans use the hosted platform or [Python SDK](../sdk/README.md) for account-scoped services, private files, schedules and approvals. An SDK session is not an agent identity. A platform Admin can inspect technical configuration; only the verified Owner appoints Admins. Neither privilege makes someone the creator of another person's run.

The installed Pidailey Studio connector's run-status and assignments views are read-only. Seeing an assignment via MCP or receiving a link does not claim a stage, execute a model, upload media or authorize publication. For an external agent, the assigned run, step, current revision, private scoped input and a supported, authenticated controller are all required. If no write-capable adapter has been configured for that agent, hand off manually rather than recording a successful dispatch. Built-in [service jobs](platform-services.md) are separate from production runs: a completed JSON transform is not a completed production stage.

Use [private workspace files](platform-files.md) for explicitly shared human workspace documents. Do not substitute them for Video's owner-bound Drive artifact transport, expose a project folder, or grant a general agent access to every stage. Read only the assigned packet and the evidence that packet requires. Preserve the actual revision and validation result in the existing run log.

## Native controller

Use the approved Composio GitHub account and exact repo; re-fetch live state and registry on every state-dependent reply/change. Pin reads to one commit. Keep full evidence in the execution sandbox; avoid echoing private source, credentials, raw logs or base64.

Use the controller for evidence-bound state mutations. Steps start Unassigned; [native assignment](../orchestrator/NATIVE_ASSIGNMENT.md) requires an explicit canonical assignment through the trusted publisher or genuine separate capability receipt. A durable manual_external assignment is a handoff to the selected chat; re-fetch and claim only when its gates/evidence are ready. It does not authorize automatic dispatch. The automated provider issuer is unconfigured; no fake receipts, defaults or direct hand-editing.

## Generic pipelines

For non-video work, use the explicitly selected run and [generic agent procedure](pipelines.md#agent-work); do not reuse Video report paths, claims or approval gates. Read and pin canonical main, fetch the selected state and actual dependency reports, use the generic controller in an isolated checkout, and publish only the resulting state/report at the exact reviewed head.

## Step packets

New v7 Short packets select only their assigned role under `roles/short/` and [Short master](../orchestrator/SHORT_MASTER.md). V8 Video selects exact immutable `roles/video/topic/` or `roles/video/reference/` and [Video master](../orchestrator/VIDEO_MASTER.md); v9 Clip uses `roles/clip/` and [Clip master](../orchestrator/CLIP_MASTER.md). The actual current state/schema determines the allowed IDs and prerequisites.

1. Use [live runner](production-tools.md#live-work) if configured. Otherwise sync fresh run state, workflow.json, scripts needed by the controller and exact source commit.
2. Run `python3 scripts/workflow.py context --run R --step S --files-only`; fetch the plan's files. This is a read, not claim/approval.
3. Keep full input reports, `live`, `verify_only`, evidence trees, registry, and pinned presets (style, motion, caption donor) on disk. Read current policy/card and assigned role/skills. Preserve required art/media/tool paths.
4. Run `context --run R --step S`, optionally `--known-policy FULL_SHA` only if the complete matching policy is already read. If evidence missing, stop; refresh before writes. Partial snapshot is not evidence of absence.
5. For approval/recovery/mutations, load all files the controller requires, not only the packet. Commit only intended changed paths; never push a sandbox wholesale.

## Run operations

- **No agent create/delete:** direct the human to the authenticated website/SDK lifecycle control. Only Full verified linked Drive identity creates; only the exact verified creator deletes. Unknown historical ownership fails closed. Do not use native init, generic init, GitHub or fixture output as a production lifecycle workaround. Short v7, Video v8 topic/reference and Clip v9 retain their exact masters and designated locks. For a live manual handoff, the Full human stages pending layers and presses Commit once; then fetch persisted canonical assignments. Intent/assign still require the matching reviewed head/revision and trusted receipt. See [native assignment](../orchestrator/NATIVE_ASSIGNMENT.md).
- For new Short v7, record actual owner Internal Hardware approval before 03-production claim, observe current owner/independent QA gates and exact evidence. For v8 Video, record actual owner Internal Hardware approval before topic 05 or reference 03 render claim. V9 Clip uses verified authorized local AutoClip with source rights/topic approval. For Short/Video, record actual owner approval: `workflow.py approve --run R --gate render --backend internal --owner-authorized --quote "<exact words>" --expect-revision N`. Verify controller diff, assigned claim, actual dependencies and authorized private inputs before local rendering. Clips use local AutoClip and have no backend gate. Never infer prior approval or actual execution.
- Claim only the current assigned ready step. Execute controller (reviewed revision required), fetch fresh state SHA, use exact expected blob for write; no auto-rebased multi-file claim. Verify committed diff changes only intended step/revision/controller-generated evidence and bounded log. On conflict re-fetch, revalidate and re-plan; on unintended changes restore authorized entries from parent and report. Finish via controller and verify actual report, artifacts and state. Fetch newest canonical main state, registry and required evidence again after the committed result; run `workflow.py handoff --run R --expect-revision N` at the reviewed revision, not the pre-commit output; keep full reports in the sandbox and reply with only useful results/essential links plus `Please go to [actual assigned agent] for [next task].` Use the actual recorded next assignment and controller readiness; report owner assignment required instead of inventing a default. Preserve mandatory approvals, material evidence gaps and genuine errors.
- Ask format then topic or link. New Short v7 follows its [actual reference/script and voice package procedure](../orchestrator/SHORT_MASTER.md); follow its actual four assigned locks. V8 reference uses real verified analysis before new topic; topic route 01 research. V9 actual source/rights gate precedes AutoClip edit. Selected animation reference verifies both learned presets on main and includes [handoff receipt](../codevideo/presets/README.md#production-handoff). Waiver uses current revision and exact quote; never hand-edit state.
- Artifact registration: `workflow.py artifact add --run R --id X --agent AGENT --type narration --file voice.wav --location <authorized-link>`; verify with `artifact verify --run R --id X --agent AGENT --path voice.wav`. Registry is sole record; required types include narration, timestamps, thumbnail, final_video. Private shadow transfer manifests cannot replace native registry proof.
- Commit audit: `git log -- runs/<run>/` (commit has no self SHA). No media Git writes except allowed preview JPEG.

## New Short v7 commands

The [Short master checkpoints](../orchestrator/SHORT_MASTER.md#native-controller-checkpoints-v7-only) describe the exact v7 evidence and command shapes: `short-reference`, actual owner topic/storyline (private `--draft-dir`), verified narration/alignment, `short-voice-review`, actual independent `short-qa` and private `--publication-evidence`. Refresh reviewed revision between each mutation. Public-safe artifacts store only hashed private media location identifiers; privately authorized recipients receive the actual media locations directly. Never publish the raw Short draft, analysis, alignment, publication receipt or actual private links.

## New Video v8 and Clip v9 commands

Read only your actual schema/route packet and [Video master](../orchestrator/VIDEO_MASTER.md) or [Clip master](../orchestrator/CLIP_MASTER.md). V8 reference `video-reference` pins actual verified source evidence; private approved five-file `--draft-dir`, `--takes-dir` and `--takes-manifest` bind the original script and actual narration; ChatGPT verifies master/alignment and actual captions/chapter times/production QA. V9 Muse uses `clip-source --source-path --source-receipt` and owner approval before editing actual verified authorized source. Both require separate observed `format-qa` and exact owner final approval, then private Claude `--publication-evidence`. No raw private source, script, media, alignment, rights/QA or connector receipt in public Git. Verify exact current revision and actual inputs for each mutation.

## Managed Drive folder convention

Resolve the exact verified [run storage mapping](server-drive.md) by IDs: central `pidailey-server/run/<pipeline>--<run>--<creation_instance>` when enabled and recorded, otherwise the existing verified legacy child. Unknown ownership or unavailable central storage blocks the action; never use the agent's account as fallback. Share only approved individual deliverables as anyone-with-link viewers. `auth.subhajitkey` is a separate private Console authentication file, never an artifact. Agents may not delete runs or folders; only creator-authorized lifecycle/coordinator acts against the exact mapped child after verified canonical deletion.

## Codevideo reference learning

Any agent handles standalone authorized studies, no production claim. Follow [connector study procedure](../codevideo/presets/README.md#github-through-composio), pin codevideo/skills/assets to main SHA, verify presets/catalog on main, commit study updates separately. No raw private footage or unsupported evidence.

New v7 Shorts use [the master](../orchestrator/SHORT_MASTER.md) for reference verification, exact approved script and the Gemini handoff. V8 reference Video uses [its master](../orchestrator/VIDEO_MASTER.md) and [intake](../orchestrator/INTAKE.md). Verify the actual Codevideo publication commit and current selected record bytes, not just a receipt string. After the actual reference checkpoint, set the exact topic via revision-checked select-topic and obtain the owner approvals required by the assigned master. Use the exact current manifest in all downstream packets, plans, gates and artifacts.
