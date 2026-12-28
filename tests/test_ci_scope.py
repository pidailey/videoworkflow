"""Exact-parent CI classification; synthetic local Git only."""
from pathlib import Path
import subprocess
import shutil
import tempfile
import unittest
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "console/scripts"))
from ci_scope import run_only, classify


class CIScopeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-b", "main")
        self.git("config", "user.email", "fixture@example.invalid")
        self.git("config", "user.name", "Synthetic CI fixture")
        self.write("runs/fixture/state.json", "{}")
        self.write("runs/fixture/artifacts.json", "{}")
        self.write("scripts/workflow.py", "code")
        for path in ("sdk/src/pidailey_workflow/cli.py", "sdk/tests/test_client.py",
                     "sdk/pyproject.toml", "portal/worker/page.js", "portal/worker/auth.js",
                     "console/worker/studio-client.js", "console/worker/scoped-poll.js",
                     "portal/worker/scoped-poll.js", "console/worker/index.js",
                     "console/scripts/ci_scope.py", "docs/production.md", "AGENTS.md"):
            self.write(path, "original")
        self.before = self.commit()

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, stderr=subprocess.DEVNULL).decode().strip()

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def commit(self):
        self.git("add", ".")
        self.git("commit", "-m", "Synthetic fixture")
        return self.git("rev-parse", "HEAD")

    def env(self, head, before=None, **changes):
        return {"GITHUB_EVENT_NAME": "push", "GITHUB_REF": "refs/heads/main",
                "GITHUB_REPOSITORY": "pidailey/videoworkflow", "GITHUB_REPOSITORY_ID": "1510420184",
                "GITHUB_REPOSITORY_OWNER_ID": "316597086", "GITHUB_SHA": head,
                "PIDAILEY_PREVIOUS_HEAD": before or self.before,
                "PIDAILEY_PUSH_FORCED": "false", "PIDAILEY_PUSH_DELETED": "false",
                "PIDAILEY_PUSH_CREATED": "false", **changes}

    def test_actual_run_metadata_and_report_changes(self):
        self.write("runs/fixture/state.json", '{"revision":2}')
        self.write("runs/fixture/01-research.md", "Synthetic report")
        self.write("runs/new/artifacts.json", "[]")
        (self.root / "runs/fixture/artifacts.json").unlink()
        head = self.commit()
        self.assertTrue(run_only(self.root, self.env(head)))
        self.assertTrue(run_only(self.root, self.env(head, GITHUB_REPOSITORY="pidailey/workflow")))
        self.assertFalse(run_only(self.root, self.env(head, GITHUB_REPOSITORY="pidailey/workflow", GITHUB_REPOSITORY_ID="0")))

    def test_two_commit_shallow_checkout_proves_direct_parent(self):
        self.write("runs/fixture/state.json", '{"revision":2}')
        head = self.commit()
        checkout = self.root.parent / (self.root.name + "-shallow")
        self.addCleanup(shutil.rmtree,checkout,True)
        subprocess.run(["git","clone","--depth","2",self.root.resolve().as_uri(),str(checkout)],
                       check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        self.assertTrue(run_only(checkout,self.env(head)))

    def test_code_or_unrecognized_run_assets_require_full_ci(self):
        self.write("runs/fixture/state.json", '{"revision":2}')
        self.write("scripts/workflow.py", "changed code")
        head = self.commit()
        self.assertFalse(run_only(self.root, self.env(head)))
        self.write("runs/fixture/motion/render.mjs", "render code")
        self.assertFalse(run_only(self.root, self.env(self.commit(), before=head)))

    def test_forged_ambiguous_or_multi_commit_context_fails_closed(self):
        self.write("runs/fixture/state.json", "revision 2")
        h = self.commit()
        self.assertTrue(run_only(self.root, self.env(h)))
        for change in ({"GITHUB_EVENT_NAME": "pull_request"},
                       {"GITHUB_REF": "refs/heads/other"},
                       {"PIDAILEY_PUSH_FORCED": "true"},
                       {"PIDAILEY_PUSH_CREATED": "true"},
                       {"PIDAILEY_PUSH_DELETED": "true"},
                       {"GITHUB_REPOSITORY_ID": "0"},
                       {"GITHUB_REPOSITORY_OWNER_ID": "0"},
                       {"GITHUB_SHA": "e" * 40},
                       {"PIDAILEY_PREVIOUS_HEAD": "0" * 40}):
            with self.subTest(change=change):
                self.assertFalse(run_only(self.root, self.env(h) | change))
        self.write("runs/fixture/state.json", "revision 3")
        self.assertFalse(run_only(self.root, self.env(self.commit())))

    def test_nonregular_or_root_metadata_is_not_run_lane(self):
        self.write("runs/README.md", "not production run data")
        h = self.commit()
        self.assertFalse(run_only(self.root, self.env(h)))
        p = self.root / "runs/fixture/state.json"
        p.unlink()
        p.symlink_to("../../scripts/workflow.py")
        self.assertFalse(run_only(self.root, self.env(self.commit(), before=h)))

    def test_selected_existing_file_scopes(self):
        before = self.before
        for paths, expected in [
            (["sdk/src/pidailey_workflow/cli.py", "sdk/tests/test_client.py"], "sdk"),
            (["portal/worker/page.js"], "portal_ui"),
            (["console/worker/studio-client.js"], "console_ui"),
            (["console/worker/scoped-poll.js", "portal/worker/scoped-poll.js"], "frontend_ui"),
            (["docs/production.md"], "docs"),
            (["runs/fixture/state.json"], "run"),
            (["sdk/src/pidailey_workflow/cli.py", "portal/worker/page.js"], "full"),
            (["portal/worker/page.js", "runs/fixture/state.json"], "full"),
            (["portal/worker/auth.js"], "full"),
            (["console/worker/index.js"], "full"),
            (["sdk/pyproject.toml"], "full"),
            (["console/scripts/ci_scope.py"], "full"),
            (["AGENTS.md"], "full"),
        ]:
            with self.subTest(paths=paths):
                for path in paths: self.write(path, "modified " + before)
                head = self.commit()
                self.assertEqual(classify(self.root, self.env(head, before=before)), expected)
                before = head

    def test_nonrun_new_removed_and_executable_mode_are_full(self):
        self.write("sdk/src/pidailey_workflow/new_module.py", "new")
        head = self.commit()
        self.assertEqual(classify(self.root, self.env(head)), "full")
        (self.root / "portal/worker/page.js").unlink()
        next_head = self.commit()
        self.assertEqual(classify(self.root, self.env(next_head, before=head)), "full")
        # Explicit staged mode change with regular source at old HEAD.
        executable = self.root / "console/worker/studio-client.js"
        executable.chmod(0o755)
        head = self.commit()
        self.assertEqual(classify(self.root, self.env(head, before=next_head)), "full")

    def test_universal_run_exact_parent_and_mixed_fail_closed(self):
        self.write("pipeline-runs/research/run-a/state.json", "{}")
        self.write("pipeline-runs/research/run-a/reports/outline.md", "report")
        head = self.commit()
        self.assertEqual(classify(self.root, self.env(head)), "universal_run")
        self.write("pipeline-runs/research/run-a/state.json", '{"revision":2}')
        self.write("runs/fixture/state.json", "new video state")
        mixed = self.commit()
        self.assertEqual(classify(self.root, self.env(mixed, before=head)), "full")
        self.write("pipeline-runs/research/run-a/reports/outline.md", "changed")
        self.write("pipeline-runs/research/run-a/execute.py", "not a report")
        malformed = self.commit()
        self.assertEqual(classify(self.root, self.env(malformed, before=mixed)), "full")
        self.write("pipeline-runs/research/run-a/state.json", "latest")
        self.write("scripts/workflow.py", "code changed")
        code = self.commit()
        self.assertEqual(classify(self.root, self.env(code, before=malformed)), "full")
        self.write("pipeline-runs/research/run-a/reports/outline.md", "latest")
        path = self.root / "pipeline-runs/research/run-a/reports/outline.md"
        path.chmod(0o755)
        self.assertEqual(classify(self.root, self.env(self.commit(), before=code)), "full")

    def test_universal_run_bad_identifier_and_delete_scope(self):
        self.write("pipeline-runs/research/run-a/state.json", "{}")
        head = self.commit()
        (self.root / "pipeline-runs/research/run-a/state.json").unlink()
        removed = self.commit()
        self.assertEqual(classify(self.root, self.env(removed, before=head)), "universal_run")
        self.write("pipeline-runs/research/constructor/state.json", "{}")
        bad = self.commit()
        self.assertEqual(classify(self.root, self.env(bad, before=removed)), "full")
        self.write("pipeline-runs/research/UPPER/state.json", "{}")
        self.assertEqual(classify(self.root, self.env(self.commit(), before=bad)), "full")

    def test_manual_full_and_ambiguous_narrow_context(self):
        self.write("portal/worker/page.js", "new ui")
        head = self.commit()
        self.assertEqual(classify(self.root, self.env(head)), "portal_ui")
        self.assertEqual(classify(self.root, self.env(head, GITHUB_EVENT_NAME="workflow_dispatch")), "full")
        self.assertEqual(classify(self.root, self.env(head, GITHUB_EVENT_NAME="pull_request")), "full")
        self.assertEqual(classify(self.root, self.env(head, PIDAILEY_PUSH_FORCED="true")), "full")



if __name__ == "__main__":
    unittest.main()
