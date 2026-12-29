"""Private Better Colab MCP output receipt: exact HMAC, never public token."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import subprocess

AUD = "pidailey-better-colab-render-v1"
UPSTREAM = "b9e8fc254af561336142949885dd65b7222cc85a"
FIELDS = {"aud","backend","upstream","run","head","revision","state_sha256","gate_sha256",
          "style_manifest_sha256","bundle_manifest_sha256","narration_sha256","output_sha256","claim_agent","claimed_at","approval_sha256",
          "raw_sha256","job","gpu","tier"}
KEY_ENV="PIDAILEY_BETTER_COLAB_PROVENANCE_SECRET"


def _key():
    secret=os.environ.get(KEY_ENV,"")
    if re.fullmatch(r"[0-9a-f]{64}",secret) is None:
        raise ValueError("private render provenance verifier is unavailable")
    return bytes.fromhex(secret)


def _b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=")


def _decode(part):
    if re.fullmatch(r"[A-Za-z0-9_-]{1,4096}",part) is None:
        raise ValueError("invalid render provenance")
    data=base64.urlsafe_b64decode(part+"="*(-len(part)%4))
    if _b64(data).decode()!=part: raise ValueError("invalid render provenance")
    return data


def _pairs(items):
    result={}
    for k,v in items:
        if k in result: raise ValueError("duplicate provenance field")
        result[k]=v
    return result


def _validate(claim):
    if (not isinstance(claim,dict) or set(claim)!=FIELDS or claim["aud"]!=AUD
            or claim["backend"]!="better_colab_mcp" or claim["upstream"]!=UPSTREAM
            or claim["gpu"]!="T4" or claim["tier"]!="free"
            or type(claim["revision"]) is not int or claim["revision"]<1
            or not isinstance(claim["run"],str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}",claim["run"])
            or not isinstance(claim["head"],str) or not re.fullmatch(r"[0-9a-f]{40}",claim["head"])):
        raise ValueError("invalid render provenance")
    for k in ("state_sha256","gate_sha256","bundle_manifest_sha256","narration_sha256","output_sha256","raw_sha256","job","approval_sha256"):
        if not isinstance(claim[k],str) or not re.fullmatch(r"[0-9a-f]{64}",claim[k]): raise ValueError("invalid render provenance digest")
    if not all(isinstance(claim[k],str) and claim[k] and len(claim[k])<=120 for k in ("claim_agent","claimed_at")): raise ValueError("invalid exact render claim")
    pin=claim["style_manifest_sha256"]
    if pin is not None and (not isinstance(pin,str) or not re.fullmatch(r"[0-9a-f]{64}",pin)):
        raise ValueError("invalid style manifest provenance")
    return claim


def sign(claim):
    payload=_b64(json.dumps(_validate(claim),sort_keys=True,separators=(",",":")).encode())
    return (payload+b"."+_b64(hmac.digest(_key(),payload,"sha256"))).decode("ascii")


def verify_file(run, path, file_sha256, *, head_verifier=None):
    if run.state.get("version")==7 and run.state.get("format")=="short":
        raise ValueError("Legacy Better Colab MCP provenance is not a Short v7 validation receipt")
    p=Path(path or "")
    if (not p.is_file() or p.is_symlink() or p.resolve().is_relative_to(run.root.resolve())
            or p.stat().st_size>4200):
        raise ValueError("private signed Better Colab MCP provenance file required outside checkout")
    token=p.read_text(encoding="utf-8").strip()
    if len(token)>4200 or token.count(".")!=1: raise ValueError("invalid render provenance")
    payload,signature=token.split(".")
    if not hmac.compare_digest(_decode(signature),hmac.digest(_key(),payload.encode(),"sha256")):
        raise ValueError("invalid render provenance signature")
    claim=_validate(json.loads(_decode(payload),object_pairs_hook=_pairs))
    state_log=next((e for e in run.state.get("revision_log",[]) if e.get("revision")==claim["revision"]),{})
    active=run.st("09-render-qa")
    approved=next((e for e in reversed(run.state.get("approval_log",[])) if e.get("gate")=="render"),None)
    if not approved: raise ValueError("missing current render approval")
    approval_sha=hashlib.sha256(json.dumps(approved,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
    if head_verifier is not None:
        head_verifier(claim["head"])
    else:
        try: subprocess.run(["git","merge-base","--is-ancestor",claim["head"],"HEAD"],cwd=run.root,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=10)
        except (OSError,subprocess.SubprocessError): raise ValueError("verified render source ancestry required") from None
    narration=next((a for a in run.arts["artifacts"] if a["type"]=="narration" and a.get("verified")),None)
    if (claim["run"]!=run.name or claim["revision"]>run.state["revision"]
            or state_log.get("state_sha256")!=claim["state_sha256"]
            or active.get("state")!="claimed" or active.get("agent")!=claim["claim_agent"] or active.get("claimed_at")!=claim["claimed_at"]
            or approval_sha!=claim["approval_sha256"] or not run.gate_approved(run.step("09"))
            or run.state.get("render_backend")!="better_colab_mcp"
            or claim["gate_sha256"]!=run.approval_scope("render","better_colab_mcp")
            or claim["style_manifest_sha256"]!=run.style_digest()
            or not narration or narration.get("sha256")!=claim["narration_sha256"]
            or claim["output_sha256"]!=file_sha256):
        raise ValueError("render provenance no longer matches current approved source/output")
    return {"render_backend":"better_colab_mcp","render_provenance_sha256":hashlib.sha256(token.encode()).hexdigest(),
            "render_manifest_sha256":claim["bundle_manifest_sha256"],"render_upstream":UPSTREAM}
