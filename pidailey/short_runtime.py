"""Private local rendering inputs for the versioned Short contract.

This module does not authorize any provider action or publish artifacts. Only
the controller's already verified private audio/approval receipts are accepted.
"""
from pathlib import Path
import math
import hashlib
import json

from scripts import workflow as wf


def is_short_v7(run):
    return run.state.get("version") == 7 and run.state.get("format") == "short"


def _private(path, root, *, directory=False):
    if not path:
        raise ValueError("Provide the verified private Short input")
    p = Path(path)
    if p.is_symlink() or not (p.is_dir() if directory else p.is_file()):
        raise ValueError("Require a regular private Short input")
    p = p.resolve(strict=True)
    if p.is_relative_to(root.resolve()):
        raise ValueError("Private Short inputs must stay outside the checkout")
    return p


def verify_inputs(run, draft_dir, audio_path, alignment_path, *, measured=True):
    from scripts import short_contract as contract
    if not is_short_v7(run):
        raise ValueError("The Short v7 input verifier is not a legacy renderer")
    if not run.short_voice_current():
        raise ValueError("Independent ChatGPT listening and measured audio verification required before rendering")
    d = _private(draft_dir, run.root, directory=True)
    audio = _private(audio_path, run.root)
    alignment = _private(alignment_path, run.root)
    draft = contract.validate_draft(d)
    if draft != run.state.get("short_review", {}).get("draft"):
        raise ValueError("Private Short script/voice brief differs from approved draft")
    records = [a for a in run.arts.get("artifacts", []) if a.get("type") == "narration" and a.get("verified") is True]
    if len(records) != 1:
        raise ValueError("Exactly one verified narration artifact required")
    voice = records[0].get("short_contract")
    if not isinstance(voice, dict) or voice.get("draft_sha256") != draft["draft_sha256"]:
        raise ValueError("Require the approved measured narration receipt")
    if records[0].get("sha256") != wf.file_sha256(audio) or voice.get("audio_sha256") != records[0]["sha256"] or voice.get("alignment_sha256") != wf.file_sha256(alignment):
        raise ValueError("Verified narration or measured alignment changed")
    duration = voice.get("actual_duration_seconds")
    if isinstance(duration, bool) or not isinstance(duration, (int, float)) or not math.isfinite(duration) or not 30 <= duration <= 45:
        raise ValueError("Short voiceover must naturally measure 30–45 seconds")
    if measured and contract.validate_voice(d, audio, alignment) != voice:
        raise ValueError("Private narration technical and alignment verification changed")
    return voice


def private_output(path, root):
    if not path:
        raise ValueError("Provide a new private Short MP4 output path")
    p=Path(path)
    if p.suffix.lower() != ".mp4" or p.exists() or p.is_symlink() or not p.parent.is_dir() or p.parent.is_symlink():
        raise ValueError("Use a new MP4 in an existing private output directory")
    parent=p.parent.resolve(strict=True)
    if parent.is_relative_to(root.resolve()):
        raise ValueError("Private Short video output must stay outside the checkout")
    return parent/p.name

def check_render_plan(run, data, *, measured=True, output_written=False, checkout=None):
    voice = verify_inputs(run, data.get("draft_dir"), data.get("narration_path"), data.get("alignment_path"), measured=measured)
    # The ephemeral snapshot is not the only checkout to protect.
    if checkout is not None:
        actual_root=Path(checkout).resolve()
        for f in ("draft_dir","narration_path","alignment_path","audio"):
            _private(data.get(f),actual_root,directory=f=="draft_dir")
        if output_written:_private(data.get("output"),actual_root)
        else:private_output(data.get("output"),actual_root)
    scenes = data.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        raise ValueError("Provide original rendered private scene sources")
    total = 0.0
    input_rows=[]
    for scene in scenes:
        if not isinstance(scene, dict) or not scene.get("source"):
            raise ValueError("Short v7 local render does not dispatch scene providers")
        src=_private(scene["source"], run.root)
        assets=scene.get("assets",[])
        if not isinstance(assets,list):raise ValueError("Invalid private scene assets")
        private_assets=[_private(a,run.root) for a in assets]
        if checkout is not None:
            _private(src,actual_root)
            for a in private_assets:_private(a,actual_root)
        seconds = scene.get("seconds")
        if isinstance(seconds, bool) or not isinstance(seconds,(int,float)) or not math.isfinite(seconds) or seconds <= 0:
            raise ValueError("Invalid scene timing")
        total += seconds
        input_rows.append([scene.get("id"),seconds,wf.file_sha256(src),[wf.file_sha256(a) for a in private_assets]])
    if abs(total - voice["actual_duration_seconds"]) > .06:
        raise ValueError("Scene timing must follow actual approved narration")
    mix = _private(data.get("audio"), run.root)
    if measured:
        _, duration = wf.media_probe(mix)
        if abs(duration - voice["actual_duration_seconds"]) > .06:
            raise ValueError("Sound design mix must follow actual approved narration")
    if output_written:
        out=_private(data.get("output"),run.root)
        if out.suffix.lower()!=".mp4":raise ValueError("Expected private MP4 output")
    else:out=private_output(data.get("output"),run.root)
    digest=hashlib.sha256(json.dumps([input_rows,wf.file_sha256(mix),str(out)],separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
    return {"voice":voice,"inputs_sha256":digest}
