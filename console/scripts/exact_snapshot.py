"""Offline, immutable Git-object run projection for Console verification.

Never reads working-tree state, credentials, provider accounts or media. Generic report blobs are verified locally against their committed digests and never exported.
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
STATES = {"pending", "claimed", "done", "blocked"}
STEP = re.compile(r"(?:0[1-9]|1[0-2])-[a-z][a-z0-9-]{0,40}\Z")
MAX_FILE = 500_000
MAX_BUNDLE = 500_000
MAX_RUNS = 50
MAX_FILES = 250
STATE_FIELDS = ("run", "topic", "format", "version", "minutes", "revision", "steps",
                "approvals", "render_backend",  "reference", "reference_url", "creative", "short_review", "route", "format_review", "visual_quality")
ARTIFACT_FIELDS = ("type", "file", "location", "verified", "duration", "short_contract", "format_contract")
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



AGENTS = {"Gemini", "ChatGPT", "Claude", "Muse", "Muse/Subhajit"}
CAPABILITY_RECORD = ("agent","source_head","source_revision","selection_revision","input_digest","capability_digest","receipt_sha256","owner_quote_sha256","iat","exp","at")
MANUAL_RECORD = tuple(k for k in CAPABILITY_RECORD if k != "capability_digest") + ("mode",)
ASSIGNMENT_LOG = ("step","policy","to","source_revision","receipt_sha256","at")

def valid_hex(v, n, nonzero=False):
    return matching(v, rf"[a-f0-9]{{{n}}}") and (not nonzero or v != "0"*n)

def valid_int(v, minimum=0):
    return type(v) is int and minimum <= v <= 2**53-1

def valid_stamp(v):
    if not isinstance(v, str) or len(v)>40 or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)", v):
        return False
    try:
        from datetime import datetime
        datetime.fromisoformat(v.replace("Z", "+00:00"))
        return True
    except ValueError:
        return False

def public_digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",",":"), ensure_ascii=False, allow_nan=False).encode("utf-8")).hexdigest()

def project_style_manifest(value, presets, step):
    if (not exact_keys(value, ("version","revision","catalog_sha256","records","reference_report_sha256","digest"))
        or type(value["version"]) is not int or value["version"] != 1 or not valid_hex(value["revision"],40,True)
        or not all(valid_hex(value[k],64,True) for k in ("catalog_sha256","reference_report_sha256","digest"))
        or step.get("state")!="done" or step.get("report_sha256")!=value["reference_report_sha256"]
        or not exact_keys(value["records"],("style","motion"))):
        creative_error()
    records={}
    for kind in ("style","motion"):
        r=value["records"][kind]; sid=presets[kind]; path="codevideo/"+("styles" if kind=="style" else "motion")+"/learned/"+sid+".json"
        if (not exact_keys(r,("id","path","sha256")) or r["id"]!=sid or r["path"]!=path
            or not valid_hex(r["sha256"],64,True) or sid!=kind+"-"+r["sha256"][:16]):
            creative_error()
        records[kind]={"id":sid,"path":path,"sha256":r["sha256"]}
    core={"version":1,"revision":value["revision"],"catalog_sha256":value["catalog_sha256"],"records":records,"reference_report_sha256":value["reference_report_sha256"]}
    if public_digest(core)!=value["digest"]:
        creative_error()
    return {**core,"digest":value["digest"]}

# Exact ordered graph mirrors creative-projection.js.
SHORT_ORDER=("01-reference","02-voiceover","03-production","04-upload")
SHORT_AGENTS=dict(zip(SHORT_ORDER,("ChatGPT","Gemini","ChatGPT","Claude")))

VIDEO_TOPIC=("01-research","02-storyboard","03-voiceover","04-assembly","05-render","06-upload")
VIDEO_AGENTS=dict(zip(VIDEO_TOPIC,("Gemini","ChatGPT","Gemini","ChatGPT","ChatGPT","Claude")))
CLIP_V9=("01-autoclip","02-upload")
CLIP_AGENTS=dict(zip(CLIP_V9,("Muse","Claude")))
def fixed_agent(version,sid,route=None):
    return (SHORT_AGENTS if version==7 or version==8 and route=="reference" else VIDEO_AGENTS if version==8 and route=="topic" else CLIP_AGENTS if version==9 else {}).get(sid)

def supported_workflow(run):
    return run.get("version")==7 and run.get("format")=="short" and run.get("route") is None or run.get("version")==8 and run.get("format")=="video" and run.get("route") in ("topic","reference") or run.get("version")==9 and run.get("format")=="clip" and run.get("route") is None

def workflow_graph(fmt, version, route=None):
    if version==8 and fmt=="video" and route=="topic":
        return [(sid,(VIDEO_TOPIC[i-1],) if i else (), (None,"topic","storyline",None,"render","final")[i]) for i,sid in enumerate(VIDEO_TOPIC)]
    if version==9 and fmt=="clip":
        return [(sid,(CLIP_V9[i-1],) if i else (), (None,"final")[i]) for i,sid in enumerate(CLIP_V9)]
    if version==7 and fmt=="short" or version==8 and fmt=="video" and route=="reference":
        return [(sid,(SHORT_ORDER[i-1],) if i else (), (None,"storyline","render","final")[i]) for i,sid in enumerate(SHORT_ORDER)]
    return []

def nz(v): return valid_hex(v,64) and v!="0"*64

def short_artifact(a):
    c=a.get("short_contract"); keys=["schema","draft_sha256","script_sha256","audio_sha256","alignment_sha256","actual_duration_seconds","codec","sample_rate_hz","channels","word_count","beat_count","decoded_rms_dbfs","decoded_peak_dbfs","clipping_samples","silence_seconds","leading_silence_seconds","trailing_silence_seconds","alignment_status","listening_review","timing_status"]
    if not isinstance(c,dict) or c.get("schema")!=1 or not all(nz(c.get(k)) for k in keys[1:5]) or not bounded(c.get("actual_duration_seconds"),30,45) or not matching(c.get("codec"),r"[a-zA-Z0-9_+-]{1,64}") or not all(valid_int(c.get(k),1) for k in ("sample_rate_hz","channels","word_count","beat_count")) or not all(bounded(c.get(k),-120,0) for k in ("decoded_rms_dbfs","decoded_peak_dbfs")) or c.get("clipping_samples")!=0 or not bounded(c.get("silence_seconds"),0,c["actual_duration_seconds"]) or not bounded(c.get("leading_silence_seconds"),0,.5) or not bounded(c.get("trailing_silence_seconds"),0,.75) or c.get("alignment_status")!="audio-derived" or c.get("listening_review")!="attested" or c.get("timing_status")!="measured": creative_error()
    if a["type"]=="final_video":
        if not nz(c.get("video_sha256")) or c.get("width")!=1080 or c.get("height")!=1920 or not bounded(c.get("actual_video_duration_seconds"),30,45) or abs(c["actual_video_duration_seconds"]-c["actual_duration_seconds"])>.25: creative_error()
        if not all(matching(c.get(k),r"[a-zA-Z0-9_+-]{1,64}") for k in ("video_codec","video_audio_codec")) or c.get("technical_timing_status")!="measured" or c.get("visual_playback_review")!="required": creative_error()
        keys += ["video_sha256","width","height","actual_video_duration_seconds","video_codec","video_audio_codec","technical_timing_status","visual_playback_review"]
    elif a["type"] not in ("narration","timestamps"): creative_error()
    if not exact_keys(c,keys): creative_error()
    return {k:c[k] for k in keys}

MEDIA_FIELDS=("video_sha256","width","height","frame_rate","actual_video_duration_seconds","video_codec","video_audio_codec","technical_timing_status")
TAKES_FIELDS=("schema","draft_sha256","script_sha256","takes_manifest_sha256","take_count","chapter_count","actual_total_duration_seconds")
LONG_VOICE_FIELDS=(*TAKES_FIELDS,"audio_sha256","actual_duration_seconds","sample_rate_hz","channels","codec","decoded_peak_dbfs","decoded_rms_dbfs","leading_silence_seconds","trailing_silence_seconds","silence_seconds","alignment_sha256","word_count","beat_count","alignment_status","audio_review","timing_status")
SOURCE_FIELDS=("schema","source_receipt_sha256","source_sha256","source_duration_seconds","source_start_seconds","source_end_seconds","skill_sha256","rights_status")
def seconds(x,maximum=1500): return bounded(x,.001,maximum)
def codec(x): return matching(x,r"[a-zA-Z0-9_+-]{1,64}")
def media_proof(c,w,h,minimum,maximum):
    if not nz(c.get("video_sha256")) or c.get("width")!=w or c.get("height")!=h or not bounded(c.get("actual_video_duration_seconds"),minimum,maximum) or not codec(c.get("video_codec")) or not codec(c.get("video_audio_codec")) or c.get("technical_timing_status")!="measured" or not matching(c.get("frame_rate"),r"\d{1,10}(?:/\d{1,10})?"): creative_error()
    parts=list(map(int,c["frame_rate"].split("/")));a,b=parts[0],parts[1] if len(parts)==2 else 1
    if b<=0 or not 0<a/b<=120: creative_error()
def source_proof(c):
    fields=(*SOURCE_FIELDS,"source_url_sha256") if isinstance(c,dict) and "source_url_sha256" in c else SOURCE_FIELDS
    if not exact_keys(c,fields) or "source_url_sha256" in c and not nz(c["source_url_sha256"]) or c["schema"]!=1 or not all(nz(c[k]) for k in ("source_receipt_sha256","source_sha256","skill_sha256")) or not seconds(c["source_duration_seconds"],86400) or not bounded(c["source_start_seconds"],0,c["source_duration_seconds"]) or not bounded(c["source_end_seconds"],c["source_start_seconds"],c["source_duration_seconds"]) or c["source_end_seconds"]-c["source_start_seconds"]<30 or c["rights_status"]!="attested": creative_error()
    return {k:c[k] for k in fields}
def format_artifact(a,version):
    c=a.get("format_contract")
    if not isinstance(c,dict) or c.get("schema")!=1: creative_error()
    if version==9:
        src_keys=(*SOURCE_FIELDS,"source_url_sha256") if "source_url_sha256" in c else SOURCE_FIELDS
        fields=(*src_keys,*MEDIA_FIELDS,"qa_sha256","visual_playback_review")
        if a["type"]!="final_video" or not exact_keys(c,fields) or not nz(c["qa_sha256"]) or c["visual_playback_review"]!="attested": creative_error()
        source_proof({k:c[k] for k in src_keys});media_proof(c,1080,1920,30,50)
        if c["source_sha256"]==c["video_sha256"]: creative_error()
        return {k:c[k] for k in fields}
    if a["type"]=="narration_takes": fields=TAKES_FIELDS
    elif a["type"] in ("narration","timestamps"): fields=LONG_VOICE_FIELDS
    elif a["type"]=="final_video": fields=(*LONG_VOICE_FIELDS,*MEDIA_FIELDS,"captions_sha256","chapter_times_sha256","qa_sha256","visual_playback_review")
    else: creative_error()
    if not (exact_keys(c,fields) or exact_keys(c,(*fields,"take_sha256s")) and isinstance(c["take_sha256s"],list) and len(c["take_sha256s"])==c["take_count"] and all(nz(x) for x in c["take_sha256s"])) or not all(nz(c.get(k)) for k in ("draft_sha256","script_sha256","takes_manifest_sha256")) or not valid_int(c.get("take_count"),1) or c["take_count"]>5000 or not valid_int(c.get("chapter_count"),1) or c["chapter_count"]>c["take_count"] or not seconds(c.get("actual_total_duration_seconds")): creative_error()
    if a["type"]!="narration_takes" and (not all(nz(c.get(k)) for k in ("audio_sha256","alignment_sha256")) or not seconds(c.get("actual_duration_seconds")) or not valid_int(c.get("sample_rate_hz"),1) or not valid_int(c.get("channels"),1) or not codec(c.get("codec")) or not bounded(c.get("decoded_peak_dbfs"),-120,0) or not bounded(c.get("decoded_rms_dbfs"),-120,0) or not all(bounded(c.get(k),0,c["actual_duration_seconds"]) for k in ("leading_silence_seconds","trailing_silence_seconds","silence_seconds")) or not valid_int(c.get("word_count"),1) or not valid_int(c.get("beat_count"),1) or c.get("alignment_status")!="audio-derived" or c.get("audio_review")!="attested" or c.get("timing_status")!="measured"): creative_error()
    if a["type"]=="final_video":
        media_proof(c,1920,1080,.001,1500)
        if not all(nz(c[k]) for k in ("captions_sha256","chapter_times_sha256","qa_sha256")) or c["visual_playback_review"]!="attested" or c["actual_video_duration_seconds"]+.25<c["actual_duration_seconds"]: creative_error()
    return {k:c[k] for k in fields}

def review_short(run,out):
    q=run.get("short_review")
    if not isinstance(q,dict) or set(q)-{"reference","draft","voice","qa"}: creative_error()
    review={}
    if "reference" in q:
        r=q["reference"]
        if not exact_keys(r,("report_sha256","analysis_sha256")) or not nz(r["report_sha256"]) or not (nz(r["analysis_sha256"]) if out["intake"]["source_kind"]=="reference" else r["analysis_sha256"] is None): creative_error()
        review["reference"]={**r}
    if "draft" in q:
        d=q["draft"]; files=["script.md","voice-direction.md","beat-sheet.json","gemini-prompt.md"]
        if (not exact_keys(d,("schema","draft_sha256","files","language","word_count","target_duration_seconds","estimated_duration_seconds","beat_count","timing_status")) or d["schema"]!=1 or not nz(d["draft_sha256"]) or not exact_keys(d["files"],files) or not all(nz(d["files"][k]) for k in files) or not isinstance(d["language"],str) or not d["language"].strip() or len(d["language"])>64 or not valid_int(d["word_count"],1) or not valid_int(d["beat_count"],1) or not bounded(d["target_duration_seconds"],30,45) or not bounded(d["estimated_duration_seconds"],30,45) or d["timing_status"]!="estimated"): creative_error()
        review["draft"]={**d,"files":{k:d["files"][k] for k in files}}
    if "voice" in q:
        v=q["voice"]
        if not exact_keys(v,("audio_sha256","alignment_sha256","report_sha256","reviewer","revision","at")) or not all(nz(v[k]) for k in ("audio_sha256","alignment_sha256","report_sha256")) or v["reviewer"] not in ("ChatGPT","Gemini","Claude","Muse") or v["reviewer"]!=out["steps"]["03-production"].get("agent") or v["reviewer"]==out["steps"]["02-voiceover"].get("agent") or not valid_int(v["revision"],1) or v["revision"]>=run["revision"] or not valid_stamp(v["at"]): creative_error()
        review["voice"]={**v}
    if "qa" in q:
        a=q["qa"]; fields=["report_sha256","scope_sha256","quote_sha256","reviewer","at","revision"]
        if not exact_keys(a,fields) or not nz(a["report_sha256"]) or not nz(a["scope_sha256"]) or not nz(a["quote_sha256"]) or a["reviewer"] not in ("Owner","Claude") or a["reviewer"]==out["steps"]["03-production"].get("agent") or not valid_stamp(a["at"]) or not valid_int(a["revision"],1) or a["revision"]>=run["revision"]: creative_error()
        review["qa"]={k:a[k] for k in fields}
    if out["steps"]["01-reference"]["state"]=="done" and review.get("reference",{}).get("report_sha256")!=out["steps"]["01-reference"].get("report_sha256"): creative_error()
    started=lambda sid: out["steps"][sid]["state"] in ("claimed","done")
    if started("02-voiceover") and not ("reference" in review and "draft" in review): creative_error()
    verified=lambda kind: [a for a in out["artifacts"] if a["type"]==kind and a.get("verified") is True]
    voice,video,times=map(verified,("narration","final_video","timestamps"))
    if (out["steps"]["02-voiceover"]["state"]=="done" or started("03-production")) and (len(voice)!=1 or "short_contract" not in voice[0]): creative_error()
    if out["steps"]["03-production"]["state"]=="done" or started("04-upload"):
        if not ("qa" in review and "voice" in review and len(video)==len(times)==len(verified("thumbnail"))==len(voice)==1 and all("short_contract" in a for a in [*video,*times,*voice]) and review["voice"]["audio_sha256"]==voice[0]["short_contract"]["audio_sha256"] and review["voice"]["alignment_sha256"]==voice[0]["short_contract"]["alignment_sha256"] and all(a["short_contract"]["audio_sha256"]==voice[0]["short_contract"]["audio_sha256"] and a["short_contract"]["alignment_sha256"]==voice[0]["short_contract"]["alignment_sha256"] for a in [*video,*times])): creative_error()
    for a in out["artifacts"]:
        c=a.get("short_contract")
        if c and ("draft" not in review or c["draft_sha256"]!=review["draft"]["draft_sha256"] or c["script_sha256"]!=review["draft"]["files"]["script.md"]): creative_error()
    return review

def review_format(run,out):
    q=run.get("format_review");allowed={"source","qa"} if run["version"]==9 else {"research" if run["route"]=="topic" else "reference","draft","voice","qa"}
    if not isinstance(q,dict) or set(q)-allowed: creative_error()
    review={};first=workflow_graph(run["format"],run["version"],run.get("route"))[0][0]
    started=lambda k: out["steps"].get(k,{}).get("state") in ("claimed","done")
    done=lambda k: out["steps"].get(k,{}).get("state")=="done"
    verified=lambda kind: [a for a in out["artifacts"] if a["type"]==kind and a.get("verified") is True]
    if "source" in q:
        review["source"]=source_proof(q["source"])
        if out["intake"]["source_kind"]=="clip_source" and (not review["source"].get("source_url_sha256") or isinstance(run.get("reference"),str) and hashlib.sha256(run["reference"].encode()).hexdigest()!=review["source"]["source_url_sha256"]): creative_error()
    for k in ("research","reference"):
        if k in q:
            r=q[k]
            if not exact_keys(r,("report_sha256","analysis_sha256")) or not nz(r["report_sha256"]) or not nz(r["analysis_sha256"]): creative_error()
            review[k]={**r}
    if "draft" in q:
        d=q["draft"];files=("script.md","chapters.json","voice-direction.md","beat-sheet.json","gemini-prompt.md")
        if not exact_keys(d,("schema","draft_sha256","files","language","word_count","chapter_count","beat_count","target_duration_seconds","estimated_duration_seconds","timing_status")) or d["schema"]!=1 or not nz(d["draft_sha256"]) or not exact_keys(d["files"],files) or not all(nz(d["files"][k]) for k in files) or not isinstance(d["language"],str) or not d["language"].strip() or len(d["language"])>64 or not all(valid_int(d[k],1) for k in ("word_count","chapter_count","beat_count")) or not seconds(d["target_duration_seconds"]) or not seconds(d["estimated_duration_seconds"]) or d["timing_status"]!="estimated": creative_error()
        review["draft"]={**d,"files":{k:d["files"][k] for k in files}}
    if "voice" in q:
        a=q["voice"];fields=("audio_sha256","alignment_sha256","takes_manifest_sha256","draft_sha256","proof_sha256","reviewer","revision","at")
        if not exact_keys(a,fields) or not all(nz(a[k]) for k in fields[:5]) or a["reviewer"] not in ("ChatGPT","Gemini","Claude","Muse") or a["reviewer"]!=out["steps"]["04-assembly" if run.get("route")=="topic" else "03-production"].get("agent") or a["reviewer"]==out["steps"]["03-voiceover" if run.get("route")=="topic" else "02-voiceover"].get("agent") or not valid_int(a["revision"],1) or a["revision"]>=run["revision"] or not valid_stamp(a["at"]): creative_error()
        review["voice"]={k:a[k] for k in fields}
    if "qa" in q:
        a=q["qa"];fields=("report_sha256","private_review_sha256","scope_sha256","quote_sha256","reviewer","revision","at")
        if not exact_keys(a,fields) or not all(nz(a[k]) for k in fields[:4]) or a["reviewer"] not in ("Owner","Claude") or a["reviewer"]==out["steps"]["01-autoclip" if run["version"]==9 else "05-render" if run.get("route")=="topic" else "03-production"].get("agent") or not valid_int(a["revision"],1) or a["revision"]>=run["revision"] or not valid_stamp(a["at"]): creative_error()
        review["qa"]={k:a[k] for k in fields}
    if run["version"]==9:
        if (done(first) or started("02-upload")) and ("source" not in review or out["approvals"].get("topic")!="approved" or not out["intake"]["topic_confirmed"]): creative_error()
        if done(first) or started("02-upload"):
            v=verified("final_video")
            if len(v)!=1 or "format_contract" not in v[0] or "qa" not in review or any(v[0]["format_contract"].get(k)!=review.get("source",{}).get(k) for k in (*SOURCE_FIELDS,"source_url_sha256")): creative_error()
        return review
    branch=run["route"]=="topic";head="research" if branch else "reference";vstep="03-voiceover" if branch else "02-voiceover";assembly="04-assembly" if branch else "03-production";render="05-render" if branch else "03-production";upload="06-upload" if branch else "04-upload"
    if done(first) and review.get(head,{}).get("report_sha256")!=out["steps"][first].get("report_sha256"): creative_error()
    if any(started(sid) for sid,_,_ in workflow_graph(run["format"],run["version"],run.get("route"))[1:]) and out["approvals"].get("topic")!="approved": creative_error()
    if done("02-storyboard" if branch else "01-reference") and ("draft" not in review or out["approvals"].get("topic")!="approved" or out["approvals"].get("storyline")!="approved"): creative_error()
    if started(vstep) and out["approvals"].get("storyline")!="approved": creative_error()
    if started(vstep) and not (head in review and "draft" in review): creative_error()
    takes,voice,times,video=map(verified,("narration_takes","narration","timestamps","final_video"))
    if (done(vstep) or started(assembly)) and (len(takes)!=1 or "format_contract" not in takes[0]): creative_error()
    for a in out["artifacts"]:
        c=a.get("format_contract")
        if c and ("draft" not in review or c["draft_sha256"]!=review["draft"]["draft_sha256"] or c["script_sha256"]!=review["draft"]["files"]["script.md"] or len(takes)==1 and c["takes_manifest_sha256"]!=takes[0].get("format_contract",{}).get("takes_manifest_sha256")): creative_error()
    if done(assembly) or branch and started(render) or started(upload):
        if not ("voice" in review and len(voice)==len(times)==1 and "format_contract" in voice[0] and "format_contract" in times[0] and all(review["voice"][k]==voice[0]["format_contract"][k]==times[0]["format_contract"][k] for k in ("audio_sha256","alignment_sha256","takes_manifest_sha256","draft_sha256"))): creative_error()
    if done(render) or started(upload):
        if not ("qa" in review and len(video)==len(verified("thumbnail"))==1 and "format_contract" in video[0] and len(voice)==1 and all(video[0]["format_contract"][k]==voice[0].get("format_contract",{}).get(k) for k in ("audio_sha256","alignment_sha256","takes_manifest_sha256","draft_sha256"))): creative_error()
    return review

# Display-only receipt projection. Never proves private bytes or authorizes upload.
FINAL_REVIEW_KEYS=("schema","creation_instance","reviewed_head","reviewed_revision","claim_epoch","media_sha256","media_size","qa_scope_sha256","approval_scope_sha256","evidence_sha256","metadata_sha256","metadata_package_sha256","report_sha256","upstream_reports_sha256","reviewer","at","verdict")
def publication_projection(state, registry):
    graph=workflow_graph(state.get("format"),state.get("version"),state.get("route"))
    if not graph: creative_error()
    last=graph[-1][0]; render=graph[-2][0]; v=state.get("steps",{}).get(last)
    if not isinstance(v,dict): creative_error()
    mode=state.get("publication"); review=mode=={"mode":"review"}
    if isinstance(mode,dict) and mode.get("mode")=="review" and not review: creative_error()
    if not review:
        return {"final_review":"pending"} if valid_hex(state.get("creation_instance"),32) and v.get("state") in ("pending","blocked") and "claimed_at" not in v else {}
    out={"publication":{"mode":"review"},"final_review":"unverified"}
    if v.get("state")!="done":
        if "final_review" not in state: out["final_review"]="pending"
        return out
    q=state.get("final_review"); ci=state.get("creation_instance"); rows=registry.get("artifacts"); logs=state.get("approval_log"); packages=registry.get("handoff_packages")
    assignments=state.get("manual_assignments",{}); a=assignments.get(last) if isinstance(assignments,dict) else None; r=assignments.get(render) if isinstance(assignments,dict) else None
    if (not valid_hex(ci,32) or not exact_keys(q,FINAL_REVIEW_KEYS) or type(q["schema"]) is not int or q["schema"]!=1 or q["verdict"]!="verified" or q["creation_instance"]!=ci
        or not valid_hex(q["reviewed_head"],40,nonzero=True) or not valid_int(q["reviewed_revision"],1) or q["reviewed_revision"]+1!=state.get("revision")
        or not all(valid_hex(q[k],64,nonzero=True) for k in FINAL_REVIEW_KEYS if k.endswith("_sha256")) or not valid_int(q["media_size"],1)
        or not valid_stamp(q["claim_epoch"]) or not valid_stamp(q["at"]) or q["claim_epoch"]!=v.get("claimed_at") or q["at"]!=v.get("updated") or q["report_sha256"]!=v.get("report_sha256")
        or not isinstance(a,dict) or q["reviewer"]!=a.get("agent") or isinstance(r,dict) and q["reviewer"]==r.get("agent") or q["reviewer"] not in ("Gemini","ChatGPT","Claude","Muse")
        or state.get("approvals",{}).get("final")!="approved"):
        return out
    if not isinstance(rows,list) or len(rows)>250 or not isinstance(logs,list) or len(logs)>1000 or not isinstance(packages,list) or len(packages)>128: return out
    media=[x for x in rows if isinstance(x,dict) and x.get("type")=="final_video" and x.get("verified") is True]
    qa=state.get("short_review" if state["format"]=="short" else "format_review",{}).get("qa",{})
    approval=next((x for x in reversed(logs) if isinstance(x,dict) and x.get("gate")=="final"),{})
    reports={sid:state["steps"].get(sid,{}).get("report_sha256") for sid,_,_ in graph[:-1]}
    if (len(media)!=1 or media[0].get("sha256")!=q["media_sha256"] or type(media[0].get("size")) is not int or media[0]["size"]!=q["media_size"]
        or media[0].get("short_contract" if state["format"]=="short" else "format_contract",{}).get("video_sha256")!=q["media_sha256"]
        or not isinstance(qa,dict) or qa.get("scope_sha256")!=q["qa_scope_sha256"] or approval.get("scope_sha256")!=q["approval_scope_sha256"]
        or not all(state["steps"].get(sid,{}).get("state")=="done" and valid_hex(h,64,nonzero=True) for sid,h in reports.items())
        or hashlib.sha256(json.dumps(reports,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()!=q["upstream_reports_sha256"]): return out
    fields=("pipeline","run","creation_instance","step","sha256","md5","size","files","claimed_at","receipt_version")
    receipt=[x for x in packages if exact_keys(x,fields) and type(x["receipt_version"]) is int and x["receipt_version"]==2 and x["pipeline"]=="video" and x["run"]==state.get("run")
             and x["creation_instance"]==ci and x["step"]==last and x["sha256"]==q["metadata_package_sha256"] and valid_hex(x["md5"],32,nonzero=True) and valid_int(x["size"],4) and x["size"]<=1048576
             and x["claimed_at"]==q["claim_epoch"] and x["files"]=={"upload-metadata.json":q["metadata_sha256"]}]
    if len(receipt)==1: out["final_review"]="verified"
    return out

def project_current(run):
    steps=run.get("steps"); assignments=run.get("manual_assignments"); logs=run.get("assignment_log",[])
    if (not isinstance(steps,dict) or not 1<=len(steps)<=12 or not exact_keys(assignments,steps)
        or not valid_int(run.get("revision"),1) or run.get("format") not in ("short","video","clip")
        or not matching(run.get("run"),r"[A-Za-z0-9][A-Za-z0-9._-]{0,119}")
        or not isinstance(run.get("topic"),str) or len(run["topic"])>10000
        or not isinstance(run.get("approvals"),dict) or not isinstance(run.get("artifacts"),list) or len(run["artifacts"])>250
        or not isinstance(logs,list) or len(logs)>1000 or not all(isinstance(x,dict) for x in logs)):
        creative_error()
    graph=workflow_graph(run["format"],run.get("version"),run.get("route"))
    ref_id=graph[0][0] if graph else "01-reference"
    expected={sid for sid,_,_ in graph}
    if not supported_workflow(run) or set(steps)!=expected or any(not isinstance(row,dict) for row in steps.values()) or "intake" not in run:
        creative_error()
    out={k:run[k] for k in ("run","topic","format","version")}
    if run["version"]==8: out["route"]=run["route"]
    if "minutes" in run:
        if run["minutes"] is not None and not bounded(run["minutes"],0,25 if run["version"]==8 else 20): creative_error()
        out["minutes"]=run["minutes"]
    out.update(revision=run["revision"],steps={},approvals={},manual_assignments={},assignment_log=[])
    if "visual_quality" in run:out["visual_quality"]=project_visual_quality(run["visual_quality"],run["format"])
    if "publication" in run:
        if run["publication"]!={"mode":"review"} or "final_review" not in run: creative_error()
        out["publication"]={"mode":"review"}
    if "final_review" in run:
        status=run["final_review"]; v=steps[graph[-1][0]]
        if (status not in ("pending","verified","unverified") or status=="verified" and ("publication" not in out or v.get("state")!="done" or run["approvals"].get("final")!="approved")
            or status=="unverified" and "publication" not in out or status=="pending" and v.get("state")=="done" or "publication" not in out and (status!="pending" or v.get("state") not in ("pending","blocked") or "claimed_at" in v)):
            creative_error()
        out["final_review"]=status
    if "draft_handoff" in run:
        v=run["draft_handoff"]
        producer="02-storyboard" if run["format"]=="video" and run.get("route")=="topic" else "01-reference"
        if v not in ("registered","missing","not_required") or run["format"]=="clip" and v!="not_required" or v=="registered" and steps.get(producer,{}).get("state") not in ("claimed","blocked","done"): creative_error()
        out["draft_handoff"]=v
    for k,v in run["approvals"].items():
        if k not in ("topic","storyline","render","final") or v not in ("pending","approved"): creative_error()
        out["approvals"][k]=v
    if run["version"]==9 and ("render_backend" in run or not exact_keys(run["approvals"],("topic","final"))): creative_error()
    if run["version"]==8 and not exact_keys(run["approvals"],("topic","storyline","render","final")): creative_error()
    if run["approvals"].get("render")=="approved" and run.get("render_backend")!="internal": creative_error()
    if "render_backend" in run:
        if run["render_backend"] != "internal": creative_error()
        out["render_backend"]=run["render_backend"]
    for sid,s in steps.items():
        if not STEP.fullmatch(sid) or not isinstance(s,dict) or not isinstance(s.get("state"),str) or s["state"] not in STATES: creative_error()
        a=assignments[sid]; step={"state":s["state"]}
        if a is not None:
            external = isinstance(a,dict) and a.get("mode") == "manual_external"
            fields = MANUAL_RECORD if external else CAPABILITY_RECORD
            digests = ("input_digest","receipt_sha256","owner_quote_sha256") + (() if external else ("capability_digest",))
            if (not exact_keys(a,fields) or not isinstance(a["agent"],str) or a["agent"] not in AGENTS or run["version"]>=7 and not external and fixed_agent(run["version"],sid,run.get("route"))!=a["agent"] or external and a["agent"] not in ("ChatGPT","Gemini","Claude","Muse") or not valid_hex(a["source_head"],40)
                or not all(valid_hex(a[k],64) for k in digests)
                or not valid_int(a["source_revision"],1) or a["source_revision"]>run["revision"] or not valid_int(a["selection_revision"],1)
                or not valid_int(a["iat"]) or not valid_int(a["exp"]) or not 0<a["exp"]-a["iat"]<=300 or not valid_stamp(a["at"])):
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
            elif not exact_keys(log,ASSIGNMENT_LOG): creative_error()
            out["manual_assignments"][sid]={k:a[k] for k in fields}
            out["assignment_log"].append({k:log[k] for k in ASSIGNMENT_LOG})
        else: out["manual_assignments"][sid]=None
        if s["state"] in ("claimed","done","blocked") and a is None: creative_error()
        if s["state"] in ("claimed","done") and (not isinstance(s.get("agent"),str) or {"muse/subhajit":"muse","subhajit":"muse"}.get(s["agent"].strip().lower(),s["agent"].strip().lower()) != ("muse" if a["agent"]=="Muse/Subhajit" else a["agent"].lower())): creative_error()
        if a is not None: step["agent"]=a["agent"]
        for key in ("claimed_at","updated"):
            if key in s:
                if not valid_stamp(s[key]): creative_error()
                step[key]=s[key]
        if "report_sha256" in s:
            if not valid_hex(s["report_sha256"],64): creative_error()
            step["report_sha256"]=s["report_sha256"]
        out["steps"][sid]=step
    i=run["intake"]
    if (not isinstance(i,dict) or type(i.get("version")) is not int or i["version"]!=2 or type(i.get("topic_confirmed")) is not bool
        or i["topic_confirmed"]!=bool(run["topic"].strip()) or not (i.get("direction_authorized") is True or isinstance(i.get("direction_authorized"),str) and i["direction_authorized"].strip())
        or ("topic_quote" in i and (not isinstance(i["topic_quote"],str) or not i["topic_quote"].strip()))):
        creative_error()
    kind=i.get("source_kind")
    if run["version"]==8 and kind!=run["route"] or run["version"]==9 and kind not in ("clip_source","topic"): creative_error()
    creative=run.get("creative",{})
    if not isinstance(creative,dict): creative_error()
    if kind not in ("topic","reference","clip_source") or (kind=="clip_source" and run["format"]!="clip") or (kind=="reference" and (run["format"]=="clip" or creative.get("mode")!="reference")):
        creative_error()
    if run["format"]!="clip" and (kind=="reference")!=(creative.get("mode")=="reference"):
        creative_error()
    out["intake"]={"version":i["version"],"topic_confirmed":i["topic_confirmed"],"direction_authorized":True,"source_kind":kind}
    if "creative" in run:
        if run["format"] not in ("short","video") or not isinstance(run["creative"],dict): creative_error()
        c=project_creative({k:v for k,v in run["creative"].items() if k!="style_manifest"}); ref=out["steps"].get(ref_id,{})
        if len(c)==1 and ref.get("state") in ("done",): creative_error()
        if "style_manifest" in run["creative"]:
            if c["mode"]!="reference" or "presets" not in c or "intake" not in out: creative_error()
            c["style_manifest"]=project_style_manifest(run["creative"]["style_manifest"],c["presets"],ref)
        elif "intake" in out and c["mode"]=="reference" and ref.get("state")=="done": creative_error()
        out["creative"]=c
    intake=out["intake"]; reference=out["steps"][ref_id]
    if run["format"]=="clip" and "creative" in out or run["format"]!="clip" and "creative" not in out:
        creative_error()
    if reference["state"]=="done" and (not reference.get("report_sha256") or intake["source_kind"]=="topic" and not intake["topic_confirmed"]):
        creative_error()
    for sid,deps,gate in graph:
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
        if run["version"]==7 and "short_contract" in a: item["short_contract"]=short_artifact(a)
        if run["version"]>=8 and "format_contract" in a: item["format_contract"]=format_artifact(a,run["version"])
        out["artifacts"].append(item)
    if run["version"]==7: out["short_review"]=review_short(run,out)
    if run["version"]>=8: out["format_review"]=review_format(run,out)
    return out



def project_visual_quality(value, fmt):
    if exact_keys(value,("mode","level")) and value["mode"]=="effort" and value["level"] in ("low","medium","high"):
        return {"mode":"effort","level":value["level"]}
    if (fmt in ("short","video") and exact_keys(value,("mode","style_id","style_sha256","controls")) and
            value["mode"]=="saved_style" and valid_hex(value["style_id"],32,nonzero=True) and valid_hex(value["style_sha256"],64,nonzero=True)):
        controls=project_creative(value["controls"])
        if controls["mode"]=="default":
            return {"mode":"saved_style","style_id":value["style_id"],"style_sha256":value["style_sha256"],"controls":controls}
    creative_error()


def project_creative_run(run):
    if not supported_workflow(run):
        creative_error()
    return project_current(run)


def draft_handoff_projection(state, registry):
    # A bounded scalar derived from exact canonical registration metadata,
    # never evidence of physical Drive availability or a download.
    if state.get("format")=="clip" or "creation_instance" not in state: return "not_required"
    ci=state.get("creation_instance")
    producer="02-storyboard" if state.get("format")=="video" and state.get("route")=="topic" else "01-reference"
    steps=state.get("steps",{})
    review=state.get("short_review" if state.get("format")=="short" else "format_review",{})
    draft=review.get("draft",{}) if isinstance(review,dict) else {}
    required=draft.get("files") if isinstance(draft,dict) else None
    rows=registry.get("handoff_packages",[])
    hex_value=lambda v,n: isinstance(v,str) and bool(re.fullmatch(r"[a-f0-9]{"+str(n)+r"}",v))
    def name(v):
        return isinstance(v,str) and 0<len(v)<=160 and all(
            re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}",part) and ".." not in part and not part.endswith(".")
            and part.lower()!="auth.subhajitkey" and not re.fullmatch(r"(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?",part,re.I)
            and not re.search(r"(?:auth[._-]?(?:key|token)|secret|credential|password|\.key$|\.pem$|\.env$)",part,re.I) for part in v.split("/"))
    if not hex_value(ci,32) or steps.get(producer,{}).get("state") not in ("claimed","blocked","done") or not isinstance(required,dict) or not required or not all(hex_value(v,64) for v in required.values()) or not isinstance(rows,list) or len(rows)>128:return "missing"
    legacy={"pipeline","run","creation_instance","step","sha256","md5","size","files"}
    observed=set();by_digest={};matches=False
    for row in rows:
        if (not isinstance(row,dict) or set(row) not in (legacy,legacy|{"claimed_at","receipt_version"}) or row.get("pipeline")!="video"
            or row.get("run")!=state["run"] or row.get("creation_instance")!=ci or not isinstance(row.get("step"),str) or row["step"] not in steps
            or not hex_value(row.get("sha256"),64) or not hex_value(row.get("md5"),32) or type(row.get("size")) is not int or not 4<=row["size"]<=1048576
            or not isinstance(row.get("files"),dict) or not 0<len(row["files"])<=128 or any(not name(k) or not hex_value(v,64) for k,v in row["files"].items())):return "missing"
        if "claimed_at" in row and (type(row["receipt_version"]) is not int or row["receipt_version"]!=2 or not isinstance(row["claimed_at"],str) or not row["claimed_at"] or row["claimed_at"]!=steps[row["step"]].get("claimed_at")):return "missing"
        names={k.casefold() for k in row["files"]}
        if len(names)!=len(row["files"]) or any("/".join(k.split("/")[:i]) in names for k in names for i in range(1,len(k.split("/")))):return "missing"
        key=(row["step"],row["sha256"]);content=(row["md5"],row["size"],row["files"])
        if key in observed or by_digest.setdefault(row["sha256"],content)!=content:return "missing"
        observed.add(key)
        if row["step"]==producer and all(row["files"].get(k)==v for k,v in required.items()):matches=True
    return "registered" if matches else "missing"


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
    if type(state.get("version")) is not int or not supported_workflow(state):
        raise SnapshotError("Run schema version is unsupported")
    for key in ("approvals",):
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
    out.update({k:state[k] for k in ("manual_assignments","assignment_log","intake") if k in state})
    out["artifacts"] = [{k: a[k] for k in ARTIFACT_FIELDS if k in a} for a in artifacts]
    out["draft_handoff"] = draft_handoff_projection(state, registry)
    out.update(publication_projection(state,registry))
    return project_creative_run(out)


def generic_projection(repo, commit):
    """Project only validated generic journal transitions; never publish raw run data."""
    root = tree(repo, commit, "pipeline-runs").get("pipeline-runs")
    if root is None:
        return None  # historical fixtures and legacy commits
    if root[:2] != ("040000", "tree"):
        raise SnapshotError("Generic run directory is not a tree")
    scripts = Path(__file__).resolve().parents[2] / "scripts"
    sys.path.insert(0, str(scripts))
    try:
        from validate_pipeline_runs import tree as generic_tree, group_runs, verify_run
        from pipelines import canonical, PipelineError
        catalog_entry = tree(repo, commit, "pipelines/catalog.json").get("pipelines/catalog.json")
        catalog = blob_json(repo, catalog_entry)
        allowed = {d["id"]: d for d in catalog["pipelines"]}
        groups = group_runs(generic_tree(repo, commit))
        if len(groups) > 100:
            raise SnapshotError("Generic run count exceeds safety bound")
        result, complete = [], True
        for (pipeline, run), subset in sorted(groups.items()):
            try:
                state = verify_run(repo, pipeline, run, subset)
            except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError):
                # An invalid run cannot authorize an event. Preserve the
                # native snapshot and other independently verified runs.
                complete = False
                continue
            if pipeline not in allowed:
                complete = False
                continue
            definition = state["definition"]
            ids = {stage["id"]: i + 1 for i, stage in enumerate(definition["stages"])}
            specs = [{"deps": [ids[x] for x in stage["dependsOn"]], "gate": stage["approvalRequired"]}
                     for stage in definition["stages"]]
            # Stage labels/IDs never cross the wire. For a pinned definition
            # different from today's catalog, the generic ordinal is displayed.
            aligned = definition == allowed[pipeline]
            genesis = {**state, "revision": 1,
                       "steps": {sid: {"state": "pending", "agent": None} for sid in ids},
                       "approvals": {}, "events": [state["events"][0]]}
            instance = hashlib.sha256(canonical(genesis)).hexdigest()
            def normalized(agent):
                return "Muse" if agent == "Muse/Subhajit" else agent
            events = []
            for ev in state["events"][1:]:
                act = ev["action"]
                item = {"action": act}
                if act == "assign":
                    item["changes"] = [{"step": ids[c["step"]], "agent": normalized(c["agent"])}
                                       for c in ev["changes"]]
                else:
                    item["step"] = ids[ev["step"]]
                    if act != "approve":
                        item["agent"] = normalized(ev["agent"])
                events.append(item)
            result.append({"pipeline": pipeline, "instance": instance, "custom": not aligned,
                           "specs": specs, "events": events})
        if len({r["instance"] for r in result}) != len(result):
            raise SnapshotError("Duplicate generic run instance")
        return result, complete
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as exc:
        raise SnapshotError("Generic run projection failed validation") from exc
    finally:
        sys.path.pop(0)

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
        generic = generic_projection(repo, commit)
    except SnapshotError:
        generic = ([], False)  # no partial/oversized inventory or false deletion
    if generic is not None:
        rows, complete = generic
        out["snapshot"]["generic"] = rows
        if not complete:
            out["snapshot"]["genericComplete"] = False
    try:
        encoded = json.dumps(out, sort_keys=True, ensure_ascii=False, separators=(",", ":"),
                             allow_nan=False).encode("utf-8")
    except (ValueError, UnicodeError, RecursionError) as exc:
        raise SnapshotError("Run metadata cannot be safely encoded") from exc
    if len(encoded) > MAX_BUNDLE and "generic" in out["snapshot"]:
        # Do not let generic journal bounds interrupt native delivery.
        out["snapshot"]["generic"] = []
        out["snapshot"]["genericComplete"] = False
        encoded = json.dumps(out, sort_keys=True, ensure_ascii=False, separators=(",", ":"),
                             allow_nan=False).encode("utf-8")
        if len(encoded) > MAX_BUNDLE:
            del out["snapshot"]["generic"]
            del out["snapshot"]["genericComplete"]
            encoded = json.dumps(out, sort_keys=True, ensure_ascii=False, separators=(",", ":"),
                                 allow_nan=False).encode("utf-8")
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
