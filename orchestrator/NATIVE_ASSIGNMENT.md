# Native controller manual assignments, v5

New runs initialize **every active layer as Unassigned**. Agents are configured
candidates, not defaults. The canonical graph, approval gates, original-content
requirements and artifact registry are unchanged. Historical v2–v4 runs retain
their exact recorded assignment/cover semantics; no migration, rewriting or
automatic reassignment occurs.

## Owner-reviewed initialization

Use the existing controller from the canonical reviewed repository checkout.
Example (choose the actual format/direction/brief and exact owner words):

```sh
python scripts/workflow.py init --run RUN --format clip \
  --brief 'reviewed brief' --owner-authorized --quote '<exact owner authorization>'
```

For new Short/Video runs use the reviewed direction flag (`--direction default`,
`--direction original`, or saved style selection), or the validated public
`--reference URL`. A supplied YouTube reference keeps the canonical
`05-reference` analysis layer ahead of research but does **not** assign any
agent. Do not pass `--agent` during v5 initialization. The step set remains
unassigned until individually authorized; the optional reference layer is
skipped by the existing rules when there is no reference.

## Explicit per-layer assignment

An authenticated account's manual selection in the shadow coordinator is not
an assignment in the public production controller. For v5, the owner must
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
token or private account ID. Only a pending layer is eligible; v5
reassignments use the same fresh process, never the legacy `reassign` command.
If the pending capability receipt expires, refresh it from the real trusted
issuer before claiming. The controller's owner gates and report/media SHA
checks remain independent of assignment. A v5 claim also requires the
current reviewed `--expect-revision`. The native live runner continues to
verify source HEAD/revision in its claim transaction.

**Current integration boundary:** the shadow coordinator issues signed
account-scoped planning receipts; the genuine controller assignment/capability
issuer is not yet connected. The [private issuer helper](ISSUER.md) has tested code only and requires a real account-specific provider adapter and trusted current administrative/selection resolver. No test receipt, inferred provider availability,
or planning receipt is a production capability proof. New v5 layers correctly
remain blocked until a trusted issuer is available. The synthetic tests verify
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

For new animation intake, see [Muse-first intake](INTAKE.md): recommended host/agent choices do not assign any step. Reference → verified style publication → explicit topic confirmation → assigned research, preserving all existing gates and legacy runs.
