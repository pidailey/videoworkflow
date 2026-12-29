"""Offline CLI tests: no real authentication, OTP or HTTP traffic."""

import contextlib
import io
import json
import unittest
from unittest.mock import Mock, patch

from pidailey_workflow import cli, WorkflowClient
from test_client import MockOpener, Response, DEFAULT_ORIGIN, SET_COOKIE, current_shared, AUTH_CHALLENGE, auth_responses
from test_account_tools import plan
from pidailey_workflow.errors import (
    AuthenticationError, InvalidCredentialsError, InvalidVerificationCodeError, ProtocolError, RateLimitError, RequestTimeoutError, TransportError,
)

EMAIL = "person@example.invalid"
OTP = "012345"
CHALLENGE = "A" * 43
RUN = current_shared("demo", steps=[{"id":"01-reference","state":"done","agent":"ChatGPT"}])
APPROVED = {"status": "approved", "access": "read_only", "email": EMAIL, "runs": [RUN]}
FULL = dict(APPROVED, access="full")
OWNER = dict(FULL, can_admin_users=True)
WIRE_APPROVED = dict(APPROVED, runs=[current_shared("demo", steps=RUN["steps"])])
WIRE_FULL = dict(WIRE_APPROVED, access="full")
WIRE_OWNER = dict(WIRE_FULL, can_admin_users=True)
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
        from pidailey_workflow.module_cli import WORKFLOW_MODULES
        self.assertIn("workflow",out)
        self.assertIn("e-commerce",out)
        for module in WORKFLOW_MODULES:
            self.assertNotIn("  "+module+" ",out)
        for flat in ("assign-live RUN","pipeline-create","approve-user ACCOUNT_ID","list-runs","status example-run"):
            self.assertNotIn(flat,out)
        self.assertIn("pidailey login | readiness | logout | account | help",out)
        self.assertIn("registered email", out)
        self.assertNotRegex(out, r"\bv[1-6]\b|legacy|draft-v")
        factory.assert_not_called()
        prompt.assert_not_called()

    def test_pending_owner_approval_denies_every_operational_command(self):
        for command in (["login"], ["workspace"], ["list-runs"], ["status", "demo"], ["assignments"], ["resources"]):
            with self.subTest(command=command):
                client = Mock()
                client.begin_login.return_value = AUTH_CHALLENGE
                client.workspace.return_value = PENDING
                rc, out, err, _, prompt = self.invoke(command, client, [EMAIL], [OTP])
                self.assertEqual(rc, 1)
                self.assertIn("Account is not active", err)
                self.assertNotIn("AUTHORIZED", out)
                self.assertNotIn('"runs"', out)
                self.assertEqual(prompt.call_count, 2)
                client.workspace.assert_called_once_with()
                client.logout.assert_called_once_with()

    def test_interactive_permission_change_ends_session(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.side_effect = [APPROVED, PENDING]
        rc, out, err, _, prompt = self.invoke(
            ["login"], client, [EMAIL, "list-runs"], [OTP]
        )
        self.assertEqual(rc, 1)
        self.assertIn("Account is not active", err)
        self.assertEqual(prompt.call_count, 3)
        self.assertEqual(client.workspace.call_count, 2)
        client.logout.assert_called_once_with()

    def test_none_role_denies_every_operational_command(self):
        for command in (["login"], ["workspace"], ["list-runs"], ["run", "demo"], ["assignments"], ["resources"]):
            with self.subTest(command=command):
                client = Mock()
                client.begin_login.return_value = AUTH_CHALLENGE
                client.workspace.return_value = NONE
                rc, out, err, _, prompt = self.invoke(command, client, [EMAIL], [OTP])
                self.assertEqual(rc, 1)
                self.assertIn("not been granted operational access", err)
                self.assertNotIn("AUTHORIZED", out)
                self.assertNotIn('"runs"', out)
                self.assertEqual(prompt.call_count, 2)
                client.resources.assert_not_called()
                client.logout.assert_called_once_with()

    def test_assignments_and_run_alias_for_read_only(self):
        for command, expected in ((["assignments"], '"agent": "ChatGPT"'), (["run", "demo"], '"name": "demo"')):
            with self.subTest(command=command):
                client = Mock()
                client.begin_login.return_value = AUTH_CHALLENGE
                client.workspace.return_value = APPROVED
                rc, out, err, *_ = self.invoke(command, client, [EMAIL], [OTP])
                self.assertEqual(rc, 0)
                self.assertIn(expected, out)
                client.logout.assert_called_once_with()

    def test_read_only_resources_denied_before_fetch(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = APPROVED
        rc, out, err, *_ = self.invoke(["resources"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 1)
        self.assertIn("Full access is required", err)
        client.resources.assert_not_called()
        client.logout.assert_called_once_with()

    def test_full_resources_calls_real_client_method(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = FULL
        client.resources.return_value = {"status": "pending"}
        rc, out, err, *_ = self.invoke(["resources"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 0)
        self.assertIn('"status": "pending"', out)
        client.resources.assert_called_once_with()
        client.logout.assert_called_once_with()

    def test_interactive_full_to_read_only_denies_resources(self):
        opener = MockOpener(*auth_responses(),
                            Response({"ok": True}, cookie=SET_COOKIE), Response(WIRE_FULL),
                            Response(WIRE_APPROVED), Response(WIRE_APPROVED), Response({"ok": True}))
        client = WorkflowClient(_opener=opener)
        rc, out, err, *_ = self.invoke(
            ["login"], client, [EMAIL, "resources", "assignments", "logout"], [OTP]
        )
        self.assertEqual(rc, 0)
        self.assertIn("Full access is required", err)
        self.assertIn('"agent": "ChatGPT"', out)
        self.assertEqual([r.full_url for r, _ in opener.calls], [DEFAULT_ORIGIN + p for p in
                         ("/api/auth/email/start", "/api/auth/email/verify", "/api/workspace", "/api/workspace",
                          "/api/workspace", "/api/auth/logout")])

    def test_interactive_scoped_reads_avoid_duplicate_workspace_fetches(self):
        opener = MockOpener(*auth_responses(),
                            Response({"ok": True}, cookie=SET_COOKIE), Response(WIRE_OWNER),
                            Response(WIRE_OWNER), Response({"status": "pending"}),
                            Response(WIRE_OWNER), Response(plan("demo")),
                            Response(WIRE_OWNER), Response({"accounts": [], "next": None, "pendingCount": 0}),
                            Response({"ok": True}))
        client = WorkflowClient(_opener=opener)
        rc, _, err, *_ = self.invoke(["login"], client,
                         [EMAIL, "resources", "plan demo", "users", "logout"], [OTP])
        self.assertEqual((rc, err), (0, ""))
        self.assertEqual([r.full_url for r, _ in opener.calls], [DEFAULT_ORIGIN + p for p in
                         ("/api/auth/email/start", "/api/auth/email/verify", "/api/workspace",
                          "/api/workspace", "/api/resources", "/api/workspace", "/api/assignment-plan?run=demo",
                          "/api/workspace", "/api/users?status=all", "/api/auth/logout")])

    def test_live_assignment_cli_confirmation_and_explicit_clear(self):
        for text, selected in (("ChatGPT", "ChatGPT"), ("Muse/Subhajit", "Muse"), ("Muse", "Muse"), ("Unassigned", None)):
            client = Mock()
            client.begin_login.return_value = AUTH_CHALLENGE
            client.workspace.return_value = FULL
            client.assign_live_agent.return_value = {"ok": True, "execution_authorized": False}
            args = ["assign-live", "demo", "01-reference", text, "4", "b" * 64]
            rc, out, err, *_ = self.invoke(args, client, [EMAIL, "no"], [OTP])
            self.assertEqual(rc, 1)
            self.assertIn("Cancelled without changes.", out)
            client.assign_live_agent.assert_not_called()
            rc, out, err, *_ = self.invoke(args, client, [EMAIL, "CONFIRM"], [OTP])
            self.assertEqual((rc, err), (0, ""))
            client.assign_live_agent.assert_called_once_with("demo", "01-reference", selected,
                expected_source_revision=4, expected_source_review="b" * 64, confirmed=True)
            self.assertIn("No agent is dispatched.", out)
            client.assign_agent.assert_not_called()

    def test_live_assignment_ambiguous_outcome_requires_fresh_review(self):
        from pidailey_workflow.errors import HTTPStatusError
        for error in (HTTPStatusError(503), RequestTimeoutError("private")):
            client = Mock()
            client.begin_login.return_value = AUTH_CHALLENGE
            client.workspace.return_value = FULL
            client.assign_live_agent.side_effect = error
            rc, out, err, *_ = self.invoke(["assign-live", "demo", "01-reference", "ChatGPT", "4", "b"*64],
                                          client, [EMAIL, "CONFIRM"], [OTP])
            self.assertEqual(rc, 1)
            self.assertIn("outcome unconfirmed. Review a fresh plan", err)
            self.assertNotIn("private", err)
            client.assign_live_agent.assert_called_once()

    def test_readiness_without_credentials(self):
        client = Mock()
        client.readiness.return_value = {"emailCode": True}
        rc, out, err, factory, prompt = self.invoke(["readiness"], client)
        self.assertEqual(rc, 0)
        self.assertTrue(json.loads(out)["emailCode"])
        client.readiness.assert_called_once_with()
        prompt.assert_not_called()
        client.begin_login.assert_not_called()

    def test_one_shot_workspace_auth_and_logout(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = APPROVED
        rc, out, err, *_ = self.invoke(["workspace"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 0)
        self.assertIn('"status": "approved"', out)
        self.assertNotIn(EMAIL, out)
        self.assertNotIn(EMAIL, out + err)
        self.assertNotIn(OTP, out + err)
        self.assertNotIn(CHALLENGE, out + err)
        client.begin_login.assert_called_once_with(EMAIL)
        client.verify.assert_called_once_with(CHALLENGE, OTP)
        client.logout.assert_called_once_with()

    def test_status_lists_approved_run(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = APPROVED
        rc, out, err, *_ = self.invoke(["status", "demo"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 0)
        self.assertIn('"name": "demo"', out)
        client.workspace.assert_called_once_with()
        client.logout.assert_called_once_with()

    def test_status_absent_returns_one_and_logs_out(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = {"status": "approved", "access": "read_only", "email": EMAIL, "runs": []}
        rc, out, err, *_ = self.invoke(["status", "missing"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 1)
        self.assertIn("approved shared-run", err)
        client.logout.assert_called_once_with()

    def test_interactive_session_receives_all_commands(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = APPROVED
        rc, out, err, *_ = self.invoke(
            ["login"], client, [EMAIL, "pidailey help", "/pidailey help", "help", "bogus", "workspace", "list-runs", "status demo", "logout"],
            [OTP],
        )
        self.assertEqual(rc, 0)
        self.assertIn("AUTHORIZED\nTo get started, use command: pidailey help", out)
        self.assertIn("Signed out.", out)
        self.assertEqual(out.count("Available modules:"), 3)
        self.assertEqual(out.count("AUTHORIZED"), 1)
        self.assertEqual(client.workspace.call_count, 4)
        client.list_runs.assert_not_called()
        client.run_status.assert_not_called()
        client.logout.assert_called_once_with()

    def test_auth_failure_is_safe_no_logout(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.verify.side_effect = AuthenticationError(401)
        rc, out, err, *_ = self.invoke(["list-runs"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 1)
        self.assertIn("Authentication required", err)
        client.workspace.assert_not_called()
        client.logout.assert_not_called()

    def test_after_auth_failure_still_logs_out(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.side_effect = ProtocolError("sensitive response")
        rc, out, err, *_ = self.invoke(["list-runs"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 1)
        self.assertNotIn("sensitive response", err)
        client.logout.assert_called_once_with()

    def test_non_tty_input_works_without_masking(self):
        import sys
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = APPROVED
        out, err = io.StringIO(), io.StringIO()
        # Exercise actual builtins.input over non-TTY stdin. No OTP or network.
        inp = io.StringIO(f"{EMAIL}\n{OTP}\n")
        with patch.object(cli, "WorkflowClient", return_value=client), \
                patch.object(sys, "stdin", inp), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = cli.main(["workspace"])
        self.assertEqual(rc, 0)
        self.assertIn("Email: ", out.getvalue())
        self.assertIn("CODE: ", out.getvalue())
        self.assertNotIn(EMAIL, out.getvalue() + err.getvalue())
        self.assertNotIn(OTP, out.getvalue() + err.getvalue())
        client.begin_login.assert_called_once_with(EMAIL)
        client.verify.assert_called_once_with(CHALLENGE, OTP)

    def test_eof_before_email_never_sends_request(self):
        client = Mock()
        rc, _, err, *_ = self.invoke(["workspace"], client)
        self.assertEqual(rc, 1)
        self.assertIn("Input ended.", err)
        client.begin_login.assert_not_called()

    def test_invalid_credentials_do_not_prompt_for_code(self):
        client = Mock()
        for code in ("INVALID_CREDENTIALS",):
            with self.subTest(code=code):
                client = Mock()
                client.begin_login.side_effect = InvalidCredentialsError(401)
                rc, out, err, _, prompt = self.invoke(["login"], client, [EMAIL], [])
                self.assertEqual(rc, 1)
                self.assertEqual(err.strip(), code)
                self.assertNotIn("CODE:", out)
                self.assertEqual(prompt.call_count, 1)
                client.verify.assert_not_called()
                client.workspace.assert_not_called()
                self.assertNotIn(EMAIL, out + err)

    def test_invalid_code_reports_clear_error(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.verify.side_effect = InvalidVerificationCodeError(400)
        rc, out, err, *_ = self.invoke(["login"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 1)
        self.assertIn("verification code is invalid or expired", err)
        client.workspace.assert_not_called()
        self.assertNotIn(OTP, out + err)

    def test_minimal_auth_prompts_and_no_secret_leak(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = APPROVED
        rc, out, err, _, prompt = self.invoke(["workspace"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 0)
        self.assertEqual([call.args[0] for call in prompt.call_args_list], ["Email: ", "CODE: "])
        for removed in ("Password entered", "Requesting email", "Check your mail inbox", "Code entered"):
            self.assertNotIn(removed, out)
        self.assertNotIn(EMAIL, out + err)
        self.assertNotIn(OTP, out + err)

    def test_tty_spinner_rotates_and_clears_on_success_and_error(self):
        import threading
        import os
        class Terminal(io.StringIO):
            def __init__(self):
                super().__init__()
                self.rotated = threading.Event()

            def isatty(self):
                return True

            def write(self, value):
                size = super().write(value)
                if "\r O         Connecting to Workflow" in value:
                    self.rotated.set()
                return size
        for raises in (False, True):
            out = Terminal()
            calls = []
            def request():
                calls.append(True)
                # The operation stays pending until the spinner actually
                # rotates; scheduler load does not determine the expectation.
                self.assertTrue(out.rotated.wait(5), "spinner did not render its second frame")
                if raises:
                    raise RequestTimeoutError("synthetic")
                return "ok"
            with contextlib.redirect_stdout(out), patch.dict(os.environ, {"TERM": "xterm", "NO_COLOR": "1", "PIDAILEY_OUTPUT": "", "PIDAILEY_REDUCED_MOTION": ""}):
                if raises:
                    with self.assertRaises(RequestTimeoutError):
                        cli._spinner(request)
                else:
                    self.assertEqual(cli._spinner(request), "ok")
            self.assertEqual(calls, [True])
            self.assertTrue(out.getvalue().startswith("\rO          Connecting to Workflow"))
            self.assertIn("\r O         Connecting to Workflow", out.getvalue())
            self.assertTrue(out.getvalue().endswith("\r" + " " * 33 + "\r"))

    def test_non_tty_spinner_never_retries_and_never_animates(self):
        out = io.StringIO()
        mock = Mock(side_effect=ValueError("synthetic"))
        with contextlib.redirect_stdout(out):
            with self.assertRaises(ValueError):
                cli._spinner(mock)
        mock.assert_called_once_with()
        self.assertEqual(out.getvalue(), "")

    def test_network_timeout_has_clear_message_and_no_retry(self):
        client = Mock()
        client.begin_login.side_effect = RequestTimeoutError("private details")
        rc, out, err, *_ = self.invoke(["login"], client, [EMAIL], [])
        self.assertEqual(rc, 1)
        self.assertNotIn("CODE:", out)
        self.assertNotIn("AUTHORIZED", out)
        self.assertIn("request timed out", err)
        self.assertIn("pidailey readiness", err)
        self.assertNotIn("private details", err)
        client.begin_login.assert_called_once()
        client.verify.assert_not_called()

    def test_logout_failure_is_reported(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = {"status": "approved", "access": "read_only", "email": EMAIL, "runs": []}
        client.logout.side_effect = TransportError("private error")
        rc, out, err, *_ = self.invoke(["list-runs"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 1)
        self.assertIn("server logout could not be confirmed", err)
        self.assertNotIn("private error", err)

    def test_plan_read_only_without_confirmation(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = APPROVED
        client.assignment_plan.return_value = {"mode": "shadow"}
        rc, out, err, _, prompt = self.invoke(["plan", "draft-current-short-v7"], client, [EMAIL], [OTP])
        self.assertEqual(rc, 0)
        self.assertEqual(prompt.call_count, 2)
        client.assignment_plan.assert_called_once_with("draft-current-short-v7")
        self.assertIn('"mode": "shadow"', out)

    def test_owner_admin_and_planner_require_explicit_confirmation(self):
        account = "A" * 22
        for args, method in (
            (["draft", "short"], "create_assignment_draft"),
            (["assign", "draft-current-short-v7", "01-reference", "ChatGPT", "0", "0"], "assign_agent"),
            (["assign-live", "demo", "01-reference", "ChatGPT", "4", "b"*64], "assign_live_agent"),
            (["account", "restore", account, "2", "full"], "update_user"),
            (["set-user-access", account, "2", "read_only"], "update_user"),
            (["revoke-user", account, "2"], "update_user"),
        ):
            with self.subTest(args=args):
                client = Mock()
                client.begin_login.return_value = AUTH_CHALLENGE
                client.workspace.return_value = OWNER
                getattr(client, method).return_value = {"ok": True}
                rc, out, err, *_ = self.invoke(args, client, [EMAIL, "no"], [OTP])
                self.assertEqual(rc, 1)
                self.assertIn("Cancelled without changes.", out)
                getattr(client, method).assert_not_called()
                rc, out, err, *_ = self.invoke(args, client, [EMAIL, "CONFIRM"], [OTP])
                self.assertEqual(rc, 0)
                self.assertTrue(getattr(client, method).call_args.kwargs["confirmed"])
                getattr(client, method).assert_called_once()
                client.logout.assert_called()

    def test_full_nonowner_never_prompts_for_account_admin_mutation(self):
        for state in (FULL,dict(FULL,can_admin_users=False)):
            for args in (["account","users"],["account","restore","A"*22,"2","full"],["account","approve-user","A"*22,"2","full"],
                         ["account","set-user-access","A"*22,"2","none"],["account","revoke-user","A"*22,"2"]):
                client=Mock()
                client.begin_login.return_value=AUTH_CHALLENGE
                client.workspace.return_value=state
                rc,_,err,_,prompt=self.invoke(args,client,[EMAIL],[OTP])
                self.assertEqual(rc,1)
                self.assertIn("Only the verified Workflow owner",err)
                self.assertEqual(prompt.call_count,2)
                client.list_users.assert_not_called()
                client.update_user.assert_not_called()
            # Other Full workflow commands continue normally.
            client=Mock()
            client.begin_login.return_value=AUTH_CHALLENGE
            client.workspace.return_value=state
            client.resources.return_value={"status":"pending"}
            self.assertEqual(self.invoke(["resources"],client,[EMAIL],[OTP])[0],0)

    def test_read_only_cannot_see_users_or_confirm_mutations(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = APPROVED
        for args in (["users"], ["draft", "short"], ["approve-user", "A" * 22, "2", "full"],
                     ["assign-live", "demo", "01-reference", "ChatGPT", "4", "b"*64]):
            rc, out, err, _, prompt = self.invoke(args, client, [EMAIL], [OTP])
            self.assertEqual(rc, 1)
            self.assertEqual(prompt.call_count, 2)
            self.assertIn("Only the verified Workflow owner" if args[0] in ("users","approve-user") else "Full access is required", err)
        client.list_users.assert_not_called()
        client.create_assignment_draft.assert_not_called()
        client.update_user.assert_not_called()
        client.assign_live_agent.assert_not_called()

    def test_external_session_revocation_ends_session_after_saved_confirmation(self):
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.side_effect = [OWNER, OWNER, AuthenticationError(401)]
        client.update_user.return_value = {"ok": True, "status": "revoked", "revision": 3, "access": "none"}
        rc, out, err, _, prompt = self.invoke(
            ["login"], client, [EMAIL, "revoke-user " + "A" * 22 + " 2", "CONFIRM", "users"],
            [OTP])
        self.assertEqual(rc, 0)
        self.assertIn("Account change saved. Session ended", out)
        client.update_user.assert_called_once_with("A" * 22, revision=2, action="revoke", access=None, confirmed=True)
        client.list_users.assert_not_called()
        client.logout.assert_called_once()

    def test_stale_mutation_requires_review_and_is_not_retried(self):
        from pidailey_workflow.errors import HTTPStatusError
        client = Mock()
        client.begin_login.return_value = AUTH_CHALLENGE
        client.workspace.return_value = OWNER
        client.update_user.side_effect = HTTPStatusError(409)
        rc, _, err, *_ = self.invoke(["approve-user", "A" * 22, "2", "full"], client,
                                     [EMAIL, "CONFIRM"], [OTP])
        self.assertEqual(rc, 1)
        self.assertIn("Reload and review", err)
        client.update_user.assert_called_once()

    def test_standalone_logout_has_no_network(self):
        rc, out, err, factory, *_ = self.invoke(["logout"])
        self.assertEqual(rc, 0)
        self.assertIn("No stored CLI session", out)
        factory.assert_not_called()

    def test_rate_limit_is_not_retried(self):
        client = Mock()
        client.begin_login.side_effect = RateLimitError(429, 600)
        rc, out, err, *_ = self.invoke(["workspace"], client, [EMAIL], [])
        self.assertEqual(rc, 1)
        self.assertIn("Retry after 600 seconds", err)
        client.begin_login.assert_called_once()
        client.verify.assert_not_called()


if __name__ == "__main__":
    unittest.main()
