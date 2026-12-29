"""Validate exact Git commit snapshots and revision-bound universal run evidence.

Narrow CI: --before PREVIOUS --head HEAD (ordinary single-parent changes).
Full CI: --all --head HEAD (validate every current universal run).
No provider calls, no writes, and no inference of owner authorization from Git.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from pipelines import (initialize, mutation, validate_state, PipelineError,
                       MAX_REPORT)

SHA = re.compile(r"[a-f0-9]{40}\Z")
PATH = re.compile(r"pipeline-runs/([a-z0-9][a-z0-9-]{0,63})/([a-z0-9][a-z0-9-]{0,63})/(state\.json|reports/([a-z0-9][a-z0-9-]{0,63})\.md)\Z")
META = {"pipeline-runs/README.md", "pipeline-runs/.gitkeep"}
MAX_STATE = 16 * 1024 * 1024


def git(root, *args, limit=MAX_STATE):
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_NO_REPLACE_OBJECTS="1", GIT_TERMINAL_PROMPT="0",
               GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
               GIT_NO_LAZY_FETCH="1")
    result = subprocess.run(["git", "--no-replace-objects", "-C", str(root), *args],
                            env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, check=True, timeout=30).stdout
    if len(result) > limit:
        raise PipelineError("Oversized Git validation response")
    return result


def parts(path):
    m = PATH.fullmatch(path)
    if not m or any(part in ("constructor", "prototype", "__proto__") for part in (m[1], m[2], m[4])):
        raise PipelineError("Invalid pipeline run path: " + path)
    return m[1], m[2], m[3]


def tree(root, ref, prefix="pipeline-runs"):
    if not SHA.fullmatch(ref):
        raise PipelineError("Expected full commit SHA")
    entries = {}
    raw = git(root, "ls-tree", "-r", "-z", ref, "--", prefix)
    for item in raw.split(b"\0"):
        if not item:
            continue
        meta, path_bytes = item.split(b"\t", 1)
        path = path_bytes.decode("utf-8")
        mode, kind, oid = meta.decode("ascii").split()
        if mode != "100644" or kind != "blob" or not SHA.fullmatch(oid):
            raise PipelineError("Nonregular run file: " + path)
        if path not in META:
            parts(path)
            entries[path] = oid
    return entries


def exact_json(data):
    def pairs(items):
        obj = {}
        for k, v in items:
            if k in obj:
                raise PipelineError("Duplicate JSON key")
            obj[k] = v
        return obj
    def invalid(_):
        raise PipelineError("Invalid JSON number")
    return json.loads(data.decode("utf-8"), object_pairs_hook=pairs, parse_constant=invalid)


def group_runs(entries):
    """Index immutable tree paths once, not once per run validation."""
    grouped = {}
    for path, oid in entries.items():
        pipeline, run, relative = parts(path)
        grouped.setdefault((pipeline, run), {})[relative] = oid
    return grouped


def verify_run(root, pipeline, run, subset):
    base = f"pipeline-runs/{pipeline}/{run}/"
    if not subset:
        return None
    if "state.json" not in subset:
        raise PipelineError("Run reports without state: " + base)
    state = validate_state(exact_json(git(root, "cat-file", "blob", subset["state.json"])))
    if state["pipeline"] != pipeline or state["run"] != run:
        raise PipelineError("Run path and state mismatch: " + base)
    expected = {"state.json"}
    reports = {}
    for id, step in state["steps"].items():
        if step["state"] == "done":
            key = f"reports/{id}.md"
            expected.add(key)
            if key not in subset:
                raise PipelineError("Missing report " + base + key)
            raw = git(root, "cat-file", "blob", subset[key], limit=MAX_REPORT)
            if hashlib.sha256(raw).hexdigest() != step["report_sha256"]:
                raise PipelineError("Report digest mismatch: " + base + key)
            reports[id] = raw.decode("utf-8")
    if set(subset) != expected:
        raise PipelineError("Unknown or premature reports: " + base)
    # Replay every event against the pinned definition. The approval and
    # report digest must arise from the controller, not merely appear in state.
    first = state["events"][0]
    replay = initialize(state["definition"], run, state["objective"], state["inputs"],
                        first["quote"], pipeline=pipeline, creation_instance=state.get("creation_instance"))
    for event in state["events"][1:]:
        action = event["action"]
        if action == "assign":
            payload = {"changes": event["changes"]}
        elif action == "approve":
            payload = {"step": event["step"], "quote": event["quote"]}
        elif action in ("claim", "complete", "release"):
            payload = {"step": event["step"], "agent": event["agent"]}
            if action == "complete":
                payload["report"] = reports[event["step"]]
        else:
            raise PipelineError("Unexpected journal action")
        replay = mutation(replay, action, replay["revision"], recorded=True, **payload)
    if replay != state:
        raise PipelineError("State differs from controller journal replay: " + base)
    return state


def validate(root, head, before=None, all_runs=False):
    if not isinstance(head, str) or not SHA.fullmatch(head):
        raise PipelineError("Expected full head SHA")
    if git(root, "rev-parse", "--verify", "HEAD").strip().decode() != head:
        raise PipelineError("Checkout does not match reviewed head")
    current = group_runs(tree(root, head))
    if all_runs:
        for (pipeline, run), subset in sorted(current.items()):
            verify_run(root, pipeline, run, subset)
        return len(current)
    if not isinstance(before, str) or not SHA.fullmatch(before) or before == head:
        raise PipelineError("Expected exact previous commit SHA")
    if git(root, "rev-list", "--parents", "-n", "1", head).split() != [head.encode(), before.encode()]:
        raise PipelineError("Narrow validation requires exact single parent")
    changed = git(root, "diff", "--name-only", "-z", "--no-renames", "--no-ext-diff", before, head, "--")
    paths = [p.decode("utf-8") for p in changed.split(b"\0") if p]
    if not paths or len(paths) > 1000:
        raise PipelineError("Unexpected narrow changed paths")
    runs = sorted({parts(p)[:2] for p in paths})
    previous = group_runs(tree(root, before))
    definitions = None
    for pipeline, run in runs:
        # Full deletion is allowed, but prior state and reports must be valid.
        old = verify_run(root, pipeline, run, previous.get((pipeline, run)))
        new = verify_run(root, pipeline, run, current.get((pipeline, run)))
        # Current catalog gates all narrow mutations; historical replay remains valid.
        if definitions is None:
            data = exact_json(git(root, "show", head + ":pipelines/catalog.json"))
            definitions = data if isinstance(data, list) else data["pipelines"]
        if len([d for d in definitions if d["id"] == pipeline]) != 1:
            raise PipelineError("Unknown or retired pipeline cannot be updated")
        if old is None:
            if new is None or new["revision"] != 1:
                raise PipelineError("Creation must begin at revision 1")
            if new["definition"]["id"] == pipeline:
                # The catalog is pinned to the exact immutable reviewed head.
                matches = [d for d in definitions if d["id"] == pipeline]
                if len(matches) != 1 or matches[0] != new["definition"]:
                    raise PipelineError("New built-in run must pin current catalog definition")
        elif new is not None:
            if new["revision"] != old["revision"] + 1 or new["events"][:-1] != old["events"]:
                raise PipelineError("Run update must append one revision")
            latest = new["events"][-1]
            if latest.get("agent") == "Muse/Subhajit" or any(
                    change["agent"] == "Muse/Subhajit" for change in latest.get("changes", [])):
                raise PipelineError("New events require the canonical Muse agent")
            if ("creation_instance" in new) != ("creation_instance" in old) or new.get("creation_instance") != old.get("creation_instance"):
                raise PipelineError("Pinned creation instance changed")
            for key in ("schema", "pipeline", "run", "objective", "inputs", "definition", "definition_sha256"):
                if new[key] != old[key]:
                    raise PipelineError("Pinned run metadata changed")
    return len(runs)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", type=Path, default=Path("."))
    p.add_argument("--head", required=True)
    p.add_argument("--before")
    p.add_argument("--all", action="store_true")
    args = p.parse_args(argv)
    try:
        count = validate(args.root, args.head, args.before, args.all)
        print(f"Verified {count} universal pipeline run(s) and exact report evidence.")
        return 0
    except (PipelineError, ValueError, UnicodeError, KeyError, TypeError,
            OSError, subprocess.SubprocessError) as exc:
        print("Universal run validation failed: " + str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
