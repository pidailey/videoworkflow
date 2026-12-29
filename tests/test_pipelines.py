import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("pipeline_cli", ROOT / "scripts/pipelines.py")
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
CATALOG = ROOT / "pipelines/catalog.json"
DEFS = json.loads(CATALOG.read_text())["pipelines"]


def sample(definition):
    return {f["id"]: ("https://example.test/input" if f["type"] == "url" else "Synthetic test input") for f in definition["inputFields"]}


class UniversalWorkflowTests(unittest.TestCase):
    def make(self, d=None):
        d = d or DEFS[0]
        return p.initialize(d, "test-run", "Test objective", sample(d), "Owner confirms synthetic test")

    def action(self, s, action, **kw):
        return p.mutation(s, action, s["revision"], **kw)

    def test_all_fifteen_domains(self):
        self.assertEqual(len(DEFS), 15)
        for d in DEFS:
            with self.subTest(pipeline=d["id"]):
                s = self.make(d)
                changes = [{"step": v["id"], "agent": p.AGENTS[i % len(p.AGENTS)]} for i, v in enumerate(d["stages"])]
                s = self.action(s, "assign", changes=changes)
                self.assertEqual(s["revision"], 2)
                self.assertEqual(self.action(s, "assign", changes=changes), s)
                pending = {v["id"]: v for v in d["stages"]}
                while pending:
                    id, spec = next((id, spec) for id, spec in pending.items() if all(s["steps"][dep]["state"] == "done" for dep in spec["dependsOn"]))
                    agent = s["steps"][id]["agent"]
                    if spec["approvalRequired"]:
                        with self.assertRaises(p.PipelineError):
                            self.action(s, "claim", step=id, agent=agent)
                        s = self.action(s, "approve", step=id, quote="Owner approves this scoped stage")
                    s = self.action(s, "claim", step=id, agent=agent)
                    report = "Synthetic evidence for " + id
                    s = self.action(s, "complete", step=id, agent=agent, report=report)
                    self.assertEqual(s["steps"][id]["report_sha256"], hashlib.sha256(report.encode()).hexdigest())
                    pending.pop(id)
                self.assertTrue(all(v["state"] == "done" for v in s["steps"].values()))

    def test_reserved_structural_names_rejected(self):
        d = DEFS[0]
        for name in ("constructor", "prototype", "__proto__"):
            with self.subTest(name=name):
                with self.assertRaises(p.PipelineError):
                    p.initialize(d, name, "Objective", sample(d), "Quote")

    def test_optional_opaque_creation_instance_contract(self):
        legacy = self.make()
        self.assertNotIn("creation_instance", legacy)
        marker = "0123456789abcdef" * 2
        d = DEFS[0]
        state = p.initialize(d, "test-run", "Test objective", sample(d),
                             "Owner confirms synthetic test", creation_instance=marker)
        self.assertEqual(state["creation_instance"], marker)
        step = next(s for s in d["stages"] if not s["dependsOn"])
        sid = step["id"]
        for bad in ("", "a"*31, "a"*33, "A"*32, "g"*32, "a"*32+"\n", 7, {}, [], True):
            with self.subTest(bad=bad):
                with self.assertRaises(p.PipelineError):
                    p.initialize(d, "test-run", "Objective", sample(d), "Quote", creation_instance=bad)
        for bad in (None, "", "a"*31, "A"*32, "g"*32, 7, {}):
            with self.subTest(invalid_state=bad):
                with self.assertRaises(p.PipelineError):
                    p.validate_state(dict(state, creation_instance=bad))
        with self.assertRaises(p.PipelineError):
            p.validate_state(dict(state, creator_email="synthetic@example.invalid"))
        for before in (legacy, state):
            with self.assertRaises(p.PipelineError):
                self.action(before, "assign", changes=[{"step":sid,"agent":"Muse"}], creation_instance=marker)
            updated = self.action(before, "assign", changes=[{"step":sid,"agent":"Muse"}])
            self.assertEqual(updated.get("creation_instance"), before.get("creation_instance"))
            self.assertEqual("creation_instance" in updated, "creation_instance" in before)
            self.assertEqual(self.action(updated, "assign", changes=[{"step":sid,"agent":"Muse"}]), updated)
        state = self.action(state, "assign", changes=[{"step":sid,"agent":"Muse"}])
        if step["approvalRequired"]:
            state = self.action(state, "approve", step=sid, quote="Owner approves")
        state = self.action(state, "claim", step=sid, agent="Muse")
        state = self.action(state, "release", step=sid, agent="Muse")
        if step["approvalRequired"]:
            state = self.action(state, "approve", step=sid, quote="Owner reapproves")
        state = self.action(state, "claim", step=sid, agent="Muse")
        state = self.action(state, "complete", step=sid, agent="Muse", report="Evidence")
        self.assertEqual(state["creation_instance"], marker)
        self.assertTrue(all("creation_instance" not in event for event in state["events"]))

    def test_local_cli_legacy_init_and_marked_run_preservation(self):
        marker="0123456789abcdef"*2
        d=DEFS[0]
        step=next(v["id"] for v in d["stages"] if not v["dependsOn"])
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/"pipelines").mkdir()
            (root/"pipelines/catalog.json").write_bytes(CATALOG.read_bytes())
            cli=[sys.executable,str(ROOT/"scripts/pipelines.py"),"--root",tmp]
            def run(command,name,*args):
                result=subprocess.run(cli+[command,"--pipeline",d["id"],"--run",name,*args],text=True,capture_output=True)
                self.assertEqual(result.returncode,0,result.stderr)
                return json.loads(result.stdout)
            legacy=run("init","legacy","--objective","Synthetic","--inputs",json.dumps(sample(d)),"--quote","Owner confirms","--confirmed","--public-safe")
            self.assertNotIn("creation_instance",legacy)
            # Model an already-verified browser-created run on local disk.
            marked=p.initialize(d,"marked","Synthetic",sample(d),"Owner confirms",creation_instance=marker)
            p.save_json(root/"pipeline-runs"/d["id"]/"marked"/"state.json",marked)
            assigned=run("assign","marked","--expect-revision","1","--confirmed","--changes",json.dumps([{"step":step,"agent":"Muse"}]))
            self.assertEqual(assigned["creation_instance"],marker)
            self.assertEqual(run("status","marked")["creation_instance"],marker)

    def test_legacy_muse_journal_and_new_writes(self):
        s = self.make()
        step = next(x["id"] for x in s["definition"]["stages"] if not x["dependsOn"])
        old = p.mutation(s, "assign", 1, recorded=True, changes=[{"step":step,"agent":"Muse/Subhajit"}])
        self.assertEqual(old["steps"][step]["agent"], "Muse/Subhajit")
        self.assertEqual(self.action(old,"assign",changes=[{"step":step,"agent":"Muse"}]),old)
        spec = next(x for x in s["definition"]["stages"] if x["id"]==step)
        if spec["approvalRequired"]:
            old=self.action(old,"approve",step=step,quote="Owner confirms")
        before=copy.deepcopy(old)
        claimed=self.action(old,"claim",step=step,agent="Muse")
        self.assertEqual(old,before)
        self.assertEqual(claimed["events"][:-1],before["events"])
        self.assertEqual(claimed["events"][-1]["agent"],"Muse")
        self.assertEqual(claimed["steps"][step]["agent"],"Muse/Subhajit")
        with self.assertRaises(p.PipelineError):
            self.action(old,"claim",step=step,agent="Subhajit")
        new=self.action(s,"assign",changes=[{"step":step,"agent":"Muse/Subhajit"}])
        self.assertEqual(new["steps"][step]["agent"],"Muse")

    def test_invalid_batch_atomic_and_revision(self):
        s = self.make()
        id = next(iter(s["steps"]))
        original = copy.deepcopy(s)
        for changes in (
            [{"step": id, "agent": "ChatGPT"}, {"step": "missing", "agent": "Claude"}],
            [{"step": id, "agent": "ChatGPT"}, {"step": id, "agent": "Claude"}],
            [{"step": id, "agent": "Unknown"}],
        ):
            with self.assertRaises(p.PipelineError):
                self.action(s, "assign", changes=changes)
            self.assertEqual(s, original)
        with self.assertRaises(p.PipelineError):
            p.mutation(s, "assign", 0, changes=[{"step": id, "agent": "ChatGPT"}])
        with self.assertRaises(p.PipelineError):
            self.action(s, "claim", step=id, agent="ChatGPT")

    def test_gates_assignment_and_digest(self):
        d = copy.deepcopy(DEFS[0])
        d["stages"][0]["approvalRequired"] = True
        s = self.make(d)
        id = d["stages"][0]["id"]
        s = self.action(s, "assign", changes=[{"step": id, "agent": "ChatGPT"}])
        with self.assertRaises(p.PipelineError): self.action(s, "claim", step=id, agent="ChatGPT")
        s = self.action(s, "approve", step=id, quote="Approved")
        s = self.action(s, "assign", changes=[{"step": id, "agent": "Claude"}])
        self.assertNotIn(id, s["approvals"])
        with self.assertRaises(p.PipelineError): self.action(s, "claim", step=id, agent="Claude")
        s = self.action(s, "approve", step=id, quote="Reapproved")
        with self.assertRaises(p.PipelineError): self.action(s, "claim", step=id, agent="ChatGPT")
        s = self.action(s, "claim", step=id, agent="Claude")
        with self.assertRaises(p.PipelineError): self.action(s, "assign", changes=[{"step": id, "agent": None}])
        with self.assertRaises(p.PipelineError): self.action(s, "complete", step=id, agent="Claude", report="")
        t = copy.deepcopy(s)
        t["definition"]["label"] = "Tampered"
        with self.assertRaises(p.PipelineError): p.validate_state(t)
        with self.assertRaises(p.PipelineError):
            p.initialize(d, "../escape", "Objective", sample(d), "Approved")

    def test_release_claim_requires_correct_agent_and_new_gate(self):
        d = copy.deepcopy(DEFS[0]); d["stages"][0]["approvalRequired"] = True
        s = self.make(d); id = d["stages"][0]["id"]
        s = self.action(s, "assign", changes=[{"step": id, "agent": "ChatGPT"}])
        with self.assertRaises(p.PipelineError):
            self.action(s, "release", step=id, agent="ChatGPT")
        s = self.action(s, "approve", step=id, quote="Owner confirms scoped work")
        s = self.action(s, "claim", step=id, agent="ChatGPT")
        with self.assertRaises(p.PipelineError):
            self.action(s, "release", step=id, agent="Claude")
        with self.assertRaises(p.PipelineError):
            p.mutation(s, "release", s["revision"] - 1, step=id, agent="ChatGPT")
        before = copy.deepcopy(s)
        s = self.action(s, "release", step=id, agent="ChatGPT")
        self.assertEqual(s["revision"], before["revision"] + 1)
        self.assertEqual(s["steps"][id], {"state": "pending", "agent": "ChatGPT"})
        self.assertNotIn(id, s["approvals"])
        self.assertEqual(s["events"][-1], {"revision": s["revision"], "action": "release", "step": id, "agent": "ChatGPT"})
        self.assertEqual(s["events"][:-1], before["events"])
        with self.assertRaises(p.PipelineError):
            self.action(s, "claim", step=id, agent="ChatGPT")
        s = self.action(s, "approve", step=id, quote="Owner reapproves")
        s = self.action(s, "claim", step=id, agent="ChatGPT")
        s = self.action(s, "complete", step=id, agent="ChatGPT", report="Verified report")
        with self.assertRaises(p.PipelineError):
            self.action(s, "release", step=id, agent="ChatGPT")

    def test_cross_scope_same_run_name(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / "pipelines").mkdir()
            (root / "pipelines/catalog.json").write_bytes(CATALOG.read_bytes())
            cli = [sys.executable, str(ROOT / "scripts/pipelines.py"), "--root", tmp]
            def invoke(args, code=0):
                r = subprocess.run(cli + args, text=True, capture_output=True)
                self.assertEqual(r.returncode, code, r.stderr)
                return json.loads(r.stdout) if code == 0 else None
            a, b = DEFS[0], DEFS[1]
            for d in (a,b):
                invoke(["init","--pipeline",d["id"],"--run","same","--objective","Synthetic","--inputs",json.dumps(sample(d)),"--quote","Owner confirms","--public-safe","--confirmed"])
            def state(d):
                return root / "pipeline-runs" / d["id"] / "same" / "state.json"
            snapshot = state(b).read_bytes()
            id = a["stages"][0]["id"]
            scope = ["--pipeline",a["id"],"--run","same"]
            invoke(["assign",*scope,"--expect-revision","1","--confirmed","--changes",json.dumps([{"step":id,"agent":"ChatGPT"}])])
            invoke(["claim",*scope,"--expect-revision","2","--confirmed","--step",id,"--agent","ChatGPT"])
            invoke(["release",*scope,"--expect-revision","3","--confirmed","--step",id,"--agent","ChatGPT"])
            self.assertEqual(state(b).read_bytes(),snapshot)
            state(a).write_bytes(snapshot)
            invoke(["status",*scope], code=2)

    def test_invalid_custom_definition(self):
        d = copy.deepcopy(DEFS[0])
        d["stages"][0]["dependsOn"] = [d["stages"][-1]["id"]]
        with self.assertRaises(p.PipelineError):
            p.validate_definition(d)

    def test_entrypoint_persistence_report_and_path(self):
        d = DEFS[0]
        id = d["stages"][0]["id"]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "pipelines").mkdir()
            (root / "pipelines/catalog.json").write_bytes(CATALOG.read_bytes())
            cli = [sys.executable, str(ROOT / "scripts/pipelines.py"), "--root", tmp]
            scope = ["--pipeline", d["id"], "--run", "fixture-run"]
            def run(*args, ok=True):
                r = subprocess.run(cli + list(args), text=True, capture_output=True)
                if ok:
                    self.assertEqual(r.returncode, 0, r.stderr)
                    return json.loads(r.stdout)
                self.assertEqual(r.returncode, 2, r.stdout)
            self.assertEqual(len(run("list")), 15)
            for retired in ("knowledge", "business-intelligence", "social-media", "seo", "localization", "productivity"):
                # Synthetic historical state remains readable; cannot mutate or recreate it.
                historic = copy.deepcopy(d); historic["id"] = retired
                historic_state = p.initialize(historic, "fixture-run", "Historical record", sample(historic), "Owner confirmed")
                historic_path = root / "pipeline-runs" / retired / "fixture-run" / "state.json"
                p.save_json(historic_path, historic_state)
                before = historic_path.read_bytes()
                historic_scope = ["--pipeline", retired, "--run", "fixture-run"]
                self.assertEqual(run("status", *historic_scope), historic_state)
                run("assign", *historic_scope, "--expect-revision", "1", "--confirmed", "--changes", json.dumps([{"step": id, "agent": "ChatGPT"}]), ok=False)
                self.assertEqual(historic_path.read_bytes(), before)
                run("init", "--pipeline", retired, "--run", "new-run", "--objective", "Fixture", "--inputs", json.dumps(sample(historic)), "--quote", "Owner confirms", "--confirmed", "--public-safe", ok=False)
                self.assertFalse((historic_path.parent.parent / "new-run").exists())
            run("init", *scope, "--objective", "Fixture", "--inputs", json.dumps(sample(d)), "--quote", "Owner confirms", ok=False)
            run("init", *scope, "--objective", "Fixture", "--inputs", json.dumps(sample(d)), "--quote", "Owner confirms", "--confirmed", ok=False)
            run("init", *scope, "--objective", "Fixture", "--inputs", json.dumps(sample(d)), "--quote", "Owner confirms", "--confirmed", "--public-safe")
            run("assign", *scope, "--expect-revision", "1", "--confirmed", "--changes", json.dumps([{"step": id, "agent": "ChatGPT"}]))
            run("claim", *scope, "--expect-revision", "2", "--confirmed", "--step", id, "--agent", "ChatGPT")
            report = root / "draft.md"
            report.write_text("Verified synthetic fixture\n", encoding="utf-8")
            run("complete", *scope, "--expect-revision", "3", "--confirmed", "--step", id, "--agent", "ChatGPT", "--report", str(report), "--public-safe")
            s = run("status", *scope)
            self.assertEqual(s["revision"], 4)
            stored = root / "pipeline-runs" / d["id"] / "fixture-run" / "reports" / (id + ".md")
            self.assertEqual(stored.read_bytes(), report.read_bytes())
            stored.write_text("tampered")
            run("status", *scope, ok=False)
            run("status", "--pipeline", "../video", "--run", "fixture-run", ok=False)
            c = copy.deepcopy(d); c["id"] = "custom-example"
            for stage in c["stages"]: stage["approvalRequired"] = True
            custom = root / "custom.json"; custom.write_text(json.dumps(c))
            self.assertFalse(run("validate-definition", "--file", str(custom))["registered"])
            custom_scope = ["--pipeline", "builder", "--run", "custom-fixture"]
            custom_state = run("init", *custom_scope, "--objective", "Custom task", "--inputs", json.dumps(sample(c)), "--definition", str(custom), "--quote", "Owner confirms custom", "--confirmed", "--public-safe")
            self.assertEqual(custom_state["pipeline"], "builder")
            self.assertEqual(custom_state["definition"]["id"], "custom-example")
            run("assign", *custom_scope, "--expect-revision", "1", "--confirmed", "--changes", json.dumps([{"step": id, "agent": "ChatGPT"}]))
            run("claim", *custom_scope, "--expect-revision", "2", "--confirmed", "--step", id, "--agent", "ChatGPT", ok=False)
            run("approve", *custom_scope, "--expect-revision", "2", "--confirmed", "--step", id, "--quote", "Owner approved stage", "--public-safe")
            run("claim", *custom_scope, "--expect-revision", "3", "--confirmed", "--step", id, "--agent", "ChatGPT")
            run("complete", *custom_scope, "--expect-revision", "4", "--confirmed", "--step", id, "--agent", "ChatGPT", "--report", str(report), "--public-safe")
            self.assertEqual(run("status", *custom_scope)["steps"][id]["state"], "done")


if __name__ == "__main__":
    unittest.main()
