"""Standalone native intake tests with synthetic local Git/style publication; no media access."""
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
import test_intake_style as fixture

ROOT=Path(__file__).resolve().parents[1]
TOPIC=fixture.TOPIC
QUOTE=fixture.QUOTE
LINK="https://www.youtube.com/watch?v=abcdefghijk"


class IntakeTests(unittest.TestCase):
    git=fixture.IntakeStyleTests.git
    commit=fixture.IntakeStyleTests.commit
    cmd=fixture.IntakeStyleTests.cmd
    assign=fixture.IntakeStyleTests.assign
    claim=fixture.IntakeStyleTests.claim
    run_obj=fixture.IntakeStyleTests.run_obj
    topic=fixture.IntakeStyleTests.topic
    published=fixture.IntakeStyleTests.published

    setUp=fixture.IntakeStyleTests.setUp

    def init(self,fmt="short",*args):
        return self.cmd("init","--format",fmt,"--owner-authorized","--quote",QUOTE,*args)

    def complete(self,body,step="01-reference",agent="ChatGPT",verifier=None):
        self.report.write_text(body)
        return self.cmd("complete","--step",step,"--agent",agent,"--expect-revision",str(self.run_obj().state["revision"]),"--report",str(self.report),verifier=verifier)

    def direct(self,fmt="short"):
        flags=["--topic",TOPIC]
        if fmt!="clip": flags += ["--direction","default"]
        self.assertEqual(self.init(fmt,*flags),0,self.error)

    def test_current_short_intake_report_and_owner_gate(self):
        self.direct()
        r=self.run_obj();self.assertEqual(r.state["version"],7)
        self.assign("01-reference","ChatGPT")
        self.assertEqual(self.claim("01-reference","ChatGPT"),0,self.error)
        self.report.write_text("## Handoff\n- Look: synthetic only")
        self.assertEqual(self.cmd("short-reference","--agent","ChatGPT","--report",str(self.report),"--expect-revision",str(self.run_obj().state["revision"])),2)
        self.report.write_text(f"## Handoff\n- Topic: {TOPIC}\n- Look: original")
        self.assertEqual(self.cmd("short-reference","--agent","ChatGPT","--report",str(self.report),"--expect-revision",str(self.run_obj().state["revision"])),0,self.error)
        self.assertEqual(self.complete(self.report.read_text()),2)
        self.assertFalse(self.run_obj().gate_approved({"gate":"storyline"}))
    def test_clip_private_source_requires_actual_qualification(self):
        self.direct("clip");r=self.run_obj()
        self.assertEqual(r.state["version"],9);self.assertEqual(set(r.state["approvals"]),{"topic","final"})
        self.assertEqual(next(iter(r.steps)),"01-autoclip");self.assertIsNone(r.state.get("route"))
        self.assertTrue(all(x is None for x in r.state["manual_assignments"].values()))
        self.assertNotIn("creative",r.state)
        self.assign("01-autoclip","Muse");self.assertEqual(self.claim("01-autoclip","Muse"),0,self.error)
        self.assertEqual(self.cmd("approve","--gate","topic","--owner-authorized","--quote",QUOTE,"--expect-revision",str(self.run_obj().state["revision"])),2)
    def test_video_route_and_duration_exact(self):
        self.assertEqual(self.init("video","--topic",TOPIC,"--route","reference"),2)
        self.assertEqual(self.init("video","--topic",TOPIC,"--minutes","25.1"),2)
        self.assertEqual(self.init("video","--topic",TOPIC,"--minutes","25"),0,self.error)
        r=self.run_obj();self.assertEqual((r.state["version"],r.state["route"]),(8,"topic"))
        self.assertEqual(next(iter(r.steps)),"01-research")
        self.assertTrue(all(x is None for x in r.state["manual_assignments"].values()))
        self.assertEqual(r.steps["02-storyboard"]["gate"],"topic")
        self.assertEqual(r.steps["03-voiceover"]["gate"],"storyline")
        self.assertEqual(r.steps["05-render"]["gate"],"render")
        self.assertEqual(r.steps["06-upload"]["gate"],"final")

if __name__=="__main__":unittest.main()
