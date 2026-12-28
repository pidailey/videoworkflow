"""Bounded manual universal pipeline operations; no agent execution."""
import hashlib
import json
import re
from urllib.parse import urlsplit
from .account_tools import HEAD, MANUAL_AGENTS, integer, matches
from .errors import ProtocolError

SLUG = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
RUN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}")
CUSTOM = re.compile(r"custom-[a-z0-9][a-z0-9-]{0,48}")
HASH = re.compile(r"[a-f0-9]{64}")
IDS = frozenset("builder software research projects orchestration data-analysis security knowledge design business-intelligence marketing documents game-development support social-media audio education seo localization productivity".split())


def _check(ok):
    if not ok:
        raise ProtocolError("Invalid universal pipeline response.")


def _text(v, limit, required=True):
    return isinstance(v, str) and (not required or bool(v.strip())) and len(v.encode("utf-8", errors="replace")) <= limit


def _id(pattern, value):
    return matches(pattern, value) and value not in ("constructor", "prototype", "__proto__")


def _path(pipeline, run):
    if not isinstance(pipeline, str) or pipeline not in IDS or not _id(RUN, run):
        raise ValueError("Invalid pipeline or run ID")
    return "/api/pipelines/" + pipeline + "/" + run


def _definition(d, pipeline):
    _check(isinstance(d, dict))
    custom = pipeline == "builder" and matches(CUSTOM, d.get("id"))
    _check(d.get("id") == pipeline or custom)
    _check(all(_text(d.get(k), n) for k, n in (("label", 200), ("description", 3000), ("objectiveLabel", 200))))
    stages, fields, metrics = d.get("stages"), d.get("inputFields"), d.get("metrics")
    _check(isinstance(stages, list) and 1 <= len(stages) <= 32 and isinstance(fields, list) and len(fields) <= 32 and isinstance(metrics, list) and len(metrics) <= 16)
    seen, projected = set(), []
    for s in stages:
        _check(isinstance(s, dict) and _id(SLUG, s.get("id")) and s["id"] not in seen)
        _check(all(_text(s.get(k), n) for k, n in (("label", 200), ("role", 200), ("deliverable", 3000))))
        deps = s.get("dependsOn")
        _check(isinstance(deps, list) and all(isinstance(x, str) and x in seen for x in deps) and len(set(deps)) == len(deps))
        _check(type(s.get("approvalRequired")) is bool and (not custom or s["approvalRequired"]))
        seen.add(s["id"])
        projected.append({k: s[k] for k in ("id", "label", "role", "deliverable", "dependsOn", "approvalRequired")})
    inputs, seen = [], set()
    for f in fields:
        _check(isinstance(f, dict) and _id(SLUG, f.get("id")) and f["id"] not in seen and _text(f.get("label"), 200) and type(f.get("required")) is bool and f.get("type") in ("text", "textarea", "url"))
        seen.add(f["id"])
        inputs.append({k: f[k] for k in ("id", "label", "required", "type")})
    safe_metrics, seen = [], set()
    for m in metrics:
        _check(isinstance(m, dict) and _id(SLUG, m.get("key")) and m["key"] not in seen and _text(m.get("label"), 200))
        seen.add(m["key"])
        safe_metrics.append({k: m[k] for k in ("key", "label")})
    out = {k: d[k] for k in ("id", "label", "description", "objectiveLabel")}
    out.update(stages=projected, inputFields=inputs, metrics=safe_metrics)
    return out


def _input(fields, inputs):
    if not isinstance(inputs, dict):
        return False
    defs = {f["id"]: f for f in fields}
    if any(k not in defs for k in inputs):
        return False
    for f in fields:
        value = inputs.get(f["id"])
        if value is None and not f["required"] and f["id"] not in inputs:
            continue
        if not _text(value, 8000, f["required"]):
            return False
        if f["type"] == "url" and value.strip():
            try:
                u = urlsplit(value)
                if u.scheme != "https" or not u.hostname or u.username is not None or u.password is not None:
                    return False
            except ValueError:
                return False
    return True


def _state(s, pipeline, run):
    _check(isinstance(s, dict) and type(s.get("schema")) is int and s["schema"] == 1 and s.get("pipeline") == pipeline and s.get("run") == run and integer(s.get("revision"), 1) and s["revision"] <= 1000 and _text(s.get("objective"), 12000))
    definition = _definition(s.get("definition"), pipeline)
    digest = hashlib.sha256(json.dumps(definition, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()
    _check(s.get("definition_sha256") == digest and _input(definition["inputFields"], s.get("inputs")))
    steps, approvals, events = s.get("steps"), s.get("approvals"), s.get("events")
    defs = {d["id"]: d for d in definition["stages"]}
    _check(isinstance(steps, dict) and set(steps) == set(defs) and isinstance(approvals, dict) and set(approvals) <= set(defs))
    safe_steps, safe_approvals = {}, {}
    for sid, v in steps.items():
        _check(isinstance(v, dict) and v.get("state") in ("pending", "claimed", "done") and "agent" in v and (v["agent"] is None or v["agent"] in MANUAL_AGENTS))
        _check(v["state"] == "pending" or v["agent"] is not None)
        item = {"state": v["state"], "agent": v["agent"]}
        if v["state"] == "done":
            _check(matches(HASH, v.get("report_sha256")))
            item["report_sha256"] = v["report_sha256"]
        safe_steps[sid] = item
    for sid, v in safe_steps.items():
        d = defs[sid]
        if v["state"] != "pending":
            _check(all(safe_steps[x]["state"] == "done" for x in d["dependsOn"]) and (not d["approvalRequired"] or sid in approvals))
        if sid in approvals:
            a = approvals[sid]
            _check(isinstance(a, dict) and d["approvalRequired"] and v["agent"] is not None and a.get("agent") == v["agent"] and integer(a.get("revision"), 1) and a["revision"] <= s["revision"] and _text(a.get("quote"), 3000))
            # Deliberately redact the quote from operational status output.
            safe_approvals[sid] = {"agent": a["agent"], "revision": a["revision"]}
    _check(isinstance(events, list) and len(events) == s["revision"])
    safe_events = []
    for i, e in enumerate(events):
        _check(isinstance(e, dict) and type(e.get("revision")) is int and e["revision"] == i + 1 and e.get("action") in ("create", "assign", "claim", "complete", "approve") and (i > 0 or e["action"] == "create"))
        safe_events.append({"revision": e["revision"], "action": e["action"]})
    return {"schema": 1, "pipeline": pipeline, "run": run, "objective": s["objective"], "inputs": s["inputs"],
            "revision": s["revision"], "definition": definition, "definition_sha256": digest,
            "steps": safe_steps, "approvals": safe_approvals, "events": safe_events}


def _source(payload):
    _check(matches(HEAD, payload.get("source_head")))
    return payload["source_head"]


class PipelineOperations:
    """Uses the existing authenticated portal transport and fresh role check."""

    def pipelines(self):
        self._approved_workspace()
        data, _ = self._request("GET", "/api/pipelines", 200, authenticated=True)
        catalog, rows = data.get("catalog"), data.get("runs")
        _check(isinstance(catalog, dict) and type(catalog.get("schemaVersion")) is int and catalog["schemaVersion"] == 1 and isinstance(catalog.get("pipelines"), list) and len(catalog["pipelines"]) == len(IDS) and isinstance(rows, list) and len(rows) <= 1000)
        defs, seen = [], set()
        for d in catalog["pipelines"]:
            _check(isinstance(d, dict) and isinstance(d.get("id"), str) and d["id"] in IDS and d["id"] not in seen)
            defs.append(_definition(d, d["id"]))
            seen.add(d["id"])
        runs, seen = [], set()
        for r in rows:
            _check(isinstance(r, dict) and isinstance(r.get("pipeline"), str) and r["pipeline"] in IDS and _id(RUN, r.get("run")))
            pair = (r["pipeline"], r["run"])
            _check(pair not in seen)
            seen.add(pair)
            runs.append(dict(zip(("pipeline", "run"), pair)))
        return {"catalog": {"schemaVersion": 1, "pipelines": defs}, "runs": runs, "source_head": _source(data)}

    def pipeline_run(self, pipeline, run):
        path = _path(pipeline, run)
        self._approved_workspace()
        data, _ = self._request("GET", path, 200, authenticated=True)
        return {"state": _state(data.get("state"), pipeline, run), "source_head": _source(data)}

    def _pipeline_write(self, pipeline, run, action, expected_revision, fields, confirmed):
        path = _path(pipeline, run)
        if confirmed is not True or not integer(expected_revision, 0 if action == "create" else 1) or expected_revision > 1000:
            raise ValueError("Explicit confirmation and reviewed revision required")
        self._approved_workspace(full=True)
        body = dict(action=action, confirmed=True, expected_revision=expected_revision, **fields)
        data, _ = self._request("POST", path, 200, body=body, authenticated=True)
        s = _state(data.get("state"), pipeline, run)
        publication = data.get("publication")
        _check(data.get("execution_authorized") is False and publication in ("committed", "unchanged"))
        _check(s["revision"] == expected_revision + (publication == "committed") and (publication == "committed" or action in ("assign", "approve")))
        if action == "assign":
            _check(all(s["steps"].get(c["step"], {}).get("agent", object()) == c["agent"] for c in fields["changes"]))
        elif action in ("claim", "complete"):
            step = s["steps"].get(fields["step"], {})
            _check(step.get("state") == ("claimed" if action == "claim" else "done") and step.get("agent") == fields["agent"])
            if action == "complete":
                _check(step.get("report_sha256") == hashlib.sha256(fields["report"].encode("utf-8")).hexdigest())
        elif action == "approve":
            _check(fields["step"] in s["approvals"])
        elif action == "create":
            _check(s["objective"] == fields["objective"] and s["inputs"] == fields["inputs"])
            if "definition" in fields:
                _check(s["definition"] == fields["definition"])
        return {"state": s, "publication": publication, "source_head": _source(data), "execution_authorized": False}

    def create_pipeline_run(self, pipeline, run, objective, inputs, quote, *, definition=None, public_safe=False, confirmed=False):
        """Create a manual run. Only explicitly confirmed public-safe data goes into Git."""
        if public_safe is not True or not _text(objective, 12000) or not _text(quote, 3000) or not isinstance(inputs, dict) or any(not _id(SLUG,k) or not _text(v,8000,False) for k,v in inputs.items()):
            raise ValueError("Public-safe, sanitized objective, inputs and approval quote required")
        fields = dict(objective=objective, inputs=inputs, quote=quote, public_safe=True)
        if definition is not None:
            if pipeline != "builder" or not isinstance(definition, dict) or not matches(CUSTOM, definition.get("id")):
                raise ValueError("Custom definitions are only available in Builder")
            try:
                d = _definition(definition, pipeline)
            except ProtocolError as exc:
                raise ValueError("Invalid custom pipeline definition") from exc
            if d != definition or not _input(d["inputFields"], inputs):
                raise ValueError("Custom definition or inputs do not conform")
            fields["definition"] = d
        return self._pipeline_write(pipeline, run, "create", 0, fields, confirmed)

    def assign_pipeline_agents(self, pipeline, run, changes, *, expected_revision, confirmed=False):
        """Atomically record a batch of manual assignments; agent=None clears."""
        if not isinstance(changes, list) or not 1 <= len(changes) <= 32:
            raise ValueError("Invalid assignment batch")
        seen = set()
        for c in changes:
            if not isinstance(c, dict) or set(c) != {"step", "agent"} or not _id(SLUG,c["step"]) or c["step"] in seen or c["agent"] is not None and c["agent"] not in MANUAL_AGENTS:
                raise ValueError("Invalid or duplicate assignment")
            seen.add(c["step"])
        return self._pipeline_write(pipeline, run, "assign", expected_revision, {"changes": changes}, confirmed)

    def claim_pipeline_step(self, pipeline, run, step, agent, *, expected_revision, confirmed=False):
        if not _id(SLUG, step) or agent not in MANUAL_AGENTS:
            raise ValueError("Invalid step or agent")
        return self._pipeline_write(pipeline, run, "claim", expected_revision, dict(step=step, agent=agent), confirmed)

    def complete_pipeline_step(self, pipeline, run, step, agent, report, *, expected_revision, public_safe=False, confirmed=False):
        if public_safe is not True or not _id(SLUG, step) or agent not in MANUAL_AGENTS or not _text(report, 64000):
            raise ValueError("Valid step, agent and public-safe report required")
        return self._pipeline_write(pipeline, run, "complete", expected_revision, dict(step=step, agent=agent, report=report, public_safe=True), confirmed)

    def approve_pipeline_step(self, pipeline, run, step, quote, *, expected_revision, public_safe=False, confirmed=False):
        if public_safe is not True or not _id(SLUG, step) or not _text(quote, 3000):
            raise ValueError("Valid step and public-safe exact approval quote required")
        return self._pipeline_write(pipeline, run, "approve", expected_revision, dict(step=step, quote=quote, public_safe=True), confirmed)
