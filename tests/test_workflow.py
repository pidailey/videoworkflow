"""Current native controller integrity, privacy and initialization safety."""
import contextlib
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from scripts import workflow as W
import test_intake as fixture
from test_short_contract import make_draft

ROOT=Path(__file__).resolve().parents[1]

class CurrentControllerSafetyTests(unittest.TestCase):
    setUp=fixture.IntakeTests.setUp
    git=fixture.IntakeTests.git
    commit=fixture.IntakeTests.commit
    cmd=fixture.IntakeTests.cmd
    assign=fixture.IntakeTests.assign
    claim=fixture.IntakeTests.claim
    run_obj=fixture.IntakeTests.run_obj
    init=fixture.IntakeTests.init

    def rev(self):return str(self.run_obj().state["revision"])
    def direct(self):
        self.assertEqual(self.init("short","--topic",fixture.TOPIC,"--direction","default"),0,self.error)
    def reference(self):
        self.direct();self.assign("01-reference","ChatGPT")
        self.assertEqual(self.claim("01-reference","ChatGPT"),0,self.error)
        self.report.write_text("## Handoff\n- Topic: "+fixture.TOPIC+"\n- Look: synthetic original")
        self.assertEqual(self.cmd("short-reference","--agent","ChatGPT","--report",str(self.report),"--expect-revision",self.rev()),0,self.error)
    def approve(self,g,*args):
        self.assertEqual(self.cmd("approve","--gate",g,"--owner-authorized","--quote",fixture.QUOTE,"--expect-revision",self.rev(),*args),0,self.error)
    def test_exact_review_revision_report_binding_and_recovery(self):
        self.reference()
        self.assertEqual(self.cmd("approve","--gate","topic","--owner-authorized","--quote",fixture.QUOTE),2)
        self.assertEqual(self.cmd("approve","--gate","topic","--owner-authorized","--quote",fixture.QUOTE,"--expect-revision","1"),2)
        self.approve("topic");draft=self.scratch/"draft";make_draft(draft);self.approve("storyline","--draft-dir",str(draft))
        p=self.run_obj().dir/"01-reference.md";raw=p.read_bytes();p.write_bytes(raw+b"unreviewed change")
        self.assertFalse(self.run_obj().gate_approved({"gate":"storyline"}))
        self.assertEqual(self.cmd("complete","--step","01-reference","--agent","ChatGPT","--expect-revision",self.rev()),2)
        p.write_bytes(raw)
        self.assertEqual(self.cmd("complete","--step","01-reference","--agent","ChatGPT","--expect-revision",self.rev()),0,self.error)
        self.assertEqual(self.cmd("recover","--step","01-reference","--owner-authorized","--quote","Synthetic new draft","--reason","Re-review","--expect-revision",self.rev()),0,self.error)
        r=self.run_obj();self.assertEqual(r.st("01-reference")["state"],"pending");self.assertEqual(r.state["approvals"]["storyline"],"pending")
        self.assertNotIn("draft",r.state["short_review"])
    def test_journal_integrity_and_retired_schema_no_read_or_mutation(self):
        self.direct();p=self.run_obj().dir/"state.json";raw=p.read_bytes();state=json.loads(raw)
        state["brief"]="unreviewed";W.jdump(p,state)
        self.assertEqual(self.cmd("inspect"),2,self.error);self.assertIn("journal",self.error)
        p.write_bytes(raw);state=json.loads(raw);state["version"]=6;W.jdump(p,state)
        self.assertEqual(self.cmd("inspect"),2);self.assertIn("retired",self.error)
        p.write_bytes(raw)
        self.assertEqual(self.cmd("claim","--step","01-reference","--agent","ChatGPT","--expect-revision","1"),2)
    def test_narrow_role_packet_safe_private_handoff(self):
        self.reference();self.approve("topic");draft=self.scratch/"draft";make_draft(draft);self.approve("storyline","--draft-dir",str(draft))
        self.assertEqual(self.cmd("complete","--step","01-reference","--agent","ChatGPT","--expect-revision",self.rev()),0,self.error)
        self.assign("02-voiceover","Gemini")
        r=self.run_obj();plan=W.context_files(r,"02-voiceover")
        self.assertEqual(set(plan["private_handoff_files"]),set(W.SHORT_DRAFT_FILES))
        self.assertEqual(plan["inputs"],{});self.assertNotIn("presets",plan)
        self.assertNotIn((draft/"script.md").read_text(),W.context(r,"02-voiceover"))
    def test_current_catalog_has_exact_four_supported_graphs(self):
        c=W.definition(self.root);self.assertEqual(c["schema"],W.CATALOG_SCHEMA)
        self.assertNotIn("steps",c);self.assertNotIn("version",c)
        for v,route,ids in ((7,None,["01-reference","02-voiceover","03-production","04-upload"]),
            (8,"topic",["01-research","02-storyboard","03-voiceover","04-assembly","05-render","06-upload"]),
            (8,"reference",["01-reference","02-voiceover","03-production","04-upload"]),(9,None,["01-autoclip","02-upload"])):
            self.assertEqual([s["id"] for s in W.definition(self.root,v,route)["steps"]],ids)
        with self.assertRaises(W.Err):W.definition(self.root,6)
    def test_stale_claim_owner_release_requires_current_revision(self):
        self.direct();self.assign("01-reference","ChatGPT")
        self.assertEqual(self.claim("01-reference","ChatGPT"),0,self.error)
        self.assertEqual(self.cmd("release","--step","01-reference","--owner-authorized","--expect-revision",self.rev()),2)
        self.assertEqual(self.cmd("release","--step","01-reference","--owner-authorized","--force","--expect-revision",self.rev()),0,self.error)
        self.assertEqual(self.run_obj().st("01-reference")["state"],"pending")

class InitializationSafetyTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name);shutil.copyfile(ROOT/"workflow.json",self.root/"workflow.json")
    def init(self,topic,*extra):
        return W.main(["--root",str(self.root),"init","--run","fixture-race","--format","clip","--owner-authorized","--quote","Start synthetic run","--topic",topic,*extra])
    def test_concurrent_same_run_init_has_exactly_one_winner(self):
        import concurrent.futures,threading
        barrier=threading.Barrier(2,timeout=5);original=W.manual_policy.configured;synced=threading.local()
        def synchronized_check(*args,**kwargs):
            result=original(*args,**kwargs)
            if not getattr(synced,"done",False):synced.done=True;barrier.wait()
            return result
        topics=("first synthetic topic","second synthetic topic")
        with patch.object(W.manual_policy,"configured",synchronized_check):
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:results=list(pool.map(self.init,topics))
        self.assertEqual(sorted(results),[0,2])
        run=self.root/"runs/fixture-race";state=W.jload(run/"state.json")
        self.assertEqual(state["topic"],topics[results.index(0)]);self.assertEqual(state["revision"],1)
        self.assertTrue(state["manual_assignments"]);self.assertTrue(all(v is None for v in state["manual_assignments"].values()))
        self.assertEqual(W.jload(run/"artifacts.json"),{"artifacts":[]})
        self.assertEqual(self.init("must not overwrite"),2)
        self.assertEqual(W.jload(run/"state.json"),state)
    def test_private_draft_namespace_not_a_real_run(self):
        for name in ("draft-current-short","draft-short","draft-current-clip-v9"):
            self.assertEqual(W.main(["--root",str(self.root),"init","--run",name,"--format","clip","--owner-authorized","--quote","Start","--topic","Synthetic topic"]),2)
            self.assertFalse((self.root/"runs"/name).exists())
    def test_validation_does_not_reserve_and_partial_write_does_not_retry(self):
        run=self.root/"runs/fixture-race"
        self.assertEqual(self.init("bad minutes","--minutes","21"),2);self.assertFalse(run.exists())
        with patch.object(W,"jdump",side_effect=OSError("synthetic write failure")):
            with contextlib.redirect_stderr(io.StringIO()) as err:self.assertEqual(self.init("interrupted"),2)
            self.assertIn("initialization incomplete",err.getvalue())
        self.assertTrue(run.is_dir());self.assertFalse((run/"state.json").exists())
        self.assertEqual(self.init("must reconcile first"),2)
        self.assertFalse((run/"state.json").exists())


if __name__=="__main__":unittest.main()
