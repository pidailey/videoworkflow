"""Exact-head human lifecycle, ownership and API isolation regression."""
import json
import unittest
from pidailey_workflow import AccessDeniedError, HTTPStatusError, ProtocolError, WorkflowClient
from pidailey_workflow.run_lifecycle import confirmation
from pidailey_workflow.pipeline_tools import IDS
from test_client import Response, MockOpener
from test_pipelines_sdk import FULL, READ_ONLY, HEAD, NEW_HEAD


def snapshot(*rows, available=True, head=HEAD):
    return Response({"available":available,"source_head":head,"runs":list(rows)})

def row(**kwargs):
    return {"pipeline":"video","run":"Run-1","revision":7,
            "creator":{"id":"c"*64,"label":"verified-owner","email":"private@example.invalid"},
            "can_delete":True,"creation_instance":"d"*32, **kwargs}

def committed(action, *, pending=False):
    return Response({"action":action,"pipeline":"video","run":"Run-1","source_head":NEW_HEAD,
                     "revision":7 if action=="delete" else 1,"publication":"committed",
                     "execution_authorized":False,"drive_pending":pending,"creation_instance":"d"*32})

class LifecycleTests(unittest.TestCase):
    def client(self,*responses):
        o=MockOpener(*responses)
        return WorkflowClient(_opener=o),o

    def test_all_workflows_have_scoped_create_delete(self):
        from pidailey_workflow import module_cli
        for pipeline in IDS | {"video"}:
            self.assertEqual(confirmation("create",pipeline,"new-run"),f"Create {pipeline}/new-run")
            self.assertEqual(confirmation("delete",pipeline,"new-run"),f"Delete {pipeline}/new-run")
            self.assertIn("create",module_cli.VIDEO if pipeline=="video" else module_cli.UNIVERSAL)
            self.assertIn("delete",module_cli.VIDEO if pipeline=="video" else module_cli.UNIVERSAL)

    def test_exact_creation_and_pending_drive(self):
        c,o=self.client(Response(FULL),committed("create",pending=True))
        r=c.create_video_run("Run-1","video","Topic","Brief","Create video/Run-1",route="topic",minutes=8,
                             expected_head=HEAD,confirmed=True,public_safe=True)
        self.assertTrue(r["drive_pending"])
        req=o.calls[-1][0]
        self.assertTrue(req.full_url.endswith("/api/run-lifecycle"))
        self.assertEqual(json.loads(req.data),dict(action="create",pipeline="video",run="Run-1",expected_head=HEAD,
            expected_revision=0,confirmed=True,public_safe=True,quote="Create video/Run-1",format="video",topic="Topic",brief="Brief",route="topic",minutes=8))
        self.assertEqual(len(o.calls),2)

    def test_delete_only_current_creator_exact_review(self):
        c,o=self.client(Response(FULL),snapshot(row()),Response(FULL),committed("delete"))
        result=c.delete_run("video","Run-1","Delete video/Run-1",expected_head=HEAD,expected_revision=7,confirmed=True)
        self.assertEqual(result["revision"],7)
        post=o.calls[-1][0]
        body=json.loads(post.data)
        self.assertEqual(body["quote"],"Delete video/Run-1")
        self.assertEqual(body["expected_head"],HEAD)
        self.assertNotIn("creator",body)
        self.assertNotIn("private",json.dumps(result))
        for state in (snapshot(row(can_delete=False)), snapshot(row(creator=None)),snapshot(row(creator={"kind":"portal","username":"someone"})),
                      snapshot(row(),available=False),snapshot(row(),head=NEW_HEAD),snapshot(row(revision=8))):
            c,o=self.client(Response(FULL),state)
            with self.assertRaises((AccessDeniedError,HTTPStatusError)):
                c.delete_run("video","Run-1","Delete video/Run-1",expected_head=HEAD,expected_revision=7,confirmed=True)
            self.assertEqual([r.get_method() for r,_ in o.calls],["GET","GET"])

    def test_readonly_denied_and_no_implicit_confirmation(self):
        c,o=self.client(Response(READ_ONLY))
        with self.assertRaises(AccessDeniedError):
            c.create_video_run("Run-1","short","Topic","Brief","Create video/Run-1",expected_head=HEAD,confirmed=True,public_safe=True)
        self.assertEqual(len(o.calls),1)
        c,o=self.client()
        for quote,confirmed in (("Delete video/Run-1",False),("CONFIRM",True),("Delete video/other",True)):
            with self.assertRaises(ValueError):
                c.delete_run("video","Run-1",quote,expected_head=HEAD,expected_revision=7,confirmed=confirmed)
        self.assertFalse(o.calls)

    def test_creator_projection_never_raw_id_or_contact(self):
        c,o=self.client(Response(FULL),snapshot(row()))
        r=c.run_lifecycle()
        self.assertEqual(r["runs"][0]["creator"],"verified-owner")
        self.assertNotIn("private@example.invalid",json.dumps(r))
        self.assertNotIn("c"*64,json.dumps(r))

    def test_repair_only_previous_instance_and_same_exact_head(self):
        for revision,rows in ((7,[row()]),(0,[])):
            repaired=Response({"action":"repair-drive","pipeline":"video","run":"Run-1","publication":"unchanged",
                               "execution_authorized":False,"source_head":HEAD,"revision":revision,
                               "drive_pending":False,"creation_instance":"d"*32})
            c,o=self.client(Response(FULL),snapshot(*rows),Response(FULL),repaired)
            result=c.repair_run_drive("video","Run-1","Repair Drive video/Run-1",expected_head=HEAD,
                                    expected_revision=revision,creation_instance="d"*32,confirmed=True)
            self.assertEqual(result["publication"],"unchanged")
            self.assertEqual(json.loads(o.calls[-1][0].data)["creation_instance"],"d"*32)
        c,o=self.client(Response(FULL),snapshot(row()))
        with self.assertRaises(HTTPStatusError):
            c.repair_run_drive("video","Run-1","Repair Drive video/Run-1",expected_head=HEAD,
                               expected_revision=0,creation_instance="d"*32,confirmed=True)
        self.assertTrue(all(r.get_method()=="GET" for r,_ in o.calls))

    def test_pending_receipt_projection_does_not_leak_to_unavailable_account(self):
        receipt={"pipeline":"video","run":"Run-1","creation_instance":"d"*32,"revision":0,"private":"never"}
        for available in (True,False):
            c,o=self.client(Response(FULL),Response({"available":available,"source_head":HEAD,"runs":[],"repairs":[receipt]}))
            result=c.run_lifecycle()["repairs"]
            self.assertEqual(bool(result),available)
            self.assertNotIn("private",json.dumps(result))

    def test_verified_fallback_label_and_claimed_owner_repair(self):
        actor=row(creator={"id":"c"*64,"label":"Drive creator cccccccc"},can_delete=False,
                  drive_pending=True)
        c,o=self.client(Response(FULL),snapshot(actor))
        r=c.run_lifecycle()["runs"][0]
        self.assertEqual(r["creator"],"Drive creator cccccccc")
        self.assertFalse(r["can_delete"])
        self.assertEqual(r["creation_instance"],"d"*32)
        self.assertTrue(r["drive_pending"])
        repaired=Response({"action":"repair-drive","pipeline":"video","run":"Run-1","publication":"unchanged",
                           "execution_authorized":False,"source_head":HEAD,"revision":7,
                           "drive_pending":False,"creation_instance":"d"*32})
        c,o=self.client(Response(FULL),snapshot(actor),Response(FULL),repaired)
        self.assertFalse(c.repair_run_drive("video","Run-1","Repair Drive video/Run-1",expected_head=HEAD,
                         expected_revision=7,creation_instance="d"*32,confirmed=True)["drive_pending"])
        c,o=self.client(Response(FULL),snapshot(row(creator={"id":"c"*64,"label":"Drive creator 00000000"})))
        self.assertFalse(c.run_lifecycle()["runs"][0]["can_delete"])
