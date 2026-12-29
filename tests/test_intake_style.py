"""Synthetic intake/reference manifest controller tests. No Rea/provider/network."""
import base64
import contextlib
import hmac
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from scripts import workflow as wf
ROOT=Path(__file__).resolve().parents[1]
SECRET="09"*32
ACCOUNT="synthetic-intake"
TOPIC="A synthetic paper seed"
QUOTE="Approved exact synthetic intake choice."
STAMP=1000


class IntakeStyleTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)/"repo"; self.root.mkdir()
        self.scratch=Path(tmp.name)
        for name in ("AGENTS.md","workflow.json","scripts/workflow.py","scripts/assignment_policy.py","scripts/style_manifest.py","scripts/canonical_repo.py"):
            dest=self.root/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,dest)
        config=wf.jload(self.root/"workflow.json");config.pop("short_cycle",None)
        wf.jdump(self.root/"workflow.json",config)  # historical v6 fixture only
        for rel in ("codevideo/presets","codevideo/styles/learned","codevideo/motion/learned"):
            shutil.copytree(ROOT/rel,self.root/rel)
        self.git("init","-b","main");self.git("config","user.name","Synthetic")
        self.git("config","user.email","fixture@example.invalid")
        self.head=self.commit()
        self.receipt=self.scratch/"receipt"
        self.report=self.scratch/"report"

    def git(self,*args):
        return subprocess.check_output(["git",*args],cwd=self.root,stderr=subprocess.PIPE)
    def commit(self):
        self.git("add",".");self.git("commit","-m","synthetic reviewed state")
        return self.git("rev-parse","HEAD").decode().strip()
    def cmd(self, action,*args,verifier=None):
        with contextlib.redirect_stdout(io.StringIO()) as out,contextlib.redirect_stderr(io.StringIO()) as err:
            rc=wf.main(["--root",str(self.root),action,"--run","fixture",*args],reference_verifier=verifier)
        self.output=out.getvalue();self.error=err.getvalue()
        return rc
    def run_obj(self): return wf.Run(self.root,"fixture").load()
    def init_reference(self,*args):
        return self.cmd("init","--format","video","--reference","https://youtu.be/abcdefghijk","--owner-authorized","--quote",QUOTE,*args)
    def topic(self,*args):
        return self.cmd("select-topic","--topic",TOPIC,"--owner-authorized","--quote",QUOTE,"--expect-revision",str(self.run_obj().state["revision"]),*args)
    def assign(self,step,agent):
        head=self.commit()
        flags=["--step",step,"--agent",agent,"--expect-head",head,"--expect-revision",str(self.run_obj().state["revision"]),"--owner-authorized","--quote",QUOTE]
        self.assertEqual(self.cmd("assignment-intent",*flags),0,self.error)
        claim={**json.loads(self.output),"aud":"pidailey-controller-assignment-v1","account_id":ACCOUNT,
               "selection_revision":1,"capability_verified":True,"capability_digest":"c"*64,"iat":STAMP,"exp":STAMP+200}
        payload=base64.urlsafe_b64encode(json.dumps(claim,separators=(",",":")).encode()).rstrip(b"=")
        sig=base64.urlsafe_b64encode(hmac.digest(bytes.fromhex(SECRET),payload,"sha256")).rstrip(b"=")
        self.receipt.write_bytes(payload+b"."+sig)
        with patch.dict(os.environ,{"ORCHESTRATION_AUTH_SECRET":SECRET,"ORCHESTRATION_ACCOUNT_ID":ACCOUNT}),patch("time.time",return_value=STAMP):
            self.assertEqual(self.cmd("assign",*flags,"--receipt-file",str(self.receipt)),0,self.error)
    def claim(self,step,agent):
        with patch("time.time",return_value=STAMP):
            return self.cmd("claim","--step",step,"--agent",agent,"--expect-revision",str(self.run_obj().state["revision"]))
    def published(self, revision,paths):
        self.assertEqual(revision,self.head)
        self.git("merge-base","--is-ancestor",revision,"HEAD")
        return {p:self.git("show",revision+":"+p) for p in paths}
    def reference_complete(self,verifier=None):
        ids=wf.jload(self.root/"codevideo/presets/index.json")["defaults"]
        self.report.write_text("# Synthetic reference fixture only https://www.youtube.com/watch?v=abcdefghijk\n## Handoff\n- Look: synthetic measured frame descriptors\n- Gap: test fixture, no actual analysis\n- Codevideo "+self.head+" "+ids["motion"]+" "+ids["style"]+"\n")
        return self.cmd("complete","--step","01-reference","--agent","Muse","--expect-revision",str(self.run_obj().state["revision"]),"--report",str(self.report),verifier=verifier)
    def test_reference_before_topic_and_exact_style_handoff(self):
        self.assertEqual(self.init_reference("--topic",TOPIC),2)
        self.assertFalse((self.root/"runs/fixture").exists())
        self.assertEqual(self.init_reference(),0,self.error)
        r=self.run_obj()
        self.assertTrue(r.intake())
        self.assertTrue(all(v is None for v in r.state["manual_assignments"].values()))
        self.assertEqual(self.topic(),2)
        self.assign("01-reference","Muse")
        self.assertEqual(self.claim("01-reference","Muse"),0,self.error)
        self.assertEqual(self.reference_complete(lambda revision, paths: {}),2,self.error)
        self.assertEqual(self.run_obj().st("01-reference")["state"],"claimed")
        self.assertEqual(self.reference_complete(self.published),0,self.error)
        self.assertIn("ask for the explicit topic",self.output)
        r=self.run_obj()
        manifest=r.state["creative"]["style_manifest"]
        self.assertEqual(manifest["revision"],self.head)
        self.assertEqual(len(r.pinned_style()),64)
        self.assertEqual(wf.plan_controls(r.state["creative"])["styleManifestSha256"],manifest["digest"])
        style=self.root/manifest["records"]["style"]["path"]
        old=style.read_bytes();style.write_bytes(old+b"\n")
        self.assertEqual(self.topic(),2)
        style.write_bytes(old)
        self.assertEqual(self.topic(),0,self.error)
        self.assertEqual(self.topic(),2)
        self.assertIsNone(self.run_obj().steps["02-research"]["agent"])
        self.assign("02-research","Gemini")
        r=self.run_obj()
        files=wf.context_files(r,"02-research")
        self.assertEqual(files["presets"],"codevideo/presets/index.json")
        self.assertIn("runs/fixture/01-reference.md",files["inputs"])
        with patch("time.time",return_value=STAMP):
            self.assertEqual(self.claim("02-research","Gemini"),0,self.error)
        self.assertEqual(r.state["creative"]["style_manifest"],manifest)

        # Synthetic controlled downstream fixture: no real assets or analysis.
        # The exact art plan is independently validated along with its full pin.
        self.assign("06-art","Muse")
        r=self.run_obj()
        art=r.dir/"art";art.mkdir()
        plan={"style":"pidailey-ink-v1","format":"video",**wf.plan_controls(r.state["creative"]),
              "character":"synthetic character","environment":"synthetic environment"}
        wf.jdump(art/"plan.json",plan)
        self.assertEqual(wf.codevideo_pair(r,check_plan=True),r.state["creative"]["presets"])
        wf.jdump(art/"plan.json",{**plan,"styleManifestSha256":"f"*64})
        with self.assertRaises(wf.Err): wf.codevideo_pair(r,check_plan=True)
        wf.jdump(art/"plan.json",plan)
        # Establish an isolated claimed-producer fixture to exercise artifact
        # provenance. Native claim gates are tested above, not bypassed live.
        r.st("06-art").update(state="claimed",agent="Muse",claimed_at="synthetic")
        r.save("synthetic-art-fixture")
        version=str(self.run_obj().state["revision"])
        self.assertEqual(self.cmd("artifact","add","--id","thumb","--type","thumbnail",
                                  "--file","fixture.jpg","--location","https://example.invalid/fixture",
                                  "--agent","Muse","--expect-revision",version),0,self.error)
        self.assertEqual(self.run_obj().arts["artifacts"][0]["style_manifest_sha256"],manifest["digest"])
        image=self.scratch/"synthetic.jpg";image.write_bytes(b"synthetic-test-only")
        with patch("scripts.workflow.thumbnail_quality"):
            self.assertEqual(self.cmd("artifact","verify","--id","thumb","--path",str(image),
                                      "--agent","Muse","--expect-revision",str(self.run_obj().state["revision"])),0,self.error)
        r=self.run_obj()
        self.assertTrue(r.ready("thumbnail"))
        r.arts["artifacts"][0]["style_manifest_sha256"]="f"*64
        self.assertFalse(r.ready("thumbnail"))

    def test_reference_failure_requires_explicit_original_choice(self):
        self.assertEqual(self.init_reference(),0,self.error)
        common=("--owner-authorized","--quote",QUOTE,"--reason","Synthetic inaccessible reference","--expect-revision","1")
        self.assertEqual(self.cmd("skip-reference",*common),2)
        self.assertEqual(self.cmd("skip-reference",*common,"--direction","original"),0,self.error)
        self.assertEqual(self.run_obj().state["creative"]["mode"],"original")
        self.assertEqual(self.topic(),0,self.error)
        self.assertTrue(all(v is None for v in self.run_obj().state["manual_assignments"].values()))

    def test_original_manual_direction_and_recommendations(self):
        self.assertEqual(self.cmd("init","--format","short","--direction","original","--topic",TOPIC,"--owner-authorized","--quote",QUOTE),0,self.error)
        r=self.run_obj()
        self.assertTrue(r.state["intake"]["topic_confirmed"])
        self.assertEqual(r.st("01-reference")["state"],"pending")
        rows=r.inspect()["steps"]
        for row in rows: self.assertIsNone(row["agent"])
        self.assertEqual([v["step"] for v in rows if v["recommended_agent"]=="Claude"],["05-critic","11-quality-check"])
        self.assertEqual(self.topic(),2)
        self.assertNotIn("style_manifest",r.state["creative"])

if __name__=="__main__": unittest.main()
