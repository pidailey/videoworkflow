"""Email/code sign-in, privacy and real visible terminal input."""
import contextlib
import io
import os
import subprocess
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from pidailey_workflow import cli, WorkflowClient, InvalidCredentialsError, ProtocolError
from test_client import EMAIL, AUTH_CHALLENGE, auth_responses, MockOpener, Response, failure
from test_cli import APPROVED


class EmailAuthTests(unittest.TestCase):
    def test_email_sign_in_visible_on_tty_and_redirected_input(self):
        for tty in (True,False):
            c=Mock()
            c.begin_login.return_value=AUTH_CHALLENGE
            c.workspace.return_value=APPROVED
            out,err=io.StringIO(),io.StringIO()
            with patch.object(cli,"WorkflowClient",return_value=c),patch.object(cli,"_tty_input",return_value=tty), \
                 patch.object(cli,"open_session_store",return_value=None),patch("getpass.getpass") as hidden, \
                 patch("builtins.input",side_effect=[EMAIL,"012345","logout"]) as prompt,patch.object(cli.guided_cli,"available",return_value=False), \
                 contextlib.redirect_stdout(out),contextlib.redirect_stderr(err):
                self.assertEqual(cli.main(["login"]),0)
            hidden.assert_not_called()
            self.assertEqual([call.args[0] for call in prompt.call_args_list[:2]],["Email: ","CODE: "])
            c.begin_login.assert_called_once_with(EMAIL)
            c.verify.assert_called_once_with(AUTH_CHALLENGE["challenge"],"012345")
            c.logout.assert_called_once_with()
            self.assertNotIn(EMAIL,out.getvalue()+err.getvalue())
            self.assertNotIn("012345",out.getvalue()+err.getvalue())

    def test_old_auth_modes_and_signup_are_not_accepted(self):
        for args in (["login","written_key"],["signup"],["login",EMAIL]):
            with patch.object(cli,"WorkflowClient") as factory, contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                cli.main(args)
            factory.assert_not_called()

    @unittest.skipUnless(os.name=="posix","PTY exercise requires POSIX")
    def test_visible_email_and_code_actual_pty(self):
        import errno
        import fcntl
        import pty
        import select
        import struct
        import termios
        master,slave=pty.openpty()
        fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack("HHHH",24,38,0,0))
        script="""
import sys
from unittest.mock import Mock,patch
from pidailey_workflow import cli
from test_client import EMAIL,AUTH_CHALLENGE
from test_cli import APPROVED
client=Mock()
client.begin_login.return_value=AUTH_CHALLENGE
client.workspace.return_value=APPROVED
with patch.object(cli,"WorkflowClient",return_value=client),patch.object(cli,"_interactive",return_value=0):
    rc=cli.main(["login"])
client.begin_login.assert_called_once_with(EMAIL)
client.verify.assert_called_once_with(AUTH_CHALLENGE["challenge"],"012345")
sys.exit(rc)
"""
        package_root=Path(cli.__file__).resolve().parents[1]
        env=dict(os.environ,PIDAILEY_NO_REMEMBER="1",PIDAILEY_HIDE_CODE="1",NO_COLOR="1",
                 PYTHONPATH=os.pathsep.join([str(package_root),str(Path(__file__).resolve().parent)]))
        proc=subprocess.Popen([sys.executable,"-B","-c",script],stdin=slave,stdout=slave,stderr=slave,env=env)
        os.close(slave);output=b""
        def read_until(needle=None):
            nonlocal output
            deadline=time.monotonic()+45
            while time.monotonic()<deadline:
                if needle and needle in output:return
                if select.select([master],[],[],.1)[0]:
                    try:chunk=os.read(master,8192)
                    except OSError as exc:
                        if exc.errno!=errno.EIO:raise
                        break
                    if not chunk:break
                    output+=chunk
                elif proc.poll() is not None:break
            if needle is not None:self.assertIn(needle,output)
        try:
            read_until(b"Email: ")
            os.write(master,(EMAIL+"\n").encode())
            read_until(b"CODE: ")
            os.write(master,b"012345\n")
            read_until()
            self.assertEqual(proc.wait(timeout=45),0)
            self.assertEqual(output.count(EMAIL.encode()),1)
            self.assertEqual(output.count(b"012345"),1)
            self.assertNotIn(b"Auth Key:",output)
            self.assertNotIn(b"Auth Token:",output)
        finally:
            if proc.poll() is None:proc.kill();proc.wait()
            os.close(master)

    def test_unknown_or_malformed_challenge_never_creates_session(self):
        for responses in ((failure(401),),(Response({"ok":True,"challenge":"invalid","email":EMAIL,"expiresIn":600},202),)):
            c=WorkflowClient(_opener=MockOpener(*responses))
            with self.assertRaises((InvalidCredentialsError,ProtocolError)):
                c.begin_login(EMAIL)
            self.assertIsNone(c._session)
