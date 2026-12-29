# Unified pipelines

Video retains its native controller and existing run/artifact paths. The other 15 active domains share a versioned [catalog](../pipelines/catalog.json) and a small dependency-gated controller. Each framework has seven domain-specific views; account/resource/user controls remain global. Dashboard metrics and readiness come from recorded state, never presumed provider execution.

## Domains

| Pipeline ID | Purpose |
|---|---|
| builder | Design, validate and review workflow definitions |
| software | Requirements, implementation, testing and deployment review |
| research | Research questions, evidence, knowledge inventory and synthesis |
| projects | Scope, schedule, prioritization, risks and status |
| orchestration | Task decomposition, assignments and integration |
| data-analysis | Data provenance, analysis, business metrics and verification |
| security | Authorized defensive review and remediation |
| design | Brief, alternatives, prototype and evaluation |
| marketing | Audience, campaign assets, social media, search intent and review |
| documents | Brief, draft, translation/localization, factual review and delivery |
| game-development | Design, implementation, performance and QA |
| support | Triage, proposed solution and reviewed response |
| audio | Brief, original or authorized audio and QA |
| education | Learning objectives, lesson, practice and assessment |
| e-commerce | Shopify store/catalog work, reviewed proposals and QA |

Retired IDs are not active routes or aliases: knowledge → research; business-intelligence → data-analysis; social-media and seo → marketing; localization → documents; productivity → projects. For new work choose the appropriate active ID explicitly. Historical Git evidence and opaque database records remain unchanged; no retired API access is implied.

E-commerce is separate from the 15 Workflow frameworks, with Shopify as its internal feature: Commerce scope → Shopify store review → Draft improvements → Quality and risk review → Owner approval. Supply store/objective and data/privacy/operating constraints; a public-safe Shopify store reference is optional. Use verified authorized exports/evidence only. Provider integration and live commerce mutation are not connected or implied. Confirm actual store/account scope and obtain separate explicit approval for publishing, inventory/price changes, customer communications, purchases or refunds.

## Framework navigation

Both Console and Workflow use the same seven-view structure for all 16 active frameworks. On a fresh approved workspace entry without a selected framework, choose a workflow using the header selector or the getting-started list. Only that framework's links appear (Portal Video starts at Runs; other frameworks at Dashboard). Portal Video retains Runs and Assignments plus five supplementary views. A selected framework without a run still exposes its views with honest empty states. Generic views use the native Video dashboard visual conventions, with responsive run summaries, stage/assignment rows, detailed records, compact controls and directional navigation transitions. The separate Live and Agents tabs were removed because actual run activity, assigned agents and gated controls are available in the selected-run summary or Assignments. The existing scoped backend and CLI views, including Agents, remain compatible.

| Video equivalent | Other framework function |
|---|---|
| Pipeline / Dashboard | Select an existing run, inspect its state, exact verified creator ID and permitted actions. Human-only Create; Delete only for the exact verified creator. Preserve stage controls. |
| Handoffs | Actual dependency and stage-to-agent handoff record; no automatic dispatch. |
| Assignments | Review and batch-confirm pending-stage agent selections. |
| Recovery | Identify actual blockers; explicitly release an eligible claim at the reviewed revision, requeue and invalidate its approval. |
| Quality | Inspect pinned criteria, approvals and actual verified report evidence. |
| Review | Inspect revision/event history and actual approval gates; explicit approvals only. |
| Analytics | Derive counts and progress from canonical run states; provider-specific telemetry is unavailable without verified configuration. |

Each framework owns its run views, not account, Users or API/Resource monitor controls. These remain global and role-filtered; the Portal Resource monitor includes API usage. Help & support is in the Portal Account menu. Video retains its native pipeline controller, existing run paths, artifacts and domain-specific operations. Cross-domain records never substitute for the selected run. A run does not activate any external provider or grant a new capability.

## Run and assignment controls

Natural-language entrypoints resolve a requested framework via the catalog, but agents never initialize or delete a production run. Direct the human to the authenticated website or SDK; the human chooses template inputs, objective and (for Video) format. Never infer missing inputs, bypass owner confirmation, or use raw Git writes as a lifecycle workaround.

Use a pipeline-specific, non-sensitive run ID and objective. A human Full session with exact verified Drive identity explicitly creates a run via website/SDK; all stages start pending and Unassigned. Only the exact verified creator may delete and authorize cleanup of the run's exact immutable storage mapping. Unknown/unverified historical creators cannot be inferred or deleted through lifecycle controls. The Video saved-plan selector uses Short (Topic), Short (Reference), Long (Topic), Long (Reference) and Clip. Both Short choices open the same existing v7 blueprint; the route is selected at run intake. Stage multiple pending assignment edits locally and press Commit once. A single revision-bound batch persists only changed selections; no-op selections do not write. Invalid or stale changes are rejected as a whole; refresh and review the latest source before retrying.

Read-only users may inspect authorized runs. None, pending or revoked users cannot access them. The selected agent may claim an eligible stage only after dependencies and its required approval are complete. Completion requires that same claimed agent and actual deliverable report. A completed stage is not proof of external execution unless evidence establishes it. Approvals require the owner's exact words at the reviewed revision, never a generated quote. A global Full account is not an all-provider execution capability.

## Agent work

1. Read [AGENTS.md](../AGENTS.md), your own card, and confirm the explicitly assigned domain/run/stage. Do not scan unrelated pipelines, reports or agents. Fetch latest canonical `main`, its exact commit SHA, the selected `pipeline-runs/<pipeline>/<run>/state.json`, and only the pinned definition and necessary dependency reports. The run's definition snapshot is authoritative; template updates do not rewrite old runs.
2. In a reviewed, pinned checkout, use the standard-library [controller](../scripts/pipelines.py). It performs local validation and file writes, not an automatic remote push. Connector-only agents can fetch the required files and execute the same controller in their sandbox. Maintain the exact original blob SHA and reviewed head for the eventual GitHub CAS.
3. Inspect status, then claim your assigned ready stage. Verify any required evidence and owner gate before local claim. Canonically persist the state with exact-head CAS before work, re-read and verify the claim. Do the distinct stage's actual work and record its deliverable plus source, tests or measured evidence. Finish locally, then atomically commit only its report and updated state at the exact reviewed current head, verify hashes, and re-read main for the next assignment.
4. The canonical repository is public. Human Create/Delete and agent approve/complete require actual explicit public-safe confirmation (`public_safe:true` for the API; `--public-safe` for the applicable controller actions). Do not include private inputs, customer/client records, credentials, tokens, PII, raw private metrics, unpublished assets, copyrighted source media or confidential evidence in public Git. Store sanitized findings/digests and opaque, authorized public-safe references only; preserve private evidence in a permitted private location. If required access, capability or scope is missing, stop and report the specific blocker. Do not infer an agent, approval, permission, paid provider, or dispatch.

Examples: replace placeholders with actual reviewed values. `--confirmed` and `--quote` reflect an actual owner confirmation, not a convenience flag or invented authority.

```sh
python scripts/pipelines.py list
python scripts/pipelines.py status --pipeline software --run RUN
python scripts/pipelines.py assign --pipeline software --run RUN --expect-revision N --confirmed --changes JSON
python scripts/pipelines.py approve --pipeline software --run RUN --expect-revision N --confirmed --public-safe --step STEP --quote OWNER_QUOTE
python scripts/pipelines.py claim --pipeline software --run RUN --expect-revision N --confirmed --step STEP --agent AGENT
python scripts/pipelines.py release --pipeline software --run RUN --expect-revision N --confirmed --step STEP --agent AGENT
python scripts/pipelines.py complete --pipeline software --run RUN --expect-revision N --confirmed --step STEP --agent AGENT --report FILE --public-safe
```

A batch assignment payload is a JSON array of `{"step":"actual-step-id","agent":"ChatGPT"}` entries; use a JSON null agent only to clear a pending assignment. Valid identities are ChatGPT, Claude, Gemini and Muse. Always use the actual recorded identity, not its recommendation. Native Video uses the same explicit Full selection principle for pending stages; its registry `required_agent` field is a recommendation for compatibility. The actual graph, role-specific proofs, separate independent review and assigned-only claims remain mandatory. On the web Assignments view, only actual existing runs are listed; create runs from the Runs tab.

## Builder custom definitions

For a custom definition, use `python scripts/pipelines.py validate-definition --file FILE`. The definition must have a `custom-` ID, an acyclic dependency graph (forward references allowed), and explicit approval gates for every custom stage. Up to 24 stages, input fields and metrics each; lowercase domain/run IDs up to 64 characters. UTF-8 byte limits: definition labels/descriptions 2,000, stage text/approval quotes 4,000, individual inputs/objective 12,000, report 65,536. URL input is inert HTTP(S) with no embedded credentials; it does not fetch or authorize external access. Only the verified human's Builder creation in website/SDK may pin that reviewed definition. Do not create a canonical run with the local controller. Its tasks use the same revision, access and approval controls. Validation alone neither registers a live run nor changes the catalog.

## SDK

Use `pidailey module` to list Workflow and E-commerce. `pidailey module workflow` lists the 15 Workflow frameworks; append the framework ID for scoped help. `pidailey module e-commerce` lists Shopify; append `shopify` for reviewed run commands. Existing direct active framework commands remain supported; retired names do not silently remap; see [SDK module help](../sdk/README.md#module-help). Use the matching SDK after authenticated sign-in, or the source controller above for isolated connector work. The GitHub run remains authoritative.

## Website API

The role-checked catalog and stage APIs use GET `/api/pipelines`, GET `/api/pipelines/<pipeline>/<run>` and confirmed POST to that existing run route. It is not a creation/deletion endpoint. Stage actions carry the reviewed revision: assign (changes), claim (step and agent), complete (step, agent and report), approve (step and exact quote), release (step and existing claimed agent, explicit confirmation; claimed stage only). Approve/complete require `public_safe:true`. The dedicated human-only [run lifecycle API](#owner-run-lifecycle) handles creation/deletion separately. The server publishes one GitHub commit using exact-head compare-and-swap. Never retry an ambiguous result blindly; reread current state.

Use `pidailey <framework> view RUN VIEW` for scoped views, `report RUN STEP` for verified reports and `release RUN REVISION STEP AGENT` for explicit recovery within that module. The compatibility command `pipeline-resolve REQUEST` selects a domain without execution.

For a selected run, GET `/api/pipelines/<pipeline>/<run>/<view>` supports `agents`, `recovery`, `quality`, `handoffs`, `review`, `analytics` and `reports`; response includes pipeline, run, revision, exact source head, view and its recorded data. GET `/api/pipelines/<pipeline>/<run>/reports/<step>` reads the exact verified report and digest for that step. No provider telemetry, private account data or simulated execution is inferred by these views. Recovery release never claims another stage or triggers unreviewed execution.


## Owner run lifecycle

Across all 16 active frameworks, the authenticated human website/SDK lifecycle is the only supported Create/Delete route. GET `/api/run-lifecycle` returns availability, reviewed source head, actual runs, revisions, verified creator ID/label where available, and `can_delete`. The human confirms the exact action against that reviewed head/revision: `Create <pipeline>/<run>` or `Delete <pipeline>/<run>`; creation proves absence (revision zero), deletion reviews the existing revision. POST uses `action`, `pipeline`, `run`, `quote`, `confirmed:true`, `public_safe:true`, `expected_head` and `expected_revision`; create also supplies the actual objective/inputs or native format/brief. A Full principal must have a currently registered linked Drive identity in the selected dedicated Auth Config and a verified session; setup-pending, master-only or agent credentials do not authorize lifecycle actions. New verified dedicated connections default Full only after verified email and inbox-code authentication; owner restrictions and revocation remain effective, and only the sole verified owner manages account access. Delete requires the exact creator's stable verified ID and matching canonical creation receipt; never infer ownership from email, display name, Git author or agent. Unverified ownership fails closed. Locally isolated test fixtures are not production authority.

Canonical source and the private immutable ownership receipt bind the exact creation instance and genesis lineage; a separate immutable deletion receipt retains the exact creator, instance, revision and commit. The same verified creator may explicitly request `Repair Drive <pipeline>/<run>` at the reviewed head/revision. An absent-run repair also requires the previously verified creation instance and revision zero; no repair may guess the owner or remove a different instance. A pending reservation may mean the commit succeeded but its response was lost: never age-delete unresolved ownership receipts; require exact current-head/instance reconciliation. Verified ownership and deletion evidence remain durable. Run artifacts follow the exact [server Drive or legacy storage mapping](server-drive.md), separate from the creator's linked authentication identity. Central mappings never fall back. Only approved individual deliverables may be shared anyone-with-link viewer. Never publish account details or share roots, folders or authentication files.

## Safety and verification

Do not interpret a run, assignment, approval or report as blanket authorization for external spending, sending, posting, deployments, provider operation or accessing private records. Every consequential action remains separately authorized. Defensive security reviews require explicit scope; do not operate on third-party targets without permission. Audio/media must be original, public domain or supplied/authorized for the intended use. Provider connections are not simulated.

Before release: verify catalog schema and dependency DAGs, all 15 generic domain human lifecycle and existing assignment/claim/approval/completion paths, conflict and no-op behavior, cross-domain isolation, role/access boundaries, current Video regression suite, all 16 × 7 Console/Portal run-view routes (both empty and populated states), heading/label parity, Portal initial empty selection, switching, refresh/reload, desktop/mobile navigation, global role-filtered controls, source/package parity and linked documentation. Live provider execution requires real credentials/entitlements and an authorized task; synthetic test coverage is not proof of these capabilities.

### CI and isolation

A proven exact-parent commit containing only canonical universal run files uses the focused run validator, not the full development suite. Mixed, malformed, rewritten or unproved changes run full CI. The validator groups exact tree paths once per run and reads the immutable head catalog once per creation batch; definitions remain pinned and old/new state/report checks unchanged. The signed Video snapshot remains current for the shared GitHub head.
