"""Offline exact Video v8 (both routes) and Clip v9 SDK regression tests.

No live accounts, production runs, provider requests, creation of canonical
runs, media artifacts or uploads. The client is exercised with synthetic
transport at the same entry points used by the terminal.
"""
import copy
import json
import unittest
from unittest.mock import patch
from pidailey_workflow import AccessDeniedError, HTTPStatusError, ProtocolError, WorkflowClient, cli, guided_cli
from pidailey_workflow.account_tools import graph, DRAFTS, NATIVE_STEPS
from test_client import MockOpener, Response, SESSION, failure
from test_account_tools import plan
from test_short_v7_sdk import workspace as short_workspace


TOPIC = (("01-research", "Gemini"), ("02-storyboard", "ChatGPT"), ("03-voiceover", "Gemini"),
         ("04-assembly", "ChatGPT"), ("05-render", "ChatGPT"), ("06-upload", "Claude"))
REFERENCE = (("01-reference", "ChatGPT"), ("02-voiceover", "Gemini"), ("03-production", "ChatGPT"), ("04-upload", "Claude"))
CLIP = (("01-autoclip", "Muse"), ("02-upload", "Claude"))
FIXTURES = [
    ("video-topic", "video", 8, "topic", TOPIC, "draft-current-video-v8-topic"),
    ("video-reference", "video", 8, "reference", REFERENCE, "draft-current-video-v8-reference"),
    ("clip-v9", "clip", 9, None, CLIP, "draft-current-clip-v9"),
]


def run_wire(entry, *, assigned=False):
    name, fmt, version, route, locks, _ = entry
    return {"name": name, "format": fmt, "version": version, "revision": 4,
            **({"route": route} if route is not None else {}),
            "steps": [{"id": sid, "state": "pending", "required_agent": agent,
                       "agent": agent if assigned else None, "deps": [locks[i-1][0]] if i else [],
                       **({"assignment_mode": "manual_external"} if assigned else {}),
                       "secret": "PRIVATE_DO_NOT_PROJECT"}
                      for i, (sid, agent) in enumerate(locks)]}


def workspace(*, access="full", assigned=False):
    result = short_workspace(access=access)
    result["runs"] += [run_wire(entry, assigned=assigned) for entry in FIXTURES]
    return result


def plan_wire(entry, *, draft=False, full=True, selected=False):
    name, fmt, version, route, locks, draft_id = entry
    now = {"ok": True, "mode": "shadow", "run_id": draft_id if draft else name,
           "workflow_version": version, "source_revision": 0 if draft else 4,
           "source_head": "a"*40, "plan_revision": int(selected), "fresh": True,
           "layers": []}
    if route is not None:
        now["workflow_route"] = route
    if not draft:
        now.update(source_review="b"*64, manual_available=full)
    for i, (sid, agent) in enumerate(locks):
        now["layers"].append({"layer_id": f"layer-{i:02d}", "assignments": [{
            "assignment_id": sid, "step_id": sid, "required_agent": agent,
            "effective_agent": None, "canonical_agent": None, "planned_agent": agent if selected else None,
            "state": "pending", "shadow_state": None, "deps": [locks[i-1][0]] if i else [],
            "selection_revision": int(selected) if selected else None,
            "selection_state": "planned" if selected else "unassigned",
            "requires_canonical_review": selected,
            "eligible_agents": [{"agent_id": agent, "availability": "unknown",
                                 "capability_status": "unknown", "selectable": full}],
            "receipt": "PRIVATE_DO_NOT_PROJECT"
        }]})
    return now


class FormatsSDK(unittest.TestCase):
    def client(self, *responses):
        opener = MockOpener(*responses)
        client = WorkflowClient(_opener=opener)
        client._session = SESSION
        return client, opener

    def test_four_current_native_variants_and_required_agent_distinguished(self):
        client, opener = self.client(Response(workspace()), Response(workspace()), Response(workspace(assigned=True)))
        result = client.workspace()
        self.assertEqual([len(row["steps"]) for row in result["runs"]], [4,6,4,2])
        rows = client.assignments()
        assigned = client.assignments()
        for entry, row in zip(FIXTURES, result["runs"][-3:]):
            name, fmt, version, route, locks, _ = entry
            self.assertEqual((row["version"],row.get("route")), (version,route))
            self.assertEqual([(s["id"],s["required_agent"]) for s in row["steps"]], list(locks))
            self.assertEqual([s["agent"] for s in row["steps"]], [None]*len(locks))
            self.assertEqual([r["required_agent"] for r in rows if r["run"]==name], [a for _,a in locks])
            self.assertEqual([r["agent"] for r in assigned if r["run"]==name], [a for _,a in locks])
            self.assertEqual(graph(fmt,version,route), {sid: (locks[i-1][0],) if i else () for i,(sid,_) in enumerate(locks)})
        self.assertNotIn("PRIVATE_DO_NOT_PROJECT",json.dumps(result))
        self.assertEqual([r.get_method() for r,_ in opener.calls], ["GET"]*3)

    def test_mismatched_version_route_step_and_required_agent_fail_closed(self):
        for entry_index, mutate in (
            (0,lambda r:r.pop("route")),
            (0,lambda r:r.update(route="reference")),
            (0,lambda r:r.update(route="Topic")),
            (0,lambda r:r.update(route=None)),
            (1,lambda r:r.update(version=7)),
            (1,lambda r:r.update(format="short")),
            (1,lambda r:r.update(route="topic")),
            (2,lambda r:r.update(route="topic")),
            (2,lambda r:r.update(route=None)),
            (2,lambda r:r.update(version=8)),
            (2,lambda r:r["steps"][0].update(required_agent="ChatGPT")),
            (0,lambda r:r["steps"][0].update(agent="Claude")),
            (0,lambda r:r["steps"][2].update(deps=[])),
            (1,lambda r:r["steps"][0].pop("deps")),
        ):
            data = workspace()
            mutate(data["runs"][1+entry_index])
            client,opener=self.client(Response(data))
            with self.assertRaises(ProtocolError):client.workspace()
            self.assertEqual(len(opener.calls),1)

    def test_exact_live_plan_wire_route_owner_no_private_fields(self):
        for entry in FIXTURES:
            with self.subTest(entry=entry[0]):
                name,fmt,version,route,locks,_=entry
                raw=plan_wire(entry,full=False)
                client,opener=self.client(Response(workspace(access="read_only")),Response(raw))
                result=client.assignment_plan(name)
                self.assertEqual(result["workflow_version"],version)
                self.assertEqual(result.get("workflow_route"),route)
                rows=[row for layer in result["layers"] for row in layer["assignments"]]
                self.assertEqual([(row["step_id"],row["required_agent"]) for row in rows],list(locks))
                self.assertTrue(all(not row["eligible_agents"][0]["selectable"] for row in rows))
                self.assertNotIn("PRIVATE_DO_NOT_PROJECT",json.dumps(result))
                for mutate in (
                    lambda p:p.pop("workflow_version"),
                    lambda p:p.update(workflow_version=7),
                    lambda p:p.update(workflow_route="unrecognized"),
                    lambda p:p["layers"].pop(),
                    lambda p:p["layers"][0]["assignments"][0].update(required_agent="NotOwner"),
                    lambda p:p["layers"][0]["assignments"][0].update(effective_agent="NotOwner"),
                    lambda p:p["layers"][0]["assignments"][0].update(canonical_agent="NotOwner"),
                    lambda p:p["layers"][0]["assignments"][0].update(planned_agent="NotOwner"),
                    lambda p:p["layers"][0]["assignments"][0]["eligible_agents"][0].update(agent_id="NotOwner"),
                    lambda p:p["layers"][0]["assignments"][0]["eligible_agents"][0].update(selectable=True),
                ):
                    bad=copy.deepcopy(raw);mutate(bad)
                    client,opener=self.client(Response(workspace(access="read_only")),Response(bad))
                    with self.assertRaises(ProtocolError):client.assignment_plan(name)
                    self.assertEqual(len(opener.calls),2)
        bad=plan_wire(FIXTURES[1]);bad.pop("workflow_route")
        client,_=self.client(Response(workspace()),Response(bad))
        with self.assertRaises(ProtocolError):client.assignment_plan("video-reference")
        # A reference Video has the same lock IDs as v7 Short; changing the
        # discriminator must still fail, not project it as equivalent.
        bad=plan_wire(FIXTURES[1]);bad.update(workflow_version=7);bad.pop("workflow_route")
        client,_=self.client(Response(workspace()),Response(bad))
        with self.assertRaises(ProtocolError):client.assignment_plan("video-reference")

    def test_explicit_route_and_retired_drafts_rejected_no_downgrade(self):
        for entry in FIXTURES:
            _,fmt,version,route,locks,draft_id=entry
            client,opener=self.client(Response(workspace()),Response(plan_wire(entry,draft=True)))
            result=client.create_assignment_draft(fmt,confirmed=True,route=route)
            self.assertEqual((result["workflow_version"],result.get("workflow_route")), (version,route))
            self.assertEqual(result["run_id"],draft_id)
            self.assertTrue(opener.calls[-1][0].full_url.endswith("/api/assignment-blueprint?format="+draft_id.removeprefix("draft-")))
            self.assertEqual(json.loads(opener.calls[-1][0].data),{"confirmed":True})
            self.assertEqual([r.get_method() for r,_ in opener.calls],["GET","POST"])
            self.assertEqual(len(result["layers"]),len(locks))
            client,opener=self.client(Response(workspace()),failure(503))
            with self.assertRaises(HTTPStatusError):client.create_assignment_draft(fmt,confirmed=True,route=route)
            self.assertEqual(len(opener.calls),2)
            client,opener=self.client(Response(workspace()),Response(dict(plan_wire(entry,draft=True),workflow_version=6,run_id="draft-current-"+fmt)))
            with self.assertRaises(ProtocolError):client.create_assignment_draft(fmt,confirmed=True,route=route)
            self.assertEqual(len(opener.calls),2)
            client,opener=self.client(Response(workspace()),Response(plan_wire(entry,draft=True)))
            self.assertEqual(client.assignment_plan(draft_id)["run_id"],draft_id)
            self.assertEqual([r.get_method() for r,_ in opener.calls],["GET","GET"])
        for kwargs in ({},{"route":"bad"}):
            client,opener=self.client()
            with self.assertRaises(ValueError):client.create_assignment_draft("video",confirmed=True,**kwargs)
            self.assertEqual(opener.calls,[])
        for fmt in ("short","clip"):
            client,opener=self.client()
            with self.assertRaises(ValueError):client.create_assignment_draft(fmt,route="topic",confirmed=True)
            self.assertEqual(opener.calls,[])
        for fmt in ("short","video","clip"):
            run="draft-current-"+fmt
            client,opener=self.client()
            for flag in ("legacy", "legacy_short"):
                with self.assertRaises(TypeError):client.create_assignment_draft(fmt,confirmed=True,**{flag:True})
            with self.assertRaises(ValueError):client.assignment_plan(run)
            with self.assertRaises(ValueError):client.assign_agent(run,"01-reference","ChatGPT",expected_plan_revision=0,expected_source_revision=0,confirmed=True)
            self.assertEqual(opener.calls,[])

    def test_no_retired_native_graph_or_selector_even_for_exact_old_wire(self):
        self.assertEqual(set(DRAFTS),{"draft-current-short-v7","draft-current-video-v8-topic",
            "draft-current-video-v8-reference","draft-current-clip-v9"})
        self.assertNotIn("12-upload",NATIVE_STEPS);self.assertNotIn("02-research",NATIVE_STEPS)
        old_steps=("01-reference","02-research","03-hooks","04-script","05-critic",
            "06-art","07-voice","08-motion","09-render-qa","10-package","11-quality-check","12-upload")
        for fmt in ("short","video","clip"):
            self.assertEqual(graph(fmt,6),{})
            raw={"name":"retired","format":fmt,"version":6,"revision":3,
                 "steps":[{"id":sid,"state":"pending"} for sid in old_steps]}
            if fmt=="clip":
                raw["steps"]=[s for s in raw["steps"] if s["id"] in ("01-reference","02-research","04-script","09-render-qa","10-package","11-quality-check","12-upload")]
            ws=workspace();ws["runs"].append(raw)
            client,opener=self.client(Response(ws))
            with self.assertRaises(ProtocolError):client.workspace()
            self.assertEqual(len(opener.calls),1)
        from io import StringIO
        from contextlib import redirect_stderr
        for flag in ("--legacy","--legacy-short"):
            with redirect_stderr(StringIO()),self.assertRaises(SystemExit):
                cli._parser().parse_args(["draft","short",flag])
        self.assertNotIn("--legacy",cli.module_cli.module_help("video"))

    def test_all_locks_enforce_agent_before_transport_and_approved_matching_handoff(self):
        for entry in FIXTURES:
            name,fmt,version,route,locks,draft_id=entry
            for sid,agent in locks:
                wrong=next(x for x in ("ChatGPT","Gemini","Claude","Muse") if x!=agent)
                alternate={"ok":True,"publication":"committed","assignment_id":sid,"canonical_agent":wrong,"source_head":"c"*40,"source_revision":5,"execution_authorized":False}
                client,opener=self.client(Response(workspace()),Response(alternate))
                self.assertEqual(client.assign_live_agent(name,sid,wrong,expected_source_revision=4,expected_source_review="b"*64,confirmed=True)["canonical_agent"],wrong)
                self.assertEqual([r.get_method() for r,_ in opener.calls],["GET","POST"])
                client,opener=self.client(Response(workspace()))
                with self.assertRaises(ValueError):client.assign_agent(draft_id,sid,wrong,expected_plan_revision=0,expected_source_revision=0,confirmed=True)
                self.assertEqual([r.get_method() for r,_ in opener.calls],["GET"])
                client,opener=self.client(Response(workspace()),Response(plan_wire(entry,draft=True,selected=True)))
                result=client.assign_agent(draft_id,sid,agent,expected_plan_revision=0,expected_source_revision=0,confirmed=True)
                self.assertEqual(result["workflow_version"],version);self.assertEqual(result.get("workflow_route"),route)
                self.assertEqual(json.loads(opener.calls[-1][0].data)["agent_id"],agent)
                self.assertEqual([r.get_method() for r,_ in opener.calls],["GET","POST"])
                payload={"ok":True,"publication":"committed","assignment_id":sid,"canonical_agent":agent,"source_head":"c"*40,"source_revision":5,"execution_authorized":False}
                client,opener=self.client(Response(workspace()),Response(payload))
                result=client.assign_live_agent(name,sid,agent,expected_source_revision=4,expected_source_review="b"*64,confirmed=True)
                self.assertIs(result["execution_authorized"],False)
                self.assertEqual(len(opener.calls),2)
        for name,sid,agent in (("video-topic","01-reference","ChatGPT"),("video-reference","01-research","Gemini"),("clip-v9","12-upload","Claude")):
            client,opener=self.client(Response(workspace()))
            with self.assertRaises(ValueError):client.assign_live_agent(name,sid,agent,expected_source_revision=4,expected_source_review="b"*64,confirmed=True)
            self.assertEqual(len(opener.calls),0 if sid=="12-upload" else 1)
        client,opener=self.client(Response(workspace(access="read_only")))
        with self.assertRaises(AccessDeniedError):client.assign_live_agent("clip-v9","01-autoclip","Muse",expected_source_revision=4,expected_source_review="b"*64,confirmed=True)
        self.assertEqual(len(opener.calls),1)

    def test_guided_route_choices_exact_progress_and_readonly(self):
        nav=guided_cli.WorkspaceNavigation();nav.module="video"
        for number,format,route,has_reference in (("1","short",None,False),("2","short",None,True),("3","video","topic",False),("4","video","reference",True),("5","clip",None,False),("6","clip",None,True)):
            client,opener=self.client(Response(workspace()),Response(workspace()),Response({"available":True,"source_head":"a"*40,"runs":[]}))
            prompts=[number,"PUBLIC","exact-run"] + ([] if number=="2" else ["Topic"]) + ["Brief"]
            if has_reference: prompts.append("https://youtu.be/abcdefghijk")
            if format=="video": prompts.append("8")
            prompts.append("") # preserve current production policy by default
            with patch.object(guided_cli.terminal_ui,"menu"),patch.object(guided_cli.terminal_ui,"message"),patch("builtins.input",side_effect=prompts):
                result=nav.choose("2",client,lambda c:c._approved_workspace())
                self.assertEqual(result[:4],["video","create","exact-run",format])
                if route: self.assertEqual(result[result.index("--route")+1],route)
            self.assertEqual([r.get_method() for r,_ in opener.calls],["GET","GET","GET"])
        client,opener=self.client(Response(workspace(access="read_only")))
        with patch.object(guided_cli.terminal_ui,"menu") as menu,patch("builtins.input",return_value="2"):
            self.assertEqual(nav.choose("3",client,lambda c:c._approved_workspace()),["video","assignments","video-topic"])
        desc=[x[2] for x in menu.call_args.args[1]]
        self.assertIn("Topic Video | 0/6 completed",desc[1])
        self.assertIn("Reference Video | 0/4 completed",desc[2])
        self.assertIn("Two-lock Clip | 0/2 completed",desc[3])
        self.assertEqual(len(opener.calls),1)
        client,opener=self.client(Response(workspace()),Response(workspace()),Response(plan_wire(FIXTURES[0],draft=True)))
        safe=client._approved_workspace()
        options=cli._parser().parse_args(["draft","video","--route","topic"])
        with patch.object(cli,"_confirm",return_value=True),patch.object(cli,"_json") as saved:
            self.assertEqual(cli._action(client,"draft",workspace=safe,options=options),0)
            self.assertEqual(saved.call_args.args[0]["workflow_route"],"topic")
        self.assertEqual([r.get_method() for r,_ in opener.calls],["GET","GET","POST"])


if __name__=="__main__":
    unittest.main()
