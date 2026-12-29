"""Offline public SDK contract: actual client, HTTP requests and CLI using synthetic records."""
import base64
import hashlib
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch

from pidailey_workflow import (
    AccessDeniedError, HTTPStatusError, ProtocolError, WorkflowClient,
)
from pidailey_workflow import cli, platform_cli
from pidailey_workflow.client import DEFAULT_ORIGIN
from test_client import COOKIE, EMAIL, SESSION, MockOpener, Response, failure


ID = "95823830-3675-4c61-8923-fe93b5270123"
FILE = "123456789abcdef0" * 2
ACCOUNT = "a" * 22
WHEN = "2026-01-08T13:40:00.000Z"
CONTENT = b"hello\x00world"
HASH = hashlib.sha256(CONTENT).hexdigest()
CAPS = {"use_workspace": True, "view_technical": False, "manage_technical": False, "manage_admins": False}


def workspace(role="user", access="full", **extra):
    caps = {**CAPS, "view_technical": role in ("admin", "owner"),
            "manage_technical": role in ("admin", "owner"), "manage_admins": role == "owner"}
    return {"status":"approved", "access":access, "email":EMAIL, "runs":[],
            "platform_role":role, "capabilities":caps, "can_admin_users": role == "owner", **extra}


def client(*responses):
    op = MockOpener(*(x if isinstance(x, (Response, Exception)) else Response(x) for x in responses))
    c = WorkflowClient(_opener=op)
    c._session = SESSION
    return c, op


def job(**changes):
    return {"id":ID,"status":"completed","revision":1,"created_at":WHEN,"trigger":"manual",
            "steps":[{"id":"run","service":"text.stats","status":"completed"}],
            "output":{"words":2,"characters":11,"lines":1},**changes}


def trigger(**changes):
    return {"id":ID,"kind":"webhook","enabled":True,"revision":1,"created_at":WHEN,
            "next_due":None,"path":"/api/platform/hooks/"+ID,**changes}


def file(**changes):
    return {"id":FILE,"name":"notes.txt","collection":"","mime_type":"application/octet-stream",
            "size_bytes":len(CONTENT),"sha256":HASH,"owned":True,"state":"ready","revision":2,**changes}


class PlatformTests(unittest.TestCase):
    def test_role_is_additive_never_inferred_from_full(self):
        old = {"status":"approved", "access":"full", "email":EMAIL, "runs":[], "can_admin_users":True}
        c, op = client(old, old)
        self.assertNotIn("platform_role", c.workspace())
        with self.assertRaises(AccessDeniedError): c.platform_admins()
        self.assertEqual([r.full_url for r,_ in op.calls], [DEFAULT_ORIGIN+"/api/workspace"]*2)

    def test_general_full_cannot_view_technical_or_promote(self):
        c, op = client(workspace(), workspace())
        with self.assertRaises(AccessDeniedError): c.resources()
        with self.assertRaises(AccessDeniedError):
            c.set_platform_role(ACCOUNT, "admin", expected_revision=0, confirmed=True)
        self.assertTrue(all(r.full_url.endswith("/api/workspace") for r,_ in op.calls))

    def test_malformed_or_unavailable_scope_stops_before_use(self):
        for body in (workspace(capabilities={**CAPS, "use_workspace":1}),
                     workspace(capabilities={**CAPS, "view_technical":True}),
                     workspace(access="none"), workspace(status="pending")):
            with self.subTest(body=body):
                c, op = client(body)
                with self.assertRaises(ProtocolError): c.services()
                self.assertEqual(len(op.calls),1)

    def test_read_only_workspace_projects_real_catalog_without_write(self):
        service = {"id":"text.stats","label":"Text statistics","description":"Count text",
                   "input":"text","example":{"input":"Hello world"}}
        c,op = client(workspace(access="read_only"),
            {"services":[service], "triggers":[], "can_run":False, "can_create_triggers":False},
            workspace(access="read_only"))
        live = c.services()
        self.assertEqual(live["services"], [service])
        self.assertFalse(live["can_run"])
        with self.assertRaises(AccessDeniedError):
            c.run_service("text.stats", "Hello world", idempotency_key="count-001")
        self.assertEqual(len(op.calls),3)

    def test_manual_job_preserves_server_result_and_exact_key(self):
        b = {"job":job(),"replayed":False}
        c,op = client(workspace(),Response(b,status=201),workspace(),{**b,"replayed":True})
        first = c.run_service("text.stats", "Hello world", idempotency_key="count-001")
        again = c.run_service("text.stats", "Hello world", idempotency_key="count-001")
        self.assertEqual(first["job"]["output"],{"words":2,"characters":11,"lines":1})
        self.assertTrue(again["replayed"])
        req = op.calls[1][0]
        self.assertEqual(req.data,op.calls[3][0].data)
        self.assertEqual(json.loads(req.data), {"service":"text.stats","input":"Hello world",
                                             "idempotency_key":"count-001"})
        self.assertEqual(req.get_header("Cookie"),f"{COOKIE}={SESSION}")
        self.assertEqual(req.get_header("Origin"),DEFAULT_ORIGIN)

    def test_job_mismatch_or_uncertain_conflict_does_not_retry(self):
        for response,exc in (({"replayed":False,"job":job(trigger="schedule")},ProtocolError),
                             (failure(409),HTTPStatusError)):
            c,op = client(workspace(),response)
            with self.assertRaises(exc):
                c.run_service("text.stats","different",idempotency_key="count-001")
            self.assertEqual(len(op.calls),2)

    def test_graph_states_output_and_approval_revision(self):
        steps=[{"id":"count","service":"text.stats"},{"id":"render","service":"json.format","from":"count",
                                                     "requires_approval":True}]
        states=[{"id":s["id"],"service":s["service"],"status":"completed"} for s in steps]
        pending=job(status="waiting_approval",output=None,
                    steps=[states[0],{**states[1],"status":"waiting_approval"}])
        c,op = client(workspace(),{"job":pending,"replayed":False},workspace(),
                      {"job":job(revision=2,steps=states,output='{"words":2}')})
        self.assertIsNone(c.run_steps(steps,"Hi",idempotency_key="steps-001")["job"]["output"])
        with self.assertRaises(ValueError): c.approve_job_step(ID,"render",revision=1)
        with self.assertRaises(ValueError): c.approve_job_step(ID,"render",revision=0,confirmed=True)
        self.assertEqual(len(op.calls),2)
        self.assertEqual(c.approve_job_step(ID,"render",revision=1,confirmed=True)["revision"],2)
        self.assertEqual(json.loads(op.calls[-1][0].data),{"step_id":"render","revision":1})

    def test_admin_change_is_owner_only_and_exact(self):
        c,op = client(workspace("admin"), workspace("owner"),
            {"accounts":[{"id":ACCOUNT,"email":EMAIL,"platform_role":"user","revision":0}],"next":None},
            workspace("owner"),{"ok":True,"platform_role":"admin","revision":1})
        with self.assertRaises(AccessDeniedError): c.platform_admins()
        self.assertEqual(c.platform_admins()["accounts"][0]["platform_role"],"user")
        with self.assertRaises(ValueError): c.set_platform_role(ACCOUNT,"owner",expected_revision=0,confirmed=True)
        result=c.set_platform_role(ACCOUNT,"admin",expected_revision=0,confirmed=True)
        self.assertEqual(result,{"ok":True,"platform_role":"admin","revision":1})
        self.assertEqual(json.loads(op.calls[-1][0].data),{"account_id":ACCOUNT,"role":"admin",
                                                         "expected_revision":0,"confirmed":True})

    def test_file_upload_and_replay_verify_provider_bytes(self):
        c,op = client(workspace(),Response({"file":file(state="pending",revision=1)},status=201),
                      {"file":file()},workspace(),{"file":file()},{"file":file()})
        for _ in range(2):
            actual=c.upload_file("notes.txt",CONTENT,request_id=FILE)
            self.assertEqual(actual["sha256"],HASH)
        self.assertEqual([r.get_method() for r,_ in op.calls],["GET","POST","PUT","GET","POST","PUT"])
        req=op.calls[2][0]
        self.assertEqual(req.get_header("Origin"),DEFAULT_ORIGIN)
        self.assertEqual(req.get_header("Content-type"),"application/octet-stream")
        self.assertEqual(req.data,CONTENT)
        self.assertEqual(op.calls[1][0].data,op.calls[4][0].data)
        self.assertEqual(op.calls[2][0].data,op.calls[5][0].data)
        c,op=client(workspace(),{"file":file()},failure(503))
        with self.assertRaises(HTTPStatusError) as err:c.upload_file("notes.txt",CONTENT,request_id=FILE)
        self.assertEqual(err.exception.status,503)
        c,op=client(workspace(),{"file":file(state="pending",revision=1,name="other.txt")})
        with self.assertRaises(ProtocolError):c.upload_file("notes.txt",CONTENT,request_id=FILE)
        self.assertEqual(len(op.calls),2)

    def test_download_validates_actual_length_digest_and_content_type(self):
        for content,digest,mime,ok in ((CONTENT,HASH,"application/octet-stream",True),
                                       (CONTENT,b"wrong","application/octet-stream",False),
                                       (b"X"*len(CONTENT),HASH,"application/octet-stream",False),
                                       (CONTENT,HASH,"text/plain",False)):
            data=Response(None,raw=content,content_type=mime)
            data.headers["Content-Length"]=str(len(content))
            data.headers["X-Content-SHA256"]=str(digest)
            c,op=client(workspace(),{"file":file(owned=False)},data)
            if ok:self.assertEqual(c.download_file(FILE),CONTENT)
            else:
                with self.assertRaises(ProtocolError):c.download_file(FILE)
            self.assertEqual(op.calls[-1][0].get_header("Accept"),"application/octet-stream")

    def test_files_and_share_apply_account_scoped_revision_and_origin(self):
        c,op=client(workspace(),{"files":[],"next_cursor":None,"uploads_available":False,"max_file_bytes":1048576},
                    workspace(),{"recipients":[EMAIL],"revision":2},workspace(),{"file":file(revision=3)})
        self.assertFalse(c.files()["uploads_available"])
        self.assertEqual(c.file_shares(FILE),{"recipients":[EMAIL],"revision":2})
        with self.assertRaises(ValueError): c.share_file(FILE,EMAIL,revision=2)
        self.assertEqual(c.share_file(FILE,EMAIL,revision=2,confirmed=True,revoke=True)["revision"],3)
        req=op.calls[-1][0]
        self.assertEqual((req.get_method(),req.get_header("Origin")),("DELETE",DEFAULT_ORIGIN))
        self.assertEqual(json.loads(req.data),{"revision":2,"recipient_email":EMAIL})

    def test_trigger_one_time_key_and_disable_revision(self):
        secret="whsec_"+base64.b64encode(b"f"*32).decode()
        c,op=client(workspace(),{"trigger":trigger(),"replayed":False,"signing_secret":secret},
                    workspace(),{"trigger":trigger(),"replayed":True},
                    workspace(),{"triggers":[{**trigger(),"signing_secret":secret}]},
                    workspace(),{"trigger":trigger(enabled=False,revision=2)})
        kwargs=dict(idempotency_key="webhook-01",service="text.stats",confirmed=True)
        self.assertEqual(c.create_trigger("webhook","",**kwargs)["signing_secret"],secret)
        self.assertNotIn("signing_secret",c.create_trigger("webhook","",**kwargs))
        self.assertNotIn("signing_secret",c.triggers()[0])
        self.assertFalse(c.disable_trigger(ID,revision=1,confirmed=True)["enabled"])
        self.assertEqual(json.loads(op.calls[-1][0].data),{"revision":1})

    def test_empty_file_page_can_have_private_continuation(self):
        token="v1."+"x"*64
        c,op=client(workspace(),{"files":[],"next_cursor":token,"uploads_available":False,"max_file_bytes":1048576},
                    workspace(),{"files":[file()],"next_cursor":None,"uploads_available":True,"max_file_bytes":1048576})
        first=c.files()
        self.assertEqual(first["files"],[])
        self.assertEqual(c.files(cursor=first["next_cursor"])["files"][0]["id"],FILE)
        self.assertEqual(op.calls[-1][0].full_url,DEFAULT_ORIGIN+"/api/platform/files?cursor="+token)
        with self.assertRaises(ValueError):c.files(cursor=FILE)

    def test_explicit_byok_cli_decline_does_not_contact_provider(self):
        from pidailey_workflow import byok_models
        provider,models=next(iter(byok_models.BYOK_MODELS.items()))
        model=models[0]
        args=cli._parser().parse_args(["byok-model","generate",provider,model,"--prompt-file","private.txt"])
        confirm=Mock(return_value=False)
        with patch.object(platform_cli,"_read",return_value=b"sample"),patch.object(byok_models,"byok_generate") as generate:
            self.assertEqual(platform_cli.execute(Mock(),"byok-model",args,confirm,Mock(),Mock()),1)
            generate.assert_not_called()
            self.assertIn(provider,confirm.call_args[0][0]);self.assertIn("charge",confirm.call_args[0][0])
            confirm.return_value=True
            platform_cli.execute(Mock(),"byok-model",args,confirm,Mock(),Mock())
            self.assertEqual(generate.call_args[0][1:],(provider,model,"sample"))
            self.assertEqual(generate.call_args[1],{"confirmed":True})
            generate.side_effect=AccessDeniedError("pending","none")
            with self.assertRaises(AccessDeniedError) as result:
                platform_cli.execute(Mock(),"byok-model",args,confirm,Mock(),Mock())
            err=io.StringIO()
            with redirect_stderr(err):cli._report_error(result.exception)
            self.assertIn("provider",err.getvalue())
            self.assertIn("charge",err.getvalue())
            self.assertNotIn("sample",err.getvalue())

    def test_cli_webhook_secret_private_and_existing_file_not_overwritten(self):
        fake=Mock()
        args=cli._parser()
        secret="whsec_"+base64.b64encode(b"x"*32).decode()
        fake.create_trigger.side_effect=lambda *a,**kw:{"trigger":trigger(),"replayed":False,"signing_secret":secret}
        with tempfile.TemporaryDirectory() as tmp:
            spec=Path(tmp)/"spec.json"; spec.write_text('{"input":"hello","service":"text.stats"}', encoding="utf-8")
            dest=Path(tmp)/"sign.key"
            ns=args.parse_args(["triggers","create","webhook",str(spec),"--signing-key-out",str(dest)])
            output=io.StringIO()
            with redirect_stdout(output),redirect_stderr(output):
                platform_cli.execute(fake,"triggers",ns,lambda _:True,print,lambda _:None)
                with self.assertRaises(ValueError): platform_cli.execute(fake,"triggers",ns,lambda _:True,print,lambda _:None)
            self.assertNotIn(secret,output.getvalue())
            self.assertEqual(dest.read_text().strip(),secret)
            if os.name=="posix": self.assertEqual(dest.stat().st_mode & 0o777,0o600)
            self.assertEqual(fake.create_trigger.call_count,1)

    def test_cli_private_share_has_two_matching_recipient_inputs_and_correct_file(self):
        fake=Mock(); fake.file.return_value=file()
        args=cli._parser().parse_args(["files","share",FILE,"2"])
        with redirect_stdout(io.StringIO()):
            rc=platform_cli.execute(fake,"files",args,Mock(),Mock(),Mock(side_effect=[EMAIL,"different@example.invalid"]))
        self.assertEqual(rc,1); fake.share_file.assert_not_called()
        self.assertEqual(platform_cli.execute(fake,"files",args,Mock(),Mock(),Mock(side_effect=[EMAIL,EMAIL])),0)
        fake.share_file.assert_called_once_with(FILE,EMAIL,revision=2,confirmed=True,revoke=False)

    def test_cli_group_help_does_not_sign_in(self):
        with patch.object(cli,"_authenticated_command") as auth,redirect_stdout(io.StringIO()):
            for cmd in sorted(platform_cli.COMMANDS):
                with self.assertRaises(SystemExit) as status: cli.main([cmd,"--help"])
                self.assertEqual(status.exception.code,0)
            auth.assert_not_called()
