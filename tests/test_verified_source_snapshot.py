"""Verified local Git snapshot and route-aware private upload receipt tests.

All source/media and connector receipts are synthetic fixtures. No provider,
external publish, deployment or actual production run is created.
"""
import contextlib
import datetime as dt
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from scripts import workflow as W
import test_native_formats as native
import test_long_clip_contract as media


class VerifiedSnapshotTests(unittest.TestCase):
    setUp=native.NativeFormats.setUp
    git=native.NativeFormats.git
    commit=native.NativeFormats.commit
    cmd=native.NativeFormats.cmd
    assign=native.NativeFormats.assign
    claim=native.NativeFormats.claim
    run_obj=native.NativeFormats.run_obj
    init=native.NativeFormats.init
    published=native.NativeFormats.published
    rev=native.NativeFormats.rev
    begin=native.NativeFormats.begin

    def invoke(self,snapshot,*args,context=None):
        with contextlib.redirect_stdout(io.StringIO()),contextlib.redirect_stderr(io.StringIO()) as err:
            rc=W.main(["--root",str(snapshot),args[0],"--run","fixture",*args[1:]],verified_source_snapshot=context)
        self.error=err.getvalue()
        return rc

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"actual synthetic media tools unavailable")
    def test_real_git_tree_binding_survives_sequential_ephemeral_candidate_mutations(self):
        self.assertEqual(self.init("clip","--topic","Synthetic private source selection"),0,self.error)
        self.begin("01-autoclip","Muse")
        head=self.commit()
        tree={}
        for item in self.git("ls-tree","-rz",head).split(b"\0"):
            if not item:continue
            meta,path=item.split(b"\t",1)
            mode,kind,blob=meta.split()
            self.assertIn(mode,(b"100644",b"100755"));self.assertEqual(kind,b"blob")
            tree[path.decode()]=blob.decode()
        snapshot=self.scratch/"ephemeral"
        snapshot.mkdir()
        paths=("workflow.json","runs/fixture/state.json","runs/fixture/artifacts.json","skills/clip/SKILL.md")
        for path in paths:
            dest=snapshot/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(self.git("show",head+":"+path))
            self.assertEqual(W.git_blob(dest),tree[path])
        self.assertFalse((snapshot/".git").exists())
        raw=(snapshot/"runs/fixture/state.json").read_bytes()
        private=self.scratch/"source-evidence";private.mkdir()
        source=private/"source.mp4";media.mp4(source,320,240,32,fps=8)
        skill=private/"pidailey-autoclip.md";shutil.copyfile(self.root/"skills/clip/SKILL.md",skill)
        receipt=private/"source.json"
        media.write(receipt,{"schema":1,"source_sha256":media.digest(source),"source_duration_seconds":32,"source_start_seconds":0,"source_end_seconds":30,
            "rights":{"label":"OBSERVED","verified":True,"edit_allowed":True,"publish_allowed":True,"basis":"Synthetic schema fixture, no real media rights."},
            "skill":{"name":"pidailey-autoclip","sha256":media.digest(skill),"label":"OBSERVED","verified_repo_approved":True,"available":True,"notes":"Exact actual repository skill bytes in synthetic fixture."},
            "source_review":{"label":"OBSERVED","selection_reviewed":True,"no_unapproved_source":True,"notes":"Synthetic source review fixture."}})
        args=("clip-source","--agent","Muse","--source-path",str(source),"--source-receipt",str(receipt),"--expect-revision",self.rev())
        # No public flag or implicit temp-directory/ancestor repository trust.
        self.assertEqual(self.invoke(snapshot,*args),2)
        self.assertEqual((snapshot/"runs/fixture/state.json").read_bytes(),raw)
        # Reject malformed source context and unrelated/mismatched immutable blobs.
        for context in (("bad",tree),(head,{**tree,"../escape":"a"*40}),(head,{**tree,"workflow.json":"a"*40}),
                        (head,{k:v for k,v in tree.items() if k!="runs/fixture/state.json"})):
            self.assertEqual(self.invoke(snapshot,*args,context=context),2)
            self.assertEqual((snapshot/"runs/fixture/state.json").read_bytes(),raw)
        wrong={**tree,"skills/clip/SKILL.md":"b"*40}
        self.assertEqual(self.invoke(snapshot,*args,context=(head,wrong)),2)
        self.assertEqual((snapshot/"runs/fixture/state.json").read_bytes(),raw)
        # Valid exact authenticated Session source context; this is a local
        # candidate only, no publication. The original Git checkout is untouched.
        self.assertEqual(self.invoke(snapshot,*args,context=(head,tree)),0,self.error)
        current=W.Run(snapshot,"fixture").load();W._bind_verified_source_snapshot(current,(head,tree))
        self.assertTrue(current.format_source_current())
        self.assertEqual(current.state["revision"],self.run_obj().state["revision"]+1)
        self.assertEqual(self.invoke(snapshot,"approve","--gate","topic","--owner-authorized","--quote","Synthetic owner source choice",
            "--expect-revision",str(current.state["revision"]),context=(head,tree)),0,self.error)
        # The original state blob still pins source HEAD; local revision can now
        # be ahead due to staged writes. The caller must publish through CAS.
        self.assertEqual(self.git("rev-parse","HEAD").decode().strip(),head)
        self.assertNotIn("source",self.run_obj().state["format_review"])
        again=W.Run(snapshot,"fixture").load();W._bind_verified_source_snapshot(again,(head,tree))
        self.assertTrue(again.format_source_current());self.assertTrue(again.gate_approved({"gate":"topic"}))
        # Copy/freeze protects the context from caller mutations post-bind.
        tree["skills/clip/SKILL.md"]="c"*40
        self.assertTrue(again.format_source_current())
        with self.assertRaises(TypeError):again.tree["skills/clip/SKILL.md"]="d"*40
        # A changed materialized skill cannot inherit a prior approval.
        (snapshot/"skills/clip/SKILL.md").write_bytes(b"changed skill bytes")
        self.assertFalse(again.format_source_current())

class RouteAwareUploadTests(unittest.TestCase):
    def test_short_video_and_clip_use_their_current_upload_claim_for_now_and_schedule(self):
        with tempfile.TemporaryDirectory() as folder:
            base=Path(folder);root=base/"repo";root.mkdir();proof=base/"receipt.json"
            now=W.now();claim=now-dt.timedelta(minutes=1)
            current=now.isoformat();past=(claim-dt.timedelta(seconds=1)).isoformat()
            schedule=(now+dt.timedelta(days=1)).isoformat()
            video="a"*64
            for sid in ("04-upload","06-upload","02-upload"):
                for mode in ("private","schedule"):
                    class FixtureRun:
                        state={"publication":{"mode":mode,**({"at":schedule} if mode=="schedule" else {})}}
                        arts={"artifacts":[{"type":"final_video","verified":True,"sha256":video}]}
                        def upload_step(self):return {"id":sid}
                        def st(self,requested):
                            if requested!=sid:raise AssertionError("wrong upload stage requested")
                            return {"claimed_at":claim.isoformat()}
                    r=FixtureRun();r.root=root
                    for actual,ok in ((current,True),(past,False)):
                        data={"connector_readback":"verified","media_sha256":video,"visibility":"private","video_id":"xYzABcdEfGH",
                              **({"scheduled_at":schedule,"scheduled_created_at":actual} if mode=="schedule" else {"published_at":actual})}
                        media.write(proof,data)
                        body="Visibility: private\n"+("Scheduled at: "+schedule if mode=="schedule" else "Published at: "+actual)+"\nConnector receipt SHA256: "+media.digest(proof)+"\nConnector readback: VERIFIED\n"
                        if ok:W.check_short_upload_report(r,body,proof)
                        else:
                            with self.assertRaisesRegex(W.Err,"predates the current authorized upload claim"):W.check_short_upload_report(r,body,proof)

if __name__=="__main__":unittest.main()
