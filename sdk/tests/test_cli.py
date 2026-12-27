"""Offline CLI tests: no real authentication, OTP or HTTP traffic."""

import contextlib
import io
import json
import unittest
from unittest.mock import Mock, patch

from pidailey_workflow import cli
from pidailey_workflow.errors import (
    AuthenticationError, InvalidCredentialsError, InvalidVerificationCodeError, ProtocolError, RateLimitError, RequestTimeoutError, TransportError,
)

EMAIL = "person@example.invalid"
PASSWORD = "synthetic password"
OTP = "012345"
CHALLENGE = "A" * 43
RUN = {"name": "demo", "format": "short", "steps": [{"id": "01-research", "state": "done", "agent": "Gemini"}]}
APPROVED = {"status": "approved", "access": "read_only", "email": EMAIL, "runs": [RUN]}
FULL = dict(APPROVED, access="full")
NONE = {"status": "approved", "access": "none", "email": EMAIL, "runs": []}
PENDING = {"status": "pending", "access": "none", "email": EMAIL, "runs": []}


class CLITests(unittest.TestCase):
    def invoke(self, args, client=None, inputs=(), secrets=()):
        out, err = io.StringIO(), io.StringIO()
        client = client or Mock()
        prompt_values = list(inputs[:1]) + list(secrets) + list(inputs[1:])
        with patch.object(cli, "WorkflowClient", return_value=client) as factory, \
                patch("builtins.input", side_effect=prompt_values + [EOFError]) as prompt, \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = cli.main(args)
        return rc, out.getvalue(), err.getvalue(), factory, prompt

    def test_banner_no_network(self):
        rc, out, err, factory, prompt = self.invoke([])
        self.assertEqual((rc, out, err), (0,
            "Installation complete.\nPython package created by Subhajit Maji.\n", ""))
        factory.assert_not_called()
        prompt.assert_not_called()

    def test_help_lists_commands_and_examples_without_network(self):
        rc, out, err, factory, prompt = self.invoke(["help"])
        self.assertEqual(rc, 0)
        for command in ("login", "readiness", "workspace", "list-runs", "status example-run", "run example-run", "assignments", "resources", "logout"):
            self.assertIn("pidailey-workflow " + command, out)
        self.assertIn("owner approval", out)
        factory.assert_not_called()
        prompt.assert_not_called()

    def test_pending_owner_approval_denies_every_operational_command(self):
        for command in (["login"], ["workspace"], ["list-runs"], ["status", "demo"], ["assignments"], ["resources"]):
            with self.subTest(command=command):
                client = Mock()
                client.begin_login.return_value = CHALLENGE
                client.workspace.return_value = PENDING
                rc, out, err, _, prompt = self.invoke(command, client, [EMAIL], [PASSWORD, OTP])
                self.assertEqual(rc, 1)
                self.assertIn("Owner approval is pending", err)
                self.assertNotIn("Signed in.", out)
                self.assertNotIn('"runs"', out)
                self.assertEqual(prompt.call_count, 3)
                client.workspace.assert_called_once_with()
                client.logout.assert_called_once_with()

    def test_interactive_permission_change_ends_session(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.side_effect = [APPROVED, PENDING]
        rc, out, err, _, prompt = self.invoke(
            ["login"], client, [EMAIL, "list-runs"], [PASSWORD, OTP]
        )
        self.assertEqual(rc, 1)
        self.assertIn("Owner approval is pending", err)
        self.assertEqual(prompt.call_count, 4)
        self.assertEqual(client.workspace.call_count, 2)
        client.logout.assert_called_once_with()

    def test_none_role_denies_every_operational_command(self):
        for command in (["login"], ["workspace"], ["list-runs"], ["run", "demo"], ["assignments"], ["resources"]):
            with self.subTest(command=command):
                client = Mock()
                client.begin_login.return_value = CHALLENGE
                client.workspace.return_value = NONE
                rc, out, err, _, prompt = self.invoke(command, client, [EMAIL], [PASSWORD, OTP])
                self.assertEqual(rc, 1)
                self.assertIn("not granted operational access", err)
                self.assertNotIn("Signed in.", out)
                self.assertNotIn('"runs"', out)
                self.assertEqual(prompt.call_count, 3)
                client.resources.assert_not_called()
                client.logout.assert_called_once_with()

    def test_assignments_and_run_alias_for_read_only(self):
        for command, expected in ((["assignments"], '"agent": "Gemini"'), (["run", "demo"], '"name": "demo"')):
            with self.subTest(command=command):
                client = Mock()
                client.begin_login.return_value = CHALLENGE
                client.workspace.return_value = APPROVED
                rc, out, err, *_ = self.invoke(command, client, [EMAIL], [PASSWORD, OTP])
                self.assertEqual(rc, 0)
                self.assertIn(expected, out)
                client.logout.assert_called_once_with()

    def test_read_only_resources_denied_before_fetch(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.return_value = APPROVED
        rc, out, err, *_ = self.invoke(["resources"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual(rc, 1)
        self.assertIn("Full access is required", err)
        client.resources.assert_not_called()
        client.logout.assert_called_once_with()

    def test_full_resources_calls_real_client_method(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.return_value = FULL
        client.resources.return_value = {"status": "pending"}
        rc, out, err, *_ = self.invoke(["resources"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual(rc, 0)
        self.assertIn('"status": "pending"', out)
        client.resources.assert_called_once_with()
        client.logout.assert_called_once_with()

    def test_interactive_full_to_read_only_denies_resources(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.side_effect = [FULL, APPROVED, APPROVED]
        rc, out, err, *_ = self.invoke(
            ["login"], client, [EMAIL, "resources", "assignments", "logout"], [PASSWORD, OTP]
        )
        self.assertEqual(rc, 0)
        self.assertIn("Full access is required", err)
        self.assertIn('"agent": "Gemini"', out)
        client.resources.assert_not_called()
        client.logout.assert_called_once_with()

    def test_readiness_without_credentials(self):
        client = Mock()
        client.readiness.return_value = {"emailVerification": True, "oauthProviders": []}
        rc, out, err, factory, prompt = self.invoke(["readiness"], client)
        self.assertEqual(rc, 0)
        self.assertTrue(json.loads(out)["emailVerification"])
        client.readiness.assert_called_once_with()
        prompt.assert_not_called()
        client.begin_login.assert_not_called()

    def test_one_shot_workspace_auth_and_logout(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.return_value = APPROVED
        rc, out, err, *_ = self.invoke(["workspace"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual(rc, 0)
        self.assertIn('"status": "approved"', out)
        self.assertNotIn(EMAIL, out)
        self.assertNotIn(PASSWORD, out + err)
        self.assertNotIn(OTP, out + err)
        self.assertNotIn(CHALLENGE, out + err)
        client.begin_login.assert_called_once_with(EMAIL, PASSWORD)
        client.verify.assert_called_once_with(CHALLENGE, OTP)
        client.logout.assert_called_once_with()

    def test_status_lists_approved_run(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.return_value = APPROVED
        rc, out, err, *_ = self.invoke(["status", "demo"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual(rc, 0)
        self.assertIn('"name": "demo"', out)
        client.workspace.assert_called_once_with()
        client.logout.assert_called_once_with()

    def test_status_absent_returns_one_and_logs_out(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.return_value = {"status": "approved", "access": "read_only", "email": EMAIL, "runs": []}
        rc, out, err, *_ = self.invoke(["status", "missing"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual(rc, 1)
        self.assertIn("approved shared-run", err)
        client.logout.assert_called_once_with()

    def test_interactive_session_receives_all_commands(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.return_value = APPROVED
        rc, out, err, *_ = self.invoke(
            ["login"], client, [EMAIL, "help", "bogus", "workspace", "list-runs", "status demo", "logout"],
            [PASSWORD, OTP],
        )
        self.assertEqual(rc, 0)
        self.assertIn("Signed in.", out)
        self.assertIn("Signed out.", out)
        self.assertEqual(client.workspace.call_count, 4)
        client.list_runs.assert_not_called()
        client.run_status.assert_not_called()
        client.logout.assert_called_once_with()

    def test_auth_failure_is_safe_no_logout(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.verify.side_effect = AuthenticationError(401)
        rc, out, err, *_ = self.invoke(["list-runs"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual(rc, 1)
        self.assertIn("Authentication required", err)
        client.workspace.assert_not_called()
        client.logout.assert_not_called()

    def test_after_auth_failure_still_logs_out(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.side_effect = ProtocolError("sensitive response")
        rc, out, err, *_ = self.invoke(["list-runs"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual(rc, 1)
        self.assertNotIn("sensitive response", err)
        client.logout.assert_called_once_with()

    def test_non_tty_input_works_without_masking(self):
        import sys
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.return_value = APPROVED
        out, err = io.StringIO(), io.StringIO()
        # Exercise actual builtins.input over non-TTY stdin. No OTP or network.
        inp = io.StringIO(f"{EMAIL}\n{PASSWORD}\n{OTP}\n")
        with patch.object(cli, "WorkflowClient", return_value=client), \
                patch.object(sys, "stdin", inp), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = cli.main(["workspace"])
        self.assertEqual(rc, 0)
        self.assertIn("Password (visible): ", out.getvalue())
        self.assertIn("Verification code: ", out.getvalue())
        self.assertNotIn(PASSWORD, out.getvalue() + err.getvalue())
        self.assertNotIn(OTP, out.getvalue() + err.getvalue())
        client.begin_login.assert_called_once_with(EMAIL, PASSWORD)
        client.verify.assert_called_once_with(CHALLENGE, OTP)

    def test_eof_before_password_never_sends_request(self):
        client = Mock()
        rc, _, err, *_ = self.invoke(["workspace"], client, [EMAIL])
        self.assertEqual(rc, 1)
        self.assertIn("Input ended.", err)
        client.begin_login.assert_not_called()

    def test_invalid_credentials_do_not_prompt_for_code(self):
        client = Mock()
        for code in ("EMAIL_NOT_REGISTERED", "INCORRECT_PASSWORD", "INVALID_CREDENTIALS"):
            with self.subTest(code=code):
                client = Mock()
                client.begin_login.side_effect = InvalidCredentialsError(401, code)
                rc, out, err, _, prompt = self.invoke(["login"], client, [EMAIL], [PASSWORD])
                self.assertEqual(rc, 1)
                self.assertEqual(err.strip(), code)
                self.assertNotIn("Check your mail inbox", out)
                self.assertEqual(prompt.call_count, 2)
                client.verify.assert_not_called()
                client.workspace.assert_not_called()
                self.assertNotIn(PASSWORD, out + err)

    def test_invalid_code_reports_clear_error(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.verify.side_effect = InvalidVerificationCodeError(400)
        rc, out, err, *_ = self.invoke(["login"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual(rc, 1)
        self.assertIn("verification code is invalid or expired", err)
        client.workspace.assert_not_called()
        self.assertNotIn(OTP, out + err)

    def test_progress_before_network_and_otp_no_secret_leak(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.return_value = APPROVED
        seen = []
        def begin(email, password):
            seen.append("Password entered. Requesting email verification code..." in __import__("sys").stdout.getvalue())
            return CHALLENGE
        def verify(challenge, code):
            seen.append("Code entered. Verifying your account and owner access..." in __import__("sys").stdout.getvalue())
        client.begin_login.side_effect = begin
        client.verify.side_effect = verify
        rc, out, err, _, prompt = self.invoke(["workspace"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual((rc, seen), (0, [True, True]))
        self.assertEqual([call.args[0] for call in prompt.call_args_list], ["Email: ", "Password (visible): ", "Verification code: "])
        self.assertNotIn(PASSWORD, out + err)
        self.assertNotIn(OTP, out + err)

    def test_network_timeout_has_clear_message_and_no_retry(self):
        client = Mock()
        client.begin_login.side_effect = RequestTimeoutError("private details")
        rc, out, err, *_ = self.invoke(["login"], client, [EMAIL], [PASSWORD])
        self.assertEqual(rc, 1)
        self.assertIn("Password entered.", out)
        self.assertIn("request timed out", err)
        self.assertIn("pidailey readiness", err)
        self.assertNotIn("private details", err)
        client.begin_login.assert_called_once()
        client.verify.assert_not_called()

    def test_logout_failure_is_reported(self):
        client = Mock()
        client.begin_login.return_value = CHALLENGE
        client.workspace.return_value = {"status": "approved", "access": "read_only", "email": EMAIL, "runs": []}
        client.logout.side_effect = TransportError("private error")
        rc, out, err, *_ = self.invoke(["list-runs"], client, [EMAIL], [PASSWORD, OTP])
        self.assertEqual(rc, 1)
        self.assertIn("server logout could not be confirmed", err)
        self.assertNotIn("private error", err)

    def test_standalone_logout_has_no_network(self):
        rc, out, err, factory, *_ = self.invoke(["logout"])
        self.assertEqual(rc, 0)
        self.assertIn("No stored CLI session", out)
        factory.assert_not_called()

    def test_rate_limit_is_not_retried(self):
        client = Mock()
        client.begin_login.side_effect = RateLimitError(429, 600)
        rc, out, err, *_ = self.invoke(["workspace"], client, [EMAIL], [PASSWORD])
        self.assertEqual(rc, 1)
        self.assertIn("Retry after 600 seconds", err)
        client.begin_login.assert_called_once()
        client.verify.assert_not_called()


if __name__ == "__main__":
    unittest.main()
