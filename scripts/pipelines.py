"""Local, revision-checked controller for non-video pipeline runs.

The GitHub connector must compare-and-swap the exact canonical commit and
publish the resulting state and report together. This CLI does not push,
dispatch agents, access providers, or grant permissions.
"""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import subprocess
import tempfile
if os.name == "nt":
    import msvcrt
else:
    import fcntl
from urllib.parse import urlparse

AGENTS = ("ChatGPT", "Claude", "Gemini", "Muse")
LEGACY_MUSE = "Muse/Subhajit"
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
HEX = re.compile(r"^[0-9a-f]{64}$")
CREATION_INSTANCE = re.compile(r"[0-9a-f]{32}")
STATE_FIELDS = {"schema", "pipeline", "run", "objective", "inputs", "revision",
                "definition", "definition_sha256", "steps", "approvals", "events"}
MAX_TEXT = 12000
MAX_REPORT = 65536


class PipelineError(ValueError):
    pass


def fail(message):
    raise PipelineError(message)


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def text(value, name, limit=MAX_TEXT):
    if not isinstance(value, str) or not value.strip() or len(value.encode("utf-8")) > limit or "\x00" in value:
        fail("Invalid " + name)
    return value


def slug(value, name):
    if not isinstance(value, str) or not SLUG.fullmatch(value) or value in ("constructor", "prototype", "__proto__"):
        fail("Invalid " + name)
    return value


def agent(value, nullable=False, *, recorded=False):
    if value is None and nullable:
        return value
    if value == LEGACY_MUSE:
        return value if recorded else "Muse"
    if not isinstance(value, str) or value not in AGENTS:
        fail("Unknown agent")
    return value


def validate_definition(definition):
    if not isinstance(definition, dict):
        fail("Invalid pipeline definition")
    slug(definition.get("id"), "pipeline id")
    for name in ("label", "description", "objectiveLabel"):
        text(definition.get(name), name, 2000)
    stages = definition.get("stages")
    if not isinstance(stages, list) or not 1 <= len(stages) <= 24:
        fail("Invalid stages")
    ids = []
    for s in stages:
        if not isinstance(s, dict):
            fail("Invalid stage")
        id = slug(s.get("id"), "stage id")
        if id in ids:
            fail("Duplicate stage")
        ids.append(id)
        for name in ("label", "role", "deliverable"):
            text(s.get(name), name, 4000)
        deps = s.get("dependsOn")
        if not isinstance(deps, list) or any(not isinstance(d, str) for d in deps) or len(set(deps)) != len(deps):
            fail("Invalid dependencies")
        if type(s.get("approvalRequired")) is not bool:
            fail("Missing explicit approval policy")
    graph = {s["id"]: s["dependsOn"] for s in stages}
    visiting, done = set(), set()
    def visit(id):
        if id in done:
            return
        if id in visiting or id not in graph:
            fail("Invalid dependency graph")
        visiting.add(id)
        for dep in graph[id]:
            visit(dep)
        visiting.remove(id)
        done.add(id)
    for id in ids:
        visit(id)
    fields = definition.get("inputFields")
    if not isinstance(fields, list) or len(fields) > 24:
        fail("Invalid input fields")
    seen = set()
    for f in fields:
        if not isinstance(f, dict):
            fail("Invalid field")
        id = slug(f.get("id"), "input id")
        if id in seen:
            fail("Duplicate input")
        seen.add(id)
        text(f.get("label"), "input label", 2000)
        if type(f.get("required")) is not bool or f.get("type") not in ("text", "textarea", "url"):
            fail("Invalid input policy")
    metrics = definition.get("metrics")
    if not isinstance(metrics, list) or len(metrics) > 24:
        fail("Invalid metrics")
    seen = set()
    for m in metrics:
        if not isinstance(m, dict):
            fail("Invalid metric")
        key = slug(m.get("key"), "metric key")
        if key in seen:
            fail("Duplicate metric")
        seen.add(key)
        text(m.get("label"), "metric label", 2000)
    return definition


def validate_custom(definition):
    d = validate_definition(definition)
    if not d["id"].startswith("custom-") or len(d["id"]) <= len("custom-"):
        fail("Custom definitions must use the custom- namespace")
    if not all(stage["approvalRequired"] for stage in d["stages"]):
        fail("Every custom stage requires explicit owner approval")
    return d


def validate_inputs(definition, inputs):
    if not isinstance(inputs, dict):
        fail("Inputs must be a JSON object")
    fields = {f["id"]: f for f in definition["inputFields"]}
    if set(inputs) - set(fields):
        fail("Unknown input field")
    for id, f in fields.items():
        if id not in inputs or inputs[id] == "":
            if f["required"]:
                fail("Missing required input: " + id)
            continue
        v = text(inputs[id], id)
        if f["type"] == "url":
            try:
                u = urlparse(v)
                if u.scheme not in ("https", "http") or not u.hostname or u.username or u.password:
                    fail("Invalid URL input: " + id)
            except ValueError:
                fail("Invalid URL input: " + id)
    return inputs


def initialize(definition, run, objective, inputs, quote, pipeline=None, *, creation_instance=None):
    # Used to replay a server-created public incarnation; the external CLI
    # deliberately does not generate or accept this marker as a flag.
    if creation_instance is not None and (not isinstance(creation_instance, str) or not CREATION_INSTANCE.fullmatch(creation_instance)):
        fail("Invalid creation instance")
    validate_definition(definition)
    pipeline = pipeline or definition["id"]
    if pipeline != definition["id"]:
        if pipeline != "builder":
            fail("Custom definitions are only supported in Builder")
        validate_custom(definition)
    elif definition["id"].startswith("custom-"):
        fail("Custom definitions must be nested in Builder")
    slug(run, "run")
    text(objective, "objective")
    validate_inputs(definition, inputs)
    text(quote, "owner quote", 4000)
    d = copy.deepcopy(definition)
    state = {"schema": 1, "pipeline": pipeline, "run": run, "objective": objective,
            "inputs": copy.deepcopy(inputs), "revision": 1, "definition": d,
            "definition_sha256": digest(canonical(d)),
            "steps": {s["id"]: {"state": "pending", "agent": None} for s in d["stages"]},
            "approvals": {}, "events": [{"revision": 1, "action": "create", "quote": quote}]}
    if creation_instance is not None:
        state["creation_instance"] = creation_instance
    return state


def validate_state(state):
    if not isinstance(state, dict) or state.get("schema") != 1:
        fail("Unsupported state schema")
    expected_fields = STATE_FIELDS | ({"creation_instance"} if "creation_instance" in state else set())
    if set(state) != expected_fields:
        fail("Invalid state fields")
    if "creation_instance" in state and (not isinstance(state["creation_instance"], str) or not CREATION_INSTANCE.fullmatch(state["creation_instance"])):
        fail("Invalid creation instance")
    slug(state.get("pipeline"), "pipeline")
    slug(state.get("run"), "run")
    text(state.get("objective"), "objective")
    d = validate_definition(state.get("definition"))
    if d["id"] != state["pipeline"]:
        if state["pipeline"] != "builder":
            fail("Definition pipeline mismatch")
        validate_custom(d)
    elif d["id"].startswith("custom-"):
        fail("Custom definitions must be nested in Builder")
    if digest(canonical(d)) != state.get("definition_sha256"):
        fail("Definition pin mismatch")
    validate_inputs(d, state.get("inputs"))
    rev = state.get("revision")
    if type(rev) is not int or not 1 <= rev <= 1000:
        fail("Invalid revision")
    steps = state.get("steps")
    stage_ids = {s["id"] for s in d["stages"]}
    approvals = state.get("approvals")
    if not isinstance(steps, dict) or set(steps) != stage_ids or not isinstance(approvals, dict) or set(approvals) - stage_ids:
        fail("Invalid state steps")
    for s in d["stages"]:
        id = s["id"]
        v = steps[id]
        if not isinstance(v, dict) or v.get("state") not in ("pending", "claimed", "done"):
            fail("Invalid step status")
        agent(v.get("agent"), True, recorded=True)
        if v["state"] != "pending" and (v["agent"] is None or any(steps[dep].get("state") != "done" for dep in s["dependsOn"])):
            fail("Invalid progress")
        if v["state"] == "done":
            if not isinstance(v.get("report_sha256"), str) or not HEX.fullmatch(v["report_sha256"]):
                fail("Done step missing report digest")
        elif "report_sha256" in v:
            fail("Premature report digest")
        a = approvals.get(id)
        if id in approvals:
            if not s["approvalRequired"] or not isinstance(a, dict) or a.get("agent") != v["agent"] or v["agent"] is None or type(a.get("revision")) is not int or not 2 <= a["revision"] <= rev:
                fail("Invalid approval")
            text(a.get("quote"), "approval quote", 4000)
        if s["approvalRequired"] and v["state"] != "pending" and not a:
            fail("Missing approval")
    events = state.get("events")
    if not isinstance(events, list) or len(events) != rev or any(not isinstance(e, dict) or e.get("revision") != i or e.get("action") not in ("create", "assign", "claim", "complete", "approve", "release") for i, e in enumerate(events, 1)):
        fail("Invalid event journal")
    if events[0]["action"] != "create":
        fail("Missing creation event")
    text(events[0].get("quote"), "creation quote", 4000)
    return state


def mutation(state, action, expected_revision, *, recorded=False, **payload):
    validate_state(state)
    if "creation_instance" in payload:
        fail("Creation instance is immutable")
    if type(expected_revision) is not int or expected_revision != state["revision"]:
        fail("Revision conflict")
    result = copy.deepcopy(state)
    stepdefs = {s["id"]: s for s in result["definition"]["stages"]}
    steps = result["steps"]
    rev = state["revision"] + 1
    event = {"revision": rev, "action": action}
    if action == "assign":
        changes = payload.get("changes")
        if not isinstance(changes, list) or not 1 <= len(changes) <= len(steps):
            fail("Invalid assignment batch")
        seen, changed = set(), []
        for c in changes:
            if not isinstance(c, dict) or set(c) != {"step", "agent"}:
                fail("Invalid assignment entry")
            id = c["step"]
            if not isinstance(id, str) or id not in steps or id in seen:
                fail("Unknown or duplicate step")
            seen.add(id)
            new = agent(c["agent"], True, recorded=recorded)
            v = steps[id]
            if v["state"] != "pending":
                fail("Only pending steps may be assigned")
            if (new != v["agent"] if recorded and new == LEGACY_MUSE else agent(new, True) != agent(v["agent"], True)):
                v["agent"] = new
                result["approvals"].pop(id, None)
                changed.append({"step": id, "agent": new})
        if not changed:
            return result
        event["changes"] = changed
    elif action in ("claim", "complete", "approve", "release"):
        id = payload.get("step")
        if not isinstance(id, str) or id not in steps:
            fail("Unknown step")
        v, spec = steps[id], stepdefs[id]
        if v["agent"] is None or any(steps[x]["state"] != "done" for x in spec["dependsOn"]):
            fail("Unassigned or blocked step")
        event["step"] = id
        if action == "approve":
            if v["state"] != "pending" or not spec["approvalRequired"]:
                fail("Step is not awaiting approval")
            quote = text(payload.get("quote"), "owner quote", 4000)
            result["approvals"][id] = {"quote": quote, "revision": rev, "agent": v["agent"]}
            event["quote"] = quote
        else:
            a = agent(payload.get("agent"), recorded=recorded)
            if agent(a) != agent(v["agent"]):
                fail("Agent assignment mismatch")
            if spec["approvalRequired"] and id not in result["approvals"]:
                fail("Owner approval required")
            event["agent"] = a
            if action == "claim":
                if v["state"] != "pending":
                    fail("Only a pending step may be claimed")
                v["state"] = "claimed"
            elif action == "release":
                if v["state"] != "claimed":
                    fail("Only a claimed step may be released")
                v["state"] = "pending"
                result["approvals"].pop(id, None)
            else:
                if v["state"] != "claimed":
                    fail("Only a claimed step may be completed")
                report = text(payload.get("report"), "report", MAX_REPORT)
                h = digest(report.encode("utf-8"))
                v.update(state="done", report_sha256=h)
                event["report_sha256"] = h
    else:
        fail("Unknown action")
    if rev > 1000:
        fail("Event journal limit reached")
    result["revision"] = rev
    result["events"].append(event)
    return validate_state(result)


def safe_path(root, *parts):
    p = root.joinpath(*parts)
    if not p.resolve().is_relative_to(root.resolve()) or any(q.is_symlink() for q in [p, *p.parents] if q != root.parent and q.is_relative_to(root)):
        fail("Unsafe storage path")
    return p


def read_json(path):
    if path.is_symlink():
        fail("Unexpected symbolic link")
    return json.loads(path.read_text(encoding="utf-8"))


def catalog(root):
    raw = read_json(safe_path(root, "pipelines", "catalog.json"))
    defs = raw if isinstance(raw, list) else raw.get("pipelines", [])
    if not isinstance(defs, list):
        fail("Invalid catalog")
    out = {}
    for d in defs:
        validate_definition(d)
        if d["id"] in out or d["id"] == "video":
            fail("Duplicate or reserved pipeline")
        out[d["id"]] = d
    return out


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".pipeline-")
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def save_json(path, obj):
    atomic_write(path, json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False).encode("utf-8") + b"\n")


def run_path(root, pipeline, run):
    return safe_path(root, "pipeline-runs", slug(pipeline, "pipeline"), slug(run, "run"))


def verify_reports(state, directory):
    for id, s in state["steps"].items():
        if s["state"] == "done":
            path = safe_path(directory, "reports", id + ".md")
            if not path.is_file() or path.stat().st_size > MAX_REPORT or digest(path.read_bytes()) != s["report_sha256"]:
                fail("Report evidence missing or changed: " + id)


def production_checkout(root):
    """Only detached, remote-free synthetic fixture roots can initialize locally."""
    try:
        result = subprocess.run(["git", "-C", str(root), "remote"], capture_output=True, text=True, timeout=4)
        return result.returncode == 0 and bool(result.stdout.strip())
    except (OSError, subprocess.TimeoutExpired):
        return True

def local_action(root, args):
    if args.command == "validate-definition":
        definition = validate_custom(read_json(Path(args.file)))
        return {"valid": True, "definition": definition, "definition_sha256": digest(canonical(definition)), "registered": False}
    definitions = catalog(root)
    if args.command == "list":
        if args.pipeline is None:
            return list(definitions.values())
        slug(args.pipeline, "pipeline")
        if args.pipeline not in definitions:
            fail("Unknown pipeline")
        parent = safe_path(root, "pipeline-runs", args.pipeline)
        rows = []
        if parent.is_dir():
            for p in sorted(parent.iterdir()):
                if p.is_dir() and not p.is_symlink() and SLUG.fullmatch(p.name):
                    s = validate_state(read_json(safe_path(p, "state.json")))
                    if s["pipeline"] != args.pipeline or s["run"] != p.name:
                        fail("Run path mismatch")
                    rows.append({"run": s["run"], "objective": s["objective"], "revision": s["revision"]})
        return rows
    directory = run_path(root, args.pipeline, args.run)
    state_path = safe_path(directory, "state.json")
    if args.command == "status":
        state = validate_state(read_json(state_path))
        if state["pipeline"] != args.pipeline or state["run"] != args.run:
            fail("Run path mismatch")
        verify_reports(state, directory)
        return state
    if args.pipeline not in definitions:
        fail("Unknown or retired pipeline")
    if args.confirmed is not True:
        fail("Explicit --confirmed required")
    if args.command in ("init", "complete", "approve") and args.public_safe is not True:
        fail("Explicit --public-safe required: canonical Git is public; omit private data and secrets")
    # Lock only a local checkout, not the canonical remote. The connector must
    # independently compare the reviewed main head and publish an atomic commit.
    if args.command == "init":
        root = Path(root).resolve()
        if root==Path(__file__).resolve().parents[1] or production_checkout(root):
            fail("Production run creation is restricted to the authenticated Workflow website or Python SDK")
        if args.pipeline not in definitions:
            fail("Unknown pipeline")
        definition = definitions[args.pipeline]
        if args.definition:
            if args.pipeline != "builder":
                fail("Custom definitions are only supported in Builder")
            definition = validate_custom(read_json(Path(args.definition)))
        state = initialize(definition, args.run, args.objective, json.loads(args.inputs), args.quote, pipeline=args.pipeline)
        directory.mkdir(parents=True, exist_ok=False)
        try:
            save_json(state_path, state)
        except BaseException:
            directory.rmdir()
            raise
        return state
    if not directory.is_dir():
        fail("Run not found")
    # Separate local-only lock filename is never included in canonical commit.
    lock_path = safe_path(directory, ".pipeline.lock")
    with lock_path.open("a+b") as lock:
        if os.name == "nt":
            if lock.tell() == 0:
                lock.write(b"0"); lock.flush()
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            fcntl.flock(lock, fcntl.LOCK_EX)
        state = validate_state(read_json(state_path))
        if state["pipeline"] != args.pipeline or state["run"] != args.run:
            fail("Run path mismatch")
        verify_reports(state, directory)
        payload = {}
        action = args.command
        if action == "assign":
            payload["changes"] = json.loads(args.changes)
        else:
            payload["step"] = args.step
            if action == "approve":
                payload["quote"] = args.quote
            else:
                payload["agent"] = args.agent
            if action == "complete":
                raw = Path(args.report).read_bytes()
                if len(raw) > MAX_REPORT:
                    fail("Report too large")
                payload["report"] = raw.decode("utf-8")
        updated = mutation(state, action, args.expect_revision, **payload)
        if updated == state:
            return updated
        report_path = None
        if action == "complete":
            report_path = safe_path(directory, "reports", args.step + ".md")
            if report_path.exists():
                fail("Report already exists")
            atomic_write(report_path, raw)
        try:
            save_json(state_path, updated)
        except BaseException:
            if report_path:
                report_path.unlink(missing_ok=True)
            raise
        return updated


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", type=Path, default=Path("."))
    sub = p.add_subparsers(dest="command", required=True)
    validator = sub.add_parser("validate-definition")
    validator.add_argument("--file", required=True)
    listing = sub.add_parser("list")
    listing.add_argument("--pipeline")
    for action in ("status", "init", "assign", "claim", "complete", "approve", "release"):
        a = sub.add_parser(action)
        a.add_argument("--pipeline", required=True)
        a.add_argument("--run", required=True)
        if action == "status":
            continue
        a.add_argument("--confirmed", "--owner-authorized", action="store_true")
        if action in ("init", "complete", "approve"):
            a.add_argument("--public-safe", action="store_true", help="Acknowledge that all canonical content must be safe for public Git")
        if action == "init":
            a.add_argument("--objective", required=True)
            a.add_argument("--inputs", default="{}")
            a.add_argument("--definition", help="Validated custom JSON definition for a Builder run")
            a.add_argument("--quote", required=True)
            continue
        a.add_argument("--expect-revision", type=int, required=True)
        if action == "assign":
            a.add_argument("--changes", required=True)
        else:
            a.add_argument("--step", required=True)
            if action == "approve":
                a.add_argument("--quote", required=True)
            else:
                a.add_argument("--agent", required=True)
            if action == "complete":
                a.add_argument("--report", required=True)
    return p


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        print(json.dumps(local_action(args.root.resolve(), args), ensure_ascii=False, indent=2))
        return 0
    except (PipelineError, ValueError, OSError, KeyError, TypeError) as error:
        print("Pipeline error: " + str(error), file=sys.stderr)
        return 2


def _entrypoint():
    # Partial controller checkouts may omit the optional SDK source tree.
    if not os.getenv("PIDAILEY_PIPELINE_SENTRY_DSN"):
        return main()
    path = Path(__file__).resolve().parents[1] / "sdk/src/pidailey_workflow/monitoring.py"
    import runpy
    try:
        monitored = runpy.run_path(str(path))["monitored"]
    except (OSError, ImportError, KeyError, SyntaxError):
        return main()
    return monitored(main, "Pipeline controller", "PIDAILEY_PIPELINE_SENTRY_DSN")


if __name__ == "__main__":
    raise SystemExit(_entrypoint())
