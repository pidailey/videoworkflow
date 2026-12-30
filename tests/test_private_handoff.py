"""Real controller handoff safety with synthetic package bytes, no live uploads."""
import json
import tempfile
import struct
import stat
import os
import shutil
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
            q=Path(d)/"prefixed.zip";q.write_bytes(b"prefix"+p.read_bytes())
            with self.assertRaises(W.Err):W.handoff_archive(q)
            for name in ("../outside.md","auth.subhajitkey","secret.json","folder/../../wrong","A\\B"):
                q=Path(d)/"bad.zip"
                with zipfile.ZipFile(q,"w") as z:z.writestr(name,b"x")
                with self.assertRaises(W.Err):W.handoff_archive(q)
            q=Path(d)/"dup.zip"
            with zipfile.ZipFile(q,"w") as z:
                z.writestr("A.md",b"1");z.writestr("a.md",b"2")
            with self.assertRaises(W.Err):W.handoff_archive(q)

    def test_corrupt_deflate_is_reported_as_safe_controller_error(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"broken.zip"
            with zipfile.ZipFile(p,"w",compression=zipfile.ZIP_DEFLATED) as z:z.writestr("text.txt",b"x"*500)
            raw=bytearray(p.read_bytes())
            name,extra=struct.unpack("<HH",raw[26:30]);offset=30+name+extra
            raw[offset:offset+2]=b"\xff\xff";p.write_bytes(raw)
            with self.assertRaises(W.Err):W.handoff_archive(p)

    def test_block_resume_keeps_handoff_epoch_and_release_clears_it(self):
        f=fixtures.ShortCycleTests("test_manual_short_chatgpt_connector_claim_and_complete")
        f.setUp();self.addCleanup(f.doCleanups);f.begin()
        r=f.run_obj();r.state["creation_instance"]="a"*32;r.st("01-reference")["state"]="claimed";r.save("fixture")
        original="2000-01-01T00:00:00+00:00"
        r=f.run_obj();r.st("01-reference")["claimed_at"]=original;r.save("fixture-old-claim")
        archive=f.scratch/"package.zip";receipt=f.scratch/"receipt.json"
        self.assertEqual(f.cmd("handoff-pack","--step","01-reference","--agent","ChatGPT","--directory",str(f.draft),"--archive",str(archive)),0,f.error)
        if os.name=="posix":self.assertEqual(stat.S_IMODE(archive.stat().st_mode),0o600)
        meta=W.handoff_archive(archive)
        expected={"pipeline":"video","run":r.name,"creation_instance":"a"*32,"step":"01-reference","receipt_version":2,"claimed_at":r.st("01-reference")["claimed_at"],**{k:meta[k] for k in ("sha256","md5","size")}}
        receipt.write_text(json.dumps(expected))
        f.ok("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt))
        f.ok("block","--step","01-reference","--agent","ChatGPT","--reason","temporary")
        self.assertEqual(f.claim("01-reference","ChatGPT"),0,f.error)
        resumed=f.run_obj();self.assertEqual(resumed.st("01-reference")["claimed_at"],original)
        self.assertEqual(len(W.handoff_receipts(resumed)),1)
        self.assertFalse(resumed.inspect()["steps"][0]["stale"])
        self.assertEqual(f.cmd("release","--step","01-reference","--owner-authorized","--expect-revision",f.rev()),2)
        f.ok("release","--step","01-reference","--owner-authorized","--force")
        self.assertEqual(f.claim("01-reference","ChatGPT"),0,f.error)
        new=f.run_obj();self.assertNotEqual(new.st("01-reference")["claimed_at"],original)
        self.assertFalse(W.handoff_receipts(new))
        self.assertEqual(f.cmd("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt),"--expect-revision",f.rev()),2)
        self.assertIn("claim epoch",f.error)
        receipt.write_text(json.dumps({**expected,"claimed_at":new.st("01-reference")["claimed_at"]}))
        f.ok("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt))

    def test_release_with_existing_output_requires_explicit_recovery(self):
        f=fixtures.ShortCycleTests("test_manual_short_chatgpt_connector_claim_and_complete")
        f.setUp();self.addCleanup(f.doCleanups);f.begin()
        f.assign("02-voiceover","Gemini");self.assertEqual(f.claim("02-voiceover","Gemini"),0,f.error)
        f.add("narration","Gemini","n.wav")
        rev=f.rev()
        self.assertEqual(f.cmd("release","--step","02-voiceover","--owner-authorized","--force","--expect-revision",rev),2)
        self.assertIn("owner-authorized recovery",f.error);self.assertEqual(f.rev(),rev)
        self.assertEqual(len(f.run_obj().arts["artifacts"]),1)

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
        expected={"pipeline":"video","run":r.name,"creation_instance":"a"*32,"step":"01-reference","receipt_version":2,"claimed_at":r.st("01-reference")["claimed_at"],**{k:meta[k] for k in ("sha256","md5","size")}}
        receipt.write_text(json.dumps({**expected,"creation_instance":"b"*32}))
        self.assertEqual(f.cmd("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt),"--expect-revision",f.rev()),2)
        for invalid in (json.dumps({**expected,"size":float(expected["size"])}),json.dumps({**expected,"receipt_version":2.0}),json.dumps(expected)[:-1]+',"size":'+str(expected["size"])+'}'):
            receipt.write_text(invalid)
            self.assertEqual(f.cmd("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt),"--expect-revision",f.rev()),2)
        receipt.write_text(json.dumps(expected))
        f.ok("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt))
        r=f.run_obj()
        # Historical v1 rows remain readable; an old local receipt cannot
        # register new evidence. The same exact package can be upgraded after
        # fresh v2 storage readback without changing storyline approval.
        old=W.handoff_receipts(r)[0]
        r.arts["handoff_packages"]=[{k:v for k,v in old.items() if k not in ("receipt_version","claimed_at")}]
        W.jdump(r.dir/"artifacts.json",r.arts);r.save("legacy-fixture")
        self.assertTrue(W.draft_handoff_current(f.run_obj()))
        receipt.write_text(json.dumps({k:v for k,v in expected.items() if k not in ("receipt_version","claimed_at")}))
        self.assertEqual(f.cmd("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt),"--expect-revision",f.rev()),2)
        receipt.write_text(json.dumps(expected))
        f.ok("handoff-register","--step","01-reference","--agent","ChatGPT","--archive",str(archive),"--receipt",str(receipt))
        r=f.run_obj();self.assertEqual(W.handoff_receipts(r),[old])
        self.assertTrue(r.gate_approved({"gate":"storyline"}))
        self.assertEqual(r.st("01-reference")["state"],"done")
        with patch("time.time",return_value=STAMP):
            self.assertEqual(r.blockers(r.step("02-voiceover")),[])
        self.assertIn(meta["sha256"],W.context(r,"02-voiceover"))
        self.assertNotIn("private synthetic note",W.context(r,"02-voiceover"))
        self.assertEqual(f.claim("02-voiceover","Gemini"),2)
        with patch("time.time",return_value=STAMP):
            f.ok("claim","--step","02-voiceover","--agent","Gemini","--handoff-input",str(archive))

    def test_copied_journal_cannot_be_opened_under_different_run_name(self):
        f=fixtures.ShortCycleTests("test_manual_short_chatgpt_connector_claim_and_complete")
        f.setUp();self.addCleanup(f.doCleanups);f.begin()
        shutil.copytree(f.run_obj().dir,f.run_obj().dir.parent/"wrong-run")
        with self.assertRaisesRegex(W.Err,"run identity mismatch"):W.Run(f.root,"wrong-run").load()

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
