"""Local provider adapters are explicitly configured by the operator, never by reports."""

import json
import math
from pathlib import Path
import subprocess
from scripts import workflow as wf
from .store import instant, now
from .packets import impact


def adapter(profile, name, request):
    if name == "analytics" and "analytics_export" in profile:
        data = wf.jload(Path(profile["analytics_export"]))
        if data["channel"] != profile["channel"]:
            raise ValueError("analytics channel mismatch")
        return [
            r
            for r in data["metrics"]
            if r["video"] == request["video"] and r["hours"] == request["hours"]
        ]
    if name == "artifact" and "synced_artifacts" in profile:
        a = request["artifact"]
        root = Path(profile["synced_artifacts"]).resolve(strict=True)
        run_folder = (root / request["run"]).resolve(strict=True)
        p = (run_folder / a["file"]).resolve(strict=True)
        if (
            not run_folder.is_relative_to(root)
            or not p.is_relative_to(run_folder)
            or not p.is_file()
        ):
            raise ValueError("outside synced folder")
        return dict(accessible=True, scope="local mirror", size=p.stat().st_size, sha256=wf.file_sha256(p))
    if name == "capabilities" and "workers" in profile:
        rows = []
        for agent in profile["workers"]:
            response = adapter(profile, "worker." + agent, {"action": "probe", "agent": agent})
            if response.get("agent") != agent:
                raise ValueError("wrong worker")
            rows.append(response)
        return rows
    argv = profile["adapters"][name]
    if not isinstance(argv, list) or not argv or not Path(argv[0]).is_absolute():
        raise ValueError("configure an absolute executable and arguments")
    result = subprocess.run(
        argv,
        input=json.dumps(dict(request, channel=profile["channel"])),
        capture_output=True,
        text=True,
        check=True,
        timeout=90,
    )
    data = json.loads(result.stdout)
    if data["channel"] != profile["channel"]:
        raise ValueError("wrong channel")
    return data["result"]


def check_health(run, probe, *, kinds=None):
    rows = []
    for a in run.arts["artifacts"]:
        if kinds is not None and a["type"] not in kinds:
            continue
        obs = {}
        try:
            obs = probe(a)
            if obs.get("accessible") is not True:
                status = "inaccessible"
            elif obs.get("expires") and instant(obs["expires"]) <= now():
                status = "expired"
            elif not a.get("verified") or not a.get("sha256") or not obs.get("sha256"):
                status = "unverified"
            elif obs["sha256"] != a["sha256"] or obs.get("size") != a["size"]:
                status = "changed"
            else:
                status = "ok"
        except (OSError, ValueError, KeyError, subprocess.SubprocessError):
            status = "unavailable"
        rows.append(dict(id=a["id"], type=a["type"], status=status, scope=obs.get("scope", "provider")))
    return rows


def available_units(value):
    """Require real finite positive provider execution units, not token estimates."""
    return type(value) in (int, float) and value > 0 and (
        type(value) is int or math.isfinite(value)
    )


def discover(profile):
    rows = adapter(profile, "capabilities", {"action": "probe"})
    return [
        r
        for r in rows
        if r.get("connected") is True
        and r.get("authorized") is True
        and 0 <= (now() - instant(r["at"])).total_seconds() <= 300
        and available_units(r.get("remaining"))
        and type(r.get("cost_usd")) in (int, float)
        and r["cost_usd"] == 0
    ]


def preflight(run, sid, profile, providers=(), health=(), directory=None):
    """Current native preflight is a manual, exact-gate readiness review.

    Explicit selected-agent capability issuance remains separate; this
    never discovers, queues or chooses an agent/provider on its own.
    """
    s=run.step(sid)
    errors=list(run.blockers(s))
    if run.st(s["id"])["state"] not in ("pending","claimed"):
        errors.append("not pending or claimed")
    if s["id"]==run.upload_step()["id"]:
        errors.append("manual final review handoff; agents do not publish")
    else:errors.append("manual external handoff")
    return dict(errors=errors,model=None,eligible_cover_for_owner_review=[])


def timeline(run):
    rows = []
    for row in run.inspect()["steps"]:
        step = run.st(row["step"])
        if step.get("claimed_at"):
            start = instant(step["claimed_at"])
            end = (
                instant(step["updated"])
                if step.get("updated") and step["state"] != "claimed"
                else now()
            )
            row["seconds"] = round(max(0, (end - start).total_seconds()))
        rows.append(row)
    changed = [
        sid
        for sid, s in run.steps.items()
        if run.st(sid).get("report_sha256")
        and (
            not (run.dir / s["report"]).exists()
            or wf.file_sha256(run.dir / s["report"]) != run.st(sid)["report_sha256"]
        )
    ]
    return dict(
        run=run.name,
        revision=run.state["revision"],
        steps=rows,
        ready=[s["id"] for s in run.available()],
        changed=changed,
        affected=impact(run, changed),
        completed=sum(r["state"]=="done" for r in rows),
    )


def dispatch(session, journal, profile, name, execute=False):
    """Read-only integrity check; every current native step is manual.

    Retain the status command without any autonomous provider probe, queue,
    or upload operation. A stale source still fails closed.
    """
    if profile["channel"] != journal.channel:raise ValueError("channel mismatch")
    with session.snapshot(name) as run:
        if timeline(run)["changed"]:raise ValueError("modified evidence, review impact")
        return []
