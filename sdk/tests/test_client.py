"""Offline API contract, transport safety and projection regression tests."""

import io
import base64
import hashlib
import json
import unittest
from email.message import Message
from urllib.error import HTTPError, URLError
from unittest.mock import patch

from pidailey_workflow import (
    AccessDeniedError, AuthenticationError, HTTPStatusError, InvalidCredentialsError, InvalidVerificationCodeError, ProtocolError, RateLimitError,
    RequestTimeoutError, TransportError, WorkflowClient,
)
from pidailey_workflow.client import DEFAULT_ORIGIN, _NoRedirect, _MAX_RESPONSE, USER_AGENT

from pidailey_workflow.account_tools import graph, fixed_agents

def current_shared(name="abc", *, fmt="short", revision=4, steps=None, route=None):
    version={"short":7,"video":8,"clip":9}[fmt]
    supplied={s["id"]:s for s in (steps or [])}
    owner=fixed_agents(fmt,version,route)
    return {"name":name,"format":fmt,"version":version,"revision":revision,
            **({"route":route} if route else {}),
            "steps":[{"id":sid,"state":"pending","required_agent":owner[sid],"agent":None,
                      "deps":list(deps),**supplied.get(sid,{})} for sid,deps in graph(fmt,version,route).items()]}

CHALLENGE = "A" * 43
KEY = "K" * 43
RESOLUTION = "R" * 43
SALT = "a" * 64
AUTH_CHALLENGE = {"challenge": CHALLENGE, "email": "person@example.invalid", "expiresIn": 600}
SESSION = "S" * 43
COOKIE = "__Host-pidailey_workflow"
SET_COOKIE = f"{COOKIE}={SESSION}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800"


def headers(content_type="application/json;charset=utf-8", cookie=None, retry=None):
    h = Message()
    h["Content-Type"] = content_type
    if cookie:
        h["Set-Cookie"] = cookie
    if retry is not None:
        h["Retry-After"] = retry
    return h


class Response(io.BytesIO):
    def __init__(self, payload, status=200, *, raw=None, cookie=None,
                 content_type="application/json", url=None):
        super().__init__(raw if raw is not None else json.dumps(payload).encode())
        self.status = status
        self.headers = headers(content_type, cookie)
        self.url = url

    def geturl(self):
        return self.url


def auth_responses():
    return (Response({"ok": True, "challenge": RESOLUTION, "salt": SALT, "expiresIn": 120}),
            Response({"ok": True, **AUTH_CHALLENGE}, 202))


class MockOpener:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.calls = []

    def open(self, req, timeout):
        self.calls.append((req, timeout))
        resp = self.responses.pop(0)
        if isinstance(resp, Exception):
            raise resp
        if resp.url is None:
            resp.url = req.full_url
        return resp


def failure(status, retry=None):
    return HTTPError(DEFAULT_ORIGIN, status, "sensitive body", headers(retry=retry),
                     io.BytesIO(b"sensitive response not to expose"))


class ClientTests(unittest.TestCase):
    def client(self, *responses):
        opener = MockOpener(*responses)
        return WorkflowClient(_opener=opener, timeout=10), opener

    def test_login_verify_workspace_logout(self):
        pending = {"status": "pending", "access": "none", "email": "person@example.invalid", "runs": []}
        client, opener = self.client(
            *auth_responses(),
            Response({"ok": True}, cookie=SET_COOKIE),
            Response(pending), Response({"ok": True}),
        )
        self.assertEqual(client.begin_login(KEY), AUTH_CHALLENGE)
        self.assertIsNone(client.verify(CHALLENGE, "012345"))
        self.assertEqual(client.workspace(), pending)
        client.logout()
        self.assertIsNone(client._session)
        self.assertEqual([r.full_url for r, t in opener.calls], [DEFAULT_ORIGIN+p for p in (
            "/api/auth/key/resolve", "/api/auth/key/start", "/api/auth/key/verify", "/api/workspace", "/api/auth/logout")])
        resolve, login, verify, workspace, logout = [r for r, t in opener.calls]
        self.assertEqual(json.loads(resolve.data), {"key": KEY, "filename": "auth.subhajitkey"})
        proof = base64.urlsafe_b64encode(hashlib.pbkdf2_hmac("sha256", KEY.encode(), ("Pidailey Studio key v1:"+SALT).encode(), 600000, 32)).decode().rstrip("=")
        self.assertEqual(json.loads(login.data), {"challenge": RESOLUTION, "proof": proof})
        self.assertEqual(json.loads(verify.data), {"challenge": CHALLENGE, "code": "012345"})
        for req in (resolve, login, verify, logout):
            self.assertEqual(req.get_header("Origin"), DEFAULT_ORIGIN)
            self.assertEqual(req.get_method(), "POST")
        self.assertEqual(workspace.get_header("Cookie"), f"{COOKIE}={SESSION}")
        self.assertIsNone(login.get_header("X-pidailey-login-mode"))
        self.assertIsNone(verify.get_header("X-pidailey-login-mode"))
        self.assertIsNone(login.get_header("Cookie"))
        self.assertIsNone(verify.get_header("Cookie"))
        self.assertTrue(all(t == 10 for r, t in opener.calls))

    def test_explicit_legacy_and_high_entropy_proof_schemes(self):
        legacy = Response({"ok": True,"challenge": RESOLUTION,"salt": SALT,"expiresIn":120,
                           "scheme":"pbkdf2-sha256-600000-v1"})
        client, opener = self.client(legacy,Response({"ok":True,**AUTH_CHALLENGE},202))
        self.assertEqual(client.begin_login(KEY), AUTH_CHALLENGE)
        proof = base64.urlsafe_b64encode(hashlib.pbkdf2_hmac(
            "sha256",KEY.encode(),("Pidailey Studio key v1:"+SALT).encode(),600000,32)).decode().rstrip("=")
        self.assertEqual(json.loads(opener.calls[-1][0].data),{"challenge":RESOLUTION,"proof":proof})
        # Independent Node SHA-256/base64url fixture; exact domain and NUL matter.
        v2 = Response({"ok": True,"challenge": RESOLUTION,"salt": SALT,"expiresIn":120,
                       "scheme":"sha256-token-v2"})
        client, opener = self.client(v2,Response({"ok":True,**AUTH_CHALLENGE},202),
                                     Response({"ok":True},cookie=SET_COOKIE))
        with patch("hashlib.pbkdf2_hmac",side_effect=AssertionError("Unexpected legacy derivation")):
            self.assertEqual(client.begin_login(KEY+"\r\n"), AUTH_CHALLENGE)
        self.assertEqual(json.loads(opener.calls[-1][0].data),
                         {"challenge":RESOLUTION,"proof":"I2puD6RF2_PLo3wNqGwGY6pRTyujej6rEiO082knAPM"})
        self.assertIsNone(client._session)
        client.verify(CHALLENGE,"012345")
        self.assertEqual(client._session,SESSION)

    def test_unknown_explicit_proof_scheme_never_downgrades_or_requests_code(self):
        for scheme in (None,"","sha256-token-v3",False,{},["sha256-token-v2"]):
            client, opener = self.client(Response({"ok":True,"challenge":RESOLUTION,"salt":SALT,
                                                   "expiresIn":120,"scheme":scheme}))
            with self.assertRaises(ProtocolError):
                client.begin_login(KEY)
            self.assertEqual(len(opener.calls),1)
            self.assertIsNone(client._session)

    def test_descriptive_user_agent_on_every_request(self):
        client, opener = self.client(
            Response({"authToken": True}),
            *auth_responses(),
            Response({"ok": True}, cookie=SET_COOKIE),
            Response({"ok": True}),
        )
        client.readiness()
        client.begin_login(KEY)
        client.verify(CHALLENGE, "012345")
        client.logout()
        expected = USER_AGENT
        self.assertTrue(expected.startswith("pidailey/"))
        self.assertTrue(all(req.get_header("User-agent") == expected for req, _ in opener.calls))

    def test_key_only_readiness(self):
        client, opener = self.client(Response({"authToken": True, "extra": "private"}))
        self.assertEqual(client.readiness(), {"authToken": True})
        self.assertFalse(hasattr(client, "begin_signup"))
        self.assertIsNone(client._session)

    def test_strict_login_and_code_rejections_are_distinct(self):
        client, opener = self.client(failure(401), failure(400))
        with self.assertRaises(InvalidCredentialsError) as caught:
            client.begin_login(KEY)
        self.assertEqual(caught.exception.status, 401)
        self.assertEqual(caught.exception.code, "INVALID_CREDENTIALS")
        self.assertNotIn("sensitive", str(caught.exception))
        with self.assertRaises(InvalidVerificationCodeError) as caught:
            client.verify(CHALLENGE, "012345")
        self.assertEqual(caught.exception.status, 400)
        self.assertNotIn("sensitive", str(caught.exception))
        self.assertEqual(len(opener.calls), 2)
        self.assertIsNone(client._session)

    def test_only_allowlisted_credential_codes_are_exposed(self):
        for payload, expected in (
            ({"error": "EMAIL_NOT_REGISTERED"}, "INVALID_CREDENTIALS"),
            ({"error": "INCORRECT_PASSWORD"}, "INVALID_CREDENTIALS"),
            ({"error": "private@example.invalid"}, "INVALID_CREDENTIALS"),
            ({"error": "INCORRECT_PASSWORD", "secret": "x" * 1000}, "INVALID_CREDENTIALS"),
        ):
            with self.subTest(expected=expected):
                response = HTTPError(DEFAULT_ORIGIN, 401, "sensitive", headers(),
                                     io.BytesIO(json.dumps(payload).encode()))
                client, _ = self.client(response)
                with self.assertRaises(InvalidCredentialsError) as caught:
                    client.begin_login(KEY)
                self.assertEqual(caught.exception.code, expected)
                self.assertNotIn("private@example.invalid", str(caught.exception))

    def test_filter_run_projection(self):
        shared = {**current_shared(steps=[{"id": "01-reference", "state": "done", "private": "x"}]),
                  "artifact_url": "hidden"}
        r = {"status": "approved", "access": "read_only", "email": "person@example.invalid", "runs": [shared], "secret": "x"}
        client, _ = self.client(Response(r), Response(r), Response(r))
        expected = current_shared(steps=[{"id": "01-reference", "state": "done"}])
        self.assertEqual(client.list_runs(), [expected])
        self.assertEqual(client.run_status("abc"), expected)
        self.assertIsNone(client.run_status("missing"))

    def test_pending_rejects_run_leak(self):
        client, _ = self.client(Response({"status": "pending", "access": "none", "email": "x", "runs": [{}]}))
        with self.assertRaises(ProtocolError):
            client.workspace()

    def test_workspace_old_backend_missing_explicit_role_fails_closed(self):
        client, _ = self.client(Response({"status": "approved", "email": "x", "runs": []}))
        with self.assertRaises(ProtocolError):
            client.workspace()

    def test_none_and_pending_deny_operational_calls(self):
        for status in ("approved", "pending"):
            for method in ("list_runs", "run_status", "assignments"):
                with self.subTest(status=status, method=method):
                    client, _ = self.client(Response({"status": status, "access": "none", "email": "x", "runs": []}))
                    with self.assertRaises(AccessDeniedError):
                        getattr(client, method)(*(["abc"] if method == "run_status" else []))

    def test_none_rejects_run_leak_and_pending_role_mismatch(self):
        for payload in (
            {"status": "approved", "access": "none", "email": "x", "runs": [{}]},
            {"status": "pending", "access": "full", "email": "x", "runs": []},
            {"status": "approved", "access": "owner", "email": "x", "runs": []},
        ):
            client, _ = self.client(Response(payload))
            with self.assertRaises(ProtocolError):
                client.workspace()

    def test_recorded_assignments_only_and_role_recheck(self):
        steps = [
            {"id":"01-reference","state":"done","agent":"ChatGPT","secret":"hidden"},
            {"id":"02-voiceover","state":"pending"},
        ]
        shared={"status":"approved","access":"full","email":"x","runs":[current_shared(steps=steps)]}
        denied={"status":"approved","access":"none","email":"x","runs":[]}
        client,_=self.client(Response(shared),Response(shared),Response(denied))
        result=client.assignments()
        self.assertEqual([r["agent"] for r in result],["ChatGPT",None,None,None])
        self.assertEqual([r["required_agent"] for r in result],["ChatGPT","Gemini","ChatGPT","Claude"])
        self.assertTrue(all(r["workflow_version"]==7 for r in result))
        self.assertNotIn("hidden",json.dumps(result))
        self.assertEqual(client.assignments("missing"), [])
        with self.assertRaises(AccessDeniedError):
            client.assignments()

    def test_resources_denied_before_endpoint_for_nonfull_role(self):
        for status, access in (("pending", "none"), ("approved", "none"), ("approved", "read_only")):
            client, opener = self.client(Response({"status": status, "access": access, "email": "x", "runs": []}))
            with self.assertRaises(AccessDeniedError):
                client.resources()
            self.assertEqual(len(opener.calls), 1)
            self.assertTrue(opener.calls[0][0].full_url.endswith("/api/workspace"))

    def test_resources_pending_and_aggregate_projection(self):
        full = {"status": "approved", "access": "full", "email": "x", "runs": []}
        basis = "Published Workers Free tier reference; billing plan not independently verified."
        stamp = "2026-12-27T01:00:00.000Z"
        safe = {"status": "ok", "checkedAt": stamp, "syncedAt": None,
                "window": {"start": stamp, "end": stamp, "todayUTC": "2026-12-27"},
                "workers": {"count": 2, "today": {"requests": 1, "errors": 0, "cpuP50Ms": .5},
                            "last24h": {"subrequests": None}},
                "d1": {"count": 1, "storageBytes": 1048576},
                "deployments": [{"at": stamp, "source": "api"}],
                "cron": {"count": 1},
                "build": {"has_reached_build_minutes_limit": False, "build_minutes_refresh_on": None},
                "limits": {"basis": basis, "requestsDaily": 100000}}
        unsafe = json.loads(json.dumps(safe))
        unsafe["privateURL"] = "hidden"
        unsafe["workers"]["account"] = "hidden"
        unsafe["workers"]["today"]["secret"] = "hidden"
        unsafe["deployments"][0]["scriptName"] = "hidden"
        unsafe["limits"]["cost"] = "hidden"
        client, opener = self.client(Response(full), Response({"status": "pending", "private": "hidden"}),
                                     Response(full), Response(unsafe))
        client._session = SESSION
        self.assertEqual(client.resources(), {"status": "pending"})
        self.assertEqual(client.resources(), safe)
        self.assertEqual([req.full_url for req, _ in opener.calls], [DEFAULT_ORIGIN + p for p in (
            "/api/workspace", "/api/resources", "/api/workspace", "/api/resources")])
        self.assertTrue(all(req.get_header("Cookie") == f"{COOKIE}={SESSION}" for req, _ in opener.calls))

    def test_timestamp_variants_and_no_date_fabrication(self):
        full = {"status": "approved", "access": "full", "email": "x", "runs": []}
        safe = {"status": "ok", "checkedAt": "2026-12-27T01:20Z", "syncedAt": None,
                "window": {"todayUTC": "2026-12-27", "start": "2026-12-27T00:00:00Z", "end": None}}
        client, _ = self.client(Response(full), Response(safe))
        self.assertEqual(client.resources(), safe)
        for payload in (
            {"status": "ok", "checkedAt": "2026-13-01", "syncedAt": None},
            {"status": "ok", "checkedAt": None},
        ):
            client, _ = self.client(Response(full), Response(payload))
            with self.assertRaises(ProtocolError):
                client.resources()

    def test_resource_role_change_and_invalid_summary_fail_closed(self):
        full = {"status": "approved", "access": "full", "email": "x", "runs": []}
        client, _ = self.client(Response(full), failure(403))
        client._session = SESSION
        with self.assertRaises(AuthenticationError):
            client.resources()
        self.assertIsNone(client._session)
        for payload in ({"status": "unknown"}, {"status": "ok", "workers": {"count": -1}},
                        {"status": "ok", "checkedAt": "private"},
                        {"status": "ok", "limits": {"basis": "private"}},
                        {"status": "ok", "deployments": [{"source": "private"}]}):
            payload.setdefault("checkedAt", None)
            payload.setdefault("syncedAt", None)
            client, _ = self.client(Response(full), Response(payload))
            with self.assertRaises(ProtocolError):
                client.resources()

    def test_auth_error_clears_cookie_and_no_body(self):
        client, _ = self.client(failure(403))
        client._session = SESSION
        with self.assertRaises(AuthenticationError) as cm:
            client.workspace()
        self.assertEqual(cm.exception.status, 403)
        self.assertNotIn("sensitive", str(cm.exception))
        self.assertIsNone(client._session)

    def test_request_timeout_is_typed_and_no_retry(self):
        for failure in (TimeoutError("secret"), URLError(TimeoutError("secret"))):
            client, opener = self.client(failure)
            with self.assertRaises(RequestTimeoutError) as cm:
                client.readiness()
            self.assertNotIn("secret", str(cm.exception))
            self.assertEqual(len(opener.calls), 1)

    def test_rate_limit_no_retry(self):
        client, opener = self.client(failure(429, retry="600"))
        with self.assertRaises(RateLimitError) as cm:
            client.begin_login(KEY)
        self.assertEqual(cm.exception.retry_after, 600)
        self.assertEqual(len(opener.calls), 1)

    def test_invalid_otp_never_exposes_response(self):
        client, _ = self.client(failure(400))
        with self.assertRaises(HTTPStatusError) as cm:
            client.verify(CHALLENGE, "000001")
        self.assertNotIn("sensitive", str(cm.exception))
        self.assertIsNone(client._session)

    def test_bad_cookies_rejected(self):
        for cookie in (None, SET_COOKIE.replace("Secure;", ""), SET_COOKIE + "; Domain=example.invalid",
                       SET_COOKIE.replace(SESSION, "short"), SET_COOKIE.replace("Max-Age=604800", "Max-Age=0")):
            with self.subTest(cookie_present=bool(cookie)):
                client, _ = self.client(Response({"ok": True}, cookie=cookie))
                with self.assertRaises(ProtocolError):
                    client.verify(CHALLENGE, "000001")
                self.assertIsNone(client._session)

    def test_redirect_rejected_and_not_followed(self):
        client, opener = self.client(failure(302))
        with self.assertRaises(ProtocolError):
            client.begin_login(KEY)
        self.assertEqual(len(opener.calls), 1)
        self.assertIsNone(_NoRedirect().redirect_request(None, None, 302, "", {}, "https://example.invalid"))
        client, _ = self.client(Response({}, url="https://example.invalid"))
        with self.assertRaises(ProtocolError):
            client.readiness()

    def test_response_bounds_and_formats(self):
        for response in (Response({}, raw=b"x" * (_MAX_RESPONSE + 1)), Response({}, raw=b"{"),
                         Response([]), Response({}, content_type="text/html")):
            client, _ = self.client(response)
            with self.assertRaises(ProtocolError):
                client.readiness()

    def test_logout_failure_clears_local_session(self):
        client, _ = self.client(URLError("private network info"))
        client._session = SESSION
        with self.assertRaises(TransportError):
            client.logout()
        self.assertIsNone(client._session)

    def test_reject_untrusted_inputs_before_request(self):
        for origin in ("http://example.invalid", "https://user@example.invalid", "https://example.invalid/path",
                       "https://example.invalid?x", "https://example.invalid:1234"):
            with self.assertRaises(ValueError):
                WorkflowClient(origin=origin)
        client, opener = self.client()
        with self.assertRaises(AttributeError):
            client.origin = "https://example.invalid"
        with self.assertRaises(ValueError):
            client.verify(CHALLENGE, "123")
        with self.assertRaises(ValueError):
            client.begin_login("x" * 5000)
        self.assertEqual(opener.calls, [])


if __name__ == "__main__":
    unittest.main()
