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

    def test_reference_first_unassigned(self):
        (self.root/"workflow.json").write_bytes((ROOT/"workflow.json").read_bytes())
        with contextlib.redirect_stdout(__import__("io").StringIO()):
            self.assertEqual(wf.main(["--root",str(self.root),"init","--run","new-clip","--format","clip",
                                      "--topic","fixture","--owner-authorized","--quote","fixture"]),0)
        run=wf.Run(self.root,"new-clip").load()
        run.head=HEAD;run.tree={}
        snap=snapshot_from_run(run, expected_head=HEAD, expected_revision=1)
        self.assertEqual(public_reference_intake(PUBLIC_URL)["step_id"],"01-reference")
        # No provider-ready item before an explicit real assignment.
        rows=snap["steps"]
        self.assertEqual(rows[0]["step_id"],"01-reference")
        self.assertEqual(rows[1]["deps"],["01-reference"])
        self.assertFalse(any(r["ready"] for r in rows))

    def make(self, fmt="video", reference=True):
        import shutil, time
        # No production media, provider or real assignment. Native init creates
        # the authoritative graph; synthetic receipts exercise the bridge.
        if fmt!="clip" and not reference:
            for folder in ("presets","styles/learned","motion/learned"):
                src=ROOT/"codevideo"/folder; dst=self.root/"codevideo"/folder
                shutil.copytree(src,dst,dirs_exist_ok=True)
        args=["--root",str(self.root),"init","--run","synthetic-run","--format",fmt,
              "--brief","SYNTHETIC_PRIVATE_BRIEF","--owner-authorized","--quote","Synthetic owner"]
        if fmt!="clip" and reference:args += ["--reference",PUBLIC_URL]
        else:
            args += ["--topic","SYNTHETIC_PRIVATE_TOPIC"]
            if fmt!="clip":args += ["--direction","default"]
        with contextlib.redirect_stdout(__import__("io").StringIO()):
            self.assertEqual(wf.main(args),0)
        run=wf.Run(self.root,"synthetic-run").load()
        run.head=HEAD
        run.tree={"AGENTS.md":"b"*40,"scripts/workflow.py":"c"*40}
        roster={"01-reference":"Muse","02-research":"Gemini","03-hooks":"ChatGPT","04-script":"Gemini","05-critic":"Claude","06-art":"Claude","07-voice":"Gemini","08-motion":"Muse","09-render-qa":"Muse","10-package":"ChatGPT","11-quality-check":"Muse","12-upload":"Claude"}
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
        research=self.step(out,"02-research")
        self.assertIsNone(ref["agent"])
        self.assertEqual(ref["canonical_agent"],"Muse")  # observation only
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
            snapshot_from_run(run, selected_agents={"01-reference":"Muse"})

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

    def test_valid_signed_selection_enables_only_explicit_current_assignment(self):
        run=self.make()
        before=run.dir.joinpath("state.json").read_bytes()
        token=self.sign(run,"01-reference")
        out=self.with_receipts(run,[token])
        ref=self.step(out,"01-reference")
        self.assertEqual(ref["agent"],"Muse")
        self.assertTrue(ref["selection_authorized"])
        self.assertEqual(ref["selection_revision"],1)
        self.assertTrue(ref["ready"])
        self.assertFalse(self.step(out,"02-research")["selection_authorized"])
        self.assertIsNone(self.step(out,"02-research")["agent"])
        self.assertEqual(self.step(self.project(run),"01-reference")["input_digest"],ref["input_digest"])
        self.assertEqual(self.with_receipts(run,[token]),out)  # idempotent read-only observation
        legacy=self.sign(run,"01-reference",agent_id="Muse/Subhajit")
        self.assertEqual(self.with_receipts(run,[legacy]),out)
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[self.sign(run,"01-reference",agent_id="Subhajit")])
        self.assertEqual(before,run.dir.joinpath("state.json").read_bytes())
        self.assertNotIn(token,json.dumps(out))
        self.assertNotIn("synthetic-account-A",json.dumps(out))
        self.assertEqual({x["availability"] for x in out["agents"]},{"unknown"})

    def test_receipt_never_bypasses_pending_graph_or_owner_gate(self):
        run=self.make()
        selected=self.step(self.with_receipts(run,[self.sign(run,"03-hooks")]),"03-hooks")
        self.assertTrue(selected["selection_authorized"])
        self.assertEqual(selected["agent"],"ChatGPT")
        self.assertEqual(selected["gate_state"],"pending")
        self.assertFalse(selected["ready"])

    def test_signed_receipt_tamper_wrong_scope_expiry_and_duplicates_denied(self):
        run=self.make()
        token=self.sign(run,"01-reference")
        bad_claims=(
            {"account_id":"synthetic-account-B"},{"aud":"other-audience"},{"run_id":"different-run"},
            {"assignment_id":"02-research"},{"agent_id":"Claude"},{"source_head":"f"*40},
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
        run.state["steps"]["12-upload"]["note"]="changed synthetic revision"
        self.save(run)
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[token])
        new=self.sign(run,"01-reference")
        self.assertTrue(self.step(self.with_receipts(run,[new]),"01-reference")["ready"])
        self.done(run,"01-reference")
        self.save(run)
        with self.assertRaises(BridgeError):
            self.with_receipts(run,[self.sign(run,"01-reference")])

    def test_topic_only_requires_intake(self):
        run=self.make(reference=False)
        out=self.project(run)
        ref=self.step(out,"01-reference")
        self.assertEqual(ref["state"],"pending")
        self.assertFalse(ref["ready"])
        self.assertFalse(self.step(out,"02-research")["evidence_verified"])
        self.assertFalse(self.step(out,"02-research")["ready"])

    def test_gate_scope_report_sha_and_no_quote_leak(self):
        run=self.make(reference=False)
        self.done(run,"01-reference")
        report=self.done(run,"02-research")
        self.approve(run,"topic")
        self.save(run)
        out=self.project(run)
        hook=self.step(out,"03-hooks")
        self.assertEqual(hook["gate_state"],"approved")
        self.assertTrue(hook["evidence_verified"])
        self.assertFalse(hook["ready"])
        self.assertNotIn("SYNTHETIC_APPROVAL_QUOTE",json.dumps(out))
        report.write_text("Changed input without new review")
        stale=self.step(self.project(run),"03-hooks")
        self.assertFalse(stale["ready"])
        self.assertFalse(stale["evidence_verified"])
        self.assertEqual(stale["gate_state"],"blocked")
        self.assertNotEqual(hook["input_digest"],stale["input_digest"])

    def test_assignment_proof_required(self):
        run=self.make(reference=False)
        assigned=self.step(self.project(run),"06-art")
        self.assertIsNone(assigned["agent"])
        self.assertEqual(assigned["canonical_agent"],"Claude")
        run.state["assignment_log"]=[e for e in run.state["assignment_log"] if e["step"]!="06-art"]
        self.save(run)
        with self.assertRaises(BridgeError):self.project(run)

    def test_wrong_recorded_producer_cannot_make_downstream_ready(self):
        run=self.make(reference=False)
        self.done(run,"01-reference")
        self.done(run,"02-research")
        self.approve(run,"topic")
        self.save(run)
        self.assertTrue(self.step(self.project(run),"03-hooks")["evidence_verified"])
        run.state["steps"]["02-research"]["agent"]="Claude"
        self.save(run)
        projected=self.project(run)
        self.assertFalse(self.step(projected,"02-research")["evidence_verified"])
        self.assertFalse(self.step(projected,"03-hooks")["ready"])
        self.assertFalse(self.step(projected,"03-hooks")["evidence_verified"])

    def test_unrelated_revision_head_and_state_change_preserve_input_digest(self):
        run=self.make()
        first=self.project(run)
        run.state["steps"]["12-upload"]["note"]="unrelated synthetic state note"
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
        run=self.make(fmt="clip")
        self.done(run,"01-reference")
        self.done(run,"02-research")
        self.approve(run,"topic")
        self.done(run,"04-script")
        self.done(run,"09-render-qa")
        self.done(run,"10-package")
        artifact=run.dir/"synthetic-final.bin"
        artifact.write_bytes(b"synthetic")
        run.arts["artifacts"]=[{"id":"test-final","type":"final_video","location":f"runs/{run.name}/synthetic-final.bin",
           "size":artifact.stat().st_size,"sha256":wf.file_sha256(artifact),"verified":True,"accessible":True,
           "qa":{"synthetic":True}}]
        thumb=run.dir/"synthetic-thumbnail.bin"
        thumb.write_bytes(b"thumbnail synthetic")
        run.arts["artifacts"].append({"id":"test-thumb","type":"thumbnail","location":f"runs/{run.name}/synthetic-thumbnail.bin",
            "size":thumb.stat().st_size,"sha256":wf.file_sha256(thumb),"verified":True,"accessible":True})
        self.save(run)
        ready=self.step(self.project(run),"11-quality-check")
        self.assertFalse(ready["ready"])
        self.assertTrue(ready["evidence_verified"])
        artifact.write_bytes(b"tampering")
        stale=self.step(self.project(run),"11-quality-check")
        self.assertFalse(stale["evidence_verified"])
        self.assertFalse(stale["ready"])
        self.assertNotEqual(ready["input_digest"],stale["input_digest"])

    def test_retired_schema_rejected(self):
        run=self.make()
        run.state["version"]=5
        self.save(run)
        with self.assertRaises(BridgeError):self.project(run)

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
