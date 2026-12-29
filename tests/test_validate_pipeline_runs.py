"""Synthetic Git exact-parent fixtures; never mutates provider or live repo."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pipelines import initialize, mutation, PipelineError
import validate_pipeline_runs as validator
from validate_pipeline_runs import validate

D = {"id": "research", "label": "Research", "description": "Fixture",
     "objectiveLabel": "Question", "inputFields": [], "metrics": [],
     "stages": [{"id": "research", "label": "Research", "role": "Analyst",
                 "deliverable": "Evidence", "dependsOn": [], "approvalRequired": True}]}


class ValidatePipelineRunsTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-b", "main")
        self.git("config", "user.email", "fixture@example.invalid")
        self.git("config", "user.name", "Synthetic CI fixture")
        self.write("pipelines/catalog.json", json.dumps({"pipelines": [D]}))
        self.base = self.commit()
        self.run = "pipeline-runs/research/run-a/"
        self.state = initialize(D, "run-a", "Objective", {}, "User authorized")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, stderr=subprocess.DEVNULL).decode().strip()

    def write(self, name, text):
        p = self.root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")

    def commit(self):
        self.git("add", ".")
        self.git("commit", "-m", "Synthetic test")
        return self.git("rev-parse", "HEAD")

    def save(self):
        self.write(self.run + "state.json", json.dumps(self.state))
        return self.commit()

    def mutate(self, action, **fields):
        self.state = mutation(self.state, action, self.state["revision"], **fields)

    def full_run(self):
        h = self.save()
        self.assertEqual(validate(self.root, h, self.base), 1)
        events = [("assign", {"changes": [{"step": "research", "agent": "ChatGPT"}]}),
                  ("approve", {"step": "research", "quote": "Owner approves"}),
                  ("claim", {"step": "research", "agent": "ChatGPT"}),
                  ("complete", {"step": "research", "agent": "ChatGPT", "report": "Synthetic report"})]
        for action, fields in events:
            self.mutate(action, **fields)
            if action == "complete":
                self.write(self.run + "reports/research.md", fields["report"])
            new = self.save()
            self.assertEqual(validate(self.root, new, h), 1)
            h = new
        return h

    def test_batch_creation_reads_identical_pinned_catalog_once(self):
        for i in range(12):
            name = f"batch-{i}"
            item = initialize(D, name, "Objective", {}, "Owner authorized")
            self.write(f"pipeline-runs/research/{name}/state.json", json.dumps(item))
        head = self.commit()
        with patch.object(validator, "git", wraps=validator.git) as instrumented:
            self.assertEqual(validate(self.root, head, self.base), 12)
        catalog_reads = [c for c in instrumented.call_args_list
                         if c.args[1:2] == ("show",) and c.args[2].endswith(":pipelines/catalog.json")]
        self.assertEqual(len(catalog_reads), 1)
        self.assertEqual(validate(self.root, head, all_runs=True), 12)

    def test_retired_catalog_does_not_remap_historic_state_or_allow_new_mutation(self):
        old = dict(D, id="knowledge", label="Historical knowledge")
        self.write("pipelines/catalog.json", json.dumps({"pipelines": [D, old]}))
        self.commit()
        self.run = "pipeline-runs/knowledge/run-a/"
        self.state = initialize(old, "run-a", "Objective", {}, "Owner authorized")
        self.save()
        self.write("pipelines/catalog.json", json.dumps({"pipelines": [D]}))
        retired = self.commit()
        self.assertEqual(validate(self.root, retired, all_runs=True), 1)
        self.mutate("assign", changes=[{"step":"research","agent":"ChatGPT"}])
        changed = self.save()
        with self.assertRaisesRegex(PipelineError, "Unknown or retired pipeline"):
            validate(self.root, changed, retired)
        self.git("reset", "--hard", retired)
        new = initialize(old, "new-run", "Objective", {}, "Owner authorized")
        self.write("pipeline-runs/knowledge/new-run/state.json", json.dumps(new))
        created = self.commit()
        with self.assertRaisesRegex(PipelineError, "Unknown or retired pipeline"):
            validate(self.root, created, retired)

        self.git("reset", "--hard", retired)
        (self.root / (self.run + "state.json")).unlink()
        removed = self.commit()
        with self.assertRaisesRegex(PipelineError, "Unknown or retired pipeline"):
            validate(self.root, removed, retired)

    def test_release_replay_and_scope_rejection(self):
        h = self.save()
        for action, fields in [
            ("assign", {"changes": [{"step": "research", "agent": "ChatGPT"}]}),
            ("approve", {"step": "research", "quote": "Owner approves"}),
            ("claim", {"step": "research", "agent": "ChatGPT"}),
            ("release", {"step": "research", "agent": "ChatGPT"}),
            ("approve", {"step": "research", "quote": "Owner reapproves"}),
            ("claim", {"step": "research", "agent": "ChatGPT"}),
            ("complete", {"step": "research", "agent": "ChatGPT", "report": "Reclaimed report"})]:
            self.mutate(action, **fields)
            if action == "complete":
                self.write(self.run + "reports/research.md", fields["report"])
            new = self.save()
            self.assertEqual(validate(self.root, new, h), 1)
            h = new
        self.assertEqual(validate(self.root, h, all_runs=True), 1)
        self.write("pipeline-runs/software/run-a/state.json", json.dumps(self.state))
        bad = self.commit()
        with self.assertRaises(PipelineError):
            validate(self.root, bad, h)
        with self.assertRaises(PipelineError):
            validate(self.root, bad, all_runs=True)

    def test_creation_instance_exact_parent_and_recreation(self):
        first, second = "0123456789abcdef"*2, "fedcba9876543210"*2
        # Legacy and server-created states both replay correctly.
        for initial in (None, first):
            with self.subTest(initial=initial):
                self.git("reset", "--hard", self.base)
                self.state = initialize(D, "run-a", "Objective", {}, "User authorized", creation_instance=initial)
                created = self.save()
                self.assertEqual(validate(self.root, created, self.base), 1)
                self.assertEqual(validate(self.root, created, all_runs=True), 1)
                self.mutate("assign", changes=[{"step":"research","agent":"ChatGPT"}])
                updated = self.save()
                self.assertEqual(validate(self.root, updated, created), 1)
                self.assertEqual(validate(self.root, updated, all_runs=True), 1)
                # Forge a new otherwise valid journal revision with marker added,
                # removed, or changed. Replay alone is insufficient; exact-parent
                # metadata validation must reject all such changes.
                for replacement in ((first,) if initial is None else (None, second)):
                    self.git("reset", "--hard", updated)
                    self.state = json.loads((self.root/(self.run+"state.json")).read_text())
                    self.mutate("approve", step="research", quote="Owner approves")
                    if replacement is None:
                        del self.state["creation_instance"]
                    else:
                        self.state["creation_instance"] = replacement
                    bad=self.save()
                    with self.assertRaisesRegex(PipelineError,"Pinned creation instance changed"):
                        validate(self.root, bad, updated)
                # Full deletion is still legal. A separate later creation can
                # have its new marker (or legacy absence), not inherited identity.
                self.git("reset", "--hard", updated)
                (self.root/(self.run+"state.json")).unlink()
                deleted=self.commit()
                self.assertEqual(validate(self.root, deleted, updated), 1)
                self.state=initialize(D,"run-a","Objective",{},"User authorized",creation_instance=second)
                recreated=self.save()
                self.assertEqual(validate(self.root,recreated,deleted),1)
                self.assertEqual(validate(self.root,recreated,all_runs=True),1)

    def test_historical_alias_replay_preserves_journal_and_requires_new_name(self):
        self.save()
        self.mutate("assign", recorded=True, changes=[{"step":"research","agent":"Muse/Subhajit"}])
        h=self.save()
        self.assertEqual(validate(self.root,h,all_runs=True),1)
        self.mutate("approve",step="research",quote="Owner approves")
        new=self.save()
        self.assertEqual(validate(self.root,new,h),1)
        old=new
        self.mutate("claim",recorded=True,step="research",agent="Muse/Subhajit")
        forged=self.save()
        with self.assertRaises(PipelineError):
            validate(self.root,forged,old)
        self.git("reset","--hard",old)
        self.state=json.loads((self.root/(self.run+"state.json")).read_text())
        self.mutate("claim",step="research",agent="Muse")
        h=self.save()
        self.assertEqual(validate(self.root,h,old),1)
        self.assertEqual(validate(self.root,h,all_runs=True),1)
        self.assertEqual(self.state["events"][1]["changes"][0]["agent"],"Muse/Subhajit")
        self.assertEqual(self.state["events"][-1]["agent"],"Muse")

    def test_exact_run_and_full_delete(self):
        h = self.full_run()
        self.assertEqual(validate(self.root, h, all_runs=True), 1)
        (self.root / (self.run + "state.json")).unlink()
        (self.root / (self.run + "reports/research.md")).unlink()
        removed = self.commit()
        self.assertEqual(validate(self.root, removed, h), 1)
        self.assertEqual(validate(self.root, removed, all_runs=True), 0)

    def test_partial_deletion_and_report_tampering(self):
        h = self.full_run()
        self.write(self.run + "reports/research.md", "Tampered")
        tampered = self.commit()
        with self.assertRaises(PipelineError):
            validate(self.root, tampered, h)
        self.git("reset", "--hard", h)
        (self.root / (self.run + "reports/research.md")).unlink()
        partial = self.commit()
        with self.assertRaises(PipelineError):
            validate(self.root, partial, h)

    def test_journal_and_metadata_tampering(self):
        h = self.save()
        self.mutate("assign", changes=[{"step": "research", "agent": "ChatGPT"}])
        self.state["events"][-1]["changes"][0]["agent"] = "Gemini"
        bad = self.save()
        with self.assertRaises(PipelineError):
            validate(self.root, bad, h)
        with self.assertRaises(PipelineError):
            validate(self.root, bad, all_runs=True)

    def test_stale_definition_and_mixed_file(self):
        d = dict(D, description="Not reviewed catalog")
        self.state = initialize(d, "run-a", "Objective", {}, "User authorized")
        h = self.save()
        with self.assertRaises(PipelineError):
            validate(self.root, h, self.base)
        self.write("code.py", "other file")
        mixed = self.commit()
        with self.assertRaises(PipelineError):
            validate(self.root, mixed, h)


if __name__ == "__main__":
    unittest.main()
