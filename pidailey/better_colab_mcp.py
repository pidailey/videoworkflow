"""Trusted same-host Better Colab MCP renderer; no public or default route.

The pinned upstream needs a dedicated compatible local host. The free-only
entitlement proof is intentionally mandatory; GPU presence is NOT permission.
"""
import asyncio
import contextlib
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

from scripts import workflow as wf, render_provenance as provenance
from . import operations, render_bundle, mcp_job
from .media import ff

BACKEND="better_colab_mcp"
UPSTREAM=provenance.UPSTREAM
REPO="https://github.com/404F0X/better_colab_MCP"
REMOTE_DEPS="/content/pidailey-render-deps"
ENTITLEMENT_ENV="PIDAILEY_BETTER_COLAB_ENTITLEMENT_SECRET"
MAX_WAIT=3600
# No provider-supported managed free T4 remote-control approval is verified.
# A reviewed source update, not user preferences, is required for activation.
REVIEWED_FREE_ELIGIBILITY=frozenset()


class Blocked(ValueError): pass


def _deny(message):
    raise Blocked(message)


def is_t4(name):
    return isinstance(name,str) and re.fullmatch(r"(?:NVIDIA )?(?:Tesla )?T4",name,re.I) is not None


def host_config(profile):
    if not REVIEWED_FREE_ELIGIBILITY:
        _deny("Managed free T4 remote-control execution is not provider-verified and is disabled; use Internal Hardware")
    cfg=profile.get(BACKEND,{})
    if (not isinstance(cfg,dict) or cfg.get("enabled") is not True
            or os.name!="nt" or sys.version_info<(3,13)):
        _deny("Better Colab MCP unavailable: needs reviewed dedicated Windows Edge/Python 3.13 local host; use Internal Hardware")
    checkout=Path(cfg.get("checkout","")).expanduser().resolve()
    server=checkout/".venv"/"Scripts"/"colab-mcp.exe"
    if not server.is_file() or "better_colab_entitlement" not in profile.get("adapters",{}):
        _deny("Better Colab MCP unavailable: pinned local server and genuine free entitlement verifier required")
    def git(*args):
        return subprocess.check_output(["git",*args],cwd=checkout,text=True,stderr=subprocess.DEVNULL,timeout=10).strip()
    try:
        if git("rev-parse","HEAD")!=UPSTREAM or git("status","--porcelain","--untracked-files=no") or git("remote","get-url","origin").rstrip("/").removesuffix(".git")!=REPO:
            _deny("Better Colab MCP source differs from reviewed pinned upstream")
    except (OSError,subprocess.SubprocessError):
        _deny("Better Colab MCP pinned source cannot be verified")
    timeout=cfg.get("timeout_seconds",1800)
    if type(timeout) is not int or not 60<=timeout<=MAX_WAIT:
        _deny("invalid bounded MCP job timeout")
    return cfg,server,timeout


def _entitlement(profile, manifest, digest, timeout):
    """Verify an actual trusted provider-eligibility observation, never a user preference."""
    secret=os.environ.get(ENTITLEMENT_ENV,"")
    if re.fullmatch(r"[0-9a-f]{64}",secret) is None:
        _deny("Free T4 remote-control entitlement is unverified; Colab free-tier policy may forbid automation. Use Internal Hardware.")
    scope={k:manifest[k] for k in ("run","head","revision")}
    scope.update(backend=BACKEND,manifest_sha256=digest)
    if not REVIEWED_FREE_ELIGIBILITY: _deny("Managed free T4 remote-control execution is not provider-verified; use Internal Hardware")
    try:
        result=operations.adapter(profile,"better_colab_entitlement",{"action":"probe",**scope,
             "tier":"free","gpu":"T4","allow_paid":False})
        if not isinstance(result,dict) or set(result)!={"claims","signature"}: raise ValueError()
        c=result["claims"]
        raw=json.dumps(c,sort_keys=True,separators=(",",":"),allow_nan=False).encode()
        if not isinstance(result["signature"],str) or not hmac.compare_digest(
                hmac.new(bytes.fromhex(secret),raw,"sha256").hexdigest(),result["signature"]): raise ValueError()
        if set(c)!=set(scope)|{"account_verified","provider_permitted","dedicated_runtime","tier","gpu","eligibility_review","runtime_identity","deps_manifest_sha256",
                              "credit_kind","compute_units","remaining_seconds","cost_usd","iat","exp"}: raise ValueError()
        now=int(time.time())
        if (any(c[k]!=v for k,v in scope.items()) or c["account_verified"] is not True
                or c["provider_permitted"] is not True or c["dedicated_runtime"] is not True
                or c["tier"]!="free" or c["gpu"]!="T4" or c["credit_kind"]!="free"
                or c["eligibility_review"] not in REVIEWED_FREE_ELIGIBILITY
                or not isinstance(c["runtime_identity"],str) or not re.fullmatch(r"[a-f0-9]{64}",c["runtime_identity"])
                or not isinstance(c["deps_manifest_sha256"],str) or not re.fullmatch(r"[a-f0-9]{64}",c["deps_manifest_sha256"])
                or not operations.available_units(c["compute_units"])
                or not operations.available_units(c["remaining_seconds"]) or c["remaining_seconds"]<timeout
                or type(c["cost_usd"]) not in (int,float) or c["cost_usd"]!=0
                or type(c["iat"]) is not int or type(c["exp"]) is not int
                or not 0<c["exp"]-c["iat"]<=300 or not c["iat"]<=now<c["exp"]): raise ValueError()
        return c
    except (ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError):
        _deny("Free T4 remote-control entitlement is unverified; Colab free-tier policy may forbid automation. Use Internal Hardware.")


@contextlib.asynccontextmanager
async def mcp_session(server, private_dir):
    # Optional dependency only on the trusted host; do not auto-install.
    try:
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client
    except ImportError:
        _deny("Install the reviewed MCP client in the dedicated local worker environment")
    logdir=private_dir/"mcp-log"
    logdir.mkdir(mode=0o700,exist_ok=True)
    # Upstream has host-global Edge debugging/profile state. Dedicated OS
    # user + exclusive reviewed checkout lock; do not share another agent's
    # browser. Isolate temp state and do not pass issuer/provider secrets.
    lock=server.parent.parent.parent/".pidailey-mcp-worker.lock"
    try: fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    except FileExistsError: _deny("Dedicated MCP host already in use; reconcile before retry")
    os.close(fd)
    temp=private_dir/"mcp-tmp";temp.mkdir(mode=0o700,exist_ok=True)
    env={k:os.environ[k] for k in ("PATH","SystemRoot","SYSTEMROOT","WINDIR","COMSPEC","PATHEXT","ProgramFiles","ProgramFiles(x86)","USERPROFILE","HOME","LOCALAPPDATA","APPDATA") if k in os.environ}
    env.update(TMP=str(temp),TEMP=str(temp),TMPDIR=str(temp))
    try:
        params=StdioServerParameters(command=str(server),args=["--log",str(logdir)],env=env)
        async with stdio_client(params) as (read,write):
            async with ClientSession(read,write) as session:
                await asyncio.wait_for(session.initialize(),timeout=30)
                yield session
    finally: lock.unlink(missing_ok=True)


async def _call(session,name,args=None,timeout=60,*,open_tool=False):
    try:
        result=await asyncio.wait_for(session.call_tool(name,args or {}),timeout=timeout)
    except (OSError,ValueError,asyncio.TimeoutError) as exc:
        raise Blocked("MCP tool unavailable or timed out: "+name) from None
    # Real SDK results use camel-case attributes; accept dict only for injected
    # synthetic protocol fixtures. Never parse optimistic free text.
    if isinstance(result,dict):
        value=result.get("structuredContent"); error=result.get("isError",False)
    else:
        value=getattr(result,"structuredContent",None);error=getattr(result,"isError",False)
    if error or not isinstance(value,dict):
        _deny("MCP tool did not return structured success: "+name)
    if open_tool:
        if value.get("result") is not True: _deny("Dedicated MCP Edge browser connection required")
    elif value.get("ok") is not True or value.get("status")!="ok" or value.get("warnings"):
        _deny("MCP tool failed or warned: "+name)
    return value


async def _shell(session,command,timeout=60,cwd=None):
    args={"command":command,"timeoutSeconds":timeout}
    if cwd: args["cwd"]=cwd
    r=await _call(session,"run_shell_command",args,timeout+15)
    if r.get("executionBackend")!="colab-terminal" or type(r.get("returncode")) is not int or r["returncode"]!=0 or r.get("timed_out") is not False:
        _deny("Verified MCP terminal command failed")
    return r


def _command(*args): return " ".join(shlex.quote(str(x)) for x in args)


def _remote_script(manifest, digest, zip_sha):
    prefix="runs/"+manifest["run"]+"/"
    return f"""
import hashlib,json,os,pathlib,zipfile,subprocess
def need(ok):
 if not ok: raise RuntimeError('exact verified bundle/dependency proof mismatch')
def sha(p):
 h=hashlib.sha256()
 with open(p,'rb') as f:
  for b in iter(lambda:f.read(1048576),b''):h.update(b)
 return h.hexdigest()
root=pathlib.Path.cwd(); z=root/'bundle.zip'; src=root/'src';src.mkdir(mode=0o700)
need(sha(z)=={zip_sha!r})
with zipfile.ZipFile(z) as a:
 raw=a.read('render-manifest.json')
 need(hashlib.sha256(raw).hexdigest()=={digest!r})
 m=json.loads(raw);expected={{r['path']:r for r in m['files']}}
 need(set(a.namelist())==set(expected)|{{'render-manifest.json'}} and len(a.namelist())==len(expected)+1)
 for path,row in expected.items():
  p=pathlib.PurePosixPath(path);need(not p.is_absolute() and '..' not in p.parts)
  data=a.read(path);need(len(data)==row['size'] and hashlib.sha256(data).hexdigest()==row['sha256'])
  dest=src/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
deps=pathlib.Path({REMOTE_DEPS!r})
need(sha(deps/'skills/short/package-lock.json')==sha(src/'skills/short/package-lock.json'))
need(sha(deps/'codevideo/assets/.local/OpenSans-ExtraBold.ttf')=={render_bundle.FONT_SHA256!r})
for rel in ('skills/short/node_modules','skills/short/assets','codevideo/assets/.local'):
 p=deps/rel;need(p.is_dir());(src/rel).parent.mkdir(parents=True,exist_ok=True);(src/rel).symlink_to(p,target_is_directory=True)
subprocess.run(['node',str(src/{(prefix+'motion/motion.mjs')!r}),str(root/'raw.mp4'),str(src/{manifest['narration']!r})],cwd=src,check=True)
need((root/'raw.mp4').stat().st_size>0)
"""

async def _remote(session,*,manifest,digest,zip_sha,bundle,jobdir,attempt,timeout,check,profile,ledger):
    # Actual approval and independently verified provider permission precede
    # even a browser connection; never invoke upstream auto-confirming Connect.
    eligibility=_entitlement(profile,manifest,digest,timeout)
    check()
    await _call(session,"open_colab_browser_connection",open_tool=True)
    runtime=await _call(session,"check_runtime",timeout=60)
    gpu=await _call(session,"check_gpu",timeout=60)
    if (runtime.get("executionBackend")!="colab-terminal" or not runtime.get("python")
            or not runtime.get("platform") or type(runtime.get("cpu_count")) is not int or runtime["cpu_count"]<1
            or gpu.get("executionBackend")!="colab-terminal" or gpu.get("nvidiaSmiAvailable") is not True
            or not any(is_t4(g.get("name")) for g in gpu.get("gpus",[]) if isinstance(g,dict))):
        _deny("Verified free T4 runtime not available; use Internal Hardware")
    # Existing dedicated runtime/dependency manifest must match independently
    # signed provider-side eligibility. No auto install/auth/entitlement.
    dep_check=mcp_job.dependencies_script(REMOTE_DEPS,eligibility["runtime_identity"],eligibility["deps_manifest_sha256"])
    capability=mcp_job.parsed(await _shell(session,_command("python3","-I","-c",dep_check),120))
    if (capability.get("runtime_identity")!=eligibility["runtime_identity"] or capability.get("deps_manifest_sha256")!=eligibility["deps_manifest_sha256"]
            or capability.get("tools") is not True or capability.get("storage") is not True):
        _deny("Dedicated private runtime/dependency proof differs from verified entitlement")
    check()
    def refresh(seconds):
        nonlocal eligibility
        current=_entitlement(profile,manifest,digest,seconds)
        if any(current[k]!=eligibility[k] for k in ("runtime_identity","deps_manifest_sha256","eligibility_review")):
            _deny("runtime or eligibility changed")
        eligibility=current
    refresh(timeout)
    remote="/content/pidailey-job-"+attempt
    await _call(session,"make_directory",{"path":remote,"parents":True,"existOk":False})
    upload=await _call(session,"upload_local_file",{"localPath":str(bundle),"path":remote+"/bundle.zip","overwrite":False},180)
    if (upload.get("path")!=remote+"/bundle.zip" or upload.get("sha256")!=zip_sha or upload.get("localSha256")!=zip_sha
            or upload.get("size")!=bundle.stat().st_size or upload.get("localSize")!=bundle.stat().st_size):
        _deny("MCP upload checksum/size mismatch")
    check();refresh(timeout)
    wf.jdump(ledger,{"state":"start_unknown","attempt":attempt,"manifest_sha256":digest})
    try:
        # Upstream retries terminal calls internally. Our launcher has an
        # independent exclusive lock and stable PID identity; reentry returns
        # the existing launch or fails, never starts another render.
        launch=mcp_job.launch_proof(mcp_job.parsed(await _shell(session,
            mcp_job.command(mcp_job.launch_script(attempt,dep_check+"\n"+_remote_script(manifest,digest,zip_sha))),30,cwd=remote)),attempt)
        wf.jdump(ledger,{"state":"running","attempt":attempt,"manifest_sha256":digest})
        until=time.monotonic()+timeout
        while True:
            if time.monotonic()>=until: _deny("MCP render timed out; cancellation requested")
            check()
            if time.time()+30>=eligibility["exp"]: refresh(max(1,int(until-time.monotonic())))
            status=mcp_job.parsed(await _shell(session,mcp_job.command(mcp_job.status_script(attempt)),min(30,max(1,int(until-time.monotonic()))),cwd=remote))
            if mcp_job.status_proof(status,launch): break
            await asyncio.sleep(min(5,max(0,until-time.monotonic())))
        check()
        # Upstream stat_file reads whole bytes before reporting size. Bound and
        # stream SHA on the dedicated runtime first; fetch only that exact file.
        stat=mcp_job.parsed(await _shell(session,mcp_job.command(mcp_job.file_script()),90,cwd=remote))
        size=stat.get("size");sha=stat.get("sha256")
        if (type(size) is not int or not 0<size<=512*1024*1024 or not isinstance(sha,str) or not re.fullmatch(r"[0-9a-f]{64}",sha)):
            _deny("MCP output hash/size unavailable")
        raw=jobdir/"raw.mp4"
        dl=await _call(session,"download_file_to_local",{"path":remote+"/raw.mp4","localPath":str(raw),"overwrite":False},180)
        if (dl.get("path")!=remote+"/raw.mp4" or dl.get("sha256")!=sha or dl.get("size")!=size or dl.get("writtenBytes")!=size
                or not raw.is_file() or raw.stat().st_size!=size or wf.file_sha256(raw)!=sha):
            _deny("MCP downloaded output checksum/size mismatch")
        return raw,sha
    except BaseException:
        # Independent cancel script checks immutable attempt + live process start
        # ticks and exact process group; no kill of another job or runtime.
        try: await _shell(session,mcp_job.command(mcp_job.cancel_script(attempt)),20,cwd=remote)
        except BaseException: pass
        wf.jdump(ledger,{"state":"needs_reconciliation","attempt":attempt,"manifest_sha256":digest})
        raise


def execute(source,run,journal,profile,data,check,*,session_factory=mcp_session):
    """Current claimed 09 + reviewed exact source; plan-only NEVER opens MCP."""
    if run.state.get("render_backend")!=BACKEND or profile.get("backend")!=BACKEND:
        _deny("explicit current Better Colab MCP render approval required")
    if not isinstance(data,dict) or not isinstance(data.get("narration"),str):
        _deny("provide local verified narration path")
    if Path(data["narration"]).resolve().is_relative_to(Path(source.repo).resolve()):
        _deny("verified narration copy must stay outside the public source checkout")
    check()
    folder=journal.dir/"renders"/run.name/"better-colab-mcp"
    if folder.resolve().is_relative_to(Path(source.repo).resolve()) or folder.resolve().is_relative_to(run.root.resolve()):
        _deny("private render workspace must stay outside the source checkout")
    folder.mkdir(mode=0o700,parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder) as scratch:
        bundle=Path(scratch)/"bundle.zip"
        manifest,digest,zip_sha=render_bundle.build(source,run,data["narration"],bundle)
        check()
        if data.get("plan_only") is True:
            return {"backend":BACKEND,"plan_only":True,"manifest_sha256":digest,
                    "bundle_size":bundle.stat().st_size,"file_count":len(manifest["files"]),"files":manifest["files"],
                    "style_manifest_sha256":manifest["style_manifest_sha256"],
                    "available":False,"reason":"dedicated host and verified free T4 remote-control entitlement required"}
        auth=data.get("transfer_authorization")
        if (not isinstance(auth,dict) or set(auth)!={"confirmed","quote","run","head","revision","manifest_sha256"}
                or auth["confirmed"] is not True or not isinstance(auth["quote"],str) or not auth["quote"].strip()
                or auth["run"]!=manifest["run"] or auth["head"]!=manifest["head"]
                or type(auth["revision"]) is not int or auth["revision"]!=manifest["revision"] or auth["manifest_sha256"]!=digest):
            _deny("review plan and explicitly authorize exact private Better Colab MCP transfer")
        if not isinstance(data.get("output"),str) or not data["output"]:
            _deny("unused private local output path required")
        output=Path(data["output"]).expanduser().resolve()
        if output.exists() or output.is_relative_to(run.root.resolve()) or output.is_relative_to(Path(source.repo).resolve()):
            _deny("output must be unused and outside repository")
        cfg,server,timeout=host_config(profile)
        provenance._key()  # Do not dispatch if the private proof key is unavailable.
        _entitlement(profile,manifest,digest,timeout)
        def head_verifier(head):
            check();source.git("merge-base","--is-ancestor",head,run.head)
        key=digest
        jobdir=folder/key
        jobdir.mkdir(mode=0o700,exist_ok=True)
        lock=jobdir/"lock";ledger=jobdir/"job.json"
        if lock.exists() or ledger.exists():
            old=wf.jload(ledger,{})
            if old.get("state")=="verified":
                final=jobdir/"final.mp4";proof=jobdir/"provenance.txt"
                # Cached final requires signed current proof, not a trusted flag.
                if not final.is_file() or not proof.is_file():
                    _deny("verified cache incomplete; reconcile")
                check()
                provenance.verify_file(run,proof,wf.file_sha256(final),head_verifier=head_verifier)
                quality=wf.final_video_quality(final,manifest["format"],next((a.get("duration") for a in run.arts["artifacts"] if a["type"]=="narration" and a.get("verified")),None))
                with output.open("xb") as dest, final.open("rb") as src: shutil.copyfileobj(src,dest)
                return {"backend":BACKEND,"reused":True,"output_sha256":wf.file_sha256(final),
                        "manifest_sha256":digest,"provenance_file":str(proof),"quality":quality,"runtime_shutdown":False}
            _deny("MCP job already attempted; reconcile prior job before any retry")
        fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600);os.close(fd)
        attempt=uuid.uuid4().hex
        wf.jdump(ledger,{"state":"preparing","attempt":attempt,"manifest_sha256":digest})
        try:
            async def go():
                async with session_factory(server,jobdir) as session:
                    return await _remote(session,manifest=manifest,digest=digest,zip_sha=zip_sha,
                        bundle=bundle,jobdir=jobdir,attempt=attempt,timeout=timeout,check=check,profile=profile,ledger=ledger)
            raw,raw_sha=asyncio.run(go())
            check()
            final=jobdir/"final.mp4"
            ff("-y","-i",raw,"-c:v","copy","-af","loudnorm=I=-14:TP=-1.5","-ar","48000","-c:a","aac","-b:a","160k","-movflags","+faststart",final,timeout=3600)
            quality=wf.final_video_quality(final,manifest["format"],next((a.get("duration") for a in run.arts["artifacts"] if a["type"]=="narration" and a.get("verified")),None))
            check()
            sha=wf.file_sha256(final)
            claim={"aud":provenance.AUD,"backend":BACKEND,"upstream":UPSTREAM,"run":manifest["run"],
                   "head":manifest["head"],"revision":manifest["revision"],"state_sha256":manifest["state_sha256"],
                   "gate_sha256":manifest["gate_sha256"],"style_manifest_sha256":manifest["style_manifest_sha256"],"claim_agent":manifest["claim_agent"],"claimed_at":manifest["claimed_at"],"approval_sha256":manifest["approval_sha256"],
                   "bundle_manifest_sha256":digest,"narration_sha256":manifest["narration_sha256"],
                   "output_sha256":sha,"raw_sha256":raw_sha,"job":key,"gpu":"T4","tier":"free"}
            proof=jobdir/"provenance.txt"
            with os.fdopen(os.open(proof,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),"w",encoding="utf-8") as f: f.write(provenance.sign(claim))
            provenance.verify_file(run,proof,sha,head_verifier=head_verifier)
            wf.jdump(ledger,{"state":"verified","attempt":attempt,"manifest_sha256":digest,"output_sha256":sha})
            with output.open("xb") as dest, final.open("rb") as src: shutil.copyfileobj(src,dest)
            return {"backend":BACKEND,"reused":False,"output_sha256":sha,"manifest_sha256":digest,
                    "provenance_file":str(proof),"quality":quality,"runtime_shutdown":False}
        except BaseException:
            if wf.jload(ledger,{}).get("state")!="verified":
                wf.jdump(ledger,{"state":"needs_reconciliation","attempt":attempt,"manifest_sha256":digest})
            raise
        finally:
            lock.unlink(missing_ok=True)
