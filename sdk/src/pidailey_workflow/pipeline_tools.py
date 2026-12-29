"""Bounded manual universal pipeline operations; no agent execution."""
import hashlib
import json
import re
from urllib.parse import urlsplit
from .account_tools import HEAD, MANUAL_AGENTS, canonical_agent, integer, matches
from .errors import ProtocolError

SLUG = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
RUN = SLUG
CUSTOM = re.compile(r"custom-[a-z0-9-]{1,57}")
HASH = re.compile(r"[a-f0-9]{64}")
MAX_LABEL = 2000
MAX_STAGE_TEXT = 4000
MAX_TEXT = 12000
MAX_REPORT = 65536
MAX_STAGES = 24
IDS = frozenset("builder software research projects orchestration data-analysis security knowledge design business-intelligence marketing documents game-development support social-media audio education seo localization productivity".split())


def _check(ok):
    if not ok:
        raise ProtocolError("Invalid universal pipeline response.")


def _text(v, limit, required=True):
    if not isinstance(v, str) or "\0" in v or (not v.strip() and (required or v != "")):
        return False
    try:
        return len(v.encode("utf-8")) <= limit
    except UnicodeEncodeError:
        return False


def _id(pattern, value):
    return matches(pattern, value) and value not in ("constructor", "prototype", "__proto__")


def _path(pipeline, run):
    if not isinstance(pipeline, str) or pipeline not in IDS or not _id(RUN, run):
        raise ValueError("Invalid pipeline or run ID")
    return "/api/pipelines/" + pipeline + "/" + run



_VIDEO_DELETE_RUN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,99}")
_DELETION_REVIEW_KEYS = frozenset(("pipeline", "run", "revision", "source_head", "source_review",
                                   "file_count", "confirmation", "eligible"))
_DELETION_RESULT_KEYS = frozenset(("pipeline", "run", "revision", "publication", "source_head",
                                   "execution_authorized"))


def _deletion_path(pipeline, run):
    if pipeline == "video":
        if not _id(_VIDEO_DELETE_RUN, run) or run.startswith("draft-"):
            raise ValueError("Invalid native Video run ID")
        return "/api/pipelines/video/" + run + "/deletion"
    return _path(pipeline, run) + "/deletion"


def _nonzero_hash(pattern, value):
    return matches(pattern, value) and any(ch != "0" for ch in value)


def _deletion_review(payload, pipeline, run):
    # Exact service contract. Unexpected fields, a sibling run, ambiguous
    # authorization, or incomplete scope must never become a confirmation.
    marker = "DELETE " + pipeline + "/" + run
    _check(isinstance(payload, dict) and set(payload) == _DELETION_REVIEW_KEYS
           and payload.get("pipeline") == pipeline and payload.get("run") == run
           and integer(payload.get("revision"), 1)
           and (pipeline == "video" or payload["revision"] <= 1000)
           and _nonzero_hash(HEAD, payload.get("source_head"))
           and _nonzero_hash(HASH, payload.get("source_review"))
           and integer(payload.get("file_count"), 1)
           and payload["file_count"] <= (128 if pipeline == "video" else 25)
           and payload.get("confirmation") == marker and payload.get("eligible") is True)
    return dict(payload)


def _deletion_result(payload, pipeline, run, review):
    _check(isinstance(payload, dict) and set(payload) == _DELETION_RESULT_KEYS
           and payload.get("pipeline") == pipeline and payload.get("run") == run
           and integer(payload.get("revision"), 1) and payload["revision"] == review["revision"]
           and payload.get("publication") == "deleted" and payload.get("execution_authorized") is False
           and _nonzero_hash(HEAD, payload.get("source_head"))
           and payload["source_head"] != review["source_head"])
    return dict(payload)

def _definition(d, pipeline):
    _check(isinstance(d, dict))
    custom = pipeline == "builder" and matches(CUSTOM, d.get("id"))
    _check(d.get("id") == pipeline or custom)
    _check(all(_text(d.get(k), n) for k, n in (("label", MAX_LABEL), ("description", MAX_LABEL), ("objectiveLabel", MAX_LABEL))))
    stages, fields, metrics = d.get("stages"), d.get("inputFields"), d.get("metrics")
    _check(isinstance(stages, list) and 1 <= len(stages) <= MAX_STAGES and isinstance(fields, list) and len(fields) <= MAX_STAGES and isinstance(metrics, list) and len(metrics) <= MAX_STAGES)
    seen, projected = set(), []
    for s in stages:
        _check(isinstance(s, dict) and _id(SLUG, s.get("id")) and s["id"] not in seen)
        _check(all(_text(s.get(k), n) for k, n in (("label", MAX_STAGE_TEXT), ("role", MAX_STAGE_TEXT), ("deliverable", MAX_STAGE_TEXT))))
        deps = s.get("dependsOn")
        _check(isinstance(deps, list) and all(_id(SLUG, x) for x in deps) and len(set(deps)) == len(deps))
        _check(type(s.get("approvalRequired")) is bool and (not custom or s["approvalRequired"]))
        seen.add(s["id"])
        projected.append({k: s[k] for k in ("id", "label", "role", "deliverable", "dependsOn", "approvalRequired")})
    # A canonical DAG need not list its dependencies before dependent stages.
    graph = {s["id"]: s["dependsOn"] for s in projected}
    active, done = set(), set()
    def visit(sid):
        if sid in done:
            return
        _check(sid in graph and sid not in active)
        active.add(sid)
        for dep in graph[sid]:
            visit(dep)
        active.remove(sid)
        done.add(sid)
    for sid in graph:
        visit(sid)
    inputs, seen = [], set()
    for f in fields:
        _check(isinstance(f, dict) and _id(SLUG, f.get("id")) and f["id"] not in seen and _text(f.get("label"), MAX_LABEL) and type(f.get("required")) is bool and f.get("type") in ("text", "textarea", "url"))
        seen.add(f["id"])
        inputs.append({k: f[k] for k in ("id", "label", "required", "type")})
    safe_metrics, seen = [], set()
    for m in metrics:
        _check(isinstance(m, dict) and _id(SLUG, m.get("key")) and m["key"] not in seen and _text(m.get("label"), MAX_LABEL))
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
        if not _text(value, MAX_TEXT, f["required"]):
            return False
        if f["type"] == "url" and value.strip():
            try:
                u = urlsplit(value)
                if u.scheme not in ("http", "https") or not u.hostname or u.username is not None or u.password is not None:
                    return False
            except ValueError:
                return False
    return True


def _state(s, pipeline, run):
    _check(isinstance(s, dict) and type(s.get("schema")) is int and s["schema"] == 1 and s.get("pipeline") == pipeline and s.get("run") == run and integer(s.get("revision"), 1) and s["revision"] <= 1000 and _text(s.get("objective"), MAX_TEXT))
    definition = _definition(s.get("definition"), pipeline)
    digest = hashlib.sha256(json.dumps(definition, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()
    _check(s.get("definition_sha256") == digest and _input(definition["inputFields"], s.get("inputs")))
    steps, approvals, events = s.get("steps"), s.get("approvals"), s.get("events")
    defs = {d["id"]: d for d in definition["stages"]}
    _check(isinstance(steps, dict) and set(steps) == set(defs) and isinstance(approvals, dict) and set(approvals) <= set(defs))
    safe_steps, safe_approvals = {}, {}
    for sid, v in steps.items():
        _check(isinstance(v, dict) and v.get("state") in ("pending", "claimed", "done") and "agent" in v and (v["agent"] is None or canonical_agent(v["agent"]) in MANUAL_AGENTS))
        _check(v["state"] == "pending" or v["agent"] is not None)
        item = {"state": v["state"], "agent": canonical_agent(v["agent"])}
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
            _check(isinstance(a, dict) and d["approvalRequired"] and v["agent"] is not None and canonical_agent(a.get("agent")) == v["agent"] and integer(a.get("revision"), 1) and a["revision"] <= s["revision"] and _text(a.get("quote"), MAX_STAGE_TEXT))
            # Deliberately redact the quote from operational status output.
            safe_approvals[sid] = {"agent": canonical_agent(a["agent"]), "revision": a["revision"]}
    _check(isinstance(events, list) and len(events) == s["revision"])
    safe_events = []
    for i, e in enumerate(events):
        _check(isinstance(e, dict) and type(e.get("revision")) is int and e["revision"] == i + 1 and e.get("action") in ("create", "assign", "claim", "complete", "approve", "release") and (i > 0 or e["action"] == "create"))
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

    def pipeline_deletion_review(self, pipeline, run):
        """Read a Full-only exact deletion preview; neither Git nor Drive is changed."""
        path = _deletion_path(pipeline, run)
        self._approved_workspace(full=True)
        data, _ = self._request("GET", path, 200, authenticated=True)
        return _deletion_review(data, pipeline, run)

    def delete_pipeline_run(self, pipeline, run, review, *, confirmation, confirmed=False):
        """Delete only one reviewed Git run. No automatic retry or Drive deletion.

        Caller must obtain the current review and the exact human-typed marker.
        After an uncertain transport/protocol result, refresh and verify before
        attempting any new review; do not replay the previous write.
        """
        path = _deletion_path(pipeline, run)
        if confirmed is not True or confirmation != "DELETE " + pipeline + "/" + run:
            raise ValueError("Explicit exact run deletion confirmation required")
        try:
            reviewed = _deletion_review(review, pipeline, run)
        except ProtocolError:
            raise ValueError("A valid exact deletion review is required") from None
        self._approved_workspace(full=True)
        body = {"confirmed": True, "expected_revision": reviewed["revision"],
                "expected_source_head": reviewed["source_head"],
                "expected_source_review": reviewed["source_review"], "confirmation": confirmation}
        data, _ = self._request("POST", path, 200, body=body, authenticated=True)
        return _deletion_result(data, pipeline, run, reviewed)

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
        elif action in ("claim", "complete", "release"):
            step = s["steps"].get(fields["step"], {})
            _check(step.get("state") == ({"claim":"claimed","complete":"done","release":"pending"}[action]) and step.get("agent") == fields["agent"])
            if action == "release":
                _check(fields["step"] not in s["approvals"] and "report_sha256" not in step)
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
        if public_safe is not True or not _text(objective, MAX_TEXT) or not _text(quote, MAX_STAGE_TEXT) or not isinstance(inputs, dict) or any(not _id(SLUG,k) or not _text(v, MAX_TEXT, False) for k,v in inputs.items()):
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
        if not isinstance(changes, list) or not 1 <= len(changes) <= MAX_STAGES:
            raise ValueError("Invalid assignment batch")
        seen = set()
        for c in changes:
            if not isinstance(c, dict) or set(c) != {"step", "agent"} or not _id(SLUG,c["step"]) or c["step"] in seen or c["agent"] is not None and canonical_agent(c["agent"]) not in MANUAL_AGENTS:
                raise ValueError("Invalid or duplicate assignment")
            seen.add(c["step"])
        return self._pipeline_write(pipeline, run, "assign", expected_revision, {"changes": [{"step": c["step"], "agent": canonical_agent(c["agent"])} for c in changes]}, confirmed)

    def claim_pipeline_step(self, pipeline, run, step, agent, *, expected_revision, confirmed=False):
        agent = canonical_agent(agent)
        if not _id(SLUG, step) or agent not in MANUAL_AGENTS:
            raise ValueError("Invalid step or agent")
        return self._pipeline_write(pipeline, run, "claim", expected_revision, dict(step=step, agent=agent), confirmed)

    def complete_pipeline_step(self, pipeline, run, step, agent, report, *, expected_revision, public_safe=False, confirmed=False):
        agent = canonical_agent(agent)
        if public_safe is not True or not _id(SLUG, step) or agent not in MANUAL_AGENTS or not _text(report, MAX_REPORT):
            raise ValueError("Valid step, agent and public-safe report required")
        return self._pipeline_write(pipeline, run, "complete", expected_revision, dict(step=step, agent=agent, report=report, public_safe=True), confirmed)

    def approve_pipeline_step(self, pipeline, run, step, quote, *, expected_revision, public_safe=False, confirmed=False):
        if public_safe is not True or not _id(SLUG, step) or not _text(quote, MAX_STAGE_TEXT):
            raise ValueError("Valid step and public-safe exact approval quote required")
        return self._pipeline_write(pipeline, run, "approve", expected_revision, dict(step=step, quote=quote, public_safe=True), confirmed)

    def release_pipeline_step(self, pipeline, run, step, agent, *, expected_revision, confirmed=False):
        """Release a claimed stage, retain assignment, clear approval. Never dispatch."""
        agent = canonical_agent(agent)
        if not _id(SLUG, step) or agent not in MANUAL_AGENTS:
            raise ValueError("Invalid step or agent")
        return self._pipeline_write(pipeline, run, "release", expected_revision, dict(step=step, agent=agent), confirmed)

    def pipeline_view(self, pipeline, run, view):
        """Read a verified, scoped status projection. No provider activity is inferred."""
        path = _path(pipeline, run)
        if view not in VIEWS:
            raise ValueError("Unknown pipeline view")
        self._approved_workspace()
        data, _ = self._request("GET", path + "/" + view, 200, authenticated=True)
        _check(data.get("pipeline")==pipeline and data.get("run")==run and data.get("view")==view and integer(data.get("revision"),1) and data["revision"]<=1000)
        return {"pipeline":pipeline,"run":run,"view":view,"revision":data["revision"],"source_head":_source(data),"data":_view_data(view,data.get("data"))}

    def pipeline_report(self, pipeline, run, step):
        """Read explicitly requested public completion evidence; validate exact hash."""
        path = _path(pipeline, run)
        if not _id(SLUG, step):
            raise ValueError("Invalid step")
        self._approved_workspace()
        data, _ = self._request("GET", path + "/reports/" + step, 200, authenticated=True)
        _check(data.get("pipeline")==pipeline and data.get("run")==run and data.get("step")==step and integer(data.get("revision"),1) and data["revision"]<=1000)
        _check(_text(data.get("report"), MAX_REPORT) and matches(HASH,data.get("sha256")) and hashlib.sha256(data["report"].encode("utf-8")).hexdigest()==data["sha256"])
        return {"pipeline":pipeline,"run":run,"step":step,"revision":data["revision"],"source_head":_source(data),"report":data["report"],"sha256":data["sha256"]}


VIEWS = frozenset(("agents","recovery","quality","handoffs","review","analytics","reports"))
ACTIONS = ("create","assign","approve","claim","complete","release")

def _rows(items, project, maximum=1024):
    _check(isinstance(items,list) and len(items)<=maximum)
    return [project(item) for item in items]

def _sid(value):
    _check(_id(SLUG,value))
    return value

def _number(value):
    _check(integer(value,0) and value<=1000)
    return value

def _boolean(value):
    _check(type(value) is bool)
    return value

def _agent(value, required=True):
    value = canonical_agent(value)
    _check(value in MANUAL_AGENTS or (not required and value is None))
    return value

def _record(item):
    _check(isinstance(item,dict))
    return item

def _report_entry(item):
    d=_record(item)
    _check(matches(HASH,d.get("sha256")) and d.get("verified") is True)
    return {"step":_sid(d.get("step")),"sha256":d["sha256"],"verified":True}

def _gate(item):
    d=_record(item)
    rev=d.get("approval_revision")
    _check(rev is None or (integer(rev,1) and rev<=1000))
    required,approved=_boolean(d.get("required")),_boolean(d.get("approved"))
    _check(not approved or required)
    return {"step":_sid(d.get("step")),"required":required,"approved":approved,
            "agent":_agent(d.get("agent"),False),"approval_revision":rev}

def _event(item):
    d=_record(item)
    _check(d.get("action") in ACTIONS and integer(d.get("revision"),1) and d["revision"]<=1000)
    # No free-text quote or report from status views.
    return {"revision":d["revision"],"action":d["action"]}

def _criterion(item):
    d=_record(item)
    _check(_text(d.get("deliverable"), MAX_STAGE_TEXT) and _text(d.get("role"), MAX_STAGE_TEXT))
    return {"step":_sid(d.get("step")),"deliverable":d["deliverable"],"role":d["role"]}

def _handoff_event(item):
    d=_record(item)
    event=_event(d)
    _check(event["action"] in ("claim","complete","release"))
    event.update(step=_sid(d.get("step")),agent=_agent(d.get("agent")))
    if event["action"]=="complete":
        _check(matches(HASH,d.get("report_sha256")))
        event["report_sha256"]=d["report_sha256"]
    return event

def _view_data(view,data):
    d=_record(data)
    if view=="agents":
        def one(raw):
            r=_record(raw)
            return dict(agent=_agent(r.get("agent")),steps=_rows(r.get("steps"),_sid,32),
                        **{k:_number(r.get(k)) for k in ("assigned","claimed","done","pending")})
        rows=_rows(d.get("agents"),one,8)
        _check(len({row["agent"] for row in rows})==len(rows))
        return {"agents":rows,"unassigned":_rows(d.get("unassigned"),_sid,32)}
    if view=="recovery":
        def blocked(raw):
            r=_record(raw)
            _check(_text(r.get("reason"),300))
            return {"step":_sid(r.get("step")),"reason":r["reason"],"dependencies":_rows(r.get("dependencies"),_sid,32)}
        def release(raw):
            r=_record(raw)
            return {"step":_sid(r.get("step")),"agent":_agent(r.get("agent"))}
        return {"blocked":_rows(d.get("blocked"),blocked,32),"releasable":_rows(d.get("releasable"),release,32)}
    if view in ("quality","review"):
        result={"gates":_rows(d.get("gates"),_gate,32)}
        if view=="quality":
            result["reports"]=_rows(d.get("reports"),_report_entry,32)
            result["criteria"]=_rows(d.get("criteria"),_criterion,32)
        else:
            result["events"]=_rows(d.get("events"),_event,1000)
        return result
    if view=="reports":
        return {"reports":_rows(d.get("reports"),_report_entry,32)}
    if view=="handoffs":
        def edge(raw):
            r=_record(raw)
            return {"from":_sid(r.get("from")),"to":_sid(r.get("to")),"ready":_boolean(r.get("ready"))}
        return {"edges":_rows(d.get("edges"),edge),"ready":_rows(d.get("ready"),_sid,32),"events":_rows(d.get("events"),_handoff_event,1000)}
    _check(view=="analytics")
    events=_record(d.get("events"))
    return {**{k:_number(d.get(k)) for k in ("total","pending","claimed","done","assigned","approved","revision")},
            "events":{k:_number(events.get(k)) for k in ACTIONS}}
