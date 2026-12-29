"""Current native fixed-role signed assignment tests; no live providers."""
import base64
import contextlib
import hmac
import io
import json
import os
import unittest
from unittest.mock import patch
from types import SimpleNamespace

from scripts import workflow as wf
from pidailey import operations
import test_intake as fixture

QUOTE="Synthetic owner explicitly chooses ChatGPT for this stage."
SECRET="ab"*32
ACCOUNT="synthetic-account-id"
SID="01-reference"

class ManualAssignmentTests(unittest.TestCase):
    setUp=fixture.IntakeTests.setUp
    git=fixture.IntakeTests.git
    commit=fixture.IntakeTests.commit
    cmd=fixture.IntakeTests.cmd
    run_obj=fixture.IntakeTests.run_obj

    def init(self,fmt="short",*flags):
        if not flags:flags=("--topic",fixture.TOPIC,"--direction","default")
        self.assertEqual(self.cmd("init","--format",fmt,"--owner-authorized","--quote",QUOTE,*flags),0,self.error)
        return self.run_obj()

    def intent(self,head,agent="ChatGPT",quote=QUOTE,mode="capability"):
        rev=self.run_obj().state["revision"]
        self.assertEqual(self.cmd("assignment-intent","--step",SID,"--agent",agent,"--expect-head",head,
            "--expect-revision",str(rev),"--owner-authorized","--quote",quote,"--mode",mode),0,self.error)
        return json.loads(self.output)

    def sign(self,intent,manual=False,**changes):
        claim={**intent,"aud":wf.manual_policy.MANUAL_AUDIENCE if manual else wf.manual_policy.AUDIENCE,"account_id":ACCOUNT,
               "selection_revision":1,"iat":1000,"exp":1200}
        if not manual:claim.update(capability_verified=True,capability_digest="c"*64)
        claim.update(changes)
        payload=base64.urlsafe_b64encode(json.dumps(claim,separators=(",",":")).encode()).rstrip(b"=")
        sig=base64.urlsafe_b64encode(hmac.digest(bytes.fromhex("cd"*32 if manual else SECRET),payload,"sha256")).rstrip(b"=")
        self.receipt.write_bytes(payload+b"."+sig)
        return self.receipt.read_text()

    def assign_receipt(self,head,*,agent="ChatGPT",quote=QUOTE,rev=None,mode="capability",env=None,stamp=1000):
        args=["--step",SID,"--agent",agent,"--expect-head",head,"--expect-revision",str(self.run_obj().state["revision"] if rev is None else rev),
              "--owner-authorized","--quote",quote,"--receipt-file",str(self.receipt),"--mode",mode]
        with patch.dict(os.environ,{"ORCHESTRATION_AUTH_SECRET":SECRET,"ORCHESTRATION_ACCOUNT_ID":ACCOUNT,"MANUAL_HANDOFF_AUTH_SECRET":"cd"*32,**(env or {})}),patch("scripts.assignment_policy.time.time",return_value=stamp):
            return self.cmd("assign",*args)

    def test_owner_init_does_not_autoassign_or_allow_claim_by_default(self):
        with contextlib.redirect_stderr(io.StringIO()),self.assertRaises(SystemExit):
            self.cmd("init","--format","short","--agent","ChatGPT")
        r=self.init()
        self.assertEqual(r.state["version"],7);self.assertEqual(r.state["started_by"],"Owner")
        self.assertEqual(set(r.state["manual_assignments"]),set(r.steps))
        self.assertTrue(all(v is None for v in r.state["manual_assignments"].values()))
        self.assertTrue(all(s["agent"] is None for s in r.steps.values()))
        self.assertEqual(r.available(),[])
        self.assertEqual(self.cmd("claim","--step",SID,"--agent","ChatGPT","--expect-revision","1"),2)
        self.assertEqual(self.cmd("context","--step",SID,"--files-only"),2)
        self.assertEqual(self.cmd("artifact","add","--agent","Gemini","--id","x","--type","narration","--file","n.wav","--location","https://example.invalid/private","--expect-revision","1"),2)

    def test_native_validation_reads_current_run_once(self):
        self.init();original=wf.Run.load;reads=[]
        def counted(run):reads.append(run.name);return original(run)
        with patch.object(wf.Run,"load",counted):wf.validate(self.root)
        self.assertEqual(reads,["fixture"])

    def test_fixed_role_capability_then_exact_claim_no_leak(self):
        self.init();head=self.commit();r=self.run_obj()
        self.assertEqual(self.cmd("assignment-intent","--step",SID,"--agent","Gemini","--expect-head",head,"--expect-revision","1","--owner-authorized","--quote",QUOTE),2)
        token=self.sign(self.intent(head))
        self.assertEqual(self.assign_receipt(head),0,self.error)
        r=self.run_obj();self.assertEqual(r.steps[SID]["agent"],"ChatGPT")
        self.assertTrue(all(v is None for sid,v in r.state["manual_assignments"].items() if sid!=SID))
        for marker in (token,SECRET,ACCOUNT):self.assertNotIn(marker,json.dumps(r.state))
        rev=str(r.state["revision"])
        with patch("scripts.assignment_policy.time.time",return_value=1000):
            self.assertEqual([s["id"] for s in r.available()],[SID])
            self.assertEqual(self.cmd("claim","--step",SID,"--agent","Gemini","--expect-revision",rev),2)
            self.assertEqual(self.cmd("claim","--step",SID,"--agent","ChatGPT","--expect-revision",rev),0,self.error)

    def test_assignment_rejects_wrong_signature_capability_scope_owner_quote_replay(self):
        self.init();head=self.commit();initial=self.run_obj().state;want=self.intent(head)
        for change in ({"account_id":"synthetic-other"},{"aud":"pidailey-assignment-selection-v1"},{"agent_id":"Claude"},{"assignment_id":"03-production"},
                       {"source_head":"f"*40},{"source_revision":99},{"input_digest":"f"*64},{"capability_verified":False},{"capability_digest":"invalid"},
                       {"selection_revision":True},{"iat":600,"exp":900},{"iat":1000,"exp":1400},{"unexpected":"value"}):
            with self.subTest(change=change):
                self.sign(want,**change);self.assertEqual(self.assign_receipt(head),2,self.error);self.assertEqual(self.run_obj().state,initial)
        token=self.sign(want);self.receipt.write_text(token[:-1]+("A" if token[-1]!="A" else "B"))
        self.assertEqual(self.assign_receipt(head),2)
        self.sign(want);self.assertEqual(self.assign_receipt(head,quote="Different owner quote"),2)
        self.assertEqual(self.assign_receipt(head,env={"ORCHESTRATION_AUTH_SECRET":""}),2)
        self.assertEqual(self.assign_receipt(head),0,self.error)
        self.assertEqual(self.assign_receipt(head,rev=1),2)
        r=self.run_obj()
        with patch("scripts.assignment_policy.time.time",return_value=1300):
            self.assertIn("fresh verified agent capability required",r.blockers(r.steps[SID]))
            self.assertEqual(self.cmd("claim","--step",SID,"--agent","ChatGPT","--expect-revision",str(r.state["revision"])),2)

    def test_manual_external_distinct_secret_flexible_role_durable_no_provider_autorun(self):
        self.init();head=self.commit()
        quote=wf.manual_policy.manual_confirmation(SID,"ChatGPT",1)
        want=self.intent(head,quote=quote,mode="manual_external")
        self.sign(want)
        self.assertEqual(self.assign_receipt(head,quote=quote,mode="manual_external"),2)
        token=self.sign(want,manual=True)
        self.assertEqual(self.assign_receipt(head,quote=quote,mode="manual_external",env={"MANUAL_HANDOFF_AUTH_SECRET":""}),2)
        self.assertEqual(self.assign_receipt(head,quote=quote,mode="manual_external",stamp=1300),2)
        self.assertEqual(self.assign_receipt(head,quote=quote,mode="manual_external"),0,self.error)
        r=self.run_obj();record=r.state["manual_assignments"][SID]
        self.assertTrue(wf.manual_policy.external(record))
        self.assertNotIn(token,json.dumps(r.state))
        with patch("scripts.assignment_policy.time.time",return_value=1300):
            self.assertTrue(wf.manual_policy.assignment_current(record));self.assertFalse(wf.manual_policy.capability_current(record))
            self.assertEqual([s["id"] for s in r.available()],[SID])
        class Session:
            @contextlib.contextmanager
            def snapshot(self,name):yield r
        with patch("pidailey.operations.discover",side_effect=AssertionError("unexpected provider probe")),patch("pidailey.operations.adapter",side_effect=AssertionError("unexpected provider call")):
            self.assertEqual(operations.dispatch(Session(),SimpleNamespace(channel="synthetic"),{"channel":"synthetic"},r.name,True),[])
        head=self.commit();rev=r.state["revision"]
        alternate=wf.manual_policy.manual_confirmation(SID,"Gemini",rev)
        want=self.intent(head,agent="Gemini",quote=alternate,mode="manual_external");self.sign(want,manual=True)
        self.assertEqual(self.assign_receipt(head,agent="Gemini",quote=alternate,mode="manual_external"),0,self.error)
        r=self.run_obj();self.assertEqual(r.steps[SID]["agent"],"Gemini")
        self.assertFalse(wf.manual_policy.capability_current(r.state["manual_assignments"][SID]))
        self.assertEqual(self.cmd("claim","--step",SID,"--agent","ChatGPT","--expect-revision",str(r.state["revision"])),2)
        head=self.commit();rev=r.state["revision"]
        unassign=wf.manual_policy.manual_confirmation(SID,None,rev)
        want=self.intent(head,agent="Unassigned",quote=unassign,mode="manual_external");self.sign(want,manual=True)
        self.assertEqual(self.assign_receipt(head,agent="Unassigned",quote=unassign,mode="manual_external"),0,self.error)
        current=self.run_obj()
        self.assertIsNone(current.steps[SID]["agent"]);self.assertIsNone(current.state["manual_assignments"][SID])
        self.assertEqual(len(current.state["assignment_log"]),3)

    def test_dirty_source_checkout_cannot_issue_current_assignment(self):
        self.init();head=self.commit();self.sign(self.intent(head))
        (self.root/"AGENTS.md").write_text("Synthetic unreviewed source change")
        self.assertEqual(self.assign_receipt(head),2,self.error)
        self.assertIsNone(self.run_obj().state["manual_assignments"][SID])

    def test_retired_catalog_and_schema_rejected_without_creation(self):
        p=self.root/"workflow.json";p.write_text('{"version":6,"steps":[]}')
        self.assertEqual(self.cmd("init","--format","short","--topic",fixture.TOPIC,"--direction","default","--owner-authorized","--quote",QUOTE),2)
        self.assertFalse((self.root/"runs/fixture").exists())

if __name__=="__main__":unittest.main()
