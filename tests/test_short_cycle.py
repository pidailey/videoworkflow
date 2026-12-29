"""Synthetic local contract tests; no real media, accounts or provider calls."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import workflow as W, short_contract as SC
import test_intake as fixture
from test_short_contract import make_draft, signal, synthetic_review, write_json

ROOT=Path(__file__).resolve().parents[1]

class ShortCycleTests(unittest.TestCase):
    git=fixture.IntakeTests.git
    def commit(self):
        self.git("add",".");self.git("commit","--allow-empty","-m","synthetic reviewed state")
        return self.git("rev-parse","HEAD").decode().strip()
    cmd=fixture.IntakeTests.cmd
    assign=fixture.IntakeTests.assign
    claim=fixture.IntakeTests.claim
    run_obj=fixture.IntakeTests.run_obj
    init=fixture.IntakeTests.init
    complete=fixture.IntakeTests.complete
    topic=fixture.IntakeTests.topic
    published=fixture.IntakeTests.published

    def setUp(self):
        fixture.IntakeTests.setUp(self)
        self.draft=self.scratch/"draft"
        self.script,self.sheet=make_draft(self.draft)

    def rev(self): return str(self.run_obj().state["revision"])
    def ok(self,action,*args,**kw):
        self.assertEqual(self.cmd(action,*args,"--expect-revision",self.rev(),**kw),0,self.error)
    def approve(self,gate,*args,quote=fixture.QUOTE):
        self.ok("approve","--gate",gate,"--owner-authorized","--quote",quote,*args)
    def begin(self):
        self.assertEqual(self.init("short","--topic",fixture.TOPIC,"--direction","default"),0,self.error)
        r=self.run_obj()
        self.assertEqual(r.state["version"],7)
        self.assertEqual(list(r.steps),list(W.SHORT_ROLES))
        self.assertTrue(all(x is None for x in r.state["manual_assignments"].values()))
        self.assertEqual([x["required_agent"] for x in r.inspect()["steps"]],list(W.SHORT_ROLES.values()))
        self.assertEqual(self.claim("01-reference","ChatGPT"),2)
        self.assign("01-reference","ChatGPT")
        self.assertEqual(self.claim("01-reference","ChatGPT"),0,self.error)
        self.report.write_text(f"# Synthetic intake\n## Handoff\n- Topic: {fixture.TOPIC}\n- Look: original default")
        self.ok("short-reference","--agent","ChatGPT","--report",str(self.report))
        self.assertEqual(self.cmd("complete","--step","01-reference","--agent","ChatGPT","--expect-revision",self.rev()),2)
        self.approve("topic")
        self.assertEqual(self.cmd("approve","--gate","storyline","--owner-authorized","--quote",fixture.QUOTE,"--expect-revision",self.rev()),2)
        self.approve("storyline","--draft-dir",str(self.draft))
        self.ok("complete","--step","01-reference","--agent","ChatGPT")
        self.assertEqual(self.run_obj().st("01-reference")["state"],"done")

    def test_manual_short_chatgpt_connector_claim_and_complete(self):
        """The real Short 01 state machine with a fake connector + test-only remote."""
        import base64, hmac, os, contextlib, io
        from pidailey.live import Composio, Git, Session
        from test_intake_style import STAMP
        self.assertEqual(self.init("short", "--topic", fixture.TOPIC, "--direction", "default"), 0, self.error)
        for sid, agent in (("01-reference", "ChatGPT"), ("02-voiceover", "Gemini")):
            head = self.commit(); revision = int(self.rev())
            quote = W.manual_policy.manual_confirmation(sid, agent, revision)
            flags = ["--mode", "manual_external", "--step", sid, "--agent", agent, "--expect-head", head, "--expect-revision", str(revision), "--owner-authorized", "--quote", quote]
            self.assertEqual(self.cmd("assignment-intent", *flags), 0, self.error)
            claims = {**json.loads(self.output), "aud": W.manual_policy.MANUAL_AUDIENCE, "account_id": "synthetic-short-connector", "selection_revision": revision + 1, "iat": STAMP, "exp": STAMP + 200}
            secret = "cd" * 32
            payload = base64.urlsafe_b64encode(json.dumps(claims, separators=(",", ":")).encode()).rstrip(b"=")
            sig = base64.urlsafe_b64encode(hmac.digest(bytes.fromhex(secret), payload, "sha256")).rstrip(b"=")
            self.receipt.write_bytes(payload + b"." + sig)
            with patch.dict(os.environ, {"MANUAL_HANDOFF_AUTH_SECRET": secret, "ORCHESTRATION_ACCOUNT_ID": "synthetic-short-connector"}), patch("time.time", return_value=STAMP):
                self.assertEqual(self.cmd("assign", *flags, "--receipt-file", str(self.receipt)), 0, self.error)
        remote = self.scratch / "connector-test.git"
        self.git("init", "--bare", str(remote)); self.git("remote", "add", "origin", str(remote)); self.commit(); self.git("push", "origin", "main")
        git = Git(self.root); writes = []

        def batch(items):
            result = []
            for slug, args in items:
                if slug == "GITHUB_GET_A_BRANCH":
                    result.append({"commit": {"sha": git.refresh()}})
                elif slug == "GITHUB_GET_A_TREE":
                    result.append({"truncated": False, "tree": [dict(type="blob", mode="100644", path=p, sha=oid) for p, oid in git.tree(args["tree_sha"], "fixture").items()]})
                elif slug == "GITHUB_GET_REPOSITORY_CONTENT":
                    ref, p = args["ref"], args["path"]
                    oid = git.tree(ref, "fixture")[p]
                    result.append(dict(path=p, encoding="base64", sha=oid, content=base64.b64encode(git.read(ref, {p: oid})[p])))
                elif slug == "GITHUB_GET_A_REPOSITORY":
                    result.append(dict(id=1510420184, full_name="pidailey/workflow", owner=dict(id=316597086, login="pidailey")))
                elif slug == "GITHUB_RUN_GRAPH_QL_QUERY":
                    inp = args["variables"]["input"]
                    head = inp["expectedHeadOid"]
                    files = {a["path"]: base64.b64decode(a["contents"]) for a in inp["fileChanges"]["additions"]}
                    writes.append(set(files))
                    oid = git.publish(head, files, inp["message"]["headline"])
                    result.append({"data": {"createCommitOnBranch": {"commit": {"oid": oid, "parents": {"nodes": [{"oid": head}]}}}}})
                else:
                    self.fail("unexpected connector tool: " + slug)
            return result

        session = Session(Composio(batch, repo=self.root, repository="pidailey/workflow"), self.scratch / "cache")
        fresh = session.prepare("fixture", "01-reference", "ChatGPT")
        claimed = session.transact("fixture", "01-reference", "ChatGPT", fresh["revision"], fresh["head"])
        # A completed chat alone cannot advance the claimed stage, before
        # the actual report and exact owner approvals are recorded.
        self.report.write_text(f"# Synthetic intake\n## Handoff\n- Topic: {fixture.TOPIC}\n- Look: original default")
        fresh = session.prepare("fixture", "01-reference", "ChatGPT")
        with self.assertRaises(ValueError), contextlib.redirect_stderr(io.StringIO()):
            session.transact("fixture", "01-reference", "ChatGPT", fresh["revision"], fresh["head"], report=self.report)
        self.assertEqual(writes, [{"runs/fixture/state.json"}])
        # Only the isolated synthetic owner fixture supplies the required
        # intermediate controller checkpoints; no mock approval in connector.
        self.git("reset", "--hard", claimed["commit"])
        self.ok("short-reference", "--agent", "ChatGPT", "--report", str(self.report))
        self.approve("topic"); self.approve("storyline", "--draft-dir", str(self.draft)); self.commit(); self.git("push", "origin", "main")
        fresh = session.prepare("fixture", "01-reference", "ChatGPT")
        done = session.transact("fixture", "01-reference", "ChatGPT", fresh["revision"], fresh["head"], report=self.report)
        self.assertTrue(done["handoff_verified"])
        self.assertIn("Gemini", done["handoff"])
        self.assertEqual(writes, [{"runs/fixture/state.json"}, {"runs/fixture/state.json", "runs/fixture/01-reference.md"}])
        with session.snapshot("fixture") as run:
            self.assertEqual(run.st("01-reference")["state"], "done")
            self.assertEqual(run.st("01-reference")["report_sha256"], W.file_sha256(self.report))
            self.assertEqual(run.st("02-voiceover")["state"], "pending")
            self.assertEqual(run.steps["02-voiceover"]["agent"], "Gemini")
            self.assertNotIn(self.script, json.dumps(run.state))
            self.assertFalse((run.dir / "script.md").exists())

    def test_retired_state_is_not_migrated_or_loaded(self):
        p=self.root/"runs/fixture/state.json";p.parent.mkdir(parents=True);p.write_text('{"version":6,"format":"short"}')
        before=p.read_bytes()
        with self.assertRaisesRegex(W.Err,"retired"):self.run_obj()
        self.assertEqual(p.read_bytes(),before)

    def test_fixed_assignment_and_draft_private(self):
        self.begin()
        r=self.run_obj();head=self.commit()
        self.assertEqual(self.cmd("assignment-intent","--step","02-voiceover","--agent","ChatGPT","--owner-authorized","--quote",fixture.QUOTE,"--expect-head",head,"--expect-revision",self.rev()),2)
        self.assertIn("verified role",self.error)
        self.assign("02-voiceover","Gemini")
        plan=W.context_files(self.run_obj(),"02-voiceover")
        self.assertEqual(plan["inputs"],{})
        self.assertEqual(set(plan["private_handoff_files"]),set(SC.DRAFT_FILES))
        self.assertEqual(self.claim("02-voiceover","Gemini"),0,self.error)
        self.assertNotIn(self.script, (r.dir/"state.json").read_text())
        self.assertFalse((r.dir/"script.md").exists())
        self.assertEqual(self.cmd("artifact","add","--agent","Gemini","--id","n","--type","narration","--file","n.wav","--location","https://drive.google.com/file/d/fake/view?key=secret","--expect-revision",self.rev()),2)

    def test_reference_unavailable_never_advances(self):
        link="https://www.youtube.com/watch?v=abcdefghijk"
        self.assertEqual(self.init("short","--reference",link),0,self.error)
        self.assign("01-reference","ChatGPT")
        self.assertEqual(self.claim("01-reference","ChatGPT"),0,self.error)
        self.assertEqual(self.topic(),2)
        ids=W.jload(self.root/"codevideo/presets/index.json")["defaults"]
        self.report.write_text(f"# Synthetic reference {link}\n## Handoff\n- Look: synthetic test only\n- Rights: fixture, no real reuse\n- Codevideo {self.head} {ids['motion']} {ids['style']}\n")
        e=self.scratch/"analysis.json"
        write_json(e,{"source_url":link,"source_access":"unavailable","actual_media_processed":False,"findings":[]})
        self.assertEqual(self.cmd("short-reference","--agent","ChatGPT","--report",str(self.report),"--analysis-evidence",str(e),"--expect-revision",self.rev(),verifier=self.published),2)
        self.assertIsNone(self.run_obj().state["short_review"].get("reference"))
        write_json(e,{"source_url":link,"source_access":"verified","actual_media_processed":True,"findings":[{"area":"visual","label":"OBSERVED","finding":"Synthetic fixture","basis":"Test only; no actual reference."}]})
        self.ok("short-reference","--agent","ChatGPT","--report",str(self.report),"--analysis-evidence",str(e),verifier=self.published)
        self.assertEqual(self.topic(),0,self.error)
        self.approve("topic")
        self.approve("storyline","--draft-dir",str(self.draft))
        self.ok("complete","--step","01-reference","--agent","ChatGPT")
        self.assertEqual(self.run_obj().st("01-reference")["state"],"done")

    def media(self):
        self.wav=self.scratch/"n.wav";signal(self.wav)
        units=SC.speech_units(self.script);delta=31.6/len(units)
        words=[{"word":x,"start":round(.15+i*delta,6),"end":round(.15+(i+1)*delta-.08,6)} for i,x in enumerate(units)]
        self.producer=synthetic_review(self.wav,self.sheet["beats"])
        a=SC.build_alignment(self.draft,self.wav,words,method="Synthetic controller test ASR fixture",listening_review=self.producer)
        self.alignment=self.scratch/"alignment.json";write_json(self.alignment,a)
        self.independent=self.scratch/"independent.json"
        alternate=dict(self.producer);alternate["notes"]="Different synthetic independent schema fixture, not actual listening."
        alternate["beat_reviews"]=[dict(b,notes="Independent schema fixture; no real voice.") for b in alternate["beat_reviews"]]
        write_json(self.independent,alternate)

    def add(self,kind,agent,filename):
        self.ok("artifact","add","--agent",agent,"--id",kind,"--type",kind,"--file",filename,"--location",f"https://drive.google.com/file/d/fake-{kind}/view")
    def verify(self,kind,agent,file,extra=()):
        self.ok("artifact","verify","--agent",agent,"--id",kind,"--path",str(file),*extra)
    def proof(self,*,audio=False):
        v=("--draft-dir",str(self.draft),"--alignment-path",str(self.alignment))
        return v+(("--audio-path",str(self.wav)) if audio else ())
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"local synthetic media tools absent")
    def test_four_locks_actual_private_proofs_and_no_repeat_upload(self):
        self.begin();self.media()
        self.assign("02-voiceover","Gemini")
        self.assertEqual(self.claim("02-voiceover","Gemini"),0,self.error)
        self.add("narration","Gemini","n.wav")
        self.assertEqual(self.cmd("artifact","verify","--agent","Gemini","--id","narration","--path",str(self.wav),"--expect-revision",self.rev()),2)
        path=self.draft/"script.md";original=path.read_bytes();path.write_bytes(original+b" Unapproved words.")
        self.assertEqual(self.cmd("artifact","verify","--agent","Gemini","--id","narration","--path",str(self.wav),*self.proof(),"--expect-revision",self.rev()),2)
        path.write_bytes(original)
        self.verify("narration","Gemini",self.wav,self.proof())
        self.report.write_text("## Handoff\n- Voice: synthetic test audio only")
        self.ok("complete","--step","02-voiceover","--agent","Gemini","--report",str(self.report))
        r=self.run_obj()
        self.assertTrue(r.short_media_current("narration"))
        self.assertTrue(r.arts["artifacts"][0]["location"].startswith("private:sha256:"))
        self.assertNotIn("fake-narration",json.dumps(r.arts))
        self.assign("03-production","ChatGPT")
        self.assertEqual(self.claim("03-production","ChatGPT"),2)
        prior=self.rev()
        with self.assertRaises(SystemExit) as rejected:
            self.approve("render","--backend","colab")
        self.assertEqual(rejected.exception.code,2)
        self.assertEqual(self.rev(),prior)
        self.assertFalse(self.run_obj().gate_approved({"gate":"render"}))
        self.approve("render","--backend","internal")
        reviewed=self.run_obj()
        self.assertEqual(reviewed.state["render_backend"],"internal")
        self.assertTrue(reviewed.gate_approved({"gate":"render"}))
        # An earlier valid Internal Hardware receipt cannot authorize a later
        # obsolete or inconsistent render receipt, even with the same scope.
        reviewed.state["approval_log"].append({**reviewed.state["approval_log"][-1],"backend":"colab"})
        self.assertFalse(reviewed.gate_approved({"gate":"render"}))
        self.assertEqual(self.claim("03-production","ChatGPT"),0,self.error)
        self.assertEqual(self.cmd("artifact","add","--agent","ChatGPT","--id","thumbnail","--type","thumbnail","--file","t.svg","--location","https://drive.google.com/file/d/fake/view","--expect-revision",self.rev()),2)
        self.ok("short-voice-review","--agent","ChatGPT","--review",str(self.independent),*self.proof(audio=True))
        self.assertTrue(self.run_obj().short_voice_current())
        thumb=self.scratch/"t.svg";thumb.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"/>')
        self.add("thumbnail","ChatGPT",thumb.name);self.verify("thumbnail","ChatGPT",thumb)
        self.add("timestamps","ChatGPT",self.alignment.name);self.verify("timestamps","ChatGPT",self.alignment,self.proof(audio=True))
        video=self.scratch/"synthetic.mp4"
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","color=c=black:s=1080x1920:r=24","-i",str(self.wav),"-t","32","-c:v","libx264","-preset","ultrafast","-threads","1","-af","volume=1.5","-c:a","aac","-y",str(video)],check=True,timeout=60)
        self.add("final_video","ChatGPT",video.name);self.verify("final_video","ChatGPT",video,self.proof(audio=True))
        r=self.run_obj();(r.dir/"03-production.md").write_text("## Handoff\n- QA: synthetic schema only")
        self.assertEqual(self.cmd("complete","--step","03-production","--agent","ChatGPT","--expect-revision",self.rev()),2)
        qa=self.scratch/"qa.md";qa.write_text("Verdict: PASS\nStyle review: PASS\nAudio review: PASS\nCaption sync: PASS\nIndependent reviewer: Owner\nFinal video SHA256: "+W.file_sha256(video)+"\nStyle evidence: Synthetic fixture only; no actual production or review.\n")
        self.ok("short-qa","--reviewer","Owner","--report",str(qa),"--owner-authorized","--quote","Synthetic QA authorization")
        self.assertTrue(self.run_obj().short_qa_current())
        self.ok("complete","--step","03-production","--agent","ChatGPT")
        self.assign("04-upload","Claude")
        self.assertEqual(self.claim("04-upload","Claude"),2)
        report=self.run_obj().dir/"03-production.md";original=report.read_bytes();report.write_bytes(original+b"changed")
        self.assertEqual(self.cmd("approve","--gate","final","--owner-authorized","--quote","upload now, private","--expect-revision",self.rev()),2)
        report.write_bytes(original)
        self.approve("final",quote="upload now, private")
        self.assertEqual(self.claim("04-upload","Claude"),0,self.error)
        self.assertEqual(self.cmd("release","--step","04-upload","--owner-authorized","--force","--expect-revision",self.rev()),2)
        self.assertEqual(self.cmd("recover","--step","03-production","--owner-authorized","--quote","retry","--reason","fixture","--expect-revision",self.rev()),2)
        self.ok("block","--step","04-upload","--agent","Claude","--reason","Synthetic uncertain upload; reconcile only")
        self.assertEqual(self.claim("04-upload","Claude"),2)
        receipt=self.scratch/"private-receipt.json"
        def publication_receipt(at):
            write_json(receipt,{"connector_readback":"verified","video_id":"aBcDEfGHijK","media_sha256":W.file_sha256(video),"visibility":"private","published_at":at})
            self.report.write_text("## Handoff\n- Result: synthetic private publication receipt only\nVisibility: private\nPublished at: "+at+"\nConnector receipt SHA256: "+W.file_sha256(receipt)+"\nConnector readback: VERIFIED\n")
        claim_at=W.dt.datetime.fromisoformat(self.run_obj().st("04-upload")["claimed_at"].replace("Z","+00:00"))
        publication_receipt((claim_at-W.dt.timedelta(seconds=1)).isoformat())
        before=self.rev()
        self.assertEqual(self.cmd("complete","--step","04-upload","--agent","Claude","--report",str(self.report),"--publication-evidence",str(receipt),"--expect-revision",before),2)
        self.assertIn("predates the current authorized upload claim",self.error)
        self.assertEqual(self.rev(),before)
        self.assertEqual(self.run_obj().st("04-upload")["state"],"blocked")
        publication_receipt(W.now().isoformat())
        self.assertEqual(self.cmd("complete","--step","04-upload","--agent","Claude","--report",str(self.report),"--expect-revision",self.rev()),2)
        self.ok("complete","--step","04-upload","--agent","Claude","--report",str(self.report),"--publication-evidence",str(receipt))
        self.assertEqual(self.run_obj().st("04-upload")["state"],"done")
        self.assertNotIn("aBcDEfGHijK",(self.run_obj().dir/"04-upload.md").read_text())
        self.assertEqual(W.validate(self.root),([],[]))

    def test_scheduled_receipt_creation_time_bound_to_claim(self):
        from types import SimpleNamespace
        claim=W.now()-W.dt.timedelta(seconds=10)
        target=(W.now()+W.dt.timedelta(days=1)).isoformat()
        video_digest="a"*64
        run=SimpleNamespace(root=self.root,state={"publication":{"mode":"schedule","at":target}},
            arts={"artifacts":[{"type":"final_video","verified":True,"sha256":video_digest}]},
            upload_step=lambda:{"id":"04-upload"},st=lambda sid:{"claimed_at":claim.isoformat()})
        receipt=self.scratch/"private-scheduled-receipt.json"
        def verify(created):
            details={"connector_readback":"verified","video_id":"aBcDEfGHijK","media_sha256":video_digest,
                "visibility":"private","scheduled_at":target}
            if created is not None: details["scheduled_created_at"]=created
            write_json(receipt,details)
            body="## Handoff\n- Synthetic scheduled receipt only\nVisibility: private\nScheduled at: "+target+"\nConnector receipt SHA256: "+W.file_sha256(receipt)+"\nConnector readback: VERIFIED\n"
            W.check_short_upload_report(run,body,receipt)
        with self.assertRaisesRegex(W.Err,"predates the current authorized upload claim"):
            verify((claim-W.dt.timedelta(seconds=1)).isoformat())
        with self.assertRaisesRegex(W.Err,"schedule creation time"):
            verify(None)
        with self.assertRaisesRegex(W.Err,"schedule creation time"):
            verify((W.now()+W.dt.timedelta(minutes=6)).isoformat())
        verify(claim.isoformat())
        verify(W.now().isoformat())

if __name__=="__main__": unittest.main()
