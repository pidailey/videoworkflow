"""Offline API contract, transport safety and projection regression tests."""

import io
import json
import unittest
from email.message import Message
from urllib.error import HTTPError, URLError

from pidailey_workflow import (
    AuthenticationError, HTTPStatusError, ProtocolError, RateLimitError,
    TransportError, WorkflowClient,
)
from pidailey_workflow.client import DEFAULT_ORIGIN, _NoRedirect, _MAX_RESPONSE

CHALLENGE = "A" * 43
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
        pending = {"status": "pending", "email": "person@example.invalid", "runs": []}
        client, opener = self.client(
            Response({"ok": True, "challenge": CHALLENGE}, 202),
            Response({"ok": True}, cookie=SET_COOKIE),
            Response(pending), Response({"ok": True}),
        )
        self.assertEqual(client.begin_login("person@example.invalid", "synthetic password"), CHALLENGE)
        self.assertIsNone(client.verify(CHALLENGE, "012345"))
        self.assertEqual(client.workspace(), pending)
        client.logout()
        self.assertIsNone(client._session)
        self.assertEqual([r.full_url for r, t in opener.calls], [DEFAULT_ORIGIN+p for p in (
            "/api/auth/login", "/api/auth/verify", "/api/workspace", "/api/auth/logout")])
        login, verify, workspace, logout = [r for r, t in opener.calls]
        self.assertEqual(json.loads(login.data), {"email": "person@example.invalid", "password": "synthetic password"})
        self.assertEqual(json.loads(verify.data), {"challenge": CHALLENGE, "code": "012345"})
        for req in (login, verify, logout):
            self.assertEqual(req.get_header("Origin"), DEFAULT_ORIGIN)
            self.assertEqual(req.get_method(), "POST")
        self.assertEqual(workspace.get_header("Cookie"), f"{COOKIE}={SESSION}")
        self.assertIsNone(login.get_header("Cookie"))
        self.assertIsNone(verify.get_header("Cookie"))
        self.assertTrue(all(t == 10 for r, t in opener.calls))

    def test_descriptive_user_agent_on_every_request(self):
        client, opener = self.client(
            Response({"emailVerification": True, "oauthProviders": []}),
            Response({"ok": True, "challenge": CHALLENGE}, 202),
            Response({"ok": True}, cookie=SET_COOKIE),
            Response({"ok": True}),
        )
        client.readiness()
        client.begin_login("person@example.invalid", "synthetic password")
        client.verify(CHALLENGE, "012345")
        client.logout()
        from importlib.metadata import version
        expected = f"pidailey-workflow/{version('pidailey-workflow')} (+https://github.com/pidailey/videoworkflow)"
        self.assertTrue(all(req.get_header("User-agent") == expected for req, _ in opener.calls))

    def test_signup_and_readiness(self):
        client, opener = self.client(
            Response({"emailVerification": True, "oauthProviders": ["google", "alien"], "extra": "private"}),
            Response({"ok": True, "challenge": CHALLENGE}, 202),
        )
        self.assertEqual(client.readiness(), {"emailVerification": True, "oauthProviders": ["google"]})
        self.assertEqual(client.begin_signup("person@example.invalid", "synthetic password"), CHALLENGE)
        self.assertTrue(opener.calls[1][0].full_url.endswith("/api/auth/signup"))
        self.assertIsNone(client._session)

    def test_filter_run_projection(self):
        shared = {"name": "abc", "format": "short", "steps": [{"id": "01-research", "state": "done", "private": "x"}],
                  "artifact_url": "hidden"}
        r = {"status": "approved", "email": "person@example.invalid", "runs": [shared], "secret": "x"}
        client, _ = self.client(Response(r), Response(r), Response(r))
        expected = {"name": "abc", "format": "short", "steps": [{"id": "01-research", "state": "done"}]}
        self.assertEqual(client.list_runs(), [expected])
        self.assertEqual(client.run_status("abc"), expected)
        self.assertIsNone(client.run_status("missing"))

    def test_pending_rejects_run_leak(self):
        client, _ = self.client(Response({"status": "pending", "email": "x", "runs": [{}]}))
        with self.assertRaises(ProtocolError):
            client.workspace()

    def test_auth_error_clears_cookie_and_no_body(self):
        client, _ = self.client(failure(403))
        client._session = SESSION
        with self.assertRaises(AuthenticationError) as cm:
            client.workspace()
        self.assertEqual(cm.exception.status, 403)
        self.assertNotIn("sensitive", str(cm.exception))
        self.assertIsNone(client._session)

    def test_rate_limit_no_retry(self):
        client, opener = self.client(failure(429, retry="600"))
        with self.assertRaises(RateLimitError) as cm:
            client.begin_login("person@example.invalid", "synthetic password")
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
            client.begin_login("person@example.invalid", "synthetic password")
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
            client.begin_login("person@example.invalid", "x" * 5000)
        self.assertEqual(opener.calls, [])


if __name__ == "__main__":
    unittest.main()
