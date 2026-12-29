"""Network-free tests for the exact-main Actions publisher."""
import datetime as dt
import hashlib
import hmac
import io
import json
import unittest
import urllib.error
from pathlib import Path

import publish_snapshot as p

HEAD = "a" * 40
NEWER = "b" * 40
KEY = "fixture-not-a-real-key-" + "a" * 32
ENV = {
    "GITHUB_REPOSITORY": p.REPOSITORY,
    "GITHUB_REPOSITORY_ID": p.REPOSITORY_ID,
    "GITHUB_REPOSITORY_OWNER_ID": p.OWNER_ID,
    "GITHUB_REF": p.REF,
    "GITHUB_EVENT_NAME": "push",
    "GITHUB_SHA": HEAD,
    "GITHUB_RUN_ID": "123",
    "GITHUB_RUN_ATTEMPT": "2",
    "GITHUB_RUN_NUMBER": "42",
    p.SECRET: KEY,
}


class FakeResponse(io.BytesIO):
    status = 202


class Opener:
    def __init__(self, value=b'{"ok":true,"queued":true}'):
        self.value = value
        self.request = None

    def open(self, request, timeout):
        self.request = request
        if isinstance(self.value, Exception):
            raise self.value
        return FakeResponse(self.value)


class PublisherTests(unittest.TestCase):
    def run_publish(self, **kwargs):
        return p.publish(Path("."), ENV, **kwargs)

    def test_scope_event(self):
        self.assertEqual(p.context(ENV), (HEAD, "gh-123-2", 42))
        self.assertEqual(p.context({**ENV,"GITHUB_REPOSITORY":"pidailey/videoworkflow"}), (HEAD, "gh-123-2",42))
        for key, value in (("GITHUB_REPOSITORY", "other/repo"), ("GITHUB_REPOSITORY_ID", "0"),
                           ("GITHUB_REPOSITORY_OWNER_ID", "0"), ("GITHUB_REF", "refs/heads/dev"),
                           ("GITHUB_EVENT_NAME", "pull_request"), ("GITHUB_SHA", "a"),
                           ("GITHUB_RUN_ID", "01")):
            with self.subTest(key=key), self.assertRaises(p.PublishError):
                p.context({**ENV, key: value})

    def test_sequence_is_required_positive_safe_integer_and_rerun_stable(self):
        for value in ("", "0", "-1", "01", "1.0", "9007199254740992", "unverified"):
            with self.subTest(value=value), self.assertRaises(p.PublishError):
                p.context({**ENV, "GITHUB_RUN_NUMBER":value})
        without = dict(ENV)
        del without["GITHUB_RUN_NUMBER"]
        with self.assertRaises(p.PublishError):
            p.context(without)
        self.assertEqual(p.context({**ENV,"GITHUB_RUN_ATTEMPT":"3"}), (HEAD,"gh-123-3",42))
        self.assertEqual(p.context({**ENV,"GITHUB_RUN_NUMBER":"9007199254740991"})[2],2**53-1)
        for value in (None, True, 0, -1, "42", 1.0, 2**53):
            with self.subTest(value=value), self.assertRaises(p.PublishError):
                p.make_body(HEAD,"d",value,[])
        self.assertEqual(json.loads(p.make_body(HEAD,"d",2**53-1,[]))["sequence"],2**53-1)

    def test_confirm_exact_checkout_and_authoritative_main(self):
        answers = {"remote": "https://github.com/" + p.REPOSITORY, "rev-parse": HEAD,
                   "ls-remote": HEAD + "\t" + p.REF}
        command = lambda repo, arg, *rest: answers[arg]
        p.confirm_head(Path("."), HEAD, command)
        answers["ls-remote"] = NEWER + "\t" + p.REF
        with self.assertRaises(p.Superseded):
            p.confirm_head(Path("."), HEAD, command)
        answers["rev-parse"] = NEWER
        with self.assertRaises(p.PublishError):
            p.confirm_head(Path("."), HEAD, command)
        answers["rev-parse"] = HEAD
        answers["remote"] = "https://example.invalid/repo"
        with self.assertRaises(p.PublishError):
            p.confirm_head(Path("."), HEAD, command)

    def test_body_and_signature(self):
        now = dt.datetime(2026, 1, 2, 3, 4, 5, 678901, tzinfo=dt.timezone.utc)
        body = p.make_body(HEAD, "gh-123-2", 42, [], now)
        self.assertEqual(json.loads(body), {"schema": 1, "repository_id": 1510420184,
                                          "owner_id": 316597086, "ref": p.REF,
                                          "head": HEAD, "observedAt": "2026-01-02T03:04:05.678Z",
                                          "delivery": "gh-123-2", "sequence": 42, "runs": []})
        opener = Opener()
        self.assertTrue(p.send(body, KEY.encode(), opener))
        req = opener.request
        self.assertEqual(req.full_url, p.ENDPOINT)
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.get_header("User-agent"), "PidaileyWorkflow/1.1.0")
        self.assertEqual(req.data, body)
        self.assertEqual(req.get_header("X-pidailey-snapshot-signature"),
                         "sha256=" + hmac.new(KEY.encode(), body, hashlib.sha256).hexdigest())
        self.assertNotIn(KEY.encode(), body)
        self.assertIsNone(p.RejectRedirect().redirect_request(req, None, 302, "", {}, "https://other.invalid"))

    def test_optional_generic_observation_is_signed_and_bounded(self):
        now = dt.datetime(2026,1,2,tzinfo=dt.timezone.utc)
        generic = [{"pipeline":"builder","instance":"a"*64,"custom":True,"specs":[{"deps":[],"gate":True}],"events":[]}]
        body=p.make_body(HEAD,"d",42,[],now,generic=generic)
        self.assertEqual(json.loads(body)["generic"],generic)
        self.assertNotIn("generic",json.loads(p.make_body(HEAD,"d",42,[],now)))
        with self.assertRaises(p.PublishError):
            p.make_body(HEAD,"d",42,[],now,generic=[None]*101)

    def test_invalid_inputs_and_ack(self):
        for bad in (None, [None] * 51, [{"topic": "x" * p.MAX_BODY}], [{"duration": float("nan")}]):
            with self.subTest(bad=type(bad)), self.assertRaises(p.PublishError):
                p.make_body(HEAD, "d", 42, bad)
        body = p.make_body(HEAD, "d", 42, [])
        for ack in (b"{}", b'{"ok":1,"queued":true}', b"garbage", b"x" * 1025):
            with self.assertRaises(p.PublishError):
                p.send(body, KEY.encode(), Opener(ack))
        for status in (400, 403, 413):
            error = urllib.error.HTTPError(p.ENDPOINT, status, "redacted", {}, None)
            with self.assertRaises(p.PublishError):
                p.send(body, KEY.encode(), Opener(error))
        self.assertFalse(p.send(body, KEY.encode(), Opener(urllib.error.URLError("offline"))))

    def test_two_checks_before_send_and_exact_retry(self):
        events = []
        def verifier(repo, head):
            events.append(("verify", head))
        def projector(repo, head):
            events.append(("project", head))
            return {"commit": head, "snapshot": {"runs": []}}, b""
        bodies = []
        def sender(body, secret):
            events.append(("send", json.loads(body)["head"]))
            bodies.append(body)
            self.assertEqual(secret, KEY.encode())
            return len(bodies) == 2
        self.run_publish(verifier=verifier, projector=projector, sender=sender, pause=lambda _: None)
        self.assertEqual([x[0] for x in events], ["verify", "project", "verify", "send", "verify", "send"])
        self.assertEqual(bodies[0], bodies[1])

    def test_observation_stamp_precedes_slow_final_remote_check(self):
        early = dt.datetime(2026, 1, 2, 3, 4, 5, tzinfo=dt.timezone.utc)
        later = early + dt.timedelta(seconds=9)
        current = [early]
        events = []
        def verifier(repo, head):
            events.append("verify")
            if events.count("verify") == 2:
                current[0] = later
        def clock():
            events.append("clock")
            return current[0]
        def sender(body, secret):
            events.append("send")
            self.assertEqual(json.loads(body)["observedAt"], "2026-01-02T03:04:05.000Z")
            self.assertLess(json.loads(body)["observedAt"],
                            later.isoformat(timespec="milliseconds").replace("+00:00", "Z"))
            return True
        self.run_publish(verifier=verifier,
                         projector=lambda repo, head: ({"commit":head,"snapshot":{"runs":[]}},b""),
                         sender=sender, clock=clock)
        self.assertEqual(events, ["verify", "clock", "verify", "send"])

    def test_stale_after_projection_never_transmits(self):
        counts = [0]
        def verifier(repo, head):
            counts[0] += 1
            if counts[0] == 2:
                raise p.Superseded()
        with self.assertRaises(p.Superseded):
            self.run_publish(verifier=verifier,
                             projector=lambda repo, head: ({"commit": head, "snapshot": {"runs": []}}, b""),
                             sender=lambda *args: self.fail("unexpected transmission"))
        with self.assertRaises(p.PublishError):
            self.run_publish(verifier=lambda *args: None,
                             projector=lambda *args: ({"commit": NEWER, "snapshot": {"runs": []}}, b""),
                             sender=lambda *args: self.fail("unexpected transmission"))

    def test_missing_secret_never_reads_git(self):
        with self.assertRaises(p.PublishError):
            p.publish(Path("."), {**ENV, p.SECRET: ""}, verifier=lambda *a: self.fail("unexpected Git read"))


if __name__ == "__main__":
    unittest.main()
