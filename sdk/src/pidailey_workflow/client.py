"""Standard-library HTTPS client for the existing Workflow account portal.

Only live registered-account role-scoped projections and reviewed manual changes are
available. The client never dispatches agents or grants itself permissions.
"""

import json
import math
import re
import time
from datetime import datetime
from http.client import HTTPException
from importlib.metadata import PackageNotFoundError, version
from http.cookies import CookieError, SimpleCookie
from urllib import error, request

from .pipeline_tools import PipelineOperations
from .run_lifecycle import RunLifecycleOperations, creator_label
from .handoff import HandoffOperations, PATH as HANDOFF_PATH, MAX_HANDOFF_JSON
from .visual_quality import VisualQualityOperations, PATH as VISUAL_QUALITY_PATH
from .session_store import PORTAL_ORIGIN, SESSION_TTL, SessionRecord
from .account_tools import (
    ID as ACCOUNT_ID, RUN as PLAN_RUN, AGENT as PLAN_AGENT,
    ROLES, FORMATS as DRAFT_FORMATS, DRAFTS, MANUAL_AGENTS, canonical_agent, REVIEW, NATIVE_STEPS, VIDEO_SCHEMA, fixed_agents, graph, draft_format, draft_version, draft_route, new_draft_id,
    matches, integer, plan_projection, manual_assignment_projection, assignment_rows,
    users_projection, user_mutation_projection,
)
from .errors import (
    AccessDeniedError, AuthenticationError, HTTPStatusError, InvalidCredentialsError, InvalidVerificationCodeError, ProtocolError, RateLimitError,
    RequestTimeoutError, TransportError,
)

DEFAULT_ORIGIN = PORTAL_ORIGIN
try:
    _VERSION = version("pidailey")
except PackageNotFoundError:
    _VERSION = "dev"
# Cloudflare's workers.dev API supports a descriptive, non-browser User-Agent.
USER_AGENT = f"pidailey/{_VERSION} (+https://github.com/pidailey/workflow)"
_COOKIE = "__Host-pidailey_workflow"
_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
_RUN = re.compile(r"[-a-zA-Z0-9_]{1,100}")
_STATES = frozenset(("pending", "claimed", "done", "blocked"))
_FORMATS = frozenset(DRAFT_FORMATS)
_EMAIL = re.compile(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+")
_ACCESS = frozenset(("none", "read_only", "full"))
_RESOURCE_BASIS = "Published Workers Free tier reference; billing plan not independently verified."
_DEPLOYMENT_SOURCES = frozenset(("api", "dashboard", "wrangler", "upload", "rollback", "deploy", "version", "Deployment"))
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
    return c.value, min(int(c["max-age"]), SESSION_TTL)



def _number(value):
    if value is None:
        return None
    if type(value) not in (int, float) or value < 0:
        raise ProtocolError("Invalid resource metric.")
    try:
        if not math.isfinite(value):
            raise ProtocolError("Invalid resource metric.")
    except OverflowError:
        raise ProtocolError("Invalid resource metric.") from None
    return value


def _timestamp(value):
    if value is None:
        return None
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}(?:T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:[.][0-9]{1,3})?)?Z)?", value
    ):
        raise ProtocolError("Invalid resource timestamp.")
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise ProtocolError("Invalid resource timestamp.") from None
    return value


def _boolean(value):
    if value is not None and type(value) is not bool:
        raise ProtocolError("Invalid resource flag.")
    return value


def _project(value, fields):
    if not isinstance(value, dict):
        raise ProtocolError("Invalid aggregate resource summary.")
    return {key: parse(value[key]) for key, parse in fields.items() if key in value}


def _numeric_fields(*names):
    return {name: _number for name in names}


def _metrics(value):
    return _project(value, _numeric_fields("requests", "errors", "subrequests", "cpuP50Ms", "cpuP99Ms"))


def _deployments(value):
    if not isinstance(value, list) or len(value) > 100:
        raise ProtocolError("Invalid deployment summary.")
    projected = []
    for row in value:
        item = _project(row, {"at": _timestamp})
        source = row.get("source")
        if not isinstance(source, str) or source not in _DEPLOYMENT_SOURCES:
            raise ProtocolError("Invalid deployment source.")
        item["source"] = source
        projected.append(item)
    return projected


def _limits(value):
    limits = _project(value, _numeric_fields(
        "requestsDaily", "workers", "d1ReadsDaily", "d1WritesDaily", "d1StorageBytes",
        "d1Databases", "d1SingleBytes", "cronTriggers", "cpuMs"
    ))
    if value.get("basis") != _RESOURCE_BASIS:
        raise ProtocolError("Unknown resource limit basis.")
    limits["basis"] = _RESOURCE_BASIS
    return limits


def _resource_summary(payload):
    status = payload.get("status")
    if status == "pending":
        # No verified recorded observations are available; never invent metrics.
        return {"status": "pending"}
    if status != "ok" or "checkedAt" not in payload or "syncedAt" not in payload:
        raise ProtocolError("Invalid resource summary status or timestamps.")
    result = _project(payload, {
        "checkedAt": _timestamp,
        "syncedAt": _timestamp,
        "window": lambda v: _project(v, {"start": _timestamp, "end": _timestamp, "todayUTC": _timestamp}),
        "workers": lambda v: _project(v, {"count": _number, "today": _metrics, "last24h": _metrics}),
        "d1": lambda v: _project(v, _numeric_fields("count", "storageBytes")),
        "deployments": _deployments,
        "cron": lambda v: _project(v, {"count": _number}),
        "build": lambda v: _project(v, {"has_reached_build_minutes_limit": _boolean, "build_minutes_refresh_on": _timestamp}),
        "limits": _limits,
    })
    result["status"] = "ok"
    return result


class WorkflowClient(RunLifecycleOperations, PipelineOperations, HandoffOperations, VisualQualityOperations):
    """A synchronous session with an in-memory cookie and no automatic retries.

    A custom origin must be an HTTPS host that you trust with your credentials.
    The default targets the existing Workflow portal, never the owner Console.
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
        self._session_expires_at = None

    def _discard_session(self):
        self._session = None
        self._session_expires_at = None

    def _restore_session(self, record):
        """Private CLI helper; the caller must verify the current workspace."""
        if (self.origin != DEFAULT_ORIGIN or self._session is not None
                or not isinstance(record, SessionRecord) or not record.valid()):
            raise ValueError("Invalid saved session")
        self._session = record.token
        self._session_expires_at = record.expires_at

    def _session_record(self):
        record = SessionRecord(self.origin, self._session, self._session_expires_at)
        return record if record.valid() else None

    @property
    def origin(self):
        """The fixed, trusted origin for this session."""
        return self._origin

    def _request(self, method, path, expected, *, body=None, authenticated=False, handoff_continuation=False, style_continuation=False):
        if handoff_continuation and (path != HANDOFF_PATH or method != "POST" or expected != 200
                or not authenticated or not isinstance(body, dict) or body.get("action") != "handoff-put"):
            raise ValueError("Invalid handoff continuation request.")
        if style_continuation and (path != VISUAL_QUALITY_PATH or method != "POST" or expected != 200
                or not authenticated or not isinstance(body, dict) or body.get("action") != "save-style"):
            raise ValueError("Invalid saved style continuation request.")
        headers = {"Accept": "application/json", "User-Agent": USER_AGENT}
        if method == "POST":
            headers["Origin"] = self.origin
        data = None
        if body is not None:
            try:
                # Pipeline fields are bounded in UTF-8 bytes by the server.
                # ASCII escaping can inflate valid non-ASCII reports past its body cap.
                data = json.dumps(body, ensure_ascii=not (path.startswith("/api/pipelines/") or path in ("/api/run-lifecycle", VISUAL_QUALITY_PATH)), separators=(",", ":")).encode("utf-8")
            except (TypeError, ValueError, UnicodeError):
                raise ValueError("Invalid request fields") from None
            if len(data) > (MAX_HANDOFF_JSON if path == HANDOFF_PATH else 131072 if path.startswith("/api/pipelines/") or path == "/api/run-lifecycle" else 4096):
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
                response_status = resp.status
                if response_status != expected and not ((handoff_continuation or style_continuation) and response_status == 202):
                    raise HTTPStatusError(response_status)
                if resp.headers.get_content_type() != "application/json":
                    raise ProtocolError("Expected a JSON response.")
                max_response = MAX_HANDOFF_JSON if path == HANDOFF_PATH else _MAX_RESPONSE
                raw = resp.read(max_response + 1)
                if len(raw) > max_response:
                    raise ProtocolError("Response exceeds the SDK size limit.")
                response_headers = resp.headers
        except error.HTTPError as exc:
            status = exc.code
            retry = exc.headers.get("Retry-After") if exc.headers else None
            exc.close()
            if 300 <= status < 400:
                raise ProtocolError("Redirects are disabled.") from None
            if method == "POST" and path == "/api/auth/email/start" and status == 401:
                raise InvalidCredentialsError(status) from None
            if method == "POST" and path == "/api/auth/email/verify" and status == 400:
                raise InvalidVerificationCodeError(status) from None
            if authenticated and status in (401, 403):
                self._discard_session()
                raise AuthenticationError(status) from None
            if status == 429:
                seconds = int(retry) if retry and retry.isascii() and retry.isdigit() and len(retry) <= 9 else None
                raise RateLimitError(status, seconds) from None
            raise HTTPStatusError(status) from None
        except error.URLError as exc:
            if isinstance(exc.reason, TimeoutError):
                raise RequestTimeoutError("Workflow request timed out.") from None
            raise TransportError("Unable to contact the Workflow portal.") from None
        except TimeoutError:
            raise RequestTimeoutError("Workflow request timed out.") from None
        except (HTTPException, OSError):
            raise TransportError("Unable to contact the Workflow portal.") from None
        try:
            def unique_pairs(pairs):
                result = {}
                for key, value in pairs:
                    if key in result:
                        raise ValueError("Duplicate response field")
                    result[key] = value
                return result
            result = json.loads(raw.decode("utf-8"), **({"object_pairs_hook": unique_pairs} if path in (HANDOFF_PATH, VISUAL_QUALITY_PATH, "/api/run-lifecycle") else {}))
        except (ValueError, UnicodeError, RecursionError):
            raise ProtocolError("Invalid JSON response.") from None
        if not isinstance(result, dict):
            raise ProtocolError("Expected an object response.")
        return (result, response_headers, response_status) if handoff_continuation or style_continuation else (result, response_headers)

    def readiness(self):
        """Check public email-code authentication availability."""
        payload, _ = self._request("GET", "/api/readiness", 200)
        if not isinstance(payload.get("emailCode"), bool):
            raise ProtocolError("Invalid readiness response.")
        return {"emailCode": payload["emailCode"]}

    def begin_login(self, email):
        """Request a six-digit code for an existing registered account.

        The SDK never registers an account or stores the supplied email. The
        server must acknowledge delivery to the exact normalized address.
        Authentication is incomplete until verify succeeds.
        """
        if not isinstance(email, str):
            raise ValueError("Invalid email")
        email = email.strip().lower()
        if (len(email) > 254 or not _EMAIL.fullmatch(email) or email.startswith(".")
                or ".." in email or email.split("@",1)[0].endswith(".")):
            raise ValueError("Invalid email")
        if self._session is not None:
            raise ValueError("Log out before starting another authentication.")
        payload, _ = self._request(
            "POST", "/api/auth/email/start", 202, body={"email": email}
        )
        if (payload.get("ok") is not True or not _token(payload.get("challenge"))
                or payload.get("email") != email
                or type(payload.get("expiresIn")) is not int or not 1 <= payload["expiresIn"] <= 600):
            raise ProtocolError("Invalid authentication challenge.")
        return {"challenge": payload["challenge"], "email": email, "expiresIn": payload["expiresIn"]}

    def verify(self, challenge, code):
        """Verify the user-supplied six-digit code and store the session in memory."""
        if not _token(challenge) or not isinstance(code, str) or not re.fullmatch(r"[0-9]{6}", code):
            raise ValueError("Expected a challenge and six-digit verification code")
        if self._session is not None:
            raise ValueError("Log out before verifying another authentication.")
        payload, headers = self._request(
            "POST", "/api/auth/email/verify", 200, body={"challenge": challenge, "code": code}
        )
        if payload.get("ok") is not True:
            raise ProtocolError("Invalid verification response.")
        self._session, age = _session_cookie(headers)
        self._session_expires_at = int(time.time()) + age

    def workspace(self):
        """Return account status, email, and the sanitized shared run summaries."""
        payload, _ = self._request("GET", "/api/workspace", 200, authenticated=True)
        status, email, rows = payload.get("status"), payload.get("email"), payload.get("runs")
        access = payload.get("access")
        owner = payload.get("can_admin_users", False)
        if type(owner) is not bool or owner and (status != "approved" or access != "full"):
            raise ProtocolError("Invalid approval authority projection.")
        capability = {"can_admin_users": owner} if "can_admin_users" in payload else {}
        if (status not in ("pending", "approved") or not isinstance(email, str)
                or not isinstance(rows, list) or not isinstance(access, str)
                or access not in _ACCESS):
            raise ProtocolError("Invalid workspace response or unsupported access contract.")
        if len(rows) > 100:
            raise ProtocolError("Workspace exceeds the portal run limit.")
        if status == "pending" or access == "none":
            if rows or (status == "pending" and access != "none"):
                raise ProtocolError("Restricted account returned unexpected run data or access.")
            return {"status": status, "access": access, "email": email, "runs": []}
        safe, seen_runs = [], set()
        for row in rows:
            if not isinstance(row, dict):
                raise ProtocolError("Invalid run summary.")
            name, fmt, steps = row.get("name"), row.get("format"), row.get("steps")
            if (not isinstance(name, str) or not _RUN.fullmatch(name) or name.startswith("draft-") or name in seen_runs
                    or not isinstance(fmt, str) or fmt not in _FORMATS
                    or not isinstance(steps, list)):
                raise ProtocolError("Invalid run summary.")
            version, revision = row.get("version"), row.get("revision")
            route = row.get("route")
            if (version == VIDEO_SCHEMA and route not in ("topic", "reference") or
                    version != VIDEO_SCHEMA and "route" in row):
                raise ProtocolError("Unsupported native workflow route.")
            expected = graph(fmt, version, route)
            fixed = fixed_agents(fmt, version, route)
            if not expected or len(steps) != len(expected) or not integer(revision, 1):
                raise ProtocolError("Unsupported run schema, run graph, or invalid revision.")
            seen_runs.add(name)
            seen_steps, projected = set(), []
            for step in steps:
                if not isinstance(step, dict):
                    raise ProtocolError("Invalid step summary.")
                sid, state = step.get("id"), step.get("state")
                if (not isinstance(sid, str) or sid not in expected or sid in seen_steps
                        or not isinstance(state, str) or state not in _STATES):
                    raise ProtocolError("Invalid step summary.")
                seen_steps.add(sid)
                item = {"id": sid, "state": state}
                agent = canonical_agent(step.get("agent"))
                required = fixed[sid]
                if step.get("required_agent") != required or agent not in (None, "Unassigned", required) and not (agent in MANUAL_AGENTS and step.get("assignment_mode") == "manual_external"):
                    raise ProtocolError("Invalid native assignment.")
                if not isinstance(step.get("deps"), list) or step["deps"] != list(expected[sid]):
                    raise ProtocolError("Invalid native lock dependencies.")
                item["required_agent"] = required
                # Required role is not a recorded assignment.
                item["agent"] = agent if agent in MANUAL_AGENTS else None
                item["deps"] = list(expected[sid])
                if agent in MANUAL_AGENTS and step.get("assignment_mode") == "manual_external":
                    item["assignment_mode"] = "manual_external"
                projected.append(item)
            # Only current native graphs are accepted. Include exact version
            # and, for Video V8, the explicitly selected production route.
            if seen_steps != set(expected):
                raise ProtocolError("Invalid run graph.")
            safe.append({"name": name, "format": fmt, "steps": projected, "revision": revision,
                         "version": version,
                         **({"route": route} if version == VIDEO_SCHEMA else {}),
                         **({"creator": creator_label(row)} if "creator" in row else {})})
        return {"status": status, "access": access, "email": email, "runs": safe, **capability}

    def _approved_workspace(self, *, full=False, owner=False):
        workspace = self.workspace()
        if workspace["status"] != "approved" or workspace["access"] == "none":
            raise AccessDeniedError(workspace["status"], workspace["access"])
        if full and workspace["access"] != "full":
            raise AccessDeniedError(workspace["status"], workspace["access"], full=True)
        if owner and workspace.get("can_admin_users") is not True:
            raise AccessDeniedError(workspace["status"], workspace["access"], owner=True)
        return workspace

    def list_runs(self):
        """Return current shared run summaries (Read only or Full access)."""
        return self._approved_workspace()["runs"]

    def assignments(self, name=None):
        """Return recorded AI assignments in the current approved run projection."""
        if name is not None and (not isinstance(name, str) or not _RUN.fullmatch(name)):
            raise ValueError("Invalid run name")
        return assignment_rows(self._approved_workspace(), name)

    def run_status(self, name):
        """Return a shared run summary, or None if not in the approved projection."""
        if not isinstance(name, str) or not _RUN.fullmatch(name):
            raise ValueError("Invalid run name")
        return next((r for r in self.list_runs() if r["name"] == name), None)

    def resources(self):
        """Return the current safe recorded aggregate resource summary (Full only).

        The role is checked fresh before this request and the server rechecks it
        independently. A pending resource snapshot is not a usage estimate.
        """
        self._approved_workspace(full=True)
        payload, _ = self._request("GET", "/api/resources", 200, authenticated=True)
        return _resource_summary(payload)

    def _plan_workspace(self, run, *, full=False):
        if not matches(PLAN_RUN, run) or (run.startswith("draft-") and run not in DRAFTS):
            raise ValueError("Invalid plan run name")
        workspace = self._approved_workspace(full=full)
        if run not in DRAFTS and not any(r["name"] == run for r in workspace["runs"]):
            raise ValueError("Run is not in the approved shared-run projection")
        return workspace

    def assignment_plan(self, run):
        """Read the account's own plan and exact live-source review, if any."""
        workspace = self._plan_workspace(run)
        data, _ = self._request("GET", "/api/assignment-plan?run=" + run, 200, authenticated=True)
        draft = draft_format(run)
        item = next((r for r in workspace["runs"] if r["name"] == run), None)
        schema = draft_version(run) if draft else item["version"]
        route = draft_route(run) if draft else item.get("route")
        return plan_projection(data, run, full=workspace["access"] == "full",
                               format=draft or item["format"], version=schema, route=route)

    def create_assignment_draft(self, format, *, confirmed=False, route=None):
        """Create/refresh a current private draft only, using the exact route."""

        if confirmed is not True:
            raise ValueError("Draft format and explicit confirmation required")
        run = new_draft_id(format, route=route)
        self._approved_workspace(full=True)
        data, _ = self._request("POST", "/api/assignment-blueprint?format=" + run.removeprefix("draft-"), 200,
                                body={"confirmed": True}, authenticated=True)
        return plan_projection(data, run, full=True, format=format, version=draft_version(run), route=draft_route(run))

    def assign_agent(self, run, assignment_id, agent_id, *, expected_plan_revision,
                     expected_source_revision, expected_source_review=None, confirmed=False):
        """Save a reviewed private shadow choice; never change canonical Git state."""
        agent_id = canonical_agent(agent_id)
        if (confirmed is not True or not isinstance(assignment_id, str) or assignment_id not in NATIVE_STEPS or
                not matches(PLAN_AGENT, agent_id) or not integer(expected_plan_revision) or
                not integer(expected_source_revision) or
                (expected_source_review is not None and
                 (run in DRAFTS or not matches(REVIEW, expected_source_review)))):
            raise ValueError("Invalid assignment or missing confirmation/revisions")
        workspace = self._plan_workspace(run, full=True)
        draft = draft_format(run)
        item = next((r for r in workspace["runs"] if r["name"] == run), None)
        fmt = draft or item["format"]
        schema = draft_version(run) if draft else item["version"]
        route = draft_route(run) if draft else item.get("route")
        if assignment_id not in graph(fmt, schema, route):
            raise ValueError("Assignment is not in this run graph")
        fixed = fixed_agents(fmt, schema, route)
        if agent_id not in ((fixed[assignment_id],) if draft else MANUAL_AGENTS):
            raise ValueError("Invalid agent choice for this assignment.")
        body = {"assignment_id": assignment_id, "agent_id": agent_id,
                "expected_plan_revision": expected_plan_revision,
                "expected_source_revision": expected_source_revision, "confirmed": True}
        if expected_source_review is not None:
            body["expected_source_review"] = expected_source_review
        data, _ = self._request("POST", "/api/assignment-plan?run=" + run, 200,
                                body=body, authenticated=True)
        return plan_projection(data, run, full=True, format=fmt, version=schema, route=route)

    def assign_live_agent(self, run, assignment_id, agent_id, *, expected_source_revision,
                          expected_source_review, confirmed=False):
        """Record or explicitly clear a pending canonical manual handoff.

        Re-use only the exact source revision and review returned by a reviewed
        assignment_plan. None explicitly clears; never dispatches or authorizes
        provider execution. Conflicts and unavailable publication are not retried.
        """
        agent_id = canonical_agent(agent_id)
        if (not matches(PLAN_RUN, run) or run.startswith("draft-") or
                confirmed is not True or not isinstance(assignment_id, str) or assignment_id not in NATIVE_STEPS or
                (agent_id is not None and agent_id not in MANUAL_AGENTS) or
                not integer(expected_source_revision, 1) or not matches(REVIEW, expected_source_review)):
            raise ValueError("Invalid live assignment or missing exact source review/confirmation")
        workspace = self._plan_workspace(run, full=True)
        item = next(r for r in workspace["runs"] if r["name"] == run)
        schema = item["version"]
        fmt, route = item["format"], item.get("route")
        if assignment_id not in graph(fmt, schema, route):
            raise ValueError("Assignment is not in this run graph")
        if item.get("revision", 0) > expected_source_revision:
            raise HTTPStatusError(409)
        body = {"assignment_id": assignment_id, "agent_id": agent_id, "confirmed": True,
                "expected_source_revision": expected_source_revision,
                "expected_source_review": expected_source_review}
        data, _ = self._request("POST", "/api/manual-assignment?run=" + run, 200,
                                body=body, authenticated=True)
        return manual_assignment_projection(data, assignment_id, agent_id, expected_source_revision)

    def list_users(self, status="all", *, after=None):
        """List all account states by default (verified Workflow owner only)."""
        if status not in ("pending", "all") or (after is not None and not matches(ACCOUNT_ID, after)):
            raise ValueError("Invalid user status or pagination cursor")
        self._approved_workspace(owner=True)
        path = "/api/users?status=" + status + ("&after=" + after if after is not None else "")
        data, _ = self._request("GET", path, 200, authenticated=True)
        return users_projection(data, status, after)

    def update_user(self, account_id, *, revision, action, access=None, confirmed=False):
        """Perform a single explicitly confirmed, revision-bound Workflow owner action.

        The server verifies the exact registered Workflow owner atomically. This does not modify
        Console credentials, canonical production approvals, or other grants.
        Restore re-enables a revoked account only; the old wire action
        approve remains solely as a compatible recovery alias.
        """
        if action == "restore":
            action = "approve"
        if (confirmed is not True or not matches(ACCOUNT_ID, account_id) or not integer(revision, 1) or
                action not in ("approve", "access", "revoke") or
                (action in ("approve", "access") and access not in ROLES) or
                (action == "revoke" and access is not None)):
            raise ValueError("Invalid user action, role or revision; explicit confirmation required")
        self._approved_workspace(owner=True)
        body = {"id": account_id, "revision": revision, "action": action, "confirmed": True}
        if action != "revoke":
            body["access"] = access
        data, _ = self._request("POST", "/api/users", 200, body=body, authenticated=True)
        return user_mutation_projection(data, action, access, revision)

    def logout(self):
        """End the server session; clear local session even if the request fails."""
        try:
            payload, _ = self._request("POST", "/api/auth/logout", 200, authenticated=True)
            if payload.get("ok") is not True:
                raise ProtocolError("Invalid logout response.")
        finally:
            self._discard_session()
