"""Synthetic canonical v5 tests; no live account, provider or remote calls."""
import base64
import contextlib
import hmac
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from scripts import workflow as wf
from pidailey import operations
from orchestrator.bridge import TrustedSelectionVerifier, snapshot_from_run

ROOT=Path(__file__).resolve().parents[1]
QUOTE="Synthetic owner explicitly chooses ChatGPT for this layer."
SECRET="ab"*32
ACCOUNT="synthetic-account-id"


class ManualAssignmentTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory(); self.addCleanup(temp.cleanup)
        self.parent=Path(temp.name);self.root=self.parent/"repo";self.root.mkdir()
        for name in ("workflow.json","AGENTS.md","scripts/workflow.py","scripts/assignment_policy.py"):
            dst=self.root/name;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,dst)
        self.receipt=self.parent/"private-receipt.txt"

    def invoke(self,command,*args):
        with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()) as err:
            result=wf.main(["--root",str(self.root),command,"--run","fixture",*args])
        self.output=out.getvalue();self.error=err.getvalue()
        return result

    def init(self,fmt="clip",*flags):
        self.assertEqual(self.invoke("init","--format",fmt,"--owner-authorized","--quote","Synthetic owner creates a run.",*flags),0,self.error)
        return self.run_obj()

    def run_obj(self):
        return wf.Run(self.root,"fixture").load()

    def git(self,*args):
        return subprocess.check_output(["git",*args],cwd=self.root,stderr=subprocess.PIPE)

    def commit(self):
        self.git("init","-b","main")
        self.git("config","user.name","Synthetic Fixture")
        self.git("config","user.email","fixture@example.invalid")
        self.git("add",".");self.git("commit","-m","synthetic base")
        return self.git("rev-parse","HEAD").decode().strip()

    def intent(self,head,step="01-research",agent="ChatGPT",quote=QUOTE):
        rev=str(self.run_obj().state["revision"])
        self.assertEqual(self.invoke("assignment-intent","--step",step,"--agent",agent,"--expect-head",head,
            "--expect-revision",rev,"--owner-authorized","--quote",quote),0,self.error)
        return json.loads(self.output)

    def sign(self,intent,**changes):
        claim={**intent,"aud":"pidailey-controller-assignment-v1","account_id":ACCOUNT,
               "selection_revision":1,"capability_verified":True,"capability_digest":"c"*64,"iat":1000,"exp":1200}
        claim.update(changes)
        payload=base64.urlsafe_b64encode(json.dumps(claim,separators=(",",":")).encode()).rstrip(b"=")
        sig=base64.urlsafe_b64encode(hmac.digest(bytes.fromhex(SECRET),payload,"sha256")).rstrip(b"=")
        self.receipt.write_bytes(payload+b"."+sig)
        return self.receipt.read_text()

    def assign(self,head,*,agent="ChatGPT",quote=QUOTE,rev=None,env=None):
        args=["--step","01-research","--agent",agent,"--expect-head",head,
              "--expect-revision",str(self.run_obj().state["revision"] if rev is None else rev),
              "--owner-authorized","--quote",quote,"--receipt-file",str(self.receipt)]
        with patch.dict(os.environ,{"ORCHESTRATION_AUTH_SECRET":SECRET,"ORCHESTRATION_ACCOUNT_ID":ACCOUNT,**(env or {})}),patch("scripts.assignment_policy.time.time",return_value=1000):
            return self.invoke("assign",*args)

    def test_new_v5_owner_init_does_not_autoassign_any_layer(self):
        self.assertEqual(self.invoke("init","--format","clip","--agent","Muse"),2)
        self.assertEqual(self.invoke("init","--format","clip","--owner-authorized","--quote","owner","--agent","Muse"),2)
        r=self.init()
        self.assertEqual(r.state["version"],5)
        self.assertEqual(r.state["started_by"],"Owner")
        self.assertEqual(set(r.state["manual_assignments"]),set(r.steps))
        self.assertTrue(all(v is None for v in r.state["manual_assignments"].values()))
        self.assertTrue(all(s["agent"] is None for s in r.steps.values()))
        self.assertEqual(r.available(),[])

    def test_reference_intake_order_preserved_without_default_agent(self):
        r=self.init("video","--reference","https://youtu.be/abcdefghijk")
        self.assertEqual(r.steps["05-reference"]["deps"],[])
        self.assertIn("05-reference",r.steps["01-research"]["deps"])
        self.assertIsNone(r.steps["05-reference"]["agent"])
        self.assertEqual(r.available(),[])

    def test_claim_packet_artifact_and_dispatch_block_before_first_manual_selection(self):
        r=self.init()
        self.assertEqual(self.invoke("claim","--step","01","--agent","Muse","--expect-revision","1"),2)
        self.assertIn("manual agent assignment",self.error)
        self.assertEqual(self.invoke("context","--step","01","--files-only"),2)
        self.assertEqual(self.invoke("artifact","add","--agent","Muse","--id","synthetic","--type","final_video",
                                     "--file","synthetic.mp4","--location","https://example.invalid/fixture"),2)
        self.assertEqual(self.invoke("reassign","--step","01","--agent","ChatGPT","--expect-revision","1",
                                     "--owner-authorized","--quote",QUOTE),2)
        class Session:
            @contextlib.contextmanager
            def snapshot(self,name): yield r
        with patch("pidailey.operations.discover",side_effect=AssertionError("unexpected provider probe")),patch("pidailey.operations.adapter",side_effect=AssertionError("unexpected provider call")):
            self.assertEqual(operations.dispatch(Session(),SimpleNamespace(channel="synthetic"),{"channel":"synthetic"},r.name,True),[])

    def test_verified_owner_approved_capability_selects_nondefault_agent_then_claims(self):
        r=self.init();head=self.commit()
        intent=self.intent(head)
        token=self.sign(intent)
        self.assertEqual(self.assign(head),0,self.error)
        r=self.run_obj()
        self.assertEqual(r.steps["01-research"]["agent"],"ChatGPT")
        self.assertTrue(all(v is None for sid,v in r.state["manual_assignments"].items() if sid!="01-research"))
        state=json.dumps(r.state)
        for marker in (token,SECRET,ACCOUNT): self.assertNotIn(marker,state)
        rev=str(r.state["revision"])
        with patch("scripts.assignment_policy.time.time",return_value=1000):
            self.assertEqual([s["id"] for s in r.available()],["01-research"])
            self.assertEqual(self.invoke("claim","--step","01","--agent","Muse","--expect-revision",rev),2)
            self.assertEqual(self.invoke("claim","--step","01","--agent","ChatGPT","--expect-revision",rev),0,self.error)
        self.assertEqual(self.run_obj().st("01-research")["agent"],"ChatGPT")

    def test_assignment_rejects_wrong_signature_capability_scope_owner_quote_replay(self):
        self.init();head=self.commit()
        initial=self.run_obj().state
        want=self.intent(head)
        for change in ({"account_id":"synthetic-other"},{"aud":"pidailey-assignment-selection-v1"},
                       {"agent_id":"Claude"},{"assignment_id":"03-script"},{"source_head":"f"*40},
                       {"source_revision":99},{"input_digest":"f"*64},{"capability_verified":False},
                       {"capability_digest":"invalid"},{"selection_revision":True},{"iat":600,"exp":900},
                       {"iat":1000,"exp":1400},{"unexpected":"value"}):
            with self.subTest(change=change):
                self.sign(want,**change)
                self.assertEqual(self.assign(head),2,self.error)
                self.assertEqual(self.run_obj().state,initial)
        token=self.sign(want)
        self.receipt.write_text(token[:-1]+("A" if token[-1]!="A" else "B"))
        self.assertEqual(self.assign(head),2)
        token=self.sign(want)
        self.assertEqual(self.assign(head,quote="Different owner quote"),2)
        self.assertEqual(self.assign(head,env={"ORCHESTRATION_AUTH_SECRET":""}),2)
        self.assertEqual(self.assign(head),0,self.error)
        self.assertEqual(self.assign(head,rev=1),2)
        r=self.run_obj()
        with patch("scripts.assignment_policy.time.time",return_value=1300):
            self.assertIn("fresh verified agent capability required",r.blockers(r.steps["01-research"]))
            self.assertEqual(self.invoke("claim","--step","01","--agent","ChatGPT","--expect-revision",str(r.state["revision"])),2)

    def test_v5_canonical_assignment_then_account_signed_planning_handoff(self):
        self.init();head=self.commit()
        self.sign(self.intent(head))
        self.assertEqual(self.assign(head),0,self.error)
        self.git("add",".");self.git("commit","-m","synthetic owner-assigned layer")
        r=self.run_obj();r.head=self.git("rev-parse","HEAD").decode().strip()
        r.tree={line.split("\t",1)[1]:line.split()[2] for line in self.git("ls-tree","-r","HEAD").decode().splitlines()}
        def first(payload): return next(s for s in payload["steps"] if s["step_id"]=="01-research")
        before=(r.dir/"state.json").read_bytes()
        with patch("scripts.assignment_policy.time.time",return_value=1000):
            preview=snapshot_from_run(r,expected_head=r.head,expected_revision=r.state["revision"])
            row=first(preview)
            self.assertIsNone(row["agent"])
            self.assertEqual(row["canonical_agent"],"ChatGPT")
            self.assertFalse(row["ready"])
            claim={"aud":"pidailey-assignment-selection-v1","account_id":ACCOUNT,"run_id":r.name,
                   "assignment_id":"01-research","agent_id":"ChatGPT","selection_revision":1,
                   "source_head":r.head,"source_revision":r.state["revision"],"input_digest":row["input_digest"],
                   "iat":1000,"exp":1100}
            encoded=base64.urlsafe_b64encode(json.dumps(claim,separators=(",",":")).encode()).rstrip(b"=")
            sig=base64.urlsafe_b64encode(hmac.digest(bytes.fromhex(SECRET),encoded,"sha256")).rstrip(b"=")
            token=(encoded+b"."+sig).decode()
            result=snapshot_from_run(r,selection_receipts=[token],
                                     selection_verifier=TrustedSelectionVerifier(account_id=ACCOUNT,secret=SECRET))
            selected=first(result)
            self.assertEqual(selected["agent"],"ChatGPT")
            self.assertTrue(selected["selection_authorized"])
            self.assertTrue(selected["ready"])
            self.assertEqual({a["availability"] for a in result["agents"]},{"unknown"})
            self.assertTrue(all(s["agent"] is None for s in result["steps"] if s["step_id"]!="01-research"))
        self.assertEqual(before,(r.dir/"state.json").read_bytes())

    def test_modified_source_checkout_cannot_issue_current_assignment_intent(self):
        self.init();head=self.commit()
        self.sign(self.intent(head))
        (self.root/"AGENTS.md").write_text("Unreviewed synthetic policy modification")
        self.assertEqual(self.assign(head),2)
        self.assertIn("source inputs changed",self.error)

    def test_v4_legacy_graph_and_agent_assignment_unchanged(self):
        config=wf.jload(self.root/"workflow.json");config["version"]=4;wf.jdump(self.root/"workflow.json",config)
        self.assertEqual(self.invoke("init","--format","clip","--agent","Muse"),0,self.error)
        r=self.run_obj()
        self.assertFalse(r.manual())
        self.assertNotIn("manual_assignments",r.state)
        self.assertEqual(r.steps["01-research"]["agent"],"Muse/Subhajit")
        self.assertEqual(self.invoke("claim","--step","01","--agent","Muse"),0,self.error)


if __name__=="__main__":
    unittest.main()
