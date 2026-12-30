"""Run-scoped Visual Quality selection, guidance and owner gate invariants."""
import json
import sys
import unittest
from pathlib import Path
from scripts import workflow as W
from scripts import native_formats as NF
import test_intake as fixtures

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"console/scripts"))
from exact_snapshot import project_visual_quality, SnapshotError, project_run


class VisualQualityTests(unittest.TestCase):
    setUp=fixtures.IntakeTests.setUp
    git=fixtures.IntakeTests.git
    commit=fixtures.IntakeTests.commit
    cmd=fixtures.IntakeTests.cmd
    assign=fixtures.IntakeTests.assign
    run_obj=fixtures.IntakeTests.run_obj
    init=fixtures.IntakeTests.init
    claim=fixtures.IntakeTests.claim

    def rev(self):return str(self.run_obj().state["revision"])

    def saved(self):
        controls=W.direction(self.root,"default")
        # A selected saved style must provide the selected controls, not silently
        # use the catalog default. Synthetic distinct palette and motion only.
        controls["palette"]=["#010101","#FEFEFE"]
        controls["beatSeconds"]=2.25
        return {"mode":"saved_style","style_id":"a"*32,"style_sha256":"b"*64,"controls":controls}

    def test_effort_selection_reaches_real_packet_and_gate_scope(self):
        self.assertEqual(self.init("short","--topic",fixtures.TOPIC,"--direction","default","--visual-effort","high"),0,self.error)
        self.assign("01-reference","ChatGPT")
        r=self.run_obj()
        self.assertIn("Effort High",r.status())
        self.assertIn("largest relative production-time budget",W.context(r,"01-reference"))
        self.assertIn("not an elapsed-time guarantee",W.context(r,"01-reference"))
        self.assertTrue(self.claim("01-reference","ChatGPT")==0,self.error)
        self.report.write_text("## Handoff\n- Topic: "+fixtures.TOPIC+"\n- Look: synthetic original")
        self.assertEqual(self.cmd("short-reference","--agent","ChatGPT","--report",str(self.report),"--expect-revision",self.rev()),0,self.error)
        self.assertEqual(self.cmd("approve","--gate","topic","--owner-authorized","--quote",fixtures.QUOTE,"--expect-revision",self.rev()),0,self.error)
        r=self.run_obj();self.assertTrue(r.gate_approved({"gate":"topic"}))
        # Changed or removed selection cannot silently reuse a prior approval.
        original=r.state["visual_quality"]
        r.state["visual_quality"]={"mode":"effort","level":"low"}
        self.assertFalse(r.gate_approved({"gate":"topic"}))
        del r.state["visual_quality"]
        self.assertFalse(r.gate_approved({"gate":"topic"}))
        r.state["visual_quality"]=original
        self.assertTrue(r.gate_approved({"gate":"topic"}))

    def test_saved_style_uses_selected_controls_and_narrow_voice_scope(self):
        v=self.saved();p=self.scratch/"style.json";p.write_text(json.dumps(v))
        self.assertEqual(self.init("video","--topic",fixtures.TOPIC,"--minutes","10","--visual-quality-file",str(p)),0,self.error)
        self.assign("02-storyboard","ChatGPT");self.assign("03-voiceover","Gemini")
        r=self.run_obj()
        self.assertEqual(r.state["visual_quality"],v)
        self.assertEqual(project_run(r.name,r.state,r.arts)["visual_quality"],v)
        self.assertEqual(r.state["creative"],{**v["controls"],"mode":"saved"})
        text=W.context(r,"02-storyboard")
        self.assertIn("Saved Rea Video style",text)
        self.assertIn("#FEFEFE",text)
        self.assertIn("2.25",text)
        self.assertIn("Do not access, reconstruct or copy",text)
        voice=W.context(r,"03-voiceover")
        self.assertNotIn("#FEFEFE",voice)
        self.assertIn("visual production stages only",voice)
        old=NF.scope(r,"topic")
        del r.state["visual_quality"]
        self.assertNotEqual(old,NF.scope(r,"topic"))

    def test_strict_selection_and_offline_projection(self):
        v=self.saved()
        self.assertEqual(project_visual_quality(v,"short"),W.validate_visual_quality(v,"short"))
        for level in W.VISUAL_EFFORT_LEVELS:
            item={"mode":"effort","level":level}
            self.assertEqual(project_visual_quality(item,"clip"),W.validate_visual_quality(item,"clip"))
        invalid=[None,{"mode":"effort","level":"max"},{"mode":"effort","level":"low","note":"extra"},
                 {**v,"style_sha256":"0"*64},{**v,"name":"private"},
                 {**v,"controls":{**v["controls"],"source_url":"https://example.invalid"}},
                 {**v,"controls":{**v["controls"],"beatSeconds":True}},
                 {**v,"controls":{**v["controls"],"zoom":float("nan")}},
                 {**v,"controls":{**v["controls"],"transitions":{"private":1}}}]
        for bad in invalid:
            with self.assertRaises(W.Err):W.validate_visual_quality(bad,"short")
            with self.assertRaises(SnapshotError):project_visual_quality(bad,"short")
        with self.assertRaises(W.Err):W.validate_visual_quality(v,"clip")
        with self.assertRaises(SnapshotError):project_visual_quality(v,"clip")

    def test_legacy_selection_absent_is_unchanged(self):
        self.assertEqual(self.init("short","--topic",fixtures.TOPIC,"--direction","default"),0,self.error)
        self.assign("01-reference","ChatGPT")
        r=self.run_obj()
        self.assertNotIn("visual_quality",r.state)
        self.assertNotIn("visual_quality",r.inspect())
        self.assertNotIn("Visual Quality: Effort",W.context(r,"01-reference"))
        self.assertNotIn("Visual Quality: Saved Rea Video style",W.context(r,"01-reference"))


if __name__=="__main__":unittest.main()
