"""Secure masked input regressions: synthetic keys and an actual POSIX PTY."""

import io
import os
import select
import signal
import subprocess
import sys
import time
import unittest
from unittest.mock import Mock

from pidailey_workflow.terminal import (
    MASK, SecureInputUnavailable, _posix_masked, _read_masked,
    _windows_read, masked_input,
)

try:
    import pty
    import termios
except ImportError:
    pty = termios = None


class MaskingTests(unittest.TestCase):
    def test_unicode_backspace_and_return(self):
        out = io.StringIO()
        keys = iter(["a", "é", "中", "\x7f", "🙂", "\r"])
        value = _read_masked(lambda: next(keys), out)
        self.assertEqual(value, "aé🙂")
        self.assertEqual(out.getvalue(), MASK * 3 + "\b \b" + MASK)
        self.assertNotIn("aé", out.getvalue())

    def test_delete_kill_line_navigation_and_newline(self):
        out = io.StringIO()
        keys = iter(["x", "y", "\x15", "\x7f", "\x1b", "[", "D", "z", "\n"])
        self.assertEqual(_read_masked(lambda: next(keys), out), "z")
        self.assertEqual(out.getvalue(), MASK * 2 + "\b \b" * 2 + MASK)

    def test_windows_extended_key_and_surrogate_pair(self):
        keys = iter(["\xe0", "K", "\ud83d", "\ude42", "x", "\b", "\r"])
        out = io.StringIO()
        value = _read_masked(lambda: _windows_read(lambda: next(keys)), out)
        self.assertEqual(value, "🙂")
        self.assertEqual(out.getvalue(), MASK * 2 + "\b \b")

    def test_eof_and_interrupt_never_echo(self):
        for key, kind in (("", EOFError), ("\x04", EOFError), ("\x03", KeyboardInterrupt)):
            with self.subTest(key=repr(key)):
                keys = iter(["x", key])
                out = io.StringIO()
                with self.assertRaises(kind):
                    _read_masked(lambda: next(keys), out)
                self.assertEqual(out.getvalue(), MASK)

    def test_non_tty_never_reads(self):
        inp, out = Mock(), Mock()
        inp.isatty.return_value = False
        with self.assertRaises(SecureInputUnavailable):
            masked_input("Password", inp=inp, out=out)
        inp.read.assert_not_called()
        out.write.assert_not_called()

    @unittest.skipIf(termios is None, "POSIX termios unavailable")
    def test_unreliable_echo_control_fails_before_read_and_restores(self):
        inp = Mock()
        inp.fileno.return_value = 7
        out = io.StringIO()
        fake = Mock()
        for attr in ("ECHO", "ICANON", "ECHONL", "ISIG", "VMIN", "VTIME", "TCSAFLUSH"):
            setattr(fake, attr, getattr(termios, attr))
        fake.error = termios.error
        saved = [0, 0, 0, fake.ECHO | fake.ICANON, 0, 0, [0] * 32]
        fake.tcgetattr.side_effect = [saved, saved]  # unchanged readback
        with self.assertRaises(SecureInputUnavailable):
            _posix_masked(inp, out, "Password", fake)
        inp.read.assert_not_called()
        self.assertEqual(out.getvalue(), "")
        self.assertEqual(fake.tcsetattr.call_count, 2)
        self.assertEqual(fake.tcsetattr.call_args.args[-1], saved)


@unittest.skipUnless(os.name == "posix" and pty is not None, "POSIX PTY unavailable")
class PTYTests(unittest.TestCase):
    def _read_until(self, fd, buffer, expected, count=1, timeout=5):
        expires = time.monotonic() + timeout
        while buffer.count(expected) < count and time.monotonic() < expires:
            ready, _, _ = select.select([fd], [], [], max(0, expires - time.monotonic()))
            if ready:
                buffer += os.read(fd, 4096)
        self.assertGreaterEqual(buffer.count(expected), count, repr(buffer))
        return buffer

    def _start(self):
        master, slave = pty.openpty()
        before = termios.tcgetattr(slave)
        program = (
            "from pidailey_workflow.terminal import masked_input\n"
            "try:\n"
            " value=masked_input('Password (hidden as ●, press Return): ')\n"
            " print('MATCH' if value == 'aé🙂' else 'MISMATCH', flush=True)\n"
            "except KeyboardInterrupt:\n"
            " print('INTERRUPTED', flush=True)\n"
        )
        proc = subprocess.Popen(
            [sys.executable, "-c", program], stdin=slave, stdout=slave, stderr=slave,
        )
        return proc, master, slave, before

    def test_real_pty_masks_each_character_before_return(self):
        proc, master, slave, before = self._start()
        try:
            prompt = "Password (hidden as ●, press Return): ".encode()
            output = self._read_until(master, b"", prompt)
            self.assertFalse(termios.tcgetattr(slave)[3] & (termios.ECHO | termios.ICANON))
            # Prompt mentions one mask; each Unicode character must add a mask
            # before Enter, and actual input bytes must never appear in output.
            for i, char in enumerate(("a", "é", "中"), 2):
                os.write(master, char.encode())
                output = self._read_until(master, output, MASK.encode(), i)
            os.write(master, b"\x7f")
            output = self._read_until(master, output, b"\b \b")
            os.write(master, "🙂".encode())
            output = self._read_until(master, output, MASK.encode(), 5)
            os.write(master, b"\r")
            output = self._read_until(master, output, b"MATCH")
            self.assertEqual(proc.wait(timeout=5), 0)
            self.assertNotIn(b"MISMATCH", output)
            for secret in ("aé", "中", "🙂"):
                self.assertNotIn(secret.encode(), output)
            self.assertEqual(termios.tcgetattr(slave), before)
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)
            os.close(master)
            os.close(slave)

    def test_pty_interrupt_restores_echo(self):
        proc, master, slave, before = self._start()
        try:
            output = self._read_until(master, b"", b"press Return): ")
            os.write(master, b"x")
            output = self._read_until(master, output, MASK.encode(), 2)
            proc.send_signal(signal.SIGINT)
            self._read_until(master, output, b"INTERRUPTED")
            self.assertEqual(proc.wait(timeout=5), 0)
            self.assertEqual(termios.tcgetattr(slave), before)
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)
            os.close(master)
            os.close(slave)


if __name__ == "__main__":
    unittest.main()
