"""Registered auth file and typed-token sign-in without leaking secret material."""
import contextlib
import io
import shlex
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from pidailey_workflow import cli, WorkflowClient, InvalidCredentialsError, ProtocolError
from pidailey_workflow.auth_token import normalized_token, read_auth_file
from test_client import KEY, AUTH_CHALLENGE, auth_responses, MockOpener, Response, failure
from test_cli import APPROVED


class AuthTokenTests(unittest.TestCase):
    def test_drag_drop_file_path_forms_and_exact_filename(self):
        with tempfile.TemporaryDirectory(prefix="auth file ") as temp:
            valid = Path(temp) / "auth.subhajitkey"
            for ending in ("", "\n", "\r\n"):
                valid.write_bytes((KEY+ending).encode())
                for path in (str(valid), shlex.quote(str(valid)), str(valid).replace(" ", "\\ ")):
                    self.assertEqual(read_auth_file(path), KEY)
                self.assertEqual(normalized_token(KEY+ending), KEY)
            for path in (Path(temp)/"auth.subhajitkey.txt",Path(temp)/"other.key",Path(temp)/"AUTH.SUBHAJITKEY"):
                path.write_text(KEY)
                with self.assertRaises(ValueError): read_auth_file(str(path))
            for payload in (b"bad",b"K"*513,b"\xff"*43,b"K"*42+b"\x00", b" "+KEY.encode(), KEY.encode()+b" ", KEY.encode()+b"\r", KEY.encode()+b"\n\n", KEY.encode()+b"\t"):
                valid.write_bytes(payload)
                with self.assertRaises(ValueError) as caught: read_auth_file(str(valid))
                self.assertNotIn(str(valid), str(caught.exception))

    def test_typed_token_rejects_arbitrary_whitespace_without_network(self):
        c=WorkflowClient(_opener=MockOpener())
        for value in (" "+KEY, KEY+" ", KEY+"\r", KEY+"\n\n", KEY+"\t", "\n"+KEY):
            with self.assertRaises(ValueError):
                c.begin_login(value)
        self.assertEqual(c._opener.calls, [])

    def test_written_key_requires_private_input_and_verification(self):
        c = Mock()
        c.begin_login.return_value = AUTH_CHALLENGE
        c.workspace.return_value = APPROVED
        out, err = io.StringIO(), io.StringIO()
        with patch.object(cli,"WorkflowClient",return_value=c),patch.object(cli,"_tty_input",return_value=True), \
             patch.object(cli,"open_session_store",return_value=None),patch("getpass.getpass",return_value=KEY) as secret, \
             patch("builtins.input",side_effect=["012345","logout"]),patch.object(cli.guided_cli,"available",return_value=False), \
             contextlib.redirect_stdout(out),contextlib.redirect_stderr(err):
            self.assertEqual(cli.main(["login","written_key"]),0)
        secret.assert_called_once_with("Auth token: ")
        c.begin_login.assert_called_once_with(KEY)
        c.verify.assert_called_once_with(AUTH_CHALLENGE["challenge"],"012345")
        c.logout.assert_called_once_with()
        self.assertNotIn(KEY,out.getvalue()+err.getvalue())

        c.reset_mock()
        with patch.object(cli,"WorkflowClient",return_value=c),patch.object(cli,"_tty_input",return_value=False), \
             patch("builtins.input") as visible,contextlib.redirect_stdout(io.StringIO()),contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(cli.main(["login","written_key"]),1)
        visible.assert_not_called()
        c.begin_login.assert_not_called()

    def test_incorrect_proof_or_resolve_no_session_no_email_disclosure(self):
        for responses in ((failure(401),),(auth_responses()[0],failure(401)),(Response({"ok":True,"salt":"x","challenge":"R"*43,"expiresIn":120}),)):
            c=WorkflowClient(_opener=MockOpener(*responses))
            with self.assertRaises((InvalidCredentialsError,ProtocolError)):
                c.begin_login(KEY)
            self.assertIsNone(c._session)
