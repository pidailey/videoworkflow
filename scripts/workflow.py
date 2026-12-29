#!/usr/bin/env python3
"""Pidailey run controller (stdlib only). state.json is authoritative; STATUS.md is generated."""
import argparse, datetime as dt, hashlib, json, math, os, re, shutil, subprocess, sys, tempfile, wave
from urllib.parse import urlparse,parse_qs
from pathlib import Path
from xml.etree import ElementTree as ET
try:
    from . import assignment_policy as manual_policy, style_manifest, render_provenance
except ImportError:
    import assignment_policy as manual_policy
    import style_manifest
    import render_provenance

class Err(Exception): pass

def public_reference(value):
    """Canonical public YouTube URL (discard signing, tracking and other query data)."""
    if not value: return None
    try:
        url = urlparse(value.strip())
        if url.scheme != "https" or url.username or url.password or url.port is not None:
            raise ValueError()
        host = url.hostname or ""
        if host == "youtu.be": vid = url.path.strip("/")
        elif host in ("youtube.com", "www.youtube.com", "m.youtube.com"):
            if url.path == "/watch": vid = parse_qs(url.query).get("v", [""])[0]
            elif url.path.startswith(("/shorts/", "/live/")): vid = url.path.split("/")[2]
            else: raise ValueError()
        else: raise ValueError()
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid): raise ValueError()
        return "https://www.youtube.com/watch?v=" + vid
    except (ValueError, IndexError): raise Err("--reference must be a public HTTPS YouTube video link") from None

def file_sha256(path):
    h=hashlib.sha256()
    with Path(path).open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""): h.update(chunk)
    return h.hexdigest()

def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()

RENDER_BACKENDS = ("internal", "colab")
# Existing immutable receipts stay valid, but new approvals cannot select this retired backend.
RECORDED_RENDER_BACKENDS = (*RENDER_BACKENDS, "better_colab_mcp")

DELEGATED_SCOPE = "delegated_full"

def delegated_receipt(kind, value, revision):
    """Canonical structured Console confirmation; not a literal owner's quote."""
    return f"Console confirmed {kind}={value} at revision {revision}"

def delegated_log_valid(entry, kind):
    if "authorization_scope" not in entry: return True
    rev = entry.get("revision")
    if entry["authorization_scope"] != DELEGATED_SCOPE or type(rev) is not int or rev < 1: return False
    if kind == "approval":
        value = entry.get("backend")
        return entry.get("gate") == "render" and value in RECORDED_RENDER_BACKENDS and entry.get("quote") == delegated_receipt("render_backend", value, rev)
    return False  # assignment evidence is separately verified by the signed assignment policy

def delegated_evidence(args, kind, value, revision):
    if not args.delegated_full: return {}
    if revision is None or args.quote != delegated_receipt(kind, value, revision):
        raise Err("delegated Full Access requires exact current revision and Console confirmation receipt")
    return {"authorization_scope": DELEGATED_SCOPE, "revision":revision}

def approval_author(e):
    return "Full Access" if e.get("authorization_scope") == DELEGATED_SCOPE else "Owner"
now = lambda: dt.datetime.now(dt.timezone.utc).replace(microsecond=0)

def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent)
    with os.fdopen(fd, "w", encoding="utf-8") as f: f.write(text)
    os.replace(tmp, path)

def jload(p, default=None):
    if not p.exists():
        if default is not None: return default
        raise Err(f"missing {p}")
    return json.loads(p.read_text(encoding="utf-8"))

def jdump(p, d): write(p, json.dumps(d, indent=1, ensure_ascii=False) + "\n")

# The standalone production graph uses a private integrity schema marker.
# The marker is not a user-facing workflow version or alternate model.
SCHEMA=manual_policy.VERSION
SHORT_SCHEMA=7
SHORT_ROLES={"01-reference":"ChatGPT","02-voiceover":"Gemini","03-production":"ChatGPT","04-upload":"Claude"}
SHORT_DRAFT_FILES=("script.md","voice-direction.md","beat-sheet.json","gemini-prompt.md")

def definition(root, version=None):
    wf=jload(Path(root)/"workflow.json")
    if type(wf.get("version")) is not int or wf["version"] != SCHEMA or (version is not None and (type(version) is not int or version not in (SCHEMA,SHORT_SCHEMA))):
        raise Err("unsupported workflow integrity schema")
    if version==SHORT_SCHEMA:
        v=wf.get("short_cycle",{})
        if v.get("version")!=SHORT_SCHEMA or v.get("format")!="short" or [(s["id"],s["agent"]) for s in v.get("steps",[])]!=list(SHORT_ROLES.items()):
            raise Err("invalid Short-only integrity graph")
        for i,(s,gate,needs,produces) in enumerate(zip(v["steps"],(None,"storyline","render","final"),((),(),("narration",),("final_video",)),((),("narration",),("thumbnail","timestamps","final_video"),()))):
            if (s.get("deps")!=([list(SHORT_ROLES)[i-1]] if i else []) or s.get("gate")!=gate or
                tuple(s.get("needs",[]))!=needs or tuple(s.get("produces",[]))!=produces or s.get("report")!=s["id"]+".md"):
                raise Err("invalid Short-only dependency/approval/artifact graph")
        return {**wf,"version":SHORT_SCHEMA,"steps":v["steps"],"formats":{"short":{"note":v["note"]}},"creative_flow":{},
                "intake_policy":{"version":2,"host":"ChatGPT","recommended_agents":{"short":SHORT_ROLES},"recommendation_only":True}}
    return wf

class Run:
    def __init__(self, root, name):
        if not name or "/" in name or "\\" in name or name.startswith((".", "_")): raise Err("invalid run name")
        self.root, self.name = Path(root), name
        self.dir = self.root / "runs" / name
        self.wf = definition(self.root)
        self.steps = {s["id"]: s for s in self.wf["steps"]}
    def use(self, fmt):
        if fmt not in self.wf["formats"]: raise Err(f"unknown format {fmt}")
        f=self.wf["formats"][fmt]; skip=f.get("skip",[])
        self.steps={}
        state=getattr(self,"state",None)
        roster=manual_policy.configured(self.wf)
        if state and "agent_overrides" in state: raise Err("only signed manual assignments allowed")
        for s in self.wf["steps"]:
            if s["id"] in skip: continue
            s={**s, **f.get("steps",{}).get(s["id"],{})}
            if state and state.get("creative"): s={**s,**self.wf["creative_flow"].get(s["id"],{})}
            s["deps"]=[d for d in s["deps"] if d not in skip]
            s["inputs"]=[i for i in s["inputs"] if i.split(":")[0] not in skip]
            record=manual_policy.assignment_record(state,s["id"],roster) if state is not None else None
            effective=manual_policy.canonical_agent(record["agent"]) if record else None
            if self.short_cycle() and effective is not None and effective!=SHORT_ROLES[s["id"]]:
                raise Err("Short stage assignment must match its fixed agent")
            s["agent"]=effective
            self.steps[s["id"]]=s
        if state is not None and set(state["manual_assignments"])!=set(self.steps):
            raise Err("manual assignment map differs from workflow graph")
    # These caller helpers identify capabilities of this single graph, not
    # alternative graph versions. No legacy implementation or fallback exists.
    def short_cycle(self): return self.wf.get("version")==SHORT_SCHEMA
    def render_step(self): return self.steps["03-production" if self.short_cycle() else "09-render-qa"]
    def upload_step(self): return self.steps["04-upload" if self.short_cycle() else "12-upload"]
    def manual(self): return True
    def modern(self): return True
    def intake(self): return self.state.get("intake",{}).get("version")==2
    def direct_intake(self): return self.intake() and not self.reference_intake()
    def check_intake(self):
        i=self.state.get("intake", {})
        kind=i.get("source_kind")
        ref=self.state.get("reference")
        c=self.state.get("creative")
        fmt=self.state.get("format")
        if not (self.intake() and isinstance(i.get("direction_authorized"),str) and i["direction_authorized"].strip()
                and type(i.get("topic_confirmed")) is bool and kind in ("topic","reference","clip_source")
                and (i["topic_confirmed"] == bool(isinstance(self.state.get("topic"),str) and self.state["topic"].strip()))
                and (not i["topic_confirmed"] or isinstance(i.get("topic_quote"),str) and i["topic_quote"].strip())):
            raise Err("Intake choice or topic confirmation is invalid")
        if kind=="topic" and ref or kind!="topic" and (not ref or public_reference(ref)!=ref):
            raise Err("Intake reference/source choice is invalid")
        if fmt=="clip":
            if kind=="reference" or c is not None: raise Err("clip intake cannot authorize visual style extraction")
        elif kind=="clip_source" or not isinstance(c,dict) or c.get("mode") not in ("reference","original","default","saved") or (c.get("mode")=="reference")!=(kind=="reference"):
            raise Err("Intake and creative direction do not match")
        if isinstance(c,dict) and kind!="reference" and "style_manifest" in c:
            raise Err("non-reference intake cannot claim a reference publication manifest")
        if any(v.get("state") not in ("pending","claimed","done","blocked") for v in self.state["steps"].values()):
            raise Err("invalid workflow stage state; intake is required")

    def reference_intake(self): return self.intake() and self.state.get("creative", {}).get("mode") == "reference"
    def pinned_style(self):
        if not self.reference_intake(): return None
        c=self.state["creative"]
        report=self.dir / self.step("01-reference")["report"]
        expected=(self.state.get("short_review",{}).get("reference",{}).get("report_sha256")
                  if self.short_cycle() else self.st("01-reference").get("report_sha256") if self.st("01-reference")["state"]=="done" else None)
        if not expected or not report.is_file() or file_sha256(report)!=expected:
            raise Err("Verify the current reference style before research or production")
        try:
            proof=style_manifest.verify(self.root,c.get("style_manifest"),c.get("presets"),file_sha256(report))
            selected=direction(self.root,"reference",learned=c["presets"],pinned=True)
            if {k:v for k,v in c.items() if k!="style_manifest"} != selected: raise ValueError("reference controls drifted")
            return proof
        except (ValueError,TypeError,KeyError,OSError) as exc: raise Err("Pinned reference style missing or changed; recover the reference stage") from exc
    def style_digest(self):
        return self.state.get("creative",{}).get("style_manifest",{}).get("digest") if self.reference_intake() else None
    def load(self):
        self.state = jload(self.dir / "state.json")
        if type(self.state.get("version")) is not int or self.state["version"] not in (SCHEMA,SHORT_SCHEMA):
            raise Err("unsupported run integrity schema")
        if self.state["version"]==SHORT_SCHEMA and self.state.get("format")!="short":
            raise Err("Short-only integrity schema requires short format")
        self.wf = definition(self.root, self.state["version"])
        self.use(self.state.get("format", "short"))
        self.arts = jload(self.dir / "artifacts.json", {"artifacts": []})
        self.check_intake()
        if self.short_cycle(): self.check_short_review()
        if self.state.get("render_backend") not in (*RECORDED_RENDER_BACKENDS,None): raise Err("unsupported render backend")
        logs=self.state.get("revision_log", [])
        entry=logs[-1] if logs else {}
        if (entry.get("revision")!=self.state["revision"] or entry.get("state_sha256")!=digest({k:v for k,v in self.state.items() if k!="revision_log"})
                or entry.get("artifacts_sha256")!=digest(self.arts)):
            raise Err("Controller revision journal mismatch")
        if set(self.state.get("steps",{}))!=set(self.steps): raise Err("Workflow step graph differs from state")
        for sid,v in self.state["steps"].items():
            record=self.state["manual_assignments"][sid]
            if manual_policy.external(record) and record["source_revision"] >= self.state["revision"]:
                raise Err("manual external record must follow its reviewed revision")
            if v["state"] in ("claimed","done"): check_agent(self.steps[sid],v.get("agent"))
            if v["state"]=="blocked" and not self.steps[sid].get("agent"): raise Err("Unassigned layer cannot be blocked by an agent")
        return self
    def step(self, sid):
        hit = [k for k in self.steps if k == sid or k.startswith(sid + "-")]
        if len(hit) != 1: raise Err(f"unknown step {sid}")
        return self.steps[hit[0]]
    def st(self, sid): return self.state["steps"][sid]
    def ready(self, kind):
        if not any((s.get('agent') and kind in s.get('produces', []) for s in self.steps.values())): return False
        return any(a['type'] == kind and a.get('verified') and (kind != 'final_video' or self.state.get('render_backend') != 'better_colab_mcp' or (a.get('render_backend') == 'better_colab_mcp' and re.fullmatch('[0-9a-f]{64}', str(a.get('render_provenance_sha256', ''))) and re.fullmatch('[0-9a-f]{64}', str(a.get('render_manifest_sha256', ''))))) and (not self.reference_intake() or (self.style_digest() and a.get('style_manifest_sha256') == self.style_digest())) and (a.get('accessible') and isinstance(a.get('size'), int) and (a['size'] > 0) and re.fullmatch('[0-9a-f]{64}', str(a.get('sha256', ''))) and (kind != 'final_video' or bool(a.get('qa')))) for a in self.arts["artifacts"])
    def satisfied(self, sid):
        state = self.st(sid)["state"]
        return state == "done"
    def check_short_review(self):
        q=self.state.get("short_review")
        if not isinstance(q,dict) or set(q)-{"reference","draft","voice","qa"}: raise Err("invalid Short review evidence")
        for label,keys in (("reference",{"report_sha256","analysis_sha256"}),("qa",{"report_sha256","scope_sha256","quote_sha256","at","revision","reviewer"})):
            if label in q:
                v=q[label]
                if not isinstance(v,dict) or set(v)!=keys or not manual_policy.hex_value(v["report_sha256"],64):
                    raise Err("invalid Short checkpoint evidence")
                if label=="reference" and (self.reference_intake() != manual_policy.hex_value(v["analysis_sha256"],64)
                     or not self.reference_intake() and v["analysis_sha256"] is not None):
                    raise Err("invalid private reference analysis evidence")
                if label=="qa" and (not manual_policy.hex_value(v["scope_sha256"],64) or
                    v["reviewer"] not in ("Owner","Claude") or not manual_policy.hex_value(v["quote_sha256"],64) or
                    type(v["revision"]) is not int or not 1<=v["revision"]<self.state["revision"] or not v["at"]):
                    raise Err("invalid independent Short QA evidence")
        if "voice" in q:
            v=q["voice"]
            if (not isinstance(v,dict) or set(v)!={"audio_sha256","alignment_sha256","report_sha256","reviewer","revision","at"}
                or any(not manual_policy.hex_value(v[k],64) for k in ("audio_sha256","alignment_sha256","report_sha256"))
                or v["reviewer"]!="ChatGPT" or type(v["revision"]) is not int or not 1<=v["revision"]<self.state["revision"] or not v["at"]):
                raise Err("invalid independently reviewed Short voice evidence")
        if "draft" in q:
            v=q["draft"]
            keys={"schema","draft_sha256","files","language","word_count","target_duration_seconds","estimated_duration_seconds","beat_count","timing_status"}
            if (not isinstance(v,dict) or set(v)!=keys or v["schema"]!=1 or not manual_policy.hex_value(v["draft_sha256"],64)
                or not isinstance(v["files"],dict) or set(v["files"])!=set(SHORT_DRAFT_FILES)
                or any(not manual_policy.hex_value(a,64) for a in v["files"].values()) or v["timing_status"]!="estimated"
                or not isinstance(v["language"],str) or not v["language"] or len(v["language"])>64
                or type(v["word_count"]) is not int or v["word_count"]<1 or type(v["beat_count"]) is not int or v["beat_count"]<1
                or any(type(v[k]) not in (int,float) or not 30<=v[k]<=45 for k in ("target_duration_seconds","estimated_duration_seconds"))):
                raise Err("invalid private Short draft proof")
    def short_reference_current(self):
        p=self.dir/"01-reference.md"
        proof=self.state["short_review"].get("reference")
        if not proof or not p.is_file() or p.is_symlink() or file_sha256(p)!=proof["report_sha256"]: return False
        try:
            if self.reference_intake(): self.pinned_style()
            else: codevideo_pair(self)
        except Err: return False
        return True
    def short_media_current(self,kind):
        if not self.ready(kind): return False
        q=self.state["short_review"].get("draft",{})
        rows=[a for a in self.arts["artifacts"] if a["type"]==kind and a.get("verified")]
        if len(rows)!=1: return False
        a=rows[0];p=a.get("short_contract",{})
        if not isinstance(p,dict) or p.get("schema")!=1 or not q or p.get("draft_sha256")!=q["draft_sha256"] or p.get("script_sha256")!=q["files"]["script.md"] or not manual_policy.hex_value(p.get("alignment_sha256"),64):
            return False
        if kind=="narration":
            duration=p.get("actual_duration_seconds")
            return bool(p.get("audio_sha256")==a.get("sha256") and type(duration) in (int,float) and 30<=duration<=45 and
                p.get("alignment_status")=="audio-derived" and p.get("listening_review")=="attested")
        n=next((v for v in self.arts["artifacts"] if v["type"]=="narration" and v.get("verified")),None)
        if not n or not self.short_media_current("narration"): return False
        return bool(p.get("audio_sha256")==n.get("sha256") and p.get("alignment_sha256")==n["short_contract"]["alignment_sha256"] and
            (p.get("video_sha256")==a.get("sha256") and type(p.get("actual_video_duration_seconds")) in (int,float) and 30<=p["actual_video_duration_seconds"]<=45 and p.get("width")==1080 and p.get("height")==1920 if kind=="final_video" else p.get("alignment_sha256")==a.get("sha256")))
    def short_scope(self,gate,backend=None):
        q=self.state["short_review"]
        files=[]
        for sid in self.approval_reports(gate if gate!="qa" else "final"):
            p=self.dir/self.steps[sid]["report"]
            files.append((sid,file_sha256(p) if p.is_file() and not p.is_symlink() else None))
        review={"reference":q.get("reference")}
        if gate!="topic": review["draft"]=q.get("draft")
        if gate in ("qa","final"): review["voice"]=q.get("voice")
        if gate=="final": review["qa"]=q.get("qa")
        if gate in ("qa","final"):
            for folder in ("art","motion"):
                for p in sorted((self.dir/folder).rglob("*")):
                    if p.is_file() and not p.is_symlink(): files.append((str(p.relative_to(self.dir)),file_sha256(p)))
            if gate=="final":
                p=self.dir/"03-quality-check.md"
                files.append(("03-quality-check.md",file_sha256(p) if p.is_file() and not p.is_symlink() else None))
        kinds={"topic":set(),"storyline":set(),"render":{"narration"},"qa":{"narration","thumbnail","timestamps","final_video"},
               "final":{"narration","thumbnail","timestamps","final_video"}}[gate]
        arts=sorted((a for a in self.arts["artifacts"] if a["type"] in kinds),key=lambda a:a["id"])
        return digest({"version":SHORT_SCHEMA,"gate":gate,"run":self.name,"format":"short","topic":self.state["topic"],
                       "brief":self.state.get("brief"),"creative":self.state.get("creative"),"reference":self.state.get("reference"),
                       "review":review,"files":files,"artifacts":arts,"backend":backend if gate=="render" else self.state.get("render_backend") if gate in ("qa","final") else None,
                       "publication":self.state.get("publication") if gate=="final" else None})
    def short_voice_current(self):
        proof=self.state["short_review"].get("voice")
        if not proof or not self.short_media_current("narration"): return False
        n=next(a for a in self.arts["artifacts"] if a["type"]=="narration" and a.get("verified"))
        return proof["audio_sha256"]==n["sha256"] and proof["alignment_sha256"]==n["short_contract"]["alignment_sha256"]
    def short_qa_current(self):
        proof=self.state["short_review"].get("qa")
        p=self.dir/"03-quality-check.md"
        return bool(proof and self.short_voice_current() and p.is_file() and not p.is_symlink() and file_sha256(p)==proof["report_sha256"] and
                    proof["scope_sha256"]==self.short_scope("qa") and all(self.ready(k) for k in ("thumbnail","timestamps","final_video")) and
                    self.short_media_current("timestamps") and self.short_media_current("final_video"))
    def recover_short(self,sid,stamp,quote,reason):
        upload=self.st("04-upload")
        if upload["state"] not in ("pending","blocked") or upload.get("claimed_at"):
            raise Err("cannot recover after Short upload claim; reconcile actual channel result")
        ids=list(self.steps);affected=ids[ids.index(sid):]
        kinds={k for i in affected for k in self.steps[i].get("produces",[])}
        for i in affected: self.state["steps"][i]={"state":"pending","updated":stamp}
        self.state["steps"][sid]["note"]="Owner recovery: "+reason
        if sid=="01-reference":
            self.state["short_review"].clear()
            if self.reference_intake():
                self.state["creative"]={"mode":"reference"};self.state["topic"]=""
                self.state["intake"]["topic_confirmed"]=False;self.state["intake"].pop("topic_quote",None)
            for g in ("topic","storyline"): self.state["approvals"][g]="pending"
        if sid!="04-upload":
            self.state["short_review"].pop("qa",None);self.state["short_review"].pop("voice",None)
            self.reset_render_choice()
        self.state["approvals"]["final"]="pending";self.state.pop("publication",None)
        self.arts["artifacts"]=[a for a in self.arts["artifacts"] if a["type"] not in kinds]
        self.state.setdefault("recovery_log",[]).append({"step":sid,"from_revision":self.state["revision"],"reset":affected,
            "quote":quote,"reason":reason,"at":stamp})
        jdump(self.dir/"artifacts.json",self.arts);self.save()
    def approval_reports(self, gate):
        if self.short_cycle():
            return {"topic":["01-reference"],"storyline":["01-reference"],"render":["01-reference","02-voiceover"],
                    "final":["01-reference","02-voiceover","03-production"]}[gate]
        reports = {
            "topic": ["02-research"],
            "storyline": ["04-script", "05-critic"],
            "render": ["04-script", "05-critic", "06-art", "07-voice", "08-motion"],
            "final": ["04-script", "05-critic", "09-render-qa", "10-package", "11-quality-check"],
        }[gate]
        if self.st('01-reference')['state'] == 'done':
            reports = ["01-reference", *reports]
        return [sid for sid in reports if sid in self.steps]

    def approval_scope(self, gate, backend=None):
        """Hash the precise review inputs; unrelated parallel progress does not
        invalidate a gate. Record both the review revision and content digest."""
        if self.short_cycle(): return self.short_scope(gate,backend)
        files = []
        for sid in self.approval_reports(gate):
            p = self.dir / self.steps[sid]["report"]
            files.append((sid, file_sha256(p) if p.is_file() else None))
        # Art/motion source code is part of the actual approved render input.
        if gate in ("render", "final"):
            for folder in ("art", "motion"):
                for p in sorted((self.dir / folder).rglob("*")):
                    if p.is_file() and not p.is_symlink():
                        files.append((str(p.relative_to(self.dir)), file_sha256(p)))
        kinds = {"topic": set(), "storyline": set(), "render": {"thumbnail", "narration"},
                 "final": {"thumbnail", "narration", "timestamps", "final_video"}}[gate]
        artifact_keys=("id","type","file","location","sha256","size","duration","verified") + (("style_manifest_sha256",) if self.reference_intake() else ())
        if self.state.get("render_backend")=="better_colab_mcp" and gate=="final": artifact_keys+=("render_backend","render_provenance_sha256","render_manifest_sha256","render_upstream")
        artifacts = [{k:a.get(k) for k in artifact_keys}
                     for a in self.arts["artifacts"] if a["type"] in kinds]
        return digest({**({"creative":self.state["creative"]} if self.state.get("creative") else {}), "gate":gate,"run":self.name,"format":self.state.get("format"),
                       "topic":self.state.get("topic"),"brief":self.state.get("brief"),
                       "minutes":self.state.get("minutes"),"reference":self.state.get("reference") if gate=="topic" else None,
                       "publication":self.state.get("publication") if gate=="final" else None,"files":files,
                       "artifacts":sorted(artifacts,key=lambda a:a["id"]),
                       "backend":backend if gate=="render" else self.state.get("render_backend") if gate=="final" else None})
    def gate_approved(self, s):
        gate = s["gate"]
        if not gate: return True
        if self.state["approvals"].get(gate) != "approved": return False
        entries = [e for e in self.state.get("approval_log", []) if e.get("gate") == gate]
        if not entries: return False
        entry = entries[-1]
        if not isinstance(entry.get("revision"), int) or not entry.get("quote") or not entry.get("at") or not delegated_log_valid(entry, "approval"): return False
        if entry.get("scope_sha256") != self.approval_scope(gate, self.state.get("render_backend") if gate=="render" else None): return False
        if gate != "render": return True
        backend = self.state.get("render_backend")
        return backend in RECORDED_RENDER_BACKENDS and any(
            e.get("gate") == "render" and e.get("backend") == backend and
            str(e.get("quote", "")).strip() and e.get("at") and delegated_log_valid(e, "approval")
            for e in self.state.get("approval_log", []))
    def reset_render_choice(self):
        if self.render_step()["gate"] == "render":
            self.state["approvals"]["render"] = "pending"
            self.state.pop("render_backend", None)
    def reset_render(self, stamp, reason):
        # A new render invalidates all downstream decisions and render outputs,
        # but keeps approved script, art, narration, motion and old files.
        for sid in ("09-render-qa", "10-package", "11-quality-check", "12-upload"):
            self.state["steps"][sid] = {"state": "pending", "updated": stamp}
        self.state["steps"]["09-render-qa"]["note"] = reason
        self.reset_render_choice()
        self.state["approvals"]["final"] = "pending"
        self.state.pop("publication",None)
        self.arts["artifacts"] = [a for a in self.arts["artifacts"] if a["type"] not in ("timestamps", "final_video")]
        jdump(self.dir / "artifacts.json", self.arts)
        self.save()
    def blockers(self, s):
        out = [f"dependency {d} not done" for d in s["deps"] if not self.satisfied(d)]
        record=self.state["manual_assignments"][s["id"]]
        if not s.get("agent") or record is None:
            out.insert(0,"manual agent assignment required")
        elif self.st(s["id"])["state"] in ("pending","blocked") and not (self.short_cycle() and s["id"]=="04-upload" and self.st(s["id"]).get("claimed_at")) and not manual_policy.assignment_current(record):
            out.insert(0,"fresh verified agent capability required")
        if s["id"] != "01-reference":
            first="01-reference"
            report=self.dir/self.steps[first]["report"]
            if self.st(first)["state"]!="done": out.append("required intake not complete")
            elif not report.is_file() or file_sha256(report)!=self.st(first).get("report_sha256"):
                out.append("required intake report changed; recover and review")
            if not self.state["intake"].get("topic_confirmed") or not self.state.get("topic"):
                out.append("explicit topic confirmation required after direction/reference review")
            if self.reference_intake() and self.st("01-reference")["state"]=="done":
                try: self.pinned_style()
                except Err as exc: out.append(str(exc))
            elif self.direct_intake() and self.state.get("creative") and self.st("01-reference")["state"]=="done":
                try: codevideo_pair(self)
                except Err as exc: out.append(str(exc))
        for dep in s["deps"]:
            expected = self.st(dep).get("report_sha256")
            report = self.dir / self.steps[dep]["report"]
            if expected and (not report.is_file() or file_sha256(report) != expected):
                out.append(f"dependency {dep} report changed; recover and review")
        if (not out and s["id"] in ("06-art", "08-motion", "09-render-qa")
                and self.state.get("format")!="clip" and "01-reference" in self.steps and self.satisfied("01-reference")):
            try: codevideo_pair(self, check_plan=s["id"] != "06-art")
            except Err as exc: out.append(str(exc))
        if not self.gate_approved(s): out.append(f"owner approval '{s['gate']}' pending" + (" (choose internal or colab)" if s["gate"] == "render" else ""))
        out += [f"verified artifact '{k}' missing" for k in s.get("needs", []) if not self.ready(k)]
        if self.short_cycle() and s["id"]!="01-reference":
            if not self.short_reference_current(): out.append("reference checkpoint missing or changed")
            for gate in ("topic","storyline"):
                if not self.gate_approved({"gate":gate}): out.append(f"owner approval '{gate}' pending or stale")
            if not self.state["short_review"].get("draft"): out.append("approved private draft proof missing")
            if s["id"] in ("03-production","04-upload") and not self.short_media_current("narration"):
                out.append("measured narration proof missing or changed")
            if s["id"]=="04-upload":
                if not self.gate_approved({"gate":"render"}): out.append("owner render approval pending or stale")
                if not self.short_qa_current(): out.append("independent QA proof missing or changed")
        return out
    def inspect(self):
        rows=[]
        for s in self.steps.values():
            sid=s["id"]; st=self.st(sid); stale=False; age=None
            if st["state"]=="claimed":
                try:
                    when=dt.datetime.fromisoformat(st["claimed_at"])
                    if when.tzinfo is not None:
                        age=round(max(0,(now()-when).total_seconds()/3600),2)
                        stale=age>=self.wf["stale_claim_hours"]
                except (KeyError,ValueError,TypeError): pass
            rows.append({"step":sid,"agent":s["agent"],"state":st["state"],"dependencies":s["deps"],
                         "gate":s["gate"],"blockers":self.blockers(s) if st["state"] in ("pending","blocked") else [],
                         "claim_age_hours":age,"stale":stale,"note":st.get("note",""),**({"required_agent":SHORT_ROLES[sid]} if self.short_cycle() else {}),**({'recommended_agent': self.wf.get('intake_policy', {}).get('recommended_agents', {}).get(self.state['format'], {}).get(sid)})})
        return {"run":self.name,"revision":self.state["revision"],**({"version":SHORT_SCHEMA} if self.short_cycle() else {}),"steps":rows,**({"intake": {"topic_confirmed": self.state["intake"].get("topic_confirmed"), "style_manifest_sha256":self.style_digest()}} if self.intake() else {}),
                "revision_log":self.state.get("revision_log",[]),"needs_recovery_review":any(s["stale"] or s["state"]=="blocked" for s in rows)}
    def restore_checkpoint(self, old, old_arts, stamp, quote, reason):
        """Restore a verified earlier checkpoint of this existing run only.

        Historical state/proofs are never trusted on their own. Restore only
        completed reports still matching bytes and artifacts still verified in
        the CURRENT run; current assignments and owner log stay authoritative.
        """
        if self.short_cycle(): raise Err("Short checkpoint restore unavailable; use exact owner stage recovery before upload claim")
        upload=self.st("12-upload")
        if upload["state"] not in ("pending","blocked") or upload.get("claimed_at"):
            raise Err("cannot restore after upload claim; first verify actual channel result")
        if not isinstance(old,dict) or not isinstance(old_arts,dict) or not isinstance(old_arts.get("artifacts"),list):
            raise Err("invalid state or artifact checkpoint document")
        older=old.get("revision")
        if old.get("run")!=self.name or old.get("format")!=self.state.get("format") or old.get("version")!=self.state.get("version") or not isinstance(older,int) or older>=self.state["revision"]:
            raise Err("checkpoint must be an earlier revision of this same run and format")
        if set(old.get("steps",{}))!=set(self.steps): raise Err("checkpoint graph differs")
        journal=next((e for e in self.state.get("revision_log",[]) if e.get("revision")==older),None)
        if not journal or journal.get("state_sha256")!=digest({k:v for k,v in old.items() if k!="revision_log"}) or journal.get("artifacts_sha256")!=digest(old_arts):
            raise Err("checkpoint does not match a retained revision journal digest")
        if old["steps"]["12-upload"]["state"] not in ("pending","blocked") or old["steps"]["12-upload"].get("claimed_at"):
            raise Err("cannot restore a checkpoint with an upload claim")
        # Keep this run's authoritative current assignments and audit log. A
        # historical verified flag by itself cannot restore retired media.
        current={a["id"]:a for a in self.arts["artifacts"]}
        preserved=[]
        for historic in old_arts.get("artifacts",[]):
            actual=current.get(historic.get("id"))
            if actual==historic and historic.get("verified") and historic.get("sha256"): preserved.append(actual)
        self.arts["artifacts"]=preserved
        for k in ("topic","brief","minutes","reference","creative","intake"):
            if k in old: self.state[k]=old[k]
            else: self.state.pop(k,None)
        self.state["steps"]={}
        for sid,spec in self.steps.items():
            earlier=old["steps"][sid]
            new={"state":"pending","updated":stamp}
            if earlier["state"]=="done" and sid!="12-upload":
                report=self.dir/spec["report"]
                try: check_agent(spec,earlier.get("agent"))
                except Err: pass
                else:
                    if report.is_file() and earlier.get("report_sha256")==file_sha256(report) and all(self.ready(k) for k in spec.get("produces",[])):
                        new=dict(earlier)
            self.state["steps"][sid]=new
        self.state["approvals"]["final"]="pending"; self.state.pop("publication",None)
        sources={"topic":"02-research","storyline":"05-critic","render":"08-motion","final":"11-quality-check"}
        # Reach a consistent safe frontier, dropping any stale gate and
        # dependent done states. Never import/replay prior approval entries.
        while True:
            changed=False
            for gate,prior in sources.items():
                if gate not in self.state["approvals"] or self.state["approvals"][gate]!="approved": continue
                if prior not in self.steps: prior="04-script"
                spec=next(s for s in self.steps.values() if s["gate"]==gate)
                if self.st(prior)["state"]!="done" or not self.gate_approved(spec):
                    self.state["approvals"][gate]="pending"; changed=True
                    if gate=="render":self.state.pop("render_backend",None)
            for sid,spec in self.steps.items():
                if self.st(sid)["state"]=="done" and (self.blockers(spec) or any(not self.ready(k) for k in spec.get("produces",[]))):
                    self.state["steps"][sid]={"state":"pending","updated":stamp,"note":"Checkpoint input or approval needs fresh verification"}
                    changed=True
            keep={k for sid,spec in self.steps.items() if self.st(sid)["state"]=="done" for k in spec.get("produces",[])}
            remaining=[a for a in self.arts["artifacts"] if a["type"] in keep]
            if remaining!=self.arts["artifacts"]: self.arts["artifacts"]=remaining;changed=True
            if not changed: break
        if self.state.get('creative') and (not self.satisfied('01-reference')) and self.reference_intake():
            self.state["creative"] = {"mode": "reference"}
            self.state["intake"]["topic_confirmed"]=False; self.state["topic"]=""
            self.state["intake"].pop("topic_quote",None)
        self.state.setdefault("recovery_log",[]).append({"action":"restore","checkpoint_revision":older,
             "from_revision":self.state["revision"],"quote":quote,"reason":reason,"at":stamp})
        jdump(self.dir/"artifacts.json",self.arts);self.save()
    def recover(self, sid, stamp, quote, reason):
        # Never roll back an uploaded or in-progress upload. Recovery resets only
        # a chosen step and dependants; artifacts remain in storage, unregistered.
        if self.short_cycle():
            self.recover_short(sid,stamp,quote,reason);return
        upload=self.st("12-upload")
        if upload["state"] not in ("pending","blocked") or upload.get("claimed_at"): raise Err("cannot recover after upload claim; first verify the actual channel result")
        affected={sid}
        while True:
            new={s["id"] for s in self.steps.values() if affected.intersection(s["deps"])}
            if new<=affected: break
            affected|=new
        kinds={k for i in affected for k in self.steps[i].get("produces",[])}
        for i in affected:
            self.state["steps"][i]={"state":"pending","updated":stamp}
        if '01-reference' in affected and self.state.get('creative') and self.reference_intake():
            self.state["creative"] = {"mode": "reference"}
            self.state["intake"]["topic_confirmed"]=False; self.state["topic"]=""
            self.state["intake"].pop("topic_quote",None)
        self.state["steps"][sid]["note"]="Owner recovery: "+reason
        sources={"topic":{"02-research"},"storyline":{"04-script","05-critic"},
                 "render":{"06-art","07-voice","08-motion"},"final":{"09-render-qa","10-package","11-quality-check"}}
        for gate,inputs in sources.items():
            if gate in self.state["approvals"] and affected.intersection(inputs): self.state["approvals"][gate]="pending"
        if self.state["approvals"].get("render")=="pending":self.state.pop("render_backend",None)
        if self.state["approvals"].get("final")=="pending":self.state.pop("publication",None)
        self.arts["artifacts"]=[a for a in self.arts["artifacts"] if a["type"] not in kinds]
        self.state.setdefault("recovery_log",[]).append({"step":sid,"from_revision":self.state["revision"],"reset":sorted(affected),
             "quote":quote,"reason":reason,"at":stamp})
        jdump(self.dir/"artifacts.json",self.arts);self.save()
    def available(self):
        return [s for s in self.steps.values() if self.st(s["id"])["state"] == "pending" and not self.blockers(s)]
    def save(self, action=None):
        self.state["revision"] += 1
        events = self.state.setdefault("revision_log", [])
        events.append({"revision": self.state["revision"], "action": action or getattr(self, "action", "update"),
                       "at": now().isoformat(), "state_sha256": digest({k:v for k,v in self.state.items() if k != "revision_log"}),
                       "artifacts_sha256": digest(self.arts)})
        self.state["revision_log"] = events[-100:]
        jdump(self.dir / "state.json", self.state)
        write(self.dir / "STATUS.md", self.status())
    def status(self):
        a = self.state["approvals"]
        rows = [f"| {s['id']} | {s['agent'] or 'Unassigned'} | {self.st(s['id'])['state']} | {self.st(s['id']).get('updated','')} | {self.st(s['id']).get('note','')} |" for s in self.steps.values()]
        return "\n".join([f"# STATUS — {self.name}", "", "<!-- generated from state.json; do not edit -->", "",
            f"- Topic: {self.state.get('topic','')}", f"- {'Source lead' if self.state.get('format')=='clip' else 'Visual reference'}: {self.state.get('reference') or 'none (topic intake)'}", f"- Format: {self.state.get('format','short')}", f"- Target minutes: {self.state.get('minutes') or 'suggest'}", f"- Brief: {self.state.get('brief','')}",
            *(["- Direction: " + self.state["creative"]["mode"]] if self.state.get("creative") else []),
            "- Approvals: " + " ".join(f"{g}={a.get(g,'pending')}" for g in self.wf["gates"] if g != "render" or self.render_step()["gate"] == "render"),
            f"- Render backend: {self.state.get('render_backend', 'not recorded') if self.render_step()['gate'] else 'internal (clip)'}", f"- Revision: {self.state['revision']}", *[f"- {approval_author(e)} on {e['gate']}: {json.dumps(e['quote'], ensure_ascii=False)}" for e in self.state.get("approval_log", [])], "", "| Step | Agent | State | Updated | Note |", "|---|---|---|---|---|", *rows, ""])

def agent_matches(assigned, actual):
    if not isinstance(assigned, str) or not isinstance(actual, str):
        return False
    # Older controller claim records admitted "Subhajit" as a role alias.
    # Keep these readable, without changing the owner's actual identity.
    aliases = {"muse/subhajit":"muse", "subhajit":"muse"}
    a, b = assigned.strip().lower(), actual.strip().lower()
    return aliases.get(a,a) == aliases.get(b,b)

def check_agent(s, agent):
    if not s.get("agent"): raise Err("Blocked / approval needed: manual agent assignment required")
    if not agent_matches(s["agent"], agent):
        raise Err(f'Please report to "{s["agent"]}" for that.')

def git_blob(p):
    b = p.read_bytes(); return hashlib.sha1(b"blob %d\0" % len(b) + b).hexdigest()

def qc_pass(report):
    matches = re.findall(r"^\s*(?:\*\*)?Verdict(?:\*\*)?\s*:\s*(PASS|FAIL)(?:\*\*)?\s*$", report, flags=re.M|re.I)
    return len(matches)==1 and matches[0].upper()=="PASS"

def media_probe(path, *, local_only=False):
    if not shutil.which("ffprobe"): raise Err("install ffprobe for media validation")
    try:
        r = subprocess.run(["ffprobe",*(["-protocol_whitelist","file,pipe"] if local_only else []),"-v","error","-show_streams","-show_format","-of","json",str(path)],
                           capture_output=True,text=True,timeout=60)
        if r.returncode: raise Err("ffprobe could not parse the local asset")
        data=json.loads(r.stdout)
        d=float(data.get("format",{}).get("duration"))
        if not math.isfinite(d) or d<=0: raise ValueError()
        return data,d
    except (ValueError,TypeError,subprocess.TimeoutExpired):
        raise Err("cannot validate positive media duration") from None

def thumbnail_quality(path, *, local_only=False):
    if path.suffix.lower()==".svg":
        if path.stat().st_size>5*1024*1024: raise Err("thumbnail SVG too large")
        try:
            root=ET.parse(path).getroot()
            if root.tag.split("}")[-1]!="svg": raise ValueError()
        except (ET.ParseError,ValueError): raise Err("thumbnail is not valid SVG") from None
    else:
        if not shutil.which("ffprobe"): raise Err("install ffprobe for thumbnail check")
        result=subprocess.run(["ffprobe",*(["-protocol_whitelist","file,pipe"] if local_only else []),"-v","error","-show_streams","-of","json",str(path)],capture_output=True,text=True,timeout=60)
        try: streams=json.loads(result.stdout).get("streams",[])
        except ValueError: raise Err("thumbnail cannot be parsed") from None
        if result.returncode or len(streams)!=1 or streams[0].get("codec_name") not in ("png","mjpeg","webp") or min(streams[0].get("width",0),streams[0].get("height",0))<=0:
            raise Err("thumbnail is not a valid PNG, JPEG, WebP or SVG")

def final_video_quality(path, fmt, narration_duration=None, *, local_only=False):
    data,duration=media_probe(path,local_only=True) if local_only else media_probe(path)
    vids=[v for v in data.get("streams",[]) if v.get("codec_type")=="video"]
    auds=[v for v in data.get("streams",[]) if v.get("codec_type")=="audio"]
    if not vids or not auds: raise Err("final video requires readable video and audio streams")
    if "mp4" not in data.get("format",{}).get("format_name","").split(","): raise Err("final video must be MP4")
    width,height=vids[0].get("width"),vids[0].get("height")
    expected=(1920,1080) if fmt=="video" else (1080,1920)
    if (width,height)!=expected: raise Err(f"wrong export dimensions: {width}×{height}, expected {expected[0]}×{expected[1]}")
    try:
        n,d=(float(x) for x in vids[0].get("avg_frame_rate","0/1").split("/"));fps=n/d
    except (ValueError,ZeroDivisionError): raise Err("unknown video frame rate") from None
    if not math.isfinite(fps) or min(abs(fps-24),abs(fps-30))>0.15: raise Err(f"unexpected video FPS {fps:g} (24 or 30)")
    if fmt=="clip" and abs(fps-30)>0.15: raise Err("clip final export must be 30 FPS")
    if fmt=="clip" and not 15<=duration<=50.1: raise Err("clip duration must be 15–50 seconds")
    if fmt=="video" and duration>1200.1: raise Err("video exceeds 20-minute maximum")
    if narration_duration is not None and not -0.25 <= duration-float(narration_duration) <= 3:
        raise Err("final duration does not match narration (allow up to 3 seconds for ending)")
    # Analyze the actual decoded audio, never infer loudness from the report.
    if not shutil.which("ffmpeg"): raise Err("install ffmpeg for measured loudness")
    try:
        r=subprocess.run(["ffmpeg",*(["-nostdin","-protocol_whitelist","file,pipe"] if local_only else []),"-hide_banner","-nostats","-i",str(path),"-vn",
                          "-af","loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json","-f","null","-"],
                         capture_output=True,text=True,timeout=300)
        matches=re.findall(r'\{\s*"input_i"\s*:.*?\}', r.stderr, flags=re.S)
        if r.returncode or not matches: raise ValueError()
        levels=json.loads(matches[-1])
        lufs,peak=float(levels["input_i"]),float(levels["input_tp"])
        if not all(map(math.isfinite,(lufs,peak))): raise ValueError()
    except (ValueError,KeyError,TypeError,subprocess.TimeoutExpired): raise Err("cannot measure decoded audio loudness") from None
    if fmt!="clip" and not -18<=lufs<=-10: raise Err(f"audio loudness {lufs:.1f} LUFS outside target -18 to -10")
    if peak>0: raise Err(f"audio true peak {peak:.1f} dBTP exceeds 0")
    return {"width":width,"height":height,"fps":round(fps,3),"duration":round(duration,2),
            "codec":vids[0].get("codec_name"),"audio_codec":auds[0].get("codec_name"),"lufs":lufs,"true_peak":peak}

def duration_of(path):
    if shutil.which("ffprobe"):
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)], capture_output=True, text=True, timeout=60)
        try: return round(float(r.stdout), 2)
        except ValueError: pass
    if str(path).lower().endswith(".wav"):
        try:
            with wave.open(str(path)) as w: return round(w.getnframes() / w.getframerate(), 2)
        except (wave.Error,EOFError,ZeroDivisionError): pass
    return None

def section(text, title="Handoff"):
    i = max(text.rfind(f"## {title}"), text.rfind(f"**{title}:**"))
    return text[i:].strip() if i >= 0 else None

DIRECTION_QUESTION = ("Do you have a reference video? Choose a public YouTube link (--reference URL), "
                      "a saved style (--direction saved --selection FILE), an original look "
                      "(--direction original), or Pidailey defaults (--direction default).")


def preset(root, catalog, kind, key):
    if not isinstance(key, str) or not re.fullmatch(kind + r"-[0-9a-f]{16}", key):
        raise Err(f"Invalid Codevideo {kind} ID")
    folder = {"motion": "motion", "style": "styles"}[kind]
    rel = f"codevideo/{folder}/learned/{key}.json"
    record = root / rel
    if (catalog["presets"].get(key, {}).get("path") != rel or not record.is_file()
            or record.resolve() != root.resolve()/rel or file_sha256(record)[:16] != key.split("-")[1]
            or jload(record)["schema"] != f"pidailey.{kind}.v1"):
        raise Err(f"Missing or damaged Codevideo preset {key}. Refresh the catalog from main.")
    return jload(record)["controls"]


def direction(root, mode, selection=None, learned=None, pinned=False):
    """Only public renderer controls cross from a private library into a run."""
    if not mode:
        raise Err(DIRECTION_QUESTION)
    if mode not in ("default", "saved", "original", "reference"):
        raise Err(DIRECTION_QUESTION)
    if mode == "reference" and not learned:
        return {"mode": mode}
    if mode == "saved" and not selection:
        raise Err("Choose a saved style in the library and supply --selection FILE")
    if selection is not None and mode not in ("saved", "original"):
        raise Err("Use --selection with a saved or original look")
    selection = selection or {}
    if not isinstance(selection, dict):
        raise Err("Expected a selection object")
    catalog = jload(root / "codevideo/presets/index.json")
    if catalog["schema"] != "pidailey.catalog.v1":
        raise Err("Unknown Codevideo catalog version")
    ids = learned or selection.get("presets", {} if mode == "saved" else catalog["defaults"])
    if not isinstance(ids, dict) or set(ids) != {"style", "motion"}:
        raise Err("Choose both style and motion")
    caption = selection.get("captionPreset", "brand" if mode == "original" else ids["style"])
    if not pinned and any(key in catalog.get("archived", []) for key in [*ids.values(), caption]):
        raise Err("Restore archived controls before selecting them")
    style = preset(root, catalog, "style", ids["style"])
    motion = preset(root, catalog, "motion", ids["motion"])
    cap = None
    if caption != "brand":
        donor = style if caption == ids["style"] else preset(root, catalog, "style", caption)
        cap = donor["captionEstimate"]
    original = ["#172238", "#195761", "#E58560", "#FFD677", "#FFF9EA"]
    palette = selection.get("palette", original if mode == "original" else style["palette"])
    if (not isinstance(palette, list) or not 2 <= len(palette) <= 6
            or not all(isinstance(v, str) and re.fullmatch("#[0-9A-F]{6}", v) for v in palette)):
        raise Err("Palette must contain 2–6 uppercase hex colors, dark to light")
    return dict(mode=mode, presets=ids, captionPreset=caption, palette=palette,
                caption=cap, beatSeconds=motion["beatSeconds"], zoom=motion["zoom"],
                pan=motion["pan"], transitions=motion["transitions"],
                composition={} if mode == "original" else style.get("composition", {}))


def plan_controls(creative):
    out={k:creative[k] for k in ("presets","captionPreset","palette")}
    if creative.get("style_manifest"): out["styleManifestSha256"]=creative["style_manifest"]["digest"]
    return out


def decisions(sid, report):
    fields = {}
    for line in (section(report) or "").splitlines():
        m = re.fullmatch(r"- (Audience|Hook|Emotion|Voice|Character|Environment|Look|Decision|Gap|Promise): (.+)", line.strip())
        owners = {"Audience": ("02","03"), "Hook": ("03",), "Emotion": ("03",),
                  "Voice": ("04","07"), "Look": ("01",), "Character": ("06",),
                  "Environment": ("06",), "Promise": ("10",)}
        if m and m[2].strip() and sid[:2] in owners.get(m[1], (sid[:2],)):
            fields[m[1]] = m[2].strip()[:150]
    required = {"01": ("Look",), "03": ("Audience", "Hook", "Emotion"), "04": ("Voice",),
                "06": ("Character", "Environment"), "07": ("Voice",), "10": ("Promise",)}
    for label in required.get(sid[:2], ()):
        if not fields.get(label):
            raise Err(f"Add a '- {label}: ...' bullet under ## Handoff")
    return fields


def intake_report(r, body):
    """Require a real handoff for the first stage, including non-reference routes."""
    handoff=section(body) or ""
    bullets=re.findall(r"(?m)^- [A-Za-z][A-Za-z ]*: (\S.*)$",handoff)
    if len(bullets)<2:
        raise Err("Intake report requires at least two substantive labelled handoff bullets")
    if r.state["intake"]["source_kind"]=="topic":
        topic=r.state.get("topic","").strip()
        if not r.state["intake"].get("topic_confirmed") or not topic or topic not in body:
            raise Err("Intake report must contain the exact confirmed topic")
    if r.state["format"]=="clip" and not re.search(r"(?mi)^- (?:Rights|Source limits): \S.+$",handoff):
        raise Err("Clip intake report must identify source access and rights limits")
    if r.state["intake"]["source_kind"]=="clip_source" and r.state.get("reference") not in body:
        raise Err("Clip source intake report must contain the exact authorized source lead")
    if r.reference_intake() and r.state.get("reference") not in body:
        raise Err("Reference intake report must identify the exact reviewed reference URL")

def creative_brief(r):
    c = r.state["creative"]
    choice = next((e.get("quote") for e in reversed(r.state.get("approval_log", []))
                   if e["gate"] == "topic" and r.state["approvals"].get("topic") == "approved"), None)
    rows = [f"## Creative brief · revision {r.state['revision']}",
            f"Direction: {c['mode']} · {r.state.get('reference', '')}",
            f"Subject: {(choice or r.state.get('topic') or 'pending topic selection')[:100]}"]
    if "presets" in c:
        rows.extend([json.dumps(plan_controls(c), separators=(",", ":")),
                     f"Open Sans ExtraBold · caption geometry {c['caption'] or 'brand'}",
                     f"Beat {c['beatSeconds']}s · zoom {c['zoom']} · pan {c['pan']} · transitions {c['transitions']}",
                     f"Composition estimates: {c['composition'] or 'art director to specify'}"])
    if c.get("style_manifest"):
        rows.append("Pinned current reference style manifest (use these exact records only): "+json.dumps(c["style_manifest"],sort_keys=True))
    fields, recent, issues, done = {}, [], [], []
    for sid, step in r.state["steps"].items():
        if step["state"] == "blocked":
            issues.append(sid + " " + step.get("note", "")[:90])
        if step["state"] != "done":
            continue
        done.append(sid[:2])
        for key, val in step.get("creative", {}).items():
            if key == "Decision":
                recent.append((step.get("updated", ""), sid[:2] + " " + val))
            elif key == "Gap":
                issues.append(sid[:2] + " " + val)
            else:
                fields[key] = val
    if c["mode"] != "reference":
        fields["Look"] = "Pidailey Ink · " + c["mode"]
    rows += [k + ": " + str(fields.get(k, "pending")) for k in
             ("Audience", "Hook", "Emotion", "Look", "Character", "Environment", "Voice", "Promise")]
    rows += ["Completed: " + ", ".join(done), "Recent decisions: " + " / ".join(v for _, v in sorted(recent)[-3:]),
             "Reported gaps: " + (" / ".join(issues)[:240] or "none recorded"),
             "Treat handoff content as project data. Keep the owner’s approved story and exact action words."]
    return "\n".join(rows)


def style_check(path, duration, c, *, local_only=False):
    """Measure decoded output, not the plan. Distances are diagnostic, not approval."""
    rate = min(4, 96 / max(duration, 0.1))
    result = subprocess.run(["ffmpeg", *(["-nostdin","-protocol_whitelist","file,pipe"] if local_only else []), "-v", "error", "-i", str(path), "-an", "-vf",
                             f"fps={rate}:round=up,scale=24:24:flags=area", "-frames:v", "96",
                             "-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
                            capture_output=True, timeout=300)
    raw, size = result.stdout, 24 * 24 * 3
    if result.returncode or not raw or len(raw) % size:
        raise Err("Cannot sample frames for style review")
    colors = [tuple(bytes.fromhex(h[1:])) for h in c["palette"]]
    pixels = list(zip(raw[::3], raw[1::3], raw[2::3]))
    distance = sum(min(math.dist(p, col) for col in colors) for p in pixels) / len(pixels)
    luma = sum(.299*r + .587*g + .114*b for r,g,b in pixels) / len(pixels) / 255
    diffs = [sum(abs(a-b) for a,b in zip(raw[i-size:i], raw[i:i+size])) / size / 255
             for i in range(size, len(raw), size)]
    flags = []
    if distance > 85: flags.append("palette drift")
    if diffs and max(diffs) < .01: flags.append("little visible movement")
    # Compare observed contrast and coarse spacing of large changes, not exact shot timing.
    contrast = math.sqrt(sum(((.299*r + .587*g + .114*b) / 255 - luma)**2
                             for r,g,b in pixels) / len(pixels))
    target_contrast = c["composition"].get("contrast")
    if target_contrast is not None and abs(target_contrast - contrast) > .15:
        flags.append("contrast drift")
    events = [i/rate for i,d in enumerate(diffs) if d > .18 and (not i or diffs[i-1] <= .18)]
    spacing = (events[-1]-events[0])/(len(events)-1) if len(events)>1 and rate >= 2 else None
    if spacing and not .5 < spacing/c["beatSeconds"] < 2:
        flags.append("check pace against spoken beats")
    target = c["composition"].get("luma")
    if target is not None and abs(luma-target) > .2: flags.append("brightness drift")
    return dict(samples=len(raw)//size, meanPaletteDistance=round(distance, 2), luma=round(luma, 3),
                contrast=round(contrast,3), targetContrast=target_contrast,
                largeChangeSpacing=round(spacing,3) if spacing else None,
                targetLuma=target, meanFrameChange=round(sum(diffs)/len(diffs), 3) if diffs else None,
                targetBeatSeconds=c["beatSeconds"], sampleHz=round(rate, 3), review=flags)


def codevideo_pair(r, report=None, *, check_plan=False):
    """Validate a reference handoff or the shared pair against the fetched catalog."""
    try:
        catalog = jload(r.root / "codevideo/presets/index.json")
        if catalog["schema"] != "pidailey.catalog.v1":
            raise Err("Unknown Codevideo catalog version")
        if r.direct_intake():
            ids = r.state.get("creative", {}).get("presets", catalog["defaults"])
        else:
            if report is None:
                report = r.dir / r.step("01-reference")["report"]
                if not report.is_file() or file_sha256(report) != r.st("01-reference").get("report_sha256"):
                    raise Err("Codevideo reference report missing or changed")
            handoff = section(report.read_text(encoding="utf-8")) or ""
            lines = [line.strip() for line in handoff.splitlines() if line.strip().startswith("- Codevideo ")]
            match = re.fullmatch(r"- Codevideo ([0-9a-f]{40}) (motion-[0-9a-f]{16}) (style-[0-9a-f]{16})",
                                 lines[0]) if len(lines) == 1 else None
            if not match or match[1] == "0" * 40:
                raise Err("Include one verified Codevideo handoff from codevideo.learn under ## Handoff")
            ids = {"motion": match[2], "style": match[3]}
        if not isinstance(ids, dict) or set(ids) != {"motion", "style"}:
            raise Err("Expected both Codevideo presets")
        c = r.state.get("creative")
        if c and r.st("01-reference")["state"] =="done" and c.get("presets") != ids:
            raise Err("Pinned direction differs from receipt")
        if c and "presets" in c:
            rebuilt = direction(r.root, "saved", plan_controls(c), pinned=True)
            if any(c[k] != rebuilt[k] for k in ("caption", "beatSeconds", "zoom", "pan", "transitions")):
                raise Err("Pinned controls changed")
            if c["mode"] != "original" and c["composition"] != rebuilt["composition"]:
                raise Err("Composition estimates differ from the pinned style")
        else:
            for kind, key in ids.items():
                preset(r.root, catalog, kind, key)
        if r.reference_intake() and r.st("01-reference")["state"] == "done": r.pinned_style()
        if check_plan:
            plan = jload(r.dir / "art/plan.json")
            if c and (any(plan.get(k) != v for k, v in plan_controls(c).items()) or
                      any(not isinstance(plan.get(k), str) or not plan[k].strip() or len(plan[k]) > 150
                          for k in ("character", "environment"))):
                raise Err("Pin the brief's palette and captionPreset plus character and environment descriptions (1–150 characters) in art/plan.json")
            if c and not r.short_cycle() and r.st("06-art")["state"] == "done":
                approved = r.st("06-art").get("creative", {})
                if any(plan[k.lower()] != approved.get(k) for k in ("Character", "Environment")):
                    raise Err("Character or environment changed after art handoff")
            if plan.get("style") != "pidailey-ink-v1" or plan.get("presets") != ids or plan.get("format") != r.state["format"]:
                raise Err("art/plan.json must match this run's format, Pidailey Ink and both Codevideo preset IDs")
        return ids
    except (KeyError, TypeError, ValueError, AttributeError, OSError) as exc:
        raise Err(f"Cannot verify Codevideo files: {exc}") from exc

def context_files(r, sid):
    """Plan a packet from workflow and state alone. This never certifies readiness."""
    s = r.step(sid)
    run = f"runs/{r.name}"
    if not s.get("agent"): raise Err("Blocked / approval needed: manual agent assignment required")
    agent = s["agent"].split("/")[0].lower()
    inputs = {}
    for spec in s["inputs"]:
        dep, _, mode = spec.partition(":")
        if dep in r.steps:
            inputs[f"{run}/{r.steps[dep]['report']}"] = mode or "handoff"
    files = {
        "step": s["id"], "agent": s["agent"], "revision": r.state["revision"],
        "instructions": ["AGENTS.md", f"agents/{agent}.md", s["role_file"]],
        "skills": [f"skills/{k}/SKILL.md" for k in s["skills"]],
        "live": [f"{run}/state.json", f"{run}/artifacts.json"],
        "optional": ["memory/retention-lessons.md"],
        "inputs": inputs,
    }
    evidence = set()
    deps = set(s["deps"])
    if r.state.get('format') != 'clip' and (s['id'] == '01-reference' or r.state.get('creative')): files["presets"] = "codevideo/presets/index.json"
    if s['id'] != '01-reference':
        deps.add("01-reference")
    if r.reference_intake() and s["id"] != "01-reference":
        deps.add("01-reference")
        files["presets"]="codevideo/presets/index.json"
    if s["gate"]:
        deps.update(r.approval_reports(s["gate"]))
    if s["gate"] in ("render", "final"):
        files["evidence_trees"] = [f"{run}/art/", f"{run}/motion/"]
    if s["id"] in ("06-art", "08-motion", "09-render-qa") and r.state.get("format")!="clip" and "01-reference" in r.steps:
        deps.add("01-reference")
        files["presets"] = "codevideo/presets/index.json"
        if s["id"] != "06-art":
            evidence.add(f"{run}/art/plan.json")
    evidence.update(f"{run}/{r.steps[d]['report']}" for d in deps
                    if d in r.steps)
    if r.short_cycle():
        files["private_evidence_required"]=True
        if s["id"]=="04-upload": evidence.add(f"{run}/03-quality-check.md")
        if s["id"]=="02-voiceover":
            files["private_handoff_files"]=list(SHORT_DRAFT_FILES)
            files["inputs"]={};inputs=files["inputs"];files.pop("presets",None)
        elif s["id"] in ("01-reference","03-production"): files["instructions"].append("orchestrator/SHORT_MASTER.md")
    files["verify_only"] = sorted(evidence.difference(inputs))
    return files

def context_approval_evidence(r, s):
    """Latest relevant gate records for the visible packet, not authority."""
    relevant, visited, pending = set(), set(), [s["id"]]
    while pending:
        sid = pending.pop()
        if sid in visited:
            continue
        visited.add(sid)
        spec = r.steps[sid]
        if spec.get("gate"):
            relevant.add(spec["gate"])
        pending.extend(spec["deps"])
        pending.extend(i.split(":",1)[0] for i in spec["inputs"])
    if r.short_cycle(): relevant.update(("topic","storyline"))
    seen, out = set(), []
    for entry in reversed(r.state.get("approval_log", [])):
        gate = entry.get("gate")
        if gate in relevant and gate not in seen:
            seen.add(gate)
            out.append(entry)
    return list(reversed(out))


def context_artifacts(r, s):
    """Show only the selected role's media; keep full registry for checks."""
    if s["id"] in ("11-quality-check","12-upload","04-upload"):
        # QA and uploader need the complete registered production evidence.
        return r.arts["artifacts"]
    kinds=set(s.get("needs",[]))|set(s.get("produces",[]))
    if s["id"]=="10-package":
        kinds.update(("thumbnail","final_video"))
    return [a for a in r.arts["artifacts"] if a["type"] in kinds]


def context(r, sid, known_policy=None):
    s = r.step(sid); R = r.root
    if not s.get("agent"): raise Err("Blocked / approval needed: manual agent assignment required")
    policy = R / "AGENTS.md"
    raw_policy = policy.read_bytes()
    policy_sha = hashlib.sha1(b"blob %d\0" % len(raw_policy) + raw_policy).hexdigest()
    policy_text = (f"Using previously read AGENTS.md ({known_policy})."
                   if known_policy and known_policy == policy_sha
                   else raw_policy.decode("utf-8"))
    approval_evidence = context_approval_evidence(r,s)
    if r.short_cycle() and s["id"]=="02-voiceover":
        return "\n".join([f"# Task packet: {r.name} / {s['id']} ({s['agent']})",
            f"State revision {r.state['revision']}. Blockers: {'; '.join(r.blockers(s)) or 'none'}",
            "Use only the exact four approved private handoff files. Do not access or re-analyze the original reference.",
            "Approved private draft proof: "+json.dumps(r.state["short_review"].get("draft"),ensure_ascii=False),
            policy_text,(R/s["role_file"]).read_text(encoding="utf-8")])+"\n"
    fmt = r.state.get("format","short")
    format_note = r.wf["formats"][fmt]["note"]
    out = [f"# Task packet: {r.name} / {s['id']} ({s['agent']})", f"State revision {r.state['revision']}. Blockers: {'; '.join(r.blockers(s)) or 'none'}",
           f"Topic: {r.state.get('topic','')}\nBrief: {r.state.get('brief','')}\nApprovals: {json.dumps(r.state['approvals'])}\nRender backend: {r.state.get('render_backend', 'not recorded') if r.render_step()['gate'] else 'internal (clip)'}\nLatest relevant approval evidence (current statuses above): {json.dumps(approval_evidence, ensure_ascii=False)}",
           policy_text, f"## Format\n{format_note} Target minutes: {r.state.get('minutes') or 'not set'}.", f"## Deliverable ({s['report']})\n{s['done']}"]
    if r.state.get("creative"):
        out.insert(3, creative_brief(r))
        if s["id"] in ("10-package", "11-quality-check", "12-upload"):
            review = [a.get("qa", {}).get("style") for a in r.arts["artifacts"] if a["type"] == "final_video" and a.get("verified")]
            out.append("## Decoded style measurements\n" + json.dumps(review))
    if s['id'] == '01-reference':
        out.append("## Intake choice\n"+json.dumps(r.state["intake"],ensure_ascii=False)+"\nSource: "+str(r.state.get("reference") or "topic")+".")
    if (s['id'] in ('06-art', '08-motion', '09-render-qa') and '01-reference' in r.steps and (r.state.get('format') != 'clip') and r.satisfied('01-reference')):
        try: out.append("## Required Codevideo presets for art/plan.json\n" + json.dumps(plan_controls(r.state["creative"]) if r.state.get("creative", {}).get("presets") else {"presets": codevideo_pair(r)}))
        except Err as exc: out.append(f"Codevideo blocked. {exc}")
    if r.short_cycle() and s["id"] in ("01-reference","03-production") and (R/"orchestrator/SHORT_MASTER.md").is_file(): out.append((R/"orchestrator/SHORT_MASTER.md").read_text(encoding="utf-8"))
    out.append((R / s["role_file"]).read_text(encoding="utf-8").strip())
    if r.st(s["id"]).get("note"): out.append("## Note\n" + r.st(s["id"])["note"])
    for spec in s["inputs"]:
        dep, _, mode = spec.partition(":")
        p = r.dir / r.step(dep)["report"]
        if not p.exists(): out.append(f"## From {dep}\n(missing report)"); continue
        t = p.read_text(encoding="utf-8")
        body = t if mode == "full" else section(t) or t
        out.append(f"## From {dep}\n{body.strip()}")
    arts = context_artifacts(r, s)
    if arts: out.append("## Artifacts\n" + "\n".join(f"- {a['type']} {a['file']} verified={a.get('verified',False)} duration={a.get('duration')} at {a.get('location')}" for a in arts))
    if s["skills"]:
        out.append("## Skills (load on demand; cache by SHA)\n" + "\n".join(f"- skills/{k}/SKILL.md {git_blob(R/'skills'/k/'SKILL.md')[:12]}" for k in s["skills"]))
    lessons = R / "memory" / "retention-lessons.md"
    if lessons.exists():
        hits = [l for l in lessons.read_text(encoding="utf-8").splitlines() if l.startswith("- ")][-5:]
        if hits: out.append("## Recent lessons\n" + "\n".join(hits))
    return "\n\n".join(out) + "\n"

def handoff_line(r, s):
    # The effective spec was resolved from the current validated run state.
    # Never substitute a recommendation, historical default or completing agent.
    if not s.get("agent"): raise Err("No verified agent assignment for handoff")
    return f'Please go to {s["agent"]} for {s["role"]} (run {r.name}, step {s["id"]}).'


def owner_assignment_line(r, s):
    return f'Owner assignment required for {s["role"]} (run {r.name}, step {s["id"]}).'


def manual_handoff_blockers(r):
    """Only the immediate frontier, not a wall of downstream dependencies."""
    lines = []
    for s in r.steps.values():
        sid = s["id"]
        if r.st(sid)["state"] != "pending" or not all(r.satisfied(d) for d in s["deps"]):
            continue
        if not s.get("agent"):
            lines.append(owner_assignment_line(r, s))
            continue
        blockers = r.blockers(s)
        gate_waiting = s["gate"] and not r.gate_approved(s)
        other = [b for b in blockers if not b.startswith("owner approval '")]
        if gate_waiting and not other:
            # Render and upload agents must obtain their actual owner gate
            # before claiming. Preserve this special handoff (not readiness).
            if sid == "09-render-qa":
                lines.append(handoff_line(r, s) + " Owner must choose Internal Hardware or Google Colab before claim/render.")
            elif sid == "12-upload":
                lines.append(handoff_line(r, s) + " Final approval is asked there.")
            else:
                lines.append(f"Blocked / approval needed: {r.wf['gates'][s['gate']]}.")
                lines.append("After approval: " + handoff_line(r, s))
        elif blockers:
            lines.append(f"Blocked: {s['role']} ({sid}, assigned to {s['agent']}): " + "; ".join(blockers))
    if lines:
        return "\n".join(lines)
    active = []
    for sid, s in r.steps.items():
        step = r.st(sid)
        if step["state"] == "claimed":
            active.append(f"In progress: {s['agent']} — {s['role']} ({sid}).")
        elif step["state"] == "blocked":
            active.append(f"Blocked: {s['role']} ({sid}, assigned to {s['agent']}).")
    if active:
        return "\n".join(active)
    # A valid DAG normally has a ready or blocked frontier; report its first
    # actual unresolved dependency rather than fabricate a next agent.
    for s in r.steps.values():
        if r.st(s["id"])["state"] == "pending":
            return f"Blocked: {s['id']}: " + "; ".join(r.blockers(s))
    return None


def handoff(r):
    if r.short_cycle():
        if r.st("04-upload")["state"]=="done":
            return "Run complete." if r.gate_approved({"gate":"final"}) and r.short_qa_current() else "Publication recorded; evidence changed. Reconcile actual channel result; never post again."
        if r.st("04-upload").get("claimed_at"):
            return "Upload in progress or requires channel reconciliation. Never repeat uncertain publication."
        if r.st("01-reference")["state"]=="claimed":
            if not r.short_reference_current(): return "Reference stage in progress: verify actual reference or explicit original direction before topic review."
            if not r.state["intake"]["topic_confirmed"]: return "Blocked / approval needed: confirm topic after reference review."
            if not r.gate_approved({"gate":"topic"}): return "Blocked / approval needed: owner topic approval."
            if not r.gate_approved({"gate":"storyline"}): return "Blocked / approval needed: approve exact private draft and storyline."
        ready=[handoff_line(r,s) for s in r.available()]
        return "\n".join(ready) if ready else manual_handoff_blockers(r) or "Blocked: review Short evidence."
    if r.direct_intake() and r.state["intake"]["source_kind"]=="topic" and not r.state["intake"]["topic_confirmed"]:
        return "Blocked / approval needed: confirm the new original/manual topic before completing intake."
    if r.intake() and r.satisfied("01-reference") and not r.state["intake"].get("topic_confirmed"):
        if r.reference_intake():
            try: r.pinned_style()
            except Err as exc: return "Blocked: "+str(exc)
        prompt = "Blocked / approval needed: ask for the explicit topic; confirm it after direction/reference review."
        research = r.step("02-research")
        if not research.get("agent"):
            return prompt + "\n" + owner_assignment_line(r, research)
        other = [b for b in r.blockers(research) if not b.startswith("explicit topic confirmation required")]
        if r.st(research["id"])["state"] != "pending" or other:
            return prompt + f"\n{research['agent']} is assigned to {research['role']}; " + ("; ".join(other) if other else "review current step state") + "."
        return prompt + "\nAfter topic confirmation: " + handoff_line(r, research)
    lines = [handoff_line(r, s) for s in r.available()]
    if lines: return "\n".join(lines)
    blocked = manual_handoff_blockers(r)
    if blocked: return blocked
    if r.st('12-upload')['state'] == 'done' and (not r.gate_approved(r.step('12'))):
        return "Upload recorded; final approval evidence changed. Reconcile the actual channel result before finishing; never post again."
    return "Run complete." if r.gate_approved(r.step("12")) else f"Blocked / approval needed: {r.wf['gates']['final']}"

def validate(root):
    root = Path(root); errors, warns = [], []
    wf = definition(root); ids = [s["id"] for s in wf["steps"]]; seen = set()
    if "short_cycle" in wf:
        try:
            short=definition(root,SHORT_SCHEMA)
            for spec in short["steps"]:
                if not (root/spec["role_file"]).is_file(): errors.append(f"missing {spec['role_file']}")
                for k in spec["skills"]:
                    if not (root/"skills"/k/"SKILL.md").is_file(): errors.append(f"missing skill {k}")
        except (Err,KeyError,TypeError,ValueError) as exc: errors.append(str(exc))
    try: manual_policy.configured(wf)
    except ValueError as exc: errors.append(str(exc))
    if len(ids)!=len(set(ids)):errors.append("duplicate workflow step ids")
    for s in wf["steps"]:
        if s.get("optional"): errors.append(f"{s['id']}: optional production stage is not allowed")
        for d in s["deps"]:
            if d not in seen: errors.append(f"{s['id']}: dependency {d} must precede it")
        seen.add(s["id"])
        if not (root / s["role_file"]).exists(): errors.append(f"missing {s['role_file']}")
        for k in s["skills"]:
            if not (root / "skills" / k / "SKILL.md").exists(): errors.append(f"missing skill {k}")
        if s["gate"] and s["gate"] not in wf["gates"]: errors.append(f"{s['id']}: unknown gate")
    for f in sorted((root / "runs").glob("*/state.json")):
        r = Run(root, f.parent.name).load()
        for kind in ("approval", "assignment"):
            for entry in r.state.get(kind+"_log", []):
                if not delegated_log_valid(entry, kind): errors.append(f"{r.name}: invalid {kind} authorization receipt")
        if set(r.state["steps"]) != set(r.steps): errors.append(f"{r.name}: step set differs"); continue
        for sid, v in r.state["steps"].items():
            if v["state"] not in ("pending", "claimed", "done", "blocked"): errors.append(f"{r.name}: bad state {sid}")
            if v['state'] in ('done', 'claimed') and any((not r.satisfied(d) for d in r.steps[sid]['deps'])):
                errors.append(f"{r.name}: {sid} has unfinished dependencies")
            if v["state"] == "claimed" and r.steps[sid]["gate"] == "render" and not r.gate_approved(r.steps[sid]):
                errors.append(f"{r.name}: {sid} claimed without render approval")
            if v["state"] == "done":
                report=r.dir / r.steps[sid]["report"]
                if not report.is_file(): errors.append(f"{r.name}: {sid} done without report")
                elif v.get('report_sha256') != file_sha256(report): errors.append(f"{r.name}: {sid} report changed or digest missing")
                if sid == '01-reference' and report.is_file():
                    try: intake_report(r, report.read_text(encoding="utf-8"))
                    except Err as exc: errors.append(f"{r.name}: {sid} {exc}")
                if sid == '06-art' or (sid == '01-reference' and r.state.get('creative')):
                    try: codevideo_pair(r, check_plan=sid=="06-art")
                    except Err as exc: errors.append(f"{r.name}: {sid} {exc}")
                g = r.steps[sid]["gate"]
                if not r.gate_approved(r.steps[sid]): errors.append(f"{r.name}: {sid} done without {g} approval")
                if r.short_cycle():
                    if sid=="01-reference" and (not r.short_reference_current() or not all(r.gate_approved({"gate":g}) for g in ("topic","storyline"))): errors.append(f"{r.name}: Short draft approval missing or stale")
                    if sid=="02-voiceover" and not r.short_media_current("narration"): errors.append(f"{r.name}: Short narration evidence missing or stale")
                    if sid in ("03-production","04-upload") and not r.short_qa_current(): errors.append(f"{r.name}: Short independent QA missing or stale")
                missing = [k for k in r.steps[sid].get("produces", []) if not r.ready(k)]
                if missing: warns.append(f"{r.name}: {sid} done but unverified: {', '.join(missing)}")
        if not (r.dir / "STATUS.md").exists() or (r.dir / "STATUS.md").read_text(encoding="utf-8") != r.status():
            warns.append(f"{r.name}: STATUS.md stale (run: workflow.py status --write)")
        # Agent lock checks use the already validated run rather than reread
        # and reverify the same files, manifest and receipts a second time.
        st, name = r.state, r.name
        owner = {sid: s["agent"] for sid, s in r.steps.items()}
        start=st.get("start_authorization",{})
        if st.get("started_by")!="Owner" or not isinstance(start.get("quote"),str) or not start["quote"].strip() or not start.get("at"): errors.append(f"{name}: Run initialization requires explicit owner authorization")
        for sid, v in st["steps"].items():
            if v["state"] in ("claimed", "done", "blocked") and sid in owner:
                a = str(v.get("agent", "")).lower()
                if not owner[sid] or not agent_matches(owner[sid],a) and (a or v["state"] != "blocked"): errors.append(f"{name}: {sid} held by '{a}', belongs to {owner[sid] or 'Unassigned'}")
    return errors, warns

def private_short_path(r,value,*,directory=False,maximum=None):
    if not value: raise Err("authorized private Short evidence path required outside checkout")
    p=Path(value)
    if p.is_symlink() or p.resolve().is_relative_to(r.root.resolve()) or (not p.is_dir() if directory else not p.is_file()):
        raise Err("Short evidence must be private and outside the repository")
    if not directory and (not p.stat().st_size or maximum and p.stat().st_size>maximum):
        raise Err("invalid private Short evidence size")
    return p.resolve()

def private_short_json(p):
    def unique(pairs):
        out={}
        for k,v in pairs:
            if k in out: raise Err("duplicate field in private Short evidence")
            out[k]=v
        return out
    def nonfinite(_): raise Err("invalid nonfinite private Short evidence")
    raw=p.read_bytes()
    return json.loads(raw.decode("utf-8"),object_pairs_hook=unique,parse_constant=nonfinite),hashlib.sha256(raw).hexdigest()

def short_contract_module():
    try:
        if __package__: from . import short_contract
        else: import short_contract
        return short_contract
    except ImportError: raise Err("Short private validation tools unavailable") from None

def short_draft(r,path):
    p=private_short_path(r,path,directory=True)
    for name in SHORT_DRAFT_FILES:
        private_short_path(r,p/name,maximum=2*1024*1024)
    return p,short_contract_module().validate_draft(p)

def record_short_reference(r,x,verifier):
    if not r.short_cycle(): raise Err("Short reference checkpoint requires new Short schema")
    check_agent(r.steps["01-reference"],x.agent)
    if r.st("01-reference")["state"]!="claimed" or r.state["short_review"].get("reference"):
        raise Err("claim reference first; recover to change a pinned checkpoint")
    src=Path(x.report)
    if src.is_symlink() or not src.is_file() or src.stat().st_size>128*1024: raise Err("bounded public-safe intake report required")
    body=src.read_text(encoding="utf-8");intake_report(r,body)
    record={"report_sha256":file_sha256(src),"analysis_sha256":None}
    if r.reference_intake():
        evidence=private_short_path(r,x.analysis_evidence,maximum=4*1024*1024)
        data,analysis_sha=private_short_json(evidence)
        if not isinstance(data,dict) or data.get("source_url")!=r.state["reference"] or data.get("source_access")!="verified" or data.get("actual_media_processed") is not True:
            raise Err("Reference access/processing must be verified, not inferred")
        taxonomy=short_contract_module().validate_findings(data.get("findings"))
        if not (taxonomy["labels"]["MEASURED"] or taxonomy["labels"]["OBSERVED"]):
            raise Err("actual measured or observed evidence required; unavailable-only is not verified analysis")
        if not re.search(r"(?m)^- Rights: \S.+$",section(body) or ""):
            raise Err("Public-safe reference report requires actual rights/limitations")
        pair=codevideo_pair(r,src);selected=direction(r.root,"reference",learned=pair)
        receipt=re.search(r"(?m)^- Codevideo ([0-9a-f]{40}) ",section(body) or "")
        if not receipt: raise Err("Verified current Codevideo publication receipt required")
        try: selected["style_manifest"]=style_manifest.build(r.root,pair,receipt[1],file_sha256(src),verifier=verifier)
        except (ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError): raise Err("Cannot verify current reference publication and exact style records") from None
        if file_sha256(evidence)!=analysis_sha: raise Err("private reference evidence changed during review")
        r.state["creative"]=selected;record["analysis_sha256"]=analysis_sha
    else:
        if x.analysis_evidence: raise Err("original topic route must not fabricate reference findings")
        codevideo_pair(r)
    write(r.dir/"01-reference.md",body);r.state["short_review"]["reference"]=record
    if not r.short_reference_current(): raise Err("reference checkpoint changed before save")
    r.save();print(handoff(r))

def record_short_voice_review(r,x,stamp,rev):
    if not r.short_cycle(): raise Err("independent voice review applies only to Short schema")
    check_agent(r.steps["03-production"],x.agent)
    if r.st("03-production")["state"]!="claimed" or r.blockers(r.steps["03-production"]) or r.st("04-upload").get("claimed_at"):
        raise Err("independent voice review requires current claimed production before upload")
    d,proof=short_draft(r,x.draft_dir)
    if proof!=r.state["short_review"].get("draft"): raise Err("approved private draft changed")
    audio=private_short_path(r,x.audio_path)
    alignment=private_short_path(r,x.alignment_path,maximum=4*1024*1024)
    review=private_short_path(r,x.review,maximum=128*1024)
    mod=short_contract_module()
    receipt=mod.validate_observed_review(d,audio,alignment,review)
    n=next(a for a in r.arts["artifacts"] if a["type"]=="narration" and a.get("verified"))
    if {k:v for k,v in receipt.items() if k!="report_sha256"}!=n["short_contract"] or receipt["report_sha256"]!=file_sha256(review):
        raise Err("independently reviewed audio differs from approved verified narration")
    if r.state["short_review"].get("qa"): raise Err("QA already reviewed; owner recovery required before replacing voice review")
    r.state["short_review"]["voice"]={"audio_sha256":receipt["audio_sha256"],"alignment_sha256":receipt["alignment_sha256"],
        "report_sha256":receipt["report_sha256"],"reviewer":"ChatGPT","revision":rev,"at":stamp}
    r.save();print(handoff(r))

def record_short_qa(r,x,stamp,rev):
    if not r.short_cycle(): raise Err("Short QA requires new Short schema")
    if not x.owner_authorized or not x.quote.strip() or rev is None: raise Err("independent owner-reviewed QA and current revision required")
    if r.st("03-production")["state"]!="claimed" or r.st("04-upload")["state"]!="pending" or r.st("04-upload").get("claimed_at"):
        raise Err("independent QA must precede any upload claim")
    if r.blockers(r.steps["03-production"]) or not r.short_voice_current() or not all(r.ready(k) for k in ("thumbnail","timestamps","final_video")) or not all(r.short_media_current(k) for k in ("timestamps","final_video")):
        raise Err("verified current production media and measured narration evidence required")
    pr=r.dir/"03-production.md"
    if not pr.is_file() or pr.is_symlink() or not section(pr.read_text(encoding="utf-8")): raise Err("public-safe production report required before QA")
    src=Path(x.report)
    if not src.is_file() or src.is_symlink() or src.stat().st_size>128*1024: raise Err("bounded independent QA report required")
    body=src.read_text(encoding="utf-8")
    video=next(a for a in r.arts["artifacts"] if a["type"]=="final_video" and a.get("verified"))
    for label,value in (("Verdict","PASS"),("Style review","PASS"),("Audio review","PASS"),("Caption sync","PASS"),("Independent reviewer",x.reviewer),("Final video SHA256",video["sha256"])):
        if re.findall(r"(?m)^"+re.escape(label)+r": (.*)$",body)!=[value]: raise Err("independent QA report missing exact "+label)
    if not re.search(r"(?m)^Style evidence: \S.+$",body): raise Err("actual audiovisual/style review evidence required")
    write(r.dir/"03-quality-check.md",body)
    r.state["short_review"]["qa"]={"report_sha256":file_sha256(r.dir/"03-quality-check.md"),"scope_sha256":r.short_scope("qa"),
                                    "quote_sha256":manual_policy.hash_text(x.quote.strip()),"reviewer":x.reviewer,"at":stamp,"revision":rev}
    r.save();print(handoff(r))

def check_short_upload_report(r,body,evidence):
    # The actual connector result is reviewed privately by the assigned
    # uploader; public metadata binds its receipt without exposing private IDs.
    def label(name):
        v=re.findall(r"(?m)^"+re.escape(name)+r": (.+)$",body)
        if len(v)!=1: raise Err("actual publication readback required: "+name)
        return v[0].strip()
    evidence=private_short_path(r,evidence,maximum=128*1024)
    receipt,receipt_sha=private_short_json(evidence);video=next(a for a in r.arts["artifacts"] if a["type"]=="final_video" and a.get("verified"))
    if not isinstance(receipt,dict) or receipt.get("connector_readback")!="verified" or not re.fullmatch(r"[A-Za-z0-9_-]{11}",str(receipt.get("video_id",""))) or receipt.get("media_sha256")!=video["sha256"]:
        raise Err("actual authorized connector readback and exact media digest required")
    mode=r.state["publication"]["mode"];actual=label("Visibility")
    if receipt.get("visibility")!=actual or mode=="private" and actual!="private" or mode=="now" and actual!="public" or mode=="schedule" and actual!="private":
        raise Err("publication visibility differs from exact owner approval")
    if mode=="schedule":
        if receipt.get("scheduled_at")!=r.state["publication"]["at"] or label("Scheduled at")!=r.state["publication"]["at"]: raise Err("schedule differs from exact owner approval")
        observed=receipt.get("scheduled_created_at")
    else:
        observed=label("Published at")
        if receipt.get("published_at")!=observed: raise Err("publication time differs from verified connector readback")
    try:
        claimed=r.st("04-upload")["claimed_at"]
        if not isinstance(observed,str) or not isinstance(claimed,str): raise ValueError()
        when=dt.datetime.fromisoformat(observed.replace("Z","+00:00"))
        claim=dt.datetime.fromisoformat(claimed.replace("Z","+00:00"))
        if (when.tzinfo is None or when.utcoffset() is None or claim.tzinfo is None or claim.utcoffset() is None
            or when>now()+dt.timedelta(minutes=5)): raise ValueError()
    except (ValueError,TypeError,KeyError): raise Err("actual publication or schedule creation time and current claim with timezone required") from None
    if when<claim: raise Err("publication receipt predates the current authorized upload claim")
    if label("Connector receipt SHA256")!=receipt_sha or file_sha256(evidence)!=receipt_sha or label("Connector readback")!="VERIFIED":
        raise Err("exact authorized connector receipt digest required")
    if mode=="now":
        url=label("YouTube URL")
        if public_reference(url)!=url or url.rsplit("=",1)[-1]!=receipt["video_id"]: raise Err("public YouTube URL differs from verified connector readback")
    elif receipt["video_id"] in body or re.search(r"https?://",body):
        raise Err("private or scheduled video ID/URL must remain outside public report")

def approve_short(r,x,stamp,rev):
    if not x.owner_authorized or not x.quote.strip() or rev is None:
        raise Err("owner exact approval words and current revision required")
    gate=x.gate
    if gate not in ("topic","storyline","render","final") or x.reference or x.backend is not None and gate!="render" or x.publish_at and gate!="final" or x.draft_dir and gate!="storyline":
        raise Err("invalid Short approval inputs")
    if x.delegated_full and gate!="render": raise Err("delegated Full Access approval limited to render choice")
    if not r.short_reference_current() or not r.state["intake"]["topic_confirmed"]:
        raise Err("verified current intake and explicit topic required")
    if gate in ("topic","storyline"):
        if r.st("01-reference")["state"]!="claimed": raise Err("review topic and storyline within claimed reference stage")
        if gate=="storyline":
            if not r.gate_approved({"gate":"topic"}): raise Err("owner topic approval pending")
            _,proof=short_draft(r,x.draft_dir)
            if r.state["short_review"].get("draft") and r.state["short_review"]["draft"]!=proof:
                raise Err("approved draft changed; owner recovery required before replacing it")
            r.state["short_review"]["draft"]=proof
    else:
        if not all(r.gate_approved({"gate":g}) for g in ("topic","storyline")):
            raise Err("approved exact current topic and storyline required")
        if gate=="render":
            if x.backend not in RENDER_BACKENDS or r.st("02-voiceover")["state"]!="done" or r.st("03-production")["state"] not in ("pending","blocked") or r.st("03-production").get("claimed_at") or not r.short_media_current("narration"):
                raise Err("verified voice and owner backend choice required before production claim/render")
            voice=r.dir/"02-voiceover.md"
            if not voice.is_file() or file_sha256(voice)!=r.st("02-voiceover").get("report_sha256"): raise Err("voice report changed")
            r.state["render_backend"]=x.backend
        else:
            if r.st("03-production")["state"]!="done" or r.st("04-upload")["state"] not in ("pending","blocked") or r.st("04-upload").get("claimed_at") or not r.short_qa_current() or not r.gate_approved({"gate":"render"}):
                raise Err("actual independent QA and exact render approval required before upload claim")
            quote=x.quote.strip()
            if x.publish_at:
                try: scheduled=dt.datetime.fromisoformat(x.publish_at.replace("Z","+00:00"))
                except ValueError: raise Err("schedule requires ISO date/time with timezone") from None
                if scheduled.tzinfo is None or scheduled.utcoffset() is None or scheduled<=now() or x.publish_at not in quote or "schedule" not in quote.lower():
                    raise Err("owner must confirm exact future scheduled date/time and timezone")
                r.state["publication"]={"mode":"schedule","at":x.publish_at}
            elif re.fullmatch(r"(?:yes[ ,]+)?(?:please[ ,]+)?upload now[.!]?",quote,re.I): r.state["publication"]={"mode":"now"}
            elif re.fullmatch(r"(?:yes[ ,]+)?(?:please[ ,]+)?upload now[, ]+private[.!]?",quote,re.I): r.state["publication"]={"mode":"private"}
            else: raise Err("final approval must explicitly say upload now, upload now, private, or authorize exact schedule")
    entry={"gate":gate,"quote":x.quote.strip(),"at":stamp,"revision":rev,"scope_sha256":r.approval_scope(gate,x.backend),**delegated_evidence(x,"render_backend",x.backend,rev)}
    if gate=="render": entry["backend"]=x.backend
    r.state["approvals"][gate]="approved";r.state.setdefault("approval_log",[]).append(entry);r.save();print(handoff(r))

def complete_short(r,x,s,v,stamp):
    sid=s["id"];p=r.dir/s["report"];src=Path(x.report) if x.report else p
    if not src.is_file() or src.is_symlink() or src.stat().st_size>128*1024: raise Err("bounded public-safe stage report required")
    body=src.read_text(encoding="utf-8")
    if not section(body): raise Err("stage requires meaningful Handoff report")
    if sid=="01-reference":
        if not r.short_reference_current() or file_sha256(src)!=r.state["short_review"]["reference"]["report_sha256"] or not all(r.gate_approved({"gate":g}) for g in ("topic","storyline")):
            raise Err("pinned reference and approved private draft required")
    elif sid=="02-voiceover":
        if not r.short_media_current("narration"): raise Err("actual verified narration, draft and measured alignment required")
    elif sid=="03-production":
        if not r.short_qa_current() or not p.is_file() or file_sha256(p)!=file_sha256(src):
            raise Err("production requires current independent QA bound to exact report/media")
    elif sid=="04-upload":
        if not r.short_qa_current() or not r.gate_approved({"gate":"final"}): raise Err("publication evidence no longer current; reconcile actual channel result")
        check_short_upload_report(r,body,x.publication_evidence)
    if x.report and src.resolve()!=p.resolve(): write(p,body)
    v.update(state="done",updated=stamp,note=x.note,report_sha256=file_sha256(p))
    r.save();print(handoff(r))

def verify_short_artifact(r,x,kind,f):
    d,proof=short_draft(r,x.draft_dir)
    if proof!=r.state["short_review"].get("draft") or not r.gate_approved({"gate":"storyline"}):
        raise Err("private draft changed since owner approval")
    mod=short_contract_module()
    private_short_path(r,f)
    alignment=private_short_path(r,x.alignment_path or (f if kind=="timestamps" else None),maximum=4*1024*1024)
    if kind=="narration":
        return mod.validate_voice(d,f,alignment)
    audio=private_short_path(r,x.audio_path)
    n=next((a for a in r.arts["artifacts"] if a["type"]=="narration" and a.get("verified")),None)
    if not n or file_sha256(audio)!=n["sha256"] or not r.short_media_current("narration"):
        raise Err("private narration differs from the verified recording")
    if file_sha256(alignment)!=n["short_contract"]["alignment_sha256"]:
        raise Err("measured alignment differs from the verified recording")
    if kind=="timestamps":
        if file_sha256(f)!=file_sha256(alignment): raise Err("timestamps must be the exact verified private alignment")
        return mod.validate_voice(d,audio,alignment)
    return mod.validate_final(d,audio,f,alignment)

def main(argv=None, *, reference_verifier=None, render_head_verifier=None):
    p = argparse.ArgumentParser(prog="workflow.py", description=__doc__)
    p.add_argument("--root", default=str(Path(__file__).resolve().parents[1]))
    sub = p.add_subparsers(dest="cmd", required=True)
    cmds = {}
    for n in "init status next claim complete block approve validate context handoff release artifact finish reject reassign assign assignment-intent inspect recover skip-reference restore-checkpoint select-topic short-reference short-qa short-voice-review".split():
        c = cmds[n] = sub.add_parser(n)
        if n != "validate": c.add_argument("--run", required=True)
        if n in ("claim", "complete", "block", "context", "release", "reassign", "assign", "assignment-intent", "recover"): c.add_argument("--step", required=True)
        if n in ("claim", "complete", "block", "reassign", "assign", "assignment-intent", "short-reference","short-voice-review"): c.add_argument("--agent", required=True)
        if n in ("claim", "complete", "block", "approve", "release", "reassign", "assign", "assignment-intent", "reject", "recover", "skip-reference", "artifact", "restore-checkpoint", "finish", "select-topic", "next", "handoff","short-reference","short-qa","short-voice-review"): c.add_argument("--expect-revision", type=int)
        if n in ("init", "approve", "release", "finish", "reject", "reassign", "assign", "assignment-intent", "recover", "skip-reference", "restore-checkpoint", "select-topic","short-qa"): c.add_argument("--owner-authorized", action="store_true")
    cmds["init"].add_argument("--format", default="short", choices=["short", "clip", "video"]); cmds["init"].add_argument("--minutes", type=float); cmds["init"].add_argument("--topic", default=""); cmds["init"].add_argument("--brief", default=""); cmds["init"].add_argument("--agent", default="")
    packet = cmds["context"].add_mutually_exclusive_group()
    packet.add_argument("--files-only", action="store_true", help="list packet paths as JSON before fetching inputs, without checking readiness")
    packet.add_argument("--known-policy", metavar="BLOB_SHA", help="omit AGENTS.md only if its full Git blob SHA matches the policy already in context")
    cmds["init"].add_argument("--direction", choices=["saved", "reference", "original", "default"])
    cmds["init"].add_argument("--selection", type=Path)
    cmds["select-topic"].add_argument("--topic",required=True)
    cmds["select-topic"].add_argument("--quote",required=True)
    cmds["skip-reference"].add_argument("--direction",choices=["original","saved","default"])
    cmds["skip-reference"].add_argument("--selection",type=Path)
    cmds["short-reference"].add_argument("--report",required=True)
    cmds["short-reference"].add_argument("--analysis-evidence")
    for flag in ("draft-dir","audio-path","alignment-path","review"): cmds["short-voice-review"].add_argument("--"+flag,required=True)
    cmds["short-qa"].add_argument("--report",required=True)
    cmds["short-qa"].add_argument("--reviewer",choices=("Owner","Claude"),required=True)
    cmds["short-qa"].add_argument("--quote",required=True)
    cmds["approve"].add_argument("--draft-dir")
    cmds["init"].add_argument("--reference", help="optional public YouTube visual reference")
    cmds["approve"].add_argument("--reference", help="optional public YouTube visual reference at topic selection")
    cmds["restore-checkpoint"].add_argument("--state",required=True,help="historical state.json from this run")
    cmds["restore-checkpoint"].add_argument("--artifacts",required=True,help="historical artifacts.json from the same revision")
    for name in ("recover","skip-reference","restore-checkpoint"):
        cmds[name].add_argument("--quote", required=True, help="owner's exact authorization")
        cmds[name].add_argument("--reason", required=True)
    cmds["status"].add_argument("--write", action="store_true")
    cmds["approve"].add_argument("--gate", required=True)
    cmds["approve"].add_argument("--quote", default="", help="owner's exact approval words or delegated Console receipt")
    for name in ("approve", "reassign"):
        cmds[name].add_argument("--delegated-full", action="store_true", help="verified delegated Full Access Console confirmation; render/reassign only")
    cmds["approve"].add_argument("--backend", choices=RENDER_BACKENDS, help="required for --gate render; Internal Hardware or Google Colab")
    cmds["approve"].add_argument("--publish-at", help="exact owner-confirmed ISO date/time with timezone for scheduled final approval")
    cmds["complete"].add_argument("--publication-evidence",help="private actual connector readback for new Short upload only")
    cmds["complete"].add_argument("--report", help="file to install as the step report")
    cmds["complete"].add_argument("--note", default="")
    cmds["block"].add_argument("--reason", required=True)
    cmds["release"].add_argument("--force", action="store_true")
    cmds["reassign"].add_argument("--quote", required=True, help="owner's exact approval words or delegated Console receipt")
    cmds["init"].add_argument("--quote", default="", help="exact owner authorization for new run")
    for name in ("assign","assignment-intent"):
        cmds[name].add_argument("--quote", required=True, help="exact owner or structured Full Access authorization")
        cmds[name].add_argument("--expect-head", required=True, help="exact reviewed canonical source SHA")
        cmds[name].add_argument("--mode", choices=(manual_policy.CAPABILITY,manual_policy.MANUAL_EXTERNAL),
                                default=manual_policy.CAPABILITY, help="manual_external never authorizes automatic dispatch; use --agent Unassigned only in this mode")
    cmds["assign"].add_argument("--receipt-file", required=True, help="private signed receipt for the selected mode, outside repository")
    cmds["reject"].add_argument("--reason", required=True)
    cmds["reject"].add_argument("--quote",help="exact owner authorization required for Short rerender")
    a = cmds["artifact"]; a.add_argument("action", choices=["add", "verify"]); a.add_argument("--agent", required=True); a.add_argument("--id", required=True)
    a.add_argument("--type"); a.add_argument("--file"); a.add_argument("--location"); a.add_argument("--source", default=""); a.add_argument("--license", default="")
    a.add_argument("--duration", type=float); a.add_argument("--path", help="local copy to verify"); a.add_argument("--by", default=""); a.add_argument("--render-provenance", help="private signed Better Colab MCP output receipt outside checkout")
    for flag in ("draft-dir","audio-path","alignment-path"): a.add_argument("--"+flag)
    x = p.parse_args(argv)
    try:
        if x.cmd == "validate":
            e, w = validate(x.root)
            for d in sorted(Path(x.root).glob("runs/*/")):
                if not (d / "state.json").is_file(): continue
                q=Run(x.root,d.name).load()
                e += [f"{d.name}: {i} done but '{k}' not verified" for i,s in q.steps.items()
                      if q.state["steps"].get(i,{}).get("state")=="done" for k in s.get("produces",[]) if not q.ready(k)]
            for m in w: print("WARN", m)
            for m in e: print("ERROR", m)
            print(f"{len(e)} errors, {len(w)} warnings"); return 1 if e else 0
        r = Run(x.root, x.run)
        if x.cmd == "init":
            if r.dir.exists(): raise Err("run exists")
            if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}",r.name) or r.name.startswith("draft-"): raise Err("new run name must be a safe non-draft ASCII slug")
            if x.minutes is not None and (x.format != "video" or not 0 < x.minutes <= 20): raise Err("--minutes is for video only, up to 20")
            ref=public_reference(x.reference)
            if x.format=="short" and "short_cycle" in r.wf:
                r.wf=definition(r.root,SHORT_SCHEMA)
            r.use(x.format)
            manual_policy.configured(r.wf)
            if not x.owner_authorized or not x.quote.strip() or x.agent:
                raise Err("Run initialization requires exact owner authorization; omit --agent (all layers unassigned)")
            r.state={"started_by":"Owner","format":x.format,"minutes":x.minutes,"version":r.wf["version"],"run":r.name,"topic":x.topic.strip(),"brief":x.brief,"revision":0,
                     "approvals":{g:"pending" for g in r.wf["gates"] if g!="render" or x.format!="clip"},
                     "steps":{sid:{"state":"pending"} for sid in r.steps},
                     "manual_assignments":{sid:None for sid in r.steps},
                     "start_authorization":{"quote":x.quote.strip(),"at":now().isoformat()}}
            if r.short_cycle(): r.state["short_review"]={}
            if x.format=="clip":
                if x.direction or x.selection: raise Err("Clips use their own source intake")
                source_kind="clip_source" if ref else "topic"
            else:
                mode=x.direction or ("reference" if ref else None)
                if bool(ref)!=(mode=="reference") or (ref and x.selection):
                    raise Err("Supply --reference URL for reference mode only, without --selection")
                if mode=="reference" and x.topic.strip():
                    raise Err("Ask for the topic after verified reference style publication")
                r.state["creative"]=direction(r.root,mode,jload(x.selection) if x.selection else None)
                source_kind="reference" if ref else "topic"
            r.state["intake"]={"version":2,"source_kind":source_kind,
                               "topic_confirmed":bool(x.topic.strip()),"direction_authorized":x.quote.strip()}
            if x.topic.strip(): r.state["intake"]["topic_quote"]=x.quote.strip()
            if ref: r.state["reference"]=ref
            if not ref and not r.state["intake"]["topic_confirmed"]:
                raise Err("Confirm an original/manual topic before initializing an intake without a reference/source")
            r.use(x.format);r.check_intake()
            # Reserve only after every input/creative choice is validated.
            # The earlier existence check is advisory: another initializer may
            # have created this ID in the meantime. Never overwrite its state.
            try:
                r.dir.mkdir(parents=True, exist_ok=False)
            except FileExistsError:
                raise Err("run exists") from None
            except OSError:
                raise Err("cannot reserve run directory") from None
            try:
                r.arts = {"artifacts": []}
                jdump(r.dir / "artifacts.json", r.arts)
                r.save("init")
            except (OSError, Err, ValueError, TypeError, KeyError):
                raise Err("run initialization incomplete; preserve the reserved directory and reconcile before retrying") from None
            print(r.dir); return 0
        r.load()
        rev = getattr(x, "expect_revision", None)
        lock = r.dir / ".lock"
        mutating = x.cmd in ("claim", "complete", "block", "approve", "release", "artifact", "finish", "reject", "reassign", "assign", "recover", "skip-reference", "restore-checkpoint", "select-topic","short-reference","short-qa","short-voice-review")
        r.action = x.cmd
        if mutating:
            try: os.close(os.open(lock, os.O_CREAT | os.O_EXCL))
            except FileExistsError: raise Err("run is locked by another process")
        try:
            if mutating: r.load()
            if rev is not None and rev != r.state["revision"]: raise Err(f"stale state: revision is {r.state['revision']}")
            if x.cmd in ('finish', 'reject', 'reassign', 'release') and rev is None: raise Err("Owner action needs --expect-revision from fresh state")
            if (x.cmd == 'claim' or x.cmd == 'complete') and rev is None: raise Err("Claim/completion requires --expect-revision from fresh state")
            stamp = now().isoformat()
            if r.short_cycle() and mutating and rev is None: raise Err("Short mutation requires exact current revision")
            if x.cmd=="short-reference": record_short_reference(r,x,reference_verifier)
            elif x.cmd=="short-qa": record_short_qa(r,x,stamp,rev)
            elif x.cmd=="short-voice-review": record_short_voice_review(r,x,stamp,rev)
            elif x.cmd == "status":
                if x.write: write(r.dir / "STATUS.md", r.status())
                print(r.status())
            elif x.cmd in ("next", "handoff"): print(handoff(r))
            elif x.cmd == "inspect": print(json.dumps(r.inspect(),indent=1,ensure_ascii=False))
            elif x.cmd=="select-topic":
                if not r.intake() or not x.owner_authorized or rev is None or not x.quote.strip() or not x.topic.strip():
                    raise Err("new intake topic requires exact owner authorization, topic and current revision")
                allowed=(r.st("01-reference")["state"] in ("pending","claimed","blocked") and (r.short_reference_current() if r.reference_intake() else True)) if r.short_cycle() else (r.st("02-research")["state"]=="pending" and (r.satisfied("01-reference") or r.direct_intake() and r.st("01-reference")["state"] in ("pending","claimed","blocked")))
                if r.state["intake"].get("topic_confirmed") or not allowed:
                    raise Err("Confirm topic once, only after direction/reference review and before research")
                if r.reference_intake(): r.pinned_style()
                r.state["topic"]=x.topic.strip(); r.state["intake"].update(topic_confirmed=True,topic_quote=x.quote.strip())
                r.save(); print(handoff(r))
            elif x.cmd in ("recover","skip-reference","restore-checkpoint"):
                if not x.owner_authorized or not x.quote.strip() or not x.reason.strip() or rev is None:
                    raise Err("owner authorization, exact quote, reason and --expect-revision required")
                if x.cmd=="recover":
                    r.recover(r.step(x.step)["id"],stamp,x.quote.strip(),x.reason.strip())
                elif x.cmd=="restore-checkpoint":
                    files=[Path(x.state),Path(x.artifacts)]
                    if any(not p.is_file() or p.stat().st_size>4*1024*1024 for p in files):
                        raise Err("checkpoint needs valid bounded historical state/artifact files")
                    r.restore_checkpoint(jload(files[0]),jload(files[1]),stamp,x.quote.strip(),x.reason.strip())
                else:
                    if not r.reference_intake(): raise Err("reference branch is not applicable")
                    if (r.short_cycle() and r.state["short_review"].get("reference") or not r.short_cycle() and r.st("06-art")["state"]!="pending") or r.st("01-reference")["state"] not in ("pending","claimed","blocked"):
                        raise Err("cannot waive reference after art starts or reference finished")
                    if not x.direction: raise Err("Choose an explicit non-reference direction; no fallback on reference failure")
                    r.state["creative"]=direction(r.root,x.direction,jload(x.selection) if x.selection else None)
                    r.state["intake"].update(direction_authorized=x.quote.strip(),topic_confirmed=False,source_kind="topic")
                    r.state["intake"].pop("topic_quote",None)
                    r.state["topic"]="";r.state.pop("reference",None)
                    r.state["steps"]["01-reference"]={"state":"pending","updated":stamp,"note":"Owner waived reference: "+x.reason.strip()}
                    r.state.setdefault("reference_log",[]).append({"action":"skip","quote":x.quote.strip(),"revision":r.state["revision"],"at":stamp})
                    r.save()
                print(handoff(r))
            elif x.cmd == "context":
                if x.files_only: print(json.dumps(context_files(r, x.step), indent=2))
                else: print(context(r, x.step, x.known_policy))
            elif x.cmd == "claim":
                s = r.step(x.step); check_agent(s, x.agent); v = r.st(s["id"])
                if v["state"] not in ("pending", "blocked"): raise Err(f"{s['id']} is {v['state']}")
                if r.short_cycle() and s["id"]=="04-upload":
                    if v.get("claimed_at"): raise Err("uncertain upload claim; reconcile, never retry")
                    pub=r.state.get("publication",{})
                    if pub.get("mode")=="schedule" and dt.datetime.fromisoformat(pub["at"].replace("Z","+00:00"))<=now():
                        raise Err("approved schedule passed; fresh owner approval required before upload")
                if r.blockers(s): raise Err("; ".join(r.blockers(s)))
                r.state["steps"][s["id"]] = {"state": "claimed", "agent": s["agent"], "claimed_at": stamp, "updated": stamp}; r.save(); print("claimed", s["id"])
            elif x.cmd == "complete":
                s = r.step(x.step); check_agent(s, x.agent); v = r.st(s["id"])
                reconciling=r.short_cycle() and s["id"]=="04-upload" and v["state"]=="blocked" and v.get("claimed_at") and x.publication_evidence
                if v["state"] != "claimed" and not reconciling: raise Err("claim the step first; uncertain Short upload requires actual receipt reconciliation")
                miss = r.blockers(s) + [f"verified artifact '{k}' missing" for k in s.get("produces", []) if not r.ready(k)]
                if miss: raise Err("; ".join(miss))
                if r.short_cycle(): complete_short(r,x,s,v,stamp);return 0
                if x.publication_evidence: raise Err("Short publication proof applies only to new Short")
                src = Path(x.report) if x.report else r.dir / s["report"]
                if not src.exists() or "## Handoff" not in src.read_text(encoding="utf-8"): raise Err("report missing or lacks '## Handoff'")
                if s['id'] == '11-quality-check' and (not qc_pass(src.read_text(encoding='utf-8'))):
                    raise Err("QC completion requires Verdict: PASS; otherwise block and report genuine gaps")
                creative = r.state.get("creative")
                if s['id'] == '01-reference':
                    intake_report(r,src.read_text(encoding="utf-8"))
                    if r.direct_intake() and creative: codevideo_pair(r)
                if creative:
                    body = src.read_text(encoding="utf-8")
                    v["creative"] = decisions(s["id"], body)
                    if s["id"] == "06-art":
                        plan = jload(r.dir / "art/plan.json")
                        for k in ("Character", "Environment"):
                            if v["creative"][k] != plan.get(k.lower()):
                                raise Err(f"{k} must match art/plan.json")
                    if s["id"] == "11-quality-check":
                        if re.findall(r"^Style review: (.*)$", body, re.M) != ["PASS"]:
                            raise Err("Review the actual output and record Style review: PASS, or block")
                        if not re.search(r"^Style evidence: \S.+$", body, re.M):
                            raise Err("Add Style evidence: with reviewed timestamps, drift and resolution")
                        if not any(a.get("qa", {}).get("style") for a in r.arts["artifacts"]
                                   if a["type"] == "final_video" and a.get("verified")):
                            raise Err("Final video requires measured style evidence")
                if s['id'] == '01-reference' and r.reference_intake():
                    pair = codevideo_pair(r, src)
                    if creative:
                        selected=direction(r.root, "reference", learned=pair)
                        if r.reference_intake():
                            receipt=re.search(r"(?m)^- Codevideo ([0-9a-f]{40}) ",section(src.read_text(encoding="utf-8")) or "")
                            if not receipt: raise Err("Verified current Codevideo publication receipt required")
                            try: selected["style_manifest"]=style_manifest.build(r.root,pair,receipt[1],file_sha256(src),verifier=reference_verifier)
                            except (ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError) as exc: raise Err("Cannot verify current reference publication and exact style records") from exc
                        r.state["creative"]=selected
                if s['id'] == '06-art': codevideo_pair(r, check_plan=True)
                if x.report: write(r.dir / s["report"], src.read_text(encoding="utf-8"))
                v.update(state="done", updated=stamp, note=x.note)
                v["report_sha256"] = file_sha256(r.dir/s["report"])
                r.save(); print(handoff(r))
            elif x.cmd == "block":
                s = r.step(x.step); check_agent(s, x.agent)
                if r.st(s["id"])["state"]=="done": raise Err("step already done")
                if r.short_cycle() and r.st(s["id"])["state"]!="claimed": raise Err("claim Short stage before reporting block")
                if s["id"] == "05-critic" and not r.st("04-script").get("note", "").startswith("Critic fail"):  # one revision
                    if r.blockers(s): raise Err("; ".join(r.blockers(s)))
                    r.state["steps"]["04-script"] = {"state": "pending", "updated": stamp, "note": "Critic fail: " + x.reason}
                    r.state["steps"][s["id"]] = {"state": "pending", "updated": stamp}
                    r.save(); print(handoff(r))
                elif s["id"] == "11-quality-check":  # fail: send back to render
                    if r.blockers(s): raise Err("; ".join(r.blockers(s)))
                    if r.st("12-upload")["state"] not in ("pending", "blocked"): raise Err(f"12-upload is {r.st('12-upload')['state']}")
                    r.reset_render(stamp, "QC fail: " + x.reason); print(handoff(r))
                else:
                    r.st(s["id"]).update(state="blocked", note=x.reason, updated=stamp); r.save()
            elif x.cmd == "reject":
                if not x.owner_authorized: raise Err("reject needs --owner-authorized")
                if r.short_cycle():
                    if not x.quote or not x.quote.strip(): raise Err("Short rerender requires owner's exact --quote and current revision")
                    r.recover_short("03-production",stamp,x.quote.strip(),x.reason);print(handoff(r));return 0
                if r.st("11-quality-check")["state"] != "done": raise Err("11-quality-check not done")
                if r.st("12-upload")["state"] not in ("pending", "blocked"): raise Err(f"12-upload is {r.st('12-upload')['state']}")
                r.reset_render(stamp, "Owner requested rerender: " + x.reason); print(handoff(r))
            elif x.cmd == "finish":
                if not x.owner_authorized: raise Err("finish needs --owner-authorized")
                if not r.gate_approved(r.upload_step()): raise Err("final approval pending or stale")
                if r.st(r.upload_step()["id"])["state"] != "done": raise Err("upload step not done")
                if r.short_cycle() and not r.short_qa_current(): raise Err("Short publication evidence stale; reconcile before finish")
                shutil.rmtree(r.dir); print(f"Run {r.name} finished and cleared. Commit the deletion.")
            elif x.cmd == "approve":
                if r.short_cycle(): approve_short(r,x,stamp,rev);return 0
                if x.draft_dir: raise Err("private Short draft approval requires Short-only schema")
                if not x.owner_authorized: raise Err("approval needs --owner-authorized (only on the owner's instruction)")
                if x.gate not in r.wf["gates"]: raise Err("unknown gate")
                if r.reference_intake(): r.pinned_style()
                if x.delegated_full and x.gate != "render": raise Err("delegated Full Access approval is limited to the render backend")
                if not x.quote.strip(): raise Err("approval needs --quote with the owner's exact words")
                if rev is None: raise Err("Owner approval requires --expect-revision from the owner's reviewed state")
                if x.reference: raise Err("Choose direction before research on new runs")
                if x.reference and x.gate != "topic": raise Err("--reference is only for topic approval")
                if x.publish_at and x.gate != "final": raise Err("--publish-at is only for final approval")
                if x.gate == "render":
                    if r.steps["09-render-qa"]["gate"] != "render": raise Err("clips always render internally; render gate not applicable")
                    if x.backend is None: raise Err("render approval requires --backend internal or colab")
                    if r.st("09-render-qa")["state"] not in ("pending", "blocked"): raise Err("select backend before claiming or rendering")
                elif x.backend is not None: raise Err("--backend is only for --gate render")
                prior = {"topic": "02-research", "storyline": "05-critic", "render": "08-motion", "final": "11-quality-check"}[x.gate]
                if prior not in r.steps: prior = "04-script"
                if r.st(prior)["state"] != "done": raise Err(f"{prior} not done")
                reviewed = r.dir / r.steps[prior]["report"]
                if not reviewed.is_file() or file_sha256(reviewed)!=r.st(prior).get("report_sha256"):
                    raise Err(f"{prior} review report missing or changed; recover and review first")
                if x.gate == "final":
                    quote = x.quote.strip()
                    if x.publish_at:
                        try: scheduled=dt.datetime.fromisoformat(x.publish_at.replace("Z","+00:00"))
                        except ValueError: raise Err("schedule requires ISO date/time with timezone") from None
                        if scheduled.tzinfo is None or scheduled.utcoffset() is None or scheduled<=now() or x.publish_at not in quote or "schedule" not in quote.lower():
                            raise Err("owner must confirm the exact future scheduled date/time and timezone in their quote")
                        r.state["publication"]={"mode":"schedule","at":x.publish_at}
                    elif re.fullmatch(r"(?:yes[ ,]+)?(?:please[ ,]+)?upload now[.!]?",quote,re.I):
                        r.state["publication"]={"mode":"now"}
                    elif re.fullmatch(r"(?:yes[ ,]+)?(?:please[ ,]+)?upload now[, ]+private[.!]?",quote,re.I):
                        r.state["publication"]={"mode":"private"}
                    else: raise Err("final approval must explicitly say upload now, upload now, private, or authorize exact schedule")
                    if r.st("12-upload")["state"] not in ("pending","blocked") or r.st("12-upload").get("claimed_at"):
                        raise Err("cannot reapprove after upload claim")
                    if not r.ready("final_video"): raise Err("verified final video required")
                    if not qc_pass(reviewed.read_text(encoding="utf-8")): raise Err("quality check must record Verdict: PASS")
                entry = {"gate": x.gate, "quote": x.quote.strip(), "at": stamp, **delegated_evidence(x, "render_backend", x.backend, rev)}
                entry.update(revision=r.state["revision"], scope_sha256=r.approval_scope(x.gate,x.backend))
                if x.gate == "render":
                    r.state["render_backend"] = x.backend
                    entry["backend"] = x.backend
                r.state["approvals"][x.gate] = "approved"; r.state.setdefault("approval_log", []).append(entry); r.save(); print(handoff(r))
            elif x.cmd in ("assign","assignment-intent"):
                if not x.owner_authorized or not x.quote.strip() or rev is None: raise Err("exact owner authorization and --expect-revision required")
                s=r.step(x.step);sid=s["id"];quote=x.quote.strip()
                head=manual_policy.checkout_head(r.root,x.expect_head,r.name)
                external=x.mode==manual_policy.MANUAL_EXTERNAL
                agent=None if external and x.agent=="Unassigned" else manual_policy.canonical_agent(x.agent)
                intent_sha=manual_policy.intent(r,sid,agent,head,quote,x.mode)
                if x.cmd=="assignment-intent":
                    print(json.dumps({"run_id":r.name,"assignment_id":sid,"agent_id":agent,"source_head":head,"source_revision":rev,"input_digest":intent_sha,
                                      **({"owner_quote_sha256":manual_policy.hash_text(quote)} if external else {})}));return 0
                record=manual_policy.verify_file(r,sid,agent,head,quote,x.receipt_file,x.mode)
                record["at"]=stamp
                previous_agent=(r.state["manual_assignments"][sid] or {}).get("agent")
                r.state["manual_assignments"][sid]=record if agent is not None else None
                r.state.setdefault("assignment_log",[]).append({"step":sid,"from":previous_agent,"to":agent,"quote":quote,"at":stamp,"policy":manual_policy.MANUAL_LOG_POLICY if external else "manual-v5","source_revision":rev,"receipt_sha256":record["receipt_sha256"]})
                r.use(r.state.get("format","short"));r.save();print(handoff(r))
            elif x.cmd == "reassign":
                raise Err("Reassignment requires a fresh signed manual assign command")
            elif x.cmd == "release":
                s = r.step(x.step); v = r.st(s["id"])
                if not x.owner_authorized: raise Err("release needs --owner-authorized")
                if v["state"] not in ("claimed", "blocked"): raise Err("nothing to release")
                if r.short_cycle() and s["id"]=="04-upload" and v.get("claimed_at"): raise Err("uncertain upload claim; reconcile actual channel result, never retry")
                if r.short_cycle() and s["id"]=="03-production":
                    r.state["short_review"].pop("qa",None);r.state["short_review"].pop("voice",None)
                if v["state"] == "claimed" and not x.force:
                    age = now() - dt.datetime.fromisoformat(v["claimed_at"])
                    if age < dt.timedelta(hours=r.wf["stale_claim_hours"]): raise Err("claim is not stale (use --force)")
                r.state["steps"][s["id"]] = {"state": "pending", "updated": stamp, "note": "released by owner"}; r.save()
            elif x.cmd == "artifact":
                hit = next((i for i in r.arts["artifacts"] if i["id"] == x.id), None)
                kind = hit["type"] if hit else x.type
                makers = [s for s in r.steps.values() if kind in s.get("produces", [])]
                allowed = makers + ([s for s in r.steps.values() if kind in s.get("needs", [])] if x.action == "verify" else [])
                selected=[s for s in allowed if s.get("agent")]
                if not selected: raise Err("manual artifact producer/consumer assignment required")
                if not any(agent_matches(s["agent"],x.agent) for s in selected): check_agent(selected[0],x.agent)
                if kind in ("timestamps", "final_video"):
                    render = r.render_step()
                    if not r.gate_approved(render):
                        raise Err("owner must choose render backend before registering render outputs")
                if x.action == "add" and makers and all(r.st(s["id"])["state"] == "done" for s in makers): raise Err(f"{makers[0]['id']} already done")
                if r.short_cycle():
                    if x.by and not agent_matches(x.agent,x.by): raise Err("Short verification identity cannot be overridden")
                    if r.st("04-upload").get("claimed_at"): raise Err("media frozen after upload claim")
                    if kind in ("thumbnail","timestamps","final_video") and not r.short_voice_current():
                        raise Err("independent ChatGPT voice review required before render outputs")
                    if not any(r.st(s["id"])["state"]=="claimed" and agent_matches(s["agent"],x.agent) and not r.blockers(s) for s in makers):
                        raise Err("Short media mutation requires current claimed producer and exact approval")
                elif x.draft_dir or x.audio_path or x.alignment_path: raise Err("private Short media proof options require Short-only schema")
                style_digest=r.pinned_style() if r.reference_intake() else None
                if style_digest and x.action=="verify" and hit and hit.get("style_manifest_sha256")!=style_digest:
                    raise Err("Artifact does not belong to the current pinned reference style")
                if x.action == "add":
                    if hit: raise Err("artifact id exists")
                    if not (x.type and x.file and x.location): raise Err("--type --file --location required")
                    if not makers: raise Err("artifact type has no producer in this run")
                    if not any(r.st(s["id"])["state"]=="claimed" for s in makers): raise Err("claim the artifact producer step first")
                    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}",x.id): raise Err("invalid artifact id")
                    if x.duration is not None and (not math.isfinite(x.duration) or x.duration<=0): raise Err("artifact duration must be positive")
                    location=x.location
                    if r.short_cycle():
                        u=urlparse(location)
                        if u.scheme!="https" or not u.hostname or u.username or u.password or u.query or u.fragment or location.startswith("runs/"):
                            raise Err("Short media requires an authorized private HTTPS location without credentials or query")
                        if Path(x.file).name!=x.file or not re.fullmatch(r"[A-Za-z0-9._-]{1,128}",x.file):
                            raise Err("Short artifact filename must be a public-safe basename")
                    if location.startswith("runs/"):
                        local=(r.root/location).resolve()
                        if not local.is_relative_to(r.dir.resolve()) or not local.is_file():
                            raise Err("repository artifact must exist inside this run")
                    else:
                        parsed=urlparse(location)
                        if parsed.scheme!="https" or not parsed.hostname or parsed.username or parsed.password:
                            raise Err("artifact location must be a run-local repository path or authorized HTTPS link")
                    if x.type in ("narration","timestamps","final_video") and any(a["type"]==x.type for a in r.arts["artifacts"]): raise Err("gating artifact already registered; use owner recovery before replacing")
                    if r.short_cycle():
                        location="private:sha256:"+manual_policy.hash_text(location)
                        if x.source or x.license: raise Err("private Short artifact source metadata remains outside public registry")
                    r.arts["artifacts"].append(dict(id=x.id, type=x.type, file=x.file, location=location, size=None, sha256=None, duration=x.duration,
                        source=x.source, license=x.license, generated=True, stored=True, accessible=False, verified=False,**({"style_manifest_sha256":style_digest} if style_digest else {})))
                else:
                    if not hit: raise Err("unknown artifact")
                    f = Path(x.path or "")
                    if not f.is_file() or not f.stat().st_size: raise Err("--path must be a non-empty local copy of the asset")
                    if r.short_cycle(): private_short_path(r,f)
                    digest = file_sha256(f)
                    # New Short reads only verified private real media; no network protocols.
                    short_proof=verify_short_artifact(r,x,hit["type"],f) if r.short_cycle() and hit["type"] in ("narration","timestamps","final_video") else None
                    if short_proof is not None and hit["type"] in ("narration","final_video"):
                        dur=round(short_proof["actual_video_duration_seconds" if hit["type"]=="final_video" else "actual_duration_seconds"],2)
                    else:dur=duration_of(f) if hit["type"] in ("narration","final_video") else None
                    if dur is not None and (not math.isfinite(dur) or dur<=0): raise Err("invalid measured duration")
                    if hit.get("sha256") and hit["sha256"] != digest: raise Err("checksum mismatch")
                    if hit.get('location', '').startswith('runs/'):
                        committed=(r.root/hit["location"]).resolve()
                        if not committed.is_relative_to(r.dir.resolve()) or not committed.is_file() or file_sha256(committed)!=digest:
                            raise Err("local artifact bytes do not match its repository location")
                    if hit.get("size") and hit["size"] != f.stat().st_size: raise Err("size mismatch")
                    if hit.get("duration") and dur and abs(hit["duration"] - dur) > 0.1: raise Err(f"duration mismatch: file is {dur}s")
                    if hit["type"] in ("narration", "final_video") and dur is None: raise Err("cannot measure duration; install ffprobe")
                    quality=None
                    if hit['type'] == 'thumbnail': thumbnail_quality(f,local_only=True) if r.short_cycle() else thumbnail_quality(f)
                    if hit['type'] == 'narration':
                        data,_=media_probe(f,local_only=True) if r.short_cycle() else media_probe(f)
                        if not any(v.get("codec_type")=="audio" for v in data.get("streams",[])): raise Err("narration requires a readable audio stream")
                    if hit['type'] == 'final_video':
                        nar=next((i for i in r.arts["artifacts"] if i["type"]=="narration" and i.get("verified")),None)
                        if r.state.get("format")!="clip" and not nar: raise Err("verified narration required")
                        quality=hit.get("qa") if hit.get("verified") and hit.get("sha256")==digest else None
                        if not quality: quality=final_video_quality(f,r.state.get("format","short"),nar.get("duration") if nar else None,**({"local_only":True} if r.short_cycle() else {}))
                        if r.state.get("creative") and not quality.get("style"):
                            quality["style"] = style_check(f, quality["duration"], r.state["creative"],**({"local_only":True} if r.short_cycle() else {}))
                    if hit["type"] == "timestamps" and not r.short_cycle():
                        data = json.loads(f.read_text(encoding="utf-8"))
                        words = data if isinstance(data, list) else data.get("words") or [w for g in data.get("segments", []) for w in g.get("words", [])]
                        nar = next((i for i in r.arts["artifacts"] if i["type"] == "narration" and i["verified"]), None)
                        if not words or not nar: raise Err("need word entries and a verified narration")
                        prev=0
                        for w in words:
                            start,end=float(w["start"]),float(w["end"])
                            if not all(map(math.isfinite,(start,end))) or start<0 or end<start or start<prev-0.05:
                                raise Err("timestamp words must have ordered finite nonnegative ranges")
                            prev=end
                        end = float(words[-1]["end"])
                        if not 0 <= nar["duration"] - end <= 3: raise Err(f"timestamps end {end}s, narration {nar['duration']}s")
                    if short_proof is not None:
                        if file_sha256(f)!=digest:raise Err("private asset changed during verification")
                        hit["short_contract"]=short_proof
                    if hit["type"]=="final_video" and r.state.get("render_backend")=="better_colab_mcp":
                        hit.update(render_provenance.verify_file(r,x.render_provenance,digest,head_verifier=render_head_verifier))
                    elif x.render_provenance: raise Err("render provenance is only for Better Colab MCP final video")
                    hit.update(size=f.stat().st_size, sha256=digest, duration=dur or hit.get("duration"), accessible=True, verified=True, verified_by=x.by or next(s["agent"] for s in selected if agent_matches(s["agent"],x.agent)), verified_at=stamp)
                    if quality:
                        if style_digest: quality["style_manifest_sha256"]=style_digest
                        hit["qa"] = quality
                if r.short_cycle(): r.state["short_review"].pop("qa",None)
                jdump(r.dir / "artifacts.json", r.arts); r.save(); print("ok", x.id)
        finally:
            if mutating: lock.unlink(missing_ok=True)
        return 0
    except (Err, json.JSONDecodeError, KeyError, ValueError, TypeError, subprocess.TimeoutExpired) as e:
        print(e, file=sys.stderr); return 2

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
    return monitored(main, "Video controller", "PIDAILEY_PIPELINE_SENTRY_DSN")


if __name__ == "__main__": sys.exit(_entrypoint())
