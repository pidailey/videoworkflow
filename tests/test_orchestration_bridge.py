"""Synthetic bridge regressions; no external provider or repository writes."""
import base64
import contextlib
import hmac
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from orchestrator.bridge import BridgeError, TrustedSelectionVerifier, public_reference_intake, snapshot_from_run, snapshot_from_session
from scripts import workflow as wf


ROOT = Path(__file__).resolve().parents[1]
HEAD = "a" * 40
PUBLIC_URL = "https://www.youtube.com/watch?v=abcdefghijk"


class BridgeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "workflow.json").write_bytes((ROOT / "workflow.json").read_bytes())

    def initialize(self, name, fmt="video", reference=True):
        import shutil
        if fmt!="clip" and not reference:
            for folder in ("presets","styles/learned","motion/learned"):
                shutil.copytree(ROOT/"codevideo"/folder,self.root/"codevideo"/folder,dirs_exist_ok=True)
        args=["--root",str(self.root),"init","--run",name,"--format",fmt,
              "--brief","SYNTHETIC_PRIVATE_BRIEF","--owner-authorized","--quote","Synthetic owner"]
        if fmt=="clip":
            args+=["--reference",PUBLIC_URL,"--topic","SYNTHETIC_PRIVATE_TOPIC"]
        elif reference:
            args+=["--reference",PUBLIC_URL]
        else:
            args+=["--topic","SYNTHETIC_PRIVATE_TOPIC","--direction","default"]
        with contextlib.redirect_stdout(__import__("io").StringIO()):
            self.assertEqual(wf.main(args),0)
        return wf.Run(self.root,name).load()

    def test_reference_first_unassigned(self):
        for name,fmt,reference,first,second in (
            ("short","short",True,"01-reference","02-voiceover"),
            ("topic","video",False,"01-research","02-storyboard"),
            ("reference","video",True,"01-reference","02-voiceover"),
            ("clip","clip",True,"01-autoclip","02-upload"),
        ):
            with self.subTest(name=name):
                run=self.initialize(name,fmt,reference);run.head=HEAD;run.tree={}
                snap=snapshot_from_run(run,expected_head=HEAD,expected_revision=1)
                rows=snap["steps"]
                self.assertEqual(rows[0]["step_id"],first)
                self.assertEqual(rows[1]["deps"],[first]);self.assertEqual(rows[1]["step_id"],second)
                self.assertFalse(any(r["ready"] or r["agent"] is not None or r["canonical_agent"] is not None for r in rows))
        self.assertEqual(public_reference_intake(PUBLIC_URL)["step_id"],"01-reference")

    def make(self, fmt="video", reference=True):
        import time
        # The exact real controller creates every graph in a disposable
        # directory; synthetic records test shape and verification only.
        run=self.initialize("synthetic-run",fmt,reference)
        run.head=HEAD
        run.tree={"AGENTS.md":"b"*40,"scripts/workflow.py":"c"*40}
        roster=wf.manual_policy.fixed_roles(run.state)
        stamp="2026-01-01T00:00:00+00:00"
        iat=int(time.time())
        quote="SYNTHETIC_PRIVATE_ASSIGNMENT_QUOTE"
        for sid in run.steps:
            agent=roster[sid]
            record={"agent":agent,"source_head":HEAD,"source_revision":1,"selection_revision":1,
                    "input_digest":"c"*64,"capability_digest":"d"*64,"receipt_sha256":"e"*64,
                    "owner_quote_sha256":wf.manual_policy.hash_text(quote),"iat":iat,"exp":iat+300,"at":stamp}
            run.state["manual_assignments"][sid]=record
            run.state.setdefault("assignment_log",[]).append({"step":sid,"policy":"manual-v5","to":agent,"source_revision":1,"receipt_sha256":record["receipt_sha256"],"at":stamp,"quote":quote})
        run.use(fmt)
        self.save(run)
        return run

    def save(self, run):
        wf.jdump(run.dir / "artifacts.json", run.arts)
        run.save("synthetic-fixture")

    def done(self, run, sid):
        report=run.dir/run.steps[sid]["report"]
        report.write_text("Synthetic evidence for "+sid+"\n## Handoff\n")
        run.state["steps"][sid]={"state":"done", "agent":run.steps[sid]["agent"],
                                 "report_sha256":wf.file_sha256(report)}
        return report

    def approve(self, run, gate):
        rev=run.state["revision"]
        run.state["approvals"][gate]="approved"
        run.state.setdefault("approval_log", []).append({"gate":gate, "quote":"SYNTHETIC_APPROVAL_QUOTE",
            "at":"2026-01-01T00:00:00+00:00", "revision":rev,
            "scope_sha256":run.approval_scope(gate)})

    def project(self, run):
        return snapshot_from_run(run,expected_head=run.head,expected_revision=run.state["revision"],observed_at=1000)

    def step(self, snapshot, sid):
        return next(x for x in snapshot["steps"] if x["step_id"]==sid)

    def test_reference_intake_validation_and_canonicalization(self):
        self.assertEqual(public_reference_intake("https://youtu.be/abcdefghijk?si=drop"),
                         {"reference":PUBLIC_URL,"step_id":"01-reference","agent":None,"intake_only":True})
        for url in ("https://evil.invalid/watch?v=abcdefghijk","http://youtube.com/watch?v=abcdefghijk",
                    "https://x:secret@youtube.com/watch?v=abcdefghijk", "https://youtube.com/watch?v=x","",None):
            with self.subTest(url=url), self.assertRaises(BridgeError):
                public_reference_intake(url)

    def test_reference_first_never_fake_availability_or_leak_reference(self):
        run=self.make()
        before=run.dir.joinpath("state.json").read_bytes()
        out=self.project(run)
        ref=self.step(out,"01-reference")
        research=self.step(out,"02-voiceover")
        self.assertIsNone(ref["agent"])
        self.assertEqual(ref["canonical_agent"],"ChatGPT")  # observation only
        self.assertTrue(ref["evidence_verified"])
        self.assertFalse(ref["ready"])
        self.assertTrue(all(x["agent"] is None and x["selection_revision"] is None and not x["selection_authorized"] and not x["ready"] for x in out["steps"]))
        self.assertFalse(research["ready"])
        self.assertIn("01-reference",research["deps"])
        self.assertEqual({x["availability"] for x in out["agents"]},{"unknown"})
        self.assertEqual(set(out),{"run_id","head","revision","state_digest","observed_at","agents","steps"})
        payload=json.dumps(out)
        for marker in (PUBLIC_URL, "SYNTHETIC_PRIVATE_TOPIC","SYNTHETIC_PRIVATE_BRIEF"):
            self.assertNotIn(marker,payload)
        self.assertEqual(before,run.dir.joinpath("state.json").read_bytes())

    def test_account_assignment_cannot_be_supplied_or_inferred(self):
        run = self.make()
        out = self.project(run)
        self.assertTrue(all(x["agent"] is None and x["selection_revision"] is None and x["selection_authorized"] is False for x in out["steps"]))
        with self.assertRaises(TypeError):
            snapshot_from_run(run, selected_agents={"01-reference":"ChatGPT"})

    def sign(self, run, sid, **overrides):
        row = self.step(self.project(run), sid)
        claims = {"aud":"pidailey-assignment-selection-v1","account_id":"synthetic-account-A",
                  "run_id":run.name,"assignment_id":sid,"agent_id":row["canonical_agent"],
                  "selection_revision":1,"source_head":run.head,"source_revision":run.state["revision"],
                  "input_digest":row["input_digest"],"iat":1000,"exp":1100}
        claims.update(overrides)
        encoded = base64.urlsafe_b64encode(json.dumps(claims,separators=(",",":")).encode()).rstrip(b"=")
        signature = base64.urlsafe_b64encode(hmac.digest(bytes.fromhex("12"*32),encoded,"sha256")).rstrip(b"=")
        return (encoded+b"."+signature).decode()

    def with_receipts(self, run, receipts, account="synthetic-account-A", secret="12"*32):
        verifier = TrustedSelectionVerifier(account_id=account,secret=secret)
        with patch("orchestrator.bridge.time.time",return_value=1000):
            return snapshot_from_run(run,expected_head=run.head,expected_revision=run.state["revision"],
                observed_at=1000,selection_receipts=receipts,selection_verifier=verifier)

    def test_valid_signed_selection_records_only_explicit_current_assignment_no_execution(self):
        run=self.make()
        before=run.dir.joinpath("state.json").read_bytes()
        token=self.sign(run,"01-reference")
        out=self.with_receipts(run,[token])
        ref=self.step(out,"01-reference")
        self.assertEqual(ref["agent"],"ChatGPT")
        self.assertTrue(ref["selection_authorized"])
        self.assertEqual(ref["selection_revision"],1)
        self.assertFalse(ref["ready"])
        self.assertFalse(self.step(out,"02-voiceover")["selection_authorized"])
        self.assertIsNone(self.step(out,"02-voiceover")["agent"])
        self.assertEqual(self.step(self.project(run),"01-reference")["input_digest"],ref["input_digest"])
        self.assertEqual(self.with_receipts(run,[token]),out)  # idempotent read-only observation
        # Current native fixed owner has no selectable historical alias.
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[self.sign(run,"01-reference",agent_id="Muse/Subhajit")])
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[self.sign(run,"01-reference",agent_id="Subhajit")])
        self.assertEqual(before,run.dir.joinpath("state.json").read_bytes())
        self.assertNotIn(token,json.dumps(out))
        self.assertNotIn("synthetic-account-A",json.dumps(out))
        self.assertEqual({x["availability"] for x in out["agents"]},{"unknown"})

    def test_receipt_never_bypasses_pending_graph_or_owner_gate(self):
        run=self.make()
        selected=self.step(self.with_receipts(run,[self.sign(run,"02-voiceover")]),"02-voiceover")
        self.assertTrue(selected["selection_authorized"])
        self.assertEqual(selected["agent"],"Gemini")
        self.assertEqual(selected["gate_state"],"pending")
        self.assertFalse(selected["ready"])

    def test_signed_receipt_tamper_wrong_scope_expiry_and_duplicates_denied(self):
        run=self.make()
        token=self.sign(run,"01-reference")
        bad_claims=(
            {"account_id":"synthetic-account-B"},{"aud":"other-audience"},{"run_id":"different-run"},
            {"assignment_id":"02-voiceover"},{"agent_id":"Claude"},{"source_head":"f"*40},
            {"source_revision":999},{"input_digest":"e"*64},{"selection_revision":True},
            {"selection_revision":0},{"iat":700,"exp":999},{"iat":1000,"exp":1301},
            {"iat":1100,"exp":1200},{"unexpected":"data"})
        for extra in bad_claims:
            with self.subTest(extra=extra),self.assertRaises(BridgeError):
                self.with_receipts(run,[self.sign(run,"01-reference",**extra)])
        for bad in (token[:-1]+("A" if token[-1]!="A" else "B"), token+"=", "not-a-token",
                    {"agent_id":"Muse"}, "x"*5000):
            with self.subTest(bad=type(bad)),self.assertRaises(BridgeError):
                self.with_receipts(run,[bad])
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[token],account="synthetic-account-B")
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[token],secret="34"*32)
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[token,token])
        with self.assertRaises(BridgeError):
            snapshot_from_run(run,selection_receipts=[token])

    def test_old_signed_receipt_replay_on_new_revision_or_head_is_denied(self):
        run=self.make()
        token=self.sign(run,"01-reference")
        run.head="f"*40
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[token])
        run.head=HEAD
        run.state["steps"][run.upload_step()["id"]]["note"]="changed synthetic revision"
        self.save(run)
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[token])
        new=self.sign(run,"01-reference")
        self.assertTrue(self.step(self.with_receipts(run,[new]),"01-reference")["selection_authorized"])
        self.assertFalse(self.step(self.with_receipts(run,[new]),"01-reference")["ready"])
        self.done(run,"01-reference")
        self.save(run)
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[self.sign(run,"01-reference")])

    def test_topic_only_requires_intake(self):
        run=self.make(reference=False);out=self.project(run)
        research=self.step(out,"01-research");storyboard=self.step(out,"02-storyboard")
        self.assertEqual(research["state"],"pending")
        self.assertEqual(research["canonical_agent"],"Gemini")
        self.assertTrue(research["evidence_verified"])
        self.assertFalse(research["ready"])
        self.assertFalse(storyboard["evidence_verified"]);self.assertFalse(storyboard["ready"])

    def complete_synthetic_research(self,run):
        report=self.done(run,"01-research")
        run.state["format_review"]["research"]={"report_sha256":wf.file_sha256(report),"analysis_sha256":"b"*64}
        self.approve(run,"topic");self.save(run)
        return report

    def test_gate_scope_report_sha_and_no_quote_leak(self):
        run=self.make(reference=False);report=self.complete_synthetic_research(run)
        out=self.project(run);storyboard=self.step(out,"02-storyboard")
        self.assertEqual(storyboard["gate_state"],"approved")
        self.assertTrue(storyboard["evidence_verified"]);self.assertFalse(storyboard["ready"])
        self.assertNotIn("SYNTHETIC_APPROVAL_QUOTE",json.dumps(out))
        report.write_text("Changed synthetic report without new owner review")
        stale=self.step(self.project(run),"02-storyboard")
        self.assertFalse(stale["ready"]);self.assertFalse(stale["evidence_verified"])
        self.assertEqual(stale["gate_state"],"blocked")
        self.assertNotEqual(storyboard["input_digest"],stale["input_digest"])

    def test_assignment_proof_required(self):
        run=self.make(reference=False)
        assigned=self.step(self.project(run),"05-render")
        self.assertIsNone(assigned["agent"])
        self.assertEqual(assigned["canonical_agent"],"ChatGPT")
        run.state["assignment_log"]=[e for e in run.state["assignment_log"] if e["step"]!="05-render"]
        self.save(run)
        with self.assertRaises(BridgeError):self.project(run)

    def test_wrong_recorded_producer_cannot_make_downstream_ready(self):
        run=self.make(reference=False);self.complete_synthetic_research(run)
        self.assertTrue(self.step(self.project(run),"02-storyboard")["evidence_verified"])
        run.state["steps"]["01-research"]["agent"]="Claude";self.save(run)
        projected=self.project(run)
        self.assertFalse(self.step(projected,"01-research")["evidence_verified"])
        self.assertFalse(self.step(projected,"02-storyboard")["ready"])
        self.assertFalse(self.step(projected,"02-storyboard")["evidence_verified"])

    def test_unrelated_revision_head_and_state_change_preserve_input_digest(self):
        run=self.make()
        first=self.project(run)
        run.state["steps"][run.upload_step()["id"]]["note"]="unrelated synthetic state note"
        self.save(run)
        run.head="d"*40
        later=self.project(run)
        self.assertNotEqual(first["state_digest"],later["state_digest"])
        self.assertNotEqual(first["revision"],later["revision"])
        self.assertEqual(self.step(first,"01-reference")["input_digest"],self.step(later,"01-reference")["input_digest"])
        run.tree["AGENTS.md"]="e"*40
        changed=self.project(run)
        self.assertNotEqual(self.step(later,"01-reference")["input_digest"],self.step(changed,"01-reference")["input_digest"])

    def test_local_artifact_receipt_drift_fails_closed(self):
        # Byte/hash regression only: a synthetic trusted snapshot, not a
        # generated clip, media QA assertion or publication.
        import hashlib
        run=self.make(fmt="clip")
        skill=self.root/"skills/clip/SKILL.md";skill.parent.mkdir(parents=True)
        raw=(ROOT/"skills/clip/SKILL.md").read_bytes();skill.write_bytes(raw)
        run.tree["skills/clip/SKILL.md"]=hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()
        src={"schema":1,"source_receipt_sha256":"a"*64,"source_sha256":"b"*64,
             "skill_sha256":hashlib.sha256(raw).hexdigest(),"source_duration_seconds":60,
             "source_start_seconds":0,"source_end_seconds":40,"rights_status":"attested",
             "source_url_sha256":wf.manual_policy.hash_text(PUBLIC_URL)}
        run.state["format_review"]["source"]=src
        self.done(run,"01-autoclip");self.approve(run,"topic")
        artifact=run.dir/"synthetic-final.bin";artifact.write_bytes(b"synthetic fixture bytes")
        digest=wf.file_sha256(artifact)
        run.arts["artifacts"]=[{"id":"test-final","type":"final_video","location":f"runs/{run.name}/synthetic-final.bin",
            "size":artifact.stat().st_size,"sha256":digest,"verified":True,"accessible":True,"qa":{"fixture":True},
            "format_contract":{"schema":1,**{k:src[k] for k in ("source_receipt_sha256","source_sha256","skill_sha256")},
                "video_sha256":digest,"width":1080,"height":1920,"actual_video_duration_seconds":35,
                "visual_playback_review":"attested","qa_sha256":"c"*64}}]
        qa=run.dir/wf.native_formats.qa_name(run);qa.write_text("Synthetic proof shape fixture")
        run.state["format_review"]["qa"]={"report_sha256":wf.file_sha256(qa),"private_review_sha256":"d"*64,
            "scope_sha256":run.approval_scope("qa"),"quote_sha256":"e"*64,
            "reviewer":"Owner","revision":run.state["revision"],"at":"2026-01-01T00:00:00Z"}
        self.save(run)
        out=self.project(run);upload=self.step(out,"02-upload")
        self.assertFalse(upload["ready"]);self.assertTrue(upload["evidence_verified"])
        self.assertTrue(self.step(out,"01-autoclip")["evidence_verified"])
        artifact.write_bytes(b"tampering")
        out=self.project(run);stale=self.step(out,"02-upload")
        self.assertFalse(stale["evidence_verified"]);self.assertFalse(stale["ready"])
        self.assertFalse(self.step(out,"01-autoclip")["evidence_verified"])
        self.assertNotEqual(upload["input_digest"],stale["input_digest"])

    def test_manual_external_receipt_never_enters_shadow_execution(self):
        run=self.make();sid="01-reference";record=run.state["manual_assignments"][sid]
        record.pop("capability_digest");record["mode"]=wf.manual_policy.MANUAL_EXTERNAL
        quote=wf.manual_policy.manual_confirmation(sid,record["agent"],record["source_revision"])
        record["owner_quote_sha256"]=wf.manual_policy.hash_text(quote)
        row=next(e for e in run.state["assignment_log"] if e["step"]==sid)
        row.update(policy=wf.manual_policy.MANUAL_LOG_POLICY,quote=quote)
        run.use(run.state["format"]);self.save(run)
        out=self.with_receipts(run,[self.sign(run,sid)])
        item=self.step(out,sid)
        self.assertEqual(item["canonical_agent"],"ChatGPT")
        self.assertIsNone(item["agent"]);self.assertIsNone(item["selection_revision"])
        self.assertFalse(item["ready"]);self.assertFalse(item["selection_authorized"])
        self.assertEqual(item["blocked_reason"],"manual_external_handoff")
        self.assertNotIn(quote,json.dumps(out))

    def test_retired_schema_rejected(self):
        run=self.make()
        run.state["version"]=6
        # Simulate a stale unsupported snapshot with a self-consistent
        # journal; do not call a current controller save on a retired graph.
        run.state["revision_log"][-1]["state_sha256"]=wf.digest(
            {k:v for k,v in run.state.items() if k!="revision_log"})
        wf.jdump(run.dir/"state.json",run.state)
        with self.assertRaisesRegex(BridgeError,"schema is unsupported"):self.project(run)
        with self.assertRaises(wf.Err):wf.Run(self.root,run.name).load()

    def test_revision_journal_mismatch_and_source_head_race(self):
        run=self.make()
        self.assertRaises(BridgeError,snapshot_from_run,run,expected_head="f"*40)
        self.assertRaises(BridgeError,snapshot_from_run,run,expected_revision=999)
        run.state["topic"]="changed outside revision"
        self.assertRaises(BridgeError,self.project,run)
        self.save(run)
        class Source:
            def current(self): return "f"*40
        class Session:
            source=Source()
            @contextlib.contextmanager
            def snapshot(self,name,all_reports=False):
                yield run
        with self.assertRaises(BridgeError):
            snapshot_from_session(Session(),run.name)

if __name__ == "__main__":
    unittest.main()
