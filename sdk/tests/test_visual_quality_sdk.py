"""Fail-closed visual quality selections and verified private style operations."""
import io
import json
import unittest
from unittest.mock import patch
from pidailey_workflow import AccessDeniedError, HTTPStatusError, ProtocolError, WorkflowClient
from pidailey_workflow import cli, module_cli
from pidailey_workflow.visual_quality import projected_quality, selection
from test_client import Response, MockOpener, SESSION, failure
from test_pipelines_sdk import FULL, READ_ONLY, HEAD, NEW_HEAD
from test_run_lifecycle_sdk import snapshot, row

STYLE_ID = "a" * 32
INSTANCE = "d" * 32
META = {"style_id": STYLE_ID, "style_sha256": "b"*64, "name": "Rea Video",
        "createdAt": "2026-12-30T12:30:00.000Z"}
EFFORT = {"mode":"effort","level":"high"}
SAVED = {"mode":"saved_style","style_id":STYLE_ID}
CONTROLS = {"mode":"default","presets":{"style":"style-"+"a"*16,"motion":"motion-"+"b"*16},
            "captionPreset":"brand","palette":["#ABCDEF","#102030"],"caption":None,
            "beatSeconds":2.2,"zoom":.04,"pan":[0,.01],"transitions":{"cut":3},"composition":{}}
PIN = {**SAVED,"style_sha256":META["style_sha256"],"controls":CONTROLS}


class VisualQualityTests(unittest.TestCase):
    def client(self,*responses):
        o=MockOpener(*responses)
        c=WorkflowClient(_opener=o);c._session=SESSION
        return c,o

    def create(self, c, quality, fmt="video"):
        return c.create_video_run("Run-1",fmt,"Topic","Brief","Create video/Run-1",
                                  route="topic" if fmt=="video" else None,expected_head=HEAD,
                                  confirmed=True,public_safe=True,visual_quality=quality)

    def created(self,quality=None):
        d={"action":"create","pipeline":"video","run":"Run-1","source_head":NEW_HEAD,
           "revision":1,"publication":"committed","execution_authorized":False,
           "drive_pending":False,"creation_instance":INSTANCE}
        if quality is not None:d["visual_quality"]=quality
        return Response(d)

    def test_create_and_project_both_quality_modes(self):
        for request,verified in ((EFFORT,EFFORT),(SAVED,PIN)):
            c,o=self.client(Response(FULL),self.created(verified))
            result=self.create(c,request)
            self.assertEqual(result["visual_quality"],verified)
            payload=json.loads(o.calls[-1][0].data)
            self.assertEqual(payload["visual_quality"],request)
            self.assertEqual(payload["expected_head"],HEAD)
            self.assertEqual(payload["expected_revision"],0)
            self.assertIs(payload["confirmed"],True)
        c,o=self.client(Response(FULL),snapshot(row(visual_quality=PIN)))
        self.assertEqual(c.run_lifecycle()["runs"][0]["visual_quality"],PIN)

    def test_invalid_creation_choices_fail_before_network(self):
        c,o=self.client()
        for request in ({}, {"mode":"effort","level":"max"}, {**SAVED,"controls":CONTROLS},
                        {"mode":"saved_style","style_id":"../content"}, {"mode":"effort","level":"high","extra":True}):
            with self.assertRaises(ValueError):self.create(c,request)
        with self.assertRaises(ValueError):self.create(c,SAVED,"clip")
        self.assertFalse(o.calls)

    def test_mismatched_and_unsafe_projections_fail(self):
        for bad in (None, {"mode":"effort","level":"medium"}, {**EFFORT,"secret":"x"},
                    {**PIN,"controls":{**CONTROLS,"file_id":"private"}},
                    {**PIN,"controls":{**CONTROLS,"zoom":True}},
                    {**PIN,"style_sha256":"https://example.invalid"}):
            c,o=self.client(Response(FULL),self.created(bad))
            with self.assertRaises(ProtocolError):self.create(c,EFFORT if bad is None or bad.get("mode")=="effort" else SAVED)
            self.assertEqual(len(o.calls),2)
        c,o=self.client(Response(FULL),self.created(PIN))
        with self.assertRaises(ProtocolError):self.create(c,None)

    def test_list_exact_metadata_scope(self):
        c,o=self.client(Response(FULL),Response({"available":True,"styles":[META]}))
        self.assertEqual(c.visual_styles(),{"available":True,"styles":[META]})
        request=o.calls[-1][0]
        self.assertEqual(request.get_method(),"GET")
        self.assertTrue(request.full_url.endswith("/api/visual-quality"))
        self.assertEqual(request.get_header("Cookie"),"__Host-pidailey_workflow="+SESSION)
        for bad in ([{**META,"file_id":"private"}],[{**META,"createdAt":"2026-02-30T00:00:00Z"}],
                    [META,META],[{**META,"name":"bad\nname"}]):
            c,o=self.client(Response(FULL),Response({"available":True,"styles":bad}))
            with self.assertRaises(ProtocolError):c.visual_styles()
        c,o=self.client(Response(READ_ONLY))
        with self.assertRaises(AccessDeniedError):c.visual_styles()
        self.assertEqual(len(o.calls),1)

    def save(self,c,**kw):
        return c.save_visual_style("Run-1",INSTANCE,HEAD,7,"Rea Video",confirmed=True,**kw)

    @patch("pidailey_workflow.visual_quality.time.sleep")
    def test_save_exact_same_body_continuation(self,sleep):
        c,o=self.client(Response(FULL),Response({"pending":True,"retry_after_seconds":1},202),Response(META))
        self.assertEqual(self.save(c),META)
        first,second=(q for q,_ in o.calls if q.get_method()=="POST")
        self.assertEqual(first.data,second.data)
        self.assertEqual(json.loads(first.data),dict(action="save-style",run="Run-1",creation_instance=INSTANCE,
                                                    expected_head=HEAD,expected_revision=7,name="Rea Video",confirmed=True))
        sleep.assert_called_once_with(1)

    @patch("pidailey_workflow.visual_quality.time.sleep")
    def test_save_never_retries_ambiguous_and_bounds_pending(self,sleep):
        for bad in (Response({"pending":1,"retry_after_seconds":1},202),
                    Response({"pending":True,"retry_after_seconds":10},202),
                    Response({"pending":True,"retry_after_seconds":1,"provider":"private"},202),
                    Response({**META,"name":"Other"})):
            c,o=self.client(Response(FULL),bad)
            with self.assertRaises(ProtocolError):self.save(c)
            self.assertEqual(len(o.calls),2)
        c,o=self.client(Response(FULL),failure(503))
        with self.assertRaises(HTTPStatusError):self.save(c)
        self.assertEqual(len(o.calls),2)
        c,o=self.client(Response(FULL),*(Response({"pending":True,"retry_after_seconds":1},202) for _ in range(4)))
        with self.assertRaises(ProtocolError):self.save(c)
        self.assertEqual(len(o.calls),5)

    def test_cli_namespace_and_exclusive_selection(self):
        self.assertEqual(module_cli.route(["video","visual-styles"]),("legacy",["visual-styles"]))
        self.assertEqual(module_cli.route(["video","save-style","Run-1","Rea Video"]),
                         ("legacy",["save-visual-style","Run-1","Rea Video"]))
        common=["native-create","Run-1","short","Topic","Brief","--public-safe"]
        self.assertEqual(cli._parser().parse_args([*common,"--effort","high"]).effort,"high")
        self.assertEqual(cli._parser().parse_args([*common,"--saved-style",STYLE_ID]).saved_style,STYLE_ID)
        with patch("sys.stderr", new=io.StringIO()), self.assertRaises(SystemExit):
            cli._parser().parse_args([*common,"--effort","low","--saved-style",STYLE_ID])
