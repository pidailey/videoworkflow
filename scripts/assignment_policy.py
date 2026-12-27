"""Version-five manual assignments; pure checks, no provider calls or writes.

Only trusted server-held configuration can verify the distinct controller
assignment receipt audience. The public controller persists a digest, never
the account ID, token, or secret.
"""
import base64
import binascii
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import subprocess
import time

VERSION = 5
AUDIENCE = "pidailey-controller-assignment-v1"
FIELDS = {"aud","account_id","run_id","assignment_id","agent_id","selection_revision",
          "source_head","source_revision","input_digest","capability_verified",
          "capability_digest","iat","exp"}
RECORD_FIELDS = {"agent","source_head","source_revision","selection_revision","input_digest",
                 "capability_digest","receipt_sha256","owner_quote_sha256","iat","exp","at"}


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",",":"), ensure_ascii=False).encode()).hexdigest()


def hash_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def hex_value(value, length):
    return isinstance(value,str) and re.fullmatch(f"[0-9a-f]{{{length}}}",value) is not None


def configured(config):
    policy = config.get("manual_assignment_policy")
    if not isinstance(policy,dict) or policy.get("version") != 1 or policy.get("require_signed_capability") is not True:
        raise ValueError("manual assignment policy is not configured")
    roster = policy.get("agents")
    if not isinstance(roster,list) or not roster or any(
        not isinstance(a,str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/ -]{0,63}",a)
        or a.lower()=="unassigned" for a in roster) or len(roster)!=len(set(roster)):
        raise ValueError("invalid configured manual agent roster")
    return roster


def assignment_record(state, sid, roster):
    assignments = state.get("manual_assignments")
    if not isinstance(assignments,dict) or sid not in assignments:
        raise ValueError("manual assignment map is incomplete")
    record = assignments[sid]
    if record is None:
        return None
    if not isinstance(record,dict) or set(record)!=RECORD_FIELDS or record["agent"] not in roster:
        raise ValueError("invalid manual assignment record")
    if not hex_value(record["source_head"],40) or any(not hex_value(record[k],64) for k in (
            "input_digest","capability_digest","receipt_sha256","owner_quote_sha256")):
        raise ValueError("invalid manual assignment digest")
    if any(type(record[k]) is not int for k in ("source_revision","selection_revision","iat","exp")) or not (
        1<=record["source_revision"]<=state["revision"] and record["selection_revision"]>=1 and
        0<record["exp"]-record["iat"]<=300) or not isinstance(record["at"],str) or not record["at"]:
        raise ValueError("invalid manual assignment freshness record")
    log=[e for e in state.get("assignment_log",[]) if e.get("step")==sid]
    entry=log[-1] if log else {}
    if (entry.get("policy")!="manual-v5" or entry.get("to")!=record["agent"]
            or entry.get("source_revision")!=record["source_revision"] or entry.get("at")!=record["at"]
            or entry.get("receipt_sha256")!=record["receipt_sha256"]
            or not isinstance(entry.get("quote"),str) or not entry["quote"].strip()
            or hash_text(entry["quote"])!=record["owner_quote_sha256"]):
        raise ValueError("manual assignment lacks matching owner authorization record")
    return record


def capability_current(record):
    return bool(record and record["exp"] > int(time.time()))


def checkout_head(root, expected_head, run_name):
    """Require the reviewed committed local source, ignoring only own run lock."""
    if not hex_value(expected_head,40):
        raise ValueError("exact reviewed source head required")
    root=Path(root).resolve()
    env={**os.environ,"GIT_OPTIONAL_LOCKS":"0"}
    def git(*args):
        try:
            return subprocess.run(["git",*args],cwd=root,env=env,capture_output=True,
                                  check=True,timeout=10).stdout
        except (OSError,subprocess.SubprocessError):
            raise ValueError("reviewed Git checkout unavailable") from None
    if Path(git("rev-parse","--show-toplevel").decode().strip()).resolve()!=root or git("rev-parse","HEAD").decode().strip()!=expected_head:
        raise ValueError("source head changed; review current commit again")
    tracked=["AGENTS.md","workflow.json","scripts/workflow.py","scripts/assignment_policy.py",f"runs/{run_name}/state.json",f"runs/{run_name}/artifacts.json"]
    state=json.loads((root/"runs"/run_name/"state.json").read_text())
    intake=state.get("intake",{}).get("version")==1
    if intake: tracked.append("scripts/style_manifest.py")
    git("ls-files","--error-unmatch","--",*tracked)
    for name in ("workflow.py","assignment_policy.py") + (("style_manifest.py",) if intake else ()):
        if (root/"scripts"/name).read_bytes()!=Path(__file__).with_name(name).read_bytes():
            raise ValueError("local controller code differs from reviewed source")
    dirty=git("status","--porcelain=v1","-z","--untracked-files=all","--",
              "AGENTS.md","workflow.json","scripts/workflow.py","scripts/assignment_policy.py",
              "roles","agents","skills","codevideo/presets","codevideo/styles/learned","codevideo/motion/learned","runs/"+run_name,*(["scripts/style_manifest.py"] if intake else []))
    lock=("?? runs/"+run_name+"/.lock").encode()
    if any(item and item!=lock for item in dirty.split(b"\0")):
        raise ValueError("source inputs changed; commit/review before assignment")
    return expected_head


def intent(run, sid, agent, head, quote):
    if not run.manual() or run.st(sid)["state"]!="pending":
        raise ValueError("only a pending v5 layer may be manually assigned")
    if agent not in configured(run.wf):
        raise ValueError("agent is not in configured manual roster")
    if not isinstance(quote,str) or not quote.strip():
        raise ValueError("exact owner authorization words required")
    return digest({"run":run.name,"step":sid,"agent":agent,"head":head,
                   "revision":run.state["revision"],"state":run.state,"artifacts":run.arts,
                   "spec":run.steps[sid],"policy":run.wf["manual_assignment_policy"],
                   "owner_quote_sha256":hash_text(quote)})


def _decode(part):
    if not isinstance(part,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,4096}",part):
        raise ValueError("invalid controller assignment receipt")
    try:
        raw=base64.urlsafe_b64decode(part+"="*(-len(part)%4))
    except (binascii.Error,ValueError):
        raise ValueError("invalid controller assignment receipt") from None
    if base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")!=part:
        raise ValueError("invalid controller assignment receipt")
    return raw


def _pairs(items):
    result={}
    for key,value in items:
        if key in result:
            raise ValueError("invalid controller assignment receipt")
        result[key]=value
    return result


def verify_file(run, sid, agent, head, quote, receipt_file):
    """Read a private receipt file and verify exact owner intent/capability."""
    secret=os.environ.get("ORCHESTRATION_AUTH_SECRET","")
    account=os.environ.get("ORCHESTRATION_ACCOUNT_ID","")
    if not re.fullmatch(r"[0-9a-fA-F]{64}",secret) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}",account):
        raise ValueError("trusted controller assignment verifier unavailable")
    path=Path(receipt_file)
    if path.is_symlink() or path.resolve().is_relative_to(run.root.resolve()) or not path.is_file() or path.stat().st_size>4200:
        raise ValueError("private bounded receipt file required outside repository")
    try: token=path.read_text(encoding="utf-8").strip()
    except (OSError,UnicodeError): raise ValueError("private signed receipt unavailable") from None
    if len(token)>4200 or token.count(".")!=1:
        raise ValueError("invalid controller assignment receipt")
    encoded, signature=token.split(".")
    raw=_decode(encoded)
    if not hmac.compare_digest(_decode(signature),hmac.digest(bytes.fromhex(secret),encoded.encode("ascii"),"sha256")):
        raise ValueError("invalid controller assignment receipt")
    try:
        claim=json.loads(raw.decode("utf-8"),object_pairs_hook=_pairs)
    except (UnicodeError,ValueError,TypeError):
        raise ValueError("invalid controller assignment receipt") from None
    now=int(time.time())
    if not isinstance(claim,dict) or set(claim)!=FIELDS or claim["aud"]!=AUDIENCE or claim["account_id"]!=account:
        raise ValueError("controller assignment receipt scope invalid")
    if (claim["run_id"]!=run.name or claim["assignment_id"]!=sid or claim["agent_id"]!=agent
            or claim["source_head"]!=head or type(claim["source_revision"]) is not int
            or claim["source_revision"]!=run.state["revision"] or claim["input_digest"]!=intent(run,sid,agent,head,quote)
            or claim["capability_verified"] is not True or not hex_value(claim["capability_digest"],64)
            or type(claim["selection_revision"]) is not int or claim["selection_revision"]<1
            or type(claim["iat"]) is not int or type(claim["exp"]) is not int
            or not 0<claim["exp"]-claim["iat"]<=300 or claim["iat"]>now+5 or claim["exp"]<=now):
        raise ValueError("controller assignment receipt stale or capability unverified")
    return {"agent":agent,"source_head":head,"source_revision":claim["source_revision"],
            "selection_revision":claim["selection_revision"],"input_digest":claim["input_digest"],
            "capability_digest":claim["capability_digest"],"receipt_sha256":hash_text(token),
            "owner_quote_sha256":hash_text(quote),"iat":claim["iat"],"exp":claim["exp"]}
