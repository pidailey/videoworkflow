"""Publish the exact committed main snapshot using the Actions checkout token.

The publisher has no Git writes, provider operations or exported CI artifacts.
The HMAC key is dedicated to snapshot ingestion and never sent to Git.
"""
import datetime as dt
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

from exact_snapshot import build

REPOSITORY = "pidailey/workflow"
REPOSITORIES = (REPOSITORY, "pidailey/videoworkflow")
REPOSITORY_ID = "1510420184"
OWNER_ID = "316597086"
REF = "refs/heads/main"
ENDPOINT = "https://console.pidailey.workers.dev/hooks/snapshot"
SECRET = "PIDAILEY_SNAPSHOT_SIGNING_KEY"
MAX_BODY = 500_000
SHA = re.compile(r"[0-9a-f]{40}\Z")
NUM = re.compile(r"[1-9][0-9]{0,19}\Z")


class PublishError(ValueError):
    pass


class Superseded(PublishError):
    pass


def context(env):
    if (env.get("GITHUB_REPOSITORY") not in REPOSITORIES
            or env.get("GITHUB_REPOSITORY_ID") != REPOSITORY_ID
            or env.get("GITHUB_REPOSITORY_OWNER_ID") != OWNER_ID
            or env.get("GITHUB_REF") != REF
            or env.get("GITHUB_EVENT_NAME") not in ("push", "workflow_dispatch")):
        raise PublishError("Snapshot publisher requires the canonical main workflow")
    head, run, attempt, sequence = (env.get(k, "") for k in (
        "GITHUB_SHA", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "GITHUB_RUN_NUMBER"))
    if (not SHA.fullmatch(head) or not NUM.fullmatch(run) or not NUM.fullmatch(attempt)
            or not NUM.fullmatch(sequence) or int(sequence) > 2**53 - 1):
        raise PublishError("Invalid immutable event context")
    return head, "gh-" + run + "-" + attempt, int(sequence)


def git(repo, *args):
    # Checkout has a repository-scoped GITHUB_TOKEN in local Git config for
    # read-only remote access. Never propagate the separate signing key.
    env = {k: v for k, v in os.environ.items() if k != SECRET and not k.startswith("GIT_")}
    env.update(GIT_NO_REPLACE_OBJECTS="1", GIT_TERMINAL_PROMPT="0",
               GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
               GIT_NO_LAZY_FETCH="1")
    try:
        result = subprocess.run(["git", "--no-replace-objects", "-C", str(repo), *args],
                                env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, check=True, timeout=12)
    except (OSError, subprocess.SubprocessError):
        raise PublishError("Cannot verify canonical main") from None
    if len(result.stdout) > 4096:
        raise PublishError("Invalid Git verification response")
    try:
        return result.stdout.decode("ascii").strip()
    except UnicodeError:
        raise PublishError("Invalid Git verification response") from None


def confirm_head(repo, head, command=git):
    if command(repo, "remote", "get-url", "origin") not in {
            "https://github.com/" + name + suffix for name in REPOSITORIES for suffix in ("", ".git")}:
        raise PublishError("Checkout origin is not canonical")
    if command(repo, "rev-parse", "--verify", "HEAD") != head:
        raise PublishError("Checkout differs from the event SHA")
    value = command(repo, "ls-remote", "--exit-code", "origin", REF)
    match = re.fullmatch(r"([0-9a-f]{40})\trefs/heads/main", value)
    if not match:
        raise PublishError("Invalid current main response")
    if match[1] != head:
        raise Superseded("Push superseded by a newer main")


def make_body(head, delivery, sequence, runs, now=None, *, generic=None, generic_complete=True):
    if type(sequence) is not int or not 1 <= sequence <= 2**53 - 1:
        raise PublishError("Snapshot sequence is invalid")
    if not isinstance(runs, list) or len(runs) > 50:
        raise PublishError("Snapshot run list exceeds safety bound")
    when = (now or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    stamp = when.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    value = {"schema": 1, "repository_id": int(REPOSITORY_ID), "owner_id": int(OWNER_ID),
             "ref": REF, "head": head, "observedAt": stamp, "delivery": delivery,
             "sequence": sequence, "runs": runs}
    if generic is not None:
        if not isinstance(generic, list) or len(generic) > 100:
            raise PublishError("Generic run list exceeds safety bound")
        value["generic"] = generic
        if generic_complete is False:
            value["genericComplete"] = False
        elif generic_complete is not True:
            raise PublishError("Generic completeness flag is invalid")
    try:
        body = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                          allow_nan=False).encode("utf-8")
    except (ValueError, TypeError, UnicodeError, RecursionError):
        raise PublishError("Snapshot cannot be safely encoded") from None
    if len(body) > MAX_BODY:
        raise PublishError("Snapshot exceeds ingress byte bound")
    return body


class RejectRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def send(body, secret, opener=None):
    if len(body) > MAX_BODY or len(secret) < 32:
        raise PublishError("Snapshot signing configuration is invalid")
    signature = "sha256=" + hmac.new(secret, body, hashlib.sha256).hexdigest()
    request = urllib.request.Request(ENDPOINT, data=body, method="POST",
                                    headers={"Content-Type": "application/json",
                                             "User-Agent": "PidaileyWorkflow/1.1.0",
                                             "X-Pidailey-Snapshot-Signature": signature})
    opener = opener or urllib.request.build_opener(RejectRedirect())
    try:
        with opener.open(request, timeout=8) as response:
            if response.status != 202:
                raise PublishError("Snapshot ingress did not acknowledge the request")
            reply = response.read(1025)
    except urllib.error.HTTPError as exc:
        # Do not echo any response text, especially a private projection or key.
        if exc.code >= 500 or exc.code == 429:
            return False
        raise PublishError("Snapshot ingress rejected the request") from None
    except (OSError, urllib.error.URLError):
        return False
    try:
        ack = json.loads(reply) if len(reply) <= 1024 else None
        if not isinstance(ack, dict) or set(ack) != {"ok", "queued"} or ack["ok"] is not True or ack["queued"] is not True:
            raise ValueError()
    except (ValueError, UnicodeError):
        raise PublishError("Snapshot ingress returned an invalid acknowledgement") from None
    return True


def utc_now():
    return dt.datetime.now(dt.timezone.utc)


def publish(repo, env, *, verifier=confirm_head, projector=build, sender=send, pause=time.sleep, clock=utc_now):
    head, delivery, sequence = context(env)
    secret = env.get(SECRET, "").encode("utf-8")
    if len(secret) < 32:
        raise PublishError("Dedicated snapshot signing secret is not configured")
    verifier(repo, head)
    candidate, _ = projector(repo, head)
    if candidate.get("commit") != head or not isinstance(candidate.get("snapshot"), dict):
        raise PublishError("Snapshot projection differs from event commit")
    # Race with another push: never publish the earlier head as an observation
    # of the newer main. Stamp immediately before the final remote check: a
    # slow older response cannot become newer than a later observation.
    observed = clock()
    verifier(repo, head)
    body = make_body(head, delivery, sequence, candidate["snapshot"].get("runs"), observed, generic=candidate["snapshot"].get("generic"), generic_complete=candidate["snapshot"].get("genericComplete", True))
    # Bounded retry is safe: same exact signed bytes and delivery ID. The
    # receiver deduplicates accepted deliveries. Recheck main before retry.
    if sender(body, secret):
        return
    pause(2)
    verifier(repo, head)
    if not sender(body, secret):
        raise PublishError("Snapshot delivery unavailable; retry workflow on current main")


def main():
    try:
        publish(Path.cwd(), os.environ)
        print("Current-main snapshot accepted for processing.")
        return 0
    except Superseded:
        print("Superseded checkout; newer main will publish its snapshot.")
        return 0
    except PublishError as exc:
        # Compiler-owned fixed diagnostics only; never echo provider bodies or keys.
        print("Snapshot publication failed: " + str(exc), file=sys.stderr)
        return 2
    except Exception:
        # Deliberately avoid displaying exceptions that may contain raw data.
        print("Snapshot publication failed; check checkout, configuration or ingress.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
