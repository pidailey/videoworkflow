import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from exact_snapshot import build, main, SnapshotError


class ExactSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.git("init", "-q")
        self.git("config", "user.name", "Synthetic Fixture")
        self.git("config", "user.email", "fixture@example.test")
        (self.root / "runs").mkdir()
        (self.root / "runs/README.md").write_text("Synthetic fixtures only\n")

    def git(self, *args):
        return subprocess.run(["git", "-C", str(self.root), *args],
                              check=True, capture_output=True, text=True).stdout.strip()

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-qm", "fixture")
        return self.git("rev-parse", "HEAD")

    def run_dir(self):
        d = self.root / "runs/example"
        d.mkdir(exist_ok=True)
        state = {"run": "example", "topic": "Sample", "format": "short", "version": 4,
                 "revision": 1, "steps": {"05-reference": {"state": "skipped"}},
                 "approvals": {"topic": "approved"}, "artifacts": [{"type": "fake"}]}
        (d/"state.json").write_text(json.dumps(state))
        (d/"artifacts.json").write_text(json.dumps({"artifacts": [{"type":"final_video","file":"sample.mp4","location":"https://example.test/private-link","verified":False}]}))
        return d

    def test_verified_zero_requires_runs_tree(self):
        commit = self.commit()
        out, encoded = build(self.root, commit)
        self.assertEqual(out["snapshot"]["runs"], [])
        self.assertEqual(out["commit"], commit)
        self.assertFalse(out["currentMainVerified"])
        self.assertNotIn("observedAt", out)
        (self.root/"runs/README.md").unlink()
        self.assertRaises(SnapshotError, build, self.root, self.commit())

    def test_exact_commit_ignores_uncommitted_edits_and_later_deletion(self):
        d = self.run_dir()
        commit = self.commit()
        original, payload = build(self.root, commit)
        (d/"state.json").write_text("malformed local change")
        self.assertEqual(build(self.root, commit)[1], payload)
        (d/"state.json").unlink()
        (d/"artifacts.json").unlink()
        d.rmdir()
        self.assertEqual(build(self.root, self.commit())[0]["snapshot"]["runs"], [])
        self.assertEqual(build(self.root, commit)[0], original)
        run = original["snapshot"]["runs"][0]
        self.assertEqual(run["artifacts"][0]["type"], "final_video")
        self.assertEqual(run["steps"]["05-reference"]["state"], "skipped")
        self.assertRegex(original["evidence"][0]["stateBlob"], r"^[0-9a-f]{40}$")

    def test_incomplete_or_symlink_metadata_is_not_empty(self):
        d = self.run_dir()
        (d/"artifacts.json").unlink()
        first = self.commit()
        with self.assertRaises(SnapshotError):
            build(self.root, first)
        (d/"artifacts.json").symlink_to("../README.md")
        with self.assertRaises(SnapshotError):
            build(self.root, self.commit())

    def test_reject_ambiguous_duplicate_json_and_wrong_run(self):
        d = self.run_dir()
        (d/"state.json").write_text('{"run":"example","run":"wrong"}')
        with self.assertRaises(SnapshotError):
            build(self.root, self.commit())
        self.run_dir()
        obj = json.loads((d/"state.json").read_text())
        obj["run"] = "other"
        (d/"state.json").write_text(json.dumps(obj))
        with self.assertRaises(SnapshotError):
            build(self.root, self.commit())

    def test_malformed_step_and_artifact_types_fail_closed(self):
        d = self.run_dir()
        obj = json.loads((d/"state.json").read_text())
        obj["steps"]["05-reference"]["state"] = []
        (d/"state.json").write_text(json.dumps(obj))
        with self.assertRaises(SnapshotError):
            build(self.root, self.commit())
        self.run_dir()
        (d/"artifacts.json").write_text('{"artifacts":[{"type":"final_video","verified":"yes"}]}')
        with self.assertRaises(SnapshotError):
            build(self.root, self.commit())

    def test_bad_sha_nonfinite_or_excessive_blob(self):
        d = self.run_dir()
        commit = self.commit()
        for bad in ("HEAD", "main", commit[:8], "f"*40):
            with self.assertRaises(SnapshotError):
                build(self.root, bad)
        (d/"artifacts.json").write_text('{"artifacts":[{"duration":1e999}]}')
        with self.assertRaises(SnapshotError):
            build(self.root, self.commit())
        (d/"artifacts.json").write_text("x"*500001)
        with self.assertRaises(SnapshotError):
            build(self.root, self.commit())

    def test_creative_projection_and_legacy(self):
        d = self.run_dir()
        old = build(self.root, self.commit())[0]["snapshot"]["runs"][0]
        self.assertNotIn("creative", old)
        obj = json.loads((d/"state.json").read_text())
        creative = {"mode": "saved", "presets": {"motion": "motion-0708975ed38fb9b0", "style": "style-8eac53b09642abad"},
                    "captionPreset": "brand", "palette": ["#101010", "#F0F0F0"], "caption": None,
                    "beatSeconds": 1.967, "zoom": .0655, "pan": [-.0361, -.0297],
                    "transitions": {"jump": 4, "cut": 20}, "composition": {"edgeY": .5, "edgeX": .4, "edgeDensity": .03,
                    "saturation": .2, "contrast": .4, "luma": .5}}
        obj["creative"] = creative
        obj["steps"]["01-research"] = {"state": "done", "creative": {"Gap": "Synthetic gap", "Audience": "Synthetic audience"}}
        (d/"state.json").write_text(json.dumps(obj))
        run = build(self.root, self.commit())[0]["snapshot"]["runs"][0]
        self.assertEqual(run["creative"], creative)
        self.assertEqual(list(run["creative"]["transitions"]), ["cut", "jump"])
        self.assertEqual(list(run["steps"]["01-research"]["creative"]), ["Audience", "Gap"])
        obj["creative"] = dict(reversed(list(creative.items())))
        (d/"state.json").write_text(json.dumps(obj))
        self.assertEqual(build(self.root, self.commit())[0]["snapshot"]["runs"][0], run)
        for bad in (
            {**creative, "privateReference": "https://example.test/private"},
            {**creative, "presets": {**creative["presets"], "ownerKey": "fake"}},
            {**creative, "composition": {**creative["composition"], "secret": 1}},
            {**creative, "transitions": {"cut": True}},
            {"mode": "reference"},
        ):
            obj["creative"] = bad
            (d/"state.json").write_text(json.dumps(obj))
            with self.assertRaisesRegex(SnapshotError, "Invalid creative"):
                build(self.root, self.commit())
        obj["creative"] = creative
        obj["steps"]["01-research"]["creative"] = {"Private": "synthetic"}
        (d/"state.json").write_text(json.dumps(obj))
        with self.assertRaisesRegex(SnapshotError, "Invalid creative"):
            build(self.root, self.commit())
        obj["creative"] = {"mode": "reference"}
        obj["steps"] = {"05-reference": {"state": "pending"}}
        (d/"state.json").write_text(json.dumps(obj))
        self.assertEqual(build(self.root, self.commit())[0]["snapshot"]["runs"][0]["creative"], {"mode": "reference"})

    def test_cli_metadata_only_and_private_output_never_overwritten(self):
        self.run_dir()
        commit = self.commit()
        with contextlib.redirect_stdout(io.StringIO()) as stdout:
            self.assertEqual(main(["--repo",str(self.root),"--commit",commit]),0)
        self.assertNotIn("private-link", stdout.getvalue())
        path = self.root/"candidate.json"
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(main(["--repo",str(self.root),"--commit",commit,"--out",str(path)]),0)
            old = path.read_bytes()
            self.assertEqual(main(["--repo",str(self.root),"--commit",commit,"--out",str(path)]),2)
        self.assertEqual(path.read_bytes(), old)
        if os.name == "posix":
            self.assertEqual(path.stat().st_mode & 0o777,0o600)


    def test_v6_clip_intake_projection(self):
        from exact_snapshot import project_run, project_creative_run, V6_CLIP_STEPS
        state={"run":"demo", "topic":"Synthetic topic", "format":"clip","version":6,"revision":1,
               "steps":{k:{"state":"pending"} for k in V6_CLIP_STEPS},
               "manual_assignments":{k:None for k in V6_CLIP_STEPS},"approvals":{"topic":"pending"},
               "reference":"https://example.test/private-reference",
               "intake":{"version":2,"source_kind":"clip_source","topic_confirmed":True,"direction_authorized":"PRIVATE owner authorization"}}
        candidate=project_run("demo",state,{"artifacts":[]})
        self.assertEqual(candidate["intake"],{"version":2,"source_kind":"clip_source","topic_confirmed":True,"direction_authorized":True})
        self.assertEqual(project_creative_run(candidate),candidate)
        self.assertNotIn("PRIVATE",json.dumps(candidate))
        self.assertNotIn("example.test",json.dumps(candidate))
        state["steps"]["01-reference"]["state"]="skipped"
        with self.assertRaises(SnapshotError):project_run("demo",state,{"artifacts":[]})

    def test_v6_downstream_requires_topic_dependencies_and_gate(self):
        import copy, hashlib
        from exact_snapshot import project_run, V6_CLIP_STEPS, project_creative_run
        stamp="2026-01-01T00:00:00+00:00"
        state={"run":"demo","topic":"Approved topic","format":"clip","version":6,"revision":4,
               "steps":{k:{"state":"pending"} for k in V6_CLIP_STEPS},
               "manual_assignments":{k:None for k in V6_CLIP_STEPS},
               "assignment_log":[],"approvals":{"topic":"approved"},
               "intake":{"version":2,"source_kind":"clip_source","topic_confirmed":True,"direction_authorized":"owner reviewed"}}
        def assign(s,sid,status):
            quote=f"Full Access confirmed manual handoff of {sid} to Gemini at revision 1"
            rec={"agent":"Gemini","mode":"manual_external","source_head":"a"*40,"source_revision":1,"selection_revision":1,
                 "input_digest":"c"*64,"receipt_sha256":"e"*64,"owner_quote_sha256":hashlib.sha256(quote.encode()).hexdigest(),
                 "iat":1,"exp":300,"at":stamp}
            s["manual_assignments"][sid]=rec
            s["assignment_log"].append({"step":sid,"policy":"manual-external-v5","to":"Gemini","source_revision":1,
                                        "receipt_sha256":rec["receipt_sha256"],"at":stamp,"quote":quote})
            s["steps"][sid]={"state":status,"agent":"Gemini",**({"report_sha256":"b"*64} if status=="done" else {})}
        for sid,status in (("01-reference","done"),("02-research","done"),("04-script","claimed")):assign(state,sid,status)
        p=project_run("demo",state,{"artifacts":[]})
        self.assertEqual(project_creative_run(p),p)
        # Each mutation independently violates one downstream gate.
        for mutate in (lambda r:r.update(topic=""),
                       lambda r:r["steps"]["01-reference"].update(state="pending"),
                       lambda r:r["steps"]["02-research"].update(state="pending"),
                       lambda r:r["approvals"].update(topic="pending")):
            bad=copy.deepcopy(state);mutate(bad)
            if not bad["topic"]:bad["intake"]["topic_confirmed"]=False
            with self.assertRaises(SnapshotError):project_run("demo",bad,{"artifacts":[]})
        # V5 historical projection is not subjected to the newly introduced
        # v6 source kind / dependency rule or renumbering.
        old=copy.deepcopy(state);old.update(version=5,topic="",intake={"version":1,"topic_confirmed":False,"direction_authorized":True})
        old["steps"]={"01-research":{"state":"pending"},"03-script":{"state":"pending"}}
        old["manual_assignments"]={k:None for k in old["steps"]};old["assignment_log"]=[]
        old["approvals"]={"topic":"pending"};assign(old,"03-script","claimed")
        legacy=project_run("demo",old,{"artifacts":[]})
        self.assertEqual(legacy["steps"]["03-script"]["state"],"claimed")
        self.assertNotIn("04-script",legacy["steps"])
        self.assertEqual(project_creative_run(legacy),legacy)

    def test_v5_snapshot_redacts_and_preserves_explicit_manual_proof(self):
        import hashlib
        from exact_snapshot import project_creative_run
        d=self.run_dir()
        stamp="2026-01-01T00:00:00+00:00"
        quote="PRIVATE synthetic owner quote"
        rec={"agent":"Muse/Subhajit","source_head":"a"*40,"source_revision":1,"selection_revision":1,
             "input_digest":"c"*64,"capability_digest":"d"*64,"receipt_sha256":"e"*64,
             "owner_quote_sha256":hashlib.sha256(quote.encode()).hexdigest(),"iat":1,"exp":300,"at":stamp}
        state={"run":"example","topic":"","format":"short","version":5,"revision":2,
               "steps":{"05-reference":{"state":"pending","note":"PRIVATE note"},"01-research":{"state":"pending"}},
               "approvals":{"topic":"pending"},"manual_assignments":{"05-reference":rec,"01-research":None},
               "assignment_log":[{"step":"05-reference","policy":"manual-v5","to":rec["agent"],"source_revision":1,
                                  "receipt_sha256":rec["receipt_sha256"],"at":stamp,"quote":quote}],
               "intake":{"version":1,"topic_confirmed":False,"direction_authorized":quote},
               "reference":"https://example.test/private-reference","creative":{"mode":"reference"}}
        (d/"state.json").write_text(json.dumps(state))
        out,encoded=build(self.root,self.commit());p=out["snapshot"]["runs"][0]
        self.assertEqual(p["manual_assignments"]["01-research"],None)
        self.assertEqual(p["manual_assignments"]["05-reference"]["agent"],"Muse/Subhajit")
        self.assertEqual(p["intake"],{"version":1,"topic_confirmed":False,"direction_authorized":True})
        self.assertNotIn(b"PRIVATE",encoded);self.assertNotIn(b"example.test",encoded)
        self.assertEqual(project_creative_run(p),p)
        # Manual external is durable and distinctly projected without
        # exposing the structured confirmation or pretending capability.
        ext_quote = "Full Access confirmed manual handoff of 05-reference to Gemini at revision 1"
        del rec["capability_digest"]
        rec.update(mode="manual_external", agent="Gemini",
                   owner_quote_sha256=hashlib.sha256(ext_quote.encode()).hexdigest())
        state["assignment_log"][0].update(policy="manual-external-v5", to="Gemini", quote=ext_quote)
        (d/"state.json").write_text(json.dumps(state))
        out,encoded=build(self.root,self.commit());m=out["snapshot"]["runs"][0]
        self.assertEqual(m["manual_assignments"]["05-reference"]["mode"],"manual_external")
        self.assertNotIn("capability_digest",m["manual_assignments"]["05-reference"])
        self.assertEqual(m["steps"]["05-reference"]["state"],"pending")
        self.assertNotIn(ext_quote.encode(),encoded)
        self.assertEqual(project_creative_run(m),m)
        state["assignment_log"][0]["policy"]="manual-v5"
        (d/"state.json").write_text(json.dumps(state))
        with self.assertRaises(SnapshotError): build(self.root,self.commit())
        state["assignment_log"][0]["policy"]="manual-external-v5"
        state["assignment_log"][0]["quote"]="mismatch"
        (d/"state.json").write_text(json.dumps(state))
        with self.assertRaises(SnapshotError): build(self.root,self.commit())

if __name__ == "__main__":
    unittest.main()
