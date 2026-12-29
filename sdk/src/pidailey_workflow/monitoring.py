"""Opt-in CLI telemetry. Send only fixed names, durations, exit codes and line numbers."""
import json
import os
import random
import re
import time
import urllib.request
import uuid


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def _send(match, operation, started, status, line, sampled):
    key, host, project = match.groups()
    endpoint = f"https://{host}/api/{project}/envelope/?sentry_version=7&sentry_key={key}"
    trace = {"trace_id": uuid.uuid4().hex, "span_id": uuid.uuid4().hex[:16],
             "op": "cli.command", "status": "internal_error" if status else "ok"}
    common = {"timestamp": time.time(), "platform": "python", "transaction": operation,
              "contexts": {"trace": trace}, "tags": {"exit_code": str(status)}}
    event_id = uuid.uuid4().hex
    items = [json.dumps({"event_id": event_id})]

    def add(kind, **fields):
        items.extend([json.dumps({"type": kind}), json.dumps({
            **common, **fields, "event_id": event_id,
        })])

    if status:
        location = f" at line {line}" if line else ""
        add("event", level="error", message=f"{operation} exited {status}{location}")
    elif sampled:
        add("transaction", type="transaction", start_timestamp=started, spans=[])
    body = ("\n".join(items) + "\n").encode()
    request = urllib.request.Request(endpoint, data=body,
                                    headers={"Content-Type": "application/x-sentry-envelope"})
    with urllib.request.build_opener(_NoRedirect()).open(request, timeout=1):
        pass


def monitored(run, operation, variable):
    match = re.fullmatch(r"https://([a-f0-9]{32})@(o\d+\.ingest\.(?:de|us)\.sentry\.io)/(\d+)",
                         os.getenv(variable, ""))
    if not match:
        return run()
    try:
        rate = float(os.getenv("PIDAILEY_SENTRY_TRACE_RATE", "0.01"))
    except ValueError:
        rate = 0.01
    sampled = random.random() < (rate if 0 <= rate <= 1 else 0.01)
    started = time.time()
    status, line = 0, None
    try:
        result = run()
        if isinstance(result, int) and result not in (0, 130):
            status = result
        return result
    except Exception as error:
        status = 1
        tb = error.__traceback__
        while tb:
            line = tb.tb_lineno
            tb = tb.tb_next
        raise
    finally:
        if status or sampled:
            try:
                _send(match, operation, started, status, line, sampled)
            except Exception:
                pass  # A monitoring outage must never alter an exit code.
