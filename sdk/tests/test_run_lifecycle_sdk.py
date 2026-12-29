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

def healthy(action="create", *, marker=None, pending=True, head=NEW_HEAD,
            revision=1, instance="d"*32):
    data = {"action":action,"pipeline":"video","run":"Run-1","source_head":head,
            "revision":revision,"publication":"committed" if action=="create" or action=="delete" else "unchanged",
            "execution_authorized":False,"drive_pending":pending,"creation_instance":instance}
    if pending:
        body={"action":"repair-drive","pipeline":"video","run":"Run-1",
              "creation_instance":instance,"expected_head":head,"expected_revision":revision,
              "confirmed":True,"public_safe":True,"quote":"Repair Drive video/Run-1"}
        if marker is not None:
            body.update(marker)
        data.update(drive_pending_reason="continuation_required",drive_continuation=body)
    return Response(data)


def current_pending(*, head=NEW_HEAD, instance="d"*32, revision=1, pending=True):
    return snapshot(row(revision=revision,creation_instance=instance,drive_pending=pending),head=head)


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

    def test_pending_repair_display_does_not_claim_another_commit(self):
        from types import SimpleNamespace
        from unittest.mock import patch, MagicMock
        from pidailey_workflow import lifecycle_cli
        from contextlib import redirect_stdout
        from io import StringIO

        client=MagicMock()
        client.repair_run_drive.return_value={"publication":"unchanged","drive_pending":True}
        opts=SimpleNamespace(pipeline="video",run="Run-1",creation_instance=None)
        out=StringIO()
        with patch.object(lifecycle_cli,"_review",return_value=({"source_head":HEAD},row(),"Repair Drive video/Run-1")), redirect_stdout(out):
            self.assertEqual(lifecycle_cli.execute(client,"run-repair-drive",opts,lambda _:None),1)
        self.assertIn("Storage repair remains pending; no new Git change was made.",out.getvalue())
        self.assertNotIn("Git change is committed",out.getvalue())
        client.repair_run_drive.assert_called_once_with("video","Run-1","Repair Drive video/Run-1",
            creation_instance="d"*32,expected_revision=7,expected_head=HEAD,confirmed=True)

    def create_reviewed(self, c):
        c._session = "S"*43
        return c.create_video_run("Run-1","video","Topic","Brief","Create video/Run-1",
            route="topic",expected_head=HEAD,confirmed=True,public_safe=True)

    def test_healthy_continuations_only_storage_same_scope_and_original_commit(self):
        c,o=self.client(Response(FULL),healthy(),
            Response(FULL),current_pending(),healthy("repair-drive"),
            Response(FULL),current_pending(),healthy("repair-drive",pending=False))
        r=self.create_reviewed(c)
        self.assertEqual((r["action"],r["publication"],r["source_head"],r["creation_instance"]),
                         ("create","committed",NEW_HEAD,"d"*32))
        self.assertFalse(r["drive_pending"])
        writes=[json.loads(req.data) for req,_ in o.calls if req.get_method()=="POST"]
        self.assertEqual([w["action"] for w in writes],["create","repair-drive","repair-drive"])
        self.assertEqual(writes[1],writes[2])
        self.assertEqual(writes[1],dict(action="repair-drive",pipeline="video",run="Run-1",
            creation_instance="d"*32,expected_head=NEW_HEAD,expected_revision=1,confirmed=True,
            public_safe=True,quote="Repair Drive video/Run-1"))
        self.assertTrue(all(req.get_header("Cookie")=="__Host-pidailey_workflow="+"S"*43 for req,_ in o.calls))

    def test_invalid_and_missing_marker_never_continue(self):
        for response in [
            committed("create",pending=True),
            healthy(marker={"quote":"Delete video/Run-1"}),
            healthy(marker={"expected_head":HEAD}),
            healthy(marker={"creation_instance":"e"*32}),
            healthy(marker={"confirmed":1}),
            healthy(marker={"extra":"unexpected"}),
        ]:
            with self.subTest(response=response):
                c,o=self.client(Response(FULL),response)
                self.assertTrue(self.create_reviewed(c)["drive_pending"])
                self.assertEqual(len(o.calls),2)

    def test_bounded_four_storage_followups(self):
        responses=[Response(FULL),healthy()]
        for _ in range(4):
            responses.extend([Response(FULL),current_pending(),healthy("repair-drive")])
        c,o=self.client(*responses);r=self.create_reviewed(c)
        self.assertTrue(r["drive_pending"])
        self.assertEqual(r["drive_pending_reason"],"continuation_required")
        self.assertEqual([json.loads(q.data)["action"] for q,_ in o.calls if q.get_method()=="POST"],
                         ["create"]+["repair-drive"]*4)

    def test_state_actor_and_ambiguous_failure_never_retry(self):
        from test_client import failure
        variants=[
            ([Response(FULL),current_pending(head=HEAD)],False),
            ([Response(FULL),current_pending(instance="e"*32)],False),
            ([Response(FULL),current_pending(pending=False)],False),
            ([Response(dict(FULL,email="other@example.invalid"))],False),
            ([Response(FULL),current_pending(),failure(503)],True),
            ([Response(FULL),current_pending(),healthy("repair-drive",marker={"expected_revision":2})],True),
        ]
        for extra,wrote in variants:
            with self.subTest(extra=extra):
                c,o=self.client(Response(FULL),healthy(),*extra)
                r=self.create_reviewed(c)
                self.assertEqual(r["publication"],"committed")
                self.assertTrue(r["drive_pending"])
                self.assertEqual(len([q for q,_ in o.calls if q.get_method()=="POST"]),2 if wrote else 1)
                self.assertNotIn("drive_pending_reason",r)

    def test_auth_loss_keeps_verified_result_without_followup(self):
        from pidailey_workflow import AuthenticationError
        from test_client import failure
        c,o=self.client(Response(FULL),healthy(),failure(401))
        with self.assertRaises(AuthenticationError) as raised:
            self.create_reviewed(c)
        self.assertEqual(raised.exception.lifecycle_result["publication"],"committed")
        self.assertTrue(raised.exception.lifecycle_result["drive_pending"])
        self.assertIsNone(c._session)
        self.assertEqual(len([q for q,_ in o.calls if q.get_method()=="POST"]),1)

    def test_manual_repair_continues_but_deleted_and_delete_never_do(self):
        c,o=self.client(Response(FULL),current_pending(),Response(FULL),healthy("repair-drive"),
                         Response(FULL),current_pending(),healthy("repair-drive",pending=False))
        c._session="S"*43
        r=c.repair_run_drive("video","Run-1","Repair Drive video/Run-1",
            expected_head=NEW_HEAD,expected_revision=1,creation_instance="d"*32,confirmed=True)
        self.assertEqual(r["publication"],"unchanged")
        self.assertFalse(r["drive_pending"])
        self.assertEqual(len([q for q,_ in o.calls if q.get_method()=="POST"]),2)

        c,o=self.client(Response(FULL),snapshot(row()),Response(FULL),healthy("delete",revision=7))
        c._session="S"*43
        r=c.delete_run("video","Run-1","Delete video/Run-1",expected_head=HEAD,
            expected_revision=7,confirmed=True)
        self.assertTrue(r["drive_pending"])
        self.assertEqual(len([q for q,_ in o.calls if q.get_method()=="POST"]),1)

        c,o=self.client(Response(FULL),snapshot(head=NEW_HEAD),Response(FULL),healthy("repair-drive",revision=0))
        c._session="S"*43
        r=c.repair_run_drive("video","Run-1","Repair Drive video/Run-1",expected_head=NEW_HEAD,
            expected_revision=0,creation_instance="d"*32,confirmed=True)
        self.assertTrue(r["drive_pending"])
        self.assertEqual(len([q for q,_ in o.calls if q.get_method()=="POST"]),1)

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

    def test_native_reference_url_parity_rejects_before_contact(self):
        invalid = (
            "https://www.youtube.com/@channel", "https://www.youtube.com/",
            "https://www.youtube.com/watch?v=short", "https://youtu.be/abcdefghijkl",
            "https://youtu.be/abcdefghijk/other", "https://www.youtube.com:444/watch?v=abcdefghijk",
            "https://www.youtube.com:notaport/watch?v=abcdefghijk",
            "https://login@www.youtube.com/watch?v=abcdefghijk",
            "https://www.youtube.com/watch?v=&v=abcdefghijk", "https://not-youtube.example/watch?v=abcdefghijk",
        )
        for reference in invalid:
            with self.subTest(reference=reference):
                c,o=self.client()
                with self.assertRaises(ValueError):
                    c.create_video_run("Run-1", "video", "Topic", "Brief", "Create video/Run-1",
                        route="reference", reference=reference, expected_head=HEAD,
                        confirmed=True, public_safe=True)
                self.assertFalse(o.calls)

    def test_native_reference_url_parity_accepts_current_video_shapes(self):
        valid = (
            "https://www.youtube.com/watch?v=abcdefghijk&feature=share",
            "https://m.youtube.com/shorts/abcdefghijk", "https://youtube.com/live/abcdefghijk",
            "https://youtu.be/abcdefghijk/", "https://www.youtube.com:443/watch?v=abcdefghijk",
        )
        for reference in valid:
            with self.subTest(reference=reference):
                c,o=self.client(Response(FULL), committed("create"))
                result=c.create_video_run("Run-1", "video", "Topic", "Brief", "Create video/Run-1",
                    route="reference", reference=reference, expected_head=HEAD,
                    confirmed=True, public_safe=True)
                self.assertEqual(result["publication"], "committed")
                self.assertEqual(json.loads(o.calls[-1][0].data)["reference"], reference)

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
