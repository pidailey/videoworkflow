"""Synthetic V8/V9 controller tests. No real production run, provider or upload."""
import json
import shutil
import unittest
from pathlib import Path

from scripts import workflow as W, native_formats as NF
import test_intake as fixture
import test_long_clip_contract as media

ROOT=Path(__file__).resolve().parents[1]

class NativeFormats(unittest.TestCase):
    git=fixture.IntakeTests.git
    cmd=fixture.IntakeTests.cmd
    assign=fixture.IntakeTests.assign
    claim=fixture.IntakeTests.claim
    run_obj=fixture.IntakeTests.run_obj
    init=fixture.IntakeTests.init
    published=fixture.IntakeTests.published
    def commit(self):
        self.git("add",".");self.git("commit","--allow-empty","-m","synthetic exact state");return self.git("rev-parse","HEAD").decode().strip()
    def setUp(self):
        fixture.IntakeTests.setUp(self)
    def rev(self):return str(self.run_obj().state["revision"])
    def ok(self,action,*args,**kw):self.assertEqual(self.cmd(action,*args,"--expect-revision",self.rev(),**kw),0,self.error)
    def approve(self,g,*args,quote=fixture.QUOTE):self.ok("approve","--owner-authorized","--quote",quote,"--gate",g,*args)
    def test_native_block_resume_preserves_storage_epoch_and_fresh_lease(self):
        self.assertEqual(self.init("video","--topic",fixture.TOPIC,"--minutes","25"),0,self.error)
        self.begin("01-research","Gemini")
        r=self.run_obj();r.st("01-research")["claimed_at"]="2000-01-01T00:00:00+00:00";r.save("fixture-old-claim")
        self.ok("block","--step","01-research","--agent","Gemini","--reason","Temporary fixture")
        self.assertEqual(self.claim("01-research","Gemini"),0,self.error)
        resumed=self.run_obj()
        self.assertEqual(resumed.st("01-research")["claimed_at"],"2000-01-01T00:00:00+00:00")
        self.assertFalse(resumed.inspect()["steps"][0]["stale"])
        self.assertEqual(self.cmd("release","--step","01-research","--owner-authorized","--expect-revision",self.rev()),2)
        self.ok("release","--step","01-research","--owner-authorized","--force")
        self.assertEqual(self.claim("01-research","Gemini"),0,self.error)
        self.assertNotEqual(self.run_obj().st("01-research")["claimed_at"],"2000-01-01T00:00:00+00:00")
    def approve_internal_render(self):
        prior=self.rev()
        with self.assertRaises(SystemExit) as rejected:
            self.approve("render","--backend","colab")
        self.assertEqual(rejected.exception.code,2)
        self.assertEqual(self.rev(),prior)
        self.assertFalse(self.run_obj().gate_approved({"gate":"render"}))
        self.approve("render","--backend","internal")
        reviewed=self.run_obj()
        self.assertEqual(reviewed.state["render_backend"],"internal")
        self.assertTrue(reviewed.gate_approved({"gate":"render"}))
        # An earlier valid Internal Hardware receipt cannot authorize a later
        # obsolete or inconsistent render receipt, even with the same scope.
        reviewed.state["approval_log"].append({**reviewed.state["approval_log"][-1],"backend":"colab"})
        self.assertFalse(reviewed.gate_approved({"gate":"render"}))
    def begin(self,sid,agent):
        self.assign(sid,agent)
        self.assertEqual(self.claim(sid,agent),0,self.error)
    def done(self,sid,agent,*extra):
        p=self.run_obj().dir/(sid+".md")
        if not p.exists():p.write_text("## Handoff\n- Result: synthetic local fixture only")
        self.ok("complete","--step",sid,"--agent",agent,*extra)
    def add_verify(self,kind,agent,path,*extra):
        self.ok("artifact","add","--agent",agent,"--id",kind,"--type",kind,"--file",path.name,"--location","https://drive.google.com/file/d/synthetic-"+kind+"/view")
        self.ok("artifact","verify","--agent",agent,"--id",kind,"--path",str(path),*extra)
    def private_long(self):
        m=media.TestLong();m.setUp();self.addCleanup(m.tearDown);self.m=m
        return m
    def takes_args(self):
        m=self.m;return ("--draft-dir",str(m.directory),"--takes-dir",str(m.takes),"--takes-manifest",str(m.manifest))
    def voice_args(self):
        m=self.m;return self.takes_args()+("--audio-path",str(m.audio),"--alignment-path",str(m.alignment))
    def final_args(self):
        m=self.m;return self.voice_args()+("--qa-path",str(m.qa),"--captions-path",str(m.captions),"--chapter-times-path",str(m.times))
    def actual_voice(self):
        m=self.m;m.make_alignment()
        self.add_verify("narration","ChatGPT",m.audio,*self.voice_args())
        self.assertFalse(self.run_obj().format_voice_current())
        self.add_verify("timestamps","ChatGPT",m.alignment,*self.voice_args())
        self.assertTrue(self.run_obj().format_voice_current())
    def long_output(self,sid):
        m=self.m;q=m.make_final();q["notes"]="Independent synthetic schema review, no actual viewing."
        media.write(m.review,q)
        thumb=self.scratch/"thumb.svg";thumb.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"/>')
        self.add_verify("thumbnail","ChatGPT",thumb)
        self.add_verify("final_video","ChatGPT",m.video,*self.final_args())
        self.independent_qa(sid,m.video,m.review,*self.final_args())
    def independent_qa(self,sid,video,review,*extra):
        p=self.run_obj().dir/(sid+".md");p.write_text("## Handoff\n- Package: synthetic fixture report only")
        qa=self.scratch/"safe-qa.md"
        qa.write_text("## Handoff\n- QA: synthetic fixture only\nVerdict: PASS\nAudio review: PASS\nCaption sync: PASS\nIndependent reviewer: Owner\nFinal video SHA256: "+W.file_sha256(video)+"\n")
        self.assertEqual(self.cmd("complete","--step",sid,"--agent",self.run_obj().steps[sid]["agent"],"--expect-revision",self.rev()),2)
        self.ok("format-qa","--report",str(qa),"--owner-authorized","--quote","Synthetic exact review","--reviewer","Owner","--review",str(review),"--video-path",str(video),*extra)
        self.assertTrue(self.run_obj().format_qa_current())
        self.done(sid,self.run_obj().steps[sid]["agent"])
    def upload(self,sid,video):
        self.assign(sid,"Claude");self.assertEqual(self.claim(sid,"Claude"),2)
        self.approve("final",quote="upload now, private")
        self.assertEqual(self.claim(sid,"Claude"),0,self.error)
        self.ok("block","--step",sid,"--agent","Claude","--reason","Synthetic uncertain result")
        self.assertEqual(self.claim(sid,"Claude"),2)
        self.assertEqual(self.cmd("release","--step",sid,"--owner-authorized","--force","--expect-revision",self.rev()),2)
        receipt=self.scratch/"publication.json";at=W.now().isoformat()
        media.write(receipt,{"connector_readback":"verified","video_id":"xYzABcdEfGH","media_sha256":W.file_sha256(video),"visibility":"private","published_at":at})
        p=self.run_obj().dir/(sid+".md");p.write_text("## Handoff\n- Result: synthetic private receipt only\nVisibility: private\nPublished at: "+at+"\nConnector receipt SHA256: "+W.file_sha256(receipt)+"\nConnector readback: VERIFIED\n")
        original=p.read_text();data=json.loads(receipt.read_text())
        stale="2020-01-01T00:00:00+00:00";media.write(receipt,{**data,"published_at":stale})
        p.write_text(original.replace(at,stale).replace(data.get("receipt_sha256","__missing__"),"__missing__"))
        self.assertEqual(self.cmd("complete","--step",sid,"--agent","Claude","--publication-evidence",str(receipt),"--expect-revision",self.rev()),2)
        self.assertIn("exact current authorization claim",self.error)
        media.write(receipt,data);p.write_text(original)
        self.done(sid,"Claude","--publication-evidence",str(receipt))
        self.assertEqual(W.validate(self.root),([],[]))
        self.assertNotIn("xYzABcdEfGH",p.read_text())
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_new_topic_v8_complete_and_private_proofs(self):
        m=self.private_long()
        self.assertEqual(self.init("video","--topic",fixture.TOPIC,"--minutes","25.1"),2)
        self.assertEqual(self.init("video","--topic",fixture.TOPIC,"--route","reference"),2)
        self.assertEqual(self.init("video","--topic",fixture.TOPIC,"--minutes","25"),0,self.error)
        r=self.run_obj();self.assertEqual((r.state["version"],r.state["route"]),(8,"topic"));self.assertEqual(list(r.steps),list(NF.VIDEO_TOPIC))
        self.assertTrue(all(x is None for x in r.state["manual_assignments"].values()))
        self.assertEqual(self.claim("01-research","Gemini"),2)
        h=self.commit()
        self.assertEqual(self.cmd("assignment-intent","--step","01-research","--agent","ChatGPT","--expect-head",h,"--owner-authorized","--quote",fixture.QUOTE,"--expect-revision",self.rev()),2)
        self.begin("01-research","Gemini")
        p=self.run_obj().dir/"01-research.md";p.write_text(f"## Handoff\n- Topic: {fixture.TOPIC}\n- Evidence: synthetic only")
        e=self.scratch/"research.json";media.write(e,{"findings":[{"area":"story","label":"RECOMMENDED","finding":"Synthetic fictional scenario","basis":"Fixture only"}]})
        self.done("01-research","Gemini","--analysis-evidence",str(e))
        self.approve("topic")
        self.begin("02-storyboard","ChatGPT")
        (self.run_obj().dir/"02-storyboard.md").write_text("## Handoff\n- Draft: approved private five-file fixture")
        self.approve("storyline","--draft-dir",str(m.directory))
        self.done("02-storyboard","ChatGPT")
        self.begin("03-voiceover","Gemini")
        plan=W.context_files(self.run_obj(),"03-voiceover")
        self.assertEqual(set(plan["private_handoff_files"]),set(NF.DRAFT_FILES));self.assertEqual(plan["inputs"],{})
        self.add_verify("narration_takes","Gemini",m.manifest,*self.takes_args())
        self.assertNotIn("spoken_text",json.dumps(self.run_obj().arts))
        self.done("03-voiceover","Gemini")
        self.begin("04-assembly","ChatGPT")
        self.actual_voice();self.done("04-assembly","ChatGPT")
        self.assign("05-render","ChatGPT");self.assertEqual(self.claim("05-render","ChatGPT"),2)
        self.approve_internal_render();self.assertEqual(self.claim("05-render","ChatGPT"),0,self.error)
        self.long_output("05-render");self.upload("06-upload",m.video)
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_reference_v8_complete_preserves_explicit_subject(self):
        m=self.private_long();url="https://www.youtube.com/watch?v=abcdefghijk"
        self.assertEqual(self.init("video","--reference",url,"--topic",fixture.TOPIC),0,self.error)
        self.assertEqual(self.run_obj().state["route"],"reference")
        self.begin("01-reference","ChatGPT")
        ids=W.jload(self.root/"codevideo/presets/index.json")["defaults"]
        report=self.scratch/"ref.md";report.write_text(f"# Synthetic {url}\n## Handoff\n- Look: synthetic fixture\n- Rights: synthetic fixture only\n- Codevideo {self.head} {ids['motion']} {ids['style']}\n")
        e=self.scratch/"ref.json";media.write(e,{"source_url":url,"source_access":"verified","actual_media_processed":True,"findings":[{"area":"visual","label":"OBSERVED","finding":"Synthetic fixture","basis":"Fixture only, no actual source"}]})
        self.ok("video-reference","--agent","ChatGPT","--report",str(report),"--analysis-evidence",str(e),verifier=self.published)
        self.approve("topic");self.approve("storyline","--draft-dir",str(m.directory));self.done("01-reference","ChatGPT")
        self.begin("02-voiceover","Gemini");self.add_verify("narration_takes","Gemini",m.manifest,*self.takes_args());self.done("02-voiceover","Gemini")
        self.assign("03-production","ChatGPT");self.approve_internal_render();self.assertEqual(self.claim("03-production","ChatGPT"),0,self.error)
        self.assertEqual(self.cmd("artifact","add","--agent","ChatGPT","--id","final_video","--type","final_video","--file","fake.mp4","--location","https://drive.google.com/file/d/fake/view","--expect-revision",self.rev()),2)
        self.actual_voice();self.long_output("03-production");self.upload("04-upload",m.video)
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "local multimedia tools unavailable")
    def test_clip_v9_skill_rights_output_and_upload(self):
        m=media.TestClip();m.setUp();self.addCleanup(m.tearDown)
        link="https://www.youtube.com/watch?v=abcdefghijk"
        self.assertEqual(self.init("clip","--reference",link,"--topic","Synthetic approved source selection"),0,self.error)
        self.assertEqual(self.run_obj().state["version"],9);self.assertEqual(set(self.run_obj().state["approvals"]),{"topic","final"})
        prior=self.rev()
        self.assertEqual(self.cmd("approve","--gate","render","--backend","internal","--owner-authorized","--quote",fixture.QUOTE,"--expect-revision",prior),2)
        self.assertEqual(self.rev(),prior)
        self.assertNotIn("render_backend",self.run_obj().state)
        self.begin("01-autoclip","Muse")
        args=("--source-receipt",str(m.receipt),"--source-path",str(m.source))
        self.assertEqual(self.cmd("clip-source","--agent","Muse",*args,"--expect-revision",self.rev()),2)
        # Install only the actual committed repository-approved skill bytes in
        # the synthetic fixture private evidence folder; no real provider action.
        shutil.copyfile(self.root/"skills/clip/SKILL.md",m.skill);m.r["skill"]["sha256"]=media.digest(m.skill);media.write(m.receipt,m.r)
        self.assertEqual(self.cmd("clip-source","--agent","Muse",*args,"--expect-revision",self.rev()),2)
        self.assertIn("selected public source",self.error)
        m.r["source_url_sha256"]=W.manual_policy.hash_text(link);media.write(m.receipt,m.r)
        m.q["skill_sha256"]=media.digest(m.skill);m.q["source_receipt_sha256"]=media.digest(m.receipt);media.write(m.qa,m.q)
        self.ok("clip-source","--agent","Muse",*args)
        self.assertEqual(self.cmd("artifact","add","--agent","Muse","--id","final_video","--type","final_video","--file","fake.mp4","--location","https://drive.google.com/file/d/fake/view","--expect-revision",self.rev()),2)
        self.approve("topic")
        extra=args+("--qa-path",str(m.qa));self.add_verify("final_video","Muse",m.clip,*extra)
        m.q["notes"]="Independent synthetic fixture review";media.write(m.review,m.q)
        self.independent_qa("01-autoclip",m.clip,m.review,*extra)
        # Ownership-like incarnation in detached fixtures; no live provider.
        r=self.run_obj();r.state["creation_instance"]="a"*32;r.save("synthetic-owned-fixture")
        self.assign("02-upload","Claude")
        self.assertEqual(self.cmd("approve","--gate","final","--owner-authorized","--quote","upload now, private","--expect-revision",self.rev()),2)
        self.assertEqual(self.claim("02-upload","Claude"),2)
        self.approve("final",quote="approve upload review")
        self.assertEqual(self.claim("02-upload","Claude"),0,self.error)
        self.ok("block","--step","02-upload","--agent","Claude","--reason","Fixture temporary interruption")
        claim=self.run_obj().st("02-upload")["claimed_at"]
        self.assertEqual(self.claim("02-upload","Claude"),0,self.error)
        self.assertEqual(self.run_obj().st("02-upload")["claimed_at"],claim)
        pkg=self.scratch/"review-pkg";pkg.mkdir();metadata=pkg/"upload-metadata.json"
        media.write(metadata,{"schema":1,"title":"Fixture Title","description":"Fixture description","tags":["fixture"],"summary":"Fixture review only","source_notes":"Fixture approved source review only","metadata_status":"verified","source_status":"verified"})
        evidence=self.scratch/"review-evidence.json"
        media.write(evidence,{"schema":1,"metadata_path":str(metadata),"files":{"final_video":str(m.clip)},"source_path":str(m.source)})
        self.report.write_text("## Handoff\n- Fixture review only\nVerdict: VERIFIED\nMetadata review: VERIFIED\nSource review: VERIFIED\nFinal video SHA256: "+W.file_sha256(m.clip)+"\nUpload metadata SHA256: "+W.file_sha256(metadata)+"\n")
        def complete(head):
            return self.cmd("complete","--step","02-upload","--agent","Claude","--report",str(self.report),"--review-evidence",str(evidence),"--expect-head",head,"--expect-revision",self.rev())
        self.assertEqual(complete(self.commit()),2)
        self.assertIn("package must be transferred",self.error)
        archive=self.scratch/"upload-metadata.zip"
        self.assertEqual(self.cmd("handoff-pack","--step","02-upload","--agent","Claude","--directory",str(pkg),"--archive",str(archive)),0)
        meta=W.handoff_archive(archive);receipt=self.scratch/"upload-receipt.json"
        media.write(receipt,{"pipeline":"video","run":"fixture","creation_instance":"a"*32,"step":"02-upload","receipt_version":2,"claimed_at":claim,**{k:meta[k] for k in ("sha256","md5","size")}})
        self.ok("handoff-register","--step","02-upload","--agent","Claude","--archive",str(archive),"--receipt",str(receipt))
        head=self.commit()
        video=m.clip.read_bytes();m.clip.write_bytes(video+b"corrupt")
        self.assertEqual(complete(head),2);self.assertIn("differs from registered",self.error)
        m.clip.write_bytes(video)
        self.assertEqual(complete("0"*40),2);self.assertIn("source head changed",self.error)
        self.assertEqual(complete(head),0,self.error)
        r=self.run_obj();self.assertTrue(r.final_review_eligible())
        self.assertEqual(r.state["final_review"]["reviewed_head"],head)
        self.assertEqual(r.state["final_review"]["metadata_sha256"],W.file_sha256(metadata))
        self.assertNotIn("Fixture Title",json.dumps(r.state))
        self.assertEqual(W.validate(self.root),([],[]))
        r.state["creation_instance"]="b"*32;self.assertFalse(r.final_review_eligible())
        r.state["creation_instance"]="a"*32;r.state["revision"]+=1;self.assertFalse(r.final_review_eligible())
    def test_retired_catalog_cannot_create_a_new_run(self):
        p=self.root/"workflow.json";p.write_text('{"version":6,"steps":[]}')
        self.assertEqual(self.init("video","--topic",fixture.TOPIC,"--direction","default"),2)
        self.assertFalse((self.root/"runs/fixture").exists())

if __name__=="__main__":unittest.main()
