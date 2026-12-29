"""Synthetic role, confirmation, CAS and safe projection regressions."""

import json
import unittest

from pidailey_workflow import AccessDeniedError, AuthenticationError, HTTPStatusError, ProtocolError, WorkflowClient
from test_client import MockOpener, Response, failure, DEFAULT_ORIGIN, SESSION, COOKIE, current_shared
from pidailey_workflow.account_tools import graph, fixed_agents, draft_format, draft_version, draft_route, new_draft_id

ACCOUNT = "A" * 22
NEXT = "B" * 22
PENDING = {"status": "pending", "access": "none", "email": "user@example.invalid", "runs": []}
FULL = {"status": "approved", "access": "full", "email": "user@example.invalid",
        "runs": [current_shared("demo-run")]}
OWNER = dict(FULL, can_admin_users=True)
READ = dict(FULL, access="read_only")
NONE = dict(PENDING, status="approved")
USER = {"id": ACCOUNT, "email": "user@example.invalid", "status": "pending", "access": "none",
        "revision": 2, "created": 1760000000, "updated": 1760000001, "raw_secret": "DO_NOT_EXPOSE"}


def plan(run="draft-current-short-v7", full=True, *, fmt="short", route=None):
    if draft_format(run):
        fmt,version,route=draft_format(run),draft_version(run),draft_route(run)
    else:
        version={"short":7,"video":8,"clip":9}[fmt]
    owner=fixed_agents(fmt,version,route)
    core = {
        "ok":True,"mode":"shadow","run_id":run,"plan_revision":0,
        "source_revision":0,"source_head":"a"*40,"fresh":True,"secret":"DO_NOT_EXPOSE",
        "workflow_version":version,"layers":[],
        **({"workflow_route":route} if route else {}),
    }
    for i,(sid,deps) in enumerate(graph(fmt,version,route).items()):
        agent=owner[sid]
        core["layers"].append({"layer_id":f"layer-{i:02d}","private":"DO_NOT_EXPOSE","assignments":[{
            "assignment_id":sid,"step_id":sid,"required_agent":agent,"effective_agent":None,
            "canonical_agent":None,"planned_agent":None,"state":"pending","shadow_state":None,
            "deps":list(deps),"selection_revision":None,"selection_state":"unassigned",
            "requires_canonical_review":False,"receipt":"DO_NOT_EXPOSE",
            "eligible_agents":[{"agent_id":agent,"availability":"unknown",
                                "capability_status":"unknown","selectable":full,"private":"DO_NOT_EXPOSE"}],
        }]})
    return core


class AccountToolsTests(unittest.TestCase):
    def client(self, *responses):
        opener = MockOpener(*responses)
        client = WorkflowClient(_opener=opener)
        client._session = SESSION
        return client, opener

    def test_read_only_own_plan_is_approved_and_sanitized(self):
        client, opener = self.client(Response(READ), Response(plan("demo-run", full=False)))
        result = client.assignment_plan("demo-run")
        self.assertNotIn("DO_NOT_EXPOSE", json.dumps(result))
        self.assertFalse(result["layers"][0]["assignments"][0]["eligible_agents"][0]["selectable"])
        req = opener.calls[1][0]
        self.assertEqual(req.full_url, DEFAULT_ORIGIN + "/api/assignment-plan?run=demo-run")
        self.assertEqual(req.get_header("Cookie"), f"{COOKIE}={SESSION}")

    def test_unshared_run_not_requested(self):
        client, opener = self.client(Response(READ))
        with self.assertRaises(ValueError):
            client.assignment_plan("another-account-run")
        self.assertEqual(len(opener.calls), 1)

    def test_read_only_plan_cannot_claim_selectable_controls(self):
        client, _ = self.client(Response(READ), Response(plan(full=True)))
        with self.assertRaises(ProtocolError):
            client.assignment_plan("draft-current-short-v7")

    def test_full_draft_and_selection_exact_requests(self):
        selected = plan()
        selected["plan_revision"] = 1
        step = selected["layers"][0]["assignments"][0]
        step.update(planned_agent="ChatGPT", selection_revision=1, selection_state="planned",
                    requires_canonical_review=True)
        client, opener = self.client(Response(FULL), Response(plan()), Response(FULL), Response(selected))
        self.assertEqual(client.create_assignment_draft("short", confirmed=True)["run_id"], "draft-current-short-v7")
        created = client.assign_agent("draft-current-short-v7", "01-reference", "ChatGPT", expected_plan_revision=0,
                                     expected_source_revision=0, confirmed=True)
        self.assertEqual(created["plan_revision"], 1)
        self.assertTrue(created["layers"][0]["assignments"][0]["requires_canonical_review"])
        draft, assign = opener.calls[1][0], opener.calls[3][0]
        self.assertEqual(draft.full_url, DEFAULT_ORIGIN + "/api/assignment-blueprint?format=current-short-v7")
        self.assertEqual(json.loads(draft.data), {"confirmed": True})
        self.assertEqual(assign.full_url, DEFAULT_ORIGIN + "/api/assignment-plan?run=draft-current-short-v7")
        self.assertEqual(json.loads(assign.data), {"assignment_id": "01-reference", "agent_id": "ChatGPT",
                         "expected_plan_revision": 0, "expected_source_revision": 0, "confirmed": True})
        for req in (draft, assign):
            self.assertEqual(req.get_header("Origin"), DEFAULT_ORIGIN)
            self.assertEqual(req.get_header("Cookie"), f"{COOKIE}={SESSION}")

    def test_current_draft_formats_only_no_retired_aliases(self):
        for fmt,route in (("short",None),("video","topic"),("video","reference"),("clip",None)):
            with self.subTest(fmt=fmt,route=route):
                draft_id=new_draft_id(fmt,route=route)
                stub=plan(draft_id)
                selected=json.loads(json.dumps(stub));selected.update(plan_revision=1)
                first=selected["layers"][0]["assignments"][0];agent=first["required_agent"];sid=first["step_id"]
                first.update(planned_agent=agent,selection_revision=1,selection_state="planned",requires_canonical_review=True)
                client,opener=self.client(Response(FULL),Response(stub),Response(FULL),Response(selected))
                self.assertEqual(client.create_assignment_draft(fmt,confirmed=True,route=route)["run_id"],draft_id)
                result=client.assign_agent(draft_id,sid,agent,expected_plan_revision=0,expected_source_revision=0,confirmed=True)
                self.assertEqual(result["layers"][0]["assignments"][0]["planned_agent"],agent)
                self.assertEqual(opener.calls[1][0].full_url,DEFAULT_ORIGIN+"/api/assignment-blueprint?format="+draft_id.removeprefix("draft-"))
                self.assertEqual(opener.calls[3][0].full_url,DEFAULT_ORIGIN+"/api/assignment-plan?run="+draft_id)
                with self.assertRaises(ValueError):
                    client.assign_live_agent(draft_id,sid,agent,expected_source_revision=1,expected_source_review="b"*64,confirmed=True)
                self.assertEqual(len(opener.calls),4)
        client, opener = self.client()
        for fmt in ("v6-short", "current-short", "legacy"):
            with self.assertRaises(ValueError):
                client.create_assignment_draft(fmt, confirmed=True)
        for run in ("draft-short", "draft-v6-short", "draft-current-short", "draft-current-video", "draft-current-clip"):
            with self.assertRaises(ValueError):
                client.assignment_plan(run)
            with self.assertRaises(ValueError):
                client.assign_agent(run, "01-reference", "ChatGPT", expected_plan_revision=0,
                                    expected_source_revision=0, confirmed=True)
        self.assertEqual(opener.calls, [])
        wrong = plan()
        wrong["run_id"] = "draft-short"
        client, opener = self.client(Response(FULL), Response(wrong))
        with self.assertRaises(ProtocolError):
            client.create_assignment_draft("short", confirmed=True)
        self.assertEqual(len(opener.calls), 2)

    def test_current_reference_first_workspace_private_schema_and_live_assignment(self):
        state = self.live_workspace()
        result = self.outcome("ChatGPT")
        client, opener = self.client(Response(state), Response(state), Response(result))
        runs = client.workspace()["runs"]
        self.assertEqual(runs[0]["version"],7)
        self.assertEqual([s["id"] for s in runs[0]["steps"]], list(graph("short",7)))
        self.assertEqual(runs[0]["steps"][0]["assignment_mode"], "manual_external")
        self.assertNotIn("DO_NOT_EXPOSE", json.dumps(runs))
        live = client.assign_live_agent("demo-run", "01-reference", "ChatGPT", expected_source_revision=4,
                                        expected_source_review="b" * 64, confirmed=True)
        self.assertEqual(live["canonical_agent"], "ChatGPT")
        self.assertIs(live["execution_authorized"], False)
        self.assertEqual(len(opener.calls), 3)
        req = opener.calls[2][0]
        self.assertEqual(req.full_url, DEFAULT_ORIGIN + "/api/manual-assignment?run=demo-run")
        self.assertEqual(json.loads(req.data), {"assignment_id": "01-reference", "agent_id": "ChatGPT",
                                              "expected_source_revision": 4, "expected_source_review": "b" * 64,
                                              "confirmed": True})
        for version in (1, 2, 3, 4, 5, 6, 8, 9, 999, True, "7", None):
            client, opener = self.client(Response(self.live_workspace(version=version)))
            with self.assertRaises(ProtocolError):
                client.assign_live_agent("demo-run", "01-reference", None, expected_source_revision=4,
                                         expected_source_review="b" * 64, confirmed=True)
            self.assertEqual(len(opener.calls), 1)
        for mutate in (
            lambda r: r["steps"].pop(),
            lambda r: r["steps"][0].update(id="01-research"),
            lambda r: r["steps"][0].update(state="skipped"),
            lambda r: r["steps"][0].update(id="02-research"),
            lambda r: r.pop("version"),
        ):
            bad = self.live_workspace(); mutate(bad["runs"][0])
            client, opener = self.client(Response(bad))
            with self.assertRaises(ProtocolError):
                client.workspace()

    def test_plan_rejects_retired_step_ids_missing_nodes_and_wrong_dependencies(self):
        for mutate in (
            lambda p: p["layers"].pop(),
            lambda p: p["layers"][0]["assignments"][0].update(assignment_id="01-research", step_id="01-research"),
            lambda p: p["layers"][1]["assignments"][0].update(deps=[]),
            lambda p: p["layers"][0]["assignments"][0].update(state="skipped"),
        ):
            bad = plan(); mutate(bad)
            client, opener = self.client(Response(FULL), Response(bad))
            with self.assertRaises(ProtocolError):
                client.assignment_plan("draft-current-short-v7")
            self.assertEqual(len(opener.calls), 2)

    def test_live_plan_preserves_review_and_manual_availability(self):
        live = plan("demo-run")
        live.update(source_revision=4, source_review="b" * 64, manual_available=True)
        client, opener = self.client(Response(FULL), Response(live))
        result = client.assignment_plan("demo-run")
        self.assertEqual(result["source_review"], "b" * 64)
        self.assertIs(result["manual_available"], True)
        self.assertEqual(len(opener.calls), 2)
        for bad in (dict(live, source_review="bad"), dict(live, manual_available="yes"),
                    dict(live, run_id="draft-current-short-v7"), dict(live, source_head=None, fresh=False),
                    dict(live, source_revision=0)):
            client, _ = self.client(Response(FULL), Response(bad))
            with self.assertRaises(ProtocolError):
                client.assignment_plan(bad["run_id"])
        read_live = plan("demo-run", full=False)
        read_live.update(source_revision=4, source_review="b" * 64, manual_available=True)
        client, _ = self.client(Response(READ), Response(read_live))
        with self.assertRaises(ProtocolError):
            client.assignment_plan("demo-run")

    def test_live_shadow_choice_remains_private_and_keeps_review(self):
        live = plan("demo-run")
        live.update(source_revision=4, source_review="b" * 64, manual_available=False)
        client, opener = self.client(Response(FULL), Response(live))
        result = client.assign_agent("demo-run", "01-reference", "ChatGPT", expected_plan_revision=0,
                                     expected_source_revision=4, expected_source_review="b" * 64, confirmed=True)
        self.assertEqual(result["source_review"], "b" * 64)
        req = opener.calls[1][0]
        self.assertEqual(req.full_url, DEFAULT_ORIGIN + "/api/assignment-plan?run=demo-run")
        self.assertEqual(json.loads(req.data)["expected_source_review"], "b" * 64)

    @staticmethod
    def live_workspace(access="full", revision=4, version=7):
        row = current_shared("demo-run", revision=revision, steps=[
            {"id": "01-reference", "state": "pending", "agent": "ChatGPT",
             "assignment_mode": "manual_external", "secret": "DO_NOT_EXPOSE"}])
        row["version"] = version
        return dict(FULL, access=access, runs=[row])

    @staticmethod
    def outcome(agent, publication="committed"):
        return {"ok": True, "publication": publication, "assignment_id": "01-reference",
                "canonical_agent": agent, "source_head": "c" * 40,
                "source_revision": 5 if publication == "committed" else 4,
                "execution_authorized": False, "secret": "DO_NOT_EXPOSE"}

    def test_workspace_and_assignments_preserve_canonical_manual_mode(self):
        state = self.live_workspace()
        client, opener = self.client(Response(state), Response(state))
        row = client.workspace()["runs"][0]
        self.assertEqual(row["version"],7)
        self.assertEqual(row["revision"], 4)
        self.assertEqual(row["steps"][0]["agent"], "ChatGPT")
        result = client.assignments("demo-run")
        self.assertEqual([r["agent"] for r in result],["ChatGPT",None,None,None])
        self.assertEqual(result[0], {"run":"demo-run","step":"01-reference","state":"pending","agent":"ChatGPT",
                                    "workflow_version":7,"required_agent":"ChatGPT","assignment_mode":"manual_external"})
        self.assertNotIn("DO_NOT_EXPOSE", json.dumps((row, result)))
        self.assertEqual(len(opener.calls), 2)

    def test_canonical_manual_assign_clear_and_unchanged_use_one_exact_post(self):
        for agent, publication in (("ChatGPT","committed"),("ChatGPT","unchanged"),
                                   (None,"committed"),(None,"unchanged")):
            with self.subTest(agent=agent, publication=publication):
                client, opener = self.client(Response(self.live_workspace()), Response(self.outcome(agent, publication)))
                result = client.assign_live_agent("demo-run", "01-reference", agent, expected_source_revision=4,
                                                  expected_source_review="b" * 64, confirmed=True)
                self.assertEqual(result["canonical_agent"], agent)
                self.assertEqual(result["publication"], publication)
                self.assertIs(result["execution_authorized"], False)
                self.assertNotIn("DO_NOT_EXPOSE", json.dumps(result))
                self.assertEqual(len(opener.calls), 2)
                req = opener.calls[1][0]
                self.assertEqual(req.full_url, DEFAULT_ORIGIN + "/api/manual-assignment?run=demo-run")
                self.assertEqual(req.get_method(), "POST")
                self.assertEqual(req.get_header("Origin"), DEFAULT_ORIGIN)
                self.assertEqual(req.get_header("Cookie"), f"{COOKIE}={SESSION}")
                self.assertEqual(json.loads(req.data), {"assignment_id": "01-reference", "agent_id": agent,
                    "expected_source_revision": 4, "expected_source_review": "b" * 64, "confirmed": True})

    def test_live_mutation_requires_confirmed_full_shared_run_and_review(self):
        for run, sid, agent, opts in (
            ("draft-current-short-v7", "01-reference", "ChatGPT", {}), ("../unsafe", "01-reference", "ChatGPT", {}),
            ("demo-run", "../step", "ChatGPT", {}), ("demo-run", "01-reference", "Unknown", {}),
            ("demo-run", "01-reference", "ChatGPT", {"confirmed": False}),
            ("demo-run", "01-reference", "ChatGPT", {"expected_source_revision": 0}),
            ("demo-run", "01-reference", "ChatGPT", {"expected_source_revision": True}),
            ("demo-run", "01-reference", "ChatGPT", {"expected_source_review": "not-a-review"}),
        ):
            with self.subTest(run=run, agent=agent, opts=opts):
                client, opener = self.client()
                args = {"confirmed": True, "expected_source_revision": 4, "expected_source_review": "b" * 64}
                args.update(opts)
                with self.assertRaises(ValueError):
                    client.assign_live_agent(run, sid, agent, **args)
                self.assertEqual(opener.calls, [])
        for state, error in ((READ, AccessDeniedError), (NONE, AccessDeniedError), (PENDING, AccessDeniedError),
                             (self.live_workspace(version=4), ProtocolError), (dict(FULL, runs=[]), ValueError),
                             (self.live_workspace(revision=5), HTTPStatusError)):
            client, opener = self.client(Response(state))
            with self.assertRaises(error):
                client.assign_live_agent("demo-run", "01-reference", "ChatGPT", expected_source_revision=4,
                                         expected_source_review="b" * 64, confirmed=True)
            self.assertEqual(len(opener.calls), 1)

    def test_live_mutation_never_retries_or_accepts_unverified_outcome(self):
        for response, error in ((failure(409), HTTPStatusError), (failure(503), HTTPStatusError),
                                (failure(403), AuthenticationError),
                                (Response(dict(self.outcome("ChatGPT"), execution_authorized=True)), ProtocolError),
                                (Response(dict(self.outcome("ChatGPT"), source_revision=6)), ProtocolError),
                                (Response(dict(self.outcome("ChatGPT"), canonical_agent="Claude")), ProtocolError),
                                (Response(dict(self.outcome("ChatGPT"), source_head="bad")), ProtocolError),
                                (Response(dict(self.outcome("ChatGPT"), publication="queued")), ProtocolError)):
            client, opener = self.client(Response(self.live_workspace()), response)
            with self.assertRaises(error):
                client.assign_live_agent("demo-run", "01-reference", "ChatGPT", expected_source_revision=4,
                                         expected_source_review="b" * 64, confirmed=True)
            self.assertEqual(len(opener.calls), 2)
        raw = self.outcome(None)
        del raw["canonical_agent"]
        client, opener = self.client(Response(self.live_workspace()), Response(raw))
        with self.assertRaises(ProtocolError):
            client.assign_live_agent("demo-run", "01-reference", None, expected_source_revision=4,
                                     expected_source_review="b" * 64, confirmed=True)
        self.assertEqual(len(opener.calls), 2)

    def test_invalid_confirmation_or_revision_never_contacts_server(self):
        client, opener = self.client()
        for call in (
            lambda: client.create_assignment_draft("video"),
            lambda: client.create_assignment_draft("wrong", confirmed=True),
            lambda: client.assign_agent("draft-current-short-v7", "../step", "ChatGPT", expected_plan_revision=0,
                                        expected_source_revision=0, confirmed=True),
            lambda: client.assign_agent("draft-current-short-v7", "01-reference", "ChatGPT", expected_plan_revision=True,
                                        expected_source_revision=0, confirmed=True),
            lambda: client.update_user(ACCOUNT, revision=2, action="approve", access="full"),
            lambda: client.update_user(ACCOUNT, revision=2, action="approve", confirmed=True),
            lambda: client.update_user(ACCOUNT, revision=2, action="revoke", access="full", confirmed=True),
            lambda: client.list_users("all", after="../token"),
        ):
            with self.subTest(call=call):
                with self.assertRaises(ValueError):
                    call()
        self.assertEqual(opener.calls, [])

    def test_none_pending_and_read_only_cannot_mutate_or_admin(self):
        for workspace in (READ, NONE, PENDING):
            for call in (
                lambda c: c.create_assignment_draft("short", confirmed=True),
                lambda c: c.assign_agent("draft-current-short-v7", "01-reference", "ChatGPT",
                                         expected_plan_revision=0, expected_source_revision=0, confirmed=True),
                lambda c: c.list_users("all"),
                lambda c: c.update_user(ACCOUNT, revision=2, action="approve", access="full", confirmed=True),
            ):
                client, opener = self.client(Response(workspace))
                with self.assertRaises(AccessDeniedError):
                    call(client)
                self.assertEqual(len(opener.calls), 1)
        for workspace in (NONE, PENDING):
            client, opener = self.client(Response(workspace))
            with self.assertRaises(AccessDeniedError):
                client.assignment_plan("draft-current-short-v7")
            self.assertEqual(len(opener.calls), 1)

    def test_full_nonowner_and_missing_capability_cannot_admin(self):
        for state in (FULL, dict(FULL,can_admin_users=False)):
            for call in (
                lambda c:c.list_users("all"),
                lambda c:c.update_user(ACCOUNT,revision=2,action="approve",access="full",confirmed=True),
            ):
                c,o=self.client(Response(state))
                with self.assertRaises(AccessDeniedError) as exc:
                    call(c)
                self.assertTrue(exc.exception.owner_required)
                self.assertEqual([r.get_method() for r,_ in o.calls],["GET"])
        for bad in (dict(FULL,can_admin_users=1),dict(FULL,can_admin_users="true"),dict(READ,can_admin_users=True)):
            c,o=self.client(Response(bad))
            with self.assertRaises(ProtocolError):
                c.list_users("all")
            self.assertEqual(len(o.calls),1)

    def test_awaiting_enrollment_and_protected_owner_projection(self):
        rows=[dict(USER,awaiting_key=True,protected=False),
              dict(USER,id=NEXT,status="approved",access="full",protected=True,awaiting_key=False)]
        c,o=self.client(Response(OWNER),Response({"accounts":rows,"next":None,"pendingCount":1}))
        result=c.list_users("all")
        self.assertTrue(result["accounts"][0]["awaiting_key"])
        self.assertTrue(result["accounts"][1]["protected"])
        self.assertNotIn("DO_NOT_EXPOSE",json.dumps(result))
        c,o=self.client(Response(OWNER),Response({"ok":True,"revision":3,"status":"approved","access":"full","awaiting_key":True}))
        r=c.update_user(ACCOUNT,revision=2,action="approve",access="full",confirmed=True)
        self.assertTrue(r["awaiting_key"])
        c,o=self.client(Response(OWNER),Response({"accounts":[dict(USER,protected="yes")],"next":None,"pendingCount":1}))
        with self.assertRaises(ProtocolError):
            c.list_users("all")

    def test_owner_paginated_users_and_projection(self):
        client, opener = self.client(Response(OWNER), Response({"accounts": [USER], "next": NEXT, "pendingCount": 3,
                                                               "secret": "DO_NOT_EXPOSE"}))
        result = client.list_users("pending")
        self.assertEqual(result["next"], NEXT)
        self.assertEqual(result["accounts"][0]["email"], USER["email"])
        self.assertNotIn("DO_NOT_EXPOSE", json.dumps(result))
        self.assertEqual(opener.calls[1][0].full_url, DEFAULT_ORIGIN + "/api/users?status=pending")
        client, opener = self.client(Response(OWNER), Response({"accounts": [], "next": None, "pendingCount": 0}))
        client.list_users("all", after=NEXT)
        self.assertEqual(opener.calls[1][0].full_url, DEFAULT_ORIGIN + "/api/users?status=all&after=" + NEXT)

    def test_default_account_view_and_revoked_restore_wire_compatibility(self):
        c,o=self.client(Response(OWNER),Response({"accounts":[],"next":None,"pendingCount":0}))
        c.list_users()
        self.assertTrue(o.calls[-1][0].full_url.endswith("/api/users?status=all"))
        c,o=self.client(Response(OWNER),Response({"ok":True,"status":"approved","access":"read_only",
                                                 "revision":3,"awaiting_key":True}))
        restored=c.update_user(ACCOUNT,revision=2,action="restore",access="read_only",confirmed=True)
        self.assertTrue(restored["awaiting_key"])
        self.assertEqual(json.loads(o.calls[-1][0].data)["action"],"approve")
        # A pending/active account is not a restore target. Server conflict/denial
        # stays authoritative and never triggers another acceptance call.
        c,o=self.client(Response(OWNER),failure(409))
        with self.assertRaises(HTTPStatusError):
            c.update_user(ACCOUNT,revision=2,action="restore",access="full",confirmed=True)
        self.assertEqual(len(o.calls),2)

    def test_explicit_owner_approval_access_revoke_and_exact_revision(self):
        for action, access, status in (("approve", "full", "approved"), ("access", "none", "approved"),
                                       ("revoke", None, "revoked")):
            client, opener = self.client(Response(OWNER), Response({"ok": True, "status": status,
                          "access": access or "none", "revision": 3, "private": "DO_NOT_EXPOSE"}))
            result = client.update_user(ACCOUNT, revision=2, action=action, access=access, confirmed=True)
            self.assertEqual(result, {"ok": True, "status": status, "access": access or "none", "revision": 3})
            req = opener.calls[1][0]
            expected = {"id": ACCOUNT, "revision": 2, "action": action, "confirmed": True}
            if action != "revoke":
                expected["access"] = access
            self.assertEqual(req.full_url, DEFAULT_ORIGIN + "/api/users")
            self.assertEqual(json.loads(req.data), expected)
            self.assertEqual(req.get_header("Origin"), DEFAULT_ORIGIN)

    def test_stale_admin_and_plan_operations_never_retry(self):
        for call in (
            lambda c: c.update_user(ACCOUNT, revision=2, action="approve", access="full", confirmed=True),
            lambda c: c.assign_agent("draft-current-short-v7", "01-reference", "ChatGPT",
                                     expected_plan_revision=0, expected_source_revision=0, confirmed=True),
        ):
            client, opener = self.client(Response(OWNER), failure(409))
            with self.assertRaises(HTTPStatusError) as caught:
                call(client)
            self.assertEqual(caught.exception.status, 409)
            self.assertEqual(len(opener.calls), 2)

    def test_role_change_at_server_is_authoritative(self):
        client, opener = self.client(Response(OWNER), failure(403))
        with self.assertRaises(AuthenticationError):
            client.list_users("all")
        self.assertIsNone(client._session)
        self.assertEqual(len(opener.calls), 2)

    def test_malformed_account_and_plan_responses_fail_closed(self):
        client, _ = self.client(Response(OWNER), Response({"accounts": [dict(USER, status="revoked", access="full")],
                                                          "pendingCount": 0, "next": None}))
        with self.assertRaises(ProtocolError):
            client.list_users("all")
        client, _ = self.client(Response(OWNER), Response({"ok": True, "status": "approved", "access": "full",
                                                          "revision": 99}))
        with self.assertRaises(ProtocolError):
            client.update_user(ACCOUNT, revision=2, action="approve", access="full", confirmed=True)
        bad = plan()
        bad["layers"][0]["assignments"][0]["eligible_agents"][0]["capability_status"] = "incompatible"
        client, _ = self.client(Response(OWNER), Response(bad))
        with self.assertRaises(ProtocolError):
            client.assignment_plan("draft-current-short-v7")


if __name__ == "__main__":
    unittest.main()
