"""Load one explicitly selected auth.subhajitkey file, without logging it."""
import re
import shlex
import stat
from pathlib import Path

FILENAME = "auth.subhajitkey"
MIN_BYTES = 43
MAX_BYTES = 45
_TOKEN = re.compile(r"([A-Za-z0-9_-]{43})(?:\r?\n)?")


def normalized_token(value):
    match = _TOKEN.fullmatch(value) if isinstance(value, str) and MIN_BYTES <= len(value) <= MAX_BYTES else None
    if match is None:
        raise ValueError("Invalid auth token")
    return match.group(1)


def _candidates(entered):
    if not isinstance(entered, str) or not entered.strip() or len(entered) > 8192 or "\0" in entered:
        return
    raw = entered.strip()
    # Direct literal paths (Windows and UNIX) first, then shell quotes
    # or UNIX escaped-space form emitted by terminal drag and drop.
    yield raw
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in ("'", '"'):
        yield raw[1:-1]
    try:
        parts = shlex.split(raw)
    except ValueError:
        return
    if len(parts) == 1:
        yield parts[0]


def read_auth_file(entered):
    """Accept exactly one regular, bounded auth key file. Never execute input."""
    for candidate in dict.fromkeys(_candidates(entered)):
        try:
            path = Path(candidate).expanduser()
            if path.name != FILENAME:
                continue
            info = path.stat()
            if not stat.S_ISREG(info.st_mode) or not MIN_BYTES <= info.st_size <= MAX_BYTES:
                continue
            with path.open("rb") as source:
                raw = source.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES:
                continue
            return normalized_token(raw.decode("ascii"))
        except (OSError, ValueError, UnicodeError, RuntimeError):
            continue
    raise ValueError("Select a valid auth.subhajitkey file") from None
