"""V6 native intake tests with synthetic local Git/style publication; no media access."""
import contextlib
import io
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
from scripts import workflow as wf
import test_intake_style as legacy

ROOT=Path(__file__).resolve().parents[1]
TOPIC=legacy.TOPIC
QUOTE=legacy.QUOTE
LINK="https://www.youtube.com/watch?v=abcdefghijk"


class V6IntakeTests(unittest.TestCase):
    git=legacy.IntakeStyleTests.git
    commit=legacy.IntakeStyleTests.commit
    cmd=legacy.IntakeStyleTests.cmd
    assign=legacy.IntakeStyleTests.assign
    claim=legacy.IntakeStyleTests.claim
    run_obj=legacy.IntakeStyleTests.run_obj
    topic=legacy.IntakeStyleTests.topic
    published=legacy.IntakeStyleTests.published

    def setUp(self):
        tmp=tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.scratch=Path(tmp.name); self.root=self.scratch/"repo";self.root.mkdir()
        for name in ("AGENTS.md","workflow.json","workflow-v5.json","scripts/workflow.py","scripts/assignment_policy.py","scripts/style_manifest.py"):
            dest=self.root/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,dest)
        for rel in ("codevideo/presets","codevideo/styles/learned","codevideo/motion/learned","roles","agents","skills"):
            shutil.copytree(ROOT/rel,self.root/rel)
        self.git("init","-b","main");self.git("config","user.name","Synthetic")
        self.git("config","user.email","fixture@example.invalid")
        self.head=self.commit();self.receipt=self.scratch/"receipt";self.report=self.scratch/"report"

    def init(self,fmt="short",*args):
        return self.cmd("init","--format",fmt,"--owner-authorized","--quote",QUOTE,*args)

    def complete(self,body,step="01-reference",agent="Muse",verifier=None):
        self.report.write_text(body)
        return self.cmd("complete","--step",step,"--agent",agent,"--expect-revision",str(self.run_obj().state["revision"]),"--report",str(self.report),verifier=verifier)

    def direct(self,fmt="short"):
        flags=["--topic",TOPIC]
        if fmt!="clip": flags += ["--direction","default"]
        self.assertEqual(self.init(fmt,*flags),0,self.error)

    def test_topic_intake_is_required_and_report_bound(self):
        self.direct()
        r=self.run_obj();self.assertEqual(r.state["version"],6)
        self.assertEqual(r.state["intake"]["source_kind"],"topic")
        self.assertEqual(list(r.steps)[:5],["01-reference","02-research","03-hooks","04-script","05-critic"])
        self.assertTrue(all(v["state"]=="pending" for v in r.state["steps"].values()))
        self.assign("02-research","Gemini")
        self.assertEqual(self.claim("02-research","Gemini"),2)
        self.assign("01-reference","Muse/Subhajit")
        self.assertEqual(self.claim("01-reference","Muse"),0,self.error)
        self.assertEqual(self.complete("## Handoff\n- Look: Synthetic\n"),2)
        body=f"# Synthetic intake for {TOPIC}\n## Handoff\n- Look: Selected Pidailey defaults, not measured footage\n- Topic: {TOPIC}"
        self.assertEqual(self.complete(body),0,self.error)
        self.assertIn("Gemini",self.output)
        r=self.run_obj();self.assertEqual(r.st("01-reference")["state"],"done")
        self.assertNotIn("style_manifest",r.state["creative"])
        self.assertEqual(wf.validate(self.root),([],[]))
        packet=wf.context_files(r,"02-research")
        self.assertIn("runs/fixture/01-reference.md",packet["inputs"])
        self.assertEqual(packet["presets"],"codevideo/presets/index.json")
        with (r.dir/"01-reference.md").open("a") as f:f.write("tamper")
        self.assertEqual(self.claim("02-research","Gemini"),2)
        self.assertIn("report changed",self.error)

    def test_reference_requires_publication_and_later_topic(self):
        self.assertEqual(self.init("video","--reference",LINK,"--topic",TOPIC),2)
        self.assertEqual(self.init("video","--reference",LINK),0,self.error)
        self.assertEqual(self.topic(),2)
        self.assign("01-reference","Muse/Subhajit");self.assign("02-research","Gemini")
        self.assertEqual(self.claim("01-reference","Muse"),0,self.error)
        ids=wf.jload(self.root/"codevideo/presets/index.json")["defaults"]
        body=f"# Synthetic fixture only, reference {LINK}\n## Handoff\n- Look: synthetic measured frame descriptors\n- Gap: fixture; no real analysis\n- Codevideo {self.head} {ids['motion']} {ids['style']}\n"
        self.assertEqual(self.complete(body,verifier=lambda revision,paths:{}),2,self.error)
        self.assertEqual(self.complete(body,verifier=self.published),0,self.error)
        self.assertIn("ask for the explicit topic",self.output)
        self.assertEqual(self.claim("02-research","Gemini"),2)
        self.assertEqual(self.topic(),0,self.error)
        r=self.run_obj();digest=r.state["creative"]["style_manifest"]["digest"]
        self.assertTrue(digest)
        packet=wf.context_files(r,"02-research")
        self.assertIn("runs/fixture/01-reference.md",packet["inputs"])
        self.assertEqual(self.claim("02-research","Gemini"),0,self.error)
        self.assertEqual(wf.validate(self.root),([],[]))
        # Style and reference proof remain linked after real claim.
        self.assertEqual(self.run_obj().pinned_style(),digest)

    def test_clip_has_intake_and_no_style_extraction(self):
        self.assertEqual(self.init("clip","--reference",LINK),0,self.error)
        r=self.run_obj()
        self.assertEqual(list(r.steps),["01-reference","02-research","04-script","09-render-qa","10-package","11-quality-check","12-upload"])
        self.assertEqual(r.state["intake"]["source_kind"],"clip_source")
        self.assertNotIn("creative",r.state)
        self.assign("01-reference","Muse/Subhajit");self.assign("02-research","Gemini")
        self.assertEqual(self.claim("01-reference","Muse"),0,self.error)
        self.assertEqual(self.complete(f"## Handoff\n- Source: {LINK}\n- Constraints: synthetic fixture"),2)
        self.assertEqual(self.complete(f"## Handoff\n- Source: {LINK}\n- Rights: source lead only, confirm reuse authorization before editing"),0,self.error)
        self.assertEqual(self.claim("02-research","Gemini"),2)
        self.assertEqual(self.topic(),0,self.error)
        self.assertEqual(self.claim("02-research","Gemini"),0,self.error)
        self.assertEqual(wf.validate(self.root),([],[]))

    def test_waiver_requires_nonreference_topic_and_intake_completion(self):
        self.assertEqual(self.init("short","--reference",LINK),0,self.error)
        self.assign("01-reference","Muse/Subhajit");self.assign("02-research","Gemini")
        self.assertEqual(self.claim("01-reference","Muse"),0,self.error)
        r=self.run_obj()
        self.assertEqual(self.cmd("skip-reference","--direction","default","--owner-authorized","--quote",QUOTE,"--reason","synthetic source unavailable","--expect-revision",str(r.state["revision"])),0,self.error)
        self.assertEqual(self.run_obj().st("01-reference")["state"],"pending")
        self.assertEqual(self.claim("02-research","Gemini"),2)
        self.assertEqual(self.topic(),0,self.error)
        self.assertEqual(self.claim("01-reference","Muse"),0,self.error)
        self.assertEqual(self.complete(f"# Topic {TOPIC}\n## Handoff\n- Look: chosen default\n- Topic: {TOPIC}"),0,self.error)
        self.assertEqual(self.claim("02-research","Gemini"),0,self.error)

    def test_new_critic_and_voice_role_semantics(self):
        self.direct()
        for sid,agent in (("01-reference","Muse/Subhajit"),("02-research","Gemini"),("03-hooks","ChatGPT"),("04-script","Gemini"),("05-critic","Claude"),("06-art","Muse/Subhajit"),("07-voice","ChatGPT")):
            self.assign(sid,agent)
        self.assertEqual(self.claim("01-reference","Muse"),0,self.error)
        self.assertEqual(self.complete(f"# {TOPIC}\n## Handoff\n- Look: chosen default\n- Topic: {TOPIC}"),0,self.error)
        self.assertEqual(self.claim("02-research","Gemini"),0,self.error)
        self.assertEqual(self.complete("## Handoff\n- Audience: science viewers","02-research","Gemini"),0,self.error)
        self.assertEqual(self.cmd("approve","--owner-authorized","--quote",QUOTE,"--gate","topic","--expect-revision",str(self.run_obj().state["revision"])),0,self.error)
        self.assertEqual(self.claim("03-hooks","ChatGPT"),0,self.error)
        self.assertEqual(self.complete("## Handoff\n- Audience: science viewers","03-hooks","ChatGPT"),2)
        self.assertEqual(self.complete("## Handoff\n- Audience: science viewers\n- Hook: surprising observation\n- Emotion: anticipation","03-hooks","ChatGPT"),0,self.error)
        self.assertEqual(self.claim("04-script","Gemini"),0,self.error)
        self.assertEqual(self.complete("## Handoff\n- Voice: measured and natural","04-script","Gemini"),0,self.error)
        self.assertEqual(self.claim("05-critic","Claude"),0,self.error)
        self.assertEqual(self.complete("## Handoff\n- Decision: script passes","05-critic","Claude"),0,self.error)
        self.assertEqual(self.cmd("approve","--owner-authorized","--quote",QUOTE,"--gate","storyline","--expect-revision",str(self.run_obj().state["revision"])),0,self.error)
        r=self.run_obj()
        self.assertTrue(r.gate_approved(r.steps["06-art"]))
        packet=wf.context_files(r,"07-voice")
        self.assertEqual(packet["presets"],"codevideo/presets/index.json")
        self.assertIn("runs/fixture/01-reference.md",packet["verify_only"])
        self.assertEqual(wf.validate(self.root),([],[]))

    def test_legacy_run_state_and_status_untouched(self):
        current=(self.root/"workflow.json").read_bytes()
        shutil.copyfile(self.root/"workflow-v5.json",self.root/"workflow.json")
        self.assertEqual(self.init("short","--direction","default","--topic",TOPIC),0,self.error)
        r=self.run_obj();legacy_state=(r.dir/"state.json").read_bytes();legacy_status=(r.dir/"STATUS.md").read_bytes()
        (self.root/"workflow.json").write_bytes(current)
        r=self.run_obj()
        self.assertEqual(r.state["version"],5)
        self.assertEqual(r.st("05-reference")["state"],"skipped")
        self.assertEqual(r.status().encode(),legacy_status)
        self.assertEqual((r.dir/"state.json").read_bytes(),legacy_state)
        self.assertEqual(wf.validate(self.root),([],[]))


if __name__=="__main__": unittest.main()
