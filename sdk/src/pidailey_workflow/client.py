"""Standard-library HTTPS client for the existing Workflow account portal.

Only the explicitly approved shared-run projection is available. This client
does not start production runs, provide owner permissions, or expose artifacts.
"""

import json
import math
import re
from http.client import HTTPException
from importlib.metadata import PackageNotFoundError, version
from http.cookies import CookieError, SimpleCookie
from urllib import error, request

from .errors import (
    AuthenticationError, HTTPStatusError, ProtocolError, RateLimitError,
    TransportError,
)

DEFAULT_ORIGIN = "https://workflow.pidailey.workers.dev"
try:
    _VERSION = version("pidailey-workflow")
except PackageNotFoundError:
    _VERSION = "dev"
# Cloudflare's workers.dev API supports a descriptive, non-browser User-Agent.
USER_AGENT = f"pidailey-workflow/{_VERSION} (+https://github.com/pidailey/videoworkflow)"
_COOKIE = "__Host-pidailey_workflow"
_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
_RUN = re.compile(r"[-a-zA-Z0-9_]{1,100}")
_STEP = re.compile(r"[a-z0-9-]{1,50}")
_STATES = frozenset(("pending", "ready", "claimed", "done", "completed",
                     "skipped", "blocked", "approved", "cancelled", "failed"))
_FORMATS = frozenset(("short", "video", "clip", "workflow"))
_PROVIDERS = frozenset(("google", "github", "apple"))
_MAX_RESPONSE = 512 * 1024


class _NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _token(value):
    return isinstance(value, str) and _TOKEN.fullmatch(value) is not None


def _session_cookie(headers):
    cookies = headers.get_all("Set-Cookie") or []
    # One host-only session cookie, never a cookie from a redirect.
    if len(cookies) != 1:
        raise ProtocolError("Verification did not return a valid session cookie.")
    try:
        parsed = SimpleCookie()
        parsed.load(cookies[0])
        c = parsed[_COOKIE]
        valid = (len(parsed) == 1 and _token(c.value) and not c["domain"]
                 and c["path"] == "/" and bool(c["secure"])
                 and bool(c["httponly"]) and c["samesite"].lower() == "strict"
                 and int(c["max-age"]) > 0)
    except (CookieError, KeyError, ValueError, TypeError):
        valid = False
    if not valid:
        raise ProtocolError("Verification did not return a valid session cookie.")
    return c.value


class WorkflowClient:
    """A synchronous session with an in-memory cookie and no automatic retries.

    A custom origin must be an HTTPS host that you trust with your credentials.
    The default targets the Pidailey Workflow portal, never the owner Console.
    """

    def __init__(self, *, origin=DEFAULT_ORIGIN, timeout=30.0, _opener=None):
        if not isinstance(origin, str) or not re.fullmatch(
            r"https://[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", origin
        ):
            raise ValueError("origin must be a bare HTTPS origin")
        if not isinstance(timeout, (int, float)) or not math.isfinite(timeout) or timeout <= 0:
            raise ValueError("timeout must be finite and positive")
        self._origin = origin
        self.timeout = timeout
        self._opener = _opener if _opener is not None else request.build_opener(
            request.ProxyHandler({}), _NoRedirect()
        )
        self._session = None

    @property
    def origin(self):
        """The fixed, trusted origin for this session."""
        return self._origin

    def _request(self, method, path, expected, *, body=None, authenticated=False):
        headers = {"Accept": "application/json", "User-Agent": USER_AGENT}
        if method == "POST":
            headers["Origin"] = self.origin
        data = None
        if body is not None:
            try:
                data = json.dumps(body, ensure_ascii=True, separators=(",", ":")).encode("ascii")
            except (TypeError, ValueError, UnicodeError):
                raise ValueError("Invalid request fields") from None
            if len(data) > 4096:
                raise ValueError("Request exceeds the portal size limit")
            headers["Content-Type"] = "application/json"
        elif method == "POST":
            data = b""
        if authenticated and self._session:
            headers["Cookie"] = f"{_COOKIE}={self._session}"
        url = self.origin + path
        req = request.Request(url, data=data, headers=headers, method=method)
        try:
            with self._opener.open(req, timeout=self.timeout) as resp:
                if resp.geturl() != url:
                    raise ProtocolError("Unexpected response URL; redirects are disabled.")
                if resp.status != expected:
                    raise HTTPStatusError(resp.status)
                if resp.headers.get_content_type() != "application/json":
                    raise ProtocolError("Expected a JSON response.")
                raw = resp.read(_MAX_RESPONSE + 1)
                if len(raw) > _MAX_RESPONSE:
                    raise ProtocolError("Response exceeds the SDK size limit.")
                response_headers = resp.headers
        except error.HTTPError as exc:
            status = exc.code
            retry = exc.headers.get("Retry-After") if exc.headers else None
            exc.close()
            if 300 <= status < 400:
                raise ProtocolError("Redirects are disabled.") from None
            if authenticated and status in (401, 403):
                self._session = None
                raise AuthenticationError(status) from None
            if status == 429:
                seconds = int(retry) if retry and retry.isascii() and retry.isdigit() and len(retry) <= 9 else None
                raise RateLimitError(status, seconds) from None
            raise HTTPStatusError(status) from None
        except (error.URLError, HTTPException, OSError):
            raise TransportError("Unable to contact the Workflow portal.") from None
        try:
            result = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeError, RecursionError):
            raise ProtocolError("Invalid JSON response.") from None
        if not isinstance(result, dict):
            raise ProtocolError("Expected an object response.")
        return result, response_headers

    def readiness(self):
        """Return email-verification readiness and configured social providers."""
        payload, _ = self._request("GET", "/api/readiness", 200)
        providers = payload.get("oauthProviders")
        if not isinstance(payload.get("emailVerification"), bool) or not isinstance(providers, list):
            raise ProtocolError("Invalid readiness response.")
        return {"emailVerification": payload["emailVerification"],
                "oauthProviders": [p for p in providers if isinstance(p, str) and p in _PROVIDERS]}

    def _begin(self, mode, email, password):
        if not isinstance(email, str) or not isinstance(password, str):
            raise ValueError("email and password must be strings")
        if self._session is not None:
            raise ValueError("Log out before starting another authentication.")
        payload, _ = self._request(
            "POST", f"/api/auth/{mode}", 202, body={"email": email, "password": password}
        )
        if payload.get("ok") is not True or not _token(payload.get("challenge")):
            raise ProtocolError("Invalid authentication challenge.")
        return payload["challenge"]

    def begin_login(self, email, password):
        """Request an emailed code and return its opaque challenge.

        A challenge is not evidence of account existence or email delivery.
        """
        return self._begin("login", email, password)

    def begin_signup(self, email, password):
        """Request signup verification; an account remains pending owner approval."""
        return self._begin("signup", email, password)

    def verify(self, challenge, code):
        """Verify the user-supplied six-digit code and store the session in memory."""
        if not _token(challenge) or not isinstance(code, str) or not re.fullmatch(r"[0-9]{6}", code):
            raise ValueError("Expected a challenge and six-digit verification code")
        if self._session is not None:
            raise ValueError("Log out before verifying another authentication.")
        payload, headers = self._request(
            "POST", "/api/auth/verify", 200, body={"challenge": challenge, "code": code}
        )
        if payload.get("ok") is not True:
            raise ProtocolError("Invalid verification response.")
        self._session = _session_cookie(headers)

    def workspace(self):
        """Return account status, email, and the sanitized shared run summaries."""
        payload, _ = self._request("GET", "/api/workspace", 200, authenticated=True)
        status, email, rows = payload.get("status"), payload.get("email"), payload.get("runs")
        if status not in ("pending", "approved") or not isinstance(email, str) or not isinstance(rows, list):
            raise ProtocolError("Invalid workspace response.")
        if len(rows) > 100:
            raise ProtocolError("Workspace exceeds the portal run limit.")
        if status == "pending":
            if rows:
                raise ProtocolError("Pending account returned unexpected run data.")
            return {"status": status, "email": email, "runs": []}
        safe = []
        for row in rows:
            if not isinstance(row, dict):
                raise ProtocolError("Invalid run summary.")
            name, fmt, steps = row.get("name"), row.get("format"), row.get("steps")
            if (not isinstance(name, str) or not _RUN.fullmatch(name)
                    or not isinstance(fmt, str) or fmt not in _FORMATS
                    or not isinstance(steps, list) or len(steps) > 30):
                raise ProtocolError("Invalid run summary.")
            projected = []
            for step in steps:
                if not isinstance(step, dict):
                    raise ProtocolError("Invalid step summary.")
                sid, state = step.get("id"), step.get("state")
                if (not isinstance(sid, str) or not _STEP.fullmatch(sid)
                        or not isinstance(state, str) or state not in _STATES):
                    raise ProtocolError("Invalid step summary.")
                projected.append({"id": sid, "state": state})
            safe.append({"name": name, "format": fmt, "steps": projected})
        return {"status": status, "email": email, "runs": safe}

    def list_runs(self):
        """Return the currently available shared run summaries."""
        return self.workspace()["runs"]

    def run_status(self, name):
        """Return a shared run summary, or None if not in the approved projection."""
        if not isinstance(name, str) or not _RUN.fullmatch(name):
            raise ValueError("Invalid run name")
        return next((r for r in self.list_runs() if r["name"] == name), None)

    def logout(self):
        """End the server session; clear local session even if the request fails."""
        try:
            payload, _ = self._request("POST", "/api/auth/logout", 200, authenticated=True)
            if payload.get("ok") is not True:
                raise ProtocolError("Invalid logout response.")
        finally:
            self._session = None
