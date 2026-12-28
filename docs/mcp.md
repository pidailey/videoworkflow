# Running without a persistent checkout (Composio MCP)

Use the approved Composio GitHub account and exact repo; re-fetch live state and registry on every state-dependent reply/change. Pin reads to one commit. Keep full evidence in the execution sandbox; avoid echoing private source, credentials, raw logs or base64.

V4/v5 require the controller for evidence-bound state mutations. V5 additionally starts unassigned; [native assignment](../orchestrator/NATIVE_ASSIGNMENT.md) requires an explicit canonical assignment through the trusted publisher or genuine separate capability receipt. A durable manual_external assignment is a handoff to the selected chat; re-fetch and claim only when its gates/evidence are ready. It does not authorize automatic dispatch. The automated provider issuer is unconfigured; no fake receipts, defaults or direct hand-editing.

## Step packets

1. Use [live runner](production-tools.md#live-work) if configured. Otherwise sync fresh run state, workflow.json, scripts needed by the controller and exact source commit.
2. Run `python3 scripts/workflow.py context --run R --step S --files-only`; fetch the plan's files. This is a read, not claim/approval.
3. Keep full input reports, `live`, `verify_only`, evidence trees, registry, and pinned presets (style, motion, caption donor) on disk. Read current policy/card and assigned role/skills. Preserve required art/media/tool paths.
4. Run `context --run R --step S`, optionally `--known-policy FULL_SHA` only if the complete matching policy is already read. If evidence missing, stop; refresh before writes. Partial snapshot is not evidence of absence.
5. For approval/recovery/mutations, load all files the controller requires, not only the packet. Commit only intended changed paths; never push a sandbox wholesale.

## Run operations

- V5 owner-authorized init: `workflow.py init --run R --format short|video|clip --brief ... --owner-authorized --quote "<exact words>"`. No agent on init. Intent requires exact current head/revision and selected agent; assign additionally requires the trusted private receipt matching its mode. To use the Full Access manual external handoff, confirm the pending layer in the live-run assignment control, then fetch the persisted canonical assignment. See [native assignment](../orchestrator/NATIVE_ASSIGNMENT.md). Existing v2–v4 only retain legacy default/cover behavior, including recorded `agent_overrides`.
- Before short/video 09 claim, record actual owner choice: `workflow.py approve --run R --gate render --backend internal|better_colab_mcp --owner-authorized --quote "<exact words>" --expect-revision N`. Verify controller diff and present recorded backend card before claim/render. Clips use internal. Better Colab MCP needs a verified private same-host worker ([setup](colab.md)); connector-only agents cannot execute it. Legacy `colab` is read-only historical evidence. Never infer prior approval.
- Claim only the current assigned ready step. Execute controller (v5 reviewed revision required), fetch fresh state SHA, use exact expected blob for write; no auto-rebased multi-file claim. Verify committed diff changes only intended step/revision/controller-generated evidence and bounded log. On conflict re-fetch, revalidate and re-plan; on unintended changes restore authorized entries from parent and report. Finish via controller and verify actual report, artifacts and state. Fetch newest canonical main state, registry and required evidence again after the committed result; run `workflow.py handoff --run R --expect-revision N` at the reviewed revision, not the pre-commit output; keep full reports in the sandbox and reply with only useful results/essential links plus `Please go to [actual assigned agent] for [next task].` Use the actual recorded next assignment and controller readiness; report owner assignment required instead of inventing a default. Preserve mandatory approvals, material evidence gaps and genuine errors.
- Legacy v2/v3 historical no-code procedure only: after verifying exact graph/owner choice, claim assigned pending step with prerequisites/gates/artifacts satisfied; record agent/claimed_at and increment revision by one using fetched blob SHA. Commit report before done; never mark artifact verified manually. Legacy approval records exact quote/time; cleanup only after final approval and upload done. Prefer supported controller; never apply manual state edits to v4/v5.
- Reference direction chosen at new short/video intake. Selected reference uses assigned 05 before 01, verifies both learned presets on main and includes [handoff receipt](../codevideo/presets/README.md#production-handoff). Old runs retain recorded graph. Waiver uses current revision and exact quote; never hand-edit skipped.
- Artifact registration: `workflow.py artifact add --run R --id X --agent AGENT --type narration --file voice.wav --location <authorized-link>`; verify with `artifact verify --run R --id X --agent AGENT --path voice.wav`. Registry is sole record; required types include narration, timestamps, thumbnail, final_video. Private shadow transfer manifests cannot replace native registry proof.
- Commit audit: `git log -- runs/<run>/` (commit has no self SHA). No media Git writes except allowed preview JPEG.

## Managed Drive folder convention

Resolve connected account's private `subhajit-workflow/<run-id>/` by IDs; no loose files or other accounts. Share only individual authorized media. Root `auth.subhajitkey` is private sign-in, never a workflow artifact. Old downloaded `key.subhajitkey` copies are compatibility only. On authorized Git removal, trash only the verified exact managed run child, recoverable; never root, key or unrelated legacy folders.

## Codevideo reference learning

Any agent handles standalone authorized studies, no production claim. Follow [connector study procedure](../codevideo/presets/README.md#github-through-composio), pin codevideo/skills/assets to main SHA, verify presets/catalog on main, commit study updates separately. No raw private footage or unsupported evidence.

New intake-pinned Shorts/Videos use [Muse-first intake](../orchestrator/INTAKE.md). Verify the actual Codevideo publication commit and current selected record bytes, not just a receipt string. After 05 completes, set the exact topic via revision-checked select-topic; research cannot begin until this and manual assignment are confirmed. Use the exact current manifest in all downstream packets, plans, gates and artifacts.
