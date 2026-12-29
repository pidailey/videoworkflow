"""Offline SDK verification of manual universal pipeline transport and validation."""
import hashlib
import json
import unittest
from unittest.mock import Mock, patch
from pidailey_workflow import WorkflowClient, AccessDeniedError, ProtocolError
from pidailey_workflow.pipeline_tools import IDS
from pidailey_workflow import cli, pipeline_cli
from test_client import MockOpener, Response, DEFAULT_ORIGIN, failure


def definition(id):
    return {"id": id, "label": "Research", "description": "Test scope", "objectiveLabel": "Goal",
            "stages": [
                {"id":"scope","label":"Scope","role":"Analyst","deliverable":"Outline","dependsOn":[],"approvalRequired": True},
                {"id":"review","label":"Review","role":"Reviewer","deliverable":"Report","dependsOn":["scope"],"approvalRequired":False},
            ],
            "metrics":[{"key":"runs","label":"Runs"}],
            "inputFields":[{"id":"brief","label":"Brief","required":True,"type":"textarea"}]}


HEAD = "a" * 40
NEW_HEAD = "b" * 40
QUOTE = "Create research/example"
FULL = {"status":"approved","access":"full","email":"synthetic@example.invalid","runs":[]}
READ_ONLY=dict(FULL, access="read_only")


def state(revision=1, agent=None, status="pending", approved=False, report=None):
    d=definition("research")
    steps={"scope":{"agent":agent,"state":status},"review":{"agent":None,"state":"pending"}}
    if report:
        steps["scope"]["report_sha256"]=hashlib.sha256(report.encode()).hexdigest()
    approvals={"scope":{"agent":agent,"revision":3,"quote":"Public-approved"}} if approved else {}
    actions=["create","assign","approve","claim","complete"]
    return {"schema":1,"pipeline":"research","run":"example","objective":"O","inputs":{"brief":"B"},
            "revision":revision,"definition":d,"definition_sha256":hashlib.sha256(json.dumps(d,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest(),
            "steps":steps,"approvals":approvals,"events":[{"revision":i+1,"action":actions[i],"quote":"Never echo this"} for i in range(revision)]}


def mutation(revision, **kw):
    return Response({"state":state(revision, **kw),"publication":"committed","source_head":HEAD,"execution_authorized":False,"secret":"do not project"})


def created(s=None, **overrides):
    return Response({"state":s or state(),"publication":"committed","source_head":NEW_HEAD,
                     "execution_authorized":False,"action":"create","pipeline":"research","run":"example",
                     "revision":1,"drive_pending":False,"creation_instance":"d"*32,**overrides})


class PipelineSDKTests(unittest.TestCase):
    def client(self,*responses):
        o=MockOpener(*responses)
        c=WorkflowClient(_opener=o,timeout=10)
        return c,o

    def test_catalog_and_read_state(self):
        definitions=[definition(k) for k in sorted(IDS)]
        c,o=self.client(Response(READ_ONLY),
                        Response({"catalog":{"schemaVersion":1,"pipelines":definitions},"runs":[{"pipeline":"research","run":"example","secret":"never"}],"source_head":HEAD}),
                        Response(READ_ONLY),Response({"state":state(),"source_head":HEAD}))
        rows=c.pipelines()
        self.assertEqual(len(rows["catalog"]["pipelines"]),20)
        self.assertEqual(rows["runs"],[{"pipeline":"research","run":"example"}])
        self.assertNotIn("quote",c.pipeline_run("research","example")["state"]["events"][0])
        self.assertEqual([r.full_url for r,_ in o.calls][-1],DEFAULT_ORIGIN+"/api/pipelines/research/example")

    def test_old_sdk_projects_marked_public_state_without_creator_data(self):
        baseline=state()
        marked=dict(baseline,creation_instance="0123456789abcdef"*2)
        c,o=self.client(Response(READ_ONLY),Response({"state":baseline,"source_head":HEAD}),
                        Response(READ_ONLY),Response({"state":marked,"source_head":HEAD}),
                        Response(FULL),created(marked))
        legacy=c.pipeline_run("research","example")
        enhanced=c.pipeline_run("research","example")
        self.assertEqual(enhanced,legacy)
        self.assertNotIn("creation_instance",enhanced["state"])
        result=c.create_pipeline_run("research","example","O",{"brief":"B"},QUOTE,expected_head=HEAD,confirmed=True,public_safe=True)
        self.assertNotIn("creation_instance",result["state"])
        request=next(req for req,_ in o.calls if req.get_method()=="POST")
        self.assertNotIn("creation_instance",json.loads(request.data))

    def test_create_assign_approve_claim_complete(self):
        report="Sanitized public report"
        c,o=self.client(Response(FULL),created(),Response(FULL),mutation(2,agent="ChatGPT"),
                        Response(FULL),mutation(3,agent="ChatGPT",approved=True),
                        Response(FULL),mutation(4,agent="ChatGPT",approved=True,status="claimed"),
                        Response(FULL),mutation(5,agent="ChatGPT",approved=True,status="done",report=report))
        c.create_pipeline_run("research","example","O",{"brief":"B"},QUOTE,expected_head=HEAD,public_safe=True,confirmed=True)
        c.assign_pipeline_agents("research","example",[{"step":"scope","agent":"ChatGPT"}],expected_revision=1,confirmed=True)
        c.approve_pipeline_step("research","example","scope","Public-approved",expected_revision=2,public_safe=True,confirmed=True)
        c.claim_pipeline_step("research","example","scope","ChatGPT",expected_revision=3,confirmed=True)
        final=c.complete_pipeline_step("research","example","scope","ChatGPT",report,expected_revision=4,public_safe=True,confirmed=True)
        self.assertEqual(final["state"]["revision"],5);self.assertFalse(final["execution_authorized"])
        self.assertNotIn("secret",final);self.assertNotIn("quote",final["state"]["approvals"]["scope"])
        posts=[json.loads(r.data) for r,_ in o.calls if r.get_method()=="POST"]
        self.assertEqual([p["action"] for p in posts],["create","assign","approve","claim","complete"])
        self.assertEqual([p["expected_revision"] for p in posts],list(range(5)))
        self.assertEqual([p.get("public_safe") for p in posts],[True,None,True,None,True])

    def test_denial_confirmation_and_conflict_no_retry(self):
        c,o=self.client()
        with self.assertRaises(ValueError):
            c.create_pipeline_run("research","bad","O",{},"Q",confirmed=True)
        with self.assertRaises(ValueError):
            c.assign_pipeline_agents("research","bad",[{"step":"scope","agent":None}],expected_revision=1)
        self.assertFalse(o.calls)
        c,o=self.client(Response(READ_ONLY))
        with self.assertRaises(AccessDeniedError):
            c.claim_pipeline_step("research","example","scope","ChatGPT",expected_revision=1,confirmed=True)
        self.assertEqual(len(o.calls),1)
        c,o=self.client(Response(FULL),failure(409))
        with self.assertRaises(Exception) as e:
            c.claim_pipeline_step("research","example","scope","ChatGPT",expected_revision=1,confirmed=True)
        self.assertEqual(e.exception.status,409);self.assertEqual(len(o.calls),2)

    def test_fabricated_execution_rejected(self):
        c,o=self.client(Response(FULL),created(execution_authorized=True))
        with self.assertRaises(ProtocolError):
            c.create_pipeline_run("research","example","O",{"brief":"B"},QUOTE,expected_head=HEAD,confirmed=True,public_safe=True)

    def test_cli_flags_and_cancel_before_mutation(self):
        p=cli._parser()
        opts=p.parse_args(["pipeline-create","research","example","O",'{"brief":"B"}',QUOTE,"--public-safe"])
        m=Mock()
        m.run_lifecycle.return_value={"available":True,"source_head":HEAD,"runs":[]}
        m.create_pipeline_run.return_value={"drive_pending":False}
        with patch("builtins.input",return_value="CANCEL"):
            self.assertEqual(pipeline_cli.execute(m,"pipeline-create",opts,lambda _:False,lambda x:None),1)
        m.create_pipeline_run.assert_not_called()
        with patch("builtins.input",return_value=QUOTE):
            self.assertEqual(pipeline_cli.execute(m,"pipeline-create",opts,lambda _:True,lambda x:None),0)
        m.create_pipeline_run.assert_called_once_with("research","example","O",{"brief":"B"},QUOTE,definition=None,expected_head=HEAD,confirmed=True,public_safe=True)
        with self.assertRaises(SystemExit):
            p.parse_args(["pipeline-approve","research","example","1","scope","Q"])


if __name__ == "__main__":
    unittest.main()
