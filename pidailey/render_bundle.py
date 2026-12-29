"""Bounded exact-head private renderer bundle for Better Colab MCP."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import zipfile

from scripts import workflow as wf, render_provenance as provenance

MAX_FILES=350
MAX_BYTES=128*1024*1024
FONT_SHA256="0fcbdb5cbeea00ae532352c7c94a7d288ebc911ba85f4d595012032dcab64ba8"


def _sha(data): return hashlib.sha256(data).hexdigest()


def _allowed(path, prefix, ids):
    fixed={"assets/Pidailey-logo.png.b64","codevideo/check.mjs","codevideo/styles/ink.json",
           "codevideo/presets/index.json","codevideo/presets/catalog.mjs","codevideo/presets/verify.mjs",
           "skills/short/package.json","skills/short/package-lock.json"}
    if path in fixed: return True
    if any(path.startswith(p) and path.endswith(".mjs") for p in
           ("codevideo/assets/","codevideo/motion/","skills/short/scripts/")): return True
    if path.startswith(("codevideo/styles/learned/","codevideo/motion/learned/")):
        return PurePosixPath(path).stem in ids and path.endswith(".json")
    if path.startswith((prefix+"art/",prefix+"motion/")):
        return PurePosixPath(path).suffix.lower() in (".mjs",".js",".json",".svg",".png",".jpg",".jpeg",".webp",".wav",".mp3",".m4a",".srt")
    return False


def build(source, run, narration, destination):
    """Extract ONLY reviewed committed files plus registered local narration.

    Caller has already verified live gate/claim and exact source head. No
    connector fetches, arbitrary local paths, repository secrets, or URLs.
    """
    if run.state.get("version")==7 and run.state.get("format")=="short":
        raise ValueError("Better Colab MCP is not enabled for the new Short v7 production contract")
    if run.state["format"] not in ("short","video"):
        raise ValueError("Better Colab MCP is not a Clip backend")
    if not run.state.get("creative",{}).get("presets"):
        raise ValueError("Better Colab MCP requires an explicit pinned style and motion selection")
    wf.codevideo_pair(run,check_plan=True)
    prefix="runs/"+run.name+"/"
    narration=Path(narration)
    record=next((a for a in run.arts["artifacts"] if a["type"]=="narration" and a.get("verified")),None)
    if (not record or narration.is_symlink() or not narration.is_file()
            or not 0<narration.stat().st_size<=MAX_BYTES
            or wf.file_sha256(narration)!=record.get("sha256")
            or narration.stat().st_size!=record.get("size")):
        raise ValueError("supply the exact local verified narration bytes")
    suffix=Path(record.get("file","")).suffix.lower()
    if suffix not in (".wav",".mp3",".m4a",".aac",".flac"):
        raise ValueError("unsupported verified narration file type")
    if (run.dir/"music.txt").exists():
        raise ValueError("legacy Drive music link is not a Better Colab MCP input; use authorized local audio in the reviewed motion plan")
    c=run.state["creative"]
    ids=set(c["presets"].values())
    if c.get("captionPreset") not in (None,"brand"): ids.add(c["captionPreset"])
    raw=source.git("ls-tree","-rz",run.head,"--","assets/Pidailey-logo.png.b64","codevideo/check.mjs",
                   "codevideo/assets","codevideo/motion","codevideo/presets","codevideo/styles",
                   "skills/short/scripts","skills/short/package.json","skills/short/package-lock.json",
                   prefix+"art",prefix+"motion")
    objects={}
    for item in raw.split(b"\0"):
        if not item: continue
        meta,name=item.split(b"\t",1)
        mode,kind,oid=meta.split()
        path=name.decode("utf-8")
        if not _allowed(path,prefix,ids): continue
        if mode!=b"100644" or kind!=b"blob" or not re.fullmatch(rb"[0-9a-f]{40}",oid) or not re.fullmatch(r"[A-Za-z0-9._/-]+",path) or ".." in PurePosixPath(path).parts:
            raise ValueError("non-regular or unsafe render input")
        objects[path]=oid.decode()
    required={"codevideo/presets/index.json","codevideo/check.mjs","codevideo/styles/ink.json",
              "assets/Pidailey-logo.png.b64","skills/short/package-lock.json","skills/short/package.json",
              prefix+"art/plan.json",prefix+"motion/motion.mjs"}
    if not required<=set(objects) or len(objects)>MAX_FILES:
        raise ValueError("missing or excessive exact committed render files")
    sizes=source.git("cat-file","--batch-check=%(objectname) %(objecttype) %(objectsize)",data=b"".join(o.encode()+b"\n" for o in objects.values())).splitlines()
    if len(sizes)!=len(objects): raise ValueError("partial source size proof")
    total=narration.stat().st_size
    for line,oid in zip(sizes,objects.values()):
        got,kind,size=line.split();n=int(size)
        if got.decode()!=oid or kind!=b"blob" or not 0<=n<=8_388_608: raise ValueError("invalid or oversized source blob")
        total+=n
        if total>MAX_BYTES: raise ValueError("render bundle exceeds private transfer cap")
    files=source.read(run.head,objects)
    from .live import git_blob
    if set(files)!=set(objects) or any(git_blob(files[p])!=o for p,o in objects.items()):
        raise ValueError("render source blob mismatch")
    narration_bytes=narration.read_bytes()
    if _sha(narration_bytes)!=record["sha256"]: raise ValueError("narration changed while bundling")
    files["verified-narration"+suffix]=narration_bytes
    if sum(map(len,files.values()))>MAX_BYTES: raise ValueError("render bundle exceeds private transfer cap")
    active=run.st("09-render-qa")
    approval=next((e for e in reversed(run.state.get("approval_log",[])) if e.get("gate")=="render"),None)
    if active.get("state")!="claimed" or not active.get("claimed_at") or not active.get("agent") or not approval or not run.gate_approved(run.step("09")):
        raise ValueError("exact active render claim and approval required")
    manifest={"schema":1,"upstream":provenance.UPSTREAM,"run":run.name,"head":run.head,
              "revision":run.state["revision"],"format":run.state["format"],
              "state_sha256":run.state["revision_log"][-1]["state_sha256"],
              "gate_sha256":run.approval_scope("render","better_colab_mcp"),"claim_agent":active["agent"],"claimed_at":active["claimed_at"],
              "approval_sha256":_sha(json.dumps(approval,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()),
              "style_manifest_sha256":run.style_digest(),"narration":"verified-narration"+suffix,
              "narration_sha256":record["sha256"],
              "files":[{"path":p,"sha256":_sha(data),"size":len(data)} for p,data in sorted(files.items())]}
    manifest_bytes=json.dumps(manifest,sort_keys=True,separators=(",",":")).encode()
    destination=Path(destination)
    with zipfile.ZipFile(destination,"x",compression=zipfile.ZIP_DEFLATED) as archive:
        for p,data in sorted({**files,"render-manifest.json":manifest_bytes}.items()):
            info=zipfile.ZipInfo(p);info.create_system=3;info.external_attr=0o100600<<16
            info.compress_type=zipfile.ZIP_DEFLATED
            archive.writestr(info,data)
    if destination.stat().st_size>MAX_BYTES:
        raise ValueError("compressed bundle exceeds private transfer cap")
    return manifest,_sha(manifest_bytes),wf.file_sha256(destination)
