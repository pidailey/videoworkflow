"""Synthetic private issuer regression; no provider, server or account calls."""
import base64
import contextlib
from datetime import datetime, timezone
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from orchestrator import issuer
from scripts import workflow as wf, assignment_policy as policy

ROOT = Path(__file__).resolve().parents[1]
ACCOUNT = "synthetic-issuer-account"
SECRET = "11" * 32
QUOTE = "Synthetic administrator reviews the exact new assignment."
STAMP = 1000


class IssuerTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "repo"
        self.root.mkdir()
        for name in ("workflow.json", "AGENTS.md", "scripts/workflow.py",
                     "scripts/assignment_policy.py", "scripts/style_manifest.py","scripts/canonical_repo.py","scripts/native_formats.py","scripts/short_contract.py","scripts/long_contract.py","scripts/clip_contract.py","orchestrator/CLIP_MASTER.md"):
            dest = self.root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, dest)
        self.assertEqual(self.controller("init", "--format", "clip", "--topic", "Synthetic topic", "--owner-authorized",
                                        "--quote", "Synthetic authorization for init"), 0)
        self.git("init", "-b", "main")
        self.git("config", "user.name", "Synthetic")
        self.git("config", "user.email", "fixture@example.invalid")
        self.git("add", ".")
        self.git("commit", "-m", "synthetic source")
        self.head = self.git("rev-parse", "HEAD").strip()
        self.receipt = Path(tmp.name) / "receipt"
        self.profile = {"channel": "synthetic", "orchestration_account_id": ACCOUNT,
                        "workers": ["Muse"], "adapters": {
                            "worker.Muse": ["/synthetic/approved-worker"]},
                        "issuer_models": {"Muse": ["fixture-model"]}}
        self.probe = {"agent": "Muse", "model": "fixture-model", "level": "reasoning",
                      "steps": ["01-autoclip"], "tools": [], "at": datetime.fromtimestamp(
                          STAMP - 10, timezone.utc).isoformat(), "connected": True,
                      "authorized": True, "remaining": 2, "cost_usd": 0}
        self.approvals = []

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, text=True,
                                       stderr=subprocess.PIPE)

    def controller(self, command, *args):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return wf.main(["--root", str(self.root), command, "--run", "fixture", *args])

    def authority(self, scope):
        self.approvals.append(scope)
        # Synthetic fixture implements trusted resolver boundary; no production
        # adapter is configured from this test or exported to the repository.
        return {**scope, "access": "full", "status": "approved", "confirmed": True,
                "account_revision": 2, "selection_revision": 1, "authorized_until": STAMP + 120}

    def issue(self, authority=None, **overrides):
        args = dict(root=self.root, run_name="fixture", step_id="01-autoclip",
                    agent_id="Muse", expected_head=self.head, expected_revision=1,
                    quote=QUOTE, profile=self.profile, read_authorization=authority or self.authority)
        args.update(overrides)
        return issuer.issue_controller_receipt(**args)

    def test_real_native_controller_accepts_exact_private_receipt(self):
        with patch.dict(os.environ, {"ORCHESTRATION_AUTH_SECRET": SECRET,
                                    "ORCHESTRATION_ACCOUNT_ID": ACCOUNT}), \
             patch("time.time", return_value=STAMP), \
             patch("pidailey.operations.adapter", return_value=self.probe) as adapter:
            token = self.issue()
            adapter.assert_called_once_with(self.profile, "worker.Muse",
                                            {"action": "probe", "agent": "Muse"})
            self.assertEqual(len(self.approvals), 2)
            self.assertEqual(self.approvals[0], self.approvals[1])
            payload = token.split(".")[0]
            claim = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            self.assertEqual(set(claim), policy.FIELDS)
            self.assertEqual(claim["aud"], policy.AUDIENCE)
            self.assertEqual(claim["exp"], STAMP + 120)
            self.receipt.write_text(token)
            code = self.controller("assign", "--step", "01-autoclip", "--agent", "Muse",
                                   "--expect-head", self.head, "--expect-revision", "1",
                                   "--owner-authorized", "--quote", QUOTE,
                                   "--receipt-file", str(self.receipt))
            self.assertEqual(code, 0)
            self.assertEqual(wf.Run(self.root, "fixture").load().steps["01-autoclip"]["agent"], "Muse")
            state = (self.root / "runs/fixture/state.json").read_text()
            for marker in (token, SECRET, ACCOUNT):
                self.assertNotIn(marker, state)
            with self.assertRaises(issuer.IssuerDenied):
                self.issue()  # exact current head is now dirty / stale

    def test_invalid_or_downgraded_admin_no_receipt(self):
        with patch.dict(os.environ, {"ORCHESTRATION_AUTH_SECRET": SECRET,
                                     "ORCHESTRATION_ACCOUNT_ID": ACCOUNT}), \
             patch("time.time", return_value=STAMP), \
             patch("pidailey.operations.adapter", return_value=self.probe) as probe:
            for edits in ({"access": "read_only"}, {"access": "none"},
                          {"status": "pending"}, {"status": "revoked"},
                          {"confirmed": False}, {"account_id": "wrong"},
                          {"agent_id": "Claude"}, {"source_revision": 2},
                          {"owner_quote_sha256": "f" * 64}, {"authorized_until": 999},
                          {"selection_revision": True}):
                with self.subTest(edits=edits), self.assertRaises(issuer.IssuerDenied):
                    self.issue(lambda scope: {**self.authority(scope), **edits})
            probe.assert_not_called()
            n = 0
            def revoked(scope):
                nonlocal n
                n += 1
                record = self.authority(scope)
                if n == 2:
                    record["access"] = "read_only"
                return record
            with self.assertRaises(issuer.IssuerDenied):
                self.issue(revoked)
            self.assertEqual(n, 2)
            probe.assert_called_once()

    def test_wrong_model_steps_cost_quota_or_stale_denied(self):
        with patch.dict(os.environ, {"ORCHESTRATION_AUTH_SECRET": SECRET,
                                     "ORCHESTRATION_ACCOUNT_ID": ACCOUNT}), \
             patch("time.time", return_value=STAMP):
            bad = ({"agent": "Claude"}, {"model": "unapproved"}, {"steps": ["02-upload"]},
                   {"level": "standard"}, {"cost_usd": 0.01}, {"cost_usd": False},
                   {"remaining": True}, {"remaining": 0}, {"remaining": 0.5},
                   {"remaining": float("nan")}, {"connected": False},
                   {"authorized": False}, {"at": "1970-01-01T00:00:00+00:00"},
                   {"at": "invalid"}, {"steps": ["01-autoclip", "fake"]})
            for edits in bad:
                with self.subTest(edits=edits), \
                     patch("pidailey.operations.adapter", return_value={**self.probe, **edits}), \
                     self.assertRaises(issuer.IssuerDenied):
                    self.issue()
            self.profile["steps"] = {"01-autoclip": {"tools": ["research"]}}
            with patch("pidailey.operations.adapter", return_value=self.probe), \
                 self.assertRaises(issuer.IssuerDenied):
                self.issue()

    def test_missing_configuration_no_provider_probe_or_receipt(self):
        with patch.dict(os.environ, {"ORCHESTRATION_AUTH_SECRET": SECRET,
                                     "ORCHESTRATION_ACCOUNT_ID": ACCOUNT}), \
             patch("time.time", return_value=STAMP), \
             patch("pidailey.operations.adapter") as probe:
            for edits in ({"profile": {}}, {"profile": {**self.profile, "orchestration_account_id": "wrong"}},
                          {"read_authorization": None}, {"expected_head": "f" * 40},
                          {"expected_revision": 2}, {"step_id": "bogus"},
                          {"agent_id": "Unassigned"}, {"quote": ""}):
                with self.subTest(edits=edits), self.assertRaises(issuer.IssuerDenied):
                    self.issue(**edits)
            with patch.dict(os.environ, {"ORCHESTRATION_AUTH_SECRET": ""}), \
                 self.assertRaises(issuer.IssuerDenied):
                self.issue()
            probe.assert_not_called()

    def test_source_changed_during_probe_denied(self):
        def changed(*args):
            (self.root / "AGENTS.md").write_text("Synthetic changed source")
            return self.probe
        with patch.dict(os.environ, {"ORCHESTRATION_AUTH_SECRET": SECRET,
                                     "ORCHESTRATION_ACCOUNT_ID": ACCOUNT}), \
             patch("time.time", return_value=STAMP), \
             patch("pidailey.operations.adapter", side_effect=changed), \
             self.assertRaises(issuer.IssuerDenied):
            self.issue()


if __name__ == "__main__":
    unittest.main()
