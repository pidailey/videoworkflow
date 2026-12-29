"""Bounded portal planner/account-admin response projections (no private signer data)."""

import re
from .errors import ProtocolError

ID = re.compile(r"[A-Za-z0-9_-]{22}")
RUN = re.compile(r"[A-Za-z0-9_-]{1,100}")
STEP = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
AGENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}")
HEAD = re.compile(r"[a-f0-9]{40}")
REVIEW = re.compile(r"[a-f0-9]{64}")
MANUAL_AGENTS = ("ChatGPT", "Claude", "Gemini", "Muse")

def canonical_agent(value):
    """Normalize the exact historical agent alias, never arbitrary text."""
    return "Muse" if value == "Muse/Subhajit" else value

EMAIL = re.compile(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+")
ROLES = ("full", "read_only", "none")
FORMATS = ("short", "video", "clip")
DRAFTS = tuple("draft-current-" + fmt for fmt in FORMATS) + ("draft-current-short-v7",)
# Two exact, versioned native graphs. Never infer the schema from row count
# or reinterpret a legacy Short as a v7 run.
RUN_SCHEMA = 6
SHORT_SCHEMA = 7
SHORT_AGENTS = {"01-reference": "ChatGPT", "02-voiceover": "Gemini",
                "03-production": "ChatGPT", "04-upload": "Claude"}
FULL_STEPS = ("01-reference", "02-research", "03-hooks", "04-script", "05-critic",
              "06-art", "07-voice", "08-motion", "09-render-qa", "10-package",
              "11-quality-check", "12-upload")
CLIP_STEPS = ("01-reference", "02-research", "04-script", "09-render-qa",
              "10-package", "11-quality-check", "12-upload")
_STATES = ("pending", "claimed", "done", "blocked")


NATIVE_STEPS = frozenset(FULL_STEPS) | frozenset(SHORT_AGENTS)


def graph(fmt, version=RUN_SCHEMA):
    if type(version) is not int:
        return {}
    if version == SHORT_SCHEMA:
        if fmt != "short":
            return {}
        ids = tuple(SHORT_AGENTS)
    elif version == RUN_SCHEMA:
        ids = CLIP_STEPS if fmt == "clip" else FULL_STEPS if fmt in ("short", "video") else ()
    else:
        return {}
    return {sid: (("05-critic", "01-reference") if sid == "06-art"
                  else (ids[i - 1],) if i else ()) for i, sid in enumerate(ids)}


def draft_format(run):
    if run == "draft-current-short-v7":
        return "short"
    return run.removeprefix("draft-current-") if run in DRAFTS else None


def draft_version(run):
    return SHORT_SCHEMA if run == "draft-current-short-v7" else RUN_SCHEMA if run in DRAFTS else None

_SHADOW = ("queued", "leased", "retry_wait", "shadow_done", "dead", "superseded")
_SELECTION_STATES = ("unassigned", "planned", "authorized", "needs_review")
_AVAILABILITY = ("verified", "unknown", "unavailable")
_CAPABILITY = ("verified", "unknown", "incompatible")
_MAX_SAFE_INTEGER = (1 << 53) - 1


def matches(pattern, value):
    return isinstance(value, str) and bool(pattern.fullmatch(value))


def integer(value, minimum=0):
    return type(value) is int and minimum <= value <= _MAX_SAFE_INTEGER


def _check(ok):
    if not ok:
        raise ProtocolError("Invalid account or assignment-plan response.")


def _agent(value):
    _check(value is None or matches(AGENT, value))
    return canonical_agent(value)


def plan_projection(payload, run, *, full, format, version=None):
    """Project only the documented account-scoped shadow planner fields."""
    _check(isinstance(payload, dict) and payload.get("ok") is True and
           payload.get("mode") == "shadow" and payload.get("run_id") == run and
           integer(payload.get("plan_revision")) and integer(payload.get("source_revision")) and
           type(payload.get("fresh")) is bool and
           (matches(HEAD, payload.get("source_head")) or
            (not payload["fresh"] and payload.get("source_head") is None)))
    schema = payload.get("workflow_version", RUN_SCHEMA)
    _check(type(schema) is int and (version is None or schema == version) and
           ("workflow_version" not in payload or schema == SHORT_SCHEMA))
    expected = graph(format, schema)
    _check(bool(expected) and (run not in DRAFTS or
                               (draft_format(run) == format and draft_version(run) == schema)))
    review = payload.get("source_review")
    if "source_review" in payload:
        _check(run not in DRAFTS and matches(REVIEW, review) and
               matches(HEAD, payload.get("source_head")) and integer(payload["source_revision"], 1))
    if "manual_available" in payload:
        _check(run not in DRAFTS and matches(REVIEW, review) and
               type(payload["manual_available"]) is bool and
               (full or not payload["manual_available"]))
    layers = payload.get("layers")
    _check(isinstance(layers, list) and len(layers) <= 64)
    seen_layers, seen_steps, projected = set(), set(), []
    for layer in layers:
        _check(isinstance(layer, dict))
        lid, rows = layer.get("layer_id"), layer.get("assignments")
        _check(matches(RUN, lid) and lid not in seen_layers and
               isinstance(rows, list) and len(rows) <= 64 and len(seen_steps) + len(rows) <= 128)
        seen_layers.add(lid)
        assignments = []
        for row in rows:
            _check(isinstance(row, dict))
            aid, step = row.get("assignment_id"), row.get("step_id")
            deps, agents = row.get("deps"), row.get("eligible_agents")
            rev, shadow, state = row.get("selection_revision"), row.get("shadow_state"), row.get("state")
            selection = row.get("selection_state")
            _check(matches(STEP, aid) and aid == step and step in expected and aid not in seen_steps and
                   state in _STATES and (shadow is None or shadow in _SHADOW) and
                   (rev is None or integer(rev)) and selection in _SELECTION_STATES and
                   type(row.get("requires_canonical_review")) is bool and
                   isinstance(deps, list) and len(deps) <= 64 and all(matches(STEP, d) and d != step for d in deps) and
                   len(set(deps)) == len(deps) and set(deps) == set(expected[step]) and isinstance(agents, list) and len(agents) <= 32)
            seen_steps.add(aid)
            eligible, seen_agents = [], set()
            for candidate in agents:
                _check(isinstance(candidate, dict))
                name = canonical_agent(candidate.get("agent_id"))
                available, capable, selectable = (candidate.get("availability"),
                                                    candidate.get("capability_status"),
                                                    candidate.get("selectable"))
                _check(matches(AGENT, name) and name not in seen_agents and
                       (schema != SHORT_SCHEMA or name == SHORT_AGENTS[step]) and
                       available in _AVAILABILITY and capable in _CAPABILITY and type(selectable) is bool and
                       (not selectable or (full and payload["fresh"] and state == "pending" and
                                           shadow not in ("leased", "shadow_done") and capable != "incompatible")))
                seen_agents.add(name)
                eligible.append({"agent_id": name, "availability": available,
                                 "capability_status": capable, "selectable": selectable})
            effective, canonical, planned = (_agent(row.get(key)) for key in
                                                 ("effective_agent", "canonical_agent", "planned_agent"))
            if schema == SHORT_SCHEMA:
                required = SHORT_AGENTS[step]
                _check(row.get("required_agent") == required and
                       all(agent is None or agent == required for agent in (effective, canonical, planned)))
            assignments.append({
                "assignment_id": aid, "step_id": step, "effective_agent": effective,
                "canonical_agent": canonical, "planned_agent": planned,
                **({"required_agent": required} if schema == SHORT_SCHEMA else {}),
                "state": state, "shadow_state": shadow, "deps": list(deps), "selection_revision": rev,
                "selection_state": selection, "requires_canonical_review": row["requires_canonical_review"],
                "eligible_agents": eligible,
            })
        projected.append({"layer_id": lid, "assignments": assignments})
    _check(seen_steps == set(expected))
    return {"ok": True, "mode": "shadow", "run_id": run, "plan_revision": payload["plan_revision"],
            "source_revision": payload["source_revision"], "source_head": payload.get("source_head"),
            "fresh": payload["fresh"], "layers": projected,
            **({"workflow_version": SHORT_SCHEMA} if schema == SHORT_SCHEMA else {}),
            **({"source_review": review} if "source_review" in payload else {}),
            **({"manual_available": payload["manual_available"]} if "manual_available" in payload else {})}


def manual_assignment_projection(payload, assignment_id, agent_id, revision):
    """Require exact committed/unchanged manual handoff; never infer execution."""
    _check(isinstance(payload, dict) and payload.get("ok") is True and
           payload.get("publication") in ("committed", "unchanged") and
           payload.get("assignment_id") == assignment_id and
           "canonical_agent" in payload and canonical_agent(payload["canonical_agent"]) == canonical_agent(agent_id) and
           matches(HEAD, payload.get("source_head")) and
           integer(payload.get("source_revision"), 1) and
           payload["source_revision"] == revision + (payload["publication"] == "committed") and
           payload.get("execution_authorized") is False)
    return {"ok": True, "publication": payload["publication"], "assignment_id": assignment_id,
            "canonical_agent": canonical_agent(agent_id), "source_head": payload["source_head"],
            "source_revision": payload["source_revision"], "execution_authorized": False}


def assignment_rows(workspace, name=None):
    """Shared SDK and CLI projection of already validated workspace data."""
    return [
        {"run": row["name"], "step": step["id"], "state": step["state"], "agent": canonical_agent(step.get("agent")),
         **({"workflow_version": SHORT_SCHEMA, "required_agent": step["required_agent"]}
            if row.get("version") == SHORT_SCHEMA else {}),
         **({"assignment_mode": step["assignment_mode"]} if "assignment_mode" in step else {})}
        for row in workspace["runs"] if name is None or row["name"] == name
        for step in row["steps"] if "agent" in step or row.get("version") == SHORT_SCHEMA
    ]


def _account_state(status, access):
    _check(status in ("pending", "approved", "revoked") and access in ROLES and
           (status == "approved" or access == "none"))


def users_projection(payload, status, after):
    _check(isinstance(payload, dict))
    rows, cursor, pending = payload.get("accounts"), payload.get("next"), payload.get("pendingCount")
    _check(isinstance(rows, list) and len(rows) <= 50 and integer(pending) and
           (cursor is None or (matches(ID, cursor) and cursor != after)))
    projected, seen = [], set()
    for row in rows:
        _check(isinstance(row, dict))
        account, email, state, access, rev = (row.get("id"), row.get("email"), row.get("status"),
                                              row.get("access"), row.get("revision"))
        _account_state(state, access)
        _check(matches(ID, account) and account not in seen and matches(EMAIL, email) and len(email) <= 254 and
               ".." not in email and not email.startswith(".") and not email.split("@")[0].endswith(".") and
               integer(rev, 1) and integer(row.get("created")) and integer(row.get("updated")) and
               (status != "pending" or state == "pending"))
        seen.add(account)
        projected.append({"id": account, "email": email, "status": state, "access": access, "revision": rev,
                          "created": row["created"], "updated": row["updated"]})
    return {"accounts": projected, "next": cursor, "pendingCount": pending}


def user_mutation_projection(payload, action, access, revision):
    _check(isinstance(payload, dict) and payload.get("ok") is True and integer(payload.get("revision"), 1) and
           payload["revision"] == revision + 1)
    state, role = payload.get("status"), payload.get("access")
    _account_state(state, role)
    _check((action == "revoke" and state == "revoked" and role == "none") or
           (action in ("approve", "access") and state == "approved" and role == access))
    return {"ok": True, "status": state, "access": role, "revision": payload["revision"]}
