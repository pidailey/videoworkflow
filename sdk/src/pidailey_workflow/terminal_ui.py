"""Local, dependency-free terminal presentation; no network or authority changes."""
import json
import os
import re
import shutil
import sys
import threading
import time
import unicodedata
from itertools import cycle

_RESET = "\x1b[0m"
_PALETTE = {
    "brand": "\x1b[1;33m",       # restrained gold
    "heading": "\x1b[1m",
    "success": "\x1b[32m",
    "warning": "\x1b[33m",
    "error": "\x1b[31m",
    "muted": "\x1b[90m",
    "active": "\x1b[36m",
}
# Never treat projected server text as terminal markup.
_EMAIL = re.compile(r"(?i)[a-z0-9.!#$%&'*+/=?^_{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}")
_SECRET = re.compile(r"(?i)\b(?:bearer\s+[a-z0-9._~-]+|(?:api[_ -]?key|auth[_ -]?(?:key|token)|proof|password|access[_ -]?token|refresh[_ -]?token|session[_ -]?cookie|authorization)\s*[:=]\s*(?:bearer\s+)?\S+)")
_PRIVATE = frozenset(("email", "emailaddress", "password", "otp", "code", "verificationcode",
                      "auth", "authorization", "token", "accesstoken", "refreshtoken", "idtoken",
                      "cookie", "setcookie", "session", "sessioncookie", "challenge", "secret", "apikey",
                      "clientsecret", "credentials", "credential", "privatekey", "authkey", "key", "authtoken", "proof", "salt"))
_STATES = {
    "done": ("Completed", "success"),
    "claimed": ("Claimed", "active"),
    "pending": ("Pending", "warning"),
    "blocked": ("Blocked", "error"),
    "approved": ("Approved", "success"),
    "revoked": ("Revoked", "error"),
    "read_only": ("Read only", "muted"),
    "full": ("Full access", "success"),
    "none": ("No access", "warning"),
    "skipped": ("Skipped", "muted"),
}

def _env_flag(name):
    return os.environ.get(name, "").strip().lower() in ("1", "true", "yes", "on", "reduce")


def _tty(stream):
    try:
        return bool(stream.isatty())
    except (AttributeError, OSError, ValueError):
        return False


def is_interactive(stream=None):
    """Human display only on a TTY; PIDAILEY_OUTPUT=json opts out."""
    stream = sys.stdout if stream is None else stream
    return _tty(stream) and os.environ.get("PIDAILEY_OUTPUT", "").lower() != "json"


def line(value):
    """Safe one-line terminal text, without control characters or raw credentials."""
    value = _SECRET.sub("[private]", _EMAIL.sub("[email hidden]", str(value)))
    safe = []
    for ch in value:
        if unicodedata.category(ch).startswith("C") or ch in ("\u2028", "\u2029"):
            safe.append("\\x%02x" % ord(ch) if ord(ch) <= 255 else "\\u%04x" % ord(ch))
        else:
            safe.append(ch)
    return "".join(safe)


def _key(value):
    return re.sub("[^a-z0-9]", "", str(value).lower())


# Only human-oriented presentation changes. The wire keys and JSON output
# remain exact and copyable, including reviewed run/account identifiers.
_FIELD_LABELS = {
    "emailcode": "Email verification",
    "checkedat": "Checked at", "syncedat": "Synced at",
    "todayutc": "Today (UTC)", "last24h": "Last 24 hours",
    "cpup50ms": "CPU p50 (ms)", "cpup99ms": "CPU p99 (ms)",
    "d1": "D1 databases", "storagebytes": "Storage (bytes)",
    "requestsdaily": "Daily requests", "d1readsdaily": "Daily D1 reads",
    "d1writesdaily": "Daily D1 writes", "d1storagebytes": "D1 storage (bytes)",
    "d1databases": "D1 databases", "d1singlebytes": "Single database storage (bytes)",
    "crontriggers": "Cron triggers", "cpums": "CPU time (ms)",
    "hasreachedbuildminuteslimit": "Build minute limit reached",
    "buildminutesrefreshon": "Build quota refresh date",
    "drivepending": "Storage pending", "creationinstance": "Run instance ID",
    "accountid": "Account ID", "canadminusers": "Can manage users",
    "sha256": "SHA-256", "sizebytes": "Size (bytes)",
}


def _label(key):
    label = str(key).replace("_", " ")
    return _FIELD_LABELS.get(_key(key), label[:1].upper() + label[1:])


def _width(stream):
    try:
        width = os.get_terminal_size(stream.fileno()).columns
    except (AttributeError, OSError, ValueError):
        width = shutil.get_terminal_size((80, 24)).columns
    return max(16, min(width, 96))


def _safe_len(value):
    return sum(0 if unicodedata.combining(ch) else
               2 if unicodedata.east_asian_width(ch) in ("F", "W") else 1
               for ch in value)


def _split(value, width):
    """Wrap by terminal cells, not byte count, preserving long opaque IDs."""
    width = max(1, width)
    if value == "":
        return [""]
    result, buf, cells = [], "", 0
    for ch in value:
        n = _safe_len(ch)
        if buf and cells + n > width:
            # Wrap at the last space for prose when it does not waste a whole line.
            pos = buf.rfind(" ")
            if pos >= 0 and _safe_len(buf[:pos]) >= width // 2:
                result.append(buf[:pos])
                buf = buf[pos + 1:]
                cells = _safe_len(buf)
            else:
                result.append(buf)
                buf, cells = "", 0
        buf += ch
        cells += n
    if buf:
        result.append(buf)
    return result


class Terminal:
    def __init__(self, stream=None):
        self.stream = sys.stdout if stream is None else stream
        self.human = is_interactive(self.stream)
        self.width = _width(self.stream)
        self.encoding = getattr(self.stream, "encoding", None) or "ascii"
        modern_windows = (os.name != "nt" or
                          any(os.environ.get(k) for k in ("WT_SESSION", "ANSICON", "TERM_PROGRAM")) or
                          os.environ.get("ConEmuANSI") == "ON")
        self.ansi = (self.human and modern_windows and os.environ.get("TERM", "") != "dumb"
                     and "NO_COLOR" not in os.environ)
        self.animate = (self.human and os.environ.get("TERM", "") != "dumb"
                        and not _env_flag("PIDAILEY_REDUCED_MOTION"))
        # Probe the actual encoding, not the operating system or preferred locale.
        try:
            "●○◉─│›•·".encode(self.encoding)
            self.unicode = True
        except (UnicodeError, LookupError):
            self.unicode = False

    def glyph(self, rich, plain):
        return rich if self.unicode else plain

    def clean(self, value):
        # An encoding that cannot display a server's Unicode text degrades safely.
        clean = line(value)
        try:
            return clean.encode(self.encoding, errors="backslashreplace").decode(self.encoding)
        except (UnicodeError, LookupError):
            return clean.encode("ascii", errors="backslashreplace").decode("ascii")

    def paint(self, value, role):
        return (_PALETTE[role] + value + _RESET) if self.ansi and role in _PALETTE else value

    def put(self, value="", *, role=None, indent=0):
        value = self.clean(value)
        for piece in _split(value, self.width - indent):
            print(" " * indent + self.paint(piece, role), file=self.stream)

    def rule(self):
        self.put(self.glyph("─", "-") * self.width, role="muted")

    def heading(self, title, subtitle=None):
        self.put()
        self.put("PIDAILEY WORKFLOW", role="brand")
        self.rule()
        self.put(title, role="heading")
        if subtitle:
            self.put(subtitle)
        self.put()

    def field(self, key, value, *, indent=2):
        name = _label(key)
        shown, role = _display(value, key)
        self.put(f"{name}: {shown}", role=role, indent=indent)


def _display(value, key=""):
    if _key(key) in _PRIVATE:
        return "[private]", "muted"
    if isinstance(value, str) and value in _STATES and _key(key) in ("state", "status", "access"):
        return _STATES[value]
    if value is None:
        return "Not assigned" if _key(key) in ("agent", "canonicalagent", "effectiveagent", "plannedagent") else "Not recorded", None
    if isinstance(value, bool):
        return "Yes" if value else "No", None
    return str(value), None


def message(text, *, kind="info", stream=None):
    out = Terminal(stream)
    if not out.human:
        print(line(text) if _tty(out.stream) else text, file=out.stream, flush=True)
        return
    style = {"info": "heading", "success": "success", "warning": "warning", "error": "error"}.get(kind)
    prefix = {"success": "OK", "warning": "NOTE", "error": "ERROR"}.get(kind)
    for index, item in enumerate(str(text).splitlines() or [""]):
        out.put((prefix + "  " if prefix and index == 0 else "") + item, role=style)
    out.stream.flush()


def banner(text, *, stream=None):
    out = Terminal(stream)
    if not out.human:
        print(text, file=out.stream)
        return
    out.heading("Installation complete")
    # Preserve the repository's attribution, without inventing an account.
    for item in str(text).splitlines()[1:]:
        out.put(item)
    out.put("Next: pidailey help  /  pidailey login", role="active")
    out.put()


# Seven-row raster of the white lowercase p from assets/Pidailey-logo.png.b64.
# The terminal foreground (rather than forced white) remains readable on light
# and dark themes. The golden dot is a single genuinely round text glyph.
_LOGO = (
    "▄▄▄ ▄▄▄▄",
    "████▀▀███▄",
    "███    ███",
    "███   ▄███",
    "████████▀",
    "███  ▀▀",
    "███",
)
_LOGO_WIDTH = 24
_LOGO_HEIGHT = len(_LOGO)
# Unicode BLACK LARGE CIRCLE is a text glyph (not a colored emoji). Terminals
# with legacy encodings use the ordinary circle, and ASCII has a small fallback.
_LOGO_DOT = "⬤"
# A curved entry and eased landing with a tiny settling bounce. The single
# circular glyph is never assembled from rectangular cells.
_LOGO_PATH = ((21, 6), (21, 5), (20, 5), (20, 4), (19, 3), (18, 2),
              (17, 2), (16, 1), (15, 0), (14, 0), (13, 0),
              (12, 0), (11, 1), (11, 0))
_LOGO_DELAYS = (0.021, 0.022, 0.022, 0.023, 0.024, 0.025, 0.026,
                0.029, 0.032, 0.035, 0.040, 0.047, 0.054)


def _round_logo_dot(out):
    try:
        _LOGO_DOT.encode(out.encoding)
        return _LOGO_DOT
    except (UnicodeError, LookupError):
        return out.glyph("●", "*")


def _logo_frame(out, dot, trail=None, *, animated=False):
    width = _LOGO_WIDTH if animated else dot[0] + 2
    rows = [list(row.ljust(width)) for row in _LOGO]
    x, y = dot
    if trail is not None:
        tx, ty = trail
        if rows[ty][tx] == " ":
            rows[ty][tx] = out.paint("·", "warning")
    rows[y][x] = out.paint(_round_logo_dot(out), "brand")
    return "\n".join("".join(row) for row in rows)


def startup_logo(*, stream=None):
    """Left-aligned signature; bounded, accessible and script-safe.

    Static for no-color, reduced-motion, legacy/unknown terminals and tiny
    viewports. The fixed-size repaint does not clear the screen or hide cursor.
    """
    out = Terminal(stream)
    if not out.human:
        return
    try:
        "█▀▄●·".encode(out.encoding)
        rich = out.unicode
    except (UnicodeError, LookupError):
        rich = False
    try:
        size = os.get_terminal_size(out.stream.fileno())
    except (AttributeError, OSError, ValueError):
        size = None
    if not rich or out.width < 16 or (size is not None and
                                      (size.lines < 10 or size.columns < 16)):
        out.put("p " + out.glyph("●", "*"), role="brand")
        return
    animate = (out.animate and out.ansi and size is not None and
               size.columns >= _LOGO_WIDTH + 2 and size.lines >= 10)
    if not animate:
        print(_logo_frame(out, _LOGO_PATH[-1]), file=out.stream, flush=True)
        return
    for i, dot in enumerate(_LOGO_PATH):
        lead = ""
        if i:
            try:
                unchanged = os.get_terminal_size(out.stream.fileno()) == size
            except (AttributeError, OSError, ValueError):
                unchanged = False
            if not unchanged:
                out = Terminal(out.stream)
                out.put("p " + out.glyph("●", "*"), role="brand")
                return
            lead = f"\x1b[{_LOGO_HEIGHT}A\r"
        trail = _LOGO_PATH[i - 2] if 2 <= i < len(_LOGO_PATH) - 2 else None
        # One write per frame avoids an intermediate cleared/empty frame.
        out.stream.write(lead + _logo_frame(out, dot, trail, animated=True) + "\n")
        out.stream.flush()
        if i < len(_LOGO_DELAYS):
            time.sleep(_LOGO_DELAYS[i])


def startup_attribution(*, stream=None):
    """Copyright attribution belongs only to the no-argument guided launcher."""
    out = Terminal(stream)
    if out.human:
        symbol = "©" if out.unicode else "(c)"
        out.put(f"{symbol} 2026 Subhajit Maji", role="muted")
        out.stream.flush()


def welcome(*, stream=None):
    out = Terminal(stream)
    if not out.human:
        print("AUTHORIZED\nTo get started, use command: pidailey help", file=out.stream, flush=True)
        return
    out.heading("Your workspace")
    out.put(out.glyph("●", "*") + "  Signed in and authorized", role="success")
    out.put("Type help for commands or logout to end this session.")
    out.put()
    out.stream.flush()


def prompt(*, stream=None):
    out = Terminal(stream)
    # Readline-safe: the prompt is text only, with no embedded ANSI markers.
    return ("pidailey " + out.glyph("›", ">") + "  ") if out.human else "pidailey-workflow> "


def menu(title, options, *, hint=None, stream=None):
    out = Terminal(stream)
    out.heading(title)
    for key, label, description in options:
        out.put(f"  {key}  {label}", role="active")
        if description:
            out.put(description, indent=5)
    if hint:
        out.put()
        out.put(hint, role="muted")
    out.put()


def help_text(text, *, stream=None):
    out = Terminal(stream)
    if not out.human:
        print(text, file=out.stream)
        return
    lines = str(text).splitlines()
    out.heading(lines[0] if lines else "Help")
    for item in lines[1:]:
        if item.startswith("  "):
            # Keep syntax identical and scannable; no re-parsing or guessing.
            out.put(item, role="active")
        elif item.endswith(":"):
            out.put(item, role="heading")
        else:
            out.put(item)


def _step_table(out, rows, *, include_run=False):
    for row in rows:
        step = row.get("id", row.get("step", "?"))
        agent = (row.get("agent") or row.get("effective_agent") or "Unassigned")
        actual = row.get("state", "Not recorded")
        label, role = _display(actual, "state")
        # A state is always spelled out, even with color and Unicode disabled.
        prefix = out.clean(f"{row['run']} / {step}" if include_run and "run" in row else step)
        actor = out.clean(agent)
        mark = out.glyph("●", "*") if role in ("success", "active") else out.glyph("○", "-")
        if _safe_len(prefix) + _safe_len(actor) + _safe_len(label) + 10 <= out.width:
            left = f"  {prefix}  {out.glyph('│', '|')}  {actor}  "
            print(left + out.paint(out.clean(mark + " " + label), role), file=out.stream)
        else:
            out.put(prefix, role="heading", indent=2)
            out.put(actor + "  " + mark + " " + label, role=role, indent=4)
        for key, value in row.items():
            if key not in ("run", "id", "step", "agent", "effective_agent", "state"):
                _tree(out, key, value, 4)


def _run_steps(value):
    rows = value.get("steps")
    if isinstance(rows, dict):
        rows = [dict(r, id=k) for k, r in rows.items() if isinstance(r, dict)]
    return rows if isinstance(rows, list) else []


def _run(out, value, *, details):
    name = value.get("name", value.get("run", "Run"))
    out.put(name, role="heading")
    facts = []
    for key in ("format", "pipeline", "revision"):
        if key in value:
            facts.append(f"{key.capitalize()} {value[key]}")
    facts.append(f"Creator: {value.get('creator') or 'Unknown'}")
    if facts:
        out.put(("  " + out.glyph("│", "|") + "  ").join(facts), indent=2)
    rows = _run_steps(value)
    if rows:
        done = sum(row.get("state") == "done" for row in rows)
        total = len(rows)
        size = min(18, max(5, out.width - 27))
        filled = (done * size) // total
        progress = out.glyph("●", "#") * filled + out.glyph("○", "-") * (size - filled)
        out.put(f"{progress}  {done}/{total} completed", role="success" if done == total else "active", indent=2)
        if details:
            _step_table(out, rows)
        else:
            counts = [f"{sum(row.get('state') == state for row in rows)} {state}"
                      for state in ("claimed", "pending", "blocked", "skipped")
                      if any(row.get("state") == state for row in rows)]
            if counts:
                out.put(" · ".join(counts) if out.unicode else " | ".join(counts), indent=2)
    if details:
        for key, data in value.items():
            if key not in ("name", "run", "format", "pipeline", "revision", "steps", "creator"):
                _tree(out, key, data, 2)
    out.put()


def _tree(out, key, value, indent=0):
    indent = min(indent, max(0, out.width - 10))
    if _key(key) in _PRIVATE:
        out.field(key, "[private]", indent=indent)
    elif _key(key) == "report" and isinstance(value, str):
        out.put("Report", role="heading", indent=indent)
        for paragraph in value.splitlines():
            out.put(paragraph, indent=indent + 2)
    elif isinstance(value, dict):
        out.put(_label(key), role="heading", indent=indent)
        if value:
            for subkey, subvalue in value.items():
                _tree(out, subkey, subvalue, indent + 2)
        else:
            out.put("None recorded", indent=indent + 2)
    elif isinstance(value, list):
        out.put(_label(key), role="heading", indent=indent)
        if not value:
            out.put("None recorded", indent=indent + 2)
        for i, item in enumerate(value, 1):
            if isinstance(item, (dict, list)):
                _tree(out, f"Item {i}", item, indent + 2)
            else:
                out.put(out.glyph("›", ">") + " " + _display(item)[0], indent=indent + 2)
    else:
        out.field(key, value, indent=indent)


def _agent_view(out, value):
    data = value["data"]
    out.heading("Agent assignments", value.get("run"))
    for key in ("pipeline", "revision"):
        if key in value:
            out.field(key, value[key])
    out.put()
    for row in data["agents"]:
        out.put(row["agent"], role="heading", indent=2)
        if out.width >= 62:
            out.put("Assigned {assigned}  |  Claimed {claimed}  |  Done {done}  |  Pending {pending}".format(**row), indent=4)
        else:
            for key in ("assigned", "claimed", "done", "pending"):
                out.field(key, row[key], indent=4)
        _tree(out, "Steps", row["steps"], 4)
        out.put()
    if not data["agents"]:
        out.put("No recorded assignments.")
    _tree(out, "Unassigned", data.get("unassigned", []))
    for key, item in value.items():
        if key not in ("run", "pipeline", "revision", "view", "data"):
            _tree(out, key, item)


def emit(value, *, stream=None):
    """Preserve the existing JSON output byte-for-byte for pipes/explicit JSON."""
    out = Terminal(stream)
    if not out.human:
        print(json.dumps(value, indent=2, ensure_ascii=True), file=out.stream)
        return
    if isinstance(value, list):
        if not value:
            out.heading("Results")
            out.put("No entries found.")
        elif all(isinstance(r, dict) and "name" in r and "steps" in r for r in value):
            out.heading("Your runs", f"{len(value)} available")
            for row in value:
                _run(out, row, details=False)
        elif all(isinstance(r, dict) and {"run", "step", "agent", "state"} <= r.keys() for r in value):
            out.heading("Agent assignments", f"{len(value)} recorded")
            _step_table(out, value, include_run=True)
        else:
            out.heading("Results")
            _tree(out, "Items", value)
    elif isinstance(value, dict):
        if value.get("view") == "agents" and isinstance(value.get("data"), dict) and "agents" in value["data"]:
            _agent_view(out, value)
        elif {"status", "access", "runs"} <= value.keys():
            out.heading("Workspace")
            out.field("status", value["status"])
            out.field("access", value["access"])
            out.put()
            out.put(f"Shared runs  ({len(value['runs'])})", role="heading")
            for row in value["runs"]:
                _run(out, row, details=False)
            if not value["runs"]:
                out.put("No shared runs available.")
            for key, item in value.items():
                if key not in ("status", "access", "runs", "email"):
                    _tree(out, key, item)
        elif "name" in value and "steps" in value:
            out.heading("Run details")
            _run(out, value, details=True)
        elif isinstance(value.get("state"), dict) and "run" in value["state"] and "steps" in value["state"]:
            out.heading("Run details")
            _run(out, value["state"], details=True)
            for key, item in value.items():
                if key != "state":
                    _tree(out, key, item)
        else:
            out.heading("Result")
            for key, item in value.items():
                _tree(out, key, item)
    else:
        out.heading("Result")
        out.put(_display(value)[0])
    out.put()


def orbit_frames(out, length):
    """A single yellow dot travels continuously, without a colored trail."""
    if length < 3:
        raise ValueError("Orbit length must be at least three")
    # The reverse leg shares the endpoints with the forward leg: the head
    # never teleports from end to end, and each frame has fixed cell width.
    path = tuple(range(length)) + tuple(range(length - 2, 0, -1))
    dot = out.paint(out.glyph("●", "O"), "brand")
    for head in path:
        yield " " * head + dot + " " * (length - head - 1)


def spinner(call, *args, label="Connecting to Workflow", stream=None, **kwargs):
    """Animate only the duration of a real synchronous call; never delay or retry."""
    out = Terminal(stream)
    if not out.animate:
        return call(*args, **kwargs)
    orbit_size = min(9, max(3, (out.width - 12) // 2))
    frames = tuple(orbit_frames(out, orbit_size))
    caption = _split(out.clean(label), out.width - orbit_size - 2)[0]
    stopped = threading.Event()
    drawn = threading.Event()
    width = _safe_len(caption) + orbit_size + 2

    def animate():
        try:
            # Avoid flicker for fast requests, without imposing a delay on the caller.
            if stopped.wait(0.10):
                return
            for frame in cycle(frames):
                out.stream.write("\r" + frame + "  " + caption)
                drawn.set()
                out.stream.flush()
                if stopped.wait(0.075):
                    return
        except (OSError, ValueError, UnicodeError):
            return

    worker = threading.Thread(target=animate, daemon=True)
    try:
        try:
            worker.start()
        except RuntimeError:
            stopped.set()
        return call(*args, **kwargs)
    finally:
        stopped.set()
        if worker.ident is not None:
            worker.join(timeout=0.5)
        if drawn.is_set() and not worker.is_alive():
            try:
                out.stream.write("\r" + " " * width + "\r")
                out.stream.flush()
            except (OSError, ValueError):
                pass

