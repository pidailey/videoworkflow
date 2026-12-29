# Native controller manual assignments

New runs initialize **every active layer as Unassigned**. Agents are configured
candidates, not defaults. In existing v6 runs, 01 Intake is required before 02 Research. For new Short v7, the designated sequence is ChatGPT 01-reference → Gemini 02-voiceover → ChatGPT 03-production → Claude 04-upload; [the master](SHORT_MASTER.md) defines the handoffs and separate owner gates/independent QA. A designated chat is not an assignment or provider capability. The owner explicitly confirms each actual canonical pending selection; v7 allows only its designated agent or Unassigned. Downstream gates and artifact registry remain intact. No automatic reassignment.

## Owner-reviewed initialization

Use the existing controller from the canonical reviewed repository checkout.
Example (choose the actual format/direction/brief and exact owner words):

```sh
python scripts/workflow.py init --run RUN --format clip \
  --topic 'confirmed topic' --brief 'reviewed brief' --owner-authorized --quote '<exact owner authorization>'
```

For v7 Short use the format-specific [master](SHORT_MASTER.md) and exact controller intake; for existing v6 Short/Video use the reviewed direction flag (`--direction default`,
`--direction original`, or saved style selection), or the validated public
`--reference URL`. A supplied YouTube reference keeps the canonical
`01-reference` intake before research but does **not** assign any agent. The workflow requires topic-only intake rather than skipping it; clips use rights-cleared source intake. Do not pass `--agent` during initialization. No automatic assignment.

## Explicit manual external handoff (Full Access live-run control)

The configured trusted publisher accepts a **confirmed** Full-account action on a
one or more pending layers of an actual current run. Local selection does not
publish; the Commit button verifies the reviewed canonical Git head/revision,
native state and every configured candidate. A successful batch is a single
exact-head commit to main, visible to approved readers on refresh. Reject
conflicts and invalid batches without partial publication; unchanged choices
do not write. Existing explicit one-role SDK actions remain supported. Private drafts remain separate.
No account identity, credential or raw receipt is published.

The canonical manual external record has `mode: "manual_external"`, a source
head/revision, intent and confirmation/receipt digests, selection revision,
issue/expiry and recorded time. It has **no capability_digest**. Its matching
audit log has `policy: "manual-external-v5"` and the structured confirmation
`Full Access confirmed manual handoff of STEP to AGENT at revision N`
(not a fabricated literal owner statement). The private proof has separate
audience `pidailey-controller-manual-handoff-v1` and separate
`MANUAL_HANDOFF_AUTH_SECRET` HMAC key. Only the trusted server may sign it; the
private `ORCHESTRATION_ACCOUNT_ID` is not stored in Git. The exact claims
are `aud, account_id, run_id, assignment_id, agent_id, selection_revision,
source_head, source_revision, input_digest, owner_quote_sha256, iat, exp`.
The intent digest binds the exact head, raw state, artifact registry, configured
policy, selected step/agent, revision, confirmation hash and manual mode. The
receipt expires within five minutes **before consumption**; after committed,
the assignment survives that expiry until explicitly changed. It is not a
provider availability or capability proof.

When using the native controller with a separately trusted manual publisher
receipt, use the existing commands with `--mode manual_external`:

```sh
python scripts/workflow.py assignment-intent --mode manual_external \
  --run RUN --step STEP --agent AGENT --owner-authorized \
  --quote 'Full Access confirmed manual handoff of STEP to AGENT at revision N' \
  --expect-head SHA --expect-revision N
python scripts/workflow.py assign --mode manual_external \
  --run RUN --step STEP --agent AGENT --owner-authorized \
  --quote 'Full Access confirmed manual handoff of STEP to AGENT at revision N' \
  --expect-head SHA --expect-revision N --receipt-file /private/manual-receipt
```

Use exact configured candidate names. For v6, all configured agents may be explicitly selected, never automatically. For v7 Short, only the designated agent for that stage or Unassigned is eligible. To clear a pending assignment use
`--agent Unassigned` and the matching confirmation, which binds a null target.
It records a new revision and a clear event; no prior receipt is replayed.
Claimed, done, blocked and skipped steps cannot be changed by the pending
assignment control. Release/recovery of a claimed or blocked step requires the
existing explicit owner procedure, then a fresh separate manual choice.

A manual external assignment **does not claim the step or dispatch any job**.
Open the selected agent's actual chat and have it read fresh canonical state
and registry, prepare the assigned packet, verify evidence and all independent
gates, then explicitly claim with `--expect-revision N` and an exact fresh
source commit/expected-head write. Use the actual configured agent, never
impersonate another chat. Report/artifact verification, approvals, render
provenance and publication rules remain unchanged. Do not infer actual provider
activity, results or entitlement from the assignment. If an agent lacks tools
needed for its assigned task, report the genuine blocker.

The manual publisher must be configured with the dedicated credential and
receipt key; without them the action is unavailable, not a private-planning
success or an automatic-provider fallback.

## Automated capability assignment (separate existing mode)

An authenticated account's manual selection in the shadow coordinator is not
an assignment in the public production controller. For capability-backed work, the owner must
authorize the selected configured agent for the precise pending step, on the
fresh current revision and committed canonical main SHA, and a trusted issuer
must verify that agent's actual capability for the step.

Read-only intent for owner review (no assignment, no capability probe):

```sh
python scripts/workflow.py assignment-intent --run RUN --step STEP --agent AGENT \
  --owner-authorized --quote '<exact owner authorization>' \
  --expect-head SHA --expect-revision REVISION
```

The digest binds the selected agent, step, exact owner words, run state,
artifact registry, relevant policy, source HEAD and revision. The local
checkout must match the reviewed commit with clean affected files; the
controller checks its own source files against that checkout. No account ID
or credential appears in the intent output.

After a trusted issuer has authenticated the account, verified the manual plan,
confirmed real provider capability, and bound the exact intent, it may issue
a short-lived signed receipt with audience
`pidailey-controller-assignment-v1`. It is intentionally distinct from the
shadow planning receipt. Private trusted configuration provides
`ORCHESTRATION_AUTH_SECRET` and the verified `ORCHESTRATION_ACCOUNT_ID`; neither
is accepted as a user argument to the command or saved to the repository.
Use the issued receipt in a private bounded file **outside** the checkout:

```sh
python scripts/workflow.py assign --run RUN --step STEP --agent AGENT \
  --owner-authorized --quote '<same exact owner authorization>' \
  --expect-head SHA --expect-revision REVISION --receipt-file /private/receipt
```

The signature, audience, account, agent, assignment, source revision/head,
intent digest, actual capability receipt and time window (maximum five
minutes) must match. The public revision stores digest evidence, not the raw
token or private account ID. Only a pending layer is eligible;
changes use the same fresh process.
If the pending capability receipt expires, refresh it from the real trusted
issuer before claiming. The controller's owner gates and report/media SHA
checks remain independent of assignment. A claim also requires the
current reviewed `--expect-revision`. The native live runner continues to
verify source HEAD/revision in its claim transaction.

**Current integration boundary:** the shadow coordinator issues signed
account-scoped planning receipts; the genuine controller assignment/capability
issuer is not yet connected. The [private issuer helper](ISSUER.md) has tested code only and requires a real account-specific provider adapter and trusted current administrative/selection resolver. No test receipt, inferred provider availability,
or planning receipt is a production capability proof. New layers cannot use the automated path until a trusted provider issuer is available. Manual external handoffs use the separate trusted publisher described above, not this capability gate. The synthetic tests verify
the native enforcement, not any deployed provider integration or actual
capability. Do not manually edit the public state to bypass this boundary.

Unassigned work cannot be prepared, claimed, or used to register artifacts;
the native dispatch path does not probe or enqueue providers when no
manually assigned layer is ready. A successfully assigned layer still needs
its native approval, dependency and artifact checks.

## Network-free regression

```sh
python -m unittest discover -s tests -p test_manual_assignments.py -v
python -m unittest discover -s tests -p test_orchestration_bridge.py -v
```

The tests use local temporary Git repositories, synthetic account IDs, keys and
HMAC fixtures. They check no default agent or provider dispatch, owner
authorization and capability/receipt integrity, stale input or revision
rejection, explicit non-default assignment, unchanged legacy behavior, and
no production writes or external provider calls.

For v7 Short see [Short master](SHORT_MASTER.md); all four assignments remain real confirmed selections. For v6 animation intake, see [Reference / intake](INTAKE.md): recommended host/agent choices do not assign any step. Reference → verified style publication → explicit topic confirmation → assigned research, preserving all gates.
