"""Registered auth file and typed-token sign-in without leaking secret material."""
import contextlib
import io
import os
import subprocess
import sys
import time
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

    def test_written_key_visible_input_and_verification(self):
        for tty in (True, False):
            c = Mock()
            c.begin_login.return_value = AUTH_CHALLENGE
            c.workspace.return_value = APPROVED
            out, err = io.StringIO(), io.StringIO()
            with patch.object(cli,"WorkflowClient",return_value=c),patch.object(cli,"_tty_input",return_value=tty), \
                 patch.object(cli,"open_session_store",return_value=None),patch("getpass.getpass") as hidden, \
                 patch("builtins.input",side_effect=[KEY,"012345","logout"]) as prompt,patch.object(cli.guided_cli,"available",return_value=False), \
                 contextlib.redirect_stdout(out),contextlib.redirect_stderr(err):
                self.assertEqual(cli.main(["login","written_key"]),0)
            hidden.assert_not_called()
            self.assertEqual([call.args[0] for call in prompt.call_args_list[:2]], ["Auth Token: ", "CODE: "])
            c.begin_login.assert_called_once_with(KEY)
            c.verify.assert_called_once_with(AUTH_CHALLENGE["challenge"],"012345")
            c.logout.assert_called_once_with()
            self.assertNotIn(KEY,out.getvalue()+err.getvalue())
            self.assertNotIn("012345",out.getvalue()+err.getvalue())

    @unittest.skipUnless(os.name == "posix", "PTY exercise requires POSIX")
    def test_cli_visible_login_pty(self):
        import errno
        import pty
        import select
        with tempfile.TemporaryDirectory(prefix="auth file ") as temp:
            path = Path(temp) / "auth.subhajitkey"
            path.write_text(KEY)
            for written in (False, True):
                with self.subTest(written=written):
                    master, slave = pty.openpty()
                    # Exercise the CLI's normal authentication entry point with
                    # a mocked server only. Synthetic values never leave this process.
                    script = """
import sys
from unittest.mock import Mock, patch
from pidailey_workflow import cli
from test_client import KEY, AUTH_CHALLENGE
from test_cli import APPROVED
client=Mock()
client.begin_login.return_value=AUTH_CHALLENGE
client.workspace.return_value=APPROVED
with patch.object(cli, "WorkflowClient", return_value=client), patch.object(cli, "_interactive", return_value=0):
    rc=cli.main(sys.argv[1:])
client.begin_login.assert_called_once_with(KEY)
client.verify.assert_called_once_with(AUTH_CHALLENGE["challenge"],"012345")
sys.exit(rc)
"""
                    package_root = Path(cli.__file__).resolve().parents[1]
                    tests_dir = Path(__file__).resolve().parent
                    env = dict(os.environ, PIDAILEY_NO_REMEMBER="1", PIDAILEY_HIDE_CODE="1",
                               PYTHONPATH=os.pathsep.join([str(package_root), str(tests_dir)]))
                    args = ["login","written_key"] if written else ["login"]
                    proc = subprocess.Popen([sys.executable, "-B", "-c", script, *args], stdin=slave,
                                            stdout=slave, stderr=slave, env=env)
                    os.close(slave)
                    output = b""
                    def read_until(needle=None):
                        nonlocal output
                        deadline = time.monotonic() + 45
                        while time.monotonic() < deadline:
                            if needle and needle in output:
                                return
                            if select.select([master], [], [], .1)[0]:
                                try:
                                    chunk = os.read(master, 8192)
                                except OSError as exc:
                                    if exc.errno != errno.EIO:
                                        raise
                                    break
                                if not chunk:
                                    break
                                output += chunk
                            elif proc.poll() is not None:
                                break
                        if needle is not None:
                            self.assertIn(needle, output)
                    try:
                        read_until(b"Auth Token: " if written else b"Auth Key: ")
                        credential = KEY if written else shlex.quote(str(path))
                        os.write(master, (credential+"\n").encode())
                        read_until(b"CODE: ")
                        os.write(master,b"012345\n")
                        read_until()
                        self.assertEqual(proc.wait(timeout=45),0)
                        self.assertEqual(output.count(credential.encode()),1)
                        self.assertEqual(output.count(b"012345"),1)
                        self.assertNotIn(b"Hidden input unavailable",output)
                        if not written:
                            self.assertNotIn(KEY.encode(),output)
                    finally:
                        if proc.poll() is None:
                            proc.kill()
                            proc.wait()
                        os.close(master)

    def test_incorrect_proof_or_resolve_no_session_no_email_disclosure(self):
        for responses in ((failure(401),),(auth_responses()[0],failure(401)),(Response({"ok":True,"salt":"x","challenge":"R"*43,"expiresIn":120}),)):
            c=WorkflowClient(_opener=MockOpener(*responses))
            with self.assertRaises((InvalidCredentialsError,ProtocolError)):
                c.begin_login(KEY)
            self.assertIsNone(c._session)
