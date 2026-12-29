"""SDK parity and offline resolver checks against exact authenticated contracts."""
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import Mock, patch
from pidailey_workflow import WorkflowClient, AccessDeniedError, ProtocolError
from pidailey_workflow import cli, pipeline_cli
from pidailey_workflow.pipeline_resolver import ALIASES, resolve_pipeline
from pidailey_workflow.pipeline_tools import IDS, VIEWS, _definition
from test_client import MockOpener, Response, DEFAULT_ORIGIN
from test_pipelines_sdk import HEAD,FULL,READ_ONLY,state

class Parity(unittest.TestCase):
    def client(self,*responses):
        o=MockOpener(*responses)
        return WorkflowClient(_opener=o,timeout=10),o

    def test_resolver_all_16_and_no_auth(self):
        self.assertEqual(set(ALIASES),set(IDS)|{"video"})
        for domain,names in ALIASES.items():
            for request in ("start "+domain+" workflow",*names):
                result=resolve_pipeline(request)
                self.assertEqual(result["pipeline"],domain)
                self.assertFalse(result["creation_authorized"])
                self.assertFalse(result["execution_authorized"])
        self.assertEqual(resolve_pipeline("Start educational workflow")["pipeline"],"education")
        self.assertEqual(resolve_pipeline("start music workflow")["pipeline"],"audio")
        self.assertEqual(resolve_pipeline("start video workflow")["route"],"native-video")
        self.assertEqual(resolve_pipeline("start Shopify workflow")["pipeline"],"e-commerce")
        for retired in ("knowledge", "business intelligence", "social media", "seo", "translation", "productivity"):
            with self.assertRaisesRegex(ValueError, "Unknown or ambiguous workflow"):
                resolve_pipeline("start "+retired+" workflow")
        for bad in ("start all workflows", "video or audio", "start games; delete everything",""):
            with self.assertRaises(ValueError):resolve_pipeline(bad)
        with patch.object(cli,"WorkflowClient",side_effect=AssertionError("No auth")):
            self.assertEqual(cli.main(["pipeline-resolve","start educational workflow"]),0)

    def test_exact_repository_catalog_accepted_by_sdk(self):
        catalog_path=Path(__file__).resolve().parents[2]/"pipelines"/"catalog.json"
        if not catalog_path.is_file():
            self.skipTest("Standalone SDK checkout has no repository catalog")
        c=json.loads(catalog_path.read_text(encoding="utf-8"))
        self.assertEqual({d["id"] for d in c["pipelines"]}, IDS)
        self.assertEqual(len(c["pipelines"]),15)
        for item in c["pipelines"]:
            with self.subTest(pipeline=item["id"]):
                self.assertEqual(_definition(item,item["id"]),item)

    def test_release_verified_and_required_confirmation(self):
        s=state(5,agent="ChatGPT")
        s["events"][-1]["action"]="release"
        c,o=self.client(Response(FULL),Response({"state":s,"publication":"committed","execution_authorized":False,"source_head":HEAD}))
        with self.assertRaises(ValueError):
            c.release_pipeline_step("research","example","scope","ChatGPT",expected_revision=4)
        self.assertFalse(o.calls)
        out=c.release_pipeline_step("research","example","scope","ChatGPT",expected_revision=4,confirmed=True)
        self.assertEqual(out["state"]["steps"]["scope"],{"state":"pending","agent":"ChatGPT"})
        self.assertEqual(json.loads(o.calls[-1][0].data),{"action":"release","expected_revision":4,"confirmed":True,"step":"scope","agent":"ChatGPT"})
        self.assertFalse(out["state"]["approvals"])
        opts=cli._parser().parse_args(["pipeline-release","research","example","4","scope","ChatGPT"])
        m=Mock()
        self.assertEqual(pipeline_cli.execute(m,"pipeline-release",opts,lambda _:False,lambda _:None),1)
        m.release_pipeline_step.assert_not_called()
        self.assertEqual(pipeline_cli.execute(m,"pipeline-release",opts,lambda _:True,lambda _:None),0)
        m.release_pipeline_step.assert_called_once_with("research","example","scope","ChatGPT",expected_revision=4,confirmed=True)

    def test_every_view_and_report_read(self):
        report="Public verified completion"
        sha=hashlib.sha256(report.encode()).hexdigest()
        entry={"step":"scope","sha256":sha,"verified":True}
        gate={"step":"scope","required":True,"approved":False,"agent":None,"approval_revision":None}
        values={
            "agents":{"agents":[{"agent":"ChatGPT","assigned":1,"claimed":0,"done":0,"pending":1,"steps":["scope"]}],"unassigned":["review"]},
            "recovery":{"blocked":[{"step":"review","reason":"dependency","dependencies":["scope"]}],"releasable":[]},
            "quality":{"gates":[gate],"reports":[entry],"criteria":[{"step":"scope","deliverable":"Outline","role":"Analyst"}]},
            "handoffs":{"edges":[{"from":"scope","to":"review","ready":True}],"ready":["review"],"events":[{"revision":4,"action":"claim","step":"scope","agent":"ChatGPT"},{"revision":5,"action":"complete","step":"scope","agent":"ChatGPT","report_sha256":sha}]},
            "review":{"gates":[gate],"events":[{"revision":1,"action":"create","quote":"redacted"}]},
            "analytics":{"total":2,"pending":2,"claimed":0,"done":0,"assigned":1,"approved":0,"revision":1,
                         "events":dict.fromkeys(("create","assign","approve","claim","complete","release"),0)},
            "reports":{"reports":[entry]},
        }
        self.assertEqual(set(values),set(VIEWS))
        for view,value in values.items():
            payload={"pipeline":"research","run":"example","revision":1,"source_head":HEAD,"view":view,"data":value}
            c,o=self.client(Response(READ_ONLY),Response(payload))
            out=c.pipeline_view("research","example",view)
            self.assertEqual(out["view"],view)
            self.assertNotIn("quote",str(out))
            if view=="quality":
                self.assertEqual(out["data"]["criteria"],value["criteria"])
            if view=="handoffs":
                self.assertEqual(out["data"]["events"],value["events"])
                bad=dict(payload,data=dict(value,events=[{"revision":2,"action":"assign","step":"scope","agent":"ChatGPT"}]))
                other,_=self.client(Response(READ_ONLY),Response(bad))
                with self.assertRaises(ProtocolError):other.pipeline_view("research","example",view)
            self.assertEqual(o.calls[-1][0].full_url,DEFAULT_ORIGIN+"/api/pipelines/research/example/"+view)
        payload={"pipeline":"research","run":"example","revision":1,"source_head":HEAD,"step":"scope","report":report,"sha256":sha}
        c,o=self.client(Response(READ_ONLY),Response(payload))
        self.assertEqual(c.pipeline_report("research","example","scope")["report"],report)
        bad=dict(payload,sha256="f"*64)
        c,o=self.client(Response(READ_ONLY),Response(bad))
        with self.assertRaises(ProtocolError):c.pipeline_report("research","example","scope")
        fake={"pipeline":"research","run":"example","revision":1,"source_head":HEAD,"view":"reports","data":{"reports":[dict(entry,verified=False)]}}
        c,o=self.client(Response(READ_ONLY),Response(fake))
        with self.assertRaises(ProtocolError):c.pipeline_view("research","example","reports")
        c,o=self.client(Response(READ_ONLY))
        with self.assertRaises(AccessDeniedError):c.release_pipeline_step("research","example","scope","ChatGPT",expected_revision=3,confirmed=True)
        self.assertEqual(len(o.calls),1)

if __name__=="__main__":
    unittest.main()
