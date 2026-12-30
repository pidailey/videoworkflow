"""Creator-reviewed visual guidance; no model, rendering or execution controls."""
import math
import re
import time
from .account_tools import HEAD, integer, matches
from .errors import ProtocolError

PATH = "/api/visual-quality"
EFFORT = ("low", "medium", "high")
STYLE_ID = re.compile(r"[a-f0-9]{32}")
STYLE_SHA = re.compile(r"[a-f0-9]{64}")
_STYLE = re.compile(r"style-[a-f0-9]{16}")
_MOTION = re.compile(r"motion-[a-f0-9]{16}")
_COLOR = re.compile(r"#[0-9A-F]{6}")
_TRANSITIONS = frozenset(("cut", "jump", "flash", "fade", "dissolve", "wipe", "other"))
_COMPOSITION = frozenset(("luma", "contrast", "saturation", "edgeDensity", "edgeX", "edgeY"))
_CONTROLS = {"mode", "presets", "captionPreset", "palette", "caption", "beatSeconds", "zoom", "pan", "transitions", "composition"}


def _exact(v, keys):
    return isinstance(v, dict) and set(v) == set(keys)


def _range(v, lo, hi):
    return type(v) in (int, float) and lo <= v <= hi and math.isfinite(v)


def _nonzero(pattern, value):
    return matches(pattern, value) and any(c != "0" for c in value)


def selection(value):
    """Accept only the creation request shape, never caller-supplied style controls."""
    if _exact(value, ("mode", "level")) and value["mode"] == "effort" and value["level"] in EFFORT:
        return dict(value)
    if _exact(value, ("mode", "style_id")) and value["mode"] == "saved_style" and _nonzero(STYLE_ID, value["style_id"]):
        return dict(value)
    raise ValueError("Choose one Visual Quality: Low, Medium, High, or a saved style ID.")


def _controls(v):
    if not _exact(v, _CONTROLS) or v["mode"] != "default":
        return False
    presets = v["presets"]
    caption = v["caption"]
    return (_exact(presets, ("style", "motion")) and matches(_STYLE, presets["style"])
            and matches(_MOTION, presets["motion"])
            and (v["captionPreset"] == "brand" or matches(_STYLE, v["captionPreset"]))
            and isinstance(v["palette"], list) and 2 <= len(v["palette"]) <= 6
            and all(matches(_COLOR, x) for x in v["palette"])
            and (caption is None or (v["captionPreset"] != "brand" and _exact(caption, ("baseline", "letterHeight"))
                  and _range(caption["baseline"], 0, 1) and _range(caption["letterHeight"], 0, .11)))
            and _range(v["beatSeconds"], .001, 7200) and _range(v["zoom"], -.12, .12)
            and isinstance(v["pan"], list) and len(v["pan"]) == 2 and all(_range(x, -.07, .07) for x in v["pan"])
            and isinstance(v["transitions"], dict) and set(v["transitions"]) <= _TRANSITIONS
            and all(integer(x, 1) for x in v["transitions"].values())
            and isinstance(v["composition"], dict) and (not v["composition"] or (set(v["composition"]) == _COMPOSITION
                  and all(_range(x, 0, 1) for x in v["composition"].values()))))


def projected_quality(value, expected=None):
    """Validate exact public-safe pin; reject changed choice and unknown fields."""
    if _exact(value, ("mode", "level")) and value["mode"] == "effort" and value["level"] in EFFORT:
        chosen = value
    elif (_exact(value, ("mode", "style_id", "style_sha256", "controls")) and value["mode"] == "saved_style"
          and _nonzero(STYLE_ID, value["style_id"]) and _nonzero(STYLE_SHA, value["style_sha256"]) and _controls(value["controls"])):
        chosen = {"mode": "saved_style", "style_id": value["style_id"]}
    else:
        raise ProtocolError("Invalid visual-quality projection.")
    if expected is not None and chosen != expected:
        raise ProtocolError("Visual-quality choice differs from the reviewed request.")
    return value


def _name(value):
    if (not isinstance(value, str) or value != value.strip() or not value
            or any(ord(c) < 32 or 127 <= ord(c) <= 159 for c in value)):
        return False
    try:
        return len(value.encode("utf-8")) <= 70
    except UnicodeError:
        return False


def _style_row(row):
    from datetime import datetime
    if (not _exact(row, ("style_id", "name", "style_sha256", "createdAt"))
            or not _nonzero(STYLE_ID, row["style_id"]) or not _nonzero(STYLE_SHA, row["style_sha256"])
            or not _name(row["name"]) or not isinstance(row["createdAt"], str)
            or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{3})?(?:Z|\+00:00)", row["createdAt"])):
        raise ProtocolError("Invalid saved style metadata.")
    try:
        datetime.fromisoformat(row["createdAt"].replace("Z", "+00:00"))
    except ValueError:
        raise ProtocolError("Invalid saved style timestamp.") from None
    return dict(row)


class VisualQualityOperations:
    def visual_styles(self):
        """List available saved styles for your authenticated creator account."""
        self._approved_workspace(full=True)
        result, _ = self._request("GET", PATH, 200, authenticated=True)
        if (not _exact(result, ("styles", "available")) or result["available"] is not True
                or not isinstance(result["styles"], list) or len(result["styles"]) > 100):
            raise ProtocolError("Invalid saved visual styles response.")
        rows = [_style_row(row) for row in result["styles"]]
        if len({row["style_id"] for row in rows}) != len(rows):
            raise ProtocolError("Duplicate saved style ID.")
        return {"available": True, "styles": rows}

    def save_visual_style(self, run, creation_instance, expected_head, expected_revision, name, *, confirmed=False):
        """Save a verified reference run's controls after explicit creator review."""
        from .run_lifecycle import INSTANCE, valid_run
        if (confirmed is not True or not valid_run("video", run) or not matches(INSTANCE, creation_instance)
                or not matches(HEAD, expected_head) or not integer(expected_revision, 1) or not _name(name)):
            raise ValueError("An exact reviewed run, confirmation and a valid style name are required.")
        self._approved_workspace(full=True)
        body = dict(action="save-style", run=run, creation_instance=creation_instance, expected_head=expected_head,
                    expected_revision=expected_revision, name=name, confirmed=True)
        # Only an exact durable pending acknowledgment authorizes a bounded,
        # same-request continuation; all other responses fail without a retry.
        session = self._session
        for attempt in range(4):
            result, _, status = self._request("POST", PATH, 200, body=body, authenticated=True,
                                              style_continuation=True)
            if status == 200:
                style = _style_row(result)
                if style["name"] != name:
                    raise ProtocolError("Saved style name differs from the reviewed request.")
                return style
            if (not _exact(result, ("pending", "retry_after_seconds")) or result["pending"] is not True
                    or type(result["retry_after_seconds"]) is not int or result["retry_after_seconds"] != 1
                    or not session or session != self._session):
                raise ProtocolError("Invalid saved style continuation.")
            if attempt < 3:
                time.sleep(result["retry_after_seconds"])
        raise ProtocolError("Saved style pending; review the current style list before retrying.")
