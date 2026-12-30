"""Real controller handoff safety with synthetic package bytes, no live uploads."""
import json
import tempfile
import unittest
import zipfile
from unittest.mock import patch
from test_intake_style import STAMP
from pathlib import Path
from scripts import workflow as W
import test_short_cycle as fixtures

class PrivateHandoffTests(unittest.TestCase):
    def test_dynamic_zip_and_scope(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"package.zip"
            with zipfile.ZipFile(p,"w") as z:
                z.writestr("dynamic-asset.md",b"private synthetic")
                z.writestr("nested/scene-02.json",b"{}")
            meta=W.handoff_archive(p)
            self.assertEqual(set(meta["files"]),{"dynamic-asset.md","nested/scene-02.json"})
            for name in ("../outside.md","auth.subhajitkey","secret.json","folder/../../wrong","A\\B"):
                q=Path(d)/"bad.zip"
                with zipfile.ZipFile(q,"w") as z:z.writestr(name,b"x")
                with self.assertRaises(W.Err):W.handoff_archive(q)
            q=Path(d)/"dup.zip"
            with zipfile.ZipFile(q,"w") as z:
                z.writestr("A.md",b"1");z.writestr("a.md",b"2")
            with self.assertRaises(W.Err):W.handoff_archive(q)

    def test_existing_completed_draft_blocks_until_exact_readback_registration(self):
        f=fixtures.ShortCycleTests("test_manual_short_chatgpt_connector_claim_and_complete")
        f.setUp();self.addCleanup(f.doCleanups);f.begin()
        r=f.run_obj()
        r.state["creation_instance"]="a"*32
        r.save("synthetic-instance")
        f.assign("02-voiceover","Gemini")
        r=f.run_obj()
        self.assertIn("approved private package not registered", "; ".join(r.blockers(r.step("02-voiceover"))))
        self.assertEqual(f.claim("02-voiceover","Gemini"),2)
        (f.draft/"extra-scene.md").write_text("dynamic private synthetic note")
        archive=f.scratch/"package.zip"
        self.assertEqual(f.cmd("handoff-pack","--step","01-reference","--agent","ChatGPT","--directory",str(f.draft),"--archive",str(archive)),0,f.error)
        meta=W.handoff_archive(archive)
        self.assertIn("extra-scene.md",meta["files"])
        receipt=f.scratch/"receipt.json"
        expected={"pipeline":"video","run":r.name,"creation_instance":"a"*32,"step":"01-reference",**{k:meta[k] for k in ("sha256","md5","size")}}
        receipt.write_text(json.dumps({**expected,"creation_instance":"b"*32}))
        self.assertEqual(f.cmd("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt),"--expect-revision",f.rev()),2)
        receipt.write_text(json.dumps(expected))
        f.ok("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt))
        r=f.run_obj()
        self.assertTrue(r.gate_approved({"gate":"storyline"}))
        self.assertEqual(r.st("01-reference")["state"],"done")
        with patch("time.time",return_value=STAMP):
            self.assertEqual(r.blockers(r.step("02-voiceover")),[])
        self.assertIn(meta["sha256"],W.context(r,"02-voiceover"))
        self.assertNotIn("private synthetic note",W.context(r,"02-voiceover"))
        self.assertEqual(f.claim("02-voiceover","Gemini"),2)
        with patch("time.time",return_value=STAMP):
            f.ok("claim","--step","02-voiceover","--agent","Gemini","--handoff-input",str(archive))

    def test_producer_cannot_finish_hash_only(self):
        f=fixtures.ShortCycleTests("test_manual_short_chatgpt_connector_claim_and_complete")
        f.setUp();self.addCleanup(f.doCleanups)
        # Existing fixture starts with a completed valid draft. Simulate the
        # same approved state before completion, with production incarnation.
        f.begin();r=f.run_obj()
        r.state["creation_instance"]="b"*32
        r.st("01-reference")["state"]="claimed"
        r.save("synthetic-pre-completion")
        before=f.rev()
        self.assertEqual(f.cmd("complete","--step","01-reference","--agent","ChatGPT","--expect-revision",before),2)
        self.assertEqual(f.rev(),before)
        self.assertIn("Store, read back and register",f.error)

if __name__=="__main__": unittest.main()
