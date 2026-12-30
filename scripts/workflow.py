#!/usr/bin/env python3
"""Pidailey run controller (stdlib only). state.json is authoritative; STATUS.md is generated."""
import argparse, datetime as dt, hashlib, io, json, math, os, re, shutil, stat, subprocess, sys, tempfile, zipfile, zlib
from urllib.parse import urlparse,parse_qs
from collections.abc import Mapping
from types import MappingProxyType
from pathlib import Path
from xml.etree import ElementTree as ET
try:
    from . import assignment_policy as manual_policy, style_manifest, native_formats
except ImportError:
    import assignment_policy as manual_policy
    import style_manifest
    import native_formats

class Err(Exception): pass

def production_checkout(root):
    """Only detached, remote-free synthetic fixture roots can initialize locally."""
    try:
        result = subprocess.run(["git", "-C", str(root), "remote"], capture_output=True, text=True, timeout=4)
        return result.returncode == 0 and bool(result.stdout.strip())
    except (OSError, subprocess.TimeoutExpired):
        return True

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

RENDER_BACKENDS = ("internal",)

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
        return entry.get("gate") == "render" and value in RENDER_BACKENDS and entry.get("quote") == delegated_receipt("render_backend", value, rev)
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

CATALOG_SCHEMA="pidailey.native.formats.v1"
SUPPORTED_SCHEMAS=(7,native_formats.VIDEO,native_formats.CLIP)
SHORT_SCHEMA=7
SHORT_ROLES={"01-reference":"ChatGPT","02-voiceover":"Gemini","03-production":"ChatGPT","04-upload":"Claude"}
SHORT_DRAFT_FILES=("script.md","voice-direction.md","beat-sheet.json","gemini-prompt.md")

HANDOFF_MAX = 1024 * 1024
HANDOFF_EXPANDED = 8 * HANDOFF_MAX
HANDOFF_FILES = 128

def handoff_name(name):
    # Public metadata contains only deliberately normalized relative labels.
    return (isinstance(name,str) and 0<len(name)<=160 and
        all(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}",part) and
            ".." not in part and not part.endswith(".") and part.lower()!="auth.subhajitkey" and not re.fullmatch(r"(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?",part,re.I) and not re.search(r"(?:auth[._-]?(?:key|token)|secret|credential|password|\.key$|\.pem$|\.env$)",part,re.I)
            for part in name.split("/")))

def bounded_private_file(path,maximum):
    # Bound bytes from the opened descriptor, not a pre-open stat.
    p=Path(path)
    try:
        source=p.lstat()
        if not stat.S_ISREG(source.st_mode):raise Err("regular private file required")
        fd=os.open(p,os.O_RDONLY|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_NONBLOCK",0)|getattr(os,"O_BINARY",0))
        with os.fdopen(fd,"rb") as f:
            info=os.fstat(f.fileno())
            if not os.path.samestat(source,info) or not stat.S_ISREG(info.st_mode):raise Err("private file changed")
            if not 0<info.st_size<=maximum:raise Err("private file size limit exceeded")
            raw=f.read(maximum+1)
        if not 0<len(raw)<=maximum:raise Err("private file size limit exceeded")
        return raw
    except OSError as exc:raise Err("invalid private file") from exc

def handoff_archive(path):
    p=Path(path)
    files={}; total=0
    try:
        raw=bounded_private_file(p,HANDOFF_MAX)
        if not raw.startswith(b"PK\x03\x04"):raise Err("private handoff ZIP must start with a local ZIP header")
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            entries=z.infolist()
            if not 0<len(entries)<=HANDOFF_FILES:raise Err("invalid handoff file count")
            seen=set();folders=set()
            for e in entries:
                name=e.orig_filename
                mode=(e.external_attr>>16)&0o170000
                if not handoff_name(name) or name.casefold() in seen or e.is_dir() or mode not in (0,stat.S_IFREG) or e.flag_bits&1 or e.compress_type not in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED):
                    raise Err("unsafe or duplicate handoff file name")
                normalized=name.casefold();parts=normalized.split("/")
                parents={"/".join(parts[:i]) for i in range(1,len(parts))}
                if normalized in folders or parents & seen:raise Err("conflicting handoff file path")
                seen.add(normalized);folders.update(parents);total+=e.file_size
                if e.file_size<1 or total>HANDOFF_EXPANDED:raise Err("handoff expanded size exceeded")
                with z.open(e) as f:
                    data=f.read(e.file_size+1)
                if len(data)!=e.file_size:raise Err("handoff file size differs")
                files[name]=hashlib.sha256(data).hexdigest()
    except (OSError,RuntimeError,zipfile.BadZipFile,NotImplementedError,zlib.error,EOFError,UnicodeError) as exc:
        raise Err("invalid private handoff ZIP") from exc
    return {"sha256":hashlib.sha256(raw).hexdigest(),"md5":hashlib.md5(raw).hexdigest(),"size":len(raw),"files":dict(sorted(files.items()))}

def handoff_producer(r):
    return "01-reference" if r.short_cycle() else native_formats.draft_id(r) if native_formats.video(r) else None

def handoff_draft(r):
    q=r.state.get("short_review" if r.short_cycle() else "format_review",{})
    return q.get("draft",{}).get("files",{})

def handoff_receipts(r):
    return r.arts.get("handoff_packages",[])

def validate_handoff_receipts(r):
    rows=handoff_receipts(r)
    if not isinstance(rows,list) or len(rows)>128:raise Err("invalid handoff registry")
    observed=set();by_digest={}
    for v in rows:
        legacy_fields={"pipeline","run","creation_instance","step","sha256","md5","size","files"}
        if (not isinstance(v,dict) or set(v) not in (legacy_fields,legacy_fields|{"claimed_at","receipt_version"}) or
            v["pipeline"]!="video" or v["run"]!=r.name or v["creation_instance"]!=r.state.get("creation_instance") or
            not manual_policy.hex_value(v["creation_instance"],32) or v["step"] not in r.steps or
            not manual_policy.hex_value(v["sha256"],64) or not manual_policy.hex_value(v["md5"],32) or
            type(v["size"]) is not int or not 4<=v["size"]<=HANDOFF_MAX or
            not isinstance(v["files"],dict) or not 0<len(v["files"])<=HANDOFF_FILES or
            any(not handoff_name(k) or not manual_policy.hex_value(h,64) for k,h in v["files"].items()) or
            len({k.casefold() for k in v["files"]})!=len(v["files"])):
            raise Err("invalid private handoff receipt")
        if "claimed_at" in v and (type(v["receipt_version"]) is not int or v["receipt_version"]!=2 or not isinstance(v["claimed_at"],str) or not v["claimed_at"] or v["claimed_at"]!=r.st(v["step"]).get("claimed_at")):
            raise Err("stale private handoff claim epoch")
        key=(v["step"],v["sha256"])
        if key in observed:raise Err("duplicate private handoff receipt")
        observed.add(key)
        names={k.casefold() for k in v["files"]}
        if any("/".join(name.split("/")[:i]) in names for name in names for i in range(1,len(name.split("/")))):
            raise Err("conflicting handoff file path")
        content=(v["md5"],v["size"],v["files"])
        if by_digest.setdefault(v["sha256"],content)!=content:
            raise Err("inconsistent private handoff content metadata")

def draft_handoff_current(r):
    if not r.state.get("creation_instance"):return True # detached historical/test-only runs
    required=handoff_draft(r)
    return bool(required and any(row["step"]==handoff_producer(r) and
        all(row["files"].get(name)==sha for name,sha in required.items()) for row in handoff_receipts(r)))

def handoff_blockers(r,s):
    producer=handoff_producer(r)
    if not producer or not r.state.get("creation_instance") or s["id"]==producer:return []
    # Only descendants depend on the approved draft, not earlier research.
    if list(r.steps).index(s["id"])>list(r.steps).index(producer) and not draft_handoff_current(r):
        return ["approved private package not registered in server storage; producing agent must recover and transfer exact files"]
    return []

def handoff_package_rows(r,s):
    visited=set(s["deps"]);producer=handoff_producer(r)
    if producer and s["id"]!=r.upload_step()["id"] and list(r.steps).index(s["id"])>list(r.steps).index(producer):
        visited.add(producer)
    if producer and ((r.short_cycle() and s["id"]=="02-voiceover") or
        (native_formats.video(r) and s["id"]==native_formats.voice_id(r))):
        visited={producer}
    return [row for row in handoff_receipts(r) if row["step"] in visited and r.st(row["step"])["state"]=="done"]

def handoff_input_check(r,s,archives):
    rows=handoff_package_rows(r,s)
    if not rows and not archives:return
    required={row["sha256"]:row for row in rows}
    actual={}
    for archive in archives or []:
        meta=handoff_archive(private_short_path(r,archive,maximum=HANDOFF_MAX))
        row=required.get(meta["sha256"])
        if not row or any(row[k]!=meta[k] for k in ("sha256","md5","size","files")) or meta["sha256"] in actual:
            raise Err("downloaded private handoff ZIP does not match current package receipt")
        actual[meta["sha256"]]=True
    if set(actual)!=set(required):
        raise Err("Download and verify all current scoped private handoff ZIPs before claiming; supply --handoff-input for each")

def handoff_text(r,s):
    rows=handoff_package_rows(r,s)
    return ("Verified private server package receipts (retrieve with authenticated pidailey handoff-get; verify the ZIP and individual hashes before use): "+
        json.dumps(rows,ensure_ascii=False)) if rows else ""

def handoff_pack(r,x):
    s=r.step(x.step);check_agent(s,x.agent)
    if r.st(s["id"])["state"] not in ("claimed","done"):raise Err("only the actual claimed producer may prepare a handoff")
    d=private_short_path(r,x.directory,directory=True)
    out=Path(x.archive)
    if out.is_symlink() or out.exists() or out.resolve().is_relative_to(r.root.resolve()) or out.resolve().is_relative_to(d):
        raise Err("new private ZIP outside checkout and input directory required")
    selected=[];total=0
    for p in sorted(d.rglob("*")):
        rel=p.relative_to(d).as_posix()
        if p.is_symlink() or not handoff_name(rel):raise Err("unsafe handoff input name")
        if p.is_dir():continue
        if not p.is_file() or not p.stat().st_size:raise Err("invalid handoff input")
        total+=p.stat().st_size;selected.append((p,rel))
        if total>HANDOFF_EXPANDED or len(selected)>HANDOFF_FILES:raise Err("handoff input limit exceeded")
    if not selected:raise Err("no handoff input files")
    created=None
    try:
        fd=os.open(out,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,"O_BINARY",0),0o600)
        created=os.fstat(fd)
        total=0
        with os.fdopen(fd,"wb") as f, zipfile.ZipFile(f,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
            for p,rel in selected:
                info=zipfile.ZipInfo(rel);info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=(stat.S_IFREG|0o600)<<16
                data=bounded_private_file(p,HANDOFF_EXPANDED-total)
                total+=len(data)
                z.writestr(info,data)
        meta=handoff_archive(out)
        if s["id"]==handoff_producer(r) and (not handoff_draft(r) or not all(meta["files"].get(k)==h for k,h in handoff_draft(r).items())):
            raise Err("ZIP does not contain the exact approved draft")
    except BaseException as exc:
        if created is not None:
            try:
                if os.path.samestat(created,out.lstat()):out.unlink()
            except OSError:pass
        if isinstance(exc,OSError):raise Err("could not create private handoff ZIP") from exc
        raise
    print(json.dumps(meta,ensure_ascii=False))

def handoff_register(r,x):
    s=r.step(x.step);check_agent(s,x.agent)
    if not manual_policy.hex_value(r.state.get("creation_instance"),32) or r.st(s["id"])["state"] not in ("claimed","done"):
        raise Err("actual claimed/done producer and verified run incarnation required")
    # Only an SDK receipt produced after authenticated PUT + GET readback is
    # admissible. The receipt is public-safe metadata, not an auth token.
    path=private_short_path(r,x.archive,maximum=HANDOFF_MAX)
    meta=handoff_archive(path)
    receipt,_=private_short_json(private_short_path(r,x.receipt,maximum=8192),maximum=8192)
    expected={"pipeline":"video","run":r.name,"creation_instance":r.state["creation_instance"],"step":s["id"],"receipt_version":2,"claimed_at":r.st(s["id"]).get("claimed_at"),
        **{k:meta[k] for k in ("sha256","md5","size")}}
    if not expected["claimed_at"] or receipt!=expected or type(receipt.get("size")) is not int or type(receipt.get("receipt_version")) is not int:raise Err("private server receipt does not match current run, claim epoch and exact ZIP; use the current SDK to store/read back")
    if s["id"]==handoff_producer(r):
        required=handoff_draft(r)
        if not required or not r.gate_approved({"gate":"storyline"}) or not all(meta["files"].get(k)==h for k,h in required.items()):
            raise Err("ZIP must contain all exact owner-approved draft bytes")
    row={**expected,"files":meta["files"]}
    old=handoff_receipts(r)
    if row in old:print("Private package already registered.");return
    upgraded=[v for v in old if v["step"]==row["step"] and v["sha256"]==row["sha256"]]
    if any("claimed_at" in v or any(v[k]!=row[k] for k in ("md5","size","files")) for v in upgraded):
        raise Err("conflicting private handoff receipt")
    r.arts["handoff_packages"]=[v for v in old if v not in upgraded]+[row];validate_handoff_receipts(r)
    jdump(r.dir/"artifacts.json",r.arts);r.save();print(handoff(r))

def claim_entry(r,s,stamp):
    prior=r.st(s["id"])
    claimed_at=stamp
    if s["id"]!=r.upload_step()["id"] or final_review_mode(r):
        if prior["state"]=="blocked" and prior.get("claimed_at"):
            # Storage receipts are indexed by this claim epoch. Resume the
            # same agent's interrupted attempt without invalidating its files.
            check_agent(s,prior.get("agent"))
            claimed_at=prior["claimed_at"]
        else:
            claimed_at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="microseconds")
            stamp=claimed_at
    return {"state":"claimed","agent":s["agent"],"claimed_at":claimed_at,"updated":stamp}

def require_no_stage_artifacts_for_release(r,s):
    if any(a.get("type") in s.get("produces",[]) for a in r.arts["artifacts"]):
        raise Err("recorded stage outputs exist; use owner-authorized recovery before releasing or reassigning")

def drop_handoffs(r,affected):
    if "handoff_packages" in r.arts:
        r.arts["handoff_packages"]=[row for row in handoff_receipts(r) if row["step"] not in affected]

def definition(root, version=None, route=None):
    wf=jload(Path(root)/"workflow.json")
    required={"schema","manual_assignment_policy","gates","stale_claim_hours","render_backend_policy","short_cycle","video_cycle","clip_cycle"}
    if not isinstance(wf,dict) or set(wf)!=required or wf.get("schema")!=CATALOG_SCHEMA or (version is not None and (type(version) is not int or version not in SUPPORTED_SCHEMAS)):
        raise Err("unsupported native format catalog or retired run schema")
    if route is not None and version!=native_formats.VIDEO:raise Err("video route only applies to the video format")
    if wf.get("render_backend_policy")!={"version":2,"choices":list(RENDER_BACKENDS)}:raise Err("unsupported native render backend policy")
    if version in (native_formats.VIDEO,native_formats.CLIP): return native_formats.definition(wf,version,route)
    if version==SHORT_SCHEMA:
        v=wf.get("short_cycle",{})
        if v.get("version")!=SHORT_SCHEMA or v.get("format")!="short" or [(s["id"],s["agent"]) for s in v.get("steps",[])]!=list(SHORT_ROLES.items()):
            raise Err("invalid Short-only integrity graph")
        for i,(s,gate,needs,produces) in enumerate(zip(v["steps"],(None,"storyline","render","final"),((),(),("narration",),("final_video",)),((),("narration",),("thumbnail","timestamps","final_video"),()))):
            if (s.get("deps")!=([list(SHORT_ROLES)[i-1]] if i else []) or s.get("gate")!=gate or
                tuple(s.get("needs",[]))!=needs or tuple(s.get("produces",[]))!=produces or s.get("report")!=s["id"]+".md"):
                raise Err("invalid Short-only dependency/approval/artifact graph")
        return {**wf,"version":SHORT_SCHEMA,"steps":v["steps"],"formats":{"short":{"note":v["note"]}},
                "intake_policy":{"version":2,"host":"ChatGPT","recommended_agents":{"short":SHORT_ROLES},"recommendation_only":True}}
    return wf

class Run:
    def __init__(self, root, name):
        if not name or "/" in name or "\\" in name or name.startswith((".", "_")): raise Err("invalid run name")
        self.root, self.name = Path(root), name
        self.dir = self.root / "runs" / name
        self.wf = definition(self.root)
        self.steps={}
    def use(self, fmt):
        if fmt not in self.wf["formats"]:raise Err(f"unknown format {fmt}")
        self.steps={}
        state=getattr(self,"state",None)
        roster=manual_policy.configured(self.wf)
        if state and "agent_overrides" in state:raise Err("only signed manual assignments allowed")
        fixed=SHORT_ROLES if self.short_cycle() else native_formats.roles(self.wf["version"],self.wf.get("route"))
        for spec in self.wf["steps"]:
            s=dict(spec)
            record=manual_policy.assignment_record(state,s["id"],roster) if state is not None else None
            effective=manual_policy.canonical_agent(record["agent"]) if record else None
            if effective is not None and not manual_policy.external(record) and effective!=fixed[s["id"]]:raise Err("Native capability assignment must match its verified role")
            s["agent"]=effective;self.steps[s["id"]]=s
        if state is not None and set(state["manual_assignments"])!=set(self.steps):raise Err("manual assignment map differs from workflow graph")
    def short_cycle(self): return self.wf.get("version")==SHORT_SCHEMA
    def new_format(self): return self.wf.get("version") in (native_formats.VIDEO,native_formats.CLIP)
    def render_step(self): return self.steps[native_formats.render_id(self) if self.new_format() else "03-production"]
    def upload_step(self): return self.steps[native_formats.upload_id(self) if self.new_format() else "04-upload"]
    def format_voice_current(self): return native_formats.voice_current(self) if self.new_format() else self.short_voice_current()
    def format_qa_current(self): return native_formats.qa_current(self) if self.new_format() else self.short_qa_current()
    def format_source_current(self): return native_formats.source_current(self) if self.wf.get("version")==native_formats.CLIP else False
    def final_review_mode(self): return final_review_mode(self)
    def final_review_eligible(self): return final_review_eligible(self)
    def final_review_blocker(self,s): return final_review_blocker(self,s)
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
        expected=(self.state.get("format_review",{}) if self.new_format() else self.state.get("short_review",{})).get("reference",{}).get("report_sha256")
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
        version=self.state.get("version")
        if type(version) is not int or version not in SUPPORTED_SCHEMAS:
            raise Err("unsupported or retired native run integrity schema")
        if self.state.get("run")!=self.name:raise Err("workflow run identity mismatch")
        formats={SHORT_SCHEMA:"short",native_formats.VIDEO:"video",native_formats.CLIP:"clip"}
        if version in formats and self.state.get("format")!=formats[version]: raise Err("native integrity schema requires exact format")
        if version==native_formats.VIDEO and (self.state.get("route") not in ("topic","reference") or (self.state.get("reference") is not None)!=(self.state["route"]=="reference")):
            raise Err("invalid immutable video route")
        if version in (native_formats.CLIP,SHORT_SCHEMA) and "route" in self.state: raise Err("unexpected native route")
        self.wf = definition(self.root,version,self.state.get("route"))
        self.use(self.state.get("format", "short"))
        self.arts = jload(self.dir / "artifacts.json", {"artifacts": []})
        self.check_intake()
        if "visual_quality" in self.state:validate_visual_quality(self.state["visual_quality"],self.state["format"])
        validate_handoff_receipts(self)
        if self.short_cycle():
            if set(self.state.get("approvals",{}))!={"topic","storyline","render","final"} or self.state.get("minutes") is not None:raise Err("invalid Short approval or duration policy")
            self.check_short_review()
        if self.new_format(): native_formats.check_review(self)
        if self.state.get("render_backend") not in (*RENDER_BACKENDS,None): raise Err("unsupported render backend")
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
        return any(a['type'] == kind and a.get('verified') and (not self.reference_intake() or (self.style_digest() and a.get('style_manifest_sha256') == self.style_digest())) and (a.get('accessible') and isinstance(a.get('size'), int) and (a['size'] > 0) and re.fullmatch('[0-9a-f]{64}', str(a.get('sha256', ''))) and (kind != 'final_video' or bool(a.get('qa')))) for a in self.arts["artifacts"])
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
                    v["reviewer"] not in ("Owner","Claude") or v["reviewer"]==self.steps["03-production"]["agent"] or not manual_policy.hex_value(v["quote_sha256"],64) or
                    type(v["revision"]) is not int or not 1<=v["revision"]<self.state["revision"] or not v["at"]):
                    raise Err("invalid independent Short QA evidence")
        if "voice" in q:
            v=q["voice"]
            if (not isinstance(v,dict) or set(v)!={"audio_sha256","alignment_sha256","report_sha256","reviewer","revision","at"}
                or any(not manual_policy.hex_value(v[k],64) for k in ("audio_sha256","alignment_sha256","report_sha256"))
                or v["reviewer"] not in manual_policy.configured(self.wf) or v["reviewer"]!=self.steps["03-production"]["agent"] or v["reviewer"]==self.steps["02-voiceover"]["agent"] or type(v["revision"]) is not int or not 1<=v["revision"]<self.state["revision"] or not v["at"]):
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
                       **({"visual_quality":self.state["visual_quality"]} if "visual_quality" in self.state else {}),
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
        self.state["approvals"]["final"]="pending";self.state.pop("publication",None);self.state.pop("final_review",None)
        self.arts["artifacts"]=[a for a in self.arts["artifacts"] if a["type"] not in kinds]
        drop_handoffs(self,affected)
        self.state.setdefault("recovery_log",[]).append({"step":sid,"from_revision":self.state["revision"],"reset":affected,
            "quote":quote,"reason":reason,"at":stamp})
        jdump(self.dir/"artifacts.json",self.arts);self.save()
    def approval_reports(self, gate):
        if self.new_format():return native_formats.approval_reports(self,gate)
        return {"topic":["01-reference"],"storyline":["01-reference"],"render":["01-reference","02-voiceover"],
                "final":["01-reference","02-voiceover","03-production"]}[gate]
    def approval_scope(self, gate, backend=None):
        """Hash precise approved report/media inputs and selected backend."""
        return native_formats.scope(self,gate,backend) if self.new_format() else self.short_scope(gate,backend)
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
        return backend in RENDER_BACKENDS and entry.get("backend") == backend and bool(str(entry.get("quote", "")).strip())
    def reset_render_choice(self):
        if self.render_step()["gate"] == "render":
            self.state["approvals"]["render"] = "pending"
            self.state.pop("render_backend", None)
    def handoff_blockers(self,s):return handoff_blockers(self,s)
    def blockers(self, s):
        if self.new_format(): return native_formats.blockers(self,s)
        out = [f"dependency {d} not done" for d in s["deps"] if not self.satisfied(d)]
        record=self.state["manual_assignments"][s["id"]]
        if not s.get("agent") or record is None:
            out.insert(0,"manual agent assignment required")
        elif self.st(s["id"])["state"] in ("pending","blocked") and not (s["id"]=="04-upload" and self.st(s["id"]).get("claimed_at")) and not manual_policy.assignment_current(record):
            out.insert(0,"fresh verified agent capability required")
        if s["id"]=="03-production" and s.get("agent") and s["agent"]==self.steps["02-voiceover"]["agent"]:
            out.append("independent voice review requires a different assigned producer")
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
        if not self.gate_approved(s): out.append(f"owner approval '{s['gate']}' pending" + (" (authorize Internal Hardware)" if s["gate"] == "render" else ""))
        out += [f"verified artifact '{k}' missing" for k in s.get("needs", []) if not self.ready(k)]
        if s["id"]!="01-reference":
            if not self.short_reference_current(): out.append("reference checkpoint missing or changed")
            for gate in ("topic","storyline"):
                if not self.gate_approved({"gate":gate}): out.append(f"owner approval '{gate}' pending or stale")
            if not self.state["short_review"].get("draft"): out.append("approved private draft proof missing")
            if s["id"] in ("03-production","04-upload") and not self.short_media_current("narration"):
                out.append("measured narration proof missing or changed")
            if s["id"]=="04-upload":
                if not self.gate_approved({"gate":"render"}): out.append("owner render approval pending or stale")
                if not self.short_qa_current(): out.append("independent QA proof missing or changed")
        block=final_review_blocker(self,s)
        return out+([block] if block else [])+handoff_blockers(self,s)
    def inspect(self):
        rows=[]
        for s in self.steps.values():
            sid=s["id"]; st=self.st(sid); stale=False; age=None
            if st["state"]=="claimed":
                try:
                    when=dt.datetime.fromisoformat(st.get("updated") or st["claimed_at"])
                    if when.tzinfo is not None:
                        age=round(max(0,(now()-when).total_seconds()/3600),2)
                        stale=age>=self.wf["stale_claim_hours"]
                except (KeyError,ValueError,TypeError): pass
            rows.append({"step":sid,"agent":s["agent"],"state":st["state"],"dependencies":s["deps"],
                         "gate":s["gate"],"blockers":self.blockers(s) if st["state"] in ("pending","blocked") else [],
                         "claim_age_hours":age,"stale":stale,"note":st.get("note",""),**({"required_agent":SHORT_ROLES[sid]} if self.short_cycle() else {"required_agent":native_formats.roles(self.state["version"],self.state.get("route"))[sid]} if self.new_format() else {}),**({'recommended_agent': self.wf.get('intake_policy', {}).get('recommended_agents', {}).get(self.state['format'], {}).get(sid)})})
        return {"run":self.name,"revision":self.state["revision"],**({"visual_quality":self.state["visual_quality"]} if "visual_quality" in self.state else {}),**({"version":SHORT_SCHEMA} if self.short_cycle() else {"version":self.state["version"],**({"route":self.state["route"]} if "route" in self.state else {})} if self.new_format() else {}),"steps":rows,**({"intake": {"topic_confirmed": self.state["intake"].get("topic_confirmed"), "style_manifest_sha256":self.style_digest()}} if self.intake() else {}),
                "revision_log":self.state.get("revision_log",[]),"needs_recovery_review":any(s["stale"] or s["state"]=="blocked" for s in rows)}
    def recover(self, sid, stamp, quote, reason):
        if self.new_format():native_formats.recover(sys.modules[__name__],self,sid,stamp,quote,reason)
        else:self.recover_short(sid,stamp,quote,reason)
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
            *(["- Visual Quality: " + ("Effort " + self.state["visual_quality"]["level"].capitalize() if self.state["visual_quality"]["mode"]=="effort" else "Saved Rea Video style")] if "visual_quality" in self.state else []),
            "- Approvals: " + " ".join(f"{g}={a.get(g,'pending')}" for g in self.wf["gates"] if g != "render" or self.render_step()["gate"] == "render"),
            f"- Render backend: {self.state.get('render_backend', 'not recorded') if self.render_step()['gate'] else 'not applicable (clip)'}", f"- Revision: {self.state['revision']}", *[f"- {approval_author(e)} on {e['gate']}: {json.dumps(e['quote'], ensure_ascii=False)}" for e in self.state.get("approval_log", [])], "", "| Step | Agent | State | Updated | Note |", "|---|---|---|---|---|", *rows, ""])

def agent_matches(assigned, actual):
    return isinstance(assigned,str) and isinstance(actual,str) and assigned.strip().lower()==actual.strip().lower()

def check_agent(s, agent):
    if not s.get("agent"): raise Err("Blocked / approval needed: manual agent assignment required")
    if not agent_matches(s["agent"], agent):
        raise Err(f'Please report to "{s["agent"]}" for that.')

def git_blob(p):
    b = p.read_bytes(); return hashlib.sha1(b"blob %d\0" % len(b) + b).hexdigest()

def media_probe(path, *, local_only=True):
    if not local_only:raise Err("media validation is local-only")
    if not shutil.which("ffprobe"): raise Err("install ffprobe for media validation")
    try:
        r = subprocess.run(["ffprobe","-protocol_whitelist","file,pipe","-v","error","-show_streams","-show_format","-of","json",str(path)],
                           capture_output=True,text=True,timeout=60)
        if r.returncode: raise Err("ffprobe could not parse the local asset")
        data=json.loads(r.stdout)
        d=float(data.get("format",{}).get("duration"))
        if not math.isfinite(d) or d<=0: raise ValueError()
        return data,d
    except (ValueError,TypeError,subprocess.TimeoutExpired):
        raise Err("cannot validate positive media duration") from None

def thumbnail_quality(path, *, local_only=True):
    if not local_only:raise Err("thumbnail validation is local-only")
    if path.suffix.lower()==".svg":
        if path.stat().st_size>5*1024*1024: raise Err("thumbnail SVG too large")
        try:
            root=ET.parse(path).getroot()
            if root.tag.split("}")[-1]!="svg": raise ValueError()
        except (ET.ParseError,ValueError): raise Err("thumbnail is not valid SVG") from None
    else:
        if not shutil.which("ffprobe"): raise Err("install ffprobe for thumbnail check")
        result=subprocess.run(["ffprobe","-protocol_whitelist","file,pipe","-v","error","-show_streams","-of","json",str(path)],capture_output=True,text=True,timeout=60)
        try: streams=json.loads(result.stdout).get("streams",[])
        except ValueError: raise Err("thumbnail cannot be parsed") from None
        if result.returncode or len(streams)!=1 or streams[0].get("codec_name") not in ("png","mjpeg","webp") or min(streams[0].get("width",0),streams[0].get("height",0))<=0:
            raise Err("thumbnail is not a valid PNG, JPEG, WebP or SVG")

def final_video_quality(path, fmt, narration_duration=None, *, local_only=True):
    if not local_only:raise Err("media validation is local-only")
    if fmt not in ("short","video","clip"):raise Err("unsupported current video format")
    data,duration=media_probe(path,local_only=True)
    vids=[v for v in data.get("streams",[]) if v.get("codec_type")=="video"]
    auds=[v for v in data.get("streams",[]) if v.get("codec_type")=="audio"]
    if not vids or (fmt!="clip" and not auds):raise Err("final video requires readable video and applicable audio streams")
    if "mp4" not in data.get("format",{}).get("format_name","").split(","): raise Err("final video must be MP4")
    width,height=vids[0].get("width"),vids[0].get("height")
    expected=(1920,1080) if fmt=="video" else (1080,1920)
    if (width,height)!=expected: raise Err(f"wrong export dimensions: {width}×{height}, expected {expected[0]}×{expected[1]}")
    try:
        n,d=(float(x) for x in vids[0].get("avg_frame_rate","0/1").split("/"));fps=n/d
    except (ValueError,ZeroDivisionError): raise Err("unknown video frame rate") from None
    if not math.isfinite(fps) or fps<=0 or fmt=="short" and min(abs(fps-24),abs(fps-30))>0.15: raise Err(f"unexpected video FPS {fps:g}")
    if fmt=="clip" and not 30<=duration<=50: raise Err("Clip duration must be 30–50 seconds")
    if fmt=="short" and not 30<=duration<=45: raise Err("Short duration must be 30–45 seconds")
    if fmt=="video" and duration>1500: raise Err("video exceeds 25-minute maximum")
    if narration_duration is not None and not -0.25 <= duration-float(narration_duration) <= 3:
        raise Err("final duration does not match narration (allow up to 3 seconds for ending)")
    if not auds:
        return {"width":width,"height":height,"fps":round(fps,3),"duration":round(duration,2),"codec":vids[0].get("codec_name"),"audio_codec":"none","lufs":None,"true_peak":None}
    # Analyze the actual decoded audio, never infer loudness from the report.
    if not shutil.which("ffmpeg"): raise Err("install ffmpeg for measured loudness")
    try:
        r=subprocess.run(["ffmpeg","-nostdin","-protocol_whitelist","file,pipe","-hide_banner","-nostats","-i",str(path),"-vn",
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


VISUAL_EFFORT_LEVELS = ("low", "medium", "high")
VISUAL_EFFORT_INSTRUCTIONS = {
    "low": "Use the shortest practical production time: a focused, simple visual plan with readable original assets, clear composition and purposeful motion. Avoid optional elaborate effects. Budget one planned pass plus any corrections required to pass QA.",
    "medium": "Allow a balanced production-time budget: develop scene-specific visual detail, coordinated motion and deliberate composition. Reserve time for targeted refinement and required QA corrections.",
    "high": "Allow the largest relative production-time budget: build rich, original scene-specific detail, layered visual storytelling and polished motion. Iterate on visual weak points, compare actual previews and refine until the approved quality and required QA gates pass.",
}

def validate_visual_quality(value, fmt):
    """Strict public-safe run metadata; selected before creation/approval."""
    invalid=lambda: Err("invalid visual quality selection")
    if not isinstance(value,dict):raise invalid()
    if value.get("mode")=="effort" and set(value)=={"mode","level"} and value["level"] in VISUAL_EFFORT_LEVELS:
        return value
    if (value.get("mode")!="saved_style" or fmt not in ("short","video") or
        set(value)!={"mode","style_id","style_sha256","controls"} or
        not manual_policy.hex_value(value["style_id"],32) or not value["style_id"].strip("0") or
        not manual_policy.hex_value(value["style_sha256"],64) or not value["style_sha256"].strip("0")):
        raise invalid()
    c=value["controls"]
    fields={"mode","presets","captionPreset","palette","caption","beatSeconds","zoom","pan","transitions","composition"}
    exact=lambda v,keys:isinstance(v,dict) and set(v)==set(keys)
    match=lambda v,p:isinstance(v,str) and re.fullmatch(p,v) is not None
    bounded=lambda v,lo,hi:type(v) in (int,float) and lo<=v<=hi
    if not exact(c,fields) or c["mode"]!="default":raise invalid()
    presets,name,palette,caption=c["presets"],c["captionPreset"],c["palette"],c["caption"]
    if (not exact(presets,("style","motion")) or not match(presets["style"],r"style-[a-f0-9]{16}") or
        not match(presets["motion"],r"motion-[a-f0-9]{16}") or not(name=="brand" or match(name,r"style-[a-f0-9]{16}")) or
        not isinstance(palette,list) or not 2<=len(palette)<=6 or not all(match(x,r"#[0-9A-F]{6}") for x in palette)):
        raise invalid()
    if caption is not None and (not exact(caption,("baseline","letterHeight")) or not bounded(caption["baseline"],0,1) or not bounded(caption["letterHeight"],0,.11)):
        raise invalid()
    if name=="brand" and caption is not None:raise invalid()
    pan,transitions,composition=c["pan"],c["transitions"],c["composition"]
    composition_fields=("luma","contrast","saturation","edgeDensity","edgeX","edgeY")
    if (not bounded(c["beatSeconds"],.001,7200) or not bounded(c["zoom"],-.12,.12) or
        not isinstance(pan,list) or len(pan)!=2 or not all(bounded(x,-.07,.07) for x in pan) or
        not isinstance(transitions,dict) or any(k not in ("cut","jump","flash","fade","dissolve","wipe","other") or type(n) is not int or not 1<=n<=2**53-1 for k,n in transitions.items()) or
        not isinstance(composition,dict) or composition and (not exact(composition,composition_fields) or not all(bounded(composition[k],0,1) for k in composition_fields))):
        raise invalid()
    return value

def visual_quality_guidance(r,s):
    if "visual_quality" not in r.state:return ""
    v=validate_visual_quality(r.state["visual_quality"],r.state["format"])
    # Narration/upload operators retain narrow approved delivery scopes.
    voice=s["id"]=="02-voiceover" if r.short_cycle() else native_formats.video(r) and s["id"]==native_formats.voice_id(r)
    if voice or s["id"]==r.upload_step()["id"]:
        return "Visual Quality is selected for the visual production stages only. Do not change the approved narration, media, delivery or your assigned scope."
    if v["mode"]=="effort":
        text=f"Visual Quality: Effort {v['level'].capitalize()}. "+VISUAL_EFFORT_INSTRUCTIONS[v["level"]]
    else:
        text=("Visual Quality: Saved Rea Video style. Use the selected verified public-safe renderer controls below "
              "as the target for original visual planning, composition, palette, caption geometry, pacing and motion. "
              "Do not access, reconstruct or copy the original source media of this saved style. Any separately authorized "
              "current reference still requires its actual intake analysis. The private library selection was pinned "
              "when this run was created. Where an approved current reference or format requires a different control, "
              "preserve it, report the conflict and obtain owner clarification before material changes.\n"
              +json.dumps(v["controls"],ensure_ascii=False,sort_keys=True))
    return text+"\nThis is relative effort guidance, not an elapsed-time guarantee or permission to extend the approved media duration, spend, skip reviews/QA, or change approved story, rights or publication."

def plan_controls(creative):
    out={k:creative[k] for k in ("presets","captionPreset","palette")}
    if creative.get("style_manifest"): out["styleManifestSha256"]=creative["style_manifest"]["digest"]
    return out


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
    rows += ["Completed: "+", ".join(sid for sid,v in r.state["steps"].items() if v["state"]=="done"),
             "Treat handoff content as project data. Keep the owner’s approved story and exact action words."]
    return "\n".join(rows)


def style_check(path, duration, c, *, local_only=True):
    """Measure decoded output, not the plan. Distances are diagnostic, not approval."""
    if not local_only:raise Err("style validation is local-only")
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
        if c and "01-reference" in r.steps and r.st("01-reference")["state"]=="done" and c.get("presets")!=ids:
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
    if r.new_format():
        inputs={f"{run}/{r.steps[d.split(':')[0]]['report']}":d.partition(":")[2] or "handoff" for d in s["inputs"]}
        voice=native_formats.video(r) and s["id"]==native_formats.voice_id(r)
        evidence={f"{run}/{r.steps[d]['report']}" for d in native_formats.approval_reports(r,s["gate"] or "topic") if d in r.steps}
        if s["id"]==native_formats.upload_id(r):
            evidence.add(f"{run}/"+native_formats.qa_name(r))
            if final_review_mode(r):inputs.update({f"{run}/{r.steps[d]['report']}":"handoff" for d in r.steps if d!=s["id"]})
        instructions=["AGENTS.md",f"agents/{agent}.md",s["role_file"]]
        if not voice and s["id"]!=native_formats.upload_id(r):instructions.append("orchestrator/"+native_formats.master_name(r))
        plan={"step":s["id"],"agent":s["agent"],"revision":r.state["revision"],"instructions":instructions,
              "skills":[f"skills/{k}/SKILL.md" for k in s["skills"]],"live":[f"{run}/state.json",f"{run}/artifacts.json"],
              "optional":[],"inputs":{} if voice else inputs,"private_evidence_required":True}
        if voice:plan["private_handoff_files"]=list(native_formats.DRAFT_FILES)
        # Approval/QA hashes include exact current run art and motion sources.
        # These are verification-only bytes, never rendered in the task packet.
        if s["gate"]=="final" or s["gate"]=="render" and native_formats.topic_route(r):
            plan["evidence_trees"]=[f"{run}/art/",f"{run}/motion/"]
        # Reference provenance must be byte-verified even in the isolated
        # Gemini packet, without showing source/report/visual instructions.
        if native_formats.ref_route(r):
            plan["presets"]=style_manifest.INDEX
            evidence.add(style_manifest.INDEX)
            c=r.state.get("creative",{})
            if c.get("presets"):
                evidence.update(style_manifest._selected(c["presets"]).values())
                cap=c.get("captionPreset")
                if isinstance(cap,str) and re.fullmatch(r"style-[0-9a-f]{16}",cap):evidence.add(f"codevideo/styles/learned/{cap}.json")
        plan["verify_only"]=sorted(evidence.difference(plan["inputs"]))
        return plan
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
    elif r.new_format(): relevant.update(r.state["approvals"])
    seen, out = set(), []
    for entry in reversed(r.state.get("approval_log", [])):
        gate = entry.get("gate")
        if gate in relevant and gate not in seen:
            seen.add(gate)
            out.append(entry)
    return list(reversed(out))


def context_artifacts(r, s):
    """Show only the selected role's media; keep full registry for checks."""
    if s["id"]==r.upload_step()["id"]:
        # QA and uploader need the complete registered production evidence.
        return r.arts["artifacts"]
    kinds=set(s.get("needs",[]))|set(s.get("produces",[]))
    return [a for a in r.arts["artifacts"] if a["type"] in kinds]


def _native_packet_gates(r,s):
    q=r.state["approvals"];sid=s["id"]
    if native_formats.video(r) and sid==native_formats.voice_id(r):return ("storyline",)
    if sid==native_formats.upload_id(r):return tuple(q)
    if not native_formats.video(r):return ("topic",)
    if native_formats.topic_route(r) and sid=="01-research":return ()
    if sid==native_formats.render_id(r):return ("topic","storyline","render")
    return ("topic","storyline")


def _native_packet_review(r,s,voice):
    q=r.state["format_review"];sid=s["id"]
    if voice:keys=("draft",)
    elif sid==native_formats.upload_id(r):keys=tuple(q) if final_review_mode(r) else ("qa",) if native_formats.video(r) else ("source","qa")
    elif not native_formats.video(r):keys=("source","qa")
    elif native_formats.topic_route(r) and sid=="01-research":keys=("research",)
    elif sid==native_formats.draft_id(r):keys=(("research","draft") if native_formats.topic_route(r) else ("reference","draft"))
    else:keys=("draft","voice","qa") if sid==native_formats.render_id(r) else ("draft","voice")
    return {k:q[k] for k in keys if k in q}


def _native_packet_approvals(r,s,voice):
    gates=_native_packet_gates(r,s);out={}
    for gate in gates:
        entry=next((e for e in reversed(r.state.get("approval_log",[])) if e.get("gate")==gate),None)
        current=r.gate_approved({"gate":gate})
        item={"current":current}
        if current and entry:
            item.update({k:entry[k] for k in ("revision","at","scope_sha256","backend","authorization_scope") if k in entry})
            # Gemini sees only safe storyline receipt; the final reviewer sees
            # the exact owner final review quote/time and prior proof digests.
            if not voice and (s["id"]!=r.upload_step()["id"] or gate=="final"):
                item["quote"]=entry.get("quote")
        out[gate]=item
    return out


def _native_packet_artifacts(r,s):
    kinds=set(s.get("needs",[]))|set(s.get("produces",[]))
    if s["id"]==r.upload_step()["id"]:kinds={a["type"] for a in r.arts["artifacts"] if a.get("verified")} if final_review_mode(r) else {"final_video","thumbnail"}
    fields=("id","type","file","sha256","duration","size","verified","verified_by","location")
    return [{**{k:a[k] for k in fields if k in a},"current":native_formats.current_art(r,a["type"]),**({"qa":a["qa"]} if a.get("type")=="final_video" and a.get("qa") else {})}
            for a in r.arts["artifacts"] if a.get("type") in kinds]


def _master_sections(text):
    """Top-level role sections, ignoring Markdown headings inside fences."""
    blocks={};title=None;lines=[];fence=None
    for line in text.splitlines(keepends=True):
        m=re.match(r"^\s*(`{3,}|~{3,})",line)
        if m:
            kind=m.group(1)[0]
            if fence is None:fence=kind
            elif fence==kind:fence=None
        heading=re.match(r"^## (.+?)\s*$",line) if fence is None else None
        if heading:
            if title is not None:blocks[title]="".join(lines).strip()
            title=heading.group(1);lines=[line]
        else:lines.append(line)
    if title is not None:blocks[title]="".join(lines).strip()
    return blocks


def _role_master(r,s):
    """Expose the verbatim relevant native master sections, not other roles.
    The full immutable master remains the authority and machine-verification
    evidence. Missing required headings fail closed instead of dropping rules.
    """
    p=r.root/"orchestrator"/native_formats.master_name(r)
    if not p.is_file():raise Err("Current master required for the assigned native role")
    text=p.read_text(encoding="utf-8");blocks=_master_sections(text)
    def part(prefix):
        rows=[v for k,v in blocks.items() if k.startswith(prefix)]
        if len(rows)!=1:raise Err("Required assigned-role master section unavailable; refresh current policy")
        return rows[0]
    sid=s["id"];out=[]
    if not native_formats.video(r):
        # Clip's introductory shared scope precedes its first ## heading.
        out.append(text.split("## Muse",1)[0].strip())
        out.extend([part("Muse — actual"),part("Actual output and independent review")])
        commands=part("Current native controller proof shapes")
        out.append("\n".join(line for line in commands.splitlines() if not re.match(r"^4\.",line)))
    else:
        shared=part("Scope and fixed routes")
        # Keep global constraints verbatim but only the selected route table.
        other="Authorized reference route" if native_formats.topic_route(r) else "Original topic route"
        shared=re.sub(r"(?m)^\| "+re.escape(other)+r" \|[^\n]*\n(?:^\|[^\n]*\n?)+", "", shared)
        out.append(shared)
        if sid in ("01-research","02-storyboard","01-reference"):
            out.append(part("Story, research and chapter budget"))
        if sid in ("01-research","02-storyboard"):
            stage="**Gemini 01:**" if sid=="01-research" else "**ChatGPT 02:**"
            route=part("Topic route — Gemini")
            paragraphs=[v for v in route.split("\n\n") if v.startswith(stage)]
            if len(paragraphs)!=1:raise Err("Current topic role master instructions unavailable")
            out.append("## Assigned topic-route work\n\n"+paragraphs[0])
        if sid=="01-reference":out.append(part("Reference route — ChatGPT"))
        if sid in ("02-storyboard","01-reference"):out.append(part("Private Gemini package"))
        if sid in ("04-assembly","03-production"):out.append(part("ChatGPT actual-audio production"))
        if sid in ("05-render","03-production"):out.append(part("Final render, review and package"))
        commands=part("Current native controller proof shapes").splitlines()
        keep=[]
        for line in commands:
            if line.startswith("- Topic route:"):
                if sid=="01-research":keep.append(line.split(" Reference route:",1)[0])
                elif sid=="01-reference":keep.append("- Reference route:"+line.split(" Reference route:",1)[1])
            elif line.startswith("- `approve --gate storyline"):
                if sid in ("02-storyboard","01-reference"):keep.append(line)
            elif line.startswith("- Actual Gemini `narration_takes`"):
                if sid in ("04-assembly","03-production"):
                    _,sep,rest=line.partition("ChatGPT `narration`")
                    if not sep:raise Err("Current independent voice proof shape unavailable")
                    keep.append("- ChatGPT `narration`"+rest)
            elif line.startswith("- Topic 05/reference 03 render verification:"):
                if sid in ("05-render","03-production"):keep.append(line)
            elif line.startswith("- Final owner approval"):
                continue
            else:keep.append(line)
        out.append("\n".join(keep))
    return "\n\n".join(out)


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
    visual=visual_quality_guidance(r,s)
    if r.new_format():
        voice=native_formats.video(r) and s["id"]==native_formats.voice_id(r)
        upload=s["id"]==r.upload_step()["id"]
        parts=[f"# Task packet: {r.name} / {s['id']} ({s['agent']})",f"State revision {r.state['revision']}. Blockers: {'; '.join(r.blockers(s)) or 'none'}",policy_text,
               (R/s["role_file"]).read_text(encoding="utf-8"),f"## Deliverable ({s['report']})\n{s['done']}",
               "Relevant current owner approval evidence: "+json.dumps(_native_packet_approvals(r,s,voice),ensure_ascii=False),
               "Selected public-safe review proof: "+json.dumps(_native_packet_review(r,s,voice),ensure_ascii=False)]
        if voice:
            parts.append("Use only actual approved private five-file handoff ("+", ".join(native_formats.DRAFT_FILES)+"), not original reference or unrelated research.")
        else:
            parts.append("Topic: "+str(r.state.get("topic",""))+"\nBrief: "+str(r.state.get("brief",""))+"\nTarget minutes: "+str(r.state.get("minutes") or "not set"))
            if upload:
                if r.gate_approved({"gate":"final"}):parts.append("Exact current final approval mode: "+json.dumps(r.state.get("publication"),ensure_ascii=False))
                else:parts.append("Final review approval is not current. Do not publish.")
                parts.append("Current independent QA: "+str(native_formats.qa_current(r)).lower())
            else:
                if s["id"]==native_formats.first_id(r) and r.state.get("reference"):
                    parts.append("Selected authorized source lead: "+r.state["reference"])
                c=r.state.get("creative") or {}
                if c.get("presets"):
                    controls=plan_controls(c)
                    controls.update({k:c[k] for k in ("caption","beatSeconds","zoom","pan","transitions","composition") if k in c})
                    parts.append("Current selected creative controls: "+json.dumps(controls,ensure_ascii=False))
                parts.append(_role_master(r,s))
            specs=list(s["inputs"])
            if upload and final_review_mode(r):specs=[d+":handoff" for d in r.steps if d!=s["id"]]
            for spec in specs:
                dep,_,mode=spec.partition(":");p=r.dir/r.steps[dep]["report"]
                if p.is_file():parts.append(f"## From {dep}\n"+(p.read_text(encoding="utf-8") if mode=="full" else section(p.read_text(encoding="utf-8")) or ""))
        arts=_native_packet_artifacts(r,s)
        if arts:parts.append("Selected actual artifact evidence: "+json.dumps(arts,ensure_ascii=False))
        if visual:parts.append(visual)
        if handoff_text(r,s):parts.append(handoff_text(r,s))
        if r.st(s["id"]).get("note"):parts.append("## Current assigned note\n"+r.st(s["id"])["note"])
        return "\n\n".join(parts)+"\n"
    if r.short_cycle() and s["id"]=="02-voiceover":
        return "\n".join([f"# Task packet: {r.name} / {s['id']} ({s['agent']})",
            f"State revision {r.state['revision']}. Blockers: {'; '.join(r.blockers(s)) or 'none'}",
            "Use only the exact four approved private handoff files. Do not access or re-analyze the original reference.",
            "Approved private draft proof: "+json.dumps(r.state["short_review"].get("draft"),ensure_ascii=False),handoff_text(r,s),
            *([visual] if visual else []),policy_text,(R/s["role_file"]).read_text(encoding="utf-8")])+"\n"
    fmt = r.state.get("format","short")
    format_note = r.wf["formats"][fmt]["note"]
    out = [f"# Task packet: {r.name} / {s['id']} ({s['agent']})", f"State revision {r.state['revision']}. Blockers: {'; '.join(r.blockers(s)) or 'none'}",
           f"Topic: {r.state.get('topic','')}\nBrief: {r.state.get('brief','')}\nApprovals: {json.dumps(r.state['approvals'])}\nRender backend: {r.state.get('render_backend', 'not recorded') if r.render_step()['gate'] else 'not applicable (clip)'}\nLatest relevant approval evidence (current statuses above): {json.dumps(approval_evidence, ensure_ascii=False)}",
           policy_text, f"## Format\n{format_note} Target minutes: {r.state.get('minutes') or 'not set'}.", f"## Deliverable ({s['report']})\n{s['done']}"]
    if visual:out.append(visual)
    if handoff_text(r,s):out.append(handoff_text(r,s))
    if r.state.get("creative"):
        out.insert(3, creative_brief(r))
        if s["id"]==r.upload_step()["id"]:
            review = [a.get("qa", {}).get("style") for a in r.arts["artifacts"] if a["type"] == "final_video" and a.get("verified")]
            out.append("## Decoded style measurements\n" + json.dumps(review))
    if s['id'] == '01-reference':
        out.append("## Intake choice\n"+json.dumps(r.state["intake"],ensure_ascii=False)+"\nSource: "+str(r.state.get("reference") or "topic")+".")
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
    if s["id"]==r.upload_step()["id"] and final_review_mode(r):
        out.append("## Final review source and current QA proof\n"+json.dumps(r.state.get("short_review"),ensure_ascii=False))
        out.append("## Exact registered output checksums\n"+json.dumps([{k:a.get(k) for k in ("type","sha256","size","verified","file")} for a in arts],ensure_ascii=False))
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
            # Render and final review agents must obtain their actual owner gate
            # before claiming. Preserve this special handoff (not readiness).
            if s["gate"]=="render" and sid==r.render_step()["id"]:
                lines.append(handoff_line(r, s) + " Owner must authorize Internal Hardware before claim/render.")
            elif sid==r.upload_step()["id"]:
                lines.append(handoff_line(r, s) + " Obtain exact owner approval: approve upload review. No agent publication.")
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
    if r.new_format(): return native_formats.handoff(sys.modules[__name__],r)
    if r.short_cycle():
        if r.st("04-upload")["state"]=="done":
            if final_review_mode(r):return "Final review recorded; ready for verified human Upload tab check." if final_review_eligible(r) else "Final review stale; publishing blocked."
            return "Run complete." if r.gate_approved({"gate":"final"}) and r.short_qa_current() else "Publication recorded; evidence changed. Reconcile actual channel result; never post again."
        if r.st("04-upload").get("claimed_at"):
            if final_review_mode(r):return "Final review in progress; never publish from an agent."
            return "Historical upload requires channel reconciliation. Never repeat uncertain publication."
        if r.st("01-reference")["state"]=="claimed":
            if not r.short_reference_current(): return "Reference stage in progress: verify actual reference or explicit original direction before topic review."
            if not r.state["intake"]["topic_confirmed"]: return "Blocked / approval needed: confirm topic after reference review."
            if not r.gate_approved({"gate":"topic"}): return "Blocked / approval needed: owner topic approval."
            if not r.gate_approved({"gate":"storyline"}): return "Blocked / approval needed: approve exact private draft and storyline."
        ready=[handoff_line(r,s) for s in r.available()]
        return "\n".join(ready) if ready else manual_handoff_blockers(r) or "Blocked: review Short evidence."
def validate(root):
    root = Path(root); errors, warns = [], []
    wf=definition(root)
    try:manual_policy.configured(wf)
    except ValueError as exc:errors.append(str(exc))
    for version,route in ((SHORT_SCHEMA,None),(native_formats.VIDEO,"topic"),(native_formats.VIDEO,"reference"),(native_formats.CLIP,None)):
        try:
            graph=definition(root,version,route)
            for spec in graph["steps"]:
                if not (root/spec["role_file"]).is_file():errors.append(f"missing {spec['role_file']}")
                for skill in spec["skills"]:
                    if not (root/"skills"/skill/"SKILL.md").is_file():errors.append(f"missing skill {skill}")
                if spec["gate"] and spec["gate"] not in graph["gates"]:errors.append(f"unknown gate {spec['gate']}")
        except (Err,KeyError,TypeError,ValueError) as exc:errors.append(str(exc))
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
                if sid=="01-reference" and r.state.get("creative"):
                    try:codevideo_pair(r)
                    except Err as exc: errors.append(f"{r.name}: {sid} {exc}")
                g = r.steps[sid]["gate"]
                if not r.gate_approved(r.steps[sid]): errors.append(f"{r.name}: {sid} done without {g} approval")
                if r.new_format() and not native_formats.validate_done(r,sid):errors.append(f"{r.name}: {sid} native evidence missing or stale")
                if r.short_cycle():
                    if sid=="01-reference" and (not r.short_reference_current() or not all(r.gate_approved({"gate":g}) for g in ("topic","storyline"))): errors.append(f"{r.name}: Short draft approval missing or stale")
                    if sid=="02-voiceover" and not r.short_media_current("narration"): errors.append(f"{r.name}: Short narration evidence missing or stale")
                    if sid=="04-upload" and final_review_mode(r) and not final_review_eligible(r):errors.append(f"{r.name}: final review proof missing or stale")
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

def private_short_json(p,*,maximum=None):
    def unique(pairs):
        out={}
        for k,v in pairs:
            if k in out: raise Err("duplicate field in private Short evidence")
            out[k]=v
        return out
    def nonfinite(_): raise Err("invalid nonfinite private Short evidence")
    raw=bounded_private_file(p,maximum) if maximum is not None else p.read_bytes()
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
    if r.steps["03-production"]["agent"]==r.steps["02-voiceover"]["agent"]:raise Err("Independent voice review requires a different assigned producer; owner recovery and reassignment required")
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
        "report_sha256":receipt["report_sha256"],"reviewer":r.steps["03-production"]["agent"],"revision":rev,"at":stamp}
    r.save();print(handoff(r))

def record_short_qa(r,x,stamp,rev):
    if not r.short_cycle(): raise Err("Short QA requires new Short schema")
    if not x.owner_authorized or not x.quote.strip() or rev is None or x.reviewer==r.steps["03-production"]["agent"]: raise Err("independent owner-reviewed QA and current revision required; production agent cannot review their own media")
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

def final_review_mode(r):
    return r.state.get("publication") == {"mode":"review"}

def final_review_blocker(r,s):
    if s["id"]!=r.upload_step()["id"]:return None
    v=r.st(s["id"])
    if final_review_mode(r):
        if s.get("agent") and s["agent"]==r.render_step()["agent"]:return "final reviewer must be independent of the renderer"
        return None
    # Legacy claimed/done stages can only reconcile a real historical upload.
    # Detached historical fixtures without a creation identity remain readable.
    if r.state.get("creation_instance") and v["state"] in ("pending","blocked") and not v.get("claimed_at"):
        return "owner must approve upload review; agent publishing is retired"
    return None

def approve_final_review(r,x):
    return (not x.publish_at and re.fullmatch(r"(?:yes[ ,]+)?(?:please[ ,]+)?approve upload review[.!]?",x.quote.strip(),re.I))

def review_report_hashes(r):
    sid=r.upload_step()["id"]
    rows={k:r.st(k).get("report_sha256") for k in r.steps if k!=sid}
    if any(r.st(k)["state"]!="done" or not manual_policy.hex_value(h,64) or
           not (r.dir/r.steps[k]["report"]).is_file() or (r.dir/r.steps[k]["report"]).is_symlink() or
           file_sha256(r.dir/r.steps[k]["report"])!=h for k,h in rows.items()):
        raise Err("exact completed upstream reports required for final review")
    return rows

def final_review_eligible(r):
    try:
        if not final_review_mode(r) or not r.format_qa_current() or not r.gate_approved({"gate":"final"}):return False
        v=r.st(r.upload_step()["id"]);q=r.state["final_review"]
        expected={"schema","creation_instance","reviewed_head","reviewed_revision","claim_epoch","media_sha256","media_size","qa_scope_sha256","approval_scope_sha256","evidence_sha256","metadata_sha256","metadata_package_sha256","report_sha256","upstream_reports_sha256","reviewer","at","verdict"}
        if (set(q)!=expected or q["schema"]!=1 or q["verdict"]!="verified" or
            not manual_policy.hex_value(q["creation_instance"],32) or q["creation_instance"]!=r.state.get("creation_instance") or
            not manual_policy.hex_value(q["reviewed_head"],40) or type(q["reviewed_revision"]) is not int or q["reviewed_revision"]+1!=r.state["revision"] or
            any(not manual_policy.hex_value(q[k],64) for k in expected if k.endswith("_sha256")) or
            q["reviewer"]!=r.upload_step()["agent"] or q["reviewer"]==r.render_step()["agent"] or
            v["state"]!="done" or q["claim_epoch"]!=v.get("claimed_at") or q["at"]!=v.get("updated") or q["report_sha256"]!=v.get("report_sha256") or
            q["report_sha256"]!=file_sha256(r.dir/r.upload_step()["report"])):return False
        rows=[a for a in r.arts["artifacts"] if a.get("type")=="final_video" and a.get("verified")]
        qa=r.state["short_review" if r.short_cycle() else "format_review"]["qa"]
        final=next(e for e in reversed(r.state["approval_log"]) if e["gate"]=="final")
        if (len(rows)!=1 or q["media_sha256"]!=rows[0]["sha256"] or type(q["media_size"]) is not int or q["media_size"]!=rows[0]["size"] or
            q["qa_scope_sha256"]!=qa["scope_sha256"] or q["approval_scope_sha256"]!=final["scope_sha256"] or q["upstream_reports_sha256"]!=digest(review_report_hashes(r))):return False
        return any(row["step"]==r.upload_step()["id"] and row.get("claimed_at")==q["claim_epoch"] and row["sha256"]==q["metadata_package_sha256"] and
            row["files"]=={"upload-metadata.json":q["metadata_sha256"]} for row in handoff_receipts(r))
    except (KeyError,ValueError,TypeError,OSError,Err,StopIteration):return False

def review_file_digest(r,path,expected,size):
    p=private_short_path(r,path)
    before=p.stat()
    if not stat.S_ISREG(before.st_mode) or type(size) is not int or before.st_size!=size or file_sha256(p)!=expected:
        raise Err("actual private file differs from registered reviewed bytes")
    after=p.stat()
    if (before.st_dev,before.st_ino,before.st_size,before.st_mtime_ns)!=(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns):
        raise Err("private file changed while checking")
    return p

def check_final_review(W,r,x,body,stamp):
    if x.publication_evidence or not x.review_evidence or not final_review_mode(r) or not r.format_qa_current() or not r.gate_approved({"gate":"final"}):
        raise Err("current independent QA, explicit final review approval and private final review evidence required")
    if not manual_policy.hex_value(r.state.get("creation_instance"),32):raise Err("exact current run incarnation required")
    if r.st(r.upload_step()["id"])["state"]!="claimed" or r.upload_step()["agent"]==r.render_step()["agent"]:raise Err("independent current final reviewer required")
    head=getattr(r,"head",None)
    if head is None:
        head=manual_policy.checkout_head(r.root,x.expect_head,r.name)
    if not manual_policy.hex_value(head,40) or getattr(x,"expect_head",None) not in (None,head):raise Err("exact reviewed source head required")
    evidence_path=private_short_path(r,x.review_evidence,maximum=128*1024)
    evidence,evidence_sha=private_short_json(evidence_path,maximum=128*1024)
    if not isinstance(evidence,dict) or set(evidence)-{"schema","metadata_path","files","source_path"} or not {"schema","metadata_path","files"}<=evidence.keys() or evidence["schema"]!=1:
        raise Err("invalid private final review evidence")
    metadata_path=private_short_path(r,evidence["metadata_path"],maximum=64*1024)
    metadata,meta_sha=private_short_json(metadata_path,maximum=64*1024)
    def bounded(v,limit):return isinstance(v,str) and bool(v.strip()) and len(v)<=limit and not any(ord(c)<32 and c not in "\n\t" for c in v)
    if (not isinstance(metadata,dict) or set(metadata)!={"schema","title","description","tags","summary","metadata_status","source_status","source_notes"} or type(metadata["schema"]) is not int or metadata["schema"]!=1 or
        metadata["metadata_status"]!="verified" or metadata["source_status"]!="verified" or not bounded(metadata["title"],100) or not bounded(metadata["description"],5000) or not bounded(metadata["summary"],4000) or not bounded(metadata["source_notes"],8000) or
        not isinstance(metadata["tags"],list) or len(metadata["tags"])>40 or not all(bounded(t,100) for t in metadata["tags"]) or len(set(metadata["tags"]))!=len(metadata["tags"])):
        raise Err("private verified publishing metadata, source assessment and summary required")
    files=evidence["files"];outputs={a["type"]:a for a in r.arts["artifacts"] if a.get("verified")}
    if (not isinstance(files,dict) or set(files)!=set(outputs) or len(outputs)!=len([a for a in r.arts["artifacts"] if a.get("verified")]) or "final_video" not in outputs or len(outputs)>16):
        raise Err("exact private files for every registered verified output required")
    for kind,a in outputs.items():
        if not r.ready(kind):raise Err("current registered verified output required")
        review_file_digest(r,files[kind],a["sha256"],a["size"])
    if r.state["format"]=="clip":
        src=r.state["format_review"].get("source",{})
        f=private_short_path(r,evidence.get("source_path"))
        if file_sha256(f)!=src.get("source_sha256"):raise Err("original Clip source differs from approved rights/identity evidence")
    elif "source_path" in evidence:
        raise Err("unexpected raw source file: use the exact current reviewed intake reports and source assessment")
    v=r.st(r.upload_step()["id"]);qa=r.state["short_review" if r.short_cycle() else "format_review"]["qa"]
    final=next(e for e in reversed(r.state["approval_log"]) if e["gate"]=="final")
    packages=[row for row in handoff_receipts(r) if row["step"]==r.upload_step()["id"] and row.get("claimed_at")==v.get("claimed_at") and row["files"]=={"upload-metadata.json":meta_sha}]
    if len(packages)!=1:raise Err("exact private upload metadata package must be transferred, read back and registered")
    # Only safe digests and attested verdicts belong in Git; metadata and
    # underlying file/source locations remain in the private server package.
    for label,value in (("Verdict","VERIFIED"),("Metadata review","VERIFIED"),("Source review","VERIFIED"),("Final video SHA256",outputs["final_video"]["sha256"]),("Upload metadata SHA256",meta_sha)):
        if re.findall(r"(?m)^"+re.escape(label)+r": (.*)$",body)!=[value]:raise Err("final review report requires exact "+label)
    if re.search(r"https?://|\S+@\S+|(?i:auth\.subhajitkey|bearer\s)",body):raise Err("private source URLs, emails or credentials must not enter the public review report")
    if file_sha256(evidence_path)!=evidence_sha or file_sha256(metadata_path)!=meta_sha:raise Err("private final review evidence changed")
    r.state["final_review"]={"schema":1,"creation_instance":r.state["creation_instance"],"reviewed_head":head,"reviewed_revision":r.state["revision"],"claim_epoch":v["claimed_at"],
        "media_sha256":outputs["final_video"]["sha256"],"media_size":outputs["final_video"]["size"],"qa_scope_sha256":qa["scope_sha256"],"approval_scope_sha256":final["scope_sha256"],
        "evidence_sha256":evidence_sha,"metadata_sha256":meta_sha,"metadata_package_sha256":packages[0]["sha256"],"report_sha256":hashlib.sha256(body.encode("utf-8")).hexdigest(),
        "upstream_reports_sha256":digest(review_report_hashes(r)),"reviewer":r.upload_step()["agent"],"at":stamp,"verdict":"verified"}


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
        claimed=r.st(r.upload_step()["id"])["claimed_at"]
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
    if gate not in ("topic","storyline","render","final") or x.backend is not None and gate!="render" or x.publish_at and gate!="final" or x.draft_dir and gate!="storyline":
        raise Err("invalid Short approval inputs")
    if x.delegated_full and gate!="render": raise Err("delegated Full Access approval limited to Internal Hardware render authorization")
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
                raise Err("verified voice and owner Internal Hardware authorization required before production claim/render")
            voice=r.dir/"02-voiceover.md"
            if not voice.is_file() or file_sha256(voice)!=r.st("02-voiceover").get("report_sha256"): raise Err("voice report changed")
            r.state["render_backend"]=x.backend
        else:
            if r.st("03-production")["state"]!="done" or r.st("04-upload")["state"] not in ("pending","blocked") or r.st("04-upload").get("claimed_at") or not r.short_qa_current() or not r.gate_approved({"gate":"render"}):
                raise Err("actual independent QA and exact render approval required before upload claim")
            quote=x.quote.strip()
            if approve_final_review(r,x):r.state["publication"]={"mode":"review"}
            elif r.state.get("creation_instance") or getattr(r,"head",None) or production_checkout(r.root):raise Err("agent publication retired; exact owner instruction approve upload review required")
            elif x.publish_at:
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
        if final_review_mode(r):check_final_review(sys.modules[__name__],r,x,body,stamp)
        else:check_short_upload_report(r,body,x.publication_evidence)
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

def _bind_verified_source_snapshot(r, snapshot):
    """Accept the verified immutable Git source context from a trusted
    in-process Session, never from CLI flags. The caller has already read the
    expected commit/tree and checked its source blobs, and retains the CAS
    publication obligation. The local snapshot may contain staged candidate
    run files, so do not demand that its mutable state still equals HEAD.
    """
    if not isinstance(snapshot,tuple) or len(snapshot)!=2 or ((r.root/".git").exists() or (r.root/".git").is_symlink()):
        raise Err("verified source snapshot requires an ephemeral Git Session")
    head,tree=snapshot
    if not manual_policy.hex_value(head,40) or not isinstance(tree,Mapping) or len(tree)>100000:
        raise Err("invalid verified source snapshot")
    frozen=dict(tree)
    for path,oid in frozen.items():
        if (not isinstance(path,str) or not path or len(path)>4096 or "\\" in path or
            any(c in ("",".","..") for c in path.split("/")) or any(ord(c)<32 or ord(c)==127 for c in path) or
            not manual_policy.hex_value(oid,40)):
            raise Err("invalid verified source snapshot tree")
    prefix="runs/"+r.name+"/"
    if not {"workflow.json",prefix+"state.json",prefix+"artifacts.json"} <= frozen.keys():
        raise Err("verified source snapshot does not cover this run")
    source=r.root/"workflow.json"
    if not source.is_file() or source.is_symlink() or git_blob(source)!=frozen["workflow.json"]:
        raise Err("verified source snapshot workflow bytes differ")
    r.head=head
    r.tree=MappingProxyType(frozen)

def main(argv=None, *, reference_verifier=None, verified_source_snapshot=None):
    p = argparse.ArgumentParser(prog="workflow.py", description=__doc__)
    p.add_argument("--root", default=str(Path(__file__).resolve().parents[1]))
    sub = p.add_subparsers(dest="cmd", required=True)
    cmds = {}
    for n in "init status next claim complete block approve validate context handoff release artifact finish reject assign assignment-intent inspect recover skip-reference select-topic short-reference short-qa short-voice-review video-reference clip-source format-qa handoff-pack handoff-register".split():
        c = cmds[n] = sub.add_parser(n)
        if n != "validate": c.add_argument("--run", required=True)
        if n in ("claim", "complete", "block", "context", "release", "assign", "assignment-intent", "recover", "handoff-pack","handoff-register"): c.add_argument("--step", required=True)
        if n in ("claim", "complete", "block", "assign", "assignment-intent", "short-reference","short-voice-review","video-reference","clip-source","handoff-pack","handoff-register"): c.add_argument("--agent", required=True)
        if n in ("claim", "complete", "block", "approve", "release", "assign", "assignment-intent", "reject", "recover", "skip-reference", "artifact", "finish", "select-topic", "next", "handoff","short-reference","short-qa","short-voice-review","video-reference","clip-source","format-qa","handoff-register"): c.add_argument("--expect-revision", type=int)
        if n in ("init", "approve", "release", "finish", "reject", "assign", "assignment-intent", "recover", "skip-reference", "select-topic","short-qa","format-qa"): c.add_argument("--owner-authorized", action="store_true")
    for name in ("handoff-pack","handoff-register"):
        cmds[name].add_argument("--archive",required=True)
    cmds["handoff-pack"].add_argument("--directory",required=True)
    cmds["handoff-register"].add_argument("--receipt",required=True)
    cmds["claim"].add_argument("--handoff-input",action="append",default=[],help="verified private ZIP downloaded through current authenticated server receipt (repeat for each current package)")
    cmds["init"].add_argument("--format", default="short", choices=["short", "clip", "video"]); cmds["init"].add_argument("--minutes", type=float); cmds["init"].add_argument("--topic", default=""); cmds["init"].add_argument("--brief", default="")
    packet = cmds["context"].add_mutually_exclusive_group()
    packet.add_argument("--files-only", action="store_true", help="list packet paths as JSON before fetching inputs, without checking readiness")
    packet.add_argument("--known-policy", metavar="BLOB_SHA", help="omit AGENTS.md only if its full Git blob SHA matches the policy already in context")
    cmds["init"].add_argument("--direction", choices=["saved", "reference", "original", "default"])
    cmds["init"].add_argument("--route",choices=("topic","reference"),help="new video route; immutable after init")
    cmds["video-reference"].add_argument("--report",required=True)
    cmds["video-reference"].add_argument("--analysis-evidence",required=True)
    for flag in ("source-receipt","source-path"): cmds["clip-source"].add_argument("--"+flag,required=True)
    for flag in ("draft-dir","takes-dir","takes-manifest","audio-path","alignment-path","qa-path","captions-path","chapter-times-path","source-receipt","source-path","video-path","review"): cmds["format-qa"].add_argument("--"+flag)
    cmds["format-qa"].add_argument("--report",required=True)
    cmds["format-qa"].add_argument("--quote",required=True)
    cmds["format-qa"].add_argument("--reviewer",choices=("Owner","Claude"),required=True)
    cmds["init"].add_argument("--selection", type=Path)
    visual=cmds["init"].add_mutually_exclusive_group()
    visual.add_argument("--visual-effort",choices=VISUAL_EFFORT_LEVELS)
    visual.add_argument("--visual-quality-file",type=Path,help="detached fixture only: exact canonical visual quality JSON")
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
    for name in ("recover","skip-reference"):
        cmds[name].add_argument("--quote", required=True, help="owner's exact authorization")
        cmds[name].add_argument("--reason", required=True)
    cmds["status"].add_argument("--write", action="store_true")
    cmds["approve"].add_argument("--gate", required=True)
    cmds["approve"].add_argument("--quote", default="", help="owner's exact approval words or delegated Console receipt")
    cmds["approve"].add_argument("--delegated-full", action="store_true", help="verified delegated Full Access Console render confirmation only")
    cmds["approve"].add_argument("--backend", choices=RENDER_BACKENDS, help="required for --gate render; Internal Hardware only")
    cmds["approve"].add_argument("--publish-at", help="exact owner-confirmed ISO date/time with timezone for scheduled final approval")
    cmds["complete"].add_argument("--publication-evidence",help="historical upload connector receipt reconciliation only")
    cmds["complete"].add_argument("--review-evidence",help="private actual final-review evidence")
    cmds["complete"].add_argument("--expect-head",help="exact committed source head for final review")
    cmds["complete"].add_argument("--analysis-evidence",help="private actual research evidence for V8 topic route")
    cmds["complete"].add_argument("--report", help="file to install as the step report")
    cmds["complete"].add_argument("--note", default="")
    cmds["block"].add_argument("--reason", required=True)
    cmds["release"].add_argument("--force", action="store_true")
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
    a.add_argument("--type"); a.add_argument("--file"); a.add_argument("--location")
    a.add_argument("--duration", type=float); a.add_argument("--path", help="local copy to verify"); a.add_argument("--by", default="")
    for flag in ("draft-dir","audio-path","alignment-path","takes-dir","takes-manifest","qa-path","captions-path","chapter-times-path","source-receipt","source-path"): a.add_argument("--"+flag)
    x = p.parse_args(argv)
    try:
        if x.cmd == "validate":
            if verified_source_snapshot is not None:raise Err("verified source snapshot is for one existing run")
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
        if verified_source_snapshot is not None:
            if x.cmd=="init":raise Err("verified source snapshot cannot initialize a run")
            _bind_verified_source_snapshot(r,verified_source_snapshot)
        if x.cmd == "init":
            if r.root.resolve()==Path(__file__).resolve().parents[1] or production_checkout(r.root):
                raise Err("Production run creation is restricted to the authenticated Workflow website or Python SDK")
            if r.dir.exists(): raise Err("run exists")
            if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}",r.name) or r.name.startswith("draft-"): raise Err("new run name must be a safe non-draft ASCII slug")
            ref=public_reference(x.reference)
            route=None
            if x.format=="short":r.wf=definition(r.root,SHORT_SCHEMA)
            elif x.format=="clip":r.wf=definition(r.root,native_formats.CLIP)
            else:
                route="reference" if ref else "topic"
                if x.route and x.route!=route:raise Err("video route must match actual explicit topic/reference choice")
                r.wf=definition(r.root,native_formats.VIDEO,route)
            if x.route and not route:raise Err("--route applies only to video")
            if x.minutes is not None and (x.format!="video" or not 0<x.minutes<=25):raise Err("--minutes is for video only, up to 25")
            r.use(x.format)
            manual_policy.configured(r.wf)
            if not x.owner_authorized or not x.quote.strip():
                raise Err("Run initialization requires exact owner authorization (all layers unassigned)")
            r.state={"started_by":"Owner","format":x.format,"minutes":x.minutes,"version":r.wf["version"],"run":r.name,"topic":x.topic.strip(),"brief":x.brief,"revision":0,
                     "approvals":{g:"pending" for g in r.wf["gates"] if g!="render" or x.format!="clip"},
                     "steps":{sid:{"state":"pending"} for sid in r.steps},
                     "manual_assignments":{sid:None for sid in r.steps},
                     "start_authorization":{"quote":x.quote.strip(),"at":now().isoformat()}}
            if x.visual_effort or x.visual_quality_file:
                v={"mode":"effort","level":x.visual_effort} if x.visual_effort else jload(x.visual_quality_file)
                r.state["visual_quality"]=validate_visual_quality(v,x.format)
            if r.short_cycle(): r.state["short_review"]={}
            if r.new_format():
                r.state["format_review"]={}
                if route:r.state["route"]=route
            if x.format=="clip":
                if x.direction or x.selection: raise Err("Clips use their own source intake")
                source_kind="clip_source" if ref else "topic"
            else:
                mode=x.direction or ("reference" if ref else "original" if r.new_format() else None)
                if bool(ref)!=(mode=="reference") or (ref and x.selection):
                    raise Err("Supply --reference URL for reference mode only, without --selection")
                if mode=="reference" and x.topic.strip() and r.short_cycle():
                    raise Err("Ask for the topic after verified reference style publication")
                selected_quality=r.state.get("visual_quality",{})
                if not ref and selected_quality.get("mode")=="saved_style":
                    r.state["creative"]={**selected_quality["controls"],"mode":"saved"}
                else:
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
        mutating = x.cmd in ("claim", "complete", "block", "approve", "release", "artifact", "finish", "reject", "assign", "recover", "skip-reference", "select-topic","short-reference","short-qa","short-voice-review","video-reference","clip-source","format-qa","handoff-register")
        r.action = x.cmd
        if mutating:
            try: os.close(os.open(lock, os.O_CREAT | os.O_EXCL))
            except FileExistsError: raise Err("run is locked by another process")
        try:
            if mutating: r.load()
            if rev is not None and rev != r.state["revision"]: raise Err(f"stale state: revision is {r.state['revision']}")
            stamp = now().isoformat()
            if mutating and rev is None: raise Err("Native format mutation requires exact current revision")
            if x.cmd=="handoff-pack": handoff_pack(r,x);return 0
            if x.cmd=="handoff-register": handoff_register(r,x);return 0
            if x.cmd=="claim":
                check_agent(r.step(x.step),x.agent);handoff_input_check(r,r.step(x.step),x.handoff_input)
            if x.cmd=="complete" and r.step(x.step)["id"]==handoff_producer(r) and not draft_handoff_current(r):
                raise Err("Store, read back and register the exact approved private package before completing this stage")
            if r.new_format() and native_formats.handle(sys.modules[__name__],r,x,stamp,rev,reference_verifier):return 0
            if x.cmd in ("video-reference","clip-source","format-qa"):raise Err("command requires matching native video/clip format")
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
                allowed=(r.st("01-reference")["state"] in ("pending","claimed","blocked") and (r.short_reference_current() if r.reference_intake() else True))
                if r.state["intake"].get("topic_confirmed") or not allowed:
                    raise Err("Confirm topic once, only after direction/reference review and before research")
                if r.reference_intake(): r.pinned_style()
                r.state["topic"]=x.topic.strip(); r.state["intake"].update(topic_confirmed=True,topic_quote=x.quote.strip())
                r.save(); print(handoff(r))
            elif x.cmd in ("recover","skip-reference"):
                if not x.owner_authorized or not x.quote.strip() or not x.reason.strip() or rev is None:
                    raise Err("owner authorization, exact quote, reason and --expect-revision required")
                if x.cmd=="recover":
                    r.recover(r.step(x.step)["id"],stamp,x.quote.strip(),x.reason.strip())
                else:
                    if not r.reference_intake():raise Err("reference branch is not applicable")
                    if r.state["short_review"].get("reference") or r.st("01-reference")["state"] not in ("pending","claimed","blocked"):
                        raise Err("cannot waive a verified or completed reference checkpoint")
                    if not x.direction:raise Err("Choose an explicit non-reference direction; no fallback on reference failure")
                    r.state["creative"]=direction(r.root,x.direction,jload(x.selection) if x.selection else None)
                    r.state["intake"].update(direction_authorized=x.quote.strip(),topic_confirmed=False,source_kind="topic")
                    r.state["intake"].pop("topic_quote",None);r.state["topic"]="";r.state.pop("reference",None)
                    r.state["steps"]["01-reference"]={"state":"pending","updated":stamp,"note":"Owner waived reference: "+x.reason.strip()}
                    r.state.setdefault("reference_log",[]).append({"action":"skip","quote":x.quote.strip(),"revision":r.state["revision"],"at":stamp});r.save()
                print(handoff(r))
            elif x.cmd == "context":
                if x.files_only: print(json.dumps(context_files(r, x.step), indent=2))
                else: print(context(r, x.step, x.known_policy))
            elif x.cmd == "claim":
                s = r.step(x.step); check_agent(s, x.agent); v = r.st(s["id"])
                if v["state"] not in ("pending", "blocked"): raise Err(f"{s['id']} is {v['state']}")
                if s["id"]=="04-upload":
                    if (r.state.get("creation_instance") or getattr(r,"head",None) or production_checkout(r.root)) and not final_review_mode(r):raise Err("agent publication retired; approval for final review required")
                    if v.get("claimed_at") and not final_review_mode(r): raise Err("uncertain upload claim; reconcile, never retry")
                    pub=r.state.get("publication",{})
                    if pub.get("mode")=="schedule" and dt.datetime.fromisoformat(pub["at"].replace("Z","+00:00"))<=now():
                        raise Err("approved schedule passed; fresh owner approval required before upload")
                if r.blockers(s): raise Err("; ".join(r.blockers(s)))
                r.state["steps"][s["id"]] = claim_entry(r,s,stamp); r.save(); print("claimed", s["id"])
            elif x.cmd == "complete":
                s = r.step(x.step); check_agent(s, x.agent); v = r.st(s["id"])
                reconciling=s["id"]=="04-upload" and v["state"]=="blocked" and v.get("claimed_at") and x.publication_evidence
                if v["state"] != "claimed" and not reconciling: raise Err("claim the step first; uncertain Short upload requires actual receipt reconciliation")
                miss = r.blockers(s) + [f"verified artifact '{k}' missing" for k in s.get("produces", []) if not r.ready(k)]
                if miss: raise Err("; ".join(miss))
                if x.analysis_evidence:raise Err("video research evidence requires matching video format")
                if x.publication_evidence and s["id"]!="04-upload":raise Err("publication evidence only for historical upload")
                if x.review_evidence and (s["id"]!="04-upload" or not final_review_mode(r)):raise Err("final review evidence requires the current final review mode")
                complete_short(r,x,s,v,stamp);return 0
            elif x.cmd=="block":
                s=r.step(x.step);check_agent(s,x.agent)
                if r.st(s["id"])["state"]!="claimed":raise Err("claim Short stage before reporting block")
                r.st(s["id"]).update(state="blocked",note=x.reason,updated=stamp);r.save()
            elif x.cmd=="reject":
                if not x.owner_authorized or not x.quote or not x.quote.strip() or not x.reason.strip():raise Err("Short rerender requires exact owner authorization")
                r.recover_short("03-production",stamp,x.quote.strip(),x.reason);print(handoff(r));return 0
            elif x.cmd=="finish":
                if not x.owner_authorized or not r.gate_approved(r.upload_step()) or not r.satisfied("04-upload") or not r.short_qa_current():
                    raise Err("owner verified finished publication required")
                raise Err(("Native final review complete; publication is a separate creator action" if final_review_mode(r) else "Native publication complete")+"; run deletion requires separate protected exact deletion workflow")
            elif x.cmd=="approve":
                approve_short(r,x,stamp,rev);return 0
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
            elif x.cmd == "release":
                s = r.step(x.step); v = r.st(s["id"])
                if not x.owner_authorized: raise Err("release needs --owner-authorized")
                if v["state"] not in ("claimed", "blocked"): raise Err("nothing to release")
                if s["id"]=="04-upload" and v.get("claimed_at") and not final_review_mode(r): raise Err("uncertain upload claim; reconcile actual channel result, never retry")
                require_no_stage_artifacts_for_release(r,s)
                if s["id"]=="03-production":
                    r.state["short_review"].pop("qa",None);r.state["short_review"].pop("voice",None)
                if v["state"] == "claimed" and not x.force:
                    age = now() - dt.datetime.fromisoformat(v.get("updated") or v["claimed_at"])
                    if age < dt.timedelta(hours=r.wf["stale_claim_hours"]): raise Err("claim is not stale (use --force)")
                drop_handoffs(r,[s["id"]]);jdump(r.dir/"artifacts.json",r.arts)
                r.state["steps"][s["id"]] = {"state": "pending", "updated": stamp, "note": "released by owner"}; r.save()
            elif x.cmd=="artifact":
                if x.takes_dir or x.takes_manifest or x.qa_path or x.captions_path or x.chapter_times_path or x.source_receipt or x.source_path:
                    raise Err("media proof options require matching native format")
                hit=next((i for i in r.arts["artifacts"] if i["id"]==x.id),None)
                kind=hit["type"] if hit else x.type
                maker=next((s for s in r.steps.values() if kind in s.get("produces",[])),None)
                if not maker or not maker.get("agent"):raise Err("manual artifact producer assignment required")
                check_agent(maker,x.agent)
                if x.by and not agent_matches(x.agent,x.by):raise Err("Short verification identity cannot be overridden")
                if r.st("04-upload").get("claimed_at"):raise Err("media frozen after upload claim")
                if kind in ("thumbnail","timestamps","final_video"):
                    if not r.gate_approved(r.render_step()):raise Err("owner must choose render backend before registering render outputs")
                    if not r.short_voice_current():raise Err("independent assigned-agent voice review required before render outputs")
                if r.st(maker["id"])["state"]!="claimed" or r.blockers(maker):
                    raise Err("Short media mutation requires current claimed producer and exact approval")
                style_digest=r.pinned_style() if r.reference_intake() else None
                if style_digest and x.action=="verify" and hit and hit.get("style_manifest_sha256")!=style_digest:
                    raise Err("Artifact does not belong to the current pinned reference style")
                if x.action=="add":
                    if hit or not(x.type and x.file and x.location) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}",x.id):
                        raise Err("unique artifact id, type, file and location required")
                    if x.duration is not None and (not math.isfinite(x.duration) or x.duration<=0):raise Err("artifact duration must be positive")
                    u=urlparse(x.location)
                    if u.scheme!="https" or not u.hostname or u.username or u.password or u.query or u.fragment:
                        raise Err("Short media requires an authorized private HTTPS location without credentials or query")
                    if Path(x.file).name!=x.file or not re.fullmatch(r"[A-Za-z0-9._-]{1,128}",x.file):raise Err("public-safe basename only")
                    if x.type in ("narration","timestamps","final_video") and any(a["type"]==x.type for a in r.arts["artifacts"]):
                        raise Err("gating artifact already registered; use owner recovery before replacing")
                    r.arts["artifacts"].append(dict(id=x.id,type=x.type,file=x.file,location="private:sha256:"+manual_policy.hash_text(x.location),
                        size=None,sha256=None,duration=x.duration,source="",license="",generated=True,stored=True,accessible=False,verified=False,
                        **({"style_manifest_sha256":style_digest} if style_digest else {})))
                else:
                    if not hit:raise Err("unknown artifact")
                    f=private_short_path(r,x.path);h=file_sha256(f)
                    proof=verify_short_artifact(r,x,kind,f) if kind in ("narration","timestamps","final_video") else None
                    dur=round(proof["actual_video_duration_seconds" if kind=="final_video" else "actual_duration_seconds"],2) if proof and kind in ("narration","final_video") else None
                    if dur is not None and (not math.isfinite(dur) or dur<=0):raise Err("invalid measured duration")
                    if hit.get("sha256") and hit["sha256"]!=h:raise Err("checksum mismatch")
                    if hit.get("size") and hit["size"]!=f.stat().st_size:raise Err("size mismatch")
                    if hit.get("duration") and dur and abs(hit["duration"]-dur)>.1:raise Err(f"duration mismatch: file is {dur}s")
                    quality=None
                    if kind=="thumbnail":thumbnail_quality(f,local_only=True)
                    if kind=="narration":
                        data,_=media_probe(f,local_only=True)
                        if not any(v.get("codec_type")=="audio" for v in data.get("streams",[])):raise Err("narration requires a readable audio stream")
                    if kind=="final_video":
                        nar=next((a for a in r.arts["artifacts"] if a["type"]=="narration" and a.get("verified")),None)
                        if not nar:raise Err("verified narration required")
                        quality=hit.get("qa") if hit.get("verified") and hit.get("sha256")==h else None
                        if not quality:quality=final_video_quality(f,"short",nar.get("duration"),local_only=True)
                        if r.state.get("creative") and not quality.get("style"):quality["style"]=style_check(f,quality["duration"],r.state["creative"],local_only=True)
                    if file_sha256(f)!=h:raise Err("private asset changed during verification")
                    if proof:hit["short_contract"]=proof
                    hit.update(size=f.stat().st_size,sha256=h,duration=dur or hit.get("duration"),accessible=True,verified=True,verified_by=x.by or maker["agent"],verified_at=stamp)
                    if quality:
                        if style_digest:quality["style_manifest_sha256"]=style_digest
                        hit["qa"]=quality
                r.state["short_review"].pop("qa",None);jdump(r.dir/"artifacts.json",r.arts);r.save();print("ok",x.id)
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
