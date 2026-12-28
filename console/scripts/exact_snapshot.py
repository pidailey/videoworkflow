"""Offline, immutable Git-object run projection for Console verification.

Never reads the working tree, credentials, provider accounts, reports, or media.
This checks a local commit, NOT whether it is currently authoritative main.
No network calls, production writes, or approvals. Normal CLI output is metadata
only; the optional private file contains the existing committed run projection.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys

SHA = re.compile(r"[0-9a-f]{40}\Z")
RUN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,119}\Z")
STATES = {"pending", "claimed", "done", "blocked", "skipped"}
STEP = re.compile(r"(?:0[1-9]|1[0-2])-[a-z][a-z0-9-]{0,40}\Z")
MAX_FILE = 500_000
MAX_BUNDLE = 500_000
MAX_RUNS = 50
MAX_FILES = 250
STATE_FIELDS = ("run", "topic", "format", "version", "minutes", "revision", "steps",
                "approvals", "render_backend", "agent_overrides", "reference", "reference_url", "creative")
ARTIFACT_FIELDS = ("type", "file", "location", "verified", "duration")
REGULAR = {"100644", "100755"}


class SnapshotError(ValueError):
    """No raw provider/file data in the diagnostic."""


def git(repo, *args, maximum=MAX_FILE):
    # Ignore Git environment overrides / replacement objects: the exact object
    # ID in the specified local repository determines the content.
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_NO_REPLACE_OBJECTS="1", GIT_CONFIG_NOSYSTEM="1",
               GIT_CONFIG_GLOBAL=os.devnull, GIT_TERMINAL_PROMPT="0",
               GIT_NO_LAZY_FETCH="1")
    try:
        r = subprocess.run(["git", "--no-replace-objects", "-C", str(repo), *args],
                           env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL, timeout=15, check=True)
    except (OSError, subprocess.SubprocessError) as exc:
        raise SnapshotError("Immutable Git object unavailable") from exc
    if len(r.stdout) > maximum:
        raise SnapshotError("Git object, listing or snapshot exceeds safety bound")
    return r.stdout


def tree(repo, oid, *paths):
    if not SHA.fullmatch(oid):
        raise SnapshotError("Expected full immutable Git object ID")
    result = {}
    raw = git(repo, "ls-tree", "-z", oid, "--", *paths)
    try:
        for row in raw.rstrip(b"\0").split(b"\0") if raw else []:
            metadata, name = row.split(b"\t", 1)
            mode, typ, sha = metadata.decode("ascii").split()
            name = name.decode("utf-8", errors="strict")
            if name in result or not SHA.fullmatch(sha):
                raise ValueError()
            result[name] = (mode, typ, sha)
    except (UnicodeError, ValueError) as exc:
        raise SnapshotError("Invalid or duplicate immutable tree entry") from exc
    return result


def unique_objects(pairs):
    out = {}
    for k, v in pairs:
        if k in out:
            raise SnapshotError("Duplicate JSON object key")
        out[k] = v
    return out


def finite_number(num):
    v = float(num)
    if not math.isfinite(v):
        raise SnapshotError("Non-finite JSON number")
    return v


def reject_constant(_):
    raise SnapshotError("Non-finite JSON number")


def blob_json(repo, entry):
    if not entry or entry[0] not in REGULAR or entry[1] != "blob":
        raise SnapshotError("Required run metadata is missing or not a regular Git blob")
    sha = entry[2]
    try:
        size = int(git(repo, "cat-file", "-s", sha, maximum=32))
    except ValueError as exc:
        raise SnapshotError("Invalid Git blob size") from exc
    if size < 2 or size > MAX_FILE:
        raise SnapshotError("Run metadata exceeds safety bound")
    raw = git(repo, "cat-file", "blob", sha)
    if len(raw) != size or hashlib.sha1(b"blob " + str(size).encode() + b"\0" + raw,
                                      usedforsecurity=False).hexdigest() != sha:
        raise SnapshotError("Run metadata blob integrity mismatch")
    try:
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_objects,
                           parse_float=finite_number, parse_constant=reject_constant)
    except (UnicodeError, ValueError, RecursionError) as exc:
        raise SnapshotError("Malformed or invalid run metadata JSON") from exc
    if not isinstance(value, dict):
        raise SnapshotError("Run metadata must be a JSON object")
    return value


# Mirror the live Worker creative-projection.js allowlist. Unknown private
# metadata is never passed through a shared run snapshot.
CREATIVE_FULL = ("mode", "presets", "captionPreset", "palette", "caption", "beatSeconds", "zoom", "pan", "transitions", "composition")
CREATIVE_TRANSITIONS = ("cut", "jump", "flash", "fade", "dissolve", "wipe", "other")
CREATIVE_COMPOSITION = ("luma", "contrast", "saturation", "edgeDensity", "edgeX", "edgeY")
CREATIVE_HANDOFF = {"Audience": ("01", "02"), "Hook": ("02",), "Emotion": ("02",),
                    "Voice": ("03", "07"), "Look": ("05",), "Character": ("06",),
                    "Environment": ("06",), "Promise": ("10",), "Decision": None, "Gap": None}


def creative_error():
    raise SnapshotError("Invalid creative run projection")


def exact_keys(value, keys):
    return isinstance(value, dict) and set(value) == set(keys)


def bounded(value, minimum, maximum):
    return type(value) in (int, float) and minimum <= value <= maximum


def matching(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def project_creative(value):
    if not isinstance(value, dict) or value.get("mode") not in ("default", "saved", "original", "reference"):
        creative_error()
    if value["mode"] == "reference" and exact_keys(value, ("mode",)):
        return {"mode": "reference"}
    if not exact_keys(value, CREATIVE_FULL):
        creative_error()
    presets, name, palette, caption = (value[k] for k in ("presets", "captionPreset", "palette", "caption"))
    if (not exact_keys(presets, ("style", "motion")) or not matching(presets["style"], r"style-[a-f0-9]{16}")
            or not matching(presets["motion"], r"motion-[a-f0-9]{16}")
            or not (name == "brand" or matching(name, r"style-[a-f0-9]{16}"))
            or not isinstance(palette, list) or not 2 <= len(palette) <= 6
            or not all(matching(x, r"#[0-9A-F]{6}") for x in palette)):
        creative_error()
    if caption is not None and (not exact_keys(caption, ("baseline", "letterHeight"))
            or not bounded(caption["baseline"], 0, 1) or not bounded(caption["letterHeight"], 0, .11)):
        creative_error()
    if name == "brand" and caption is not None:
        creative_error()
    pan, transitions, composition = (value[k] for k in ("pan", "transitions", "composition"))
    if (not bounded(value["beatSeconds"], .001, 7200) or not bounded(value["zoom"], -.12, .12)
            or not isinstance(pan, list) or len(pan) != 2 or not all(bounded(x, -.07, .07) for x in pan)
            or not isinstance(transitions, dict) or any(k not in CREATIVE_TRANSITIONS or type(n) is not int
               or not 1 <= n <= 2**53-1 for k, n in transitions.items())
            or not isinstance(composition, dict) or (composition and (not exact_keys(composition, CREATIVE_COMPOSITION)
               or not all(bounded(composition[k], 0, 1) for k in CREATIVE_COMPOSITION)))):
        creative_error()
    return {"mode": value["mode"], "presets": {k: presets[k] for k in ("style", "motion")},
            "captionPreset": name, "palette": list(palette),
            "caption": None if caption is None else {k: caption[k] for k in ("baseline", "letterHeight")},
            "beatSeconds": value["beatSeconds"], "zoom": value["zoom"], "pan": list(pan),
            "transitions": {k: transitions[k] for k in CREATIVE_TRANSITIONS if k in transitions},
            "composition": {k: composition[k] for k in CREATIVE_COMPOSITION if k in composition}}



V5_AGENTS = {"Gemini", "ChatGPT", "Claude", "Muse/Subhajit"}
V5_RECORD = ("agent","source_head","source_revision","selection_revision","input_digest","capability_digest","receipt_sha256","owner_quote_sha256","iat","exp","at")
V5_MANUAL_RECORD = tuple(k for k in V5_RECORD if k != "capability_digest") + ("mode",)
V5_LOG = ("step","policy","to","source_revision","receipt_sha256","at")

def v5_hex(v, n, nonzero=False):
    return matching(v, rf"[a-f0-9]{{{n}}}") and (not nonzero or v != "0"*n)

def v5_int(v, minimum=0):
    return type(v) is int and minimum <= v <= 2**53-1

def v5_stamp(v):
    if not isinstance(v, str) or len(v)>40 or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)", v):
        return False
    try:
        from datetime import datetime
        datetime.fromisoformat(v.replace("Z", "+00:00"))
        return True
    except ValueError:
        return False

def v5_digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",",":"), ensure_ascii=False, allow_nan=False).encode("utf-8")).hexdigest()

def project_style_manifest(value, presets, step):
    if (not exact_keys(value, ("version","revision","catalog_sha256","records","reference_report_sha256","digest"))
        or type(value["version"]) is not int or value["version"] != 1 or not v5_hex(value["revision"],40,True)
        or not all(v5_hex(value[k],64,True) for k in ("catalog_sha256","reference_report_sha256","digest"))
        or step.get("state")!="done" or step.get("report_sha256")!=value["reference_report_sha256"]
        or not exact_keys(value["records"],("style","motion"))):
        creative_error()
    records={}
    for kind in ("style","motion"):
        r=value["records"][kind]; sid=presets[kind]; path="codevideo/"+("styles" if kind=="style" else "motion")+"/learned/"+sid+".json"
        if (not exact_keys(r,("id","path","sha256")) or r["id"]!=sid or r["path"]!=path
            or not v5_hex(r["sha256"],64,True) or sid!=kind+"-"+r["sha256"][:16]):
            creative_error()
        records[kind]={"id":sid,"path":path,"sha256":r["sha256"]}
    core={"version":1,"revision":value["revision"],"catalog_sha256":value["catalog_sha256"],"records":records,"reference_report_sha256":value["reference_report_sha256"]}
    if v5_digest(core)!=value["digest"]:
        creative_error()
    return {**core,"digest":value["digest"]}

# Exact ordered v6 graph mirrors creative-projection.js; historical runs
# retain their recorded graph and prior acceptance rules.
V6_ORDER = ("01-reference","02-research","03-hooks","04-script","05-critic","06-art","07-voice","08-motion","09-render-qa","10-package","11-quality-check","12-upload")
V6_CLIP_ORDER = ("01-reference","02-research","04-script","09-render-qa","10-package","11-quality-check","12-upload")
V6_STEPS = set(V6_ORDER)
V6_CLIP_STEPS = set(V6_CLIP_ORDER)

def v6_graph(fmt):
    clip=fmt=="clip"
    ids=V6_CLIP_ORDER if clip else V6_ORDER
    gates={"04-script":"topic","10-package":"storyline","12-upload":"final"} if clip else {
        "03-hooks":"topic","06-art":"storyline","07-voice":"storyline","09-render-qa":"render","10-package":"storyline","12-upload":"final"}
    return [(sid,("05-critic","01-reference") if sid=="06-art" else (ids[i-1],) if i else (),gates.get(sid)) for i,sid in enumerate(ids)]

def project_v5(run):
    steps=run.get("steps"); assignments=run.get("manual_assignments"); logs=run.get("assignment_log",[])
    if (not isinstance(steps,dict) or not 1<=len(steps)<=12 or not exact_keys(assignments,steps)
        or not v5_int(run.get("revision"),1) or run.get("format") not in ("short","video","clip")
        or not matching(run.get("run"),r"[A-Za-z0-9][A-Za-z0-9._-]{0,119}")
        or not isinstance(run.get("topic"),str) or len(run["topic"])>10000
        or not isinstance(run.get("approvals"),dict) or not isinstance(run.get("artifacts"),list) or len(run["artifacts"])>250
        or not isinstance(logs,list) or len(logs)>1000 or not all(isinstance(x,dict) for x in logs)):
        creative_error()
    v6=run.get("version")==6
    ref_id="01-reference" if v6 else "05-reference"
    if v6:
        expected=V6_CLIP_STEPS if run["format"]=="clip" else V6_STEPS
        if set(steps)!=expected or any(not isinstance(row,dict) for row in steps.values()) or steps[ref_id].get("state")=="skipped" or "intake" not in run:
            creative_error()
    out={k:run[k] for k in ("run","topic","format","version")}
    if "minutes" in run:
        if run["minutes"] is not None and not bounded(run["minutes"],0,20): creative_error()
        out["minutes"]=run["minutes"]
    out.update(revision=run["revision"],steps={},approvals={},manual_assignments={},assignment_log=[])
    for k,v in run["approvals"].items():
        if k not in ("topic","storyline","render","final") or v not in ("pending","approved"): creative_error()
        out["approvals"][k]=v
    if "render_backend" in run:
        if run["render_backend"] not in ("internal","colab","better_colab_mcp"): creative_error()
        out["render_backend"]=run["render_backend"]
    for sid,s in steps.items():
        if not STEP.fullmatch(sid) or not isinstance(s,dict) or not isinstance(s.get("state"),str) or s["state"] not in STATES: creative_error()
        a=assignments[sid]; step={"state":s["state"]}
        if a is not None:
            external = isinstance(a,dict) and a.get("mode") == "manual_external"
            fields = V5_MANUAL_RECORD if external else V5_RECORD
            digests = ("input_digest","receipt_sha256","owner_quote_sha256") + (() if external else ("capability_digest",))
            if (not exact_keys(a,fields) or not isinstance(a["agent"],str) or a["agent"] not in V5_AGENTS or not v5_hex(a["source_head"],40)
                or not all(v5_hex(a[k],64) for k in digests)
                or not v5_int(a["source_revision"],1) or a["source_revision"]>run["revision"] or not v5_int(a["selection_revision"],1)
                or not v5_int(a["iat"]) or not v5_int(a["exp"]) or not 0<a["exp"]-a["iat"]<=300 or not v5_stamp(a["at"])):
                creative_error()
            confirmation = f"Full Access confirmed manual handoff of {sid} to {a['agent']} at revision {a['source_revision']}"
            if external and (a["source_revision"]>=run["revision"] or hashlib.sha256(confirmation.encode("utf-8")).hexdigest()!=a["owner_quote_sha256"]): creative_error()
            log=next((x for x in reversed(logs) if x.get("step")==sid),None)
            if (not log or log.get("policy")!=("manual-external-v5" if external else "manual-v5") or log.get("to")!=a["agent"] or log.get("source_revision")!=a["source_revision"]
                or log.get("receipt_sha256")!=a["receipt_sha256"] or log.get("at")!=a["at"]):
                creative_error()
            if "quote" in log:
                if not isinstance(log["quote"],str) or not log["quote"].strip() or hashlib.sha256(log["quote"].encode("utf-8")).hexdigest()!=a["owner_quote_sha256"]: creative_error()
                if external and log["quote"] != confirmation: creative_error()
            elif not exact_keys(log,V5_LOG): creative_error()
            out["manual_assignments"][sid]={k:a[k] for k in fields}
            out["assignment_log"].append({k:log[k] for k in V5_LOG})
        else: out["manual_assignments"][sid]=None
        if s["state"] in ("claimed","done","blocked") and a is None: creative_error()
        if s["state"] in ("claimed","done") and (not isinstance(s.get("agent"),str) or s["agent"].strip().lower() not in [x.lower() for x in [a["agent"],*a["agent"].split("/")]]): creative_error()
        if a is not None: step["agent"]=a["agent"]
        for key in ("claimed_at","updated"):
            if key in s:
                if not v5_stamp(s[key]): creative_error()
                step[key]=s[key]
        if "report_sha256" in s:
            if not v5_hex(s["report_sha256"],64): creative_error()
            step["report_sha256"]=s["report_sha256"]
        out["steps"][sid]=step
    if "intake" in run:
        i=run["intake"]
        if (not isinstance(i,dict) or type(i.get("version")) is not int or i["version"]!=(2 if v6 else 1) or type(i.get("topic_confirmed")) is not bool
            or i["topic_confirmed"]!=bool(run["topic"].strip()) or not (i.get("direction_authorized") is True or isinstance(i.get("direction_authorized"),str) and i["direction_authorized"].strip())
            or ("topic_quote" in i and (not isinstance(i["topic_quote"],str) or not i["topic_quote"].strip()))):
            creative_error()
        out["intake"]={"version":i["version"],"topic_confirmed":i["topic_confirmed"],"direction_authorized":True}
        if v6:
            kind=i.get("source_kind")
            creative=run.get("creative",{})
            if not isinstance(creative,dict): creative_error()
            if kind not in ("topic","reference","clip_source") or (kind=="clip_source" and run["format"]!="clip") or (kind=="reference" and (run["format"]=="clip" or creative.get("mode")!="reference")):
                creative_error()
            if run["format"]!="clip" and (kind=="reference")!=(creative.get("mode")=="reference"):
                creative_error()
            out["intake"]["source_kind"]=kind
    if "creative" in run:
        if run["format"] not in ("short","video") or not isinstance(run["creative"],dict): creative_error()
        c=project_creative({k:v for k,v in run["creative"].items() if k!="style_manifest"}); ref=out["steps"].get(ref_id,{})
        if len(c)==1 and ref.get("state") in ("done","skipped"): creative_error()
        if "style_manifest" in run["creative"]:
            if c["mode"]!="reference" or "presets" not in c or "intake" not in out: creative_error()
            c["style_manifest"]=project_style_manifest(run["creative"]["style_manifest"],c["presets"],ref)
        elif "intake" in out and c["mode"]=="reference" and ref.get("state")=="done": creative_error()
        out["creative"]=c
    if v6:
        intake=out["intake"]; reference=out["steps"][ref_id]
        if run["format"]=="clip" and "creative" in out or run["format"]!="clip" and "creative" not in out:
            creative_error()
        if reference["state"]=="done" and (not reference.get("report_sha256") or intake["source_kind"]=="topic" and not intake["topic_confirmed"]):
            creative_error()
        for sid,deps,gate in v6_graph(run["format"]):
            if sid!=ref_id and out["steps"][sid]["state"] in ("claimed","done") and (
                not intake["topic_confirmed"] or any(out["steps"][dep]["state"]!="done" for dep in deps)
                or gate and out["approvals"].get(gate)!="approved"):
                creative_error()
    out["artifacts"]=[]
    for a in run["artifacts"]:
        if not isinstance(a,dict) or not matching(a.get("type"),r"[a-z][a-z0-9_]{0,63}"): creative_error()
        item={"type":a["type"]}
        if "verified" in a:
            if type(a["verified"]) is not bool: creative_error()
            item["verified"]=a["verified"]
        if "duration" in a:
            if a["duration"] is not None and not bounded(a["duration"],0,2**53-1): creative_error()
            item["duration"]=a["duration"]
        out["artifacts"].append(item)
    return out



def project_creative_run(run):
    if run.get("version") in (5,6):
        return project_v5(run)
    has = "creative" in run
    out = dict(run)
    if has:
        value = project_creative(run["creative"])
        if run.get("version") != 4 or run.get("format") not in ("short", "video"):
            creative_error()
        if len(value) == 1 and run.get("steps", {}).get("05-reference", {}).get("state") in ("done", "skipped"):
            creative_error()
        out["creative"] = value
    steps = run.get("steps", {})
    result = dict(steps)
    for sid, step in steps.items():
        if "creative" not in step:
            continue
        value = step["creative"]
        if not has or not isinstance(value, dict) or any(k not in CREATIVE_HANDOFF
                or (CREATIVE_HANDOFF[k] is not None and sid[:2] not in CREATIVE_HANDOFF[k])
                or not isinstance(v, str) or not v.strip() or len(v) > 150 for k, v in value.items()):
            creative_error()
        result[sid] = {**step, "creative": {k: value[k] for k in CREATIVE_HANDOFF if k in value}}
    out["steps"] = result
    return out


def project_run(run, state, registry):
    revision = state.get("revision")
    steps = state.get("steps")
    if (state.get("run") != run or type(revision) is not int
            or not 1 <= revision <= 2**53 - 1 or not isinstance(steps, dict)
            or not 1 <= len(steps) <= 12
            or any(not STEP.fullmatch(k) or not isinstance(v, dict)
                   or not isinstance(v.get("state"), str) or v["state"] not in STATES for k, v in steps.items())):
        raise SnapshotError("Run ID, revision or step state is invalid")
    if not isinstance(state.get("format"), str) or state["format"] not in {"short", "clip", "video"}:
        raise SnapshotError("Run format is invalid")
    if not isinstance(state.get("topic"), str) or len(state["topic"]) > 10000:
        raise SnapshotError("Run topic is missing or invalid")
    if "version" in state and (type(state["version"]) is not int or state["version"] not in {2, 3, 4, 5, 6}):
        raise SnapshotError("Run schema version is unsupported")
    for key in ("approvals", "agent_overrides"):
        if key in state and not isinstance(state[key], dict):
            raise SnapshotError("Run review or assignment metadata is invalid")
    artifacts = registry.get("artifacts")
    if not isinstance(artifacts, list) or len(artifacts) > MAX_FILES or any(not isinstance(a, dict) for a in artifacts):
        raise SnapshotError("Artifact registry is incomplete or exceeds bound")
    for a in artifacts:
        if not isinstance(a.get("type"), str) or not a["type"]:
            raise SnapshotError("Artifact type is missing or invalid")
        if any(k in a and not isinstance(a[k], str) for k in ("file", "location")):
            raise SnapshotError("Artifact path or location is invalid")
        if "verified" in a and type(a["verified"]) is not bool:
            raise SnapshotError("Artifact verification flag is invalid")
        if "duration" in a and a["duration"] is not None and (
                type(a["duration"]) not in (int, float) or a["duration"] < 0):
            raise SnapshotError("Artifact duration is invalid")
    # Same projection consumed by the console, but this object is explicitly a
    # candidate, not a live coordinator observation. No approval inference.
    out = {k: state[k] for k in STATE_FIELDS if k in state}
    if state.get("version") in (5,6):
        out.update({k:state[k] for k in ("manual_assignments","assignment_log","intake") if k in state})
    out["artifacts"] = [{k: a[k] for k in ARTIFACT_FIELDS if k in a} for a in artifacts]
    return project_creative_run(out)


def build(repo, commit):
    if not isinstance(commit, str) or not SHA.fullmatch(commit):
        raise SnapshotError("A full lowercase 40-character commit SHA is required")
    if git(repo, "cat-file", "-t", commit, maximum=32).strip() != b"commit":
        raise SnapshotError("Exact SHA does not identify a commit")
    root = tree(repo, commit, "runs").get("runs")
    if not root or root[:2] != ("040000", "tree"):
        raise SnapshotError("Committed runs directory is missing or not a tree")
    runs, evidence = [], []
    for run, entry in sorted(tree(repo, root[2]).items()):
        if entry[:2] == ("040000", "tree"):
            if not RUN.fullmatch(run) or len(runs) >= MAX_RUNS:
                raise SnapshotError("Run directory name or count is invalid")
            files = tree(repo, entry[2], "state.json", "artifacts.json")
            state = blob_json(repo, files.get("state.json"))
            artifacts = blob_json(repo, files.get("artifacts.json"))
            runs.append(project_run(run, state, artifacts))
            evidence.append({"run": run, "stateBlob": files["state.json"][2],
                             "artifactsBlob": files["artifacts.json"][2]})
        elif entry[0] not in REGULAR or entry[1] != "blob":
            # A symlink/submodule under runs is ambiguous, never evidence of zero.
            raise SnapshotError("Unexpected nonregular entry in committed runs directory")
    out = {"schema": 1, "kind": "offline-immutable-run-candidate", "commit": commit,
           "runsTree": root[2], "currentMainVerified": False,
           "snapshot": {"runs": runs}, "evidence": evidence}
    try:
        encoded = json.dumps(out, sort_keys=True, ensure_ascii=False, separators=(",", ":"),
                             allow_nan=False).encode("utf-8")
    except (ValueError, UnicodeError, RecursionError) as exc:
        raise SnapshotError("Run metadata cannot be safely encoded") from exc
    if len(encoded) > MAX_BUNDLE:
        raise SnapshotError("Immutable run candidate exceeds console safety bound")
    return out, encoded


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo", type=Path, default=Path.cwd())
    p.add_argument("--commit", required=True)
    p.add_argument("--out", type=Path, help="Optional new private file; never overwrites")
    args = p.parse_args(argv)
    try:
        out, encoded = build(args.repo, args.commit)
        if args.out:
            # No symlink following or overwrite. Do not place this in public CI artifacts.
            fd = os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(encoded + b"\n")
        print(f"Verified immutable commit {out['commit']}: {len(out['evidence'])} run(s). Current main not established.")
        return 0
    except (SnapshotError, OSError) as exc:
        # Never include the raw file path or malformed JSON data in CI logs.
        print(f"Snapshot check failed: {exc if isinstance(exc, SnapshotError) else 'cannot write new private output'}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
