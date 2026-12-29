"""Local v8 rendering inputs; no provider or publication action."""
from pathlib import Path
import hashlib
import json
import math
from scripts import workflow as wf, native_formats, long_contract
from .short_runtime import _private, private_output


def check_render_plan(run,data,*,previous=None,output_written=False,checkout=None):
    if run.state.get("version")!=8 or run.state.get("format")!="video" or run.state.get("route") not in ("topic","reference"):
        raise ValueError("Long runtime requires immutable v8 video")
    if not native_formats.voice_current(run) or not run.gate_approved(run.render_step()):
        raise ValueError("Current independent narration verification and render approval required")
    def private(value,directory=False):
        p=_private(value,run.root,directory=directory)
        if checkout is not None:_private(p,Path(checkout),directory=directory)
        return p
    draft=private(data.get("draft_dir"),True)
    takes=private(data.get("takes_dir"),True)
    manifest=private(data.get("takes_manifest"))
    audio=private(data.get("audio_path"))
    alignment=private(data.get("alignment_path"))
    voice=native_formats.artifact(run,"narration")["format_contract"]
    draft_proof=native_formats.review(run).get("draft")
    if not draft_proof or long_contract.validate_draft(draft)!=draft_proof:
        raise ValueError("Approved long-form draft changed")
    if wf.file_sha256(manifest)!=voice["takes_manifest_sha256"] or wf.file_sha256(audio)!=voice["audio_sha256"] or wf.file_sha256(alignment)!=voice["alignment_sha256"]:
        raise ValueError("Verified long-form takes, master audio or alignment changed")
    # The manifest was verified by the controller. Recheck its exact bytes
    # before parsing names; only the approved, bounded take paths are hashed.
    rows=wf.jload(manifest)["takes"]
    if len(rows)!=len(voice["take_sha256s"]) or len(rows)>5000:
        raise ValueError("Approved takes changed")
    take_hashes=[]
    for row in rows:
        name=row["file"]
        if not isinstance(name,str) or Path(name).name!=name or name in (".",".."):
            raise ValueError("Invalid approved take path")
        take_hashes.append(wf.file_sha256(private(takes/name)))
    if take_hashes!=voice["take_sha256s"]:
        raise ValueError("Approved take bytes changed")
    if previous is None and long_contract.validate_voice(draft,takes,manifest,audio,alignment)!=voice:
        raise ValueError("Measured long-form narration verification changed")
    total=0.;inputs=[]
    scenes=data.get("scenes")
    if not isinstance(scenes,list) or not scenes:
        raise ValueError("Original private rendered sources required")
    for scene in scenes:
        if not isinstance(scene,dict) or not scene.get("source") or not isinstance(scene.get("assets",[]),list):
            raise ValueError("Long-form rendering does not dispatch providers")
        seconds=scene.get("seconds")
        if isinstance(seconds,bool) or not isinstance(seconds,(int,float)) or not math.isfinite(seconds) or seconds<=0:
            raise ValueError("Invalid scene timing")
        total+=seconds
        inputs.append([scene.get("id"),seconds,wf.file_sha256(private(scene["source"])),[wf.file_sha256(private(a)) for a in scene.get("assets",[])]])
    if not voice["actual_duration_seconds"]-.001<=total<=1500:
        raise ValueError("Complete long video must include actual narration and not exceed 1500 seconds")
    mix=private(data.get("audio"))
    if previous is None:
        _,_,_,duration,_=long_contract._probe(mix,cap=long_contract.MAX_AUDIO)
        if abs(duration-total)>.06:
            raise ValueError("Final audio mix must follow complete long-form timing")
    if output_written:
        out=private(data.get("output"))
        if out.suffix.lower()!=".mp4":raise ValueError("Expected private MP4 output")
    else:
        out=private_output(data.get("output"),run.root)
        if checkout is not None:private_output(out,Path(checkout))
    digest=hashlib.sha256(json.dumps([inputs,wf.file_sha256(mix),str(out),voice],sort_keys=True,separators=(",",":")).encode()).hexdigest()
    result={"voice":voice,"inputs_sha256":digest}
    if previous is not None and result!=previous:
        raise ValueError("Long-form render inputs changed")
    return result
