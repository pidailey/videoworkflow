"""Offline synthetic QA signals, not generated dialogue or production output.
No providers, external references, real source rights or actual human listening.
"""
import array
import copy
import hashlib
import json
from pathlib import Path
import random
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest
import wave

from scripts import long_contract as lc, clip_contract as cc, short_contract as sc


def write(path, value):
    path.write_text(json.dumps(value,ensure_ascii=False),encoding='utf-8')


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def sections(path, headings, data):
    path.write_text('\n\n'.join('## '+h+'\n'+data[h] for h in headings)+'\n',encoding='utf-8')


def make_draft(root):
    root.mkdir(parents=True,exist_ok=True)
    lines=['A small leaf floats on water.','The breeze makes the leaf turn.']
    ids=['C01','C02'];chapters=[];beats=[];last=0
    for cid,line in zip(ids,lines):
        n=len(sc.speech_units(line));scene=cid+'-S01'
        chapters.append({'id':cid,'title':'Synthetic chapter','objective':'A visible change','start_seconds':last,'end_seconds':last+3,'pause_allowance_seconds':.2,'word_budget':n,'scene_ids':[scene],'source_refs':[]})
        beats.append({'id':scene+'-B01','chapter_id':cid,'scene_id':scene,'start_seconds':last,'end_seconds':last+3,'narrative_function':'A visible change','spoken_text':line,'target_wpm':n*60/2.8,'emotion':'curiosity','energy_1_to_10':5,'pitch_direction':'rise gently','loudness_direction':'steady','delivery':'Natural phrase directions','emphasized_words':[line.split()[0]],'pause_before_ms':100,'pause_after_ms':100,'pronunciation_notes':[],'visual_sync_cues':[{'anchor':'leaf','action':'Move a fictional leaf.'}],'transition_to_next_beat':'Next event','evidence_basis':'RECOMMENDED: Synthetic QA-only editorial direction.'});last+=3
    common={'schema':1,'language':'English','target_duration_seconds':6,'maximum_duration_seconds':1500,'timing_status':'estimated'}
    n=len(sc.speech_units(' '.join(lines)))
    (root/'script.md').write_text('\n\n'.join('## '+cid+'\n'+line for cid,line in zip(ids,lines))+'\n')
    write(root/'chapters.json',{**common,'chapters':chapters});write(root/'beat-sheet.json',{**common,'word_count':n,'beats':beats})
    info=f'Target duration seconds: 6\nEstimated duration seconds: 6\nWord count: {n}\nLanguage: English'
    d={key:'Original non-imitative narration direction.' for key in sc.DIRECTION_SECTIONS};d['TIMING']=info;d['EVIDENCE AND ADAPTATIONS']='UNAVAILABLE: No real reference; this is a synthetic QA fixture.';sections(root/'voice-direction.md',sc.DIRECTION_SECTIONS,d)
    p={key:'Original narration direction.' for key in sc.PROMPT_SECTIONS};p['PRODUCTION SPECIFICATIONS']=info;p['SENTENCE-BY-SENTENCE DELIVERY']='\n'.join(b['id']+': Speak gently.' for b in beats);p['APPROVED SCRIPT']='\n'.join(lines);p['STRICT GENERATION RULES']='\n'.join(lc.STRICT_RULES);p['OUTPUT']='Supply actual native WAV PCM, measured duration, metadata, limitations, chapter, part, revision and manifest.';sections(root/'gemini-prompt.md',sc.PROMPT_SECTIONS,p)
    return lines,chapters,beats


def pcm(path,seconds,rate=8000,seed=1,silence=False,clipped=False):
    rng=random.Random(seed);samples=array.array('h',[0 if silence else rng.randint(-5000,5000) for _ in range(rate*seconds)])
    if clipped:samples[rate]=32767
    with wave.open(str(path),'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes(samples.tobytes())
    return samples.tobytes()


def run(*args):
    subprocess.run(['ffmpeg','-nostdin','-hide_banner','-v','error','-y',*map(str,args)],check=True,capture_output=True,timeout=120)


def mp4(path,w,h,duration,audio=None,fps=8):
    args=['-f','lavfi','-i',f'color=c=blue:s={w}x{h}:r={fps}:d={duration}']
    if audio is not None:args+=['-i',audio,'-c:a','aac','-b:a','64k','-shortest']
    run(*args,'-c:v','libx264','-preset','ultrafast','-threads','2','-pix_fmt','yuv420p','-t',duration,path)


def fmt(t):
    value=round(t*1000);return f'{value//3600000:02}:{value//60000%60:02}:{value//1000%60:02},{value%1000:03}'


class TestLong(unittest.TestCase):
    def setUp(self):
        self.tmp=TemporaryDirectory();self.root=Path(self.tmp.name);self.directory=self.root/'draft';self.takes=self.root/'takes';self.takes.mkdir();self.manifest=self.root/'takes.json';self.audio=self.root/'master.wav';self.alignment=self.root/'alignment.json';self.video=self.root/'video.mp4';self.captions=self.root/'captions.srt';self.times=self.root/'chapters.json';self.qa=self.root/'qa.json';self.review=self.root/'review.json'
        self.lines,self.chapters,self.beats=make_draft(self.directory);draft=lc.validate_draft(self.directory);self.take_rows=[];parts=[]
        for i,(line,ch) in enumerate(zip(self.lines,self.chapters)):
            name=ch['id']+'-P01-v01.wav';p=self.takes/name;parts.append(pcm(p,3,seed=i));self.take_rows.append({'chapter_id':ch['id'],'part':1,'revision':1,'file':name,'sha256':digest(p),'spoken_text':line,'actual_duration_seconds':3,'voice_settings':'UNAVAILABLE: synthetic fixture only','limitations':'Synthetic QA signal; no narrator.'})
        with wave.open(str(self.audio),'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(8000);f.writeframes(b''.join(parts))
        self.manifest_data={'schema':1,'draft_sha256':draft['draft_sha256'],'script_sha256':draft['files']['script.md'],'calibration':{'label':'OBSERVED','file':self.take_rows[0]['file'],'accepted':True,'notes':'Synthetic schema fixture only, not a real calibration.'},'takes':self.take_rows};write(self.manifest,self.manifest_data)
        self.words=[]
        for i,line in enumerate(self.lines):
            units=sc.speech_units(line);step=2.8/len(units)
            self.words.extend({'word':x,'start':i*3+.1+j*step,'end':i*3+.1+(j+.8)*step} for j,x in enumerate(units))
        review={k:True for k in ('reviewed_entire_audio','verbatim_script','pronunciation','natural_delivery','consistent_original_voice','no_contamination','no_time_manipulation','joins_reviewed')};review.update({'label':'OBSERVED','audio_sha256':digest(self.audio),'notes':'Synthetic schema fixture, not actual listening.','take_reviews':[{'id':t['file'],'label':'OBSERVED','notes':'Synthetic take test.'} for t in self.take_rows],'chapter_reviews':[{'id':x['id'],'label':'OBSERVED','notes':'Synthetic chapter test.'} for x in self.chapters]});self.audio_review=review
    def tearDown(self):self.tmp.cleanup()
    def make_alignment(self):
        a=lc.build_alignment(self.directory,self.takes,self.manifest,self.audio,self.words,method='Offline fixture aligner interface (synthetic QA)',listening_review=self.audio_review);write(self.alignment,a);return a
    def make_final(self):
        a=self.make_alignment();mp4(self.video,1920,1080,6,self.audio);self.captions.write_text('\n\n'.join(f'{i+1}\n{fmt(row["start_seconds"])} --> {fmt(row["end_seconds"])}\n{row["text"]}' for i,row in enumerate(a['sentences']))+'\n');write(self.times,{'schema':1,'video_sha256':digest(self.video),'chapters':[{'id':c['id'],'start_seconds':i*3,'end_seconds':(i+1)*3} for i,c in enumerate(self.chapters)]})
        q={k:True for k in lc.QA_FIELDS[5:-2]};q.update({'label':'OBSERVED','video_sha256':digest(self.video),'audio_sha256':digest(self.audio),'captions_sha256':digest(self.captions),'chapter_times_sha256':digest(self.times),'notes':'Synthetic schema fixture; not actual visual QA.','chapter_reviews':[{'id':c['id'],'label':'OBSERVED','notes':'Synthetic chapter review.'} for c in self.chapters]});write(self.qa,q);return q
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_draft_and_takes_and_master(self):
        d=lc.validate_draft(self.directory);self.assertEqual(d['chapter_count'],2);t=lc.validate_takes(self.directory,self.takes,self.manifest);self.assertEqual(t['actual_total_duration_seconds'],6);self.make_alignment();v=lc.validate_voice(self.directory,self.takes,self.manifest,self.audio,self.alignment);self.assertEqual(v['audio_sha256'],digest(self.audio));self.assertEqual(v['actual_duration_seconds'],6);self.assertNotIn('spoken_text',json.dumps(v));self.assertNotIn('C01-P01',json.dumps(v))
    def test_draft_refuses_over_budget_and_different_text(self):
        data=json.loads((self.directory/'chapters.json').read_text());data['target_duration_seconds']=1501;write(self.directory/'chapters.json',data)
        with self.assertRaises(ValueError):lc.validate_draft(self.directory)
        make_draft(self.directory);(self.directory/'script.md').write_text('## C01\nWrong words.\n## C02\nThe breeze makes the leaf turn.')
        with self.assertRaises(ValueError):lc.validate_draft(self.directory)
    def test_takes_scope_rejects_outside_path(self):
        m=copy.deepcopy(self.manifest_data);m['takes'][0]['file']='../outside.wav';write(self.manifest,m)
        with self.assertRaisesRegex(ValueError,'Numbered take identity'):lc.validate_takes(self.directory,self.takes,self.manifest)
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_takes_bytes_text_and_calibration(self):
        for key,value in [('sha256','1'*64),('actual_duration_seconds',2),('spoken_text','Different sentence.')]:
            m=copy.deepcopy(self.manifest_data);m['takes'][0][key]=value;write(self.manifest,m)
            with self.assertRaises(ValueError):lc.validate_takes(self.directory,self.takes,self.manifest)
        m=copy.deepcopy(self.manifest_data);m['calibration']['accepted']=False;write(self.manifest,m)
        with self.assertRaises(ValueError):lc.validate_takes(self.directory,self.takes,self.manifest)
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_alignment_rejects_estimate_or_wrong_word(self):
        a=self.make_alignment();a['timing_status']='estimated';write(self.alignment,a)
        with self.assertRaises(ValueError):lc.validate_voice(self.directory,self.takes,self.manifest,self.audio,self.alignment)
        a['timing_status']='measured';a['words'][0]['word']='different';write(self.alignment,a)
        with self.assertRaises(ValueError):lc.validate_voice(self.directory,self.takes,self.manifest,self.audio,self.alignment)
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_final_and_independent_review(self):
        q=self.make_final();v=lc.validate_final(self.directory,self.takes,self.manifest,self.audio,self.alignment,self.video,self.qa,self.captions,self.times);self.assertEqual((v['width'],v['height']),(1920,1080));self.assertEqual(v['actual_video_duration_seconds'],6)
        write(self.review,q)
        with self.assertRaises(ValueError):lc.validate_observed_review(self.directory,self.takes,self.manifest,self.audio,self.alignment,self.video,self.qa,self.captions,self.times,self.review)
        q['notes']='Separate synthetic fixture review.';write(self.review,q);self.assertEqual(lc.validate_observed_review(self.directory,self.takes,self.manifest,self.audio,self.alignment,self.video,self.qa,self.captions,self.times,self.review)['report_sha256'],digest(self.review))
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_captions_drift_and_actual_dimensions(self):
        self.make_final();self.captions.write_text('1\n00:00:00,000 --> 00:00:01,000\nWrong words.\n')
        with self.assertRaises(ValueError):lc.validate_final(self.directory,self.takes,self.manifest,self.audio,self.alignment,self.video,self.qa,self.captions,self.times)
        mp4(self.video,640,480,6,self.audio)
        with self.assertRaises(ValueError):lc._video(self.video,1920,1080,.001,1500)
    def test_missing_audio_rejected_before_decoder(self):
        with self.assertRaisesRegex(ValueError,'Actual local media is missing'):lc._audio(self.root/'missing.wav')
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_reject_clipped_audio(self):
        pcm(self.root/'clipped.wav',2,clipped=True)
        with self.assertRaises(ValueError):lc._audio(self.root/'clipped.wav')


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
class TestClip(unittest.TestCase):
    def setUp(self):
        self.tmp=TemporaryDirectory();self.root=Path(self.tmp.name);self.source=self.root/'source.mp4';self.clip=self.root/'clip.mp4';self.receipt=self.root/'source.json';self.qa=self.root/'qa.json';self.review=self.root/'review.json';self.skill=self.root/cc.SKILL_ARTIFACT
        mp4(self.source,320,240,32,fps=8);mp4(self.clip,1080,1920,30,fps=8);self.skill.write_text('Synthetic test fixture skill bytes, not an installation or approved actual skill.');self.r={'schema':1,'source_sha256':digest(self.source),'source_duration_seconds':32,'source_start_seconds':0,'source_end_seconds':30,'rights':{'label':'OBSERVED','verified':True,'edit_allowed':True,'publish_allowed':True,'basis':'Synthetic contract fixture; not third-party media.'},'skill':{'name':'pidailey-autoclip','sha256':digest(self.skill),'label':'OBSERVED','verified_repo_approved':True,'available':True,'notes':'Synthetic skill proof fixture only.'},'source_review':{'label':'OBSERVED','selection_reviewed':True,'no_unapproved_source':True,'notes':'Synthetic source fixture only.'}};write(self.receipt,self.r)
        q={k:True for k in cc.QA_FIELDS[6:13]};q.update({'schema':1,'label':'OBSERVED','source_receipt_sha256':digest(self.receipt),'source_sha256':digest(self.source),'video_sha256':digest(self.clip),'skill_sha256':digest(self.skill),'notes':'Synthetic playback attestation schema only.'});self.q=q;write(self.qa,q)
    def tearDown(self):self.tmp.cleanup()
    def test_source_result_separate_review(self):
        p=cc.validate_source(self.receipt,self.source);self.assertEqual(p['source_sha256'],digest(self.source));v=cc.validate_result(self.receipt,self.source,self.clip,self.qa);self.assertEqual((v['width'],v['height'],v['actual_video_duration_seconds']),(1080,1920,30));write(self.review,self.q)
        with self.assertRaises(ValueError):cc.validate_observed_review(self.receipt,self.source,self.clip,self.qa,self.review)
        self.q['notes']='Separate synthetic fixture review.';write(self.review,self.q);self.assertEqual(cc.validate_observed_review(self.receipt,self.source,self.clip,self.qa,self.review)['report_sha256'],digest(self.review))
    def test_source_rights_and_skill_are_mandatory(self):
        self.r['rights']['edit_allowed']=False;write(self.receipt,self.r)
        with self.assertRaises(ValueError):cc.validate_source(self.receipt,self.source)
        self.r['rights']['edit_allowed']=True;write(self.receipt,self.r);self.skill.unlink()
        with self.assertRaises(ValueError):cc.validate_source(self.receipt,self.source)
    def test_source_url_binding_and_output_span(self):
        self.r['source_url_sha256']=hashlib.sha256(b'https://example.invalid/synthetic-lead').hexdigest();write(self.receipt,self.r)
        self.assertEqual(cc.validate_source(self.receipt,self.source)['source_url_sha256'],self.r['source_url_sha256'])
        self.r['source_url_sha256']='invalid';write(self.receipt,self.r)
        with self.assertRaises(ValueError):cc.validate_source(self.receipt,self.source)
        del self.r['source_url_sha256'];write(self.receipt,self.r);mp4(self.clip,1080,1920,31,fps=8)
        self.q['video_sha256']=digest(self.clip);self.q['source_receipt_sha256']=digest(self.receipt);write(self.qa,self.q)
        with self.assertRaisesRegex(ValueError,'selection span'):cc.validate_result(self.receipt,self.source,self.clip,self.qa)
    def test_result_wrong_duration_or_wrong_source(self):
        mp4(self.clip,1080,1920,2,fps=8)
        with self.assertRaises(ValueError):cc.validate_result(self.receipt,self.source,self.clip,self.qa)
        self.r['source_sha256']='1'*64;write(self.receipt,self.r)
        with self.assertRaises(ValueError):cc.validate_source(self.receipt,self.source)


if __name__=='__main__':unittest.main()
