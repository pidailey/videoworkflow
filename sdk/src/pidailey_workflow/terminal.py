"""Secure Unicode-masked terminal input, with no echoing fallback.

The prompt only reads after the terminal's no-echo mode is established.
No credentials go into a shell command, environment variable, file, or log.
"""

import os
import sys
import unicodedata

MASK = "●"
_ERASE = "\b \b"


class SecureInputUnavailable(Exception):
    """The terminal cannot provide the required protected input mode."""


def _write(out, value):
    out.write(value)
    out.flush()


def _read_masked(read, out):
    chars = []
    escape = 0
    while True:
        char = read()
        if char == "":
            raise EOFError
        if char in ("\r", "\n"):
            return "".join(chars)
        if char == "\x03":
            raise KeyboardInterrupt
        if char == "\x04":
            raise EOFError
        # Ignore terminal navigation sequences rather than accidentally add them.
        if char == "\x1b":
            escape = 1
            continue
        if escape:
            if escape == 1:
                escape = 2 if char in ("[", "O") else 0
            elif "@" <= char <= "~":
                escape = 0
            continue
        if char in ("\x7f", "\b"):
            if chars:
                chars.pop()
                _write(out, _ERASE)
            continue
        if char == "\x15":
            if chars:
                _write(out, _ERASE * len(chars))
                chars.clear()
            continue
        # Preserve Unicode code points, including combining marks and joiners;
        # discard control keys and unpaired surrogates, never print input.
        if len(char) != 1 or unicodedata.category(char) in ("Cc", "Cs"):
            continue
        if len(chars) >= 1024:
            raise ValueError("Protected input exceeds the supported size.")
        chars.append(char)
        _write(out, MASK)


def _prompt_and_read(prompt, read, out):
    _write(out, prompt)
    try:
        return _read_masked(read, out)
    finally:
        _write(out, "\n")


def _posix_masked(inp, out, prompt, termios):
    try:
        fd = inp.fileno()
        saved = termios.tcgetattr(fd)
        masked = saved[:]
        masked[6] = saved[6][:]
        disabled = termios.ECHO | termios.ICANON | getattr(termios, "ECHONL", 0)
        masked[3] &= ~disabled
        masked[3] |= termios.ISIG
        masked[6][termios.VMIN] = 1
        masked[6][termios.VTIME] = 0
    except (OSError, ValueError, TypeError, AttributeError, termios.error):
        raise SecureInputUnavailable from None
    try:
        try:
            # Discard type-ahead and use the actual stdin terminal, not /dev/tty.
            termios.tcsetattr(fd, termios.TCSAFLUSH, masked)
            actual = termios.tcgetattr(fd)
            controls = [actual[6][termios.VMIN], actual[6][termios.VTIME]]
            values = [v if isinstance(v, int) else ord(v) for v in controls]
            if actual[3] & disabled or values != [1, 0]:
                raise SecureInputUnavailable
        except (OSError, ValueError, TypeError, AttributeError, termios.error):
            raise SecureInputUnavailable from None
        return _prompt_and_read(prompt, lambda: inp.read(1), out)
    finally:
        try:
            # Also discard unread pasted characters before echo is restored.
            termios.tcsetattr(fd, termios.TCSAFLUSH, saved)
        except (OSError, ValueError, TypeError, AttributeError, termios.error):
            raise SecureInputUnavailable from None


def _windows_read(getwch):
    """Read a real Windows console key, without echoing extended keys."""
    while True:
        char = getwch()
        if char in ("\x00", "\xe0"):
            getwch()  # discard the second part of an extended keyboard code
            continue
        if char and "\ud800" <= char <= "\udbff":
            low = getwch()
            if "\udc00" <= low <= "\udfff":
                return chr(0x10000 + ((ord(char) - 0xd800) << 10) + ord(low) - 0xdc00)
            # An invalid surrogate must not swallow an Enter/interrupt.
            return low
        return char


def masked_input(prompt, *, inp=None, out=None):
    """Read masked input from an interactive terminal or fail closed.

    Unix/iOS streams must support termios with disabled echo verified before
    reading. Windows uses its no-echo native console reader.
    """
    inp = sys.stdin if inp is None else inp
    out = sys.stderr if out is None else out
    try:
        if not inp.isatty() or not out.isatty():
            raise SecureInputUnavailable
        encoding = getattr(out, "encoding", None)
        if encoding:
            MASK.encode(encoding)
    except (OSError, UnicodeError, LookupError, AttributeError):
        raise SecureInputUnavailable from None
    if os.name == "nt":
        try:
            import msvcrt
        except ImportError:
            raise SecureInputUnavailable from None
        try:
            return _prompt_and_read(prompt, lambda: _windows_read(msvcrt.getwch), out)
        except (OSError, UnicodeError):
            raise SecureInputUnavailable from None
    try:
        import termios
    except ImportError:
        raise SecureInputUnavailable from None
    try:
        return _posix_masked(inp, out, prompt, termios)
    except (OSError, UnicodeError):
        raise SecureInputUnavailable from None
