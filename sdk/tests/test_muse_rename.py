"""Muse's historical spelling is a wire compatibility identity, never a new write."""
import copy
import hashlib
import json
import unittest

from pidailey_workflow import WorkflowClient, ProtocolError, cli
from pidailey_workflow.account_tools import MANUAL_AGENTS,plan_projection
from test_client import MockOpener, Response
from test_account_tools import plan
from test_pipelines_sdk import FULL,READ_ONLY,state,HEAD

OLD="Muse/Subhajit"

class MuseRename(unittest.TestCase):
    def client(self,*responses):
        opener=MockOpener(*responses)
        return WorkflowClient(_opener=opener),opener

    def test_plan_projection_reads_old_without_mutating_source(self):
        raw=plan("demo-run",fmt="clip")
        row=raw["layers"][0]["assignments"][0]
        row.update(effective_agent=OLD,canonical_agent=OLD,planned_agent=OLD)
        row["eligible_agents"][0]["agent_id"]=OLD
        before=copy.deepcopy(raw)
        result=plan_projection(raw,"demo-run",full=True,format="clip",version=9)
        self.assertEqual(raw,before)
        out=result["layers"][0]["assignments"][0]
        self.assertEqual([out[k] for k in ("effective_agent","canonical_agent","planned_agent")],["Muse"]*3)
        self.assertEqual(out["eligible_agents"][0]["agent_id"],"Muse")
        self.assertNotIn(OLD,json.dumps(result))
        duplicate=copy.deepcopy(raw)
        clone=duplicate["layers"][0]["assignments"][0]["eligible_agents"][0]
        duplicate["layers"][0]["assignments"][0]["eligible_agents"].append(dict(clone,agent_id="Muse"))
        with self.assertRaises(ProtocolError):
            plan_projection(duplicate,"demo-run",full=True,format="clip",version=9)

    def test_universal_historical_assignment_and_approval(self):
        historic=state(4,agent=OLD,status="claimed",approved=True)
        before=copy.deepcopy(historic)
        c,o=self.client(Response(READ_ONLY),Response({"state":historic,"source_head":HEAD}))
        out=c.pipeline_run("research","example")
        self.assertEqual(historic,before)
        self.assertEqual(out["state"]["steps"]["scope"]["agent"],"Muse")
        self.assertEqual(out["state"]["approvals"]["scope"]["agent"],"Muse")
        self.assertEqual(out["state"]["definition_sha256"],before["definition_sha256"])
        self.assertNotIn(OLD,json.dumps(out))

    def test_new_universal_mutations_canonicalize_exact_alias(self):
        for chosen in (OLD,"Muse"):
            changes=[{"step":"scope","agent":chosen}]
            raw=state(2,agent=OLD)
            c,o=self.client(Response(FULL),Response({"state":raw,"source_head":HEAD,"publication":"committed","execution_authorized":False}))
            out=c.assign_pipeline_agents("research","example",changes,expected_revision=1,confirmed=True)
            self.assertEqual(changes[0]["agent"],chosen)
            self.assertEqual(out["state"]["steps"]["scope"]["agent"],"Muse")
            self.assertEqual(json.loads(o.calls[-1][0].data)["changes"][0]["agent"],"Muse")
            # Explicitly cover claim and completion response canonicalization.
            report="Public-safe evidence"
            c,o=self.client(Response(FULL),Response({"state":state(4,agent=OLD,status="claimed",approved=True),"source_head":HEAD,"publication":"committed","execution_authorized":False}),
                            Response(FULL),Response({"state":state(5,agent="Muse",status="done",approved=True,report=report),"source_head":HEAD,"publication":"committed","execution_authorized":False}))
            c.claim_pipeline_step("research","example","scope",chosen,expected_revision=3,confirmed=True)
            c.complete_pipeline_step("research","example","scope",chosen,report,expected_revision=4,confirmed=True,public_safe=True)
            self.assertEqual([json.loads(r.data)["agent"] for r,_ in o.calls if r.get_method()=="POST"],["Muse","Muse"])
            # Release retains assignment and drops approval; historical response remains readable.
            released=state(5,agent=OLD)
            released["events"][-1]["action"]="release"
            c,o=self.client(Response(FULL),Response({"state":released,"source_head":HEAD,"publication":"committed","execution_authorized":False}))
            out=c.release_pipeline_step("research","example","scope",chosen,expected_revision=4,confirmed=True)
            self.assertEqual(out["state"]["steps"]["scope"]["agent"],"Muse")
            self.assertEqual(json.loads(o.calls[-1][0].data)["agent"],"Muse")

    def test_scoped_read_events_and_roster_are_canonical(self):
        event={"revision":4,"action":"claim","step":"scope","agent":OLD}
        data={"edges":[],"ready":[],"events":[event]}
        base={"pipeline":"research","run":"example","revision":4,"source_head":HEAD}
        c,o=self.client(Response(READ_ONLY),Response(dict(base,view="handoffs",data=data)))
        self.assertEqual(c.pipeline_view("research","example","handoffs")["data"]["events"][0]["agent"],"Muse")
        self.assertEqual(event["agent"],OLD)
        row={"agent":OLD,"assigned":1,"claimed":1,"done":0,"pending":0,"steps":["scope"]}
        c,o=self.client(Response(READ_ONLY),Response(dict(base,view="agents",data={"agents":[row],"unassigned":[]})))
        self.assertEqual(c.pipeline_view("research","example","agents")["data"]["agents"][0]["agent"],"Muse")
        c,o=self.client(Response(READ_ONLY),Response(dict(base,view="agents",data={"agents":[row,dict(row,agent="Muse")],"unassigned":[]})))
        with self.assertRaises(ProtocolError):c.pipeline_view("research","example","agents")

    def test_cli_alias_choices_are_canonical(self):
        self.assertEqual(MANUAL_AGENTS,("ChatGPT","Claude","Gemini","Muse"))
        for chosen in (OLD,"Muse"):
            opts=cli._parser().parse_args(["pipeline-claim","research","demo","1","scope",chosen])
            self.assertEqual(opts.agent,"Muse")
            opts=cli._parser().parse_args(["assign-live","demo","01-reference",chosen,"1","b"*64])
            self.assertEqual(opts.agent,"Muse")
        with self.assertRaises(SystemExit):
            cli._parser().parse_args(["pipeline-claim","research","demo","1","scope","Muse/unknown"])

if __name__=="__main__":
    unittest.main()
