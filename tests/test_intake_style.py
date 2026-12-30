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
        for name in ("AGENTS.md","workflow.json","scripts/workflow.py","scripts/assignment_policy.py","scripts/style_manifest.py","scripts/canonical_repo.py","scripts/native_formats.py","scripts/short_contract.py","scripts/long_contract.py","scripts/clip_contract.py","orchestrator/SHORT_MASTER.md","orchestrator/VIDEO_MASTER.md","orchestrator/CLIP_MASTER.md"):
            dest=self.root/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,dest)
        for rel in ("codevideo/presets","codevideo/styles/learned","codevideo/motion/learned","roles","agents","skills"):
            shutil.copytree(ROOT/rel,self.root/rel)
        self.git("init","-b","main");self.git("config","user.name","Synthetic")
        self.git("config","user.email","fixture@example.invalid")
        self.head=self.commit()
        self.receipt=self.scratch/"receipt"
        self.report=self.scratch/"report"

    def git(self,*args):
        return subprocess.check_output(["git",*args],cwd=self.root,stderr=subprocess.PIPE)
    def commit(self):
        self.git("add",".");self.git("commit","--allow-empty","-m","synthetic reviewed state")
        return self.git("rev-parse","HEAD").decode().strip()
    def cmd(self, action,*args,verifier=None):
        with contextlib.redirect_stdout(io.StringIO()) as out,contextlib.redirect_stderr(io.StringIO()) as err:
            rc=wf.main(["--root",str(self.root),action,"--run","fixture",*args],reference_verifier=verifier)
        self.output=out.getvalue();self.error=err.getvalue()
        return rc
    def run_obj(self): return wf.Run(self.root,"fixture").load()
    def init_reference(self,*args):
        return self.cmd("init","--format","short","--reference","https://youtu.be/abcdefghijk","--owner-authorized","--quote",QUOTE,*args)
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
    def reference_checkpoint(self,verifier=None):
        link="https://www.youtube.com/watch?v=abcdefghijk"
        ids=wf.jload(self.root/"codevideo/presets/index.json")["defaults"]
        self.report.write_text("# Synthetic reference fixture only "+link+"\n## Handoff\n- Look: synthetic frame evidence\n- Rights: fixture only\n- Codevideo "+self.head+" "+ids["motion"]+" "+ids["style"]+"\n")
        analysis=self.scratch/"analysis.json"
        analysis.write_text(json.dumps({"source_url":link,"source_access":"verified","actual_media_processed":True,
            "findings":[{"area":"visual","label":"OBSERVED","finding":"Synthetic fixture","basis":"test only"}]}))
        return self.cmd("short-reference","--agent","ChatGPT","--expect-revision",str(self.run_obj().state["revision"]),
                        "--report",str(self.report),"--analysis-evidence",str(analysis),verifier=verifier)
    def test_current_reference_requires_exact_publication_before_topic(self):
        self.assertEqual(self.init_reference("--topic",TOPIC),2)
        self.assertFalse((self.root/"runs/fixture").exists())
        self.assertEqual(self.init_reference(),0,self.error)
        self.assertEqual(self.topic(),2)
        self.assign("01-reference","ChatGPT")
        self.assertEqual(self.claim("01-reference","ChatGPT"),0,self.error)
        self.assertEqual(self.reference_checkpoint(lambda rev,paths:{}),2)
        self.assertEqual(self.reference_checkpoint(self.published),0,self.error)
        r=self.run_obj();manifest=r.state["creative"]["style_manifest"]
        self.assertEqual(manifest["revision"],self.head)
        self.assertEqual(len(r.pinned_style()),64)
        style=self.root/manifest["records"]["style"]["path"];old=style.read_bytes()
        style.write_bytes(old+b"\n")
        self.assertEqual(self.topic(),2)
        style.write_bytes(old)
        self.assertEqual(self.topic(),0,self.error);self.assertEqual(self.topic(),2)
        self.assertTrue(self.run_obj().state["intake"]["topic_confirmed"])
    def test_reference_failure_requires_explicit_original_choice(self):
        self.assertEqual(self.init_reference(),0,self.error)
        self.assign("01-reference","ChatGPT")
        self.assertEqual(self.claim("01-reference","ChatGPT"),0,self.error)
        rev=str(self.run_obj().state["revision"])
        common=("skip-reference","--owner-authorized","--quote","Synthetic explicit waiver","--reason","Source unavailable","--expect-revision",rev)
        self.assertEqual(self.cmd(*common),2)
        self.assertEqual(self.cmd(*common,"--direction","original"),0,self.error)
        r=self.run_obj();self.assertIsNone(r.state.get("reference"));self.assertFalse(r.state["intake"]["topic_confirmed"])
        self.assertEqual(self.topic(),0,self.error)
    def test_original_direction_current_fixed_short_recommendations(self):
        self.assertEqual(self.cmd("init","--format","short","--direction","original","--topic",TOPIC,"--owner-authorized","--quote",QUOTE),0,self.error)
        run=self.run_obj();rows=run.inspect()["steps"]
        self.assertEqual(run.state["version"],7);self.assertEqual(next(iter(run.steps)),"01-reference")
        self.assertIsNone(run.state.get("route"))
        self.assertTrue(all(x is None for x in run.state["manual_assignments"].values()))
        self.assertEqual([r["required_agent"] for r in rows],["ChatGPT","Gemini","ChatGPT","Claude"])
        self.assertTrue(all(r["agent"] is None for r in rows))

if __name__=="__main__":unittest.main()
