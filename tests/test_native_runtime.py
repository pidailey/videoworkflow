"""Private native runtime verification; only synthetic local inputs and Git fixtures."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from pidailey import long_runtime, render, operations
from pidailey.live import Session,Git
from scripts import workflow as wf, native_formats as nf, long_contract as lc
import test_native_formats as fixtures


class NativeRuntimeTests(unittest.TestCase):
    def test_long_private_inputs_and_changed_mix(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp);repo=root/"repo";repo.mkdir()
            draft=root/"draft";draft.mkdir();takes=root/"takes";takes.mkdir()
            take=takes/"C01-P01-v01.wav";take.write_bytes(b"take")
            manifest=root/"takes.json";manifest.write_text(json.dumps({"takes":[{"file":take.name}]}))
            audio=root/"master.wav";audio.write_bytes(b"master")
            align=root/"align.json";align.write_text("{}")
            scene=root/"scene.mp4";scene.write_bytes(b"scene")
            mix=root/"mix.wav";mix.write_bytes(b"mix")
            voice={"takes_manifest_sha256":wf.file_sha256(manifest),"audio_sha256":wf.file_sha256(audio),"alignment_sha256":wf.file_sha256(align),"take_sha256s":[wf.file_sha256(take)],"actual_duration_seconds":1499.5}
            approved={"draft_sha256":"a"*64}
            run=SimpleNamespace(root=repo,state={"version":8,"format":"video","route":"topic","format_review":{"draft":approved}},arts={"artifacts":[{"type":"narration","format_contract":voice}]},gate_approved=lambda s:True,render_step=lambda:{})
            data={"draft_dir":draft,"takes_dir":takes,"takes_manifest":manifest,"audio_path":audio,"alignment_path":align,"audio":mix,"output":root/"out.mp4","scenes":[{"id":"scene","source":scene,"seconds":1500}]}
            with patch.object(nf,"voice_current",return_value=True),patch.object(lc,"validate_draft",return_value=approved),patch.object(lc,"validate_voice",return_value=voice),patch.object(lc,"_probe",return_value=(mix,"",{},1500,"wav")):
                pin=long_runtime.check_render_plan(run,data)
                self.assertEqual(long_runtime.check_render_plan(run,data,previous=pin),pin)
                mix.write_bytes(b"changed")
                with self.assertRaisesRegex(ValueError,"inputs changed"):long_runtime.check_render_plan(run,data,previous=pin)
                mix.write_bytes(b"mix")
                with self.assertRaisesRegex(ValueError,"1500"):long_runtime.check_render_plan(run,{**data,"scenes":[{**data["scenes"][0],"seconds":1500.01}]})
                with self.assertRaisesRegex(ValueError,"outside the checkout"):long_runtime.check_render_plan(run,{**data,"output":repo/"out.mp4"})
                with self.assertRaisesRegex(ValueError,"does not dispatch"):long_runtime.check_render_plan(run,{**data,"scenes":[{"id":"provider","seconds":1500}]})
                take.write_bytes(b"changed")
                with self.assertRaisesRegex(ValueError,"take bytes changed"):long_runtime.check_render_plan(run,data,previous=pin)
    def test_render_limit_native_only(self):
        with TemporaryDirectory() as t:
            def stop():raise RuntimeError("reached approved renderer check")
            args=([{"id":"scene","source":"not-read.mp4","seconds":1499.5}],Path(t),{"channel":"test"},"video",stop)
            with self.assertRaisesRegex(RuntimeError,"approved renderer check"):render.render(*args)
            for seconds,fmt in ((1500.01,"video"),(29.9,"short"),(45.1,"short"),(40,"clip")):
                with self.assertRaises(ValueError):render.render([{"id":"scene","source":"not-read.mp4","seconds":seconds}],Path(t),{"channel":"test"},fmt,stop)
            with self.assertRaisesRegex(ValueError,"no provider dispatch"):render.render([{"id":"scene","seconds":40}],Path(t),{"channel":"test"},"short",stop)
    def test_native_live_claim_and_completion_transaction(self):
        # Existing synthetic local bare Git transport only; no remote service.
        from test_intake_style import STAMP
        f=fixtures.NativeFormats("test_new_topic_v8_complete_and_private_proofs")
        f.setUp();self.addCleanup(f.doCleanups)
        self.assertEqual(f.init("video","--topic","Synthetic topic"),0,f.error)
        f.assign("01-research","Gemini");remote=f.scratch/"main.git";f.git("init","--bare",str(remote));f.git("remote","add","origin",str(remote));head=f.commit();f.git("push","origin","main")
        session=Session(Git(f.root),f.scratch/"cache");rev=f.run_obj().state["revision"]
        with patch("time.time",return_value=STAMP):
            claim=session.transact("fixture","01-research","Gemini",rev,head)
            self.assertEqual(session.source.current(),claim["commit"])
            report=f.scratch/"report.md";report.write_text("## Handoff\n- Topic: Synthetic topic\n- Evidence: fixture only")
            evidence=f.scratch/"research.json";evidence.write_text(json.dumps({"findings":[{"area":"story","label":"RECOMMENDED","finding":"Synthetic fixture","basis":"No real source"}]}))
            result=session.transact("fixture","01-research","Gemini",rev+1,claim["commit"],report=report,analysis_evidence=evidence)
        self.assertTrue(result["handoff_verified"])
        with session.snapshot("fixture") as run:self.assertEqual(run.st("01-research")["state"],"done")
        self.assertEqual(f.run_obj().state["revision"],rev)

    def test_live_claim_short_and_clip_without_legacy_adapter(self):
        from test_intake_style import STAMP
        for fmt,sid,agent,extra in (("short","01-reference","ChatGPT",("--direction","original")),("clip","01-autoclip","Muse",())):
            with self.subTest(fmt=fmt):
                f=fixtures.NativeFormats("test_clip_v9_skill_rights_output_and_upload");f.setUp()
                try:
                    self.assertEqual(f.init(fmt,"--topic","Synthetic topic",*extra),0,f.error);f.assign(sid,agent)
                    remote=f.scratch/"main.git";f.git("init","--bare",str(remote));f.git("remote","add","origin",str(remote));head=f.commit();f.git("push","origin","main")
                    session=Session(Git(f.root),f.scratch/"cache");rev=f.run_obj().state["revision"]
                    with patch("time.time",return_value=STAMP):result=session.transact("fixture",sid,agent,rev,head)
                    self.assertEqual(session.source.current(),result["commit"])
                    with session.snapshot("fixture") as run:self.assertEqual(run.st(sid)["state"],"claimed")
                    self.assertEqual(f.run_obj().state["revision"],rev)
                finally:f.doCleanups()

    def test_clip_snapshot_materializes_skill_and_policies(self):
        fixture=fixtures.NativeFormats("test_clip_v9_skill_rights_output_and_upload")
        fixture.setUp();self.addCleanup(fixture.doCleanups)
        self.assertEqual(fixture.init("clip","--reference","https://www.youtube.com/watch?v=abcdefghijk","--topic","Synthetic source"),0,fixture.error)
        remote=fixture.scratch/"main.git";fixture.git("init","--bare",str(remote));fixture.git("remote","add","origin",str(remote))
        head=fixture.commit();fixture.git("push","origin","main")
        session=Session(Git(fixture.root),fixture.scratch/"cache")
        with session.snapshot("fixture",all_reports=True) as run:
            self.assertEqual(run.head,head)
            self.assertTrue(nf.approved_clip_skill(run,wf.file_sha256(fixture.root/"skills/clip/SKILL.md")))
            self.assertTrue((run.root/"scripts/clip_contract.py").is_file())
            self.assertTrue((run.root/"orchestrator/CLIP_MASTER.md").is_file())
        with patch.object(operations,"discover",side_effect=AssertionError("no provider discovery")):
            self.assertEqual(operations.dispatch(session,SimpleNamespace(channel="test"),{"channel":"test"},"fixture",True),[])
        self.assertEqual(session.source.current(),head)

if __name__=="__main__":unittest.main()
