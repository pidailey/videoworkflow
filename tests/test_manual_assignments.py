"""Synthetic canonical tests; no live account, provider or remote calls."""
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
        for name in ("workflow.json","AGENTS.md","scripts/workflow.py","scripts/assignment_policy.py","scripts/style_manifest.py","scripts/canonical_repo.py"):
            dst=self.root/name;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,dst)
        config=wf.jload(self.root/"workflow.json");config.pop("short_cycle",None)
        wf.jdump(self.root/"workflow.json",config)  # historical v6 fixture only
        self.receipt=self.parent/"private-receipt.txt"

    def invoke(self,command,*args):
        with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()) as err:
            result=wf.main(["--root",str(self.root),command,"--run","fixture",*args])
        self.output=out.getvalue();self.error=err.getvalue()
        return result

    def init(self,fmt="clip",*flags):
        if not flags: flags=("--topic","Synthetic topic",)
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

    def intent(self,head,step="01-reference",agent="ChatGPT",quote=QUOTE):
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
        args=["--step","01-reference","--agent",agent,"--expect-head",head,
              "--expect-revision",str(self.run_obj().state["revision"] if rev is None else rev),
              "--owner-authorized","--quote",quote,"--receipt-file",str(self.receipt)]
        with patch.dict(os.environ,{"ORCHESTRATION_AUTH_SECRET":SECRET,"ORCHESTRATION_ACCOUNT_ID":ACCOUNT,**(env or {})}),patch("scripts.assignment_policy.time.time",return_value=1000):
            return self.invoke("assign",*args)

    def test_owner_init_does_not_autoassign_any_layer(self):
        self.assertEqual(self.invoke("init","--format","clip","--agent","Muse"),2)
        self.assertEqual(self.invoke("init","--format","clip","--owner-authorized","--quote","owner","--agent","Muse"),2)
        r=self.init()
        self.assertEqual(r.state["version"],wf.SCHEMA)
        self.assertEqual(r.state["started_by"],"Owner")
        self.assertEqual(set(r.state["manual_assignments"]),set(r.steps))
        self.assertTrue(all(v is None for v in r.state["manual_assignments"].values()))
        self.assertTrue(all(s["agent"] is None for s in r.steps.values()))
        self.assertEqual(r.available(),[])

    def test_native_validation_reads_each_run_once(self):
        self.init()
        original=wf.Run.load
        reads=[]
        def counted(run):
            reads.append(run.name)
            return original(run)
        with patch.object(wf.Run,"load",counted):
            wf.validate(self.root)
        self.assertEqual(reads,["fixture"])

    def test_reference_intake_order_preserved_without_default_agent(self):
        r=self.init("video","--reference","https://youtu.be/abcdefghijk")
        self.assertEqual(r.steps["01-reference"]["deps"],[])
        self.assertIn("01-reference",r.steps["02-research"]["deps"])
        self.assertIsNone(r.steps["01-reference"]["agent"])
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
        self.assertEqual(r.steps["01-reference"]["agent"],"ChatGPT")
        self.assertTrue(all(v is None for sid,v in r.state["manual_assignments"].items() if sid!="01-reference"))
        state=json.dumps(r.state)
        for marker in (token,SECRET,ACCOUNT): self.assertNotIn(marker,state)
        rev=str(r.state["revision"])
        with patch("scripts.assignment_policy.time.time",return_value=1000):
            self.assertEqual([s["id"] for s in r.available()],["01-reference"])
            self.assertEqual(self.invoke("claim","--step","01","--agent","Muse","--expect-revision",rev),2)
            self.assertEqual(self.invoke("claim","--step","01","--agent","ChatGPT","--expect-revision",rev),0,self.error)
        self.assertEqual(self.run_obj().st("01-reference")["agent"],"ChatGPT")

    def test_assignment_rejects_wrong_signature_capability_scope_owner_quote_replay(self):
        self.init();head=self.commit()
        initial=self.run_obj().state
        want=self.intent(head)
        for change in ({"account_id":"synthetic-other"},{"aud":"pidailey-assignment-selection-v1"},
                       {"agent_id":"Claude"},{"assignment_id":"04-script"},{"source_head":"f"*40},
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
            self.assertIn("fresh verified agent capability required",r.blockers(r.steps["01-reference"]))
            self.assertEqual(self.invoke("claim","--step","01","--agent","ChatGPT","--expect-revision",str(r.state["revision"])),2)

    def test_canonical_assignment_then_account_signed_planning_handoff(self):
        self.init();head=self.commit()
        self.sign(self.intent(head))
        self.assertEqual(self.assign(head),0,self.error)
        self.git("add",".");self.git("commit","-m","synthetic owner-assigned layer")
        r=self.run_obj();r.head=self.git("rev-parse","HEAD").decode().strip()
        r.tree={line.split("\t",1)[1]:line.split()[2] for line in self.git("ls-tree","-r","HEAD").decode().splitlines()}
        def first(payload): return next(s for s in payload["steps"] if s["step_id"]=="01-reference")
        before=(r.dir/"state.json").read_bytes()
        with patch("scripts.assignment_policy.time.time",return_value=1000):
            preview=snapshot_from_run(r,expected_head=r.head,expected_revision=r.state["revision"])
            row=first(preview)
            self.assertIsNone(row["agent"])
            self.assertEqual(row["canonical_agent"],"ChatGPT")
            self.assertFalse(row["ready"])
            claim={"aud":"pidailey-assignment-selection-v1","account_id":ACCOUNT,"run_id":r.name,
                   "assignment_id":"01-reference","agent_id":"ChatGPT","selection_revision":1,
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
            self.assertTrue(all(s["agent"] is None for s in result["steps"] if s["step_id"]!="01-reference"))
        self.assertEqual(before,(r.dir/"state.json").read_bytes())

    def manual_intent(self,head,agent="Gemini",step="01-reference"):
        revision=self.run_obj().state["revision"]
        quote=wf.manual_policy.manual_confirmation(step,None if agent=="Unassigned" else agent,revision)
        self.assertEqual(self.invoke("assignment-intent","--mode","manual_external","--step",step,"--agent",agent,
            "--expect-head",head,"--expect-revision",str(revision),"--owner-authorized","--quote",quote),0,self.error)
        return json.loads(self.output),quote

    def sign_manual(self,intent,**changes):
        claim={**intent,"aud":wf.manual_policy.MANUAL_AUDIENCE,"account_id":ACCOUNT,
               "selection_revision":1,"iat":1000,"exp":1200}
        claim.update(changes)
        encoded=base64.urlsafe_b64encode(json.dumps(claim,separators=(",",":")).encode()).rstrip(b"=")
        sig=base64.urlsafe_b64encode(hmac.digest(bytes.fromhex("cd"*32),encoded,"sha256")).rstrip(b"=")
        self.receipt.write_bytes(encoded+b"."+sig)
        return self.receipt.read_text()

    def assign_manual(self,head,agent,quote,*,step="01-reference",env=None,stamp=1000):
        with patch.dict(os.environ,{"MANUAL_HANDOFF_AUTH_SECRET":"cd"*32,"ORCHESTRATION_AUTH_SECRET":SECRET,
                                    "ORCHESTRATION_ACCOUNT_ID":ACCOUNT,**(env or {})}),patch("scripts.assignment_policy.time.time",return_value=stamp):
            return self.invoke("assign","--mode","manual_external","--step",step,"--agent",agent,
                "--expect-head",head,"--expect-revision",str(self.run_obj().state["revision"]),
                "--owner-authorized","--quote",quote,"--receipt-file",str(self.receipt))

    def commit_again(self):
        self.git("add",".");self.git("commit","-m","synthetic current handoff")
        return self.git("rev-parse","HEAD").decode().strip()

    def test_manual_external_is_durable_distinct_and_never_automatically_dispatched(self):
        self.init();head=self.commit()
        intent,quote=self.manual_intent(head)
        token=self.sign_manual(intent)
        # A valid manual receipt cannot be used as a capability receipt.
        self.assertEqual(self.assign(head,agent="Gemini",quote=quote),2)
        self.assertEqual(self.assign_manual(head,"Gemini",quote),0,self.error)
        r=self.run_obj()
        a=r.state["manual_assignments"]["01-reference"]
        self.assertEqual(a["mode"],"manual_external")
        self.assertNotIn("capability_digest",a)
        self.assertEqual(r.st("01-reference")["state"],"pending")
        self.assertEqual(r.state["assignment_log"][-1]["policy"],"manual-external-v5")
        for marker in (token,"cd"*32,ACCOUNT):
            self.assertNotIn(marker,json.dumps(r.state))
        head=self.commit_again()
        r=self.run_obj();r.head=head
        r.tree={line.split("\t",1)[1]:line.split()[2] for line in self.git("ls-tree","-r","HEAD").decode().splitlines()}
        class Session:
            @contextlib.contextmanager
            def snapshot(self,name): yield r
        with patch("scripts.assignment_policy.time.time",return_value=999999),patch("pidailey.operations.discover",side_effect=AssertionError("unexpected provider probe")),patch("pidailey.operations.adapter",side_effect=AssertionError("unexpected provider call")):
            self.assertTrue(wf.manual_policy.assignment_current(a))
            self.assertFalse(wf.manual_policy.capability_current(a))
            self.assertEqual([s["id"] for s in r.available()],["01-reference"])
            self.assertEqual(operations.dispatch(Session(),SimpleNamespace(channel="synthetic"),{"channel":"synthetic"},r.name,True),[])
            preview=snapshot_from_run(r)
            row=next(s for s in preview["steps"] if s["step_id"]=="01-reference")
            self.assertEqual(row["canonical_agent"],"Gemini")
            self.assertTrue(row["evidence_verified"])
            self.assertFalse(row["ready"])
            self.assertEqual(row["blocked_reason"],"manual_external_handoff")
            selection={"aud":"pidailey-assignment-selection-v1","account_id":ACCOUNT,"run_id":r.name,
                       "assignment_id":"01-reference","agent_id":"Gemini","selection_revision":1,
                       "source_head":head,"source_revision":r.state["revision"],"input_digest":row["input_digest"],
                       "iat":999999,"exp":1000100}
            enc=base64.urlsafe_b64encode(json.dumps(selection,separators=(",",":")).encode()).rstrip(b"=")
            sig=base64.urlsafe_b64encode(hmac.digest(bytes.fromhex(SECRET),enc,"sha256")).rstrip(b"=")
            bridged=snapshot_from_run(r,selection_receipts=[(enc+b"."+sig).decode()],
                    selection_verifier=TrustedSelectionVerifier(account_id=ACCOUNT,secret=SECRET))
            selected=next(s for s in bridged["steps"] if s["step_id"]=="01-reference")
            self.assertFalse(selected["selection_authorized"])
            self.assertIsNone(selected["agent"])
            self.assertFalse(selected["ready"])
            rev=str(r.state["revision"])
            self.assertEqual(self.invoke("claim","--step","01","--agent","ChatGPT","--expect-revision",rev),2)
            self.assertEqual(self.invoke("claim","--step","01","--agent","Gemini","--expect-revision","1"),2)
            self.assertEqual(self.invoke("claim","--step","01","--agent","Gemini","--expect-revision",rev),0,self.error)
        self.assertEqual(self.run_obj().st("01-reference")["state"],"claimed")
        self.commit_again()
        # No silent active-claim override or clear, even though receipt is only a selection.
        r=self.run_obj();head=self.git("rev-parse","HEAD").decode().strip()
        quote=wf.manual_policy.manual_confirmation("01-reference",None,r.state["revision"])
        self.assertEqual(self.invoke("assignment-intent","--mode","manual_external","--step","01","--agent","Unassigned",
            "--expect-head",head,"--expect-revision",str(r.state["revision"]),"--owner-authorized","--quote",quote),2)
        self.assertEqual(self.invoke("release","--step","01","--expect-revision",str(r.state["revision"])),2)
        self.assertEqual(self.invoke("release","--step","01","--expect-revision",str(r.state["revision"]),"--owner-authorized","--force"),0,self.error)
        head=self.commit_again()
        intent,quote=self.manual_intent(head,"Unassigned");self.sign_manual(intent)
        self.assertEqual(self.assign_manual(head,"Unassigned",quote),0,self.error)
        cleared=self.run_obj()
        self.assertIsNone(cleared.state["manual_assignments"]["01-reference"])
        self.assertIsNone(cleared.state["assignment_log"][-1]["to"])
        self.assertEqual(cleared.st("01-reference")["state"],"pending")
        self.assertEqual(cleared.available(),[])

    def test_manual_external_receipt_scope_expiry_and_configured_roster(self):
        self.init();head=self.commit()
        before=self.run_obj().state
        intent,quote=self.manual_intent(head,"Gemini")
        for change in ({"aud":wf.manual_policy.AUDIENCE},{"account_id":"other"},{"agent_id":"Claude"},
                       {"assignment_id":"04-script"},{"source_head":"e"*40},{"source_revision":2},
                       {"input_digest":"e"*64},{"owner_quote_sha256":"e"*64},{"selection_revision":True},
                       {"iat":600,"exp":900},{"iat":1000,"exp":1400},{"capability_verified":True},{"capability_digest":"e"*64}):
            with self.subTest(change=change):
                self.sign_manual(intent,**change)
                self.assertEqual(self.assign_manual(head,"Gemini",quote),2)
                self.assertEqual(self.run_obj().state,before)
        self.sign_manual(intent)
        self.assertEqual(self.assign_manual(head,"Gemini",quote,env={"MANUAL_HANDOFF_AUTH_SECRET":SECRET}),2)
        self.assertEqual(self.assign_manual(head,"Gemini","Different quote"),2)
        self.assertEqual(self.assign_manual(head,"Gemini",quote,stamp=1201),2)
        # Every configured candidate is selectable and can be explicitly changed
        # while pending, with fresh independent review/receipt for each mutation.
        for agent in ("Gemini","Claude","ChatGPT","Muse","Unassigned"):
            intent,quote=self.manual_intent(head,agent)
            self.sign_manual(intent)
            self.assertEqual(self.assign_manual(head,agent,quote),0,self.error)
            self.assertEqual(self.run_obj().steps["01-reference"]["agent"],None if agent=="Unassigned" else agent)
            self.assertEqual(self.run_obj().st("01-reference")["state"],"pending")
            head=self.commit_again()

    def prepare_completed_intake(self):
        self.init();head=self.commit()
        intent,quote=self.manual_intent(head,"ChatGPT","01-reference");self.sign_manual(intent)
        self.assertEqual(self.assign_manual(head,"ChatGPT",quote,step="01-reference"),0,self.error)
        rev=str(self.run_obj().state["revision"])
        self.assertEqual(self.invoke("claim","--step","01-reference","--agent","ChatGPT","--expect-revision",rev),0,self.error)
        report=self.parent/"intake.md"
        report.write_text("# Synthetic topic\n## Handoff\n- Topic: Synthetic topic\n- Rights: no footage yet; verify authorization before reuse")
        rev=str(self.run_obj().state["revision"])
        self.assertEqual(self.invoke("complete","--step","01-reference","--agent","ChatGPT","--expect-revision",rev,"--report",str(report)),0,self.error)
        return self.commit_again()

    def test_handoff_uses_latest_canonical_reassignment_and_unassigned_frontier(self):
        head=self.prepare_completed_intake()
        for sid,agent in (("02-research","ChatGPT"),("04-script","Claude"),("04-script","Gemini")):
            intent,quote=self.manual_intent(head,agent,sid);self.sign_manual(intent)
            self.assertEqual(self.assign_manual(head,agent,quote,step=sid),0,self.error)
            head=self.commit_again()
        rev=str(self.run_obj().state["revision"])
        self.assertEqual(self.invoke("claim","--step","02","--agent","ChatGPT","--expect-revision",rev),0,self.error)
        report=self.parent/"research.md"
        report.write_text("Synthetic findings\n## Handoff\n- Decision: synthetic | Reason: fixture")
        rev=str(self.run_obj().state["revision"])
        self.assertEqual(self.invoke("complete","--step","02","--agent","ChatGPT","--expect-revision",rev,"--report",str(report)),0,self.error)
        self.assertIn("Owner picks the topic",self.output)
        self.assertIn("After approval: Please go to Gemini for Scriptwriter (run fixture, step 04-script).",self.output)
        self.assertNotIn("Please go to Claude",self.output)
        self.assertNotIn("Please go to Muse",self.output)
        rev=str(self.run_obj().state["revision"])
        self.assertEqual(self.invoke("approve","--gate","topic","--owner-authorized","--quote","Synthetic approved","--expect-revision",rev),0,self.error)
        self.assertEqual(self.output.strip(),"Please go to Gemini for Scriptwriter (run fixture, step 04-script).")
        head=self.commit_again()
        intent,quote=self.manual_intent(head,"Unassigned","04-script");self.sign_manual(intent)
        self.assertEqual(self.assign_manual(head,"Unassigned",quote,step="04-script"),0,self.error)
        rev=self.run_obj().state["revision"]
        self.assertEqual(self.invoke("handoff","--expect-revision",str(rev-1)),2)
        self.assertEqual(self.invoke("handoff","--expect-revision",str(rev)),0,self.error)
        self.assertEqual(self.output.strip(),"Owner assignment required for Scriptwriter (run fixture, step 04-script).")

    def test_live_completion_refetches_assignment_published_after_completion_commit(self):
        from pidailey.live import Git, Session
        head=self.prepare_completed_intake()
        for sid,agent in (("02-research","ChatGPT"),("04-script","Claude")):
            intent,quote=self.manual_intent(head,agent,sid);self.sign_manual(intent)
            self.assertEqual(self.assign_manual(head,agent,quote,step=sid),0,self.error)
            head=self.commit_again()
        rev=str(self.run_obj().state["revision"])
        self.assertEqual(self.invoke("claim","--step","02","--agent","ChatGPT","--expect-revision",rev),0,self.error)
        head=self.commit_again()
        remote=self.parent/"fixture.git"
        self.git("init","--bare",str(remote));self.git("remote","add","origin",str(remote))
        self.git("push","origin","main")
        source=Git(self.root);session=Session(source,self.parent/"cache")
        publish=source.publish
        reviewer=self.parent/"reviewer"

        def publish_and_reassign(expected,files,message):
            completed=publish(expected,files,message)
            subprocess.run(["git","clone","--branch","main",str(remote),str(reviewer)],check=True,
                           stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            def git(*args):
                return subprocess.check_output(["git",*args],cwd=reviewer,stderr=subprocess.PIPE)
            git("config","user.name","Synthetic Full Account");git("config","user.email","fixture@example.invalid")
            current=wf.Run(reviewer,"fixture").load()
            rev=current.state["revision"];sid="04-script";agent="Gemini"
            quote=wf.manual_policy.manual_confirmation(sid,agent,rev)
            intent={"run_id":"fixture","assignment_id":sid,"agent_id":agent,"source_head":completed,"source_revision":rev,
                    "input_digest":wf.manual_policy.intent(current,sid,agent,completed,quote,wf.manual_policy.MANUAL_EXTERNAL),
                    "owner_quote_sha256":wf.manual_policy.hash_text(quote)}
            self.sign_manual(intent)
            with patch.dict(os.environ,{"MANUAL_HANDOFF_AUTH_SECRET":"cd"*32,"ORCHESTRATION_ACCOUNT_ID":ACCOUNT}),patch("scripts.assignment_policy.time.time",return_value=1000),contextlib.redirect_stdout(io.StringIO()),contextlib.redirect_stderr(io.StringIO()) as err:
                self.assertEqual(wf.main(["--root",str(reviewer),"assign","--mode","manual_external","--run","fixture","--step",sid,"--agent",agent,
                        "--expect-head",completed,"--expect-revision",str(rev),"--owner-authorized","--quote",quote,"--receipt-file",str(self.receipt)]),0,err.getvalue())
            git("add","runs/fixture/state.json","runs/fixture/STATUS.md");git("commit","-m","Synthetic website reassign");git("push","origin","main")
            return completed

        report=self.parent/"research.md";report.write_text("Synthetic result\n## Handoff\n- Decision: test | Reason: fixture")
        with patch.object(source,"publish",side_effect=publish_and_reassign):
            result=session.transact("fixture","02","ChatGPT",self.run_obj().state["revision"],head,report=report)
        self.assertTrue(result["handoff_verified"])
        self.assertNotEqual(result["handoff_head"],result["commit"])
        self.assertEqual(result["handoff_head"],source.current())
        self.assertIn("Please go to Gemini for Scriptwriter",result["handoff"])
        self.assertNotIn("Please go to Claude",result["handoff"])

    def test_handoff_never_bypasses_intake_even_for_independent_step(self):
        p=self.root/"workflow.json";cfg=wf.jload(p)
        cfg["formats"]["clip"]["steps"]["04-script"].update(deps=[],gate=None,inputs=[])
        wf.jdump(p,cfg)
        self.init();head=self.commit()
        for sid,agent in (("01-reference","Claude"),("04-script","Gemini")):
            intent,quote=self.manual_intent(head,agent,sid);self.sign_manual(intent)
            self.assertEqual(self.assign_manual(head,agent,quote,step=sid),0,self.error)
            head=self.commit_again()
        self.assertEqual(self.invoke("next","--expect-revision",str(self.run_obj().state["revision"])),0,self.error)
        self.assertEqual(self.output.strip().splitlines(),[
            "Please go to Claude for Reference / Intake (run fixture, step 01-reference)."])

    def test_clip_packet_format_note_does_not_override_assignee(self):
        for name in ("roles/01-reference.md","skills/clip/SKILL.md"):
            dst=self.root/name;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,dst)
        self.init();head=self.commit()
        intent,quote=self.manual_intent(head,"ChatGPT");self.sign_manual(intent)
        self.assertEqual(self.assign_manual(head,"ChatGPT",quote),0,self.error)
        self.assertEqual(self.invoke("context","--step","01"),0,self.error)
        self.assertIn("01-reference (ChatGPT)",self.output)
        self.assertIn("Follow the canonical assignment for each step.",self.output)
        self.assertNotIn("Muse owns everything up to packaging.",self.output)

    def test_modified_source_checkout_cannot_issue_current_assignment_intent(self):
        self.init();head=self.commit()
        self.sign(self.intent(head))
        (self.root/"AGENTS.md").write_text("Unreviewed synthetic policy modification")
        self.assertEqual(self.assign(head),2)
        self.assertIn("source inputs changed",self.error)

    def test_unsupported_schema_rejected_before_run_creation(self):
        config=wf.jload(self.root/"workflow.json");config["version"]=4;wf.jdump(self.root/"workflow.json",config)
        self.assertEqual(self.invoke("init","--format","clip","--topic","Synthetic topic","--owner-authorized","--quote",QUOTE),2)
        self.assertFalse((self.root/"runs/fixture").exists())


if __name__=="__main__":
    unittest.main()
