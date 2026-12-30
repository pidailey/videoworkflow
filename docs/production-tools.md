# Pidailey agent quick guide

Follow [agent policy](../AGENTS.md#choose-the-task-first) and your card. Production work requires a canonical explicit assignment. A durable manual external handoff lets the selected chat claim after fresh state/registry, verified evidence and gates; the separate automated mode requires a current genuine capability receipt. No default agent, shadow completion or stale evidence grants a claim. See [native assignment](../orchestrator/NATIVE_ASSIGNMENT.md).

## Live work

With the configured runner, use one command per task from the project root.

| Need | Command |
| --- | --- |
| Recorded progress only | `python3 -m pidailey status --brief --run RUN` |
| Readiness and blockers | `python3 -m pidailey status --run RUN` |
| Assigned work | `python3 -m pidailey prepare --run RUN --step STEP --agent AGENT` |

Brief status reads fresh state and the artifact registry. It cannot establish readiness or authorize work. For “check” or “continue”, follow your card and complete the ready step. Never act on stale data. After verifying completion, read the latest canonical state and use the verified post-publication live runner handoff or `workflow.py handoff --run R --expect-revision N` on that exact reviewed revision. If the fresh read fails, report the need to refresh rather than guessing the next agent. Reply with only useful results and essential links, then `Please go to [actual assigned agent] for [next task].` If unassigned, say owner assignment is required for that task. Keep any real blocker or required approval; never imply a provider was dispatched.

Use the packet for your schema-specific role, inputs and relevant skill sections. New Short v7 uses [Short master](../orchestrator/SHORT_MASTER.md); new Video v8 uses the immutable [Video route](../orchestrator/VIDEO_MASTER.md); new Clip v9 uses [Clip master](../orchestrator/CLIP_MASTER.md). Reuse only unchanged instructions still in context. Keep full evidence for checks. Without the runner use [Composio step packets](mcp.md#step-packets).

The producer and consumer use the [verified server package handoff](server-drive.md#verified-manual-agent-package-handoff) for native drafts and dynamic supporting files; `claim --handoff-input PRIVATE_ZIP` requires current scoped ZIP(s).

## Open as needed

- [Claims, completion, upload reservation, approvals and resume](production-reference.md#live-work)
- [Private setup, connectors and dispatch](production-reference.md#private-profiles-and-integration)
- [Scripts, media, rendering and workflow review](production-reference.md#editorial-and-production)
- [Analytics and learning](production-reference.md#measurements)
- [Feature index](production-reference.md#implementation-index)
