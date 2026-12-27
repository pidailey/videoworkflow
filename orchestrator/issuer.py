"""Private receipt issuer for canonical v5 assignment. No public endpoint.

Only a trusted server may supply the authority resolver and operator profile.
There is deliberately no default authority, provider, credential or CLI.
"""
import base64
import hmac
import json
import math
import os
from pathlib import Path
import re
import time

from pidailey import operations
from pidailey.store import instant
from scripts import assignment_policy as policy, workflow as wf


class IssuerDenied(ValueError):
    """Fixed non-sensitive failure; never send raw provider data to a browser."""


AUTH_EXTRA = {"access", "status", "confirmed", "account_revision",
              "selection_revision", "authorized_until"}
PROBE_FIELDS = {"agent", "model", "level", "steps", "tools", "at", "connected",
                "authorized", "remaining", "cost_usd"}


def _deny():
    raise IssuerDenied("Current administrator, selection, capability or source proof unavailable")


def _model(value):
    return (isinstance(value, str) and 0 < len(value) <= 180
            and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/+-]*", value) is not None)


def _strings(value):
    return (isinstance(value, list) and len(value) <= 100
            and all(isinstance(v, str) and 0 < len(v) <= 100 for v in value)
            and len(set(value)) == len(value))


def _route(profile, account, agent):
    """Only an explicitly approved account-specific per-agent adapter."""
    worker = "worker." + agent
    if (not isinstance(profile, dict) or profile.get("orchestration_account_id") != account
            or not isinstance(profile.get("channel"), str) or not profile["channel"]
            or not _strings(profile.get("workers")) or agent not in profile["workers"]
            or not isinstance(profile.get("adapters"), dict)
            or not isinstance(profile.get("issuer_models"), dict)):
        _deny()
    argv = profile["adapters"].get(worker)
    models = profile["issuer_models"].get(agent)
    if (not isinstance(argv, list) or not 1 <= len(argv) <= 32
            or any(not isinstance(x, str) or not x or len(x) > 4096 for x in argv)
            or not Path(argv[0]).is_absolute() or not _strings(models)
            or not models or not all(_model(x) for x in models)):
        _deny()
    return worker, tuple(argv), frozenset(models)


def _approval(resolver, scope, now):
    # Resolver must query live private account/session/plan/review/source data.
    # These are not user-supplied receipt claims and must never be reflected
    # from the incoming request. No cached authorization or default accepted.
    review = resolver(dict(scope))
    if (not isinstance(review, dict) or set(review) != set(scope) | AUTH_EXTRA
            or any(review[k] != value for k, value in scope.items())
            or review["access"] != "full" or review["status"] != "approved"
            or review["confirmed"] is not True
            or type(review["account_revision"]) is not int or review["account_revision"] < 1
            or type(review["selection_revision"]) is not int or review["selection_revision"] < 1
            or type(review["authorized_until"]) is not int or review["authorized_until"] <= now):
        _deny()
    return review


def _capability(profile, worker, route_models, run, sid, agent):
    # Reuse the existing local adapter protocol. Only the explicitly selected
    # agent is probed. A trusted adapter obtains current provider-side evidence;
    # browser fields, synthetic rows and unreviewed executables are not sources.
    row = operations.adapter(profile, worker, {"action": "probe", "agent": agent})
    cfg = profile.get("steps", {}).get(sid, {})
    if not isinstance(cfg, dict):
        _deny()
    level = cfg.get("level", "reasoning" if sid[:2] in
                    {"01", "02", "03", "04", "05", "06", "08", "11"} else "standard")
    units, tools = cfg.get("units", 1), cfg.get("tools", [])
    if (level not in ("standard", "reasoning") or not operations.available_units(units)
            or not _strings(tools) or not isinstance(row, dict) or set(row) != PROBE_FIELDS
            or row["agent"] != agent or row["connected"] is not True or row["authorized"] is not True
            or not _model(row["model"]) or row["model"] not in route_models
            or row["level"] not in ("standard", "reasoning")
            or (level == "reasoning" and row["level"] != "reasoning")
            or not _strings(row["steps"]) or sid not in row["steps"]
            or not set(row["steps"]) <= {s["id"] for s in run.wf["steps"]}
            or not _strings(row["tools"]) or not set(tools) <= set(row["tools"])
            or not operations.available_units(row["remaining"]) or row["remaining"] < units
            or type(row["cost_usd"]) not in (int, float) or row["cost_usd"] != 0):
        _deny()
    stamp = instant(row["at"]).timestamp()
    if not math.isfinite(stamp) or not 0 <= time.time() - stamp <= 300:
        _deny()
    return row, int(stamp + 300)


def _source(root, run_name, sid, agent, head, revision, quote):
    policy.checkout_head(root, head, run_name)
    run = wf.Run(root, run_name).load()
    if run.state["revision"] != revision or sid not in run.steps:
        _deny()
    # Both exact current canonical source and pending v5 layer are required.
    digest = policy.intent(run, sid, agent, head, quote)
    return run, digest


def _b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def issue_controller_receipt(*, root, run_name, step_id, agent_id, expected_head,
                             expected_revision, quote, profile, read_authorization):
    """Return private HMAC receipt to the trusted caller, never a browser.

    read_authorization(scope) must fetch current authenticated Full account,
    confirmed account-owned selection, exact separately reviewed native intent
    and canonical live head/revision. See ISSUER.md. The caller must keep the
    signing key/profiles private; this function is NOT a public credential or
    role bootstrap endpoint. The actual provider adapter and resolver are
    required trusted server integrations and currently unconfigured.
    """
    try:
        secret = os.environ.get("ORCHESTRATION_AUTH_SECRET", "")
        account = os.environ.get("ORCHESTRATION_ACCOUNT_ID", "")
        if (not policy.hex_value(secret, 64)
                or re.fullmatch(r"[A-Za-z0-9_-]{1,128}", account) is None
                or not callable(read_authorization)
                or not isinstance(run_name, str)
                or re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}", run_name) is None
                or type(expected_revision) is not int or expected_revision < 1
                or not isinstance(quote, str) or quote != quote.strip() or not 0 < len(quote) <= 4000):
            _deny()
        root = Path(root).resolve()
        run, digest = _source(root, run_name, step_id, agent_id, expected_head,
                              expected_revision, quote)
        scope = {"account_id": account, "run_id": run_name, "assignment_id": step_id,
                 "agent_id": agent_id, "source_head": expected_head,
                 "source_revision": expected_revision, "input_digest": digest,
                 "owner_quote_sha256": policy.hash_text(quote)}
        before = _approval(read_authorization, scope, int(time.time()))
        worker, argv, models = _route(profile, account, agent_id)
        route_policy = policy.digest(profile.get("steps", {}))
        row, fresh_until = _capability(profile, worker, models, run, step_id, agent_id)
        # Re-read exact canonical state and trusted approval after probe. Both
        # current admin membership and account plan/change revision are fenced.
        current, current_digest = _source(root, run_name, step_id, agent_id,
                                           expected_head, expected_revision, quote)
        if (current_digest != digest or _route(profile, account, agent_id) != (worker, argv, models)
                or policy.digest(profile.get("steps", {})) != route_policy):
            _deny()
        issued = int(time.time())
        after = _approval(read_authorization, scope, issued)
        if after != before:
            _deny()
        expiry = min(issued + 300, fresh_until, after["authorized_until"])
        if expiry <= issued:
            _deny()
        claim = {k: scope[k] for k in ("account_id", "run_id", "assignment_id", "agent_id",
                                       "source_head", "source_revision", "input_digest")}
        claim.update(aud=policy.AUDIENCE, selection_revision=after["selection_revision"],
                     capability_verified=True,
                     capability_digest=policy.digest({"scope": scope, "observation": row,
                         "account_revision": after["account_revision"],
                         "selection_revision": after["selection_revision"], "route_policy": route_policy}),
                     iat=issued, exp=expiry)
        if set(claim) != policy.FIELDS:
            _deny()
        payload = _b64(json.dumps(claim, separators=(",", ":"), ensure_ascii=False).encode())
        token = payload + b"." + _b64(hmac.digest(bytes.fromhex(secret), payload, "sha256"))
        if len(token) > 4200:
            _deny()
        return token.decode("ascii")
    except IssuerDenied:
        raise
    except Exception:
        # Never leak secret/config/adapter subprocess exceptions.
        raise IssuerDenied("Current administrator, selection, capability or source proof unavailable") from None
