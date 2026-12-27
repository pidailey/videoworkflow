"""Synthetic role, confirmation, CAS and safe projection regressions."""

import json
import unittest

from pidailey_workflow import AccessDeniedError, AuthenticationError, HTTPStatusError, ProtocolError, WorkflowClient
from test_client import MockOpener, Response, failure, DEFAULT_ORIGIN, SESSION, COOKIE

ACCOUNT = "A" * 22
NEXT = "B" * 22
PENDING = {"status": "pending", "access": "none", "email": "user@example.invalid", "runs": []}
FULL = {"status": "approved", "access": "full", "email": "user@example.invalid",
        "runs": [{"name": "demo-run", "format": "short", "steps": []}]}
READ = dict(FULL, access="read_only")
NONE = dict(PENDING, status="approved")
USER = {"id": ACCOUNT, "email": "user@example.invalid", "status": "pending", "access": "none",
        "revision": 2, "created": 1760000000, "updated": 1760000001, "raw_secret": "DO_NOT_EXPOSE"}


def plan(run="draft-short", full=True):
    return {
        "ok": True, "mode": "shadow", "run_id": run, "plan_revision": 0,
        "source_revision": 0, "source_head": "a" * 40, "fresh": True, "secret": "DO_NOT_EXPOSE",
        "layers": [{"layer_id": "layer-00", "private": "DO_NOT_EXPOSE", "assignments": [{
            "assignment_id": "01-research", "step_id": "01-research", "effective_agent": None,
            "canonical_agent": None, "planned_agent": None, "state": "pending", "shadow_state": None,
            "deps": [], "selection_revision": None, "selection_state": "unassigned",
            "requires_canonical_review": False, "receipt": "DO_NOT_EXPOSE",
            "eligible_agents": [{"agent_id": "Gemini", "availability": "unknown",
                                 "capability_status": "unknown", "selectable": full,
                                 "private": "DO_NOT_EXPOSE"}],
        }]}],
    }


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
            client.assignment_plan("draft-short")

    def test_full_draft_and_selection_exact_requests(self):
        selected = plan()
        selected["plan_revision"] = 1
        step = selected["layers"][0]["assignments"][0]
        step.update(planned_agent="Gemini", selection_revision=1, selection_state="planned",
                    requires_canonical_review=True)
        client, opener = self.client(Response(FULL), Response(plan()), Response(FULL), Response(selected))
        self.assertEqual(client.create_assignment_draft("short", confirmed=True)["run_id"], "draft-short")
        created = client.assign_agent("draft-short", "01-research", "Gemini", expected_plan_revision=0,
                                     expected_source_revision=0, confirmed=True)
        self.assertEqual(created["plan_revision"], 1)
        self.assertTrue(created["layers"][0]["assignments"][0]["requires_canonical_review"])
        draft, assign = opener.calls[1][0], opener.calls[3][0]
        self.assertEqual(draft.full_url, DEFAULT_ORIGIN + "/api/assignment-blueprint?format=short")
        self.assertEqual(json.loads(draft.data), {"confirmed": True})
        self.assertEqual(assign.full_url, DEFAULT_ORIGIN + "/api/assignment-plan?run=draft-short")
        self.assertEqual(json.loads(assign.data), {"assignment_id": "01-research", "agent_id": "Gemini",
                         "expected_plan_revision": 0, "expected_source_revision": 0, "confirmed": True})
        for req in (draft, assign):
            self.assertEqual(req.get_header("Origin"), DEFAULT_ORIGIN)
            self.assertEqual(req.get_header("Cookie"), f"{COOKIE}={SESSION}")

    def test_invalid_confirmation_or_revision_never_contacts_server(self):
        client, opener = self.client()
        for call in (
            lambda: client.create_assignment_draft("video"),
            lambda: client.create_assignment_draft("wrong", confirmed=True),
            lambda: client.assign_agent("draft-short", "../step", "Gemini", expected_plan_revision=0,
                                        expected_source_revision=0, confirmed=True),
            lambda: client.assign_agent("draft-short", "01-research", "Gemini", expected_plan_revision=True,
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
                lambda c: c.assign_agent("draft-short", "01-research", "Gemini",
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
                client.assignment_plan("draft-short")
            self.assertEqual(len(opener.calls), 1)

    def test_full_paginated_users_and_projection(self):
        client, opener = self.client(Response(FULL), Response({"accounts": [USER], "next": NEXT, "pendingCount": 3,
                                                               "secret": "DO_NOT_EXPOSE"}))
        result = client.list_users("pending")
        self.assertEqual(result["next"], NEXT)
        self.assertEqual(result["accounts"][0]["email"], USER["email"])
        self.assertNotIn("DO_NOT_EXPOSE", json.dumps(result))
        self.assertEqual(opener.calls[1][0].full_url, DEFAULT_ORIGIN + "/api/users?status=pending")
        client, opener = self.client(Response(FULL), Response({"accounts": [], "next": None, "pendingCount": 0}))
        client.list_users("all", after=NEXT)
        self.assertEqual(opener.calls[1][0].full_url, DEFAULT_ORIGIN + "/api/users?status=all&after=" + NEXT)

    def test_explicit_full_approval_access_revoke_and_exact_revision(self):
        for action, access, status in (("approve", "full", "approved"), ("access", "none", "approved"),
                                       ("revoke", None, "revoked")):
            client, opener = self.client(Response(FULL), Response({"ok": True, "status": status,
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
            lambda c: c.assign_agent("draft-short", "01-research", "Gemini",
                                     expected_plan_revision=0, expected_source_revision=0, confirmed=True),
        ):
            client, opener = self.client(Response(FULL), failure(409))
            with self.assertRaises(HTTPStatusError) as caught:
                call(client)
            self.assertEqual(caught.exception.status, 409)
            self.assertEqual(len(opener.calls), 2)

    def test_role_change_at_server_is_authoritative(self):
        client, opener = self.client(Response(FULL), failure(403))
        with self.assertRaises(AuthenticationError):
            client.list_users("all")
        self.assertIsNone(client._session)
        self.assertEqual(len(opener.calls), 2)

    def test_malformed_account_and_plan_responses_fail_closed(self):
        client, _ = self.client(Response(FULL), Response({"accounts": [dict(USER, status="revoked", access="full")],
                                                          "pendingCount": 0, "next": None}))
        with self.assertRaises(ProtocolError):
            client.list_users("all")
        client, _ = self.client(Response(FULL), Response({"ok": True, "status": "approved", "access": "full",
                                                          "revision": 99}))
        with self.assertRaises(ProtocolError):
            client.update_user(ACCOUNT, revision=2, action="approve", access="full", confirmed=True)
        bad = plan()
        bad["layers"][0]["assignments"][0]["eligible_agents"][0]["capability_status"] = "incompatible"
        client, _ = self.client(Response(FULL), Response(bad))
        with self.assertRaises(ProtocolError):
            client.assignment_plan("draft-short")


if __name__ == "__main__":
    unittest.main()
