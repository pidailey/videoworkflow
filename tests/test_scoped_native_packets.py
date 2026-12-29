"""Current native scoped packet regressions with synthetic private fixtures only."""
import shutil
from pathlib import Path
import unittest
from unittest.mock import patch

from pidailey.live import Session,Git
from scripts import workflow as W
import test_native_formats as fixtures
import test_long_clip_contract as media
from test_intake_style import STAMP

class ScopedNativePackets(unittest.TestCase):
    def fixture(self,name):
        f=fixtures.NativeFormats(name);f.setUp();self.addCleanup(f.doCleanups);return f
    def session(self,f):
        remote=f.scratch/'main.git';f.git('init','--bare',str(remote));f.git('remote','add','origin',str(remote));head=f.commit();f.git('push','origin','main')
        return Session(Git(f.root),f.scratch/'cache')
    def tree_files(self,f):
        d=f.run_obj().dir
        for rel in ('art/scene.mjs','motion/timeline.mjs','unrelated-note.md'):
            p=d/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_text('VERIFICATION_TREE_ONLY_SENTINEL')
    def assert_tree_packet(self,session,step,agent):
        with patch('time.time',return_value=STAMP),patch.object(session.source,'read',wraps=session.source.read) as reads:
            packet=session.prepare('fixture',step,agent)
        self.assertEqual(packet['blockers'],[])
        paths={p for call in reads.call_args_list for p in call.args[1]}
        self.assertIn('runs/fixture/art/scene.mjs',paths);self.assertIn('runs/fixture/motion/timeline.mjs',paths);self.assertNotIn('runs/fixture/unrelated-note.md',paths)
        self.assertNotIn('VERIFICATION_TREE_ONLY_SENTINEL',packet['packet'])
        return packet
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_topic_video_render_scoped_tree_target_and_artifacts(self):
        f=self.fixture('test_new_topic_v8_complete_and_private_proofs');m=f.private_long();self.assertEqual(f.init('video','--topic','Synthetic topic','--minutes','20'),0,f.error)
        f.begin('01-research','Gemini');(f.run_obj().dir/'01-research.md').write_text('## Handoff\n- Topic: Synthetic topic\n- Evidence: synthetic fixture only')
        e=f.scratch/'research.json';media.write(e,{'findings':[{'area':'story','label':'RECOMMENDED','finding':'Synthetic scenario','basis':'Fixture only'}]});f.done('01-research','Gemini','--analysis-evidence',str(e));f.approve('topic');f.begin('02-storyboard','ChatGPT');(f.run_obj().dir/'02-storyboard.md').write_text('## Handoff\n- Draft: synthetic fixture');f.approve('storyline','--draft-dir',str(m.directory));f.done('02-storyboard','ChatGPT');f.begin('03-voiceover','Gemini');f.add_verify('narration_takes','Gemini',m.manifest,*f.takes_args());f.done('03-voiceover','Gemini');f.begin('04-assembly','ChatGPT');f.actual_voice();f.done('04-assembly','ChatGPT');f.assign('05-render','ChatGPT');self.tree_files(f);f.approve('render','--backend','internal')
        plan=W.context_files(f.run_obj(),'05-render');self.assertEqual(plan['evidence_trees'],['runs/fixture/art/','runs/fixture/motion/'])
        session=self.session(f);p=self.assert_tree_packet(session,'05-render','ChatGPT');self.assertIn('Target minutes: 20',p['packet']);self.assertIn(media.digest(m.audio),p['packet']);self.assertIn('Current selected creative controls',p['packet']);self.assertIn('Final render, review and package',p['packet']);self.assertNotIn('## Reference route — ChatGPT 01',p['packet']);self.assertNotIn('## Private Gemini package',p['packet']);self.assertNotIn('## Actual Gemini narration',p['packet'])
    def test_reference_video_voice_only_approved_package_scoped_preset_verification(self):
        f=self.fixture('test_reference_v8_complete_preserves_explicit_subject');m=f.private_long();url='https://www.youtube.com/watch?v=abcdefghijk';self.assertEqual(f.init('video','--reference',url,'--topic','Synthetic topic'),0,f.error)
        f.begin('01-reference','ChatGPT');ids=W.jload(f.root/'codevideo/presets/index.json')['defaults'];report=f.scratch/'ref.md';report.write_text(f'# Synthetic {url}\n## Handoff\n- Look: REFERENCE_REPORT_VERIFICATION_ONLY_SENTINEL\n- Rights: synthetic fixture only\n- Codevideo {f.head} {ids["motion"]} {ids["style"]}\n')
        evidence=f.scratch/'ref.json';media.write(evidence,{'source_url':url,'source_access':'verified','actual_media_processed':True,'findings':[{'area':'visual','label':'OBSERVED','finding':'Fixture','basis':'Synthetic only'}]});f.ok('video-reference','--agent','ChatGPT','--report',str(report),'--analysis-evidence',str(evidence),verifier=f.published);f.approve('topic');f.approve('storyline','--draft-dir',str(m.directory));f.done('01-reference','ChatGPT');f.assign('02-voiceover','Gemini')
        plan=W.context_files(f.run_obj(),'02-voiceover');self.assertEqual(plan['inputs'],{});self.assertEqual(plan['presets'],'codevideo/presets/index.json')
        session=self.session(f)
        with patch('time.time',return_value=STAMP),patch.object(session.source,'read',wraps=session.source.read) as reads:p=session.prepare('fixture','02-voiceover','Gemini')
        self.assertEqual(p['blockers'],[]);paths={key for call in reads.call_args_list for key in call.args[1]};self.assertIn('codevideo/presets/index.json',paths)
        for path in W.style_manifest._selected(ids).values():self.assertIn(path,paths)
        self.assertNotIn('orchestrator/VIDEO_MASTER.md',paths);self.assertNotIn('roles/video/reference/01-reference.md',paths);self.assertNotIn(url,p['packet']);self.assertNotIn('REFERENCE_REPORT_VERIFICATION_ONLY_SENTINEL',p['packet']);self.assertNotIn('Selected authorized source lead',p['packet']);self.assertIn('storyline',p['packet']);self.assertIn('script.md',p['packet']);self.assertEqual(p['sources'],{})
        with patch.object(session.source,'read',wraps=session.source.read) as wrong:
            with self.assertRaises(W.Err):session.prepare('fixture','02-voiceover','Claude')
        self.assertNotIn('roles/video/reference/02-voiceover.md',{key for call in wrong.call_args_list for key in call.args[1]})
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_clip_upload_scoped_tree_final_exact_owner_receipt_and_media(self):
        f=self.fixture('test_clip_v9_skill_rights_output_and_upload');m=media.TestClip();m.setUp();self.addCleanup(m.tearDown);url='https://www.youtube.com/watch?v=abcdefghijk';self.assertEqual(f.init('clip','--reference',url,'--topic','Synthetic source'),0,f.error);f.begin('01-autoclip','Muse')
        shutil.copyfile(f.root/'skills/clip/SKILL.md',m.skill);m.r['skill']['sha256']=media.digest(m.skill);m.r['source_url_sha256']=W.manual_policy.hash_text(url);media.write(m.receipt,m.r);m.q['skill_sha256']=media.digest(m.skill);m.q['source_receipt_sha256']=media.digest(m.receipt);media.write(m.qa,m.q);args=('--source-receipt',str(m.receipt),'--source-path',str(m.source));f.ok('clip-source','--agent','Muse',*args);f.approve('topic');extra=args+('--qa-path',str(m.qa));f.add_verify('final_video','Muse',m.clip,*extra);self.tree_files(f);m.q['notes']='Separate synthetic observed fixture only';media.write(m.review,m.q);f.independent_qa('01-autoclip',m.clip,m.review,*extra);f.assign('02-upload','Claude');f.approve('final',quote='upload now, private');session=self.session(f)
        p=self.assert_tree_packet(session,'02-upload','Claude');self.assertIn('upload now, private',p['packet']);self.assertIn('"mode": "private"',p['packet']);self.assertIn(media.digest(m.clip),p['packet']);self.assertNotIn(url,p['packet']);self.assertNotIn('## Muse — actual Pidailey AutoClip production',p['packet'])

if __name__=='__main__':unittest.main()
