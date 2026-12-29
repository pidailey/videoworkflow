"""Offline protected deletion contract and guided menu. No actual service calls."""
import json
import unittest
from unittest.mock import Mock, patch

from pidailey_workflow import (WorkflowClient, AccessDeniedError, AuthenticationError,
    HTTPStatusError, ProtocolError, RequestTimeoutError)
from pidailey_workflow import guided_cli
from test_client import MockOpener, Response, DEFAULT_ORIGIN, failure

FULL = {"status": "approved", "access": "full", "email": "fixture@example.invalid", "runs": []}
RO = dict(FULL, access="read_only")
HEAD = "a" * 40
REMOVED = "b" * 40
REVIEW = "c" * 64


def preview(pipeline="education", run="course"):
    return {"pipeline": pipeline, "run": run, "revision": 3, "source_head": HEAD,
            "source_review": REVIEW, "file_count": 4, "confirmation": f"DELETE {pipeline}/{run}",
            "eligible": True}


def removed(pipeline="education", run="course"):
    return {"pipeline": pipeline, "run": run, "revision": 3, "publication": "deleted",
            "source_head": REMOVED, "execution_authorized": False}


def make(*responses):
    opener = MockOpener(*responses)
    return WorkflowClient(_opener=opener), opener


class DeletionClientTests(unittest.TestCase):
    def test_exact_preview_and_one_confirmed_publication_for_both_domains(self):
        # A future native endpoint can be used only after a valid service
        # preview; these are synthetic replies, not evidence it is deployed.
        for pipeline, name in (("education", "course"), ("video", "Video_Run-1")):
            p = preview(pipeline, name)
            expected = removed(pipeline, name)
            client, opener = make(Response(FULL), Response(p), Response(FULL), Response(expected))
            client._session = "S" * 43
            review = client.pipeline_deletion_review(pipeline, name)
            result = client.delete_pipeline_run(pipeline, name, review, confirmation=p["confirmation"], confirmed=True)
            self.assertEqual(result, expected)
            requests = [r for r, _ in opener.calls]
            url = DEFAULT_ORIGIN + f"/api/pipelines/{pipeline}/{name}/deletion"
            self.assertEqual([(r.get_method(), r.full_url) for r in requests],
                [("GET", DEFAULT_ORIGIN+"/api/workspace"), ("GET", url),
                 ("GET", DEFAULT_ORIGIN+"/api/workspace"), ("POST", url)])
            self.assertEqual(json.loads(requests[-1].data), {"confirmed": True, "expected_revision": 3,
                "expected_source_head": HEAD, "expected_source_review": REVIEW, "confirmation": p["confirmation"]})
            self.assertEqual(requests[-1].get_header("Origin"), DEFAULT_ORIGIN)
            self.assertTrue(all(r.get_header("Cookie") == "__Host-pidailey_workflow="+"S"*43 for r in requests))

    def test_native_unavailable_preview_never_posts(self):
        client, opener = make(Response(FULL), failure(404))
        with self.assertRaises(HTTPStatusError):
            client.pipeline_deletion_review("video", "Video_Run")
        self.assertEqual([r.get_method() for r, _ in opener.calls], ["GET", "GET"])

    def test_input_confirmation_and_scope_are_checked_before_network(self):
        client, opener = make()
        p = preview()
        for pipeline, run in (("education", "../course"), ("unknown", "course"),
                              ("video", "draft-current-short"), ("video", "x/y"), ("education", "UPPER")):
            with self.assertRaises(ValueError):
                client.pipeline_deletion_review(pipeline, run)
        for marker, confirmed in (("DELETE video/course", True), ("DELETE education/course ", True),
                                   ("delete education/course", True), ("DELETE education/course", 1),
                                   ("", False)):
            with self.assertRaises(ValueError):
                client.delete_pipeline_run("education", "course", p, confirmation=marker, confirmed=confirmed)
        for changed in (dict(p, pipeline="research"), dict(p, run="another"), dict(p, eligible=False),
                        dict(p, source_review="0"*64), dict(p, revision=True), dict(p, unexpected="secret")):
            with self.assertRaises(ValueError):
                client.delete_pipeline_run("education", "course", changed, confirmation=p["confirmation"], confirmed=True)
        self.assertEqual(opener.calls, [])

    def test_full_checked_before_preview_and_again_before_post(self):
        c, o = make(Response(RO))
        with self.assertRaises(AccessDeniedError):
            c.pipeline_deletion_review("education", "course")
        self.assertEqual(len(o.calls), 1)
        p = preview()
        c, o = make(Response(FULL), Response(p), Response(RO))
        reviewed = c.pipeline_deletion_review("education", "course")
        with self.assertRaises(AccessDeniedError):
            c.delete_pipeline_run("education", "course", reviewed, confirmation=p["confirmation"], confirmed=True)
        self.assertEqual([r.get_method() for r, _ in o.calls], ["GET", "GET", "GET"])

    def test_malformed_preview_does_not_become_confirmation(self):
        p = preview()
        invalid = [dict(p, pipeline="video"), dict(p, run="neighbor"), dict(p, revision=0),
                   dict(p, revision=True), dict(p, revision=1001), dict(p, file_count=0),
                   dict(p, file_count=26), dict(p, file_count=True), dict(p, source_head="0"*40),
                   dict(p, source_review="f"*63), dict(p, source_review="0"*64),
                   dict(p, confirmation="DELETE ALL"), dict(p, eligible=1), dict(p, eligible=False),
                   dict(p, extra="secret"), {k:v for k,v in p.items() if k != "eligible"}]
        for bad in invalid:
            c, o = make(Response(FULL), Response(bad))
            with self.assertRaises(ProtocolError):
                c.pipeline_deletion_review("education", "course")
            self.assertEqual(len(o.calls), 2)
        raw = b'{"pipeline":"video",' + json.dumps(p).encode()[1:]
        c, o = make(Response(FULL), Response({}, raw=raw))
        with self.assertRaises(ProtocolError):
            c.pipeline_deletion_review("education", "course")
        self.assertEqual(len(o.calls), 2)

    def test_stale_timeout_http_and_malformed_write_never_retry(self):
        p = preview()
        result = removed()
        outcomes = [
            (failure(409), HTTPStatusError), (failure(503), HTTPStatusError),
            (failure(403), AuthenticationError), (TimeoutError(), RequestTimeoutError),
            (Response(dict(result, run="neighbor")), ProtocolError),
            (Response(dict(result, pipeline="research")), ProtocolError),
            (Response(dict(result, revision=4)), ProtocolError),
            (Response(dict(result, revision=True)), ProtocolError),
            (Response(dict(result, publication="queued")), ProtocolError),
            (Response(dict(result, execution_authorized=0)), ProtocolError),
            (Response(dict(result, source_head=HEAD)), ProtocolError),
            (Response(dict(result, source_head="0"*40)), ProtocolError),
            (Response(dict(result, extra="never project")), ProtocolError),
            (Response({}, raw=b'{"publication":"queued",'+json.dumps(result).encode()[1:]), ProtocolError),
        ]
        for reply, error in outcomes:
            c, o = make(Response(FULL), Response(p), Response(FULL), reply)
            current = c.pipeline_deletion_review("education", "course")
            with self.assertRaises(error):
                c.delete_pipeline_run("education", "course", current, confirmation=p["confirmation"], confirmed=True)
            self.assertEqual([r.get_method() for r, _ in o.calls], ["GET","GET","GET","POST"])


class DeletionMenuTests(unittest.TestCase):
    def setUp(self):
        self.nav = guided_cli.WorkspaceNavigation()
        self.nav.module = "education"
        self.rows = [{"pipeline": "education", "run": "course"}, {"pipeline": "research", "run": "sibling"}]

    def select(self, client, answers, access="full"):
        with patch.object(self.nav, "_rows", return_value=self.rows),              patch.object(guided_cli.terminal_ui, "message") as msg,              patch.object(guided_cli.terminal_ui, "menu") as menu,              patch("builtins.input", side_effect=answers):
            result = self.nav.choose("1", client, Mock(return_value={"access":access}))
            return result, msg, menu

    def test_cancel_requires_exact_typed_scope(self):
        for typed in ("", "DELETE research/sibling", "DELETE education/course ", "YES", EOFError(), KeyboardInterrupt()):
            c,o=make(Response(FULL),Response(preview()))
            result,msg,menu=self.select(c, ["1","2",typed])
            self.assertEqual(result,[])
            self.assertIn("No deletion was submitted",msg.call_args.args[0])
            self.assertEqual([req.get_method() for req,_ in o.calls],["GET","GET"])

    def test_generic_menu_success_says_git_not_drive(self):
        c,o=make(Response(FULL),Response(preview()),Response(FULL),Response(removed()))
        result,msg,menu=self.select(c,["1","2","DELETE education/course"])
        self.assertEqual(result,[])
        self.assertIn("Verified Git removal",msg.call_args.args[0])
        self.assertIn("Managed data cleanup is separate",msg.call_args.args[0])
        self.assertEqual([req.get_method() for req,_ in o.calls],["GET","GET","GET","POST"])
        self.assertEqual(json.loads(o.calls[-1][0].data)["confirmation"],"DELETE education/course")

    def test_readonly_no_delete_choice_native_stays_disabled(self):
        c,o=make()
        result,msg,menu=self.select(c,["1"],access="read_only")
        self.assertEqual(result,["education","run","course"])
        self.assertEqual(o.calls,[])
        self.assertEqual(len(menu.call_args_list),1)
        self.nav.module="video";self.rows=[{"name":"Video_Run"}]
        result,msg,menu=self.select(c,["1","2"])
        self.assertEqual(result,[])
        self.assertIn("Native Video deletion is not available",msg.call_args.args[0])
        self.assertEqual(o.calls,[])

    def test_stale_or_uncertain_menu_no_retry(self):
        for reply,error,words in ((failure(409),HTTPStatusError,"reviewed source changed"),
                                  (TimeoutError(),RequestTimeoutError,"Deletion outcome unconfirmed"),
                                  (Response(dict(removed(),run="sibling")),ProtocolError,"Deletion outcome unconfirmed"),
                                  (failure(403),AuthenticationError,"Deletion outcome unconfirmed")):
            with self.subTest(reply=type(reply).__name__):
                c,o=make(Response(FULL),Response(preview()),Response(FULL),reply)
                with patch.object(self.nav,"_rows",return_value=self.rows),                      patch.object(guided_cli.terminal_ui,"message") as msg,                      patch.object(guided_cli.terminal_ui,"menu"),                      patch("builtins.input",side_effect=["1","2","DELETE education/course"]):
                    with self.assertRaises(error):
                        self.nav.choose("1",c,Mock(return_value={"access":"full"}))
                    self.assertIn(words,msg.call_args.args[0])
                self.assertEqual([req.get_method() for req,_ in o.calls],["GET","GET","GET","POST"])

    def test_cross_scope_preview_or_role_downgrade_never_posts(self):
        for c,o,error in (
            (*make(Response(FULL),Response(preview("research","sibling"))),ProtocolError),
            (*make(Response(FULL),Response(preview()),Response(RO)),AccessDeniedError),
            (*make(Response(RO)),AccessDeniedError),
        ):
            with patch.object(self.nav,"_rows",return_value=self.rows),                  patch.object(guided_cli.terminal_ui,"message"),patch.object(guided_cli.terminal_ui,"menu"),                  patch("builtins.input",side_effect=["1","2","DELETE education/course"]):
                with self.assertRaises(error):
                    self.nav.choose("1",c,Mock(return_value={"access":"full"}))
            self.assertTrue(all(req.get_method()=="GET" for req,_ in o.calls))


if __name__ == "__main__":
    unittest.main()
