"""Local synthetic contract tests. The audio/video are QA signals, not narration,
production output, external reference, or actual listening evidence."""
import array
import json
from pathlib import Path
import random
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest
import wave

from scripts import short_contract as sc


def make_draft(directory, lines=None, duration=40):
    lines=lines or [
        "The rain rolls off a leaf, leaving a tiny pool that brightens in the light.",
        "A small ant approaches the water, turns at the edge, and discovers a way around it.",
        "As the drop evaporates, the path opens again. A quiet change transforms the whole little world.",
    ]
    root=Path(directory);root.mkdir(parents=True,exist_ok=True)
    script="\n".join(lines)+"\n"
    units=sc.speech_units(script)
    count=len(lines)
    beats=[]
    for i,line in enumerate(lines):
        words=sc.speech_units(line)
        beats.append({"id":f"B{i+1:02d}","start_seconds":duration*i/count,"end_seconds":duration*(i+1)/count,
            "narrative_function":"Meaningful scene event","spoken_text":line,"target_wpm":len(words)*60/(duration/count-.2),
            "emotion":"curiosity","energy_1_to_10":4+i%4,"pitch_direction":"rise then settle",
            "loudness_direction":"maintain moderate voice","delivery":"natural clear speech with varied phrase stress",
            "emphasized_words":[words[0]],"pause_before_ms":100,"pause_after_ms":100,
            "pronunciation_notes":[],"visual_sync_cues":[{"anchor":words[0],"action":"Move the original scene subject when the word starts."}],
            "transition_to_next_beat":"Resolve one physical action before the next.",
            "evidence_basis":"RECOMMENDED: Original editorial direction, not a measured reference finding."})
    sheet={"target_duration_seconds":duration,"minimum_duration_seconds":30,"maximum_duration_seconds":45,
           "timing_status":"estimated","language":"English","word_count":len(units),"beats":beats}
    (root/"script.md").write_text(script,encoding="utf-8");write_json(root/"beat-sheet.json",sheet)
    metadata=f"Target duration seconds: {duration}\nEstimated duration seconds: {duration}\nWord count: {len(units)}\nLanguage: English\n"
    direction={key:"Concrete original voice performance; no source voice imitation." for key in sc.DIRECTION_SECTIONS}
    direction["TIMING"]=metadata
    direction["EVIDENCE AND ADAPTATIONS"]="UNAVAILABLE: No reference is supplied because this is an original test fixture.\nRECOMMENDED: Use a gentle contrasting opening and payoff."
    (root/"voice-direction.md").write_text(sections(sc.DIRECTION_SECTIONS,direction),encoding="utf-8")
    prompt={key:"Original natural narration of the approved spoken words only." for key in sc.PROMPT_SECTIONS}
    prompt["PRODUCTION SPECIFICATIONS"]=metadata+"Range 30–45 seconds. Fictional audience nature storytelling."
    prompt["SENTENCE-BY-SENTENCE DELIVERY"]="\n".join(f'{b["id"]}: Begin gently and emphasize the first action; leave breathing room.' for b in beats)
    prompt["APPROVED SCRIPT"]=script
    prompt["STRICT GENERATION RULES"]="\n".join(sc.STRICT_RULES)
    prompt["OUTPUT"]="Deliver actual high-quality WAV PCM 48k mono if available, measured duration, technical metadata and any limitations."
    (root/"gemini-prompt.md").write_text(sections(sc.PROMPT_SECTIONS,prompt),encoding="utf-8")
    return script,sheet


def sections(names,content):
    return "\n\n".join("## "+name+"\n"+content[name] for name in names)+"\n"


def write_json(path,value):
    path.write_text(json.dumps(value,ensure_ascii=False),encoding="utf-8")


def signal(path, seconds=32, *, rate=8000, silence=False, clipped=False, lead=0, tail=0):
    # Deterministic low-level PCM noise, explicitly not speech.
    rng=random.Random(21)
    pcm=array.array("h")
    for i in range(rate*seconds):
        quiet=silence or i<lead*rate or i>=(seconds-tail)*rate
        if quiet:v=0
        elif clipped and i==rate:v=32767
        else:v=rng.randint(-7000,7000)
        pcm.append(v)
    with wave.open(str(path),"wb") as f:
        f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes(pcm.tobytes())


def synthetic_review(path, beats):
    sha=sc._digest_file(path,sc.MAX_AUDIO_BYTES)
    return {"label":"OBSERVED","audio_sha256":sha,"reviewed_entire_audio":True,
            "verbatim_script":True,"pronunciation":True,"natural_delivery":True,
            "emotional_direction":True,"consistent_original_voice":True,"no_contamination":True,
            "no_time_manipulation":True,"notes":"SYNTHETIC test attestation only. Never use as real evidence.",
            "beat_reviews":[{"id":b["id"],"label":"OBSERVED","notes":"Synthetic fixture for schema tests only."} for b in beats]}


class DraftTests(unittest.TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory();self.root=Path(self.temp.name)
        self.script,self.sheet=make_draft(self.root)
    def tearDown(self):self.temp.cleanup()
    def test_private_four_file_digest_and_cli(self):
        result=sc.validate_draft(self.root)
        self.assertEqual(result["timing_status"],"estimated");self.assertEqual(result["beat_count"],3)
        self.assertEqual(set(result["files"]),set(sc.DRAFT_FILES))
        self.assertNotIn("rain",json.dumps(result))
        self.assertEqual(sc.main(["draft","--draft-dir",str(self.root)]),0)
    def test_no_hardcoded_word_beats_or_language_count(self):
        script,sheet=make_draft(self.root, ["নদীর জলে আলো পড়ে এবং ছোট ঢেউ দেখা যায়।","জাপানে 東京 শহরটি উজ্জ্বল।"], 30)
        self.assertEqual(sc.validate_draft(self.root)["word_count"],len(sc.speech_units(script)))
        self.assertEqual(sc.validate_draft(self.root)["beat_count"],2)
        self.assertEqual(sc.speech_units("東京"),["東","京"])
        self.assertEqual(sc.speech_units("বাংলা"),["বাংলা"])
        self.assertEqual(sc.speech_units("don't"),["don't"])
    def test_invalid_beat_fields_and_fabricated_timing(self):
        edits=[lambda s:s.update(timing_status="measured"),
               lambda s:s.update(target_duration_seconds=46),
               lambda s:s.update(word_count=99),
               lambda s:s["beats"][0].update(spoken_text="Fabricated words"),
               lambda s:s["beats"][1].update(id=s["beats"][0]["id"]),
               lambda s:s["beats"][1].update(start_seconds=8),
               lambda s:s["beats"][0].update(pause_before_ms=45000),
               lambda s:s["beats"][0].update(target_wpm=2),
               lambda s:s["beats"][0].update(evidence_basis="unsupported measured claim"),
               lambda s:s["beats"][0].update(emphasized_words=["fictitious"]),
               lambda s:s["beats"][0].update(visual_sync_cues=[{"anchor":"unspoken","action":"move"}]),
               lambda s:s["beats"][0].update(emotion="TODO")]
        for edit in edits:
            _,fresh=make_draft(self.root);edit(fresh);write_json(self.root/"beat-sheet.json",fresh)
            with self.assertRaises(sc.ShortContractError):sc.validate_draft(self.root)
    def test_script_only_and_required_gemini_sections(self):
        path=self.root/"script.md";path.write_text("# Script\n"+self.script,encoding="utf-8")
        with self.assertRaises(sc.ShortContractError):sc.validate_draft(self.root)
        make_draft(self.root);p=self.root/"gemini-prompt.md"
        raw=p.read_text();p.write_text(raw.replace(sc.STRICT_RULES[5],"Background music is optional."),encoding="utf-8")
        with self.assertRaises(sc.ShortContractError):sc.validate_draft(self.root)
        make_draft(self.root);raw=p.read_text();p.write_text(raw.replace(self.script.strip(),"Another script."),encoding="utf-8")
        with self.assertRaises(sc.ShortContractError):sc.validate_draft(self.root)
        make_draft(self.root);p.write_text(raw.replace("Target duration seconds: 40","Target duration seconds: 38"),encoding="utf-8")
        with self.assertRaises(sc.ShortContractError):sc.validate_draft(self.root)
    def test_duplicate_json_and_nonfinite_rejected(self):
        p=self.root/"beat-sheet.json";p.write_text('{"word_count":5,'+json.dumps(self.sheet)[1:])
        with self.assertRaises(sc.ShortContractError):sc.validate_draft(self.root)
        p.write_text(json.dumps(self.sheet)[:-1]+',"extra":NaN}')
        with self.assertRaises(sc.ShortContractError):sc.validate_draft(self.root)
    def test_findings_separate_unavailable_and_observed(self):
        x=[{"area":"voice","label":"UNAVAILABLE","finding":"No vocal analysis","basis":"Actual audio absent"},
           {"area":"editing","label":"INFERRED","finding":"Original editorial idea","basis":"Manual assessment"}]
        p=sc.validate_findings(x);self.assertEqual(p["labels"]["UNAVAILABLE"],1)
        self.assertNotIn("No vocal",json.dumps(p))
        x[0]["label"]="VERIFIED"
        with self.assertRaises(sc.ShortContractError):sc.validate_findings(x)


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"local multimedia tools unavailable")
class AudioTests(unittest.TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory();self.root=Path(self.temp.name);self.script,self.sheet=make_draft(self.root)
        self.wav=self.root/"fixture.wav";signal(self.wav)
        units=sc.speech_units(self.script)
        delta=31.6/len(units)
        self.words=[{"word":x,"start":round(.15+i*delta,6),"end":round(.15+(i+1)*delta-.08,6)} for i,x in enumerate(units)]
        self.review=synthetic_review(self.wav,self.sheet["beats"])
    def tearDown(self):self.temp.cleanup()
    def aligned(self):
        a=sc.build_alignment(self.root,self.wav,self.words,method="Fixture-only ASR source for synthetic test",listening_review=self.review)
        write_json(self.root/"alignment.json",a)
        return a
    def test_actual_media_hash_timing_not_estimate(self):
        a=self.aligned();p=sc.validate_voice(self.root,self.wav)
        self.assertEqual(p["actual_duration_seconds"],32);self.assertEqual(p["timing_status"],"measured")
        self.assertEqual(p["alignment_status"],"audio-derived");self.assertEqual(p["listening_review"],"attested")
        self.assertEqual(p["codec"],"pcm_s16le");self.assertEqual(p["channels"],1)
        self.assertEqual(len(a["beats"]),3);self.assertEqual(a["beats"][0]["start_seconds"],self.words[0]["start"])
        self.assertEqual(a["actions"][0]["start_seconds"],self.words[0]["start"])
        self.assertEqual(p["word_count"],len(self.words));self.assertNotIn("rain",json.dumps(p));self.assertNotIn("Fixture-only",json.dumps(p))
        self.assertEqual(p["clipping_samples"],0)
    def test_independent_observed_review_separate_and_hash_bound(self):
        self.aligned()
        review_path=self.root/"independent-review.json"
        write_json(review_path,self.review)
        with self.assertRaises(sc.ShortContractError):
            sc.validate_observed_review(self.root,self.wav,self.root/"alignment.json",review_path)
        independent=dict(self.review,notes="Synthetic independent fixture review: different observations; not actual listening evidence.")
        write_json(review_path,independent)
        result=sc.validate_observed_review(self.root,self.wav,self.root/"alignment.json",review_path)
        self.assertEqual(result["report_sha256"],sc._digest_file(review_path,sc.MAX_ALIGNMENT_BYTES))
        self.assertNotIn(independent["notes"],json.dumps(result))
        write_json(review_path,dict(independent,audio_sha256="a"*64))
        with self.assertRaises(sc.ShortContractError):
            sc.validate_observed_review(self.root,self.wav,self.root/"alignment.json",review_path)

    def test_actual_audio_and_alignment_mandatory(self):
        with self.assertRaises(sc.ShortContractError):sc.validate_voice(self.root,None)
        with self.assertRaises(sc.ShortContractError):sc.validate_voice(self.root,self.wav)
        self.aligned();self.wav.unlink()
        with self.assertRaises(sc.ShortContractError):sc.validate_voice(self.root,self.wav)
    def test_stale_or_fabricated_alignment_rejected(self):
        a=self.aligned()
        for field,new in (("audio_sha256","a"*64),("script_sha256","b"*64),("timing_status","estimated"),("actual_duration_seconds",40)):
            write_json(self.root/"alignment.json",{**a,field:new})
            with self.assertRaises(sc.ShortContractError):sc.validate_voice(self.root,self.wav)
        changed=json.loads(json.dumps(a));changed["words"][0]["word"]="substituted";write_json(self.root/"alignment.json",changed)
        with self.assertRaises(sc.ShortContractError):sc.validate_voice(self.root,self.wav)
        changed=json.loads(json.dumps(a));changed["captions"][0]["end_seconds"]+=.5;write_json(self.root/"alignment.json",changed)
        with self.assertRaises(sc.ShortContractError):sc.validate_voice(self.root,self.wav)
        changed=json.loads(json.dumps(a));changed["listening_review"]["reviewed_entire_audio"]=False;write_json(self.root/"alignment.json",changed)
        with self.assertRaises(sc.ShortContractError):sc.validate_voice(self.root,self.wav)
    def test_clipped_silent_wrong_duration_and_padding_rejected(self):
        for kwargs in ({"seconds":29},{"seconds":46},{"silence":True},{"clipped":True},{"lead":2},{"tail":2}):
            signal(self.wav,**kwargs)
            with self.assertRaises(sc.ShortContractError):sc.build_alignment(self.root,self.wav,self.words,
                       method="Actual test fixture",listening_review=self.review)
    def test_final_actual_dimensions_duration_and_missing_video(self):
        self.aligned()
        with self.assertRaises(sc.ShortContractError):sc.validate_final(self.root,self.wav,None)
        video=self.root/"fixture.mp4"
        for dims,seconds,ok in (("1080x1920",32,True),("1920x1080",32,False),("1080x1920",34,False)):
            subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i",f"color=c=black:s={dims}:r=1",
                            "-i",str(self.wav),"-t",str(seconds),"-c:v","libx264","-preset","ultrafast","-threads","1",
                            "-c:a","aac","-y",str(video)],check=True,timeout=30)
            if ok:
                p=sc.validate_final(self.root,self.wav,video)
                self.assertEqual((p["width"],p["height"]),(1080,1920))
                self.assertEqual(p["visual_playback_review"],"required")
                self.assertEqual(p["video_sha256"],sc._digest_file(video,sc.MAX_VIDEO_BYTES))
            else:
                with self.assertRaises(sc.ShortContractError):sc.validate_final(self.root,self.wav,video)

if __name__=="__main__":unittest.main()
