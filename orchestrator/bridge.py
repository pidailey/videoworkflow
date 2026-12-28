"""Read-only adapter from a verified Pidailey run controller to a shadow queue.

No dispatch, provider probe, approval, run mutation, or network transfer here.
Use snapshot_from_session with the configured, read-only native snapshot runner.
"""
from __future__ import annotations

import base64
import hmac
import json
import re
import time
from pathlib import PurePosixPath
from urllib.parse import urlparse

from scripts import workflow as wf


class BridgeError(ValueError):
    """Snapshot cannot safely represent the current controller state."""


_HEX40 = re.compile(r"[0-9a-f]{40}\Z")
_HEX64 = re.compile(r"[0-9a-f]{64}\Z")
_RUN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}\Z")
_STEP = re.compile(r"[a-z0-9-]{1,50}\Z")
_STATES = {"pending", "claimed", "done", "skipped", "blocked", "failed", "cancelled"}


_RECEIPT_AUD = "pidailey-assignment-selection-v1"
_RECEIPT_FIELDS = {"aud", "account_id", "run_id", "assignment_id", "agent_id",
                   "selection_revision", "source_head", "source_revision",
                   "input_digest", "iat", "exp"}
_RECEIPT_PART = re.compile(r"[A-Za-z0-9_-]{1,4096}\Z")
_ACCOUNT_ID = re.compile(r"[A-Za-z0-9_-]{1,128}\Z")


def _b64_decode(value):
    if not isinstance(value, str) or not _RECEIPT_PART.fullmatch(value):
        raise BridgeError("Invalid signed selection receipt")
    try:
        decoded = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except (ValueError, TypeError):
        raise BridgeError("Invalid signed selection receipt") from None
    if base64.urlsafe_b64encode(decoded).rstrip(b"=").decode("ascii") != value:
        raise BridgeError("Invalid signed selection receipt")
    return decoded


def _strict_object(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise BridgeError("Invalid signed selection receipt")
        obj[key] = value
    return obj


class TrustedSelectionVerifier:
    """Verifier for authenticated coordinator-issued receipts.

    Construct solely in trusted server code using the verified actor's account
    and its private configured ORCHESTRATION_AUTH_SECRET. Never accept either
    argument from a terminal/user request body. A valid receipt is only
    selection evidence; the queue independently checks the current persisted
    account plan/revision at snapshot acceptance and lease creation.
    """

    __slots__ = ("_account", "_key")

    def __init__(self, *, account_id, secret):
        if not isinstance(account_id, str) or not _ACCOUNT_ID.fullmatch(account_id):
            raise BridgeError("Verified account context required")
        if not isinstance(secret, str) or not re.fullmatch(r"[0-9a-fA-F]{64}", secret):
            raise BridgeError("Trusted selection verifier is not configured")
        self._account = account_id
        self._key = bytes.fromhex(secret)

    def _decode(self, receipt):
        if not isinstance(receipt, str) or len(receipt) > 4200 or receipt.count(".") != 1:
            raise BridgeError("Invalid signed selection receipt")
        encoded, signature = receipt.split(".")
        payload = _b64_decode(encoded)
        actual = _b64_decode(signature)
        expected = hmac.digest(self._key, encoded.encode("ascii"), "sha256")
        if not hmac.compare_digest(actual, expected):
            raise BridgeError("Invalid signed selection receipt")
        try:
            obj = json.loads(payload.decode("utf-8"), object_pairs_hook=_strict_object)
        except (UnicodeError, ValueError, TypeError):
            raise BridgeError("Invalid signed selection receipt") from None
        if not isinstance(obj, dict) or set(obj) != _RECEIPT_FIELDS:
            raise BridgeError("Invalid signed selection receipt")
        now = int(time.time())
        if (obj["aud"] != _RECEIPT_AUD or obj["account_id"] != self._account
                or type(obj["selection_revision"]) is not int or obj["selection_revision"] < 1
                or type(obj["source_revision"]) is not int
                or type(obj["iat"]) is not int or type(obj["exp"]) is not int
                or not 0 < obj["exp"] - obj["iat"] <= 300
                or obj["iat"] > now + 5 or obj["exp"] <= now):
            raise BridgeError("Selection receipt scope or validity changed")
        return obj

    def verify(self, receipts, run, steps, assignment_ok):
        """Reject malformed, conflicting, stale or wrong-account selections."""
        if not isinstance(receipts, (list, tuple)) or len(receipts) > len(steps):
            raise BridgeError("Invalid signed selection receipts")
        by_id = {row["step_id"]: row for row in steps}
        result = {}
        for token in receipts:
            obj = self._decode(token)
            sid = obj["assignment_id"]
            if (not isinstance(sid, str) or sid not in by_id or sid in result):
                raise BridgeError("Unknown or duplicate assignment receipt")
            row = by_id[sid]
            if (obj["run_id"] != run.name or obj["source_head"] != run.head
                    or obj["source_revision"] != run.state["revision"]
                    or obj["input_digest"] != row["input_digest"]
                    or obj["agent_id"] != row["canonical_agent"]
                    or row["state"] != "pending" or not assignment_ok[sid]):
                raise BridgeError("Selection receipt no longer matches controller evidence")
            result[sid] = obj
        return result


def public_reference_intake(value, *, version=5):
    """Validate and canonicalize public YouTube reference; never fetch media.

    This describes intake only, not a claim or evidence of the video's contents.
    The controller must initialize the run before queueing the reference stage.
    """
    try:
        reference = wf.public_reference(value)
    except (wf.Err, AttributeError, TypeError):
        raise BridgeError("Only a public HTTPS YouTube video URL is accepted") from None
    if reference is None:
        raise BridgeError("A YouTube reference is required for reference intake")
    return {"reference": reference, "step_id": "01-reference" if version >= 6 else "05-reference",
            "agent": None, "intake_only": True}


def _safe_file(run, relative):
    """Read only bounded, regular snapshot files contained in the run."""
    if not isinstance(relative, str):
        return None
    path = PurePosixPath(relative)
    if path.is_absolute() or ".." in path.parts or "\\" in relative:
        return None
    root = run.root.resolve()
    candidate = root.joinpath(*path.parts)
    try:
        if not candidate.resolve().is_relative_to(run.dir.resolve()):
            return None
        if any(p.is_symlink() for p in [candidate, *candidate.parents]
               if p.is_relative_to(root)):
            return None
        if not candidate.is_file():
            return None
    except OSError:
        return None
    return candidate


def _report(run, step_id, artifact_cache):
    state = run.st(step_id)
    spec = run.steps[step_id]
    path = _safe_file(run, f"runs/{run.name}/{spec['report']}")
    actual = wf.file_sha256(path) if path is not None and path.stat().st_size <= 4*1024*1024 else None
    agent, assignment_valid, receipt = _assignment(run, step_id, spec)
    products = {kind: artifact_cache[kind][0] for kind in spec.get("produces", [])} if state["state"] == "done" else {}
    products_ok = all(artifact_cache[kind][1] for kind in products)
    return {"state": state["state"], "expected_sha256": state.get("report_sha256"),
            "actual_sha256": actual, "agent": agent, "assignment_valid": assignment_valid,
            "assignment_receipt": receipt, "products": products, "products_ok": products_ok}


def _artifact_evidence(run, kind):
    records = []
    for artifact in run.arts["artifacts"]:
        if artifact.get("type") != kind:
            continue
        sha = artifact.get("sha256")
        size = artifact.get("size")
        verified = (artifact.get("verified") is True
                    and artifact.get("accessible") is True
                    and type(size) is int and size > 0
                    and isinstance(sha, str) and bool(_HEX64.fullmatch(sha))
                    and (kind != "final_video" or bool(artifact.get("qa"))))
        location = artifact.get("location")
        actual = None
        if not isinstance(location, str) or not location:
            verified = False
        elif location.startswith("runs/"):
            path = _safe_file(run, location)
            if path is not None and verified and path.stat().st_size == size and size <= 16*1024*1024:
                actual = wf.file_sha256(path)
                verified = actual == sha
            else:
                verified = False
        else:
            # Remote artifact bytes are NOT downloaded or probed. Only the existing
            # controller verification receipt is recognized.
            try:
                url = urlparse(location)
                verified = verified and url.scheme == "https" and bool(url.hostname) and not url.username and not url.password
            except ValueError:
                verified = False
        records.append({"receipt": wf.digest(artifact), "sha256": sha,
                        "actual_sha256": actual, "verified": bool(verified)})
    return records, bool(run.ready(kind) and any(r["verified"] for r in records))


def _assignment(run, sid, spec):
    selected = spec["agent"]
    override = run.state.get("agent_overrides", {}).get(sid)
    valid = selected is not None
    entry = None
    if getattr(run,"manual",lambda:False)():
        entry = wf.manual_policy.assignment_record(run.state, sid, wf.manual_policy.configured(run.wf))
        valid = bool(entry and selected == entry.get("agent"))
    if override is not None:
        entries = [e for e in run.state.get("assignment_log", []) if e.get("step") == sid]
        entry = entries[-1] if entries else None
        valid = bool(entry and entry.get("to") == selected and
                     isinstance(entry.get("quote"), str) and entry["quote"].strip()
                     and entry.get("at") and wf.delegated_log_valid(entry, "assignment"))
    claimed = run.st(sid)
    if claimed["state"] in {"claimed", "done"}:
        try:
            wf.check_agent(spec, claimed.get("agent"))
        except (wf.Err, AttributeError, TypeError):
            valid = False
    # Never substitute another available model. Keep canonical assignment only.
    return selected, valid, wf.digest(entry) if entry else None


def _gate(run, spec):
    gate = spec.get("gate")
    if not gate:
        return "not_required", None
    state = run.state.get("approvals", {}).get(gate)
    entries = [e for e in run.state.get("approval_log", []) if e.get("gate") == gate]
    entry = entries[-1] if entries else None
    # Do not turn legacy boolean approvals into shadow authorization: a
    # current owner review/receipt is necessary for scheduling evidence.
    controller_approved = run.gate_approved(spec)
    exact = bool(entry and isinstance(entry.get("quote"), str) and entry["quote"].strip()
                 and entry.get("at") and wf.delegated_log_valid(entry, "approval")
                 and type(entry.get("revision")) is int and _HEX64.fullmatch(str(entry.get("scope_sha256", ""))))
    scope = run.approval_scope(gate, run.state.get("render_backend") if gate == "render" else None)
    if controller_approved and exact and entry.get("scope_sha256") == scope:
        status = "approved"
    elif state == "approved":
        status = "blocked"
    else:
        status = "pending"
    return status, {"record": wf.digest(entry) if entry else None, "scope": scope,
                    "state": state}


def _policy(run, spec):
    # Only input-driving policy blob IDs, not repository HEAD. Other unrelated
    # commits and revision events do not perturb the per-layer digest.
    tree = getattr(run, "tree", {})
    paths = {"AGENTS.md", "scripts/workflow.py", spec.get("role_file")}
    if getattr(run,"manual",lambda:False)():
        paths.add("scripts/assignment_policy.py")
    if getattr(run,"intake",lambda:False)(): paths.add("scripts/style_manifest.py")
    agent_card = {"Muse/Subhajit":"muse", "ChatGPT":"chatgpt", "Claude":"claude", "Gemini":"gemini"}.get(spec["agent"])
    if agent_card:
        paths.add(f"agents/{agent_card}.md")
    for skill in spec.get("skills", []):
        prefix = f"skills/{skill}/"
        paths.update(p for p in tree if p.startswith(prefix) and not "/assets/" in p)
    return {path: tree[path] for path in sorted(p for p in paths if p) if path in tree}


def _validate(run, expected_head, expected_revision):
    state, registry = run.state, run.arts
    head = getattr(run, "head", None)
    if not isinstance(head, str) or not _HEX40.fullmatch(head):
        raise BridgeError("Verified controller snapshot head required")
    if expected_head is not None and expected_head != head:
        raise BridgeError("Controller snapshot head changed")
    revision = state.get("revision")
    if type(revision) is not int or revision < 1:
        raise BridgeError("Invalid controller revision")
    if expected_revision is not None and expected_revision != revision:
        raise BridgeError("Controller revision changed")
    if not isinstance(run.name, str) or not _RUN.fullmatch(run.name) or state.get("run") != run.name:
        raise BridgeError("Controller run identity mismatch")
    if set(state.get("steps", {})) != set(run.steps):
        raise BridgeError("Controller graph does not match state")
    if not isinstance(registry.get("artifacts"), list):
        raise BridgeError("Invalid controller artifact registry")
    if run.modern():
        log = state.get("revision_log", [])
        entry = log[-1] if log else None
        if not entry or entry.get("revision") != revision or entry.get("state_sha256") != wf.digest({k:v for k,v in state.items() if k!="revision_log"}) or entry.get("artifacts_sha256") != wf.digest(registry):
            raise BridgeError("Controller revision journal digest mismatch")
    ref = state.get("reference")
    if ref:
        normalized = public_reference_intake(ref)["reference"]
        if run.modern() and normalized != ref:
            raise BridgeError("Stored reference URL is not canonical")
    if state.get("creative", {}).get("mode") == "reference" or state.get("version", 2) >= 6:
        version = state.get("version", 2)
        intake_id = "01-reference" if version >= 6 else "05-reference"
        research_id = "02-research" if version >= 6 else "01-research"
        if ((state.get("creative", {}).get("mode") == "reference" and not ref)
                or intake_id not in run.steps or research_id not in run.steps
                or run.steps[intake_id]["deps"] or intake_id not in run.steps[research_id]["deps"]):
            raise BridgeError("Canonical reference-first intake graph missing")
    return revision


def snapshot_from_run(run, *, expected_head=None, expected_revision=None, observed_at=None,
                      selection_receipts=(), selection_verifier=None):
    """Project an already verified native Session.snapshot Run to queue schema.

    Availability remains unknown: the bridge cannot assert a real model probe.
    Every layer is Unassigned unless an authenticated coordinator-issued,
    signed selection receipt proves a manual choice for the verified account.
    Canonical defaults alone are never used for a selection.
    Input/gate/receipt digests are computed locally and no private data is emitted.
    """
    try:
        revision = _validate(run, expected_head, expected_revision)
        steps = []
        assignment_valid = {}
        controller_ready = {}
        agents = set(wf.manual_policy.configured(run.wf)) if getattr(run,"manual",lambda:False)() else {spec["agent"] for spec in run.steps.values() if spec.get("agent")}
        kinds = sorted({kind for spec in run.steps.values() for kind in (*spec.get("needs", []), *spec.get("produces", []))})
        artifact_cache = {kind: _artifact_evidence(run, kind) for kind in kinds}
        report_cache = {sid: _report(run, sid, artifact_cache) for sid in run.steps}
        for sid, spec in run.steps.items():
            state = run.st(sid)["state"]
            if not isinstance(sid, str) or not _STEP.fullmatch(sid) or state not in _STATES:
                raise BridgeError("Unsupported controller step/state")
            canonical_agent, assignment_ok, assignment_receipt = _assignment(run, sid, spec)
            assignment_valid[sid] = assignment_ok
            gate_state, gate_digest = _gate(run, spec)
            dependencies = list(spec.get("deps", []))
            input_ids = sorted(set(dependencies) | {value.split(":")[0] for value in spec.get("inputs", [])})
            reports = {dep: report_cache[dep] for dep in input_ids}
            dependencies_ok = all(run.satisfied(dep) for dep in dependencies)
            reports_ok = all(r["state"] != "done" or
                             isinstance(r["expected_sha256"], str) and _HEX64.fullmatch(r["expected_sha256"]) and
                             r["actual_sha256"] == r["expected_sha256"] and r["assignment_valid"] and r["products_ok"] for r in reports.values())
            # v2/v3 reports have no mandatory SHA receipts; they are displayed
            # as observed but not treated as independently verified inputs.
            artifacts = {}
            artifacts_ok = True
            for kind in sorted(set(spec.get("needs", []))):
                evidence, ok = artifact_cache[kind]
                artifacts[kind] = evidence
                artifacts_ok &= ok
            controller_blockers = run.blockers(spec)
            other_blockers = [b for b in controller_blockers if not b.startswith("owner approval '")]
            own_outputs_ok = True
            if state == "done":
                own = report_cache[sid]
                own_outputs_ok = bool(own["expected_sha256"] and _HEX64.fullmatch(str(own["expected_sha256"]))
                                      and own["actual_sha256"] == own["expected_sha256"] and own["assignment_valid"] and own["products_ok"])
            evidence_ok = bool(assignment_ok and dependencies_ok and reports_ok and artifacts_ok and own_outputs_ok and not other_blockers)
            input_digest = wf.digest({"spec": spec, "assignment_receipt": assignment_receipt,
                "reports": reports, "artifacts": artifacts, "gate": gate_digest,
                "policy": _policy(run, spec), "assignment_policy": run.wf.get("manual_assignment_policy") if getattr(run,"manual",lambda:False)() else None, "gate_policy": run.wf.get("gates", {}).get(spec.get("gate")), "creative": run.state.get("creative"),
                "context": {k: run.state.get(k) for k in ("format","topic","brief","minutes")},
                **({"intake":run.state.get("intake")} if getattr(run,"intake",lambda:False)() else {}),
                "reference": run.state.get("reference") if sid == ("01-reference" if run.state.get("version",2)>=6 else "05-reference") else None,
                "controller_blocked": bool(other_blockers)})
            external = getattr(run,"manual",lambda:False)() and wf.manual_policy.external_step(run,sid)
            # A manual external handoff may be ready for the human/agent chat,
            # but can never be eligible for a provider-backed shadow job.
            controller_ready[sid] = bool(not external and state == "pending" and evidence_ok and gate_state in {"not_required","approved"} and not controller_blockers)
            ready = False  # Set only after an authenticated signed receipt verifies.
            item = {"step_id": sid, "agent": None, "canonical_agent": canonical_agent,
                    "selection_revision": None, "selection_authorized": False,
                    "state": state, "deps": dependencies,
                    "gate_state": gate_state, "evidence_verified": evidence_ok, "ready": ready,
                    "input_digest": input_digest}
            if not ready and state in {"pending", "claimed", "blocked", "failed"}:
                reason = ("manual_external_handoff" if external else
                          "canonical_assignment_unverified" if not assignment_ok else
                          "dependencies_incomplete" if not dependencies_ok else
                          "report_or_producer_unverified" if not reports_ok else
                          "artifact_sha_unverified" if not artifacts_ok else
                          "owner_review_stale" if gate_state=="blocked" else
                          "owner_approval_required" if gate_state=="pending" else
                          "controller_evidence_unavailable" if other_blockers else
                          "manual_assignment_required" if state in {"pending","blocked"} else
                          "awaiting_controller")
                item["blocked_reason"] = reason
            steps.append(item)
        if not isinstance(selection_receipts, (list, tuple)):
            raise BridgeError("Signed selection receipts must be a bounded list")
        if selection_receipts:
            if not isinstance(selection_verifier, TrustedSelectionVerifier):
                raise BridgeError("Trusted selection verifier is required")
            selections = selection_verifier.verify(selection_receipts, run, steps, assignment_valid)
            for item in steps:
                selected = selections.get(item["step_id"])
                if selected is None or item.get("blocked_reason") == "manual_external_handoff":
                    continue
                item.update(agent=selected["agent_id"], selection_revision=selected["selection_revision"],
                            selection_authorized=True, ready=controller_ready[item["step_id"]])
                if item["ready"]:
                    item.pop("blocked_reason", None)
        if observed_at is None:
            observed_at = int(time.time())
        if type(observed_at) is not int or observed_at <= 0:
            raise BridgeError("Invalid snapshot observation time")
        return {"run_id": run.name, "head":run.head, "revision":revision,
                "state_digest":wf.digest({"state": run.state, "artifacts":run.arts}),
                "observed_at":observed_at,
                "agents":[{"agent_id": agent, "availability":"unknown"} for agent in sorted(agents)],
                "steps":steps}
    except BridgeError:
        raise
    except (wf.Err, TypeError, ValueError, KeyError, AttributeError, OSError):
        # Controller diagnostics may contain private reference paths.
        raise BridgeError("Canonical controller evidence could not be verified") from None


def snapshot_from_session(session, run_name, *, expected_head=None, expected_revision=None,
                          selection_receipts=(), selection_verifier=None):
    """Read through the native verified snapshot without claiming or publishing.

    A source-head race makes the entire shadow observation unusable.
    """
    with session.snapshot(run_name, all_reports=True) as run:
        result = snapshot_from_run(run, expected_head=expected_head, expected_revision=expected_revision,
                                   selection_receipts=selection_receipts, selection_verifier=selection_verifier)
        if session.source.current() != run.head:
            raise BridgeError("Controller source changed during shadow projection")
        return result
