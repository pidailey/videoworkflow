"""Synthetic MCP transport and actual render entrypoint checks. No live Colab."""
import contextlib
import hashlib
import hmac
import json
import os
from pathlib import Path
import shutil
import shlex
import time
import subprocess
import tempfile
import wave
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from pidailey import better_colab_mcp as bc, mcp_job
from pidailey.live import Git
from pidailey.live_commands import execute_live
from scripts import workflow as wf, render_provenance as proof

ENV={bc.ENTITLEMENT_ENV:"aa"*32,proof.KEY_ENV:"bb"*32}


class FixtureRun:
    def __init__(self,root,narration,head):
        self.root=root
        self.dir=root/"runs"/"fixture"
        self.name="fixture";self.head=head
        self.state={"format":"short","render_backend":bc.BACKEND,"revision":4,
                    "creative":{"presets":{"style":"style-8eac53b09642abad","motion":"motion-0708975ed38fb9b0"}},
                    "revision_log":[{"revision":4,"state_sha256":"a"*64}],"approval_log":[{"gate":"render","backend":bc.BACKEND,"revision":3,"at":"synthetic approval"}]}
        self.arts={"artifacts":[{"type":"narration","verified":True,"file":"n.wav","sha256":wf.file_sha256(narration),"size":narration.stat().st_size}]}
    def step(self,sid): return {"id":"09-render-qa","agent":"Muse/Subhajit"}
    def st(self,sid): return {"state":"claimed","agent":"Muse/Subhajit","claimed_at":"synthetic claim"}
    def gate_approved(self,s): return True
    def blockers(self,s): return []
    def manual(self): return True
    def approval_scope(self,gate,backend=None): return "c"*64
    def style_digest(self): return None


class FakeMCP:
    def __init__(self,raw,fail_start=False):
        self.raw=raw;self.calls=[];self.fail_start=fail_start;self.job=None;self.started=None;self.launches=0;self.cancels=0
    async def call_tool(self,name,args):
        self.calls.append((name,args))
        ok={"ok":True,"status":"ok","warnings":[]}
        if name=="open_colab_browser_connection": row={"result":True}
        elif name=="connect_runtime": row={**ok,"browserConnected":True}
        elif name=="check_runtime": row={**ok,"executionBackend":"colab-terminal","python":"3.13","platform":"linux","cpu_count":2}
        elif name=="check_gpu": row={**ok,"executionBackend":"colab-terminal","nvidiaSmiAvailable":True,"gpus":[{"name":"Tesla T4"}]}
        elif name=="run_shell_command":
            code=shlex.split(args["command"])[-1]
            row={**ok,"executionBackend":"colab-terminal","returncode":0,"timed_out":False}
            if "launch.lock" in code:
                import re
                self.job=re.search(r"attempt='([0-9a-f]+)'",code)[1]
                self.started=time.time();self.launches+=1
                if self.fail_start: raise OSError("synthetic transport loss")
                info={"attempt":self.job,"pid":12,"ticks":"99","startedAt":self.started}
            elif "os.killpg" in code:
                self.cancels+=1;info={"attempt":self.job,"cancelRequested":True}
            elif "p=root/'raw.mp4'" in code:
                info={"size":self.raw.stat().st_size,"sha256":wf.file_sha256(self.raw)}
            elif "launch.json" in code:
                info={"attempt":self.job,"pid":12,"ticks":"99","startedAt":self.started,"running":False,"success":True,"finishedAt":time.time()}
            elif "dependency-manifest.json" in code:
                info={"runtime_identity":"c"*64,"deps_manifest_sha256":"d"*64,"tools":True,"storage":True}
            else: raise AssertionError("unexpected fixed shell command")
            row["stdout"]=json.dumps(info)
        elif name=="make_directory": row=ok
        elif name=="upload_local_file":
            p=Path(args["localPath"]);sha=wf.file_sha256(p);size=p.stat().st_size
            row={**ok,"path":args["path"],"sha256":sha,"localSha256":sha,"size":size,"localSize":size}
        elif name=="start_background_command":
            self.job=args["name"]
            if self.fail_start: raise OSError("synthetic transport loss")
            row={**ok,"executionBackend":"colab-terminal","name":self.job,"pid":12}
        elif name=="check_background_command":
            row={**ok,"executionBackend":"colab-terminal","name":args["name"],"running":self.fail_start,"returncode":None if self.fail_start else 0,"finishedAt":1000}
        elif name=="stop_background_command": row=ok
        elif name=="stat_file": row={**ok,"path":args["path"],"exists":True,"isFile":True,"size":self.raw.stat().st_size,"sha256":wf.file_sha256(self.raw)}
        elif name=="download_file_to_local":
            p=Path(args["localPath"]);shutil.copyfile(self.raw,p)
            row={**ok,"path":args["path"],"size":p.stat().st_size,"writtenBytes":p.stat().st_size,"sha256":wf.file_sha256(p)}
        else: raise AssertionError(name)
        return {"structuredContent":row,"isError":False}


class BetterColabTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.home=Path(self.tmp.name);self.root=self.home/"source";self.root.mkdir()
        source_root=Path(__file__).resolve().parents[1]
        paths=["assets/Pidailey-logo.png.b64","codevideo/check.mjs","codevideo/styles/ink.json","codevideo/presets/index.json",
               "codevideo/motion/learned/motion-0708975ed38fb9b0.json","codevideo/styles/learned/style-8eac53b09642abad.json",
               "skills/short/package.json","skills/short/package-lock.json"]
        for name in paths:
            p=self.root/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source_root/name,p)
        art=self.root/"runs/fixture/art";art.mkdir(parents=True);(art/"plan.json").write_text("{}")
        motion=self.root/"runs/fixture/motion";motion.mkdir();(motion/"motion.mjs").write_text("// synthetic reviewed motion only")
        self.git("init","-b","main");self.git("config","user.name","Synthetic");self.git("config","user.email","fixture@example.invalid")
        self.git("add",".");self.git("commit","-m","fixture")
        self.head=self.git("rev-parse","HEAD").strip()
        self.narration=self.home/"n.wav"
        # Security/authorization and transport-failure tests need only exact,
        # valid narration bytes, not a video encoder or external process.
        with wave.open(str(self.narration),"wb") as wav:
            wav.setparams((1,2,48000,0,"NONE","not compressed"))
            wav.writeframes(b"\x00\x00"*48000)
        self.raw=self.home/"raw-fixture.mp4"
        self.run=FixtureRun(self.root,self.narration,self.head)
        self.source=Git(self.root)
        self.journal=SimpleNamespace(dir=self.home/"private")
        self.journal.dir.mkdir()
        self.profile={"channel":"fixture","backend":bc.BACKEND}
        self.a=SimpleNamespace(task="render",run="fixture",agent="Muse",head=self.head,revision=4)
        self.session=SimpleNamespace(source=self.source,snapshot=self.snapshot)
    def git(self,*args):
        return subprocess.check_output(["git",*args],cwd=self.root,text=True,stderr=subprocess.PIPE)
    @contextlib.contextmanager
    def snapshot(self,*args,**kwargs):
        yield self.run
    def signed_entitlement(self, profile,name,request,**changes):
        self.assertEqual(name,"better_colab_entitlement")
        scope={k:request[k] for k in ("run","head","revision","backend","manifest_sha256")}
        now=int(bc.time.time())
        c={**scope,"account_verified":True,"provider_permitted":True,"dedicated_runtime":True,
           "tier":"free","gpu":"T4","credit_kind":"free","compute_units":10,"remaining_seconds":7200,
           "eligibility_review":"synthetic-fixture-only","runtime_identity":"c"*64,"deps_manifest_sha256":"d"*64,
           "cost_usd":0,"iat":now,"exp":now+240,**changes}
        signature=hmac.new(bytes.fromhex(ENV[bc.ENTITLEMENT_ENV]),json.dumps(c,sort_keys=True,separators=(",",":")).encode(),"sha256").hexdigest()
        return {"claims":c,"signature":signature}
    def plan(self):
        with patch("scripts.workflow.codevideo_pair",return_value=self.run.state["creative"]["presets"]), \
             patch("pidailey.better_colab_mcp.host_config",side_effect=AssertionError("plan cannot contact host")), \
             patch("pidailey.operations.adapter",side_effect=AssertionError("plan cannot probe")):
            return execute_live(self.a,self.session,self.journal,self.profile,{"narration":str(self.narration),"plan_only":True})
    def data(self,plan,output="final.mp4"):
        return {"narration":str(self.narration),"output":str(self.home/output),
                "transfer_authorization":{"confirmed":True,"quote":"Synthetic exact owner transfer authorization","run":"fixture","head":self.head,"revision":4,"manifest_sha256":plan["manifest_sha256"]}}
    def dispatch(self,data,fake):
        original=bc.execute
        @contextlib.asynccontextmanager
        async def transport(*args): yield fake
        with patch("scripts.workflow.codevideo_pair",return_value=self.run.state["creative"]["presets"]), \
             patch("pidailey.better_colab_mcp.host_config",return_value=({},Path("/synthetic/stdio"),60)), \
             patch("pidailey.better_colab_mcp.execute",side_effect=lambda *a,**kw:original(*a,**kw,session_factory=transport)), \
             patch("pidailey.operations.adapter",side_effect=self.signed_entitlement),patch.dict(os.environ,ENV),patch.object(bc,"REVIEWED_FREE_ELIGIBILITY",frozenset({"synthetic-fixture-only"})):
            return execute_live(self.a,self.session,self.journal,self.profile,data)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"requires local FFmpeg")
    def test_plan_only_and_verified_output_via_actual_entrypoint(self):
        # The real render/measurement regression intentionally retains FFmpeg.
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","sine=d=1","-y",str(self.narration)],check=True)
        # Bind the updated actual WAV exactly; all state verification remains real.
        self.run=FixtureRun(self.root,self.narration,self.head)
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","color=c=black:s=1080x1920:r=30:d=1","-i",str(self.narration),
                        "-c:v","libx264","-threads","1","-preset","ultrafast","-c:a","aac","-shortest","-y",str(self.raw)],check=True)
        plan=self.plan()
        self.assertTrue(plan["plan_only"])
        self.assertFalse(plan["available"])
        fake=FakeMCP(self.raw)
        report=self.dispatch(self.data(plan),fake)
        self.assertEqual(report["backend"],bc.BACKEND)
        self.assertEqual(report["output_sha256"],wf.file_sha256(self.home/"final.mp4"))
        self.assertEqual(fake.launches,1)
        with patch.dict(os.environ,ENV):
            verified=proof.verify_file(self.run,report["provenance_file"],report["output_sha256"])
            self.assertEqual(verified["render_manifest_sha256"],plan["manifest_sha256"])
            with self.assertRaises(ValueError): proof.verify_file(self.run,report["provenance_file"],"f"*64)
            with patch.object(self.run,"st",return_value={"state":"claimed","agent":"Muse/Subhajit","claimed_at":"new claim"}),self.assertRaises(ValueError):
                proof.verify_file(self.run,report["provenance_file"],report["output_sha256"])
        again=self.dispatch(self.data(plan,"copy.mp4"),fake)
        self.assertTrue(again["reused"])
        self.assertEqual(fake.launches,1)
    def test_ambiguous_start_denied_no_automatic_retry(self):
        plan=self.plan();fake=FakeMCP(self.raw,fail_start=True)
        with self.assertRaises(bc.Blocked): self.dispatch(self.data(plan),fake)
        self.assertEqual(fake.cancels,1)
        with self.assertRaises(bc.Blocked): self.dispatch(self.data(plan),fake)
        self.assertEqual(fake.launches,1)
    def test_entitlement_free_policy_and_exact_scope_fail_closed(self):
        plan=self.plan()
        manifest={"run":"fixture","head":self.head,"revision":4}
        for changes in ({"provider_permitted":False},{"credit_kind":"paid"},{"tier":"paid"},
                        {"gpu":"A100"},{"compute_units":0},{"cost_usd":1},{"head":"f"*40}):
            with self.subTest(changes=changes),patch.dict(os.environ,ENV),patch.object(bc,"REVIEWED_FREE_ELIGIBILITY",frozenset({"synthetic-fixture-only"})),patch(
                "pidailey.operations.adapter",side_effect=lambda p,n,r:self.signed_entitlement(p,n,r,**changes)),self.assertRaises(bc.Blocked):
                bc._entitlement(self.profile,manifest,plan["manifest_sha256"],60)
    def test_atomic_launcher_duplicate_invocation_only_one_process(self):
        root=self.home/"launch-test";root.mkdir()
        attempt="a"*32
        script=mcp_job.launch_script(attempt,"import pathlib,time;pathlib.Path('actual-render-marker').open('x').write('one');time.sleep(0.3)")
        def launch():
            return json.loads(subprocess.check_output(["python3","-I","-c",script],cwd=root,text=True))
        first=launch();second=launch()
        self.assertEqual(first,second)
        for i in range(30):
            row=json.loads(subprocess.check_output(["python3","-I","-c",mcp_job.status_script(attempt)],cwd=root,text=True))
            if mcp_job.status_proof(row,first): break
            time.sleep(.1)
        self.assertTrue(mcp_job.status_proof(row,first))
        self.assertEqual((root/"actual-render-marker").read_text(),"one")

    def test_exact_t4_only_and_production_catalog_disabled(self):
        for name in ("T4","Tesla T4","NVIDIA T4","NVIDIA Tesla T4","nvidia tesla t4"):
            self.assertTrue(bc.is_t4(name))
        for name in ("T1","A100","L4","T4 fake","T40",None,False):
            self.assertFalse(bc.is_t4(name))
        self.assertEqual(bc.REVIEWED_FREE_ELIGIBILITY,frozenset())
        with self.assertRaises(bc.Blocked): bc.host_config({})

    def test_missing_transfer_or_host_fails_without_provider(self):
        plan=self.plan();data=self.data(plan)
        del data["transfer_authorization"]
        with patch("scripts.workflow.codevideo_pair",return_value=self.run.state["creative"]["presets"]),patch(
                "pidailey.operations.adapter",side_effect=AssertionError("no provider probe")),self.assertRaises(bc.Blocked):
            execute_live(self.a,self.session,self.journal,self.profile,data)
        with patch("scripts.workflow.codevideo_pair",return_value=self.run.state["creative"]["presets"]),patch(
                "pidailey.operations.adapter",side_effect=AssertionError("no provider probe")),self.assertRaises(bc.Blocked):
            execute_live(self.a,self.session,self.journal,self.profile,self.data(plan))


if __name__=="__main__": unittest.main()
