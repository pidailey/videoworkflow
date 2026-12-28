"""Tests for the single production graph and its security gates."""
import contextlib
import io
import json
import math
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import workflow as W
import test_intake as helpers

ROOT=Path(__file__).resolve().parents[1]


class WorkflowTests(unittest.TestCase):
    setUp=helpers.IntakeTests.setUp
    git=helpers.IntakeTests.git
    commit=helpers.IntakeTests.commit
    cmd=helpers.IntakeTests.cmd
    assign=helpers.IntakeTests.assign
    claim=helpers.IntakeTests.claim
    run_obj=helpers.IntakeTests.run_obj
    init=helpers.IntakeTests.init
    complete=helpers.IntakeTests.complete

    def setup_topic(self):
        self.assertEqual(self.init("short","--topic",helpers.TOPIC,"--direction","default"),0,self.error)
        self.finish("01-reference","Muse/Subhajit",f"# {helpers.TOPIC}\n## Handoff\n- Topic: {helpers.TOPIC}\n- Look: chosen default")
    def finish(self,sid,agent,body):
        if self.run_obj().steps[sid]["agent"] is None: self.assign(sid,agent)
        self.assertEqual(self.claim(sid,agent),0,self.error)
        self.assertEqual(self.complete(body,sid,agent),0,self.error)
    def approve(self,gate,quote="Synthetic exact review",*extra):
        self.assertEqual(self.cmd("approve","--gate",gate,"--owner-authorized","--quote",quote,"--expect-revision",str(self.run_obj().state["revision"]),*extra),0,self.error)
    def research(self):
        self.setup_topic()
        self.finish("02-research","Gemini","## Handoff\n- Audience: science viewers")
    def script(self):
        self.research();self.approve("topic")
        self.finish("03-hooks","ChatGPT","## Handoff\n- Audience: science viewers\n- Hook: observation\n- Emotion: curiosity")
        self.finish("04-script","Gemini","## Handoff\n- Voice: natural")
        self.finish("05-critic","Claude","## Handoff\n- Decision: pass script")
        self.approve("storyline")
    def test_exact_review_revision_report_binding_and_no_gate_bypass(self):
        self.research();r=self.run_obj();rev=str(r.state["revision"])
        self.assertEqual(self.cmd("approve","--gate","topic","--owner-authorized","--quote","Synthetic exact review"),2)
        self.assertEqual(self.cmd("approve","--gate","topic","--owner-authorized","--quote","Synthetic exact review","--expect-revision",str(int(rev)-1)),2)
        self.approve("topic")
        self.assign("03-hooks","ChatGPT")
        r=self.run_obj();self.assertTrue(r.gate_approved(r.steps["03-hooks"]))
        self.assertIn("01-reference",r.approval_reports("topic"))
        (r.dir/"02-research.md").write_text("Unreviewed changed report")
        self.assertEqual(self.claim("03-hooks","ChatGPT"),2)
        self.assertIn("approval",self.error)
    def test_journal_integrity_and_no_unassigned_or_retired_stage(self):
        self.setup_topic();r=self.run_obj();path=r.dir/"state.json"
        before=path.read_bytes();state=json.loads(before)
        state["brief"]="Unreviewed change";W.jdump(path,state)
        self.assertEqual(self.cmd("inspect"),2);self.assertIn("journal",self.error)
        path.write_bytes(before);state=json.loads(before);state["version"]=4;W.jdump(path,state)
        self.assertEqual(self.cmd("inspect"),2)
        self.assertIn("schema",self.error)
        path.write_bytes(before);self.assertEqual(self.cmd("context","--step","01-research","--files-only"),2)
        # Old renderer records are not accepted by the standalone schema.
        state=json.loads(before);state["render_backend"]="unknown-backend";state["revision_log"][-1]["state_sha256"]=W.digest({k:v for k,v in state.items() if k!="revision_log"})
        W.jdump(path,state);self.assertEqual(self.cmd("inspect"),2);self.assertIn("backend",self.error)
        path.write_bytes(before)
    def test_packet_plan_is_narrow_and_preserves_gate_proof(self):
        self.assertEqual(self.init("short","--topic",helpers.TOPIC,"--direction","default"),0,self.error)
        for sid,agent in (("03-hooks","ChatGPT"),("09-render-qa","Muse/Subhajit"),("12-upload","Claude")):self.assign(sid,agent)
        r=self.run_obj();state=(r.dir/"state.json").read_bytes()
        # Packet planning never needs to read role, skill, report or preset bytes.
        for folder in ("roles","skills","codevideo"):shutil.rmtree(self.root/folder)
        (self.root/"AGENTS.md").unlink()
        self.assertEqual(self.cmd("context","--step","03-hooks","--files-only"),0,self.error)
        plan=json.loads(self.output)
        self.assertEqual(plan["instructions"],["AGENTS.md","agents/chatgpt.md","roles/03-hook.md"])
        self.assertEqual(plan["inputs"],{"runs/fixture/02-research.md":"full"})
        self.assertIn("runs/fixture/01-reference.md",plan["verify_only"])
        self.assertEqual(plan["presets"],"codevideo/presets/index.json")
        render=W.context_files(r,"09-render-qa")
        self.assertIn("runs/fixture/art/plan.json",render["verify_only"])
        self.assertEqual(render["evidence_trees"],["runs/fixture/art/","runs/fixture/motion/"])
        upload=W.context_files(r,"12-upload")
        self.assertIn("agents/claude.md",upload["instructions"])
        self.assertIn("runs/fixture/01-reference.md",upload["verify_only"])
        self.assertEqual((r.dir/"state.json").read_bytes(),state)
    def test_packet_privacy_and_cached_policy(self):
        self.research();self.approve("topic");self.assign("03-hooks","ChatGPT");self.assign("11-quality-check","Muse/Subhajit")
        r=self.run_obj();r.state["approval_log"]=[
            {"gate":"topic","quote":"SUPERSEDED_TOPIC","at":"old"},
            {"gate":"final","quote":"UNRELATED_FINAL","at":"other"},
            {"gate":"topic","quote":"CURRENT_TOPIC","at":"current"}]
        r.arts["artifacts"]=[{"id":"n","type":"narration","file":"other-role.wav","location":"https://example.invalid/audio","verified":True},
                             {"id":"v","type":"final_video","file":"verified-result.mp4","location":"https://example.invalid/result","verified":True}]
        before=json.dumps([r.state,r.arts],sort_keys=True)
        packet=W.context(r,"03-hooks")
        self.assertIn("CURRENT_TOPIC",packet);self.assertNotIn("SUPERSEDED_TOPIC",packet)
        self.assertNotIn("UNRELATED_FINAL",packet);self.assertNotIn("other-role.wav",packet)
        self.assertIn("## From 02-research",packet)
        qa=W.context(r,"11-quality-check");self.assertIn("other-role.wav",qa);self.assertIn("verified-result.mp4",qa)
        sha=W.git_blob(r.root/"AGENTS.md")
        self.assertEqual(W.context(r,"03-hooks",sha),packet.replace((r.root/"AGENTS.md").read_text(),f"Using previously read AGENTS.md ({sha})."))
        self.assertEqual(W.context(r,"03-hooks",sha[:12]),packet)
        self.assertEqual(json.dumps([r.state,r.arts],sort_keys=True),before)
    def test_restore_checkpoint_and_recover_no_approval_replay(self):
        self.research();self.approve("topic")
        self.finish("03-hooks","ChatGPT","## Handoff\n- Audience: science viewers\n- Hook: observation\n- Emotion: curiosity")
        historical=self.run_obj()
        old_state=self.scratch/"historical-state.json";old_arts=self.scratch/"historical-artifacts.json"
        W.jdump(old_state,historical.state);W.jdump(old_arts,historical.arts)
        self.finish("04-script","Gemini","## Handoff\n- Voice: natural")
        self.finish("05-critic","Claude","## Handoff\n- Decision: pass script")
        self.approve("storyline");rev=self.run_obj().state["revision"]
        args=("restore-checkpoint","--state",str(old_state),"--artifacts",str(old_arts),"--owner-authorized","--quote","Restore reviewed history","--reason","New script","--expect-revision",str(rev))
        tampered=json.loads(old_state.read_text());tampered["brief"]="different";W.jdump(old_state,tampered)
        self.assertEqual(self.cmd(*args),2);self.assertIn("digest",self.error)
        W.jdump(old_state,historical.state)
        self.assertEqual(self.cmd(*args),0,self.error)
        r=self.run_obj()
        self.assertEqual(r.st("01-reference")["state"],"done")
        self.assertEqual(r.st("03-hooks")["state"],"done")
        self.assertEqual(r.st("04-script")["state"],"pending")
        self.assertEqual(r.state["approvals"]["topic"],"approved")
        self.assertEqual(r.state["approvals"]["storyline"],"pending")
        self.assertEqual(r.state["recovery_log"][-1]["checkpoint_revision"],historical.state["revision"])
        self.assertEqual(r.state["revision"],rev+1)
        self.assertEqual(self.cmd(*args),2)
        self.assertEqual(W.validate(self.root)[0],[])
    def test_stale_claim_release_and_targeted_recovery(self):
        self.script()
        r=self.run_obj();rev=r.state["revision"]
        args=("recover","--step","04-script","--quote","Redo script","--reason","Updated content","--expect-revision",str(rev))
        self.assertEqual(self.cmd(*args),2)
        self.assertEqual(self.cmd(*args,"--owner-authorized"),0,self.error)
        r=self.run_obj();self.assertEqual(r.st("03-hooks")["state"],"done")
        self.assertEqual(r.st("04-script")["state"],"pending")
        self.assertEqual(r.st("05-critic")["state"],"pending")
        self.assertEqual(r.state["approvals"]["topic"],"approved")
        self.assertEqual(r.state["approvals"]["storyline"],"pending")
        self.assertEqual(r.state["recovery_log"][-1]["from_revision"],rev)
        self.assertEqual(self.cmd(*args,"--owner-authorized"),2)
        self.assertEqual(self.claim("04-script","Gemini"),0,self.error)
        r=self.run_obj();r.st("04-script")["claimed_at"]="2000-01-01T00:00:00+00:00";r.save()
        r=self.run_obj();self.assertTrue(next(x for x in r.inspect()["steps"] if x["step"]=="04-script")["stale"])
        rev=str(r.state["revision"])
        self.assertEqual(self.cmd("release","--step","04-script","--expect-revision",rev),2)
        self.assertEqual(self.cmd("release","--step","04-script","--expect-revision",rev,"--owner-authorized"),0,self.error)
        self.assertEqual(self.run_obj().st("04-script")["state"],"pending")
        self.assertEqual(self.claim("04-script","Gemini"),0,self.error)
        self.assertEqual(self.complete("## Handoff\n- Voice: natural","04-script","Gemini"),0,self.error)
        self.assertEqual(self.claim("05-critic","Claude"),0,self.error)
        self.assertEqual(self.cmd("block","--step","05-critic","--agent","Claude","--reason","Synthetic script issue"),0,self.error)
        self.assertEqual(self.run_obj().st("04-script")["state"],"pending")
        self.assertEqual(self.run_obj().st("05-critic")["state"],"pending")

    def test_render_backend_choices_and_artifact_integrity(self):
        self.script()
        self.assign("06-art","Claude")
        r=self.run_obj();art=r.dir/"art";art.mkdir();svg=art/"original.svg"
        svg.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>')
        flags=("artifact","add","--id","t","--agent","Claude","--type","thumbnail","--file","original.svg","--location","runs/fixture/art/original.svg")
        self.assertEqual(self.cmd(*flags),2)
        self.assertEqual(self.claim("06-art","Claude"),0,self.error)
        self.assertEqual(self.cmd(*flags),0,self.error)
        self.assertEqual(self.cmd("artifact","verify","--id","t","--agent","Claude","--path",str(svg)),0,self.error)
        self.assertTrue(self.run_obj().ready("thumbnail"))
        body="## Handoff\n- Character: synthetic cast\n- Environment: synthetic setting"
        self.assertEqual(self.complete(body,"06-art","Claude"),2)
        r=self.run_obj();plan={"style":"pidailey-ink-v1","format":"short",**W.plan_controls(r.state["creative"]),"character":"synthetic cast","environment":"synthetic setting"}
        W.jdump(art/"plan.json",plan)
        self.assertEqual(self.complete(body,"06-art","Claude"),0,self.error)
        svg.write_text("changed")
        self.assertEqual(self.cmd("artifact","verify","--id","t","--agent","Claude","--path",str(svg)),2)
        self.assertIn("checksum mismatch",self.error)
        self.assertFalse(self.run_obj().gate_approved(self.run_obj().steps["09-render-qa"]))
        self.assertEqual(self.cmd("approve","--gate","render","--owner-authorized","--quote","Synthetic yes","--expect-revision",str(self.run_obj().state["revision"])),2)
        self.assertEqual(W.RENDER_BACKENDS,("internal","colab"))
        self.assertIn("better_colab_mcp",W.RECORDED_RENDER_BACKENDS)
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"ffmpeg/ffprobe required")
    def test_current_full_render_qa_and_final_approval_fences(self):
        self.script();r=self.run_obj();art=r.dir/"art";art.mkdir()
        svg=art/"t.svg";svg.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')
        wav=self.scratch/"test.wav";mp4=self.scratch/"test.mp4";timestamps=self.scratch/"timestamps.json"
        # Local synthetic fixtures only; no real media or provider calls.
        subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-f","lavfi","-i","sine=frequency=600:duration=1","-af","volume=3",str(wav)],check=True,capture_output=True)
        subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s=1080x1920:r=30:d=1","-i",str(wav),"-c:v","libx264","-preset","ultrafast","-threads","1","-c:a","aac","-shortest",str(mp4)],check=True,capture_output=True)
        def add(kind,file,location,agent):
            self.assertEqual(self.cmd("artifact","add","--agent",agent,"--id",kind,"--type",kind,"--file",file.name,"--location",location),0,self.error)
        def verify(kind,file,agent,expected=0):
            self.assertEqual(self.cmd("artifact","verify","--agent",agent,"--id",kind,"--path",str(file)),expected,self.error)
        def claim(sid,agent):
            self.assign(sid,agent);self.assertEqual(self.claim(sid,agent),0,self.error)
        claim("06-art","Claude");add("thumbnail",svg,"runs/fixture/art/t.svg","Claude");verify("thumbnail",svg,"Claude")
        r=self.run_obj();W.jdump(art/"plan.json",{"style":"pidailey-ink-v1","format":"short",**W.plan_controls(r.state["creative"]),"character":"synthetic cast","environment":"synthetic setting"})
        self.assertEqual(self.complete("## Handoff\n- Character: synthetic cast\n- Environment: synthetic setting","06-art","Claude"),0,self.error)
        claim("07-voice","Gemini");add("narration",wav,"https://example.invalid/fixture-audio","Gemini");verify("narration",wav,"Gemini")
        self.assertEqual(self.complete("## Handoff\n- Voice: natural","07-voice","Gemini"),0,self.error)
        self.finish("08-motion","Muse/Subhajit","## Handoff\n- Decision: synthetic test motion")
        self.assign("09-render-qa","Muse/Subhajit")
        self.assertEqual(self.claim("09-render-qa","Muse/Subhajit"),2)
        rev=self.run_obj().state["revision"]
        receipt=W.delegated_receipt("render_backend","internal",rev)
        self.assertEqual(self.cmd("approve","--gate","render","--owner-authorized","--quote","Wrong delegated quote","--backend","internal","--delegated-full","--expect-revision",str(rev)),2)
        self.approve("render",receipt,"--backend","internal","--delegated-full")
        r=self.run_obj();self.assertTrue(r.gate_approved(r.steps["09-render-qa"]));self.assertIn("Full Access on render:",r.status())
        self.assertEqual(self.claim("09-render-qa","Muse/Subhajit"),0,self.error)
        W.jdump(timestamps,{"words":[{"word":"bad","start":0.7,"end":0.8},{"word":"order","start":0.1,"end":0.9}]})
        add("timestamps",timestamps,"https://example.invalid/fixture-timestamps","Muse/Subhajit")
        verify("timestamps",timestamps,"Muse/Subhajit",2);self.assertIn("ordered",self.error)
        W.jdump(timestamps,{"words":[{"word":"test","start":0.1,"end":0.9}]})
        verify("timestamps",timestamps,"Muse/Subhajit")
        add("final_video",mp4,"https://example.invalid/fixture-video","Muse/Subhajit");verify("final_video",mp4,"Muse/Subhajit")
        self.assertEqual(self.complete("## Handoff\n- Gap: synthetic fixture only","09-render-qa","Muse/Subhajit"),0,self.error)
        self.finish("10-package","ChatGPT","## Handoff\n- Promise: clearly tested")
        claim("11-quality-check","Claude")
        self.assertEqual(self.complete("Verdict: FAIL\n## Handoff\n- Gap: fixture","11-quality-check","Claude"),2)
        qc_branch=self.scratch/"qc-branch";shutil.copytree(self.root,qc_branch,ignore=shutil.ignore_patterns(".git"))
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(W.main(["--root",str(qc_branch),"block","--run","fixture","--step","11-quality-check","--agent","Claude","--reason","Fixture QA issue"]),0)
        qc=W.Run(qc_branch,"fixture").load()
        self.assertEqual(qc.st("09-render-qa")["state"],"pending")
        self.assertNotIn("render_backend",qc.state)
        self.assertEqual(qc.state["approvals"]["render"],"pending")
        self.assertEqual({a["type"] for a in qc.arts["artifacts"]},{"thumbnail","narration"})
        self.assertEqual(self.complete("Verdict: PASS\nStyle review: PASS\nStyle evidence: synthetic decoded fixture only\n## Handoff\n- Gap: fixture, no actual production","11-quality-check","Claude"),0,self.error)
        self.assign("12-upload","Muse/Subhajit")
        self.assertEqual(self.claim("12-upload","Muse/Subhajit"),2)
        self.assertEqual(self.cmd("approve","--gate","final","--owner-authorized","--quote","yes","--expect-revision",str(self.run_obj().state["revision"])),2)
        self.approve("final","upload now")
        r=self.run_obj();self.assertTrue(r.ready("final_video"));self.assertTrue(r.gate_approved(r.steps["12-upload"]))
        self.assertEqual(W.validate(self.root)[0],[])
        reject_branch=self.scratch/"reject-branch";shutil.copytree(self.root,reject_branch,ignore=shutil.ignore_patterns(".git"))
        with contextlib.redirect_stdout(io.StringIO()),contextlib.redirect_stderr(io.StringIO()):
            cmd=["--root",str(reject_branch),"reject","--run","fixture","--reason","Re-render fixture","--expect-revision",str(r.state["revision"])]
            self.assertEqual(W.main(cmd),2)
            self.assertEqual(W.main(cmd+["--owner-authorized"]),0)
        rejected=W.Run(reject_branch,"fixture").load()
        for sid in ("09-render-qa","10-package","11-quality-check","12-upload"):self.assertEqual(rejected.st(sid)["state"],"pending")
        for sid in ("01-reference","02-research","03-hooks","04-script","05-critic","06-art","07-voice","08-motion"):self.assertEqual(rejected.st(sid),r.st(sid))
        self.assertEqual(rejected.state["approvals"]["render"],"pending");self.assertEqual(rejected.state["approvals"]["final"],"pending")
        self.assertEqual({a["type"] for a in rejected.arts["artifacts"]},{"thumbnail","narration"})
        self.assertTrue((rejected.dir/"09-render-qa.md").is_file())
        report_path=r.dir/"10-package.md";old=report_path.read_bytes();report_path.write_text("Changed title\n## Handoff\n")
        self.assertEqual(self.claim("12-upload","Muse/Subhajit"),2);self.assertIn("approval",self.error)
        report_path.write_bytes(old)
        rev=str(self.run_obj().state["revision"])
        self.assertEqual(self.cmd("finish","--owner-authorized","--expect-revision",rev),2)
        self.assertEqual(self.claim("12-upload","Muse/Subhajit"),0,self.error)
        self.assertEqual(self.complete("## Handoff\n- Gap: simulated upload test only","12-upload","Muse/Subhajit"),0,self.error)
        rev=str(self.run_obj().state["revision"])
        self.assertEqual(self.cmd("finish","--expect-revision",rev),2)
        self.assertEqual(self.cmd("finish","--owner-authorized","--expect-revision",rev),0,self.error)
        self.assertFalse((self.root/"runs/fixture").exists())

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"ffmpeg/ffprobe required")
    def test_measured_final_quality_and_invalid_dimensions(self):
        valid=self.root/"valid.mp4";bad=self.root/"bad.mp4"
        for file,size in ((valid,"1080x1920"),(bad,"320x240")):
            subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=black:s="+size+":r=30:d=1",
               "-f","lavfi","-i","sine=frequency=600:duration=1","-af","volume=3","-c:v","libx264","-preset","ultrafast","-threads","1","-c:a","aac","-shortest",str(file)],check=True,capture_output=True)
        qa=W.final_video_quality(valid,"short",1)
        self.assertEqual((qa["width"],qa["height"],qa["fps"]),(1080,1920,30))
        self.assertTrue(math.isfinite(qa["lufs"]))
        with self.assertRaisesRegex(W.Err,"wrong export dimensions"):W.final_video_quality(bad,"short",1)
        self.assertTrue(W.qc_pass("Verdict: PASS\n## Handoff\n"))
        self.assertFalse(W.qc_pass("Verdict: FAIL\n## Handoff\n"))


class ConfigurationTests(unittest.TestCase):
    def test_render_card_order(self):
        from scripts import cards
        wf=W.definition(ROOT)
        for fmt in ("short","video"):
            step=next(x for x in cards.lane(wf,fmt) if x["id"]=="09-render-qa")
            self.assertLess(step["done"].index("Ask the owner"),step["done"].index("then present references/render-status-card.html"))
            self.assertEqual(step["gate"],"render")
        self.assertIn("ONLY AFTER that, present",cards.card(wf,"muse"))
        card=(ROOT/"references/render-status-card.html").read_text()
        self.assertIn('data-render-backend=""',card)
        self.assertIn("if(!Object.prototype.hasOwnProperty.call(labels,backend))",card)
        self.assertIn("Google Colab",card)
    def test_agent_cards_current(self):
        from scripts import cards
        for n in cards.AGENTS:self.assertEqual((ROOT/"agents"/f"{n}.md").read_text(),cards.card(W.definition(ROOT),n),n)
    def test_repo_valid(self):
        self.assertEqual(W.validate(ROOT)[0],[])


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
        for name in ("draft-current-short","draft-short","draft-v6-clip"):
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
