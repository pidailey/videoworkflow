"""Version-pinned Short lock projections, confirmed handoffs and CLI parity.

All transport fixtures are local. No live read, run creation, claim, provider
execution, media upload, deletion or canonical publication is performed.
"""
import copy
import json
import unittest
from unittest.mock import patch

from pidailey_workflow import AccessDeniedError, HTTPStatusError, ProtocolError, WorkflowClient
from pidailey_workflow.account_tools import SHORT_AGENTS, graph
from pidailey_workflow import guided_cli, cli
from test_account_tools import FULL, plan
from test_client import MockOpener, Response, SESSION, current_shared, failure


def short_run(name="short-v7", assigned=False):
    steps = graph("short", 7)
    return {"name": name, "version": 7, "format": "short", "revision": 4,
            "steps": [{"id": sid, "state": "pending", "required_agent": owner,
                       "agent": owner if assigned else None, "deps": list(steps[sid]),
                       **({"assignment_mode": "manual_external"} if assigned else {}),
                       "secret": "DO_NOT_PROJECT"}
                      for sid, owner in SHORT_AGENTS.items()]}


def workspace(access="full", assigned=False):
    return dict(FULL, access=access, runs=[short_run(assigned=assigned)])


def v7plan(run="short-v7", full=True, revision=0, selected=False):
    p = plan(run, full=full)
    p["layers"] = []
    p.update(workflow_version=7, plan_revision=revision)
    if run != "draft-current-short-v7":
        p.update(source_revision=4, source_review="b" * 64, manual_available=full)
    for i, (sid, deps) in enumerate(graph("short", 7).items()):
        who = SHORT_AGENTS[sid]
        p["layers"].append({"layer_id": f"layer-{i:02d}", "assignments": [{
            "assignment_id": sid, "step_id": sid, "required_agent": who,
            "effective_agent": None, "canonical_agent": None, "planned_agent": who if selected else None,
            "state": "pending", "shadow_state": None, "deps": list(deps),
            "selection_revision": revision if selected else None,
            "selection_state": "planned" if selected else "unassigned",
            "requires_canonical_review": selected,
            "eligible_agents": [{"agent_id": who, "availability": "unknown",
                                 "capability_status": "unknown", "selectable": full}],
            "private_receipt": "DO_NOT_PROJECT",
        }]})
    return p


class ShortV7SDK(unittest.TestCase):
    def client(self, *responses):
        opener = MockOpener(*responses)
        client = WorkflowClient(_opener=opener)
        client._session = SESSION
        return client, opener

    def test_native_workspace_current_v7_required_vs_assigned(self):
        client, opener = self.client(Response(workspace()), Response(workspace()), Response(workspace(assigned=True)))
        result = client.workspace()
        current, = result["runs"]
        self.assertEqual([len(r["steps"]) for r in result["runs"]], [4])
        self.assertEqual(current["version"], 7)
        self.assertEqual([s["id"] for s in current["steps"]], list(SHORT_AGENTS))
        self.assertEqual([s["required_agent"] for s in current["steps"]], list(SHORT_AGENTS.values()))
        self.assertTrue(all(s["agent"] is None for s in current["steps"]))
        self.assertNotIn("DO_NOT_PROJECT", json.dumps(result))
        rows = client.assignments("short-v7")
        self.assertEqual([r["agent"] for r in rows], [None] * 4)
        self.assertEqual([r["required_agent"] for r in rows], list(SHORT_AGENTS.values()))
        rows = client.assignments("short-v7")
        self.assertEqual([r["agent"] for r in rows], list(SHORT_AGENTS.values()))
        self.assertTrue(all(r["assignment_mode"] == "manual_external" for r in rows))
        self.assertEqual([r.get_method() for r, _ in opener.calls], ["GET"] * 3)

    def test_live_manual_alternative_and_plan_preserve_recommendation(self):
        data = workspace(assigned=True)
        data["runs"][0]["steps"][0]["agent"] = "Claude"
        client, _ = self.client(Response(data))
        first = client.workspace()["runs"][0]["steps"][0]
        self.assertEqual(first["agent"], "Claude")
        self.assertEqual(first["required_agent"], "ChatGPT")
        self.assertEqual(first["assignment_mode"], "manual_external")
        p = v7plan()
        row = p["layers"][0]["assignments"][0]
        row.update(effective_agent="Claude", canonical_agent="Claude")
        row["eligible_agents"].extend({"agent_id": agent, "availability": "unknown",
            "capability_status": "unknown", "selectable": True} for agent in ("Claude", "Gemini", "Muse"))
        client, _ = self.client(Response(data), Response(p))
        first = client.assignment_plan("short-v7")["layers"][0]["assignments"][0]
        self.assertEqual(first["effective_agent"], "Claude")
        self.assertEqual(first["required_agent"], "ChatGPT")
        self.assertEqual(len(first["eligible_agents"]), 4)

    def test_corrupt_or_mislabeled_graph_rejected_instead_of_reinterpreted(self):
        mutations = [
            lambda r: r.update(version=6),
            lambda r: r.update(version="7"),
            lambda r: r.update(format="video"),
            lambda r: r["steps"].append(copy.deepcopy(r["steps"][0])),
            lambda r: r["steps"][1].update(id="07-voice"),
            lambda r: r["steps"][0].update(required_agent="Gemini"),
            lambda r: r["steps"][0].update(agent="Gemini"),
            lambda r: r["steps"][0].update(deps=["04-upload"]),
            lambda r: r["steps"][0].pop("deps"),
        ]
        for mutate in mutations:
            data = workspace()
            mutate(data["runs"][0])
            client, opener = self.client(Response(data))
            with self.assertRaises(ProtocolError):
                client.workspace()
            self.assertEqual(len(opener.calls), 1)

    def test_v7_plan_exact_pin_and_bounded_eligible_agents(self):
        client, _ = self.client(Response(workspace("read_only")), Response(v7plan(full=False)))
        result = client.assignment_plan("short-v7")
        self.assertEqual(result["workflow_version"], 7)
        rows = [r for layer in result["layers"] for r in layer["assignments"]]
        self.assertEqual([r["required_agent"] for r in rows], list(SHORT_AGENTS.values()))
        self.assertTrue(all(not r["eligible_agents"][0]["selectable"] for r in rows))
        self.assertNotIn("DO_NOT_PROJECT", json.dumps(result))
        for mutate in (
            lambda p: p.pop("workflow_version"),
            lambda p: p.update(workflow_version=True),
            lambda p: p["layers"].pop(),
            lambda p: p["layers"][1]["assignments"][0].update(deps=[]),
            lambda p: p["layers"][0]["assignments"][0].update(required_agent="Gemini"),
            lambda p: p["layers"][0]["assignments"][0].update(canonical_agent="NotOwner"),
            lambda p: p["layers"][0]["assignments"][0].update(effective_agent="NotOwner"),
            lambda p: p["layers"][0]["assignments"][0].update(planned_agent="NotOwner"),
            lambda p: p["layers"][0]["assignments"][0]["eligible_agents"][0].update(agent_id="NotOwner"),
            lambda p: p["layers"][0]["assignments"][0]["eligible_agents"][0].update(selectable=True),
        ):
            bad = v7plan(full=False)
            mutate(bad)
            client, opener = self.client(Response(workspace("read_only")), Response(bad))
            with self.assertRaises(ProtocolError):
                client.assignment_plan("short-v7")
            self.assertEqual(len(opener.calls), 2)
        client, _ = self.client(Response(workspace()), Response(dict(plan("short-v7"),workflow_version=6)))
        with self.assertRaises(ProtocolError):
            client.assignment_plan("short-v7")

    def test_assignment_mutations_never_contact_write_endpoint_for_wrong_lock(self):
        for sid, agent in (("02-research", "Gemini"), ("01-reference", "NotOwner"), ("04-upload", "NotOwner")):
            client, opener = self.client(Response(workspace()))
            with self.assertRaises(ValueError):
                client.assign_live_agent("short-v7", sid, agent, expected_source_revision=4,
                                         expected_source_review="b" * 64, confirmed=True)
            self.assertEqual([r.get_method() for r, _ in opener.calls], [])
            client, opener = self.client(Response(workspace()))
            with self.assertRaises(ValueError):
                client.assign_agent("short-v7", sid, agent, expected_plan_revision=0,
                                    expected_source_revision=4, confirmed=True)
            self.assertEqual([r.get_method() for r, _ in opener.calls], [] if sid=="02-research" else ["GET"])
        for access in ("read_only", "none"):
            data = workspace(access)
            if access == "none":
                data["runs"] = []
            client, opener = self.client(Response(data))
            with self.assertRaises(AccessDeniedError):
                client.assign_live_agent("short-v7", "04-upload", "Claude",
                    expected_source_revision=4, expected_source_review="b" * 64, confirmed=True)
            self.assertEqual(len(opener.calls), 1)

    def test_matching_lock_remains_confirmation_only_and_acknowledges_no_execution(self):
        for sid, owner in SHORT_AGENTS.items():
            payload = {"ok": True, "publication": "committed", "assignment_id": sid,
                       "canonical_agent": owner, "source_head": "c" * 40,
                       "source_revision": 5, "execution_authorized": False}
            client, opener = self.client(Response(workspace()), Response(payload))
            result = client.assign_live_agent("short-v7", sid, owner, expected_source_revision=4,
                         expected_source_review="b" * 64, confirmed=True)
            self.assertEqual(result["canonical_agent"], owner)
            self.assertIs(result["execution_authorized"], False)
            self.assertEqual(json.loads(opener.calls[1][0].data)["assignment_id"], sid)
            client, opener = self.client(Response(workspace()), failure(409))
            with self.assertRaises(HTTPStatusError):
                client.assign_live_agent("short-v7", sid, owner, expected_source_revision=4,
                                         expected_source_review="b" * 64, confirmed=True)
            self.assertEqual(len(opener.calls), 2)

    def test_new_short_draft_exact_versioned_endpoint_no_fallback(self):
        run = "draft-current-short-v7"
        fresh = v7plan(run)
        client, opener = self.client(Response(workspace()), Response(fresh))
        out = client.create_assignment_draft("short", confirmed=True)
        self.assertEqual(out["workflow_version"], 7)
        self.assertEqual(len(out["layers"]), 4)
        self.assertTrue(opener.calls[-1][0].full_url.endswith("/api/assignment-blueprint?format=current-short-v7"))
        self.assertEqual(opener.calls[-1][0].get_method(), "POST")
        client, opener = self.client(Response(workspace()), failure(503))
        with self.assertRaises(HTTPStatusError):
            client.create_assignment_draft("short", confirmed=True)
        self.assertEqual(len(opener.calls), 2)
        client, opener = self.client(Response(workspace()), Response(dict(plan(),run_id="draft-current-short",workflow_version=6)))
        with self.assertRaises(ProtocolError):
            client.create_assignment_draft("short", confirmed=True)
        self.assertEqual(len(opener.calls), 2)
        client, opener = self.client(Response(workspace()))
        with self.assertRaises(ValueError):
            client.assign_agent(run, "01-reference", "Gemini", expected_plan_revision=0,
                                expected_source_revision=0, confirmed=True)
        self.assertEqual([r.get_method() for r, _ in opener.calls], ["GET"])
        client, opener = self.client(Response(workspace()), Response(v7plan(run, revision=1, selected=True)))
        chosen = client.assign_agent(run, "01-reference", "ChatGPT", expected_plan_revision=0,
                                     expected_source_revision=0, confirmed=True)
        self.assertEqual(chosen["workflow_version"], 7)
        self.assertEqual([r.get_method() for r, _ in opener.calls], ["GET", "POST"])
        client,opener=self.client()
        for kwargs in ({"legacy_short":True},{"legacy":True}):
            with self.assertRaises(TypeError):
                client.create_assignment_draft("short",confirmed=True,**kwargs)
        with self.assertRaises(ValueError):client.assignment_plan("draft-current-short")
        self.assertEqual(opener.calls,[])

    def test_guided_menu_and_cli_use_read_only_four_lock_summary(self):
        client, opener = self.client(Response(workspace("read_only")))
        nav = guided_cli.WorkspaceNavigation()
        nav.module = "video"
        with patch.object(guided_cli.terminal_ui, "menu") as menu, patch("builtins.input", return_value="1"):
            self.assertEqual(nav.choose("3", client, lambda c: c._approved_workspace()), ["video", "assignments", "short-v7"])
            descriptions = menu.call_args.args[1]
            self.assertIn("Four-lock Short | 0/4 completed", descriptions[0][2])
            self.assertEqual(len(descriptions),1)
        self.assertEqual(len(opener.calls), 1)
        # The same canonical assignment CLI used by the real terminal must
        # accept the exact IDs. Parsing alone never contacts any service.
        args = cli._parser().parse_args(["assign-live", "short-v7", "04-upload", "Claude", "4", "b" * 64])
        self.assertEqual((args.step, args.agent), ("04-upload", "Claude"))
        client, opener = self.client(Response(workspace()))
        safe = client._approved_workspace()
        options = cli._parser().parse_args(["assignments", "short-v7"])
        with patch.object(cli, "_json") as shown:
            self.assertEqual(cli._action(client, "assignments", "short-v7", options=options, workspace=safe), 0)
            displayed = shown.call_args.args[0]
            self.assertEqual([r["required_agent"] for r in displayed], list(SHORT_AGENTS.values()))
            self.assertEqual([r["agent"] for r in displayed], [None] * 4)
        self.assertEqual(len(opener.calls), 1)


if __name__ == "__main__":
    unittest.main()
