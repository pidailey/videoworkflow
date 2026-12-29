"""Private, Short-v7 artifact contract. Local files only; no provider/API writes.

Structural checks are not proof of factual claims, creative quality, natural
speech, or human listening. Timing from actual media is measured; ASR ranges
are tool-derived observations, and listening statements are explicit
attestations. Never create fabricated timestamps or claim media was listened
to merely because its bytes or metadata were validated.
"""
from __future__ import annotations

import argparse
from array import array
import hashlib
import json
import math
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import unicodedata

MIN_SECONDS, MAX_SECONDS = 30, 45
PREFERRED_SECONDS = (38, 42)
DRAFT_FILES = ("script.md", "voice-direction.md", "beat-sheet.json", "gemini-prompt.md")
EVIDENCE = frozenset(("MEASURED", "OBSERVED", "ESTIMATED", "INFERRED", "RECOMMENDED", "UNAVAILABLE"))
BEAT_FIELDS = frozenset((
    "id", "start_seconds", "end_seconds", "narrative_function", "spoken_text",
    "target_wpm", "emotion", "energy_1_to_10", "pitch_direction", "loudness_direction",
    "delivery", "emphasized_words", "pause_before_ms", "pause_after_ms",
    "pronunciation_notes", "visual_sync_cues", "transition_to_next_beat", "evidence_basis",
))
BEAT_SHEET_FIELDS = frozenset((
    "target_duration_seconds", "minimum_duration_seconds", "maximum_duration_seconds",
    "timing_status", "language", "word_count", "beats",
))
DIRECTION_SECTIONS = (
    "TIMING", "VOICE CHARACTERISTICS", "ACCENT AND PRONUNCIATION", "EMOTIONAL PERFORMANCE",
    "RATE, PITCH, ENERGY AND RHYTHM", "PAUSES, BREATHS AND EMPHASIS", "OPENING AND CLOSING",
    "EVIDENCE AND ADAPTATIONS", "RESTRICTIONS",
)
PROMPT_SECTIONS = (
    "ROLE", "PRODUCTION SPECIFICATIONS", "CREATIVE PERFORMANCE DIRECTION", "SENTENCE-BY-SENTENCE DELIVERY",
    "APPROVED SCRIPT", "STRICT GENERATION RULES", "OUTPUT",
)
STRICT_RULES = (
    "Do not rewrite, summarize, paraphrase, add, omit or substitute approved spoken words.",
    "Do not add an introduction, explanation or closing.",
    "Do not speak timestamps, headings or directions.",
    "Do not speak markup or formatting symbols.",
    "Use one narrator unless explicitly instructed otherwise.",
    "No background music.",
    "No sound effects (SFX).",
    "No ambience.",
    "No artificial reverb or processing.",
    "Do not time-stretch, speed up or slow down artificially.",
    "Do not remove natural breaths by compression.",
    "Do not add unnecessary opening or ending silence.",
    "Avoid robotic pacing and repetitive sentence melodies.",
    "Maintain one consistent original vocal identity.",
    "Do not impersonate or clone the reference narrator.",
    "Preserve the specified emotional progression.",
    "Deliver naturally within 30–45 seconds; request a revised approved script rather than force the duration.",
    "Do not claim generation success without an actual audio artifact.",
)
MAX_TEXT_BYTES = 300_000
MAX_ALIGNMENT_BYTES = 500_000
MAX_AUDIO_BYTES = 100 * 1024**2
MAX_VIDEO_BYTES = 1024 * 1024**2
# The local decoder rejects remote protocols. Technical ceilings bound memory,
# not creative word counts, scene numbers, vocal character or target WPM.
AUDIO_SUFFIXES = frozenset((".wav", ".flac", ".mp3", ".m4a", ".aac", ".ogg", ".opus"))
PAUSE_FLOOR = 0.08
QUIET_RMS_DBFS = -45
_HEX = re.compile(r"[0-9a-f]{64}\Z")
_PLACEHOLDER = re.compile(r"(?i)\b(?:TODO|TBD|PLACEHOLDER)\b|\{\{[^}]*\}\}|\[(?:insert|fill|your|placeholder|script|topic|language|target)[^\]]*\]|<[^>\n]+>")
_ID = re.compile(r"[A-Za-z][A-Za-z0-9_-]{0,63}\Z")


class ShortContractError(ValueError):
    pass


def _check(ok, message):
    if not ok:
        raise ShortContractError(message)


def _canonical(v):
    return json.dumps(v, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def _hex(v):
    return isinstance(v, str) and bool(_HEX.fullmatch(v)) and any(c != "0" for c in v)


def _keys(v, required, *, exact=True):
    return isinstance(v, dict) and (set(v) == set(required) if exact else set(required) <= set(v))


def _number(v, lo, hi):
    return type(v) in (int, float) and lo <= v <= hi and math.isfinite(v)


def _whole(v, lo, hi):
    return type(v) is int and lo <= v <= hi


def _text(v, *, empty=False, length=20_000, placeholders=False):
    if not isinstance(v, str) or (not empty and not v.strip()) or len(v) > length:
        return False
    if any(unicodedata.category(c) == "Cc" and c not in "\n\t\r" for c in v):
        return False
    return placeholders or not _PLACEHOLDER.search(v)


def _strings(v, *, empty=True):
    return isinstance(v, list) and (empty or bool(v)) and len(v) <= 1000 and all(_text(x) for x in v)


def _flat(text):
    return " ".join(text.split())


def _read(path, limit):
    p = Path(path)
    try:
        _check(p.is_file() and not p.is_symlink(), "Required private artifact is absent or not a regular file.")
        fd = os.open(p, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(fd, "rb") as f:
            info = os.fstat(f.fileno())
            _check(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= limit, "Private artifact size is invalid.")
            data = f.read(limit + 1)
            _check(len(data) == info.st_size <= limit, "Private artifact changed or exceeded the read bound.")
        return data
    except OSError:
        raise ShortContractError("Required private artifact cannot be read.") from None


def _digest_file(path, cap):
    p = Path(path)
    try:
        _check(p.is_file() and not p.is_symlink(), "Actual local media is missing or not a regular file.")
        fd = os.open(p, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(fd, "rb") as f:
            info = os.fstat(f.fileno())
            _check(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= cap, "Actual local media has an invalid size.")
            h = hashlib.sha256(); total = 0
            for block in iter(lambda: f.read(1024*1024), b""):
                total += len(block)
                _check(total <= cap, "Actual media exceeds the verification bound.")
                h.update(block)
            _check(total == info.st_size, "Media changed during read.")
        return h.hexdigest()
    except OSError:
        raise ShortContractError("Actual local media cannot be read.") from None


def _pairs(items):
    out = {}
    for k, v in items:
        _check(k not in out, "Duplicate JSON keys are not permitted.")
        out[k] = v
    return out


def _finite_float(raw):
    number=float(raw)
    _check(math.isfinite(number), "Non-finite JSON number.")
    return number


def _bad_constant(_):
    raise ShortContractError("Non-finite JSON number.")


def _json(raw):
    try:
        return json.loads(raw.decode("utf-8"), object_pairs_hook=_pairs, parse_constant=_bad_constant, parse_float=_finite_float)
    except (UnicodeError, ValueError, RecursionError):
        raise ShortContractError("Invalid private JSON artifact.") from None


def _utf8(raw):
    try:
        return raw.decode("utf-8")
    except UnicodeError:
        raise ShortContractError("Private text artifacts must be UTF-8.") from None


def _east_asian_unit(c):
    n = ord(c)
    return (0x3400 <= n <= 0x9FFF or 0x20000 <= n <= 0x323AF or
            0x3040 <= n <= 0x30FF or 0x0E00 <= n <= 0x0E7F or
            0x0E80 <= n <= 0x0EFF or 0x1780 <= n <= 0x17FF) and unicodedata.category(c).startswith("L")


def speech_units(text):
    """Unicode speech-token comparison; never a fixed word budget.

    Latin/Bengali and other alphabetic words retain combining marks and
    contractions. Scripts commonly written without whitespace use character
    units where local lexical segmentation is unavailable. Explicitly adapt
    the creative pacing to the language; these counts are deterministic QA
    units, not a universal linguistic WPM measurement.
    """
    input_text = unicodedata.normalize("NFC", text)
    out = []; current = ""
    for i, ch in enumerate(input_text):
        category = unicodedata.category(ch)
        if _east_asian_unit(ch):
            if current:
                out.append(current); current = ""
            current = ch
            # Combine marks belonging to this unit before flushing on next one.
        elif category[0] in "LNM":
            if current and _east_asian_unit(current[0]) and category[0] != "M":
                out.append(current); current = ""
            current += ch
        elif ch in "'’ʼ-" and current and i+1 < len(input_text) and unicodedata.category(input_text[i+1])[0] in "LN":
            current += "'" if ch in "'’ʼ" else ch
        else:
            if current:
                out.append(current); current = ""
    if current:
        out.append(current)
    return [s.casefold() for s in out if any(unicodedata.category(c)[0] in "LN" for c in s)]


def _span(needle, haystack):
    return any(haystack[i:i+len(needle)] == needle for i in range(len(haystack)-len(needle)+1)) if needle else False


def _labeled(text):
    return _text(text) and all(re.match(r"^\s*(?:[-*]\s+)?(?:"+"|".join(sorted(EVIDENCE))+r")\s*:", row)
                               for row in text.splitlines() if row.strip())


def validate_findings(findings):
    """Validate explicit evidence taxonomy, never certify unsupported media analysis.

    Every field is a finding from the caller's actual review. This returns
    only a digest/count; the reference gate must independently verify access,
    rights and reference bytes/tools. UNAVAILABLE is honest, not a pass.
    """
    _check(isinstance(findings, list) and 0 < len(findings) <= 1000, "Reference findings required.")
    counts = {k: 0 for k in sorted(EVIDENCE)}
    for item in findings:
        _check(_keys(item, ("area", "label", "finding", "basis")) and _text(item["area"], length=120)
               and isinstance(item["label"], str) and item["label"] in EVIDENCE and _text(item["finding"]) and _text(item["basis"]),
               "Every finding needs a declared evidence label and concrete basis.")
        counts[item["label"]] += 1
    return {"schema": 1, "findings_sha256": _sha(_canonical(findings)), "labels": counts}


def _sections(text, mandatory):
    # Headers are explicit so exact script content does not blend with TTS
    # instructions. A single optional top title is not a spoken word.
    heads = list(re.finditer(r"(?m)^##[ \t]+([^\n\r]+)[ \t]*\r?$", text))
    names = [_flat(h.group(1)).upper() for h in heads]
    _check(all(names.count(k) == 1 for k in mandatory), "Private Markdown is missing a required heading or contains duplicates.")
    _check([names.index(k) for k in mandatory] == sorted(names.index(k) for k in mandatory),
           "Private Markdown headings must follow the production contract order.")
    sections = {name: text[h.end():heads[i+1].start() if i+1<len(heads) else len(text)].strip()
                for i, (name, h) in enumerate(zip(names, heads))}
    _check(all(_text(sections[k]) for k in mandatory), "A required direction/prompt section is empty or contains placeholders.")
    return sections


def _line_value(section, key):
    rows = re.findall(r"(?im)^\s*(?:-\s+)?"+re.escape(key)+r"\s*:\s*(.+?)\s*$", section)
    _check(len(rows) == 1, "Direction metadata must include exactly one "+key+".")
    return rows[0]


def _number_line(section, key):
    v = _line_value(section, key)
    _check(bool(re.fullmatch(r"\d+(?:\.\d+)?", v)), "Direction timing/count metadata is not numeric.")
    return float(v)


def _language(v):
    return isinstance(v, str) and 1 <= len(v) <= 64 and any(c.isalpha() for c in v) and all(
        unicodedata.category(c)[0] in "LNM" or c in " ()-" for c in v)


def _timing_spec(section, summary):
    for k, val in (("Target duration seconds", summary["target_duration_seconds"]),
                   ("Estimated duration seconds", summary["estimated_duration_seconds"]),
                   ("Word count", summary["word_count"])):
        _check(abs(_number_line(section, k)-val) <= 1e-6, "Direction/prompt timing does not match the approved beat sheet.")
    _check(_line_value(section, "Language") == summary["language"], "Direction/prompt language differs from the beat sheet.")


def _visual_cue(beat, cue):
    # A real anchored action is reproducible at actual word times. Text
    # remains supported for the master's minimal array of cues; without an
    # explicit anchor it maps to the beginning of the owning beat.
    if isinstance(cue, str):
        _check(_text(cue), "Visual sync cue is empty.")
        return {"anchor": "", "occurrence": 1, "action": cue}
    _check(_keys(cue, ("anchor", "action"), exact=False) and set(cue) <= {"anchor", "action", "occurrence"}
           and _text(cue["anchor"]) and _text(cue["action"]) and _whole(cue.get("occurrence", 1), 1, 1000),
           "Visual sync cue must name a spoken anchor and original action.")
    toks = speech_units(beat["spoken_text"]); needle = speech_units(cue["anchor"])
    matches = [i for i in range(len(toks)-len(needle)+1) if needle and toks[i:i+len(needle)] == needle]
    _check(len(matches) >= cue.get("occurrence", 1), "Visual cue anchor is not present in this beat.")
    return {"anchor": cue["anchor"], "action": cue["action"], "occurrence": cue.get("occurrence", 1)}


def _draft(directory):
    directory = Path(directory)
    _check(directory.is_dir() and not directory.is_symlink(), "Private draft directory is missing.")
    raw = {name: _read(directory/name, MAX_TEXT_BYTES) for name in DRAFT_FILES}
    script = _utf8(raw["script.md"]).strip()
    _check(_text(script, length=20_000) and not re.search(r"(?m)^\s*(?:#{1,6}\s|[-*]\s|\d+[.)]\s|\x60\x60\x60)|[\[\]<>]", script),
           "script.md must contain spoken words only, without directions or formatting.")
    spoken = speech_units(script)
    sheet = _json(raw["beat-sheet.json"])
    _check(_keys(sheet, BEAT_SHEET_FIELDS, exact=False) and sheet["timing_status"] == "estimated"
           and sheet["minimum_duration_seconds"] == MIN_SECONDS and sheet["maximum_duration_seconds"] == MAX_SECONDS
           and _number(sheet["target_duration_seconds"], MIN_SECONDS, MAX_SECONDS)
           and _language(sheet["language"]) and _whole(sheet["word_count"], 1, 20_000)
           and sheet["word_count"] == len(spoken) and isinstance(sheet["beats"], list) and 0 < len(sheet["beats"]) <= 1000,
           "Beat-sheet timing must remain estimated, within 30–45 seconds and match the actual script count.")
    last=0.0; seen=set(); fragments=[]; beats=[]
    for b in sheet["beats"]:
        _check(_keys(b, BEAT_FIELDS, exact=False) and isinstance(b["id"], str) and _ID.fullmatch(b["id"]) and b["id"] not in seen
               and _number(b["start_seconds"], 0, MAX_SECONDS) and _number(b["end_seconds"], 0, MAX_SECONDS)
               and abs(b["start_seconds"]-last)<=1e-6 and b["end_seconds"] > b["start_seconds"],
               "Beats must be ordered, unique, contiguous estimated ranges.")
        seen.add(b["id"]); last=b["end_seconds"]
        for name in ("narrative_function","spoken_text","emotion","pitch_direction","loudness_direction","delivery","transition_to_next_beat"):
            _check(_text(b[name]), "A required beat direction is empty or a placeholder.")
        units=speech_units(b["spoken_text"])
        _check(bool(units) and _number(b["target_wpm"], 1, 2000) and _number(b["energy_1_to_10"], 1, 10)
               and _strings(b["emphasized_words"]) and all(_span(speech_units(x),units) for x in b["emphasized_words"])
               and _strings(b["pronunciation_notes"]) and _whole(b["pause_before_ms"], 0, 45000)
               and _whole(b["pause_after_ms"], 0, 45000)
               and (b["pause_before_ms"]+b["pause_after_ms"])/1000 < b["end_seconds"]-b["start_seconds"]
               and _labeled(b["evidence_basis"]) and isinstance(b["visual_sync_cues"],list) and len(b["visual_sync_cues"]) <= 1000,
               "Beat performance, pauses, emphasis, pronunciation or evidence is invalid.")
        # Master's adaptive budget: estimated speaking units are computed
        # from this beat's own target rate and pause-subtracted duration;
        # permit rounding/reading estimates, not implausible timing by fiat.
        seconds=(b["end_seconds"]-b["start_seconds"])-(b["pause_before_ms"]+b["pause_after_ms"])/1000
        budget=b["target_wpm"]*seconds/60
        _check(abs(len(units)-budget)<=max(1.0,len(units)*.20),
               "Beat estimated speaking rate and pause-subtracted word budget disagree.")
        cues=[_visual_cue(b,x) for x in b["visual_sync_cues"]]
        beats.append({**b,"cues":cues}); fragments.append(b["spoken_text"])
    _check(MIN_SECONDS<=last<=MAX_SECONDS and _flat(" ".join(fragments))==_flat(script)
           and [u for t in fragments for u in speech_units(t)]==spoken,
           "Estimated beat durations must cover 30–45 seconds and reconstruct the spoken script exactly.")
    files={name:_sha(content) for name,content in raw.items()}
    summary={"schema":1,"draft_sha256":_sha(_canonical(files)),"files":files,
             "language":sheet["language"],"word_count":len(spoken),"target_duration_seconds":sheet["target_duration_seconds"],
             "estimated_duration_seconds":last,"beat_count":len(beats),"timing_status":"estimated"}
    direction=_sections(_utf8(raw["voice-direction.md"]),DIRECTION_SECTIONS)
    _timing_spec(direction["TIMING"],summary)
    _check(_labeled(direction["EVIDENCE AND ADAPTATIONS"]), "Reference observations and editorial adaptations need explicit evidence labels.")
    prompt=_sections(_utf8(raw["gemini-prompt.md"]),PROMPT_SECTIONS)
    _timing_spec(prompt["PRODUCTION SPECIFICATIONS"],summary)
    _check(_flat(prompt["APPROVED SCRIPT"])==_flat(script),"Gemini's separate approved script must be verbatim.")
    _check(all(_flat(rule).casefold() in _flat(prompt["STRICT GENERATION RULES"]).casefold() for rule in STRICT_RULES),
           "Gemini prompt is missing mandatory generation restrictions.")
    _check(all(term in prompt["OUTPUT"].casefold() for term in ("wav","pcm","48","mono","duration","metadata","limitations","actual")),
           "Gemini output specification must require real audio and technical delivery metadata.")
    for b in beats:
        _check(b["id"] in prompt["SENTENCE-BY-SENTENCE DELIVERY"],
               "Gemini prompt requires production-specific delivery direction for every approved beat.")
    return summary, script, spoken, beats


def validate_draft(directory):
    """Return only sanitized hash-bound draft proof, never raw text or paths."""
    return _draft(directory)[0]


def _input_format(path):
    formats={".wav":"wav",".flac":"flac",".mp3":"mp3",".m4a":"mov",".aac":"aac",".ogg":"ogg",".opus":"ogg",".mp4":"mov"}
    _check(Path(path).suffix.lower() in formats,"Unsupported local media container.")
    return formats[Path(path).suffix.lower()]


def _media_probe(path):
    try:
        result=subprocess.run(["ffprobe","-v","error","-protocol_whitelist","file,pipe","-format_whitelist",_input_format(path),"-show_streams","-show_format","-of","json",str(path)],
                              capture_output=True,check=True,timeout=45)
        _check(len(result.stdout)<=MAX_TEXT_BYTES,"Media metadata exceeds verification bound.")
        data=_json(result.stdout)
        duration=float(data["format"]["duration"])
        _check(math.isfinite(duration) and MIN_SECONDS<=duration<=MAX_SECONDS,
               "Actual media duration must be 30–45 seconds; regenerate rather than accelerate, stretch or pad.")
        return data,duration
    except (OSError,subprocess.SubprocessError,KeyError,TypeError,ValueError) as e:
        if isinstance(e, ShortContractError):
            raise
        raise ShortContractError("Actual media metadata could not be verified.") from None


def _dbfs(level):
    return round(20*math.log10(max(level,1e-12)),3)


def _audio(path):
    p=Path(path)
    _check(p.suffix.lower() in AUDIO_SUFFIXES,"Provide an actual local supported narration audio file.")
    digest=_digest_file(p,MAX_AUDIO_BYTES);p=p.resolve()
    data,duration=_media_probe(p)
    streams=data.get("streams",[])
    _check(isinstance(streams,list) and len(streams)==1 and streams[0].get("codec_type")=="audio",
           "Narration must be one clean, readable audio-only stream.")
    stream=streams[0]
    try: rate=int(stream["sample_rate"]);channels=stream["channels"];codec=stream["codec_name"]
    except (KeyError,ValueError,TypeError): raise ShortContractError("Missing audio technical format.") from None
    _check(_whole(rate,8000,192000) and _whole(channels,1,2) and isinstance(codec,str)
           and bool(re.fullmatch(r"[a-z0-9_]{1,64}",codec)), "Unsupported audio technical format.")
    try:
        res=subprocess.run(["ffmpeg","-nostdin","-v","error","-xerror","-protocol_whitelist","file,pipe","-format_whitelist",_input_format(p),"-i",str(p),
                            "-map","0:a:0","-t","45.25","-c:a","pcm_f32le","-f","f32le","-"],
                           capture_output=True,check=True,timeout=60)
    except (OSError,subprocess.SubprocessError): raise ShortContractError("Narration does not decode without audio errors.") from None
    pcm=array("f");_check(len(res.stdout)%4==0 and len(res.stdout)>0,"Narration PCM is unreadable.")
    pcm.frombytes(res.stdout)
    if sys.byteorder!="little":pcm.byteswap()
    _check(len(pcm)%channels==0,"Narration has an incomplete decoded audio frame.")
    decoded_duration=len(pcm)/(rate*channels)
    _check(abs(decoded_duration-duration)<=.15 and MIN_SECONDS-.02<=decoded_duration<=MAX_SECONDS+.02,
           "Decoded narration duration differs from reported duration.")
    _check(all(math.isfinite(x) for x in pcm),"Narration contains invalid decoded samples.")
    peak=max(abs(x) for x in pcm); clipping=sum(abs(x)>=.999969 for x in pcm)
    rms=math.sqrt(math.fsum(x*x for x in pcm)/len(pcm))
    quiet=[];block=max(channels,int(rate*.05)*channels)
    threshold=10**(QUIET_RMS_DBFS/10)
    for i in range(0,len(pcm),block):
        part=pcm[i:i+block]
        quiet.append(math.fsum(x*x for x in part)/len(part)<threshold)
    periods=[];start=None
    for i,silent in enumerate(quiet+[False]):
        if silent and start is None:start=i
        elif not silent and start is not None:
            periods.append((start*block/(rate*channels),min(decoded_duration,i*block/(rate*channels))));start=None
    leading=periods[0][1] if periods and periods[0][0]==0 else 0.0
    trailing=decoded_duration-periods[-1][0] if periods and abs(periods[-1][1]-decoded_duration)<1e-6 else 0.0
    silence=sum(end-start for start,end in periods)
    _check(clipping==0,"Measured decoded narration has clipped or near-fullscale samples.")
    _check(rms>10**(QUIET_RMS_DBFS/20) and silence < decoded_duration*.85 and leading<=.5 and trailing<=.75,
           "Narration is silent or has excessive opening/ending silence; do not pad to duration.")
    _check(_digest_file(p,MAX_AUDIO_BYTES)==digest,"Narration changed during verification.")
    return {"audio_sha256":digest,"actual_duration_seconds":round(duration,6),"codec":codec,
            "sample_rate_hz":rate,"channels":channels,"decoded_rms_dbfs":_dbfs(rms),"decoded_peak_dbfs":_dbfs(peak),
            "clipping_samples":clipping,"silence_seconds":round(silence,6),"leading_silence_seconds":round(leading,6),
            "trailing_silence_seconds":round(trailing,6)}


_ALIGNMENT_FIELDS = ("schema","timing_status","draft_sha256","script_sha256","audio_sha256","actual_duration_seconds",
                     "audio_metadata","measurement","words","sentences","beats","pauses","captions","actions","listening_review")
_REVIEW_FIELDS = ("label","audio_sha256","reviewed_entire_audio","verbatim_script","pronunciation","natural_delivery",
                  "emotional_direction","consistent_original_voice","no_contamination","no_time_manipulation","notes","beat_reviews")


def _words(words, script_units, duration):
    _check(isinstance(words,list) and 0<len(words)<=20_000,"Actual audio-derived word timing is required.")
    got=[];last=0.
    for row in words:
        _check(_keys(row,("word","start","end")) and _text(row["word"],length=500)
               and _number(row["start"],0,duration) and _number(row["end"],0,duration)
               and row["start"]>=last and row["end"]>row["start"],"Actual word times must be ordered and non-overlapping.")
        units=speech_units(row["word"])
        _check(len(units)==1,"Each audio-derived entry must represent one deterministic spoken unit.")
        got.extend(units);last=row["end"]
    _check(got==script_units,"Aligned actual transcript contains missing, added, substituted or reordered spoken units.")
    _check(words[0]["start"]<=.75 and duration-last<=.75,"Aligned words do not cover the actual narration.")
    return words


def _range(words, start, end):
    return {"start_word":start,"end_word":end,"start_seconds":words[start]["start"],"end_seconds":words[end-1]["end"]}


def _derived(script, beats, words, duration):
    beat_ranges=[];actions=[];n=0
    for b in beats:
        units=speech_units(b["spoken_text"]);size=len(units)
        measured=_range(words,n,n+size)
        seconds=measured["end_seconds"]-measured["start_seconds"]
        beat_ranges.append({"id":b["id"],**measured,"word_count":size,
                            "actual_wpm":round(size*60/seconds,6),
                            "estimated_start_seconds":b["start_seconds"],"estimated_end_seconds":b["end_seconds"],
                            "estimated_vs_actual_start_delta_seconds":round(measured["start_seconds"]-b["start_seconds"],6),
                            "estimated_vs_actual_end_delta_seconds":round(measured["end_seconds"]-b["end_seconds"],6)})
        for cue in b["cues"]:
            needle=speech_units(cue["anchor"])
            if needle:
                hits=[i for i in range(size-len(needle)+1) if units[i:i+len(needle)]==needle]
                j=hits[cue["occurrence"]-1]
            else:j=0
            actions.append({"beat_id":b["id"],"action":cue["action"],"word_index":n+j,"start_seconds":words[n+j]["start"]})
        n+=size
    # Natural sentence delimiters; no prescribed sentence/scenes-per-second
    # count. Decimal points inside numbers do not end a sentence.
    sentences=[part.strip() for part in re.split(r"(?<=[!?。！？])\s*|(?<=[.])\s+|\n+", script) if speech_units(part)]
    ranges=[];n=0
    for sentence in sentences:
        count=len(speech_units(sentence))
        ranges.append({"text":sentence,**_range(words,n,n+count)});n+=count
    _check(n==len(words),"Sentence timing cannot be mapped to the approved script.")
    pauses=[]
    for i,(start,end) in enumerate([(0,words[0]["start"])]+[(a["end"],b["start"]) for a,b in zip(words,words[1:])]+[(words[-1]["end"],duration)]):
        if end-start>=PAUSE_FLOOR:
            pauses.append({"after_word":i-1,"start_seconds":start,"end_seconds":end,"duration_seconds":round(end-start,6)})
    # Captions preserve approved sentence spelling/punctuation, with actual
    # word ranges available for word-by-word reveal. Not estimated frame timing.
    captions=[dict(r) for r in ranges]
    return {"sentences":ranges,"beats":beat_ranges,"pauses":pauses,"captions":captions,"actions":actions}


def _listening(review, audio_sha, beats):
    _check(_keys(review,_REVIEW_FIELDS) and review["label"]=="OBSERVED" and review["audio_sha256"]==audio_sha
           and all(review[key] is True for key in ("reviewed_entire_audio","verbatim_script","pronunciation","natural_delivery",
                    "emotional_direction","consistent_original_voice","no_contamination","no_time_manipulation"))
           and _text(review["notes"]) and isinstance(review["beat_reviews"],list)
           and len(review["beat_reviews"])==len(beats),"Observed listening review of the exact complete narration is required.")
    _check(all(_keys(row,("id","label","notes")) and row["id"]==beat["id"] and row["label"]=="OBSERVED" and _text(row["notes"])
               for row,beat in zip(review["beat_reviews"],beats)), "Listening review must cover each actual narration beat.")


def build_alignment(directory, audio_path, words, *, method, listening_review):
    """Derive timing metadata from supplied *actual* ASR/forced-alignment words.

    No speech synthesis, invented word timing, model downloads or analysis
    calls. Caller runs a real admitted local/free aligner and listens to the
    actual take; this function never asserts those observations itself.
    """
    draft,script,units,beats=_draft(directory);audio=_audio(audio_path)
    _check(_text(method,length=400) and method.strip().lower() not in ("estimated","manual guess","expected","synthetic"),
           "Name the actual audio alignment method; estimates are not valid.")
    _words(words,units,audio["actual_duration_seconds"])
    _listening(listening_review,audio["audio_sha256"],beats)
    return {"schema":1,"timing_status":"measured","draft_sha256":draft["draft_sha256"],
            "script_sha256":draft["files"]["script.md"],"audio_sha256":audio["audio_sha256"],
            "actual_duration_seconds":audio["actual_duration_seconds"],
            "audio_metadata":{k:audio[k] for k in ("codec","sample_rate_hz","channels")},
            "measurement":{"label":"MEASURED","method":method},"words":words,
            **_derived(script,beats,words,audio["actual_duration_seconds"]),"listening_review":listening_review}


def validate_voice(directory, audio_path, alignment_path=None):
    """Validate actual local media and its tool-derived timing/listening receipt."""
    draft,script,units,beats=_draft(directory)
    # Missing media cannot be replaced with timing text or claims.
    _check(audio_path is not None,"Actual local narration bytes are required.")
    audio=_audio(audio_path)
    raw=_read(alignment_path if alignment_path is not None else Path(directory)/"alignment.json",MAX_ALIGNMENT_BYTES)
    a=_json(raw)
    _check(_keys(a,_ALIGNMENT_FIELDS) and a["schema"]==1 and type(a["schema"]) is int and a["timing_status"]=="measured"
           and a["draft_sha256"]==draft["draft_sha256"] and a["script_sha256"]==draft["files"]["script.md"]
           and a["audio_sha256"]==audio["audio_sha256"]
           and _number(a["actual_duration_seconds"],MIN_SECONDS,MAX_SECONDS)
           and abs(a["actual_duration_seconds"]-audio["actual_duration_seconds"])<=1e-6
           and _canonical(a["audio_metadata"])==_canonical({k:audio[k] for k in ("codec","sample_rate_hz","channels")})
           and _keys(a["measurement"],("label","method")) and a["measurement"]["label"]=="MEASURED"
           and _text(a["measurement"]["method"],length=400)
           and a["measurement"]["method"].strip().lower() not in ("estimated","manual guess","expected","synthetic"),
           "Measured alignment metadata is absent, estimated or no longer matches the exact approved script/audio.")
    words=_words(a["words"],units,audio["actual_duration_seconds"])
    _listening(a["listening_review"],audio["audio_sha256"],beats)
    derived=_derived(script,beats,words,audio["actual_duration_seconds"])
    _check(all(_canonical(a[key])==_canonical(value) for key,value in derived.items()),
           "Word-derived sentence, beat, pause, caption or action timing differs from the actual aligned narration.")
    return {"schema":1,"draft_sha256":draft["draft_sha256"],"script_sha256":draft["files"]["script.md"],
            "alignment_sha256":_sha(raw),**audio,"word_count":len(words),"beat_count":len(beats),
            "alignment_status":"audio-derived","listening_review":"attested","timing_status":"measured"}



def validate_observed_review(directory, audio_path, alignment_path, review_path):
    """Bind a separately observed/listened review to the same approved take.

    The controller must enforce the actual independent reviewer identity;
    differing review text alone is not proof of independent listening.
    This function verifies the separate artifact, refuses a copied original
    attestation and returns only digest-bound evidence metadata.
    """
    _check(review_path is not None,"Separate independent private review required.")
    voice=validate_voice(directory,audio_path,alignment_path)
    draft,_,_,beats=_draft(directory)
    raw_alignment=_read(alignment_path if alignment_path is not None else Path(directory)/"alignment.json",MAX_ALIGNMENT_BYTES)
    alignment=_json(raw_alignment)
    _check(draft["draft_sha256"]==voice["draft_sha256"] and _sha(raw_alignment)==voice["alignment_sha256"],
           "Draft or alignment changed during independent review.")
    raw=_read(review_path,MAX_ALIGNMENT_BYTES)
    review=_json(raw)
    _listening(review,voice["audio_sha256"],beats)
    original=alignment["listening_review"]
    _check(_canonical(review)!=_canonical(original) and
           (_flat(review["notes"])!=_flat(original["notes"]) or
            any(_flat(row["notes"])!=_flat(prior["notes"]) for row,prior in zip(review["beat_reviews"],original["beat_reviews"]))),
           "Independent review must record its own observed findings, not copy the producer's attestation.")
    return {**voice,"report_sha256":_sha(raw)}

def validate_final(directory,audio_path,video_path,alignment_path=None):
    """Independent actual media timing/dimension gate, not a visual/playback verdict."""
    voice=validate_voice(directory,audio_path,alignment_path)
    _check(video_path is not None,"Actual local final video bytes are required.")
    p=Path(video_path)
    _check(p.suffix.lower()==".mp4","Final Short must be an actual MP4 file.")
    video_sha=_digest_file(p,MAX_VIDEO_BYTES);p=p.resolve();data,duration=_media_probe(p)
    streams=data.get("streams",[])
    vids=[v for v in streams if v.get("codec_type")=="video"];auds=[v for v in streams if v.get("codec_type")=="audio"]
    _check(len(vids)==1 and len(auds)==1 and "mp4" in data.get("format",{}).get("format_name","").split(","),
           "Final MP4 must include one real video and one readable mixed audio stream.")
    v=vids[0];sar=v.get("sample_aspect_ratio")
    rotation=[v.get("tags",{}).get("rotate","0")]+[item.get("rotation",0) for item in v.get("side_data_list",[])]
    _check((v.get("width"),v.get("height"))==(1080,1920) and sar in (None,"N/A","1:1") and all(str(r) in ("0","0.0") for r in rotation),
           "Final Short must be upright 9:16, encoded at 1080×1920.")
    _check(abs(duration-voice["actual_duration_seconds"])<=.25,
           "Final Short runtime differs from the approved actual narration; do not pad or stretch audio.")
    codecs=(v.get("codec_name"),auds[0].get("codec_name"))
    _check(all(isinstance(codec,str) and bool(re.fullmatch(r"[a-z0-9_]{1,64}",codec)) for codec in codecs),
           "Final video/audio codec metadata is invalid.")
    # Decoded mixed audio must exist for the actual runtime (metadata-only
    # silent or truncated tracks are invalid). This technical check does not
    # claim an independent transcript or complete perceptual mix review.
    try:
        decoded=subprocess.run(["ffmpeg","-nostdin","-v","error","-xerror","-protocol_whitelist","file,pipe",
                                "-format_whitelist","mov","-i",str(p),"-map","0:a:0","-t","45.25",
                                "-ac","1","-ar","16000","-c:a","pcm_f32le","-f","f32le","-"],
                               capture_output=True,check=True,timeout=45)
        mixed=array("f");mixed.frombytes(decoded.stdout)
        if sys.byteorder!="little":mixed.byteswap()
        _check(bool(mixed) and abs(len(mixed)/16000-duration)<=.25 and all(math.isfinite(x) for x in mixed),
               "Final mixed audio does not decode for the actual video duration.")
        _check(math.sqrt(math.fsum(x*x for x in mixed)/len(mixed))>10**(QUIET_RMS_DBFS/20),
               "Final mixed audio is silent.")
    except (OSError,subprocess.SubprocessError,ValueError) as error:
        if isinstance(error,ShortContractError):raise
        raise ShortContractError("Final mixed audio failed to decode.") from None
    # Actual first-frame decode is a technical integrity check, not a
    # claim every rendered frame or caption was perceptually reviewed.
    try:
        subprocess.run(["ffmpeg","-nostdin","-v","error","-xerror","-protocol_whitelist","file,pipe",
                        "-format_whitelist","mov","-i",str(p),"-map","0:v:0","-frames:v","1","-f","null","-"],
                       capture_output=True,check=True,timeout=45)
    except (OSError,subprocess.SubprocessError):
        raise ShortContractError("Final video frame failed to decode.") from None
    _check(_digest_file(p,MAX_VIDEO_BYTES)==video_sha,"Final video changed during verification.")
    return {**voice,"video_sha256":video_sha,"width":1080,"height":1920,"actual_video_duration_seconds":round(duration,6),
            "video_codec":codecs[0],"video_audio_codec":codecs[1],
            "technical_timing_status":"measured","visual_playback_review":"required"}


def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("stage",choices=("draft","voice","final"))
    p.add_argument("--draft-dir",required=True)
    p.add_argument("--audio-path");p.add_argument("--alignment-path");p.add_argument("--video-path")
    a=p.parse_args(argv)
    try:
        if a.stage=="draft": result=validate_draft(a.draft_dir)
        elif a.stage=="voice": result=validate_voice(a.draft_dir,a.audio_path,a.alignment_path)
        else: result=validate_final(a.draft_dir,a.audio_path,a.video_path,a.alignment_path)
        print(json.dumps(result, sort_keys=True, ensure_ascii=False));return 0
    except (ShortContractError,ValueError,TypeError,KeyError):
        # Public caller receives only a bounded error; never leak private
        # narration text, reference path or tool output.
        print("Short artifact contract verification failed. Review the private artifacts.",file=sys.stderr);return 2


if __name__=="__main__":
    raise SystemExit(main())
