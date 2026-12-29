import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from exact_snapshot import build, main, SnapshotError, CLIP_STEPS, WORKFLOW_STEPS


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
        state = {"run":"example","topic":"Sample","format":"clip","version":6,"revision":1,
                 "steps":{k:{"state":"pending"} for k in sorted(CLIP_STEPS)},
                 "manual_assignments":{k:None for k in sorted(CLIP_STEPS)},
                 "approvals":{"topic":"pending"},
                 "intake":{"version":2,"source_kind":"topic","topic_confirmed":True,"direction_authorized":"reviewed"},
                 "artifacts":[{"type":"fake"}]}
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
        self.assertEqual(run["steps"]["01-reference"]["state"], "pending")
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
        obj["steps"]["01-reference"]["state"] = []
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

    def test_creative_projection_allowlist(self):
        d = self.run_dir()
        initial = build(self.root, self.commit())[0]["snapshot"]["runs"][0]
        self.assertNotIn("creative", initial)
        obj = json.loads((d/"state.json").read_text())
        creative = {"mode": "saved", "presets": {"motion": "motion-0708975ed38fb9b0", "style": "style-8eac53b09642abad"},
                    "captionPreset": "brand", "palette": ["#101010", "#F0F0F0"], "caption": None,
                    "beatSeconds": 1.967, "zoom": .0655, "pan": [-.0361, -.0297],
                    "transitions": {"jump": 4, "cut": 20}, "composition": {"edgeY": .5, "edgeX": .4, "edgeDensity": .03,
                    "saturation": .2, "contrast": .4, "luma": .5}}
        obj.update(format="short",creative=creative,steps={k:{"state":"pending"} for k in sorted(WORKFLOW_STEPS)},manual_assignments={k:None for k in sorted(WORKFLOW_STEPS)})
        obj["steps"]["02-research"]["creative"] = {"Private": "synthetic"}
        (d/"state.json").write_text(json.dumps(obj))
        run = build(self.root, self.commit())[0]["snapshot"]["runs"][0]
        self.assertEqual(run["creative"], creative)
        self.assertEqual(list(run["creative"]["transitions"]), ["cut", "jump"])
        self.assertNotIn("creative",run["steps"]["02-research"])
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
        obj["creative"] = {"mode":"reference"}
        obj["topic"]=""
        obj["intake"].update(source_kind="reference",topic_confirmed=False)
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


    def test_clip_intake_projection(self):
        from exact_snapshot import project_run, project_creative_run, CLIP_STEPS
        state={"run":"demo", "topic":"Synthetic topic", "format":"clip","version":6,"revision":1,
               "steps":{k:{"state":"pending"} for k in CLIP_STEPS},
               "manual_assignments":{k:None for k in CLIP_STEPS},"approvals":{"topic":"pending"},
               "reference":"https://example.test/private-reference",
               "intake":{"version":2,"source_kind":"clip_source","topic_confirmed":True,"direction_authorized":"PRIVATE owner authorization"}}
        candidate=project_run("demo",state,{"artifacts":[]})
        self.assertEqual(candidate["intake"],{"version":2,"source_kind":"clip_source","topic_confirmed":True,"direction_authorized":True})
        self.assertEqual(project_creative_run(candidate),candidate)
        self.assertNotIn("PRIVATE",json.dumps(candidate))
        self.assertNotIn("example.test",json.dumps(candidate))
        state["steps"]["01-reference"]["state"]="skipped"
        with self.assertRaises(SnapshotError):project_run("demo",state,{"artifacts":[]})

    def test_downstream_requires_topic_dependencies_and_gate(self):
        import copy, hashlib
        from exact_snapshot import project_run, CLIP_STEPS, project_creative_run
        stamp="2026-01-01T00:00:00+00:00"
        state={"run":"demo","topic":"Approved topic","format":"clip","version":6,"revision":4,
               "steps":{k:{"state":"pending"} for k in CLIP_STEPS},
               "manual_assignments":{k:None for k in CLIP_STEPS},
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
        # Retired schema cannot be republished by the current snapshot publisher.
        old=copy.deepcopy(state);old["version"]=5
        with self.assertRaises(SnapshotError):project_run("demo",old,{"artifacts":[]})

    def test_snapshot_redacts_and_preserves_explicit_manual_proof(self):
        import hashlib
        from exact_snapshot import project_creative_run
        d=self.run_dir()
        stamp="2026-01-01T00:00:00+00:00"
        quote="PRIVATE synthetic owner quote"
        rec={"agent":"Muse/Subhajit","source_head":"a"*40,"source_revision":1,"selection_revision":1,
             "input_digest":"c"*64,"capability_digest":"d"*64,"receipt_sha256":"e"*64,
             "owner_quote_sha256":hashlib.sha256(quote.encode()).hexdigest(),"iat":1,"exp":300,"at":stamp}
        state={"run":"example","topic":"","format":"short","version":6,"revision":2,
               "steps":{**{k:{"state":"pending"} for k in sorted(WORKFLOW_STEPS)},"01-reference":{"state":"pending","note":"PRIVATE note"}},
               "approvals":{"topic":"pending"},"manual_assignments":{**{k:None for k in sorted(WORKFLOW_STEPS)},"01-reference":rec},
               "assignment_log":[{"step":"01-reference","policy":"manual-v5","to":rec["agent"],"source_revision":1,
                                  "receipt_sha256":rec["receipt_sha256"],"at":stamp,"quote":quote}],
               "intake":{"version":2,"source_kind":"reference","topic_confirmed":False,"direction_authorized":quote},
               "reference":"https://example.test/private-reference","creative":{"mode":"reference"}}
        (d/"state.json").write_text(json.dumps(state))
        out,encoded=build(self.root,self.commit());p=out["snapshot"]["runs"][0]
        self.assertEqual(p["manual_assignments"]["02-research"],None)
        self.assertEqual(p["manual_assignments"]["01-reference"]["agent"],"Muse/Subhajit")
        self.assertEqual(p["intake"],{"version":2,"source_kind":"reference","topic_confirmed":False,"direction_authorized":True})
        self.assertNotIn(b"PRIVATE",encoded);self.assertNotIn(b"example.test",encoded)
        self.assertEqual(project_creative_run(p),p)
        # Manual external is durable and distinctly projected without
        # exposing the structured confirmation or pretending capability.
        ext_quote = "Full Access confirmed manual handoff of 01-reference to Gemini at revision 1"
        del rec["capability_digest"]
        rec.update(mode="manual_external", agent="Gemini",
                   owner_quote_sha256=hashlib.sha256(ext_quote.encode()).hexdigest())
        state["assignment_log"][0].update(policy="manual-external-v5", to="Gemini", quote=ext_quote)
        (d/"state.json").write_text(json.dumps(state))
        out,encoded=build(self.root,self.commit());m=out["snapshot"]["runs"][0]
        self.assertEqual(m["manual_assignments"]["01-reference"]["mode"],"manual_external")
        self.assertNotIn("capability_digest",m["manual_assignments"]["01-reference"])
        self.assertEqual(m["steps"]["01-reference"]["state"],"pending")
        self.assertNotIn(ext_quote.encode(),encoded)
        self.assertEqual(project_creative_run(m),m)
        state["assignment_log"][0]["policy"]="manual-v5"
        (d/"state.json").write_text(json.dumps(state))
        with self.assertRaises(SnapshotError): build(self.root,self.commit())
        state["assignment_log"][0]["policy"]="manual-external-v5"
        state["assignment_log"][0]["quote"]="mismatch"
        (d/"state.json").write_text(json.dumps(state))
        with self.assertRaises(SnapshotError): build(self.root,self.commit())

class ShortV7ProjectionTest(unittest.TestCase):
    def test_exact_fixed_graph_and_private_proofs(self):
        from exact_snapshot import project_creative_run, SHORT_ORDER
        import copy
        state={"run":"synthetic-v7","topic":"","format":"short","version":7,"revision":2,"steps":{sid:{"state":"pending"} for sid in SHORT_ORDER},"manual_assignments":dict.fromkeys(SHORT_ORDER),"approvals":dict.fromkeys(("topic","storyline","render","final"),"pending"),"intake":{"version":2,"source_kind":"reference","topic_confirmed":False,"direction_authorized":"Synthetic private approval"},"creative":{"mode":"reference"},"artifacts":[],"short_review":{}}
        projected=project_creative_run(state)
        self.assertEqual(projected["version"],7)
        self.assertEqual(list(projected["steps"]),list(SHORT_ORDER))
        self.assertEqual(project_creative_run(projected),projected)
        for change in (lambda r:r.update(format="video"),lambda r:r.pop("short_review"),lambda r:r["steps"].update({"02-research":{"state":"pending"}}),lambda r:r["steps"]["02-voiceover"].update(state="done",agent="Gemini"),lambda r:r["short_review"].update(qa={"quote":"private"})):
            bad=copy.deepcopy(state);change(bad)
            with self.assertRaises(SnapshotError): project_creative_run(bad)

if __name__ == "__main__":
    unittest.main()
