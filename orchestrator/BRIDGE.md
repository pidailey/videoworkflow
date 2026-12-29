# Read-only workflow bridge (shadow mode)

The canonical source of assignment, approval, readiness, and artifacts remains
`workflow.json` and the existing run controller. The bridge does not claim,
complete, approve, reassign, dispatch, upload, publish, or write production state.
It does not construct a provider client or transmit snapshots to an external
endpoint. It only produces the narrow coordinator snapshot in memory.

## Dry run from the native snapshot runner

From the project root, after independently reviewing the exact latest run
revision and SHA with the normal owner process, use the configured verified
Git or Composio snapshot runner. For a checkout, verify that its `origin` is
the canonical `pidailey/workflow` repository before use.

```python
import json
from pathlib import Path
from pidailey.live import Git, Session
from orchestrator.bridge import snapshot_from_session

# Replace only with the exact reviewed run ID, main commit SHA, and revision.
session = Session(Git(Path.cwd()), Path.home() / ".pidailey" / "shadow-cache")
payload = snapshot_from_session(
    session, "reviewed-run",
    expected_head="0123456789abcdef0123456789abcdef01234567",
    expected_revision=1,
)
print(json.dumps(payload, indent=2))
```

This is a review, not a dispatch. The native runner may fetch public repository
objects and update its local observation ref/cache; it never pushes or alters
the checkout. If the head or revision changed, stop and refresh the review.
`snapshot_from_run` is the lower-level adapter for an already validated
`Session.snapshot` object, not a constructor for arbitrary JSON.

Every step uses the controller's effective format and graph. The controller's
recorded/default agent is shown only as `canonical_agent` for audit; it is never
an assignment in the shadow queue. Every unassigned layer starts with `agent: null`,
`selection_revision: null`, `selection_authorized: false` and `ready: false`.
A user must manually select an available agent in their authenticated account,
and the coordinator must validate that account's persisted selection and
canonical authorization before execution. Without the trusted signed receipt path described below, this bridge cannot
supply or infer that selection. In particular, canonical recommended agents and assignment-log
receipts are not user choices in a different account. Existing live runs and
assignments remain untouched. Availability remains `unknown` and capabilities
unverified; no provider is substituted or automatically leased. A canonical
`manual_external` handoff is only for the explicitly chosen agent's own chat.
It is never a shadow selection or provider job: even a matching private
selection receipt leaves `agent:null,selection_authorized:false,ready:false`
with reason `manual_external_handoff`. The queue rejects scheduling claims
bearing that marker.

Owner approval requires the canonical recorded review quote, revision, and
scope digest, with no synthesized or replayed receipt. The raw quote, report
text, private notes, media paths, and reference URL are not exposed in the
queue payload. The per-step digest covers assignment and relevant inputs,
gate evidence, artifact receipts/checksums and policy blobs; unrelated head
changes or revisions do not alter it. Local required artifact bytes and report
bytes are checked, with bounded reads. For HTTPS media the controller's existing
verification receipt is used; no media is downloaded or re-probed here.
Only supported exact schema/route state may grant scheduling evidence; never upgrade unverified inputs or approvals.

## Optional signed selection handoff (trusted server only)

After an authenticated account has manually selected a layer, the coordinator
can issue a short-lived signed selection receipt using
`GET /v1/runs/:run/selection-receipts`. This endpoint is coordinator-only, not a
public terminal or unauthenticated user endpoint. A trusted server can pass its
response into the same bridge; never accept account identity or the verifier
key from user input.

```python
from orchestrator.bridge import TrustedSelectionVerifier, snapshot_from_session

# Trusted server objects: verified_actor, server_config, coordinator_response.
verifier = TrustedSelectionVerifier(
    account_id=verified_actor.account_id,
    secret=server_config.ORCHESTRATION_AUTH_SECRET,
)
payload = snapshot_from_session(
    session, reviewed_run_id,
    expected_head=reviewed_head, expected_revision=reviewed_revision,
    selection_receipts=coordinator_response["receipts"],
    selection_verifier=verifier,
)
```

The signature, audience, trusted account, assignment, selected canonical agent,
source SHA/revision, input digest, selection revision and expiry are all
validated. Only matching signed receipts can set `agent`,
`selection_revision`, or `selection_authorized`; a verified manual choice still
does not bypass dependencies, artifact checks, owner gates or provider
availability. The queue independently rechecks its current account-scoped
selection revision and eligibility before accepting a snapshot/lease. An
identical current receipt may be used for an idempotent read-only projection,
but stale/cross-account/other-source/tampered receipts fail, and duplicate
assignment receipts in one batch are rejected. No key, account ID, receipt,
or provider secret is published to Git or emitted in the projection. This code
does not fetch the endpoint, sign receipts, or execute providers automatically.

## Reference-first intake

```python
from orchestrator.bridge import public_reference_intake

intake = public_reference_intake("https://youtu.be/abcdefghijk")
print(intake)
```

Only a valid HTTPS YouTube video link is accepted and normalized by the existing
controller parser. Output describes the proposed unassigned intake for the
canonical `01-reference` step, **not** analysis, a claim, or permission to reuse
footage/music. It performs no download, external AI call, or workflow creation.
V7 Short uses [Short master](SHORT_MASTER.md), v8 Video [its immutable route](VIDEO_MASTER.md), v9 Clip [its source-rights/autoclip gate](CLIP_MASTER.md); follow the actual schema-specific owner gates before work; no draft or bridge response grants an actual stage claim. The normal owner-reviewed controller
intake/approval process remains authoritative.

## Synthetic checks

```sh
python -m unittest discover -s tests -p test_orchestration_bridge.py -v
```

Tests use temporary local fixtures. They cover reference ordering and validation,
Unassigned per-account boundary, canonical assignment evidence, gate/report/artifact
SHA drift, stale source head/revision denial, and no private quote/reference
leakage. No live run, provider credentials, or paid API calls are used.
