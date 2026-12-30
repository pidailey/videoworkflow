"""Version 8/9 native controllers. No provider dispatch; private bytes stay local."""
import datetime as dt
import hashlib
import importlib
import json
import math
import re
import shutil
import subprocess
from collections.abc import Mapping
from pathlib import Path
from urllib.parse import urlparse
try:
    from . import assignment_policy as policy
except ImportError:
    import assignment_policy as policy

VIDEO=8
CLIP=9
DRAFT_FILES=("script.md","chapters.json","voice-direction.md","beat-sheet.json","gemini-prompt.md")
VIDEO_TOPIC={"01-research":"Gemini","02-storyboard":"ChatGPT","03-voiceover":"Gemini","04-assembly":"ChatGPT","05-render":"ChatGPT","06-upload":"Claude"}
VIDEO_REFERENCE={"01-reference":"ChatGPT","02-voiceover":"Gemini","03-production":"ChatGPT","04-upload":"Claude"}
CLIP_ROLES={"01-autoclip":"Muse","02-upload":"Claude"}

def require(ok,message):
    if not ok: raise ValueError(message)

def roles(version,route=None):
    if version==VIDEO:
        require(route in ("topic","reference"),"immutable video route required")
        return VIDEO_TOPIC if route=="topic" else VIDEO_REFERENCE
    require(version==CLIP and route is None,"invalid Clip schema or route")
    return CLIP_ROLES

def definition(wf,version,route=None):
    fmt="video" if version==VIDEO else "clip"; v=wf.get(fmt+"_cycle",{})
    required=roles(version,route)
    specs=v.get("routes",{}).get(route,{}).get("steps",[]) if version==VIDEO else v.get("steps",[])
    require(v.get("version")==version and v.get("format")==fmt and [(s["id"],s["agent"]) for s in specs]==list(required.items()),"invalid native format graph")
    # Bind topology, gates and artifact ownership to exact schema. No alternate
    # graph can be admitted simply by retaining the version number.
    if version==CLIP:
        gates=(None,"final");needs=((),("final_video",));produces=(("final_video",),())
    elif route=="topic":
        gates=(None,"topic","storyline",None,"render","final")
        needs=((),(),(),("narration_takes",),("narration","timestamps"),("final_video",))
        produces=((),(),("narration_takes",),("narration","timestamps"),("thumbnail","final_video"),())
    else:
        gates=(None,"storyline","render","final");needs=((),(),("narration_takes",),("final_video",))
        produces=((),("narration_takes",),("narration","timestamps","thumbnail","final_video"),())
    for i,(s,g,n,p) in enumerate(zip(specs,gates,needs,produces)):
        require(s.get("deps")==([list(required)[i-1]] if i else []) and s.get("gate")==g and
                tuple(s.get("needs",[]))==n and tuple(s.get("produces",[]))==p and s.get("report")==s["id"]+".md","invalid native format dependency/approval/artifact graph")
    gs={k:wf["gates"][k] for k in (("topic","final") if version==CLIP else ("topic","storyline","render","final"))}
    return {**wf,"version":version,"route":route,"steps":specs,"formats":{fmt:{"note":v["note"]}},"gates":gs,
            "intake_policy":{"version":2,"host":next(iter(required.values())),"recommended_agents":{fmt:required},"recommendation_only":True}}

def video(r):return r.state["version"]==VIDEO
def topic_route(r):return video(r) and r.state["route"]=="topic"
def ref_route(r):return video(r) and r.state["route"]=="reference"
def first_id(r):return next(iter(r.steps))
def upload_id(r):return list(r.steps)[-1]
def voice_id(r):return "03-voiceover" if topic_route(r) else "02-voiceover"
def assembly_id(r):return "04-assembly" if topic_route(r) else "03-production"
def render_id(r):return "05-render" if topic_route(r) else "03-production" if ref_route(r) else "01-autoclip"
def draft_id(r):return "02-storyboard" if topic_route(r) else "01-reference"
def qa_name(r):return render_id(r)[:2]+"-quality-check.md"
def master_name(r):return "VIDEO_MASTER.md" if video(r) else "CLIP_MASTER.md"
def review(r):return r.state["format_review"]
def sha(path):
    p=Path(path);h=hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):h.update(chunk)
    return h.hexdigest()
def valid_sha(x):return policy.hex_value(x,64)
def proof_digest(v):return policy.digest(v)
def report(r,sid):return r.dir/r.steps[sid]["report"]
def report_sha(r,sid):
    p=report(r,sid);return sha(p) if p.is_file() and not p.is_symlink() else None
def report_current(r,sid):
    return bool(r.st(sid).get("report_sha256") and report_sha(r,sid)==r.st(sid)["report_sha256"])
def checkpoint_current(r,key,sid):
    q=review(r).get(key,{})
    return bool(q.get("report_sha256") and q["report_sha256"]==report_sha(r,sid))
def ref_current(r):
    if not ref_route(r):return True
    if not checkpoint_current(r,"reference","01-reference"):return False
    try:r.pinned_style();return True
    except Exception:return False

def _number(x,lo,hi):return type(x) in (int,float) and math.isfinite(x) and lo<=x<=hi
def _proof(obj,needed):
    require(isinstance(obj,dict) and type(obj.get("schema")) is int and obj["schema"]==1 and all(valid_sha(obj.get(k)) for k in needed),"invalid sanitized native format evidence")

def check_review(r):
    q=review(r)
    allowed=({"research","draft","voice","qa"} if topic_route(r) else {"reference","draft","voice","qa"} if video(r) else {"source","qa"})
    require(isinstance(q,dict) and not set(q)-allowed,"invalid native format review map")
    for k in ("research","reference"):
        if k in q:require(set(q[k])=={"report_sha256","analysis_sha256"} and all(valid_sha(v) for v in q[k].values()),"invalid reviewed intake proof")
    if "draft" in q:
        d=q["draft"];_proof(d,("draft_sha256",))
        require(set(d)=={"schema","draft_sha256","files","language","word_count","chapter_count","beat_count","target_duration_seconds","estimated_duration_seconds","timing_status"} and
                isinstance(d.get("files"),dict) and set(d["files"])==set(DRAFT_FILES) and all(valid_sha(x) for x in d["files"].values()) and
                d["draft_sha256"]==proof_digest(d["files"]) and isinstance(d["language"],str) and 0<len(d["language"])<=64 and
                all(type(d[k]) is int and d[k]>0 for k in ("word_count","chapter_count","beat_count")) and d["timing_status"]=="estimated" and
                all(_number(d[k],.001,1500) for k in ("target_duration_seconds","estimated_duration_seconds")),"invalid private video draft file proof")
    if "source" in q:
        d=q["source"];_proof(d,("source_receipt_sha256","source_sha256","skill_sha256"))
        fields={"schema","source_receipt_sha256","source_sha256","source_duration_seconds","source_start_seconds","source_end_seconds","skill_sha256","rights_status"}
        require(set(d) in (fields,fields|{"source_url_sha256"}) and d.get("rights_status")=="attested" and
                _number(d.get("source_duration_seconds"),30,86400) and _number(d.get("source_start_seconds"),0,d["source_duration_seconds"]) and
                _number(d.get("source_end_seconds"),d["source_start_seconds"]+30,d["source_duration_seconds"]) and
                ("source_url_sha256" not in d or valid_sha(d["source_url_sha256"])) and
                (not r.state.get("reference") or d.get("source_url_sha256")==policy.hash_text(r.state["reference"])),"source rights/identity proof missing")
    for k,fields in (("voice",{"audio_sha256","alignment_sha256","takes_manifest_sha256","draft_sha256","proof_sha256","reviewer","revision","at"}),
                     ("qa",{"report_sha256","private_review_sha256","scope_sha256","quote_sha256","reviewer","revision","at"})):
        if k in q:
            d=q[k];require(isinstance(d,dict) and set(d)==fields and all(valid_sha(d[x]) for x in fields if x.endswith("_sha256")) and
                           type(d["revision"]) is int and 1<=d["revision"]<r.state["revision"] and isinstance(d["at"],str) and d["at"] and
                           (d["reviewer"] in policy.configured(r.wf) and d["reviewer"]==r.steps[assembly_id(r)]["agent"] and d["reviewer"]!=r.steps[voice_id(r)]["agent"] if k=="voice" and video(r) else k=="qa" and d["reviewer"] in ("Owner","Claude") and d["reviewer"]!=r.steps[render_id(r)]["agent"]),"invalid native independent review proof")
    if video(r):
        require(r.state.get("render_backend") in (None,"internal") and set(r.state["approvals"])=={"topic","storyline","render","final"} and
                (r.state.get("minutes") is None or _number(r.state["minutes"],.001,25)),"unsupported video approval/backend/duration")
    else:require("render_backend" not in r.state and r.state.get("minutes") is None and set(r.state["approvals"])=={"topic","final"},"Clip has no video render/storyline gate")

def artifact(r,kind):
    rows=[a for a in r.arts["artifacts"] if a.get("type")==kind]
    return rows[0] if len(rows)==1 else None

def current_art(r,kind):
    a=artifact(r,kind)
    if not a or not r.ready(kind):return False
    if kind=="thumbnail":return True
    p=a.get("format_contract",{})
    if not isinstance(p,dict) or p.get("schema")!=1:return False
    if not video(r):
        src=review(r).get("source",{})
        return (kind=="final_video" and source_current(r) and all(p.get(k)==src.get(k) and valid_sha(p.get(k)) for k in ("source_receipt_sha256","source_sha256","skill_sha256")) and p.get("video_sha256")==a.get("sha256") and p.get("width")==1080 and p.get("height")==1920 and type(p.get("actual_video_duration_seconds")) in (int,float) and 30<=p["actual_video_duration_seconds"]<=50 and p["actual_video_duration_seconds"]<=src["source_end_seconds"]-src["source_start_seconds"]+.001 and
               p.get("visual_playback_review")=="attested" and valid_sha(p.get("qa_sha256")))
    d=review(r).get("draft",{})
    if not d or p.get("draft_sha256")!=d.get("draft_sha256") or p.get("script_sha256")!=d.get("files",{}).get("script.md"):return False
    if kind=="narration_takes":
        return p.get("takes_manifest_sha256")==a.get("sha256") and type(p.get("actual_total_duration_seconds")) in (int,float) and 0<p["actual_total_duration_seconds"]<=1500 and isinstance(p.get("take_sha256s"),list) and bool(p["take_sha256s"]) and all(valid_sha(x) for x in p["take_sha256s"])
    t=artifact(r,"narration_takes")
    if not t or not current_art(r,"narration_takes") or p.get("takes_manifest_sha256")!=t["sha256"]:return False
    if kind=="narration":
        return p.get("audio_sha256")==a.get("sha256") and valid_sha(p.get("alignment_sha256")) and type(p.get("actual_duration_seconds")) in (int,float) and 0<p["actual_duration_seconds"]<=1500
    n=artifact(r,"narration")
    if not n or not current_art(r,"narration") or p.get("audio_sha256")!=n["sha256"] or p.get("alignment_sha256")!=n["format_contract"]["alignment_sha256"]:return False
    if kind=="timestamps":return p.get("alignment_sha256")==a.get("sha256")
    return bool(kind=="final_video" and p.get("video_sha256")==a.get("sha256") and p.get("width")==1920 and p.get("height")==1080 and
                _number(p.get("actual_video_duration_seconds"),max(.001,n["format_contract"]["actual_duration_seconds"]-.25),1500) and
                p.get("visual_playback_review")=="attested" and all(valid_sha(p.get(k)) for k in ("qa_sha256","captions_sha256","chapter_times_sha256")))

def voice_current(r):
    if not video(r):return True
    v=review(r).get("voice");n=artifact(r,"narration")
    return bool(v and n and current_art(r,"narration") and current_art(r,"timestamps") and v["proof_sha256"]==proof_digest(n["format_contract"]) and v["audio_sha256"]==n["sha256"] and v["alignment_sha256"]==n["format_contract"]["alignment_sha256"])

def approval_reports(r,gate):
    if not video(r):return [first_id(r)] if gate in ("qa","final") else []
    ids=list(r.steps)
    if gate=="topic":return [first_id(r)]
    if gate=="storyline":return ids[:ids.index(draft_id(r))+1]
    if gate=="render":return ids[:ids.index(render_id(r))]
    return ids[:-1]

def scope(r,gate,backend=None):
    q=review(r);files=[(sid,report_sha(r,sid)) for sid in approval_reports(r,gate)]
    keys=({"source"} if not video(r) else {"research"} if topic_route(r) else {"reference"})
    if gate!="topic" and video(r):keys.add("draft")
    if video(r) and (gate in ("qa","final") or gate=="render" and topic_route(r)):keys.add("voice")
    if gate=="final":keys.add("qa")
    if gate in ("qa","final") or gate=="render" and topic_route(r):
        for folder in ("art","motion"):
            for p in sorted((r.dir/folder).rglob("*")):
                if p.is_file() and not p.is_symlink():files.append((str(p.relative_to(r.dir)),sha(p)))
    if gate=="final":
        p=r.dir/qa_name(r);files.append((qa_name(r),sha(p) if p.is_file() and not p.is_symlink() else None))
    kinds=set()
    if gate=="render":kinds={"narration_takes"}|({"narration","timestamps"} if topic_route(r) else set())
    if gate in ("qa","final"):kinds={"narration_takes","narration","timestamps","thumbnail","final_video"}
    arts=sorted((a for a in r.arts["artifacts"] if a["type"] in kinds),key=lambda a:a["id"])
    return proof_digest({"version":r.state["version"],"route":r.state.get("route"),"format":r.state["format"],"gate":gate,"run":r.name,"topic":r.state["topic"],"brief":r.state.get("brief"),"minutes":r.state.get("minutes"),"creative":r.state.get("creative"),"reference":r.state.get("reference"),**({"visual_quality":r.state["visual_quality"]} if "visual_quality" in r.state else {}),
        "review":{k:q.get(k) for k in sorted(keys)},"files":files,"artifacts":arts,"backend":backend if gate=="render" else r.state.get("render_backend") if gate in ("qa","final") else None,
        "publication":r.state.get("publication") if gate=="final" else None})

def qa_current(r):
    q=review(r).get("qa");p=r.dir/qa_name(r)
    return bool(q and p.is_file() and not p.is_symlink() and sha(p)==q["report_sha256"] and q["scope_sha256"]==scope(r,"qa")
                and current_art(r,"final_video") and (not video(r) or voice_current(r) and current_art(r,"thumbnail")))

def gate(r,g):return r.gate_approved({"gate":g})

def blockers(r,s):
    sid=s["id"];st=r.st(sid);out=[];record=r.state["manual_assignments"][sid]
    if not s.get("agent") or record is None:out.append("manual agent assignment required")
    elif st["state"] in ("pending","blocked") and not(sid==upload_id(r) and st.get("claimed_at")) and not policy.assignment_current(record):out.append("fresh verified agent capability required")
    if video(r) and sid==assembly_id(r) and s.get("agent") and s["agent"]==r.steps[voice_id(r)]["agent"]:out.append("independent voice review requires a different assigned producer")
    for dep in s["deps"]:
        if not r.satisfied(dep) or not report_current(r,dep):out.append("dependency "+dep+" unfinished or changed")
    if sid!=first_id(r):
        if not r.state["intake"].get("topic_confirmed") or not gate(r,"topic"):out.append("explicit owner topic approval pending or stale")
        if ref_route(r) and not ref_current(r):out.append("verified reference changed")
        if topic_route(r) and not checkpoint_current(r,"research",first_id(r)):out.append("reviewed research changed")
        if video(r) and sid!=draft_id(r) and (not review(r).get("draft") or not gate(r,"storyline")):out.append("approved private storyline/draft missing or stale")
    if s.get("gate") and not gate(r,s["gate"]):out.append("owner approval '"+s["gate"]+"' pending")
    for k in s.get("needs",[]):
        if not current_art(r,k):out.append("verified "+k+" missing or stale")
    if video(r) and ((topic_route(r) and sid=="05-render") or sid==upload_id(r)) and not voice_current(r):out.append("independently reviewed actual narration/alignment missing or stale")
    if sid==upload_id(r) and (not qa_current(r) or video(r) and not gate(r,"render")):out.append("independent current QA/render proof required")
    block=r.final_review_blocker(s)
    return out+([block] if block else [])+r.handoff_blockers(s)

def handoff(W,r):
    u=r.st(upload_id(r))
    if u["state"]=="done":
        if r.final_review_mode():return "Final review recorded; ready for verified human Upload tab check." if r.final_review_eligible() else "Final review stale; publishing blocked."
        return "Run complete." if qa_current(r) and gate(r,"final") else "Publication recorded; reconcile actual channel result, never post again."
    if u.get("claimed_at"):return "Final review in progress; never publish from an agent." if r.final_review_mode() else "Historical upload requires verified receipt reconciliation; never repeat uncertain publication."
    active=r.st(first_id(r))
    if active["state"]=="claimed":
        if ref_route(r) and not ref_current(r):return "Verify actual authorized reference and pinned evidence before topic approval."
        if not video(r) and not source_current(r):return "Verify actual authorized source, pidailey-autoclip capability and rights before owner approval."
        if (ref_route(r) or not video(r)) and not gate(r,"topic"):return "Blocked / approval needed: explicit current owner topic/source approval."
    if video(r) and r.st(draft_id(r))["state"]=="claimed" and not gate(r,"storyline") and (topic_route(r) or gate(r,"topic")):
        return "Blocked / approval needed: exact private draft and storyline approval before assets/voice."
    avail=r.available()
    if avail:return "\n".join(W.handoff_line(r,s) for s in avail)
    return W.manual_handoff_blockers(r) or "Review current format evidence."

def recover(W,r,sid,stamp,quote,reason):
    u=r.st(upload_id(r));require(not u.get("claimed_at") and u["state"] in ("pending","blocked"),"cannot recover after upload claim; reconcile actual result")
    ids=list(r.steps);affected=ids[ids.index(sid):];q=review(r)
    kinds={k for i in affected for k in r.steps[i].get("produces",[])}
    for i in affected:r.state["steps"][i]={"state":"pending","updated":stamp}
    r.state["steps"][sid]["note"]="Owner recovery: "+reason
    if first_id(r) in affected:
        q.clear();r.state["approvals"]["topic"]="pending"
        if ref_route(r):
            r.state["creative"]={"mode":"reference"};r.state["topic"]="";r.state["intake"]["topic_confirmed"]=False;r.state["intake"].pop("topic_quote",None)
    if video(r):
        if draft_id(r) in affected:q.pop("draft",None);r.state["approvals"]["storyline"]="pending"
        if assembly_id(r) in affected:q.pop("voice",None)
        if render_id(r) in affected:r.state["approvals"]["render"]="pending";r.state.pop("render_backend",None)
    if render_id(r) in affected:q.pop("qa",None)
    r.state["approvals"]["final"]="pending";r.state.pop("publication",None);r.state.pop("final_review",None)
    r.arts["artifacts"]=[a for a in r.arts["artifacts"] if a["type"] not in kinds]
    W.drop_handoffs(r,affected)
    r.state.setdefault("recovery_log",[]).append({"step":sid,"from_revision":r.state["revision"],"reset":affected,"quote":quote,"reason":reason,"at":stamp})
    W.jdump(r.dir/"artifacts.json",r.arts);r.save()

def _module(name):
    try:return importlib.import_module("."+name,__package__) if __package__ else importlib.import_module(name)
    except ImportError:raise ValueError("private format validation tools unavailable") from None

def _private(W,r,value,*,directory=False,maxsize=None):return W.private_short_path(r,value,directory=directory,maximum=maxsize)
def _doc(W,r,value,maxsize=4*1024*1024):
    p=_private(W,r,value,maxsize=maxsize);data,digest=W.private_short_json(p);require(sha(p)==digest,"private receipt changed during verification");return data,digest

def draft_proof(W,r,x):
    d=_private(W,r,x.draft_dir,directory=True)
    for name in DRAFT_FILES:_private(W,r,d/name,maxsize=4*1024*1024)
    return d,_module("long_contract").validate_draft(d)

def take_paths(W,r,x):
    d,p=draft_proof(W,r,x);require(p==review(r).get("draft"),"private draft changed after approval")
    return d,_private(W,r,x.takes_dir,directory=True),_private(W,r,x.takes_manifest,maxsize=4*1024*1024)

def voice_paths(W,r,x):
    return (*take_paths(W,r,x),_private(W,r,x.audio_path),_private(W,r,x.alignment_path,maxsize=16*1024*1024))

def final_paths(W,r,x,f):
    return (*voice_paths(W,r,x),_private(W,r,f),_private(W,r,x.qa_path,maxsize=4*1024*1024),
            _private(W,r,x.captions_path,maxsize=16*1024*1024),_private(W,r,x.chapter_times_path,maxsize=4*1024*1024))

def clip_paths(W,r,x,f=None):
    paths=(_private(W,r,x.source_receipt,maxsize=4*1024*1024),_private(W,r,x.source_path))
    if f is None:return paths
    return (*paths,_private(W,r,f),_private(W,r,x.qa_path,maxsize=4*1024*1024))

def body_from(W,path):
    p=Path(path);require(p.is_file() and not p.is_symlink() and 0<p.stat().st_size<=128*1024,"bounded public-safe report required")
    body=p.read_text(encoding="utf-8");require(bool(W.section(body)),"meaningful Handoff report required")
    return p,body

def reference(W,r,x,verifier):
    require(ref_route(r),"video-reference requires immutable V8 reference route")
    W.check_agent(r.steps["01-reference"],x.agent);require(r.st("01-reference")["state"]=="claimed" and "reference" not in review(r),"claim reference; recover before replacing pinned evidence")
    src,body=body_from(W,x.report);W.intake_report(r,body)
    evidence,h=_doc(W,r,x.analysis_evidence)
    require(isinstance(evidence,dict) and evidence.get("source_url")==r.state.get("reference") and evidence.get("source_access")=="verified" and evidence.get("actual_media_processed") is True,"actual authorized reference processing required")
    tax=W.short_contract_module().validate_findings(evidence.get("findings"));require(tax["labels"]["OBSERVED"] or tax["labels"]["MEASURED"],"actual measured/observed evidence required")
    require(re.search(r"(?m)^- Rights: \S.+$",W.section(body) or ""),"reference rights/limits required")
    pair=W.codevideo_pair(r,src);selected=W.direction(r.root,"reference",learned=pair)
    receipt=re.search(r"(?m)^- Codevideo ([0-9a-f]{40}) ",W.section(body) or "");require(receipt,"verified current Codevideo publication required")
    try:selected["style_manifest"]=W.style_manifest.build(r.root,pair,receipt[1],sha(src),verifier=verifier)
    except (ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError):raise ValueError("cannot verify current reference publication") from None
    W.write(report(r,"01-reference"),body);r.state["creative"]=selected
    review(r)["reference"]={"report_sha256":sha(src),"analysis_sha256":h}
    require(ref_current(r),"reference report changed before save");r.save()

def approved_clip_skill(r,digest):
    skill=r.root/"skills/clip/SKILL.md"
    if not skill.is_file() or skill.is_symlink():return False
    raw=skill.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=digest:return False
    if (r.root/".git").exists() or (r.root/".git").is_symlink():
        # Never accept a snapshot binding in a real (or mismatched) checkout.
        # Inspect the committed actual skill, not merely a staged local file.
        try:
            top=subprocess.check_output(["git","rev-parse","--show-toplevel"],cwd=r.root,stderr=subprocess.DEVNULL,timeout=10).decode().strip()
            if Path(top).resolve()!=r.root.resolve():return False
            committed=subprocess.check_output(["git","show","HEAD:skills/clip/SKILL.md"],cwd=r.root,stderr=subprocess.DEVNULL,timeout=10)
        except (OSError,subprocess.SubprocessError):return False
        return hashlib.sha256(committed).hexdigest()==digest
    # A trusted exact live Session supplies an authenticated commit and flat
    # immutable blob map. Bind materialized skill bytes to that actual blob.
    # Do not discover an unrelated ancestor repository from a temp directory.
    head=getattr(r,"head",None);tree=getattr(r,"tree",{})
    oid=hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()
    return bool(policy.hex_value(head,40) and isinstance(tree,Mapping) and tree.get("skills/clip/SKILL.md")==oid)

def source_current(r):
    q=review(r).get("source",{})
    return bool(q and approved_clip_skill(r,q.get("skill_sha256")) and
                (not r.state.get("reference") or q.get("source_url_sha256")==policy.hash_text(r.state["reference"])))

def clip_source(W,r,x):
    require(not video(r),"clip-source applies only to V9 Clip")
    W.check_agent(r.steps[first_id(r)],x.agent);require(r.st(first_id(r))["state"]=="claimed" and "source" not in review(r),"claim autoclip first; recover to replace source")
    proof=_module("clip_contract").validate_source(*clip_paths(W,r,x))
    require(approved_clip_skill(r,proof["skill_sha256"]),"actual repository-approved pidailey-autoclip skill unavailable or differs from receipt")
    require(not r.state.get("reference") or proof.get("source_url_sha256")==policy.hash_text(r.state["reference"]),"actual source receipt does not bind selected public source")
    review(r)["source"]=proof;r.save()

def publication(W,r,x):
    quote=x.quote.strip()
    if W.approve_final_review(r,x):return {"mode":"review"}
    if r.state.get("creation_instance") or getattr(r,"head",None) or W.production_checkout(r.root):raise ValueError("agent publication retired; exact owner instruction approve upload review required")
    if x.publish_at:
        try:when=dt.datetime.fromisoformat(x.publish_at.replace("Z","+00:00"))
        except ValueError:raise ValueError("schedule requires exact ISO date/time with timezone") from None
        require(when.tzinfo is not None and when>W.now() and x.publish_at in quote and "schedule" in quote.lower(),"exact owner-confirmed future schedule required")
        return {"mode":"schedule","at":x.publish_at}
    if re.fullmatch(r"(?:yes[ ,]+)?(?:please[ ,]+)?upload now[.!]?",quote,re.I):return {"mode":"now"}
    if re.fullmatch(r"(?:yes[ ,]+)?(?:please[ ,]+)?upload now[, ]+private[.!]?",quote,re.I):return {"mode":"private"}
    raise ValueError("exact owner instruction upload now, upload now private, or schedule required")

def approve(W,r,x,stamp,rev):
    g=x.gate;require(x.owner_authorized and x.quote.strip() and rev is not None and g in r.state["approvals"],"exact owner approval/revision and applicable gate required")
    require((not x.backend or g=="render") and (not x.publish_at or g=="final") and (not x.draft_dir or g=="storyline") and (not x.delegated_full or g=="render"),"invalid native gate inputs")
    require(r.state["intake"].get("topic_confirmed"),"explicit owner topic required")
    if video(r):require(not ref_route(r) or ref_current(r),"verified reference required")
    if g=="topic":
        if topic_route(r):require(r.satisfied(first_id(r)) and checkpoint_current(r,"research",first_id(r)) and report_current(r,first_id(r)),"complete actual research before topic approval")
        elif ref_route(r):require(r.st(first_id(r))["state"]=="claimed" and ref_current(r),"reference review must be current")
        else:require(r.st(first_id(r))["state"]=="claimed" and source_current(r),"qualified actual Clip source required")
    else:require(gate(r,"topic"),"current owner topic/source approval required")
    if g=="storyline":
        require(video(r) and r.st(draft_id(r))["state"]=="claimed","storyline review within claimed storyboard/reference")
        require(bool(report_sha(r,draft_id(r))),"safe storyboard/reference report required before approval")
        _,proof=draft_proof(W,r,x)
        require(not review(r).get("draft") or review(r)["draft"]==proof,"approved draft changed; recover before replacing")
        review(r)["draft"]=proof
    elif g=="render":
        require(video(r) and x.backend in W.RENDER_BACKENDS and gate(r,"storyline") and r.st(render_id(r))["state"] in ("pending","blocked") and not r.st(render_id(r)).get("claimed_at"),"owner Internal Hardware authorization before claim required")
        require(all(r.satisfied(d) and report_current(r,d) for d in r.steps[render_id(r)]["deps"]) and current_art(r,"narration_takes") and (not topic_route(r) or voice_current(r)),"verified current prior voice/assembly required")
        r.state["render_backend"]=x.backend
    elif g=="final":
        require(r.satisfied(render_id(r)) and qa_current(r) and (not video(r) or gate(r,"storyline") and gate(r,"render")) and r.st(upload_id(r))["state"] in ("pending","blocked") and not r.st(upload_id(r)).get("claimed_at"),"current independent QA and final approval needed before upload")
        r.state["publication"]=publication(W,r,x)
    entry={"gate":g,"quote":x.quote.strip(),"at":stamp,"revision":rev,"scope_sha256":scope(r,g,x.backend),**W.delegated_evidence(x,"render_backend",x.backend,rev)}
    if g=="render":entry["backend"]=x.backend
    r.state["approvals"][g]="approved";r.state.setdefault("approval_log",[]).append(entry);r.save()

def _match_long(r,p,kind):
    d=review(r).get("draft",{});require(p.get("draft_sha256")==d.get("draft_sha256") and p.get("script_sha256")==d.get("files",{}).get("script.md"),"verified media not bound to approved private draft")
    if kind!="narration_takes":
        t=artifact(r,"narration_takes")
        require(t and current_art(r,"narration_takes") and p.get("takes_manifest_sha256")==t["sha256"] and p.get("take_sha256s")==t["format_contract"].get("take_sha256s"),"actual takes differ from approved verified manifest")
    if kind in ("timestamps","final_video"):
        n=artifact(r,"narration")
        require(n and current_art(r,"narration") and all(p.get(k)==v for k,v in n["format_contract"].items()),"actual master/align evidence differs from independently verified narration")

def _match_clip(r,p):
    s=review(r).get("source",{})
    require(s and all(p.get(k)==v for k,v in s.items()),"clip result differs from qualified actual source selection")

def verified_proof(W,r,x,kind,f):
    if not video(r):
        require(kind=="final_video","unsupported Clip output type")
        p=_module("clip_contract").validate_result(*clip_paths(W,r,x,f));_match_clip(r,p);return p
    mod=_module("long_contract")
    if kind=="narration_takes":
        paths=take_paths(W,r,x);require(sha(f)==sha(paths[-1]),"manifest bytes must match verified actual takes")
        p=mod.validate_takes(*paths)
    elif kind in ("narration","timestamps"):
        paths=voice_paths(W,r,x);require(sha(f)==sha(paths[-2] if kind=="narration" else paths[-1]),"master/align bytes differ from selected actual file")
        p=mod.validate_voice(*paths)
    elif kind=="final_video":p=mod.validate_final(*final_paths(W,r,x,f))
    else:raise ValueError("unsupported video artifact type")
    _match_long(r,p,kind);return p

def artifact_action(W,r,x,stamp,rev):
    hit=next((a for a in r.arts["artifacts"] if a["id"]==x.id),None);kind=hit["type"] if hit else x.type
    maker=next((s for s in r.steps.values() if kind in s.get("produces",[])),None)
    require(maker and r.st(maker["id"])["state"]=="claimed" and not blockers(r,maker),"current assigned producer claim and owner gates required")
    W.check_agent(maker,x.agent)
    require(not r.st(upload_id(r)).get("claimed_at") and (not x.by or W.agent_matches(x.agent,x.by)),"media frozen after upload claim or verifier identity invalid")
    if video(r) and kind in ("thumbnail","final_video"):require(voice_current(r) and gate(r,"render"),"actual independently reviewed narration and approved render required")
    if not video(r):require(source_current(r) and gate(r,"topic"),"verified source rights and exact owner source approval required before clipping")
    if x.action=="add":
        require(not hit and not artifact(r,kind) and x.type and x.file and x.location and re.fullmatch(r"[A-Za-z0-9_-]{1,128}",x.id),"unique gating artifact ID/type required")
        u=urlparse(x.location)
        require(u.scheme=="https" and u.hostname and not(u.username or u.password or u.query or u.fragment) and re.fullmatch(r"[A-Za-z0-9._-]{1,128}",x.file),"private authorized locator and public-safe filename only")
        require(x.duration is None or math.isfinite(x.duration) and x.duration>0,"invalid duration")
        row={"id":x.id,"type":kind,"file":x.file,"location":"private:sha256:"+policy.hash_text(x.location),"size":None,"sha256":None,"duration":x.duration,"source":"","license":"","generated":True,"stored":True,"accessible":False,"verified":False}
        if r.reference_intake():row["style_manifest_sha256"]=r.pinned_style()
        r.arts["artifacts"].append(row)
    else:
        require(hit and not hit.get("verified"),"actual registered unverified artifact required; recover to replace")
        f=_private(W,r,x.path);h=sha(f);size=f.stat().st_size
        if kind=="thumbnail":
            require(f.suffix.lower() in (".png",".jpg",".jpeg",".webp",".svg"),"private thumbnail image required")
            # SVG parse is local; raster image uses a local-only ffprobe.
            if f.suffix.lower()==".svg":W.thumbnail_quality(f)
            else:
                p=subprocess.run(["ffprobe","-v","error","-protocol_whitelist","file,pipe","-show_streams","-of","json",str(f)],capture_output=True,text=True,timeout=60)
                streams=json.loads(p.stdout).get("streams",[]);require(not p.returncode and len(streams)==1 and streams[0].get("codec_name") in ("png","mjpeg","webp") and min(streams[0].get("width",0),streams[0].get("height",0))>0,"invalid actual thumbnail")
            proof=None;duration=None
        else:
            proof=verified_proof(W,r,x,kind,f)
            duration=proof.get("actual_total_duration_seconds") if kind=="narration_takes" else proof.get("actual_duration_seconds") if kind=="narration" else proof.get("actual_video_duration_seconds") if kind=="final_video" else None
            key={"narration_takes":"takes_manifest_sha256","narration":"audio_sha256","timestamps":"alignment_sha256","final_video":"video_sha256"}[kind]
            require(proof.get(key)==h and sha(f)==h,"actual media changed during validation")
        require(not hit.get("duration") or duration is None or abs(hit["duration"]-duration)<=.1,"reported duration differs from actual measurement")
        hit.update(size=size,sha256=h,duration=duration or hit.get("duration"),accessible=True,verified=True,verified_by=maker["agent"],verified_at=stamp)
        if proof:
            hit["format_contract"]=proof
            if kind=="final_video":hit["qa"]={k:proof[k] for k in ("width","height","actual_video_duration_seconds","technical_timing_status")}
        if kind=="narration":
            require(maker["agent"]!=r.steps[voice_id(r)]["agent"],"independent voice review requires a different assigned producer; owner recovery and reassignment required")
            review(r)["voice"]={k:proof[k] for k in ("audio_sha256","alignment_sha256","takes_manifest_sha256","draft_sha256")}
            review(r)["voice"].update(proof_sha256=proof_digest(proof),reviewer=maker["agent"],revision=rev,at=stamp)
    review(r).pop("qa",None);W.jdump(r.dir/"artifacts.json",r.arts);r.save()

def record_qa(W,r,x,stamp,rev):
    require(x.owner_authorized and x.quote.strip() and x.reviewer in ("Owner","Claude") and x.reviewer!=r.steps[render_id(r)]["agent"] and r.st(render_id(r))["state"]=="claimed" and not r.st(upload_id(r)).get("claimed_at"),"independent owner-reviewed QA before upload required")
    require(not blockers(r,r.steps[render_id(r)]) and current_art(r,"final_video") and (not video(r) or voice_current(r) and current_art(r,"thumbnail")),"actual current verified media required")
    require(bool(report_sha(r,render_id(r))),"safe production report required before independent QA")
    f=_private(W,r,x.video_path)
    if video(r):p=_module("long_contract").validate_observed_review(*final_paths(W,r,x,f),_private(W,r,x.review,maxsize=4*1024*1024));_match_long(r,p,"final_video")
    else:p=_module("clip_contract").validate_observed_review(*clip_paths(W,r,x,f),_private(W,r,x.review,maxsize=4*1024*1024));_match_clip(r,p)
    a=artifact(r,"final_video");require({k:v for k,v in p.items() if k!="report_sha256"}==a["format_contract"] and valid_sha(p.get("report_sha256")),"independent actual QA differs from verified final media")
    src,body=body_from(W,x.report)
    for label,value in (("Verdict","PASS"),("Audio review","PASS"),("Caption sync","PASS"),("Independent reviewer",x.reviewer),("Final video SHA256",a["sha256"])):
        require(re.findall(r"(?m)^"+re.escape(label)+r": (.*)$",body)==[value],"independent QA requires exact "+label)
    W.write(r.dir/qa_name(r),body)
    review(r)["qa"]={"report_sha256":sha(r.dir/qa_name(r)),"private_review_sha256":p["report_sha256"],"scope_sha256":scope(r,"qa"),"quote_sha256":policy.hash_text(x.quote.strip()),"reviewer":x.reviewer,"revision":rev,"at":stamp}
    r.save()

def check_publication(W,r,body,evidence):
    data,digest=_doc(W,r,evidence,maxsize=128*1024)
    require(isinstance(data,dict),"actual private connector readback required")
    claim=r.st(upload_id(r)).get("claimed_at")
    raw=data.get("scheduled_created_at") if r.state["publication"]["mode"]=="schedule" else data.get("published_at")
    try:
        claimed=dt.datetime.fromisoformat(claim.replace("Z","+00:00"))
        actual=dt.datetime.fromisoformat(raw.replace("Z","+00:00"))
        require(claimed.tzinfo is not None and actual.tzinfo is not None and claimed<=actual<=W.now()+dt.timedelta(minutes=5),
                "actual upload/schedule receipt must occur after exact current authorization claim")
    except (ValueError,TypeError,AttributeError):
        raise ValueError("actual upload/schedule receipt time must bind exact current authorization claim") from None
    W.check_short_upload_report(r,body,evidence)
    require(sha(evidence)==digest,"private publication receipt changed during claim verification")

def complete(W,r,x,stamp):
    s=r.step(x.step);sid=s["id"];v=r.st(sid);W.check_agent(s,x.agent)
    require(v["state"]=="claimed" or sid==upload_id(r) and v["state"]=="blocked" and v.get("claimed_at") and x.publication_evidence,"claim stage first; uncertain upload requires receipt-only reconciliation")
    require(not blockers(r,s) and all(current_art(r,k) for k in s.get("produces",[])),"stage owner/dependency/artifact proof missing or stale")
    p=report(r,sid);src,body=body_from(W,x.report or p)
    if topic_route(r) and sid=="01-research":
        data,h=_doc(W,r,x.analysis_evidence);require(isinstance(data,dict),"actual original research evidence required")
        tax=W.short_contract_module().validate_findings(data.get("findings"));require(tax["labels"]["OBSERVED"] or tax["labels"]["MEASURED"] or tax["labels"]["INFERRED"] or tax["labels"]["RECOMMENDED"],"research evidence and editorial limits required")
        require(r.state["topic"] in body,"exact owner topic required in public-safe research handoff")
        review(r)["research"]={"report_sha256":sha(src),"analysis_sha256":h}
    if video(r) and sid==draft_id(r):
        require(gate(r,"topic") and gate(r,"storyline") and review(r).get("draft") and report_sha(r,sid)==sha(src),"exact owner-reviewed private draft and safe report required")
        if ref_route(r):require(ref_current(r),"verified current reference proof required")
    if video(r) and sid==assembly_id(r):require(voice_current(r),"actual independently reviewed master/align required before assembly completion")
    if sid==render_id(r):require(qa_current(r) and report_sha(r,sid)==sha(src) and gate(r,"topic"),"current actual independent QA requires exact reviewed safe production report")
    if getattr(x,"review_evidence",None) and (sid!=upload_id(r) or not r.final_review_mode()):raise ValueError("final review evidence requires the current final review mode")
    if sid==upload_id(r):
        if r.final_review_mode():W.check_final_review(W,r,x,body,stamp)
        else:check_publication(W,r,body,x.publication_evidence)
    if src.resolve()!=p.resolve():W.write(p,body)
    v.update(state="done",updated=stamp,note=x.note,report_sha256=sha(p));r.save()

def handle(W,r,x,stamp,rev,verifier):
    """True means handled by new format; existing signed assignment/read paths remain shared."""
    action=x.cmd
    if action in ("video-reference","clip-source","format-qa","approve","complete","artifact","claim","block","release","recover","reject","skip-reference","select-topic","finish"):
        require(rev is not None,"native format mutation requires exact current revision")
    if action=="video-reference":reference(W,r,x,verifier)
    elif action=="clip-source":clip_source(W,r,x)
    elif action=="format-qa":record_qa(W,r,x,stamp,rev)
    elif action=="approve":approve(W,r,x,stamp,rev)
    elif action=="complete":complete(W,r,x,stamp)
    elif action=="artifact":artifact_action(W,r,x,stamp,rev)
    elif action=="claim":
        s=r.step(x.step);sid=s["id"];v=r.st(sid);W.check_agent(s,x.agent)
        require(v["state"] in ("pending","blocked") and not blockers(r,s),"stage blocked or stale")
        if sid==upload_id(r):
            require((not (r.state.get("creation_instance") or getattr(r,"head",None) or W.production_checkout(r.root)) or r.final_review_mode()) and (not v.get("claimed_at") or r.final_review_mode()),"agent publication retired or uncertain historical upload claim; reconcile only")
            pub=r.state.get("publication",{})
            if pub.get("mode")=="schedule":require(dt.datetime.fromisoformat(pub["at"].replace("Z","+00:00"))>W.now(),"approved schedule passed; fresh owner approval required")
        r.state["steps"][sid]=W.claim_entry(r,s,stamp);r.save()
    elif action=="block":
        s=r.step(x.step);W.check_agent(s,x.agent);v=r.st(s["id"]);require(v["state"]=="claimed","claim actual stage before reporting block")
        v.update(state="blocked",note=x.reason,updated=stamp);r.save()
    elif action=="release":
        s=r.step(x.step);sid=s["id"];v=r.st(sid);require(x.owner_authorized and v["state"] in ("claimed","blocked"),"owner release of claimed/blocked stage required")
        require(sid!=upload_id(r) or not v.get("claimed_at") or r.final_review_mode(),"uncertain upload; receipt-only reconciliation required")
        if v["state"]=="claimed" and not x.force:require(W.now()-dt.datetime.fromisoformat(v.get("updated") or v["claimed_at"])>=dt.timedelta(hours=r.wf["stale_claim_hours"]),"claim not stale")
        W.require_no_stage_artifacts_for_release(r,s)
        if video(r) and sid==assembly_id(r) and review(r).get("voice"):
            raise ValueError("verified voice proof already exists; use owner recovery before changing the assigned reviewer")
        if sid==render_id(r):review(r).pop("qa",None)
        W.drop_handoffs(r,[sid]);W.jdump(r.dir/"artifacts.json",r.arts)
        r.state["steps"][sid]={"state":"pending","updated":stamp,"note":"released by owner"};r.save()
    elif action in ("recover","reject"):
        require(x.owner_authorized and x.quote and x.quote.strip() and x.reason.strip(),"exact owner recovery authorization required")
        recover(W,r,r.step(x.step)["id"] if action=="recover" else render_id(r),stamp,x.quote.strip(),x.reason.strip())
    elif action=="skip-reference":raise ValueError("video route is immutable; explicitly initialize a new original topic route rather than waive unavailable reference")
    elif action=="select-topic":
        require(x.owner_authorized and x.quote.strip() and x.topic.strip() and not r.state["intake"].get("topic_confirmed") and r.st(first_id(r))["state"] in ("pending","claimed","blocked"),"exact new topic choice required before downstream work")
        require(ref_route(r) and ref_current(r) or not video(r) and source_current(r),"verify actual source/reference before new topic confirmation")
        r.state["topic"]=x.topic.strip();r.state["intake"].update(topic_confirmed=True,topic_quote=x.quote.strip());r.save()
    elif action=="finish":
        require(x.owner_authorized and r.satisfied(upload_id(r)) and gate(r,"final") and qa_current(r),"owner verified finished publication required")
        raise ValueError("native format publication complete; run deletion requires separate protected exact deletion workflow")
    else:return False
    print(handoff(W,r));return True

def validate_done(r,sid):
    if r.st(sid)["state"]!="done":return True
    s=r.steps[sid]
    if blockers(r,s) or any(not current_art(r,k) for k in s.get("produces",[])):return False
    if topic_route(r) and sid==first_id(r) and not checkpoint_current(r,"research",sid):return False
    if video(r) and sid==draft_id(r) and not(gate(r,"topic") and gate(r,"storyline") and review(r).get("draft")):return False
    if video(r) and sid==assembly_id(r) and not voice_current(r):return False
    if sid==render_id(r) and not qa_current(r):return False
    if sid==upload_id(r) and r.final_review_mode() and not r.final_review_eligible():return False
    return True
