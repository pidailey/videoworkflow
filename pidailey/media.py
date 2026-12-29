"""Sample decoded frames and audio locally. Derived warnings require human review."""

from array import array
from difflib import SequenceMatcher
from pathlib import Path
from statistics import mean, pstdev
import math
import subprocess
import sys
from .editorial import words
from scripts import workflow as wf


def ff(*args, timeout=600):
    return subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-loglevel",
            "error",
            "-protocol_whitelist",
            "file,pipe",
            *map(str, args),
        ],
        capture_output=True,
        check=True,
        timeout=timeout,
    ).stdout


def _review_duration(path,*,reference=False):
    _,duration=wf.media_probe(path)
    if not math.isfinite(duration) or duration<=0 or (not reference and duration>1500):
        raise ValueError("Review media exceeds current 25-minute maximum; do not silently truncate.")
    return duration


def frames(path,*,reference_sample=False):
    # Six samples/second at 32x32 over the complete current export; this is
    # numerical sampling only, never proof of complete perceptual playback.
    duration=min(_review_duration(path,reference=reference_sample),1500)
    raw = ff(
        "-i",
        Path(path).resolve(),
        "-t",
        duration,
        "-vf",
        "fps=6,scale=32:32",
        "-pix_fmt",
        "gray",
        "-f",
        "rawvideo",
        "-",
    )
    if len(raw)<1024 or len(raw)%1024 or len(raw)//1024 < max(1,math.floor(duration*6)-2):
        raise ValueError("Missing or incomplete video sample timeline")
    return [raw[i : i + 1024] for i in range(0, len(raw), 1024)]


def difference(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / (255 * len(a))


def motion(path, reference=None):
    samples = frames(path)
    diffs = [difference(a, b) for a, b in zip(samples, samples[1:])]
    frozen, sudden, repeated = [], [], []
    start = 0
    for i, d in enumerate(diffs + [1.0]):
        if d > 0.005:
            if i - start >= 6:
                frozen.append([round(start / 6, 2), round(i / 6, 2)])
            start = i + 1
        if d > 0.32 and i < len(diffs):
            sudden.append(round((i + 1) / 6, 2))
        if i >= 12 and i % 6 == 0 and sum(diffs[i - 6 : i]) > 0.045:
            if all(
                difference(a, b) < 0.015
                for a, b in zip(samples[i - 12 : i - 6], samples[i - 6 : i])
            ):
                repeated.append(round(i / 6, 2))
    result = dict(
        fps_sampled=6,
        static_intervals=frozen,
        abrupt_changes=sudden,
        possible_loops=repeated,
        opening_motion=round(mean(diffs[:18] or [0]), 4),
        high_motion_fraction=round(sum(d > 0.15 for d in diffs) / max(1, len(diffs)), 3),
    )
    if reference:
        reference_duration=_review_duration(reference,reference=True)
        ref=frames(reference,reference_sample=True)
        result["reference_sample_scope"]={"source_duration_seconds":reference_duration,"sample_start_seconds":0,"sample_end_seconds":min(reference_duration,1500),"status":"partial" if reference_duration>1500 else "complete_timeline_sampling"}
        result["frame_count_delta"] = len(samples) - len(ref)
        result["regressions"] = [
            dict(at=round(i / 6, 2), delta=round(d, 3))
            for i, (a, b) in enumerate(zip(samples, ref))
            if (d := difference(a, b)) > 0.08
        ]
    return result


def audio(path):
    duration=_review_duration(path)
    pcm = array("h")
    pcm.frombytes(
        ff(
            "-i",
            Path(path).resolve(),
            "-t",
            duration,
            "-vn",
            "-ac",
            1,
            "-ar",
            16000,
            "-f",
            "s16le",
            "-",
        )
    )
    if sys.byteorder != "little":
        pcm.byteswap()
    if not pcm or abs(len(pcm)/16000-duration)>.25:
        raise ValueError("missing or incomplete audio sample timeline")
    envelope = []
    for i in range(0, len(pcm), 1600):
        part = pcm[i : i + 1600]
        envelope.append(10 * math.log10(max(1, mean(x * x for x in part)) / 32768**2))
    return envelope, sum(abs(x) >= 32760 for x in pcm)


def sound_review(path, d):
    levels, clipped = audio(path)
    pauses = []
    start = 0
    for i, db in enumerate(levels + [0]):
        if db > -45:
            if i - start >= 8:
                pauses.append([start / 10, i / 10])
            start = i + 1
    report = dict(
        quiet_intervals=pauses,
        near_clipped_samples=clipped,
        loud_end=levels[-1] > -25,
        transcript="not supplied",
        masking="stems unavailable",
    )
    if d.get("recognized") and d.get("script"):
        a, b = words(d["script"]), words(d["recognized"])
        report["transcript"] = [
            dict(expected=" ".join(a[i:j]), heard=" ".join(b[k:l]))
            for op, i, j, k, l in SequenceMatcher(None, a, b, autojunk=False).get_opcodes()
            if op != "equal"
        ]
    if d.get("voice") and d.get("bed"):
        voice, _ = audio(d["voice"])
        bed, _ = audio(d["bed"])
        report["masking"] = [
            i / 10 for i, (a, b) in enumerate(zip(voice, bed)) if a > -42 and a - b < 6
        ]
    return report


def thumbnail(path, folder, text_box=None):
    target = Path(folder)
    target.mkdir(parents=True, exist_ok=True)
    wf.thumbnail_quality(Path(path))
    previews = []
    for w in (120, 180, 320):
        out = target / f"preview-{w}.png"
        ff("-i", Path(path).resolve(), "-frames:v", 1, "-vf", f"scale={w}:-1", "-y", out)
        data = ff("-i", out, "-pix_fmt", "gray", "-f", "rawvideo", "-")
        h = len(data) // w
        if text_box:
            x, y, bw, bh = text_box
            if not (0 <= x < x + bw <= 1 and 0 <= y < y + bh <= 1):
                raise ValueError("normalized text box required")
            data = b"".join(
                data[i * w + int(x * w) : i * w + int((x + bw) * w)]
                for i in range(int(y * h), int((y + bh) * h))
            )
        if not data:
            raise ValueError("empty preview region")
        previews.append(
            dict(
                path=str(out),
                contrast_sd=round(pstdev(data), 1),
                low_contrast=pstdev(data) < 30,
                small_text=bh * h < 12 if text_box else None,
            )
        )
    return previews


def review(d, folder):
    result = {}
    if d.get("video"):
        result["motion"] = motion(d["video"], d.get("reference"))
    if d.get("audio") or d.get("video"):
        result["sound"] = sound_review(d.get("audio") or d["video"], d)
    if d.get("thumbnail"):
        result["previews"] = thumbnail(d["thumbnail"], folder, d.get("text_box"))
    if not result:
        raise ValueError("provide video, audio or thumbnail")
    return result
