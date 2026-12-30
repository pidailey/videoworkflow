import contextlib
import copy
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from exact_snapshot import build, main, SnapshotError, project_run, project_creative_run, draft_handoff_projection, publication_projection

CATALOG = json.loads((Path(__file__).resolve().parents[2] / "workflow.json").read_text())
STAMP = "2026-01-01T00:00:00+00:00"


def variant(format, route=None):
    cycle = CATALOG[format + "_cycle"]
    steps = cycle["routes"][route]["steps"] if format == "video" else cycle["steps"]
    return cycle["version"], steps


def creative_fixture():
    return {"mode":"saved","presets":{"motion":"motion-0708975ed38fb9b0","style":"style-8eac53b09642abad"},
            "captionPreset":"brand","palette":["#101010","#F0F0F0"],"caption":None,
            "beatSeconds":1.967,"zoom":.0655,"pan":[-.0361,-.0297],"transitions":{"jump":4,"cut":20},
            "composition":{"edgeY":.5,"edgeX":.4,"edgeDensity":.03,"saturation":.2,"contrast":.4,"luma":.5}}


def fixture(format="clip", route=None, run="example", topic="Sample", revision=1):
    """Current exact catalog shapes; all data, receipts and review claims synthetic."""
    version, graph = variant(format, route)
    gates = ("topic","final") if format == "clip" else ("topic","storyline","render","final")
    state = {"run":run,"topic":topic,"format":format,"version":version,"revision":revision,
             "steps":{s["id"]:{"state":"pending"} for s in graph},
             "manual_assignments":dict.fromkeys(s["id"] for s in graph),
             "assignment_log":[],"approvals":dict.fromkeys(gates,"pending"),
             "intake":{"version":2,"source_kind":route or "topic","topic_confirmed":bool(topic),
                       "direction_authorized":"Synthetic owner direction"},
             "artifacts":[]}
    if format == "video":
        state["route"] = route
    if format != "clip":
        state["creative"] = {"mode":"reference"} if route=="reference" else creative_fixture()
    state["short_review" if format=="short" else "format_review"] = {}
    return state


def assign(state, sid, status):
    _, graph = variant(state["format"],state.get("route"))
    agent = next(s["agent"] for s in graph if s["id"] == sid)
    quote = f"Full Access confirmed manual handoff of {sid} to {agent} at revision 1"
    record = {"agent":agent,"mode":"manual_external","source_head":"a"*40,"source_revision":1,
              "selection_revision":1,"input_digest":"c"*64,"receipt_sha256":"e"*64,
              "owner_quote_sha256":hashlib.sha256(quote.encode()).hexdigest(),"iat":1,"exp":300,"at":STAMP}
    state["manual_assignments"][sid] = record
    state["assignment_log"].append({"step":sid,"policy":"manual-external-v5","to":agent,"source_revision":1,
                                    "receipt_sha256":record["receipt_sha256"],"at":STAMP,"quote":quote})
    state["steps"][sid] = {"state":status,"agent":agent,**({"report_sha256":"b"*64} if status=="done" else {})}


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
        state = fixture()
        state["artifacts"] = [{"type":"fake"}]
        (d/"state.json").write_text(json.dumps(state))
        (d/"artifacts.json").write_text(json.dumps({"artifacts": [{"type":"final_video","file":"sample.mp4","location":"https://example.test/private-link","verified":False}]}))
        return d

    def test_generic_projection_uses_exact_journal_and_reports_without_leaking(self):
        import sys
        source = Path(__file__).resolve().parents[2]
        sys.path.insert(0, str(source / "scripts"))
        from pipelines import initialize, mutation
        data = json.loads((source / "pipelines/catalog.json").read_text())
        (self.root / "pipelines").mkdir()
        (self.root / "pipelines/catalog.json").write_text(json.dumps(data))
        expected = []
        for definition in data["pipelines"]:
            pid = definition["id"]
            inputs = {f["id"]: ("https://example.test/synthetic-private-path" if f["type"] == "url" else "PRIVATE synthetic input")
                      for f in definition["inputFields"] if f["required"]}
            state = initialize(definition, "synthetic-private-run", "PRIVATE synthetic objective", inputs,
                               "PRIVATE synthetic creator quote", creation_instance="a"*32)
            step = next(s for s in definition["stages"] if not s["dependsOn"])
            sid = step["id"]
            state = mutation(state, "assign", state["revision"], changes=[{"step":sid,"agent":"ChatGPT"}])
            if step["approvalRequired"]:
                state = mutation(state, "approve", state["revision"], step=sid, quote="PRIVATE synthetic approval")
            state = mutation(state, "claim", state["revision"], step=sid, agent="ChatGPT")
            report = "PRIVATE synthetic stage report"
            state = mutation(state, "complete", state["revision"], step=sid, agent="ChatGPT", report=report)
            path = self.root / "pipeline-runs" / pid / "synthetic-private-run"
            (path / "reports").mkdir(parents=True)
            (path / "state.json").write_text(json.dumps(state))
            (path / "reports" / (sid+".md")).write_text(report)
            expected.append(pid)
        result, payload = build(self.root, self.commit())
        generic = result["snapshot"]["generic"]
        self.assertEqual([r["pipeline"] for r in generic], sorted(expected))
        self.assertEqual(len(generic),15)
        self.assertNotIn(b"PRIVATE",payload)
        self.assertNotIn(b"synthetic-private-run",payload)
        self.assertNotIn(b"synthetic-private-path",payload)
        self.assertTrue(all(r["events"][-1]["action"]=="complete" and set(r["events"][-1])=={"action","step","agent"} for r in generic))
        # A tampered report cannot authorize events for that instance. Other
        # independently validated runs/native state remain intact.
        bad=next((self.root / "pipeline-runs" / expected[0] / "synthetic-private-run" / "reports").glob("*.md"))
        bad.write_text("changed synthetic report")
        result,_=build(self.root,self.commit())
        self.assertEqual(len(result["snapshot"]["generic"]),14)
        self.assertIs(result["snapshot"]["genericComplete"],False)
        self.assertEqual(result["snapshot"]["runs"],[])

    def test_retired_generic_runs_keep_exact_evidence_and_stop_active_projection(self):
        import sys
        source = Path(__file__).resolve().parents[2]
        sys.path.insert(0, str(source / "scripts"))
        from pipelines import initialize, mutation
        from validate_pipeline_runs import validate
        data = json.loads((source / "pipelines/catalog.json").read_text())
        retired = ("knowledge","business-intelligence","social-media","seo","localization","productivity")
        expected = {"builder","software","research","projects","orchestration","data-analysis","security","design","marketing","documents","game-development","support","audio","education","e-commerce"}
        self.assertEqual({d["id"] for d in data["pipelines"]}, expected)
        base = next(d for d in data["pipelines"] if d["id"] == "research")
        legacy = [copy.deepcopy(d) for d in data["pipelines"] if d["id"] != "e-commerce"]
        journal_paths = {}
        for index, pid in enumerate(retired):
            definition = {**copy.deepcopy(base), "id": pid, "label": "Synthetic legacy " + pid}
            legacy.append(definition)
            inputs = {f["id"]: ("https://example.test/historic-private" if f["type"] == "url" else "Historic input")
                      for f in definition["inputFields"] if f["required"]}
            state = initialize(definition, "historic-private-run", "Historic objective", inputs,
                               "Historic approval", creation_instance=f"{index+1:032x}")
            step = next(s for s in definition["stages"] if not s["dependsOn"])
            sid = step["id"]
            state = mutation(state, "assign", state["revision"], changes=[{"step": sid, "agent": "Muse"}])
            if step["approvalRequired"]:
                state = mutation(state, "approve", state["revision"], step=sid, quote="Historic approval")
            state = mutation(state, "claim", state["revision"], step=sid, agent="Muse")
            report = "Historic private report"
            state = mutation(state, "complete", state["revision"], step=sid, agent="Muse", report=report)
            path = self.root / "pipeline-runs" / pid / "historic-private-run"
            (path / "reports").mkdir(parents=True)
            (path / "state.json").write_text(json.dumps(state))
            (path / "reports" / (sid+".md")).write_text(report)
            for evidence in (path/"state.json", path/"reports"/(sid+".md")):
                journal_paths[evidence.relative_to(self.root).as_posix()] = hashlib.sha256(evidence.read_bytes()).hexdigest()
        (self.root / "pipelines").mkdir()
        catalog_path = self.root / "pipelines/catalog.json"
        catalog_path.write_text(json.dumps({"schemaVersion": 1, "pipelines": legacy}))
        before = self.commit()
        historical, historical_payload = build(self.root, before)
        self.assertEqual({r["pipeline"] for r in historical["snapshot"]["generic"]}, set(retired))
        self.assertNotIn(b"historic-private", historical_payload)
        # Replace only the current catalog. Never edit, relabel or delete pinned
        # run metadata, event history or report evidence.
        catalog_path.write_text(json.dumps(data))
        after = self.commit()
        self.assertEqual(self.git("diff", "--name-only", before, after), "pipelines/catalog.json")
        self.assertEqual(validate(self.root, after, all_runs=True), len(retired))
        current, payload = build(self.root, after)
        self.assertEqual(current["snapshot"]["generic"], [])
        self.assertIs(current["snapshot"]["genericComplete"], False)
        self.assertNotIn(b"historic-private", payload)
        for evidence, digest in journal_paths.items():
            self.assertEqual(hashlib.sha256((self.root / evidence).read_bytes()).hexdigest(), digest)
            self.assertEqual(self.git("rev-parse", before + ":" + evidence),
                             self.git("rev-parse", after + ":" + evidence))
        self.assertEqual(build(self.root, before)[1], historical_payload)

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
        self.assertEqual(run["steps"]["01-autoclip"]["state"], "pending")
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
        obj["steps"]["01-autoclip"]["state"] = []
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
        obj = fixture("short")
        creative = creative_fixture()
        obj["creative"] = creative
        obj["steps"]["02-voiceover"]["creative"] = {"Private":"synthetic"}
        (d/"state.json").write_text(json.dumps(obj))
        run = build(self.root, self.commit())[0]["snapshot"]["runs"][0]
        self.assertEqual(run["creative"], creative)
        self.assertEqual(list(run["creative"]["transitions"]), ["cut", "jump"])
        self.assertNotIn("creative",run["steps"]["02-voiceover"])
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
        state=fixture(run="demo",topic="Synthetic topic")
        state["reference"]="https://example.test/private-reference"
        state["intake"].update(source_kind="clip_source",direction_authorized="PRIVATE owner authorization")
        candidate=project_run("demo",state,{"artifacts":[]})
        self.assertEqual(candidate["intake"],{"version":2,"source_kind":"clip_source","topic_confirmed":True,"direction_authorized":True})
        self.assertEqual(project_creative_run(candidate),candidate)
        self.assertNotIn("PRIVATE",json.dumps(candidate))
        self.assertNotIn("example.test",json.dumps(candidate))
        state["steps"]["01-autoclip"]["state"]="skipped"
        with self.assertRaises(SnapshotError):project_run("demo",state,{"artifacts":[]})

    def test_downstream_requires_topic_dependencies_and_gate(self):
        state=fixture("video","topic",run="demo",revision=5,topic="Approved topic")
        for sid,status in (("01-research","done"),("02-storyboard","done"),("03-voiceover","claimed")):
            assign(state,sid,status)
        state["approvals"].update(topic="approved",storyline="approved")
        state["format_review"]={
            "research":{"report_sha256":"b"*64,"analysis_sha256":"c"*64},
            "draft":{"schema":1,"draft_sha256":"d"*64,"files":dict.fromkeys(
                ("script.md","chapters.json","voice-direction.md","beat-sheet.json","gemini-prompt.md"),"e"*64),
                "language":"en","word_count":600,"chapter_count":2,"beat_count":20,
                "target_duration_seconds":300,"estimated_duration_seconds":298,"timing_status":"estimated"}}
        p=project_run("demo",state,{"artifacts":[]})
        self.assertEqual(project_creative_run(p),p)
        self.assertEqual(p["steps"]["03-voiceover"]["agent"],"Gemini")
        self.assertEqual(p["route"],"topic")
        # Each independent mutation violates a real current gate, dependency or evidence binding.
        for mutate in (lambda r:r.update(topic=""),
                       lambda r:r["steps"]["01-research"].update(state="pending"),
                       lambda r:r["steps"]["02-storyboard"].update(state="pending"),
                       lambda r:r["approvals"].update(topic="pending"),
                       lambda r:r["approvals"].update(storyline="pending"),
                       lambda r:r["format_review"].pop("research"),
                       lambda r:r["format_review"].pop("draft"),
                       lambda r:r["format_review"]["research"].update(report_sha256="f"*64),
                       lambda r:r["steps"]["03-voiceover"].update(agent="Claude")):
            bad=copy.deepcopy(state);mutate(bad)
            if not bad["topic"]:bad["intake"]["topic_confirmed"]=False
            with self.assertRaises(SnapshotError):project_run("demo",bad,{"artifacts":[]})
        for version in (5,6):
            old=copy.deepcopy(state);old["version"]=version
            with self.assertRaises(SnapshotError):project_run("demo",old,{"artifacts":[]})

    def test_current_format_schema_graph_and_exact_commit_evidence(self):
        self.assertEqual(CATALOG["schema"],"pidailey.native.formats.v1")
        d=self.run_dir()
        for format,route in (("short",None),("video","topic"),("video","reference"),("clip",None)):
            with self.subTest(format=format,route=route):
                state=fixture(format,route,revision=11)
                version,graph=variant(format,route)
                (d/"state.json").write_text(json.dumps(state))
                head=self.commit();out,encoded=build(self.root,head);run=out["snapshot"]["runs"][0]
                self.assertEqual(run["version"],version)
                self.assertEqual(run.get("route"),route)
                self.assertEqual(list(run["steps"]),[r["id"] for r in graph])
                self.assertEqual(run["revision"],11)
                self.assertTrue(all(a is None for a in run["manual_assignments"].values()))
                self.assertEqual(out["evidence"],[{"run":"example",
                    "stateBlob":self.git("rev-parse",head+":runs/example/state.json"),
                    "artifactsBlob":self.git("rev-parse",head+":runs/example/artifacts.json")}])
                self.assertNotIn(b"private-link",encoded)
                self.assertNotIn(b"Synthetic owner direction",encoded)
                self.assertEqual(project_creative_run(run),run)
                # A retired schema with the same real current step IDs never projects,
                # nor does the old native graph with a version-field-only rewrite.
                for bad in ({**state,"version":6},
                            {**state,"steps":{"01-reference":{"state":"pending"},"02-research":{"state":"pending"}},
                             "manual_assignments":{"01-reference":None,"02-research":None}}):
                    with self.assertRaises(SnapshotError):
                        project_run("example",bad,{"artifacts":[]})

    def test_full_retired_v6_graphs_are_not_current_runs(self):
        old_graph=("01-reference","02-research","03-hooks","04-script","05-critic","06-art",
                   "07-voice","08-motion","09-render-qa","10-package","11-quality-check","12-upload")
        old_clip=("01-reference","02-research","04-script","09-render-qa","10-package","11-quality-check","12-upload")
        d=self.run_dir()
        for format,ids in (("short",old_graph),("video",old_graph),("clip",old_clip)):
            state={"run":"example","topic":"Synthetic retired run","format":format,"version":6,
                   "revision":2,"steps":{sid:{"state":"pending"} for sid in ids},"manual_assignments":dict.fromkeys(ids),
                   "approvals":dict.fromkeys(("topic","storyline","render","final") if format!="clip" else ("topic","final"),"pending"),
                   "intake":{"version":2,"source_kind":"topic","topic_confirmed":True,"direction_authorized":"Synthetic"}}
            if format!="clip":state["creative"]=creative_fixture()
            (d/"state.json").write_text(json.dumps(state));head=self.commit()
            with self.subTest(format=format),self.assertRaisesRegex(SnapshotError,"schema version is unsupported"):
                build(self.root,head)
            with self.assertRaises(SnapshotError):project_creative_run({**state,"artifacts":[]})

    def test_clip_actual_source_contract_and_final_gate_projection(self):
        state=fixture(run="demo",revision=5,topic="Approved synthetic selection")
        assign(state,"01-autoclip","done");assign(state,"02-upload","claimed")
        state["approvals"].update(topic="approved",final="approved")
        source={"schema":1,"source_receipt_sha256":"a"*64,"source_sha256":"b"*64,
                "source_duration_seconds":60,"source_start_seconds":3,"source_end_seconds":45,
                "skill_sha256":"c"*64,"rights_status":"attested"}
        qa={"report_sha256":"d"*64,"private_review_sha256":"e"*64,"scope_sha256":"f"*64,
            "quote_sha256":"a"*64,"reviewer":"Owner","revision":4,"at":STAMP}
        video={**source,"video_sha256":"c"*64,"width":1080,"height":1920,"frame_rate":"30/1",
               "actual_video_duration_seconds":40,"video_codec":"h264","video_audio_codec":"aac",
               "technical_timing_status":"measured","qa_sha256":"e"*64,"visual_playback_review":"attested"}
        state["format_review"]={"source":source,"qa":qa}
        registry={"artifacts":[{"type":"final_video","verified":True,"location":"private:sha256:"+"c"*64,
                                "file":"PRIVATE synthetic clip.mp4","format_contract":video}]}
        projected=project_run("demo",state,registry)
        self.assertEqual(project_creative_run(projected),projected)
        self.assertEqual(projected["format_review"]["source"],source)
        self.assertEqual(projected["artifacts"][0]["format_contract"],video)
        self.assertNotIn("PRIVATE",json.dumps(projected))
        self.assertNotIn("location",projected["artifacts"][0])
        for change in (lambda r:r["approvals"].update(topic="pending"),lambda r:r["approvals"].update(final="pending"),
                       lambda r:r["format_review"].pop("source"),lambda r:r["format_review"].pop("qa"),
                       lambda r:r["format_review"]["source"].update(source_sha256="f"*64),
                       lambda r:r["format_review"]["qa"].update(revision=5)):
            bad=copy.deepcopy(state);change(bad)
            with self.assertRaises(SnapshotError):project_run("demo",bad,registry)
        for change in (lambda a:a.update(verified=False),lambda a:a["format_contract"].update(actual_video_duration_seconds=50.001),
                       lambda a:a["format_contract"].update(width=1920),lambda a:a["format_contract"].update(source_sha256="f"*64)):
            bad=copy.deepcopy(registry);change(bad["artifacts"][0])
            with self.assertRaises(SnapshotError):project_run("demo",state,bad)

    def test_snapshot_redacts_and_preserves_explicit_manual_proof(self):
        import hashlib
        from exact_snapshot import project_creative_run
        d=self.run_dir()
        stamp="2026-01-01T00:00:00+00:00"
        quote="PRIVATE synthetic owner quote"
        rec={"agent":"ChatGPT","source_head":"a"*40,"source_revision":1,"selection_revision":1,
             "input_digest":"c"*64,"capability_digest":"d"*64,"receipt_sha256":"e"*64,
             "owner_quote_sha256":hashlib.sha256(quote.encode()).hexdigest(),"iat":1,"exp":300,"at":stamp}
        state=fixture("short",topic="",revision=2)
        state["steps"]["01-reference"]["note"]="PRIVATE note"
        state["manual_assignments"]["01-reference"]=rec
        state["assignment_log"]=[{"step":"01-reference","policy":"manual-v5","to":rec["agent"],"source_revision":1,
                                  "receipt_sha256":rec["receipt_sha256"],"at":stamp,"quote":quote}]
        state["intake"].update(source_kind="reference",topic_confirmed=False,direction_authorized=quote)
        state["reference"]="https://example.test/private-reference"
        state["creative"]={"mode":"reference"}
        (d/"state.json").write_text(json.dumps(state))
        out,encoded=build(self.root,self.commit());p=out["snapshot"]["runs"][0]
        self.assertEqual(p["manual_assignments"]["02-voiceover"],None)
        self.assertEqual(p["manual_assignments"]["01-reference"]["agent"],"ChatGPT")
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
        self.assertEqual(m["steps"]["01-reference"]["agent"],"Gemini")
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

class FinalReviewProjectionTest(unittest.TestCase):
    def test_current_run_and_review_receipt_metadata(self):
        ci="b"*32
        for fmt,route in [("short",None),("video","topic"),("video","reference"),("clip",None)]:
            s=fixture(fmt,route,revision=5); ids=list(s["steps"]); last=ids[-1]; render=ids[-2]
            self.assertEqual(publication_projection(s,{}),{})
            s["creation_instance"]=ci
            self.assertEqual(publication_projection(s,{}),{"final_review":"pending"})
            s["publication"]={"mode":"review"}
            pending={"publication":{"mode":"review"},"final_review":"pending"}
            self.assertEqual(publication_projection(s,{}),pending)
            for sid in ids: assign(s,sid,"done")
            s["steps"][last].update(claimed_at=STAMP,updated=STAMP);s["approvals"]["final"]="approved"
            s["approval_log"]=[{"gate":"final","scope_sha256":"c"*64}]
            s["short_review" if fmt=="short" else "format_review"]["qa"]={"scope_sha256":"d"*64}
            reports={sid:s["steps"][sid]["report_sha256"] for sid in ids[:-1]}
            digest=hashlib.sha256(json.dumps(reports,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
            q={"schema":1,"creation_instance":ci,"reviewed_head":"a"*40,"reviewed_revision":4,"claim_epoch":STAMP,"media_sha256":"a"*64,"media_size":100,"qa_scope_sha256":"d"*64,"approval_scope_sha256":"c"*64,"evidence_sha256":"e"*64,"metadata_sha256":"f"*64,"metadata_package_sha256":"1"*64,"report_sha256":s["steps"][last]["report_sha256"],"upstream_reports_sha256":digest,"reviewer":s["manual_assignments"][last]["agent"],"at":STAMP,"verdict":"verified"}
            s["final_review"]=q
            p={"pipeline":"video","run":s["run"],"creation_instance":ci,"step":last,"sha256":"1"*64,"md5":"2"*32,"size":100,"files":{"upload-metadata.json":"f"*64},"claimed_at":STAMP,"receipt_version":2}
            registry={"artifacts":[{"type":"final_video","verified":True,"sha256":"a"*64,"size":100,"short_contract" if fmt=="short" else "format_contract":{"video_sha256":"a"*64}}],"handoff_packages":[p]}
            verified={"publication":{"mode":"review"},"final_review":"verified"};unverified={**verified,"final_review":"unverified"}
            self.assertEqual(publication_projection(s,registry),verified)
            for change in [lambda x:x["final_review"].update(reviewed_revision=3),lambda x:x["final_review"].update(reviewer=x["manual_assignments"][render]["agent"]),lambda x:x["final_review"].update(report_sha256="3"*64),lambda x:x["final_review"].update(metadata_sha256="3"*64),lambda x:x["final_review"].update(qa_scope_sha256="3"*64),lambda x:x["final_review"].update(approval_scope_sha256="3"*64),lambda x:x["final_review"].update(upstream_reports_sha256="3"*64),lambda x:x["final_review"].update(claim_epoch="2026-01-02T00:00:00Z"),lambda x:x["final_review"].update(secret="private")]:
                bad=copy.deepcopy(s);change(bad);self.assertEqual(publication_projection(bad,registry),unverified)
            self.assertEqual(publication_projection(s,{**registry,"handoff_packages":[p,p]}),unverified)
            self.assertEqual(publication_projection(s,{**registry,"handoff_packages":[]}),unverified)
            historical=copy.deepcopy(s);historical["publication"]={"mode":"now"};historical.pop("final_review")
            self.assertEqual(publication_projection(historical,registry),{})

class DraftHandoffProjectionTest(unittest.TestCase):
    def test_owned_receipt_scalar_all_native_routes(self):
        for fmt,route,producer in (("short",None,"01-reference"),("video","topic","02-storyboard"),("video","reference","01-reference")):
            s=fixture(fmt,route)
            self.assertEqual(project_run(s["run"],s,{"artifacts":[]})["draft_handoff"],"not_required")
            s["creation_instance"]="a"*32
            self.assertEqual(project_run(s["run"],s,{"artifacts":[]})["draft_handoff"],"missing")
            s["steps"][producer]={"state":"claimed","claimed_at":STAMP}
            review=s["short_review" if fmt=="short" else "format_review"]
            review["draft"]={"files":{"script.md":"b"*64,"voice-direction.md":"c"*64}}
            q={"pipeline":"video","run":s["run"],"creation_instance":s["creation_instance"],"step":producer,"sha256":"e"*64,"md5":"f"*32,"size":100,"files":review["draft"]["files"],"receipt_version":2,"claimed_at":STAMP}
            self.assertEqual(draft_handoff_projection(s,{"handoff_packages":[q]}),"registered")
            for rows in ([],[dict(q,claimed_at="old")],[dict(q,files={"script.md":"b"*64})],[q,q]):
                self.assertEqual(draft_handoff_projection(s,{"handoff_packages":rows}),"missing")
            s["steps"][producer]={"state":"pending"}
            self.assertEqual(draft_handoff_projection(s,{"handoff_packages":[q]}),"missing")

if __name__ == "__main__":
    unittest.main()
