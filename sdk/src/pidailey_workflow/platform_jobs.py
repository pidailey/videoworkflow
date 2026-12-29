"""Account-scoped deterministic services. A job is not a Video production run."""
import re
from datetime import datetime

from .account_tools import EMAIL, ID as ACCOUNT_ID, integer, matches
from .errors import AccessDeniedError, ProtocolError
from .platform_access import require

ROOT = "/api/platform"
SERVICE = re.compile(r"[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+")
STEP = re.compile(r"[a-z][a-z0-9_]{0,31}")
IDEMPOTENCY = re.compile(r"[A-Za-z0-9_-]{8,96}")
JOB_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
JOB_STATES = ("completed", "waiting_approval", "failed")
STEP_STATES = ("pending", "waiting_approval", "completed", "skipped", "failed")


def check(condition):
    if not condition:
        raise ProtocolError("Unexpected platform response.")


def timestamp(value):
    if not isinstance(value, str) or not value.endswith("Z") or len(value) > 32:
        return False
    try:
        datetime.fromisoformat(value[:-1] + "+00:00")
    except ValueError:
        return False
    return True


def trigger_record(raw, expected=None):
    check(isinstance(raw, dict) and matches(JOB_ID, raw.get("id"))
          and (expected is None or raw["id"] == expected) and integer(raw.get("revision"), 1)
          and raw.get("kind") in ("daily_utc", "webhook") and type(raw.get("enabled")) is bool
          and timestamp(raw.get("created_at")) and "next_due" in raw)
    if raw["kind"] == "daily_utc" and raw["enabled"]:
        check(timestamp(raw["next_due"]))
    else:
        check(raw["next_due"] is None)
    out = {k:raw[k] for k in ("id", "kind", "enabled", "revision", "created_at", "next_due")}
    if raw["kind"] == "webhook":
        check(raw.get("path") == ROOT + "/hooks/" + raw["id"])
        out["path"] = raw["path"]
    return out


def job_record(raw, *, detail, expected=None):
    check(isinstance(raw, dict) and matches(JOB_ID, raw.get("id"))
          and (expected is None or raw["id"] == expected) and integer(raw.get("revision"), 1)
          and raw.get("status") in JOB_STATES and timestamp(raw.get("created_at"))
          and raw.get("trigger") in ("manual", "schedule", "webhook"))
    out = {k: raw[k] for k in ("id", "status", "revision", "trigger", "created_at")}
    if "label" in raw:
        check(isinstance(raw["label"],str) and 0 < len(raw["label"]) <= 120)
        out["label"]=raw["label"]
    if "service" in raw:
        check(matches(SERVICE, raw["service"]))
        out["service"]=raw["service"]
    if detail:
        check(isinstance(raw.get("steps"), list) and 0 < len(raw["steps"]) <= 12 and "output" in raw)
        steps, seen = [], set()
        for step in raw["steps"]:
            check(isinstance(step, dict) and matches(STEP, step.get("id"))
                  and step["id"] not in seen and matches(SERVICE, step.get("service"))
                  and step.get("status") in STEP_STATES)
            seen.add(step["id"])
            steps.append({k: step[k] for k in ("id", "service", "status")})
        check(raw["status"] == "completed" or raw["output"] is None)
        out.update(steps=steps, output=raw["output"])
        if raw.get("error") is not None:
            check(isinstance(raw["error"], str) and len(raw["error"]) <= 512)
            out["error"] = raw["error"]
    return out


class PlatformJobs:
    def _platform_access(self, capability="use_workspace", *, write=False):
        workspace = self.workspace()
        require(workspace, capability)
        if write and workspace.get("access") != "full":
            raise AccessDeniedError(workspace.get("status"), workspace.get("access"), full=True)
        return workspace

    def services(self):
        """Read the live service catalog. Does not connect or call a model."""
        self._platform_access()
        data, _ = self._request("GET", ROOT + "/services", 200, authenticated=True)
        rows, triggers = data.get("services"), data.get("triggers")
        check(isinstance(rows, list) and len(rows) <= 256 and isinstance(triggers, list)
              and len(triggers) <= 32 and all(isinstance(t, str) and len(t) <= 64 for t in triggers))
        result, seen = [], set()
        for item in rows:
            check(isinstance(item, dict) and matches(SERVICE, item.get("id")) and item["id"] not in seen
                  and isinstance(item.get("label"), str) and isinstance(item.get("description"), str))
            seen.add(item["id"])
            result.append({k:item[k] for k in ("id", "label", "description", "input", "example") if k in item})
        flags = {}
        for key in ("can_run", "can_create_triggers"):
            if key in data:
                check(type(data[key]) is bool)
                flags[key] = data[key]
        return {"services": result, "triggers": list(triggers), **flags}

    def jobs(self):
        """List summaries for your account; inputs and output bodies are not listed."""
        self._platform_access()
        data, _ = self._request("GET", ROOT + "/jobs", 200, authenticated=True)
        check(isinstance(data.get("jobs"), list) and len(data["jobs"]) <= 512)
        rows = [job_record(row, detail=False) for row in data["jobs"]]
        check(len({row["id"] for row in rows}) == len(rows))
        return rows

    def job(self, job_id):
        if not matches(JOB_ID, job_id):
            raise ValueError("Invalid job ID")
        self._platform_access()
        data, _ = self._request("GET", ROOT + "/jobs/" + job_id, 200, authenticated=True)
        return job_record(data.get("job"), expected=job_id, detail=True)

    def _submit_job(self, body, key):
        if not matches(IDEMPOTENCY, key):
            raise ValueError("Use a stable 8–96 character request ID with letters, digits, _ or -.")
        self._platform_access(write=True)
        data, _ = self._request("POST", ROOT + "/jobs", (200, 201),
                                body={**body, "idempotency_key": key}, authenticated=True)
        check(type(data.get("replayed")) is bool)
        job = job_record(data.get("job"), detail=True)
        check(job["trigger"] == "manual")
        if "service" in body:
            check(len(job["steps"]) == 1 and job["steps"][0]["service"] == body["service"])
        else:
            check({(s["id"], s["service"]) for s in job["steps"]}
                  == {(s["id"], s["service"]) for s in body["steps"]})
        return {"job": job, "replayed": data["replayed"]}

    def run_service(self, service, value, *, idempotency_key, options=None):
        """Run a built-in service once. Reuse the same key and body after an uncertain response."""
        if not matches(SERVICE, service) or (options is not None and not isinstance(options, dict)):
            raise ValueError("Invalid service or options")
        return self._submit_job({"service": service, "input": value,
                                 **({"options": options} if options is not None else {})}, idempotency_key)

    def run_steps(self, steps, value, *, idempotency_key):
        """Run the server-validated graph with the supplied dependencies, conditions and gates."""
        if (not isinstance(steps, list) or not 0 < len(steps) <= 12 or
                any(not isinstance(s, dict) or not matches(STEP, s.get("id"))
                    or not matches(SERVICE, s.get("service")) for s in steps)
                or len({s["id"] for s in steps}) != len(steps)):
            raise ValueError("Invalid service graph")
        return self._submit_job({"steps": steps, "input": value}, idempotency_key)

    def approve_job_step(self, job_id, step_id, *, revision, confirmed=False):
        """Approve only this step at the reviewed revision. Never advances Video owner gates."""
        if (confirmed is not True or not matches(JOB_ID, job_id) or not matches(STEP, step_id)
                or not integer(revision, 1)):
            raise ValueError("Review and confirm the specific job step and revision")
        self._platform_access(write=True)
        data, _ = self._request("POST", ROOT + "/jobs/" + job_id + "/approve", 200,
                                body={"revision": revision, "step_id": step_id}, authenticated=True)
        job = job_record(data.get("job"), expected=job_id, detail=True)
        check(job["revision"] >= revision+1 and any(s["id"] == step_id and s["status"] in
              ("completed", "skipped", "failed") for s in job["steps"]))
        return job

    def triggers(self):
        """List private triggers; never returns a webhook secret."""
        self._platform_access()
        data, _ = self._request("GET", ROOT + "/triggers", 200, authenticated=True)
        check(isinstance(data.get("triggers"), list) and len(data["triggers"]) <= 128)
        rows = [trigger_record(r) for r in data["triggers"]]
        check(len({r["id"] for r in rows}) == len(rows))
        return rows

    def create_trigger(self, kind, value, *, idempotency_key, service=None, options=None,
                       steps=None, confirmed=False):
        """Create one private schedule or webhook. A NEW webhook returns its secret once; store it privately."""
        if (confirmed is not True or kind not in ("daily_utc", "webhook") or not matches(IDEMPOTENCY, idempotency_key)
                or (service is None) == (steps is None) or service is not None and not matches(SERVICE, service)
                or (options is not None and (steps is not None or not isinstance(options, dict)))
                or (steps is not None and (not isinstance(steps, list) or not 0 < len(steps) <= 12))):
            raise ValueError("Choose and confirm a service or step graph for this trigger")
        self._platform_access(write=True)
        body = {"kind": kind, "input": value, "idempotency_key": idempotency_key,
                **({"service":service} if service is not None else {"steps":steps}),
                **({"options":options} if options is not None else {})}
        data, _ = self._request("POST", ROOT + "/triggers", (200, 201), body=body, authenticated=True)
        item = trigger_record(data.get("trigger"))
        check(item["kind"] == kind and type(data.get("replayed")) is bool)
        result = {"trigger": item, "replayed": data["replayed"]}
        if kind == "webhook" and not data["replayed"]:
            check(isinstance(data.get("signing_secret"), str) and
                  re.fullmatch(r"whsec_[A-Za-z0-9+/]{43}=", data["signing_secret"]))
            result["signing_secret"] = data["signing_secret"]
        return result

    def disable_trigger(self, trigger_id, *, revision, confirmed=False):
        if confirmed is not True or not matches(JOB_ID, trigger_id) or not integer(revision, 1):
            raise ValueError("Review and confirm the exact trigger and revision")
        self._platform_access(write=True)
        data, _ = self._request("POST", ROOT + "/triggers/" + trigger_id + "/disable", 200,
                                body={"revision":revision}, authenticated=True)
        item = trigger_record(data.get("trigger"), expected=trigger_id)
        check(not item["enabled"] and item["revision"] == revision + 1)
        return item

    def platform_admins(self, *, after=None):
        """Owner-only account directory for administrator appointments; not workflow run ownership."""
        if after is not None and not matches(ACCOUNT_ID, after):
            raise ValueError("Invalid account cursor")
        self._platform_access("manage_admins")
        data, _ = self._request("GET", ROOT + "/admins" + ("?after=" + after if after else ""),
                                200, authenticated=True)
        rows, cursor = data.get("accounts"), data.get("next")
        check(isinstance(rows, list) and len(rows) <= 256 and "next" in data and
              (cursor is None or matches(ACCOUNT_ID, cursor) and cursor != after))
        result, seen = [], set()
        for row in rows:
            check(isinstance(row, dict) and matches(ACCOUNT_ID, row.get("id")) and row["id"] not in seen
                  and matches(EMAIL, row.get("email")) and row.get("platform_role") in ("user","admin","owner")
                  and integer(row.get("revision")))
            seen.add(row["id"])
            result.append({k:row[k] for k in ("id","email","platform_role","revision")})
        return {"accounts":result, "next":cursor}

    def set_platform_role(self, account_id, role, *, expected_revision, confirmed=False):
        """The verified Owner may appoint/remove Admins. This never grants run ownership."""
        if (confirmed is not True or not matches(ACCOUNT_ID, account_id)
                or role not in ("user","admin") or not integer(expected_revision)):
            raise ValueError("Confirm the account, User/Admin role and its reviewed revision")
        self._platform_access("manage_admins")
        data, _ = self._request("POST", ROOT + "/admins", 200, authenticated=True, body={
            "account_id":account_id, "role":role, "expected_revision":expected_revision,"confirmed":True})
        check(data.get("ok") is True and data.get("platform_role") == role and
              integer(data.get("revision")) and data["revision"] == expected_revision+1)
        return {"ok":True, "platform_role":role, "revision": data["revision"]}
