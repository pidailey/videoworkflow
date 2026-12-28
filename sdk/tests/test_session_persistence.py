"""Exercise the actual CLI entry point with a synthetic native keychain and HTTP."""

import contextlib
import io
import os
import json
import sys
import time
import unittest
from unittest.mock import patch

from pidailey_workflow import WorkflowClient, cli
from pidailey_workflow.session_store import PORTAL_ORIGIN, SESSION_TTL, SessionRecord, SessionStore, SessionStoreError, open_session_store
from test_client import CHALLENGE, SESSION, COOKIE, SET_COOKIE, MockOpener, Response, failure

EMAIL = "example@invalid.test"
PASSWORD = "synthetic password"
OTP = "112233"
APPROVED = {"status": "approved", "access": "full", "email": EMAIL, "runs": []}
OTHER = "X" * 43


class NativeMemory:
    """Synthetic adapter: never reads or writes any actual user keychain."""
    def __init__(self):
        self.value = None
        self.writes = 0
        self.deletes = 0

    def get_password(self, service, account):
        assert (service, account) == ("pidailey-workflow-cli", PORTAL_ORIGIN)
        return self.value

    def set_password(self, service, account, value):
        self.get_password(service, account)
        self.value = value
        self.writes += 1

    def delete_password(self, service, account):
        self.get_password(service, account)
        self.value = None
        self.deletes += 1


def record(token=SESSION, seconds=1200):
    return SessionRecord(PORTAL_ORIGIN, token, int(time.time())+seconds)


def verify(cookie=SET_COOKIE):
    return (Response({"ok": True, "challenge": CHALLENGE}, 202),
            Response({"ok": True}, cookie=cookie))


class PersistentCLI(unittest.TestCase):
    def setUp(self):
        self.backend = NativeMemory()
        self.store = SessionStore(self.backend)

    def call(self, args, *responses, tty=True, input_values=(), secret_values=(), store=True):
        if tty and secret_values:
            visible, hidden = [], []
            for value, flag in zip(secret_values, ("PIDAILEY_HIDE_PASSWORD", "PIDAILEY_HIDE_CODE")):
                (hidden if os.environ.get(flag) == "1" else visible).append(value)
            input_values = [*input_values, *visible]
            secret_values = hidden
        opener = MockOpener(*responses)
        client = WorkflowClient(_opener=opener)
        out, err = io.StringIO(), io.StringIO()
        with patch.object(cli, "WorkflowClient", return_value=client) as factory, \
             patch.object(cli, "open_session_store", return_value=self.store if store else None) as open_store, \
             patch.object(cli, "_tty_input", return_value=tty), \
             patch("builtins.input", side_effect=[*input_values, EOFError]) as prompts, \
             patch("getpass.getpass", side_effect=[*secret_values, EOFError]) as secrets, \
             contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            result = cli.main(args)
        paths = [r.full_url.removeprefix(PORTAL_ORIGIN) for r, _ in opener.calls]
        self.assertEqual(opener.responses, [], "mock responses must all be consumed")
        for secret in (SESSION, OTHER, PASSWORD, OTP):
            self.assertNotIn(secret, out.getvalue()+err.getvalue())
        return result, out.getvalue(), err.getvalue(), paths, prompts, secrets, factory, open_store, opener

    def test_first_tty_command_remembers_only_server_session_second_does_not_prompt(self):
        first = self.call(["account", "workspace"], *verify(), Response(APPROVED),
                          input_values=[EMAIL], secret_values=[PASSWORD, OTP])
        self.assertEqual(first[0], 0)
        self.assertEqual(first[3], ["/api/auth/login", "/api/auth/verify", "/api/workspace"])
        self.assertEqual([call.args[0] for call in first[4].call_args_list], ["Email: ", "Password: ", "CODE: "])
        first[5].assert_not_called()
        saved = self.store.load()
        self.assertEqual(saved.token, SESSION)
        self.assertLessEqual(saved.expires_at-time.time(), SESSION_TTL)
        self.assertEqual(set(json.loads(self.backend.value)), {"version", "origin", "token", "expires_at"})
        for secret in (EMAIL, PASSWORD, OTP, "full"):
            self.assertNotIn(secret, self.backend.value)
        resumed = self.call(["video", "list-runs"], Response(APPROVED))
        self.assertEqual(resumed[0], 0)
        self.assertEqual(resumed[3], ["/api/workspace"])
        self.assertEqual(resumed[8].calls[0][0].get_header("Cookie"), f"{COOKIE}={SESSION}")
        resumed[4].assert_not_called()
        resumed[5].assert_not_called()
        self.assertEqual(self.store.load(), saved)
        self.assertEqual(self.backend.writes, 1)

    def test_expired_record_is_removed_then_fresh_login_uses_cookie_age(self):
        self.backend.value = json.dumps({"version": 1, "origin": PORTAL_ORIGIN, "token": SESSION,
                                         "expires_at": int(time.time())-1})
        new_cookie = SET_COOKIE.replace(SESSION, OTHER).replace("604800", "600")
        result = self.call(["workspace"], *verify(new_cookie), Response(APPROVED),
                           input_values=[EMAIL], secret_values=[PASSWORD, OTP])
        self.assertEqual(result[0], 0)
        self.assertEqual(result[3], ["/api/auth/login", "/api/auth/verify", "/api/workspace"])
        self.assertEqual(self.store.load().token, OTHER)
        self.assertLessEqual(self.store.load().expires_at-time.time(), 600)
        self.assertEqual(self.backend.deletes, 1)

    def test_server_401_revalidates_and_does_one_fresh_login(self):
        self.store.save(record())
        new_cookie = SET_COOKIE.replace(SESSION, OTHER)
        result = self.call(["workspace"], failure(401), *verify(new_cookie), Response(APPROVED),
                           input_values=[EMAIL], secret_values=[PASSWORD, OTP])
        self.assertEqual(result[0], 0)
        self.assertEqual(result[3], ["/api/workspace", "/api/auth/login", "/api/auth/verify", "/api/workspace"])
        self.assertEqual(self.store.load().token, OTHER)
        self.assertEqual(self.backend.deletes, 1)

    def test_server_403_revocation_never_retries_auth_or_action(self):
        self.store.save(record())
        result = self.call(["workspace"], failure(403), Response({"ok": True}))
        self.assertEqual(result[0], 1)
        self.assertEqual(result[3], ["/api/workspace", "/api/auth/logout"])
        self.assertEqual(result[8].calls[-1][0].get_header("Cookie"), f"{COOKIE}={SESSION}")
        result[4].assert_not_called()
        result[5].assert_not_called()
        self.assertIsNone(self.store.load())

    def test_role_downgrade_and_pending_account_are_not_cached_grants(self):
        for status in ("pending", "approved"):
            self.store.save(record())
            result = self.call(["account", "resources"],
                               Response(dict(APPROVED, access="none", status=status)), Response({"ok": True}))
            self.assertEqual(result[0], 1)
            self.assertEqual(result[3], ["/api/workspace", "/api/auth/logout"])
            self.assertIsNone(self.store.load())
        self.store.save(record())
        downgraded = self.call(["account", "resources"], Response(dict(APPROVED, access="read_only")))
        self.assertEqual(downgraded[0], 1)
        self.assertIn("Full access is required", downgraded[2])
        self.assertEqual(downgraded[3], ["/api/workspace"])
        self.assertIsNotNone(self.store.load())

    def test_transport_failure_never_falls_through_to_password_or_write(self):
        saved = record()
        self.store.save(saved)
        result = self.call(["workspace"], TimeoutError("private details"))
        self.assertEqual(result[0], 1)
        self.assertEqual(result[3], ["/api/workspace"])
        result[4].assert_not_called()
        result[5].assert_not_called()
        self.assertEqual(self.store.load(), saved)

    def test_logout_revokes_and_clears_even_if_server_failure(self):
        for server in (Response({"ok": True}), TimeoutError("private details")):
            self.store.save(record())
            rc, out, err, paths, prompts, secrets, *_ = self.call(["logout"], server, tty=False)
            self.assertEqual(paths, ["/api/auth/logout"])
            self.assertIsNone(self.store.load())
            prompts.assert_not_called()
            secrets.assert_not_called()
            if isinstance(server, Exception):
                self.assertEqual(rc, 1)
                self.assertIn("server logout could not be confirmed", err)
            else:
                self.assertEqual(rc, 0)
                self.assertIn("Signed out.", out)

    def test_quit_preserves_but_interactive_logout_removes_saved_session(self):
        self.store.save(record())
        result = self.call(["login"], Response(APPROVED), input_values=["quit"])
        self.assertEqual(result[0], 0)
        self.assertEqual(result[3], ["/api/workspace"])
        self.assertIsNotNone(self.store.load())
        result = self.call(["login"], Response(APPROVED), Response({"ok": True}), input_values=["logout"])
        self.assertEqual(result[0], 0)
        self.assertEqual(result[3], ["/api/workspace", "/api/auth/logout"])
        self.assertIsNone(self.store.load())

    def test_no_backend_uses_ephemeral_session_and_no_insecure_fallback(self):
        result = self.call(["workspace"], *verify(), Response(APPROVED), Response({"ok": True}),
                           input_values=[EMAIL], secret_values=[PASSWORD, OTP], store=False)
        self.assertEqual(result[0], 0)
        self.assertEqual(result[3], ["/api/auth/login", "/api/auth/verify", "/api/workspace", "/api/auth/logout"])
        self.assertIn("sign-in is temporary", result[2])
        self.assertIsNone(self.backend.value)

    def test_temporary_opt_out_does_not_read_or_replace_saved_session(self):
        saved = record()
        self.store.save(saved)
        with patch.dict("os.environ", {"PIDAILEY_NO_REMEMBER": "1"}):
            result = self.call(["workspace"], *verify(SET_COOKIE.replace(SESSION, OTHER)), Response(APPROVED),
                               Response({"ok": True}), tty=True, input_values=[EMAIL], secret_values=[PASSWORD, OTP])
        self.assertEqual(result[0], 0)
        self.assertEqual(result[3], ["/api/auth/login", "/api/auth/verify", "/api/workspace", "/api/auth/logout"])
        result[7].assert_not_called()
        self.assertEqual(self.store.load(), saved)

    def test_non_tty_explicit_credentials_keep_existing_ephemeral_contract(self):
        saved = record()
        self.store.save(saved)
        result = self.call(["workspace"], *verify(SET_COOKIE.replace(SESSION, OTHER)), Response(APPROVED),
                           Response({"ok": True}), tty=False, input_values=[EMAIL, PASSWORD, OTP])
        self.assertEqual(result[0], 0)
        self.assertEqual(result[3], ["/api/auth/login", "/api/auth/verify", "/api/workspace", "/api/auth/logout"])
        result[7].assert_not_called()
        self.assertEqual(self.store.load(), saved)


class StorageBoundary(unittest.TestCase):
    def test_invalid_cross_origin_or_malformed_records_do_not_load(self):
        backend = NativeMemory()
        store = SessionStore(backend)
        for payload in ("malformed", json.dumps({"version": 1, "token": SESSION,
                                                "origin": "https://other.invalid",
                                                "expires_at": int(time.time())+600})):
            backend.value = payload
            self.assertIsNone(store.load())
            self.assertIsNone(backend.value)
        with self.assertRaises(SessionStoreError):
            store.save(SessionRecord("https://other.invalid", SESSION, int(time.time())+60))
        client = WorkflowClient(origin="https://other.invalid", _opener=MockOpener())
        with self.assertRaises(ValueError):
            client._restore_session(record())
        self.assertIsNone(open_session_store("https://other.invalid"))
        self.assertNotIn(SESSION, repr(record()))

    def test_unsupported_platform_or_failed_native_backend_cannot_choose_another(self):
        with patch.object(sys, "platform", "unsupported"):
            self.assertIsNone(open_session_store())
        with patch("pidailey_workflow.session_store._native_backend", side_effect=RuntimeError(SESSION)):
            self.assertIsNone(open_session_store())

    def test_locked_backend_failure_is_generic_and_never_prints_token(self):
        class Locked(NativeMemory):
            def get_password(self, *_):
                raise RuntimeError(SESSION)
        store = SessionStore(Locked())
        with self.assertRaises(SessionStoreError) as exc:
            store.load()
        self.assertNotIn(SESSION, str(exc.exception))

    def test_visible_password_and_hidden_option_clear_history(self):
        from unittest.mock import Mock
        history = Mock()
        entries = ["existing command"]
        history.get_current_history_length.side_effect = lambda: len(entries)
        history.remove_history_item.side_effect = lambda i: entries.pop(i)
        def echo(prompt):
            self.assertEqual(prompt, "Password: ")
            entries.append(PASSWORD)
            return PASSWORD
        with patch.dict(sys.modules, {"readline":history}), \
                patch.dict(os.environ, {"PIDAILEY_HIDE_PASSWORD":""}), \
                patch.object(cli, "_tty_input", return_value=True), \
                patch("builtins.input", echo), patch("getpass.getpass") as hidden:
            self.assertEqual(cli._password(), PASSWORD)
            hidden.assert_not_called()
            self.assertEqual(entries, ["existing command"])
        with patch.dict(os.environ, {"PIDAILEY_HIDE_PASSWORD":"1"}), \
                patch.object(cli, "_tty_input", return_value=True), \
                patch("builtins.input") as visible, patch("getpass.getpass", return_value=PASSWORD) as hidden:
            self.assertEqual(cli._password(), PASSWORD)
            visible.assert_not_called()
            hidden.assert_called_once_with("Password: ")

    def test_visible_code_and_optional_hidden_code(self):
        from unittest.mock import Mock
        history = Mock()
        entries = ["existing command"]
        history.get_current_history_length.side_effect = lambda: len(entries)
        history.remove_history_item.side_effect = lambda i: entries.pop(i)
        def echo(prompt):
            self.assertEqual(prompt, "CODE: ")
            entries.append(OTP)
            return OTP
        with patch.dict(sys.modules, {"readline":history}), \
                patch.dict(os.environ, {"PIDAILEY_HIDE_CODE":""}), \
                patch("builtins.input", echo), patch("getpass.getpass") as hidden:
            self.assertEqual(cli._verification_code(), OTP)
            hidden.assert_not_called()
            self.assertEqual(entries, ["existing command"])
        with patch.dict(os.environ, {"PIDAILEY_HIDE_CODE":"1"}), \
                patch.object(cli, "_tty_input", return_value=True), \
                patch("builtins.input") as visible, patch("getpass.getpass", return_value=OTP) as hidden:
            self.assertEqual(cli._verification_code(), OTP)
            visible.assert_not_called()
            hidden.assert_called_once_with("CODE: ")

    def test_tty_secret_never_echoes_on_getpass_fallback(self):
        import warnings
        from getpass import GetPassWarning
        def fallback(*args, **kw):
            warnings.warn("echo is unsafe", GetPassWarning)
            raise AssertionError("must never reach echo fallback")
        with patch.object(cli, "_tty_input", return_value=True), patch("getpass.getpass", fallback), patch("builtins.input") as echoed:
            with self.assertRaises(cli._SecureInputUnavailable):
                cli._secret("Password: ")
            echoed.assert_not_called()


if __name__ == "__main__":
    unittest.main()
