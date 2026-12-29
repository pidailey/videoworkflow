import json
import unittest
from unittest.mock import patch

from pidailey_workflow import local_models as lm
from pidailey_workflow.errors import AccessDeniedError, ProtocolError, TransportError


DIGEST = "a" * 64
MODEL = "qwen3.5:9b"


class Client:
    def __init__(self, role="owner"):
        self.role = role
        self.email = "fixture@example.test"
        self.calls = 0

    def workspace(self):
        self.calls += 1
        return {"status": "approved", "access": "full", "email": self.email,
                "platform_role": self.role, "capabilities": {
                    "use_workspace": True, "view_technical": self.role != "user",
                    "manage_technical": self.role != "user", "manage_admins": self.role == "owner"}}


class TestLocalModels(unittest.TestCase):
    def setUp(self):
        self.client = Client()
        self.calls = []
        self.cloud = True
        self.tag = {"name": MODEL, "model": MODEL, "size": 6_600_000_000, "digest": DIGEST}
        self.show = {"capabilities": ["completion", "vision"]}
        self.chat = {"model": MODEL, "done": True, "done_reason": "stop", "message": {"role": "assistant", "content": "A draft."},
                     "prompt_eval_count": 8, "eval_count": 5}
        self.request = patch.object(lm, "_request", side_effect=self.fake_request)
        self.request.start()
        self.addCleanup(self.request.stop)

    def fake_request(self, method, path, data=None, **kwargs):
        self.calls.append((method, path, data))
        if path == "/api/status":
            return {"cloud": {"disabled": self.cloud, "source": "config"}}
        if path == "/api/tags":
            return {"models": [self.tag]}
        if path == "/api/show":
            self.assertEqual(data, {"model": MODEL})
            return self.show
        if path == "/api/chat":
            self.assertEqual(kwargs, {"timeout": lm.GENERATION_TIMEOUT})
            self.assertEqual(data, {"model": MODEL, "stream": False, "messages": [{"role": "user", "content": "Draft a summary."}],
                                   "options": {"num_ctx": lm.CONTEXT, "num_predict": lm.MAX_OUTPUT}})
            return self.chat
        self.fail("Unexpected local endpoint")

    def status(self):
        return lm.local_model_status(self.client, MODEL, DIGEST)

    def generate(self):
        return lm.local_model_generate(self.client, MODEL, DIGEST, "Draft a summary.", confirmed=True)

    def test_status_and_generation(self):
        result = self.status()
        self.assertEqual(result["status"], "local_metadata_verified")
        self.assertFalse(result["inference_performed"])
        self.assertEqual(self.client.calls, 2)
        self.assertNotIn("fixture@example.test", json.dumps(result))
        result = self.generate()
        self.assertEqual(result["text"], "A draft.")
        self.assertTrue(result["inference_performed"])
        self.assertTrue(result["human_review_required"])
        self.assertEqual(result["usage"], {"input_tokens": 8, "output_tokens": 5})
        self.assertEqual([c[1] for c in self.calls].count("/api/chat"), 1)
        self.assertEqual(self.client.calls, 5)

    def test_authority_and_explicit_confirmation(self):
        for role in ("admin", "user"):
            self.client.role = role
            with self.assertRaises(AccessDeniedError):
                self.generate()
        self.client.role = "owner"
        with self.assertRaises(ValueError):
            lm.local_model_generate(self.client, MODEL, DIGEST, "Draft a summary.")
        with self.assertRaises(ValueError):
            lm.local_model_generate(self.client, MODEL, DIGEST, "x" * 4097, confirmed=True)
        with self.assertRaises(ValueError):
            lm.local_model_status(self.client, "gpt-oss:20b-cloud", DIGEST)
        with self.assertRaises(ValueError):
            lm.local_model_status(self.client, MODEL, "a" * 12)
        self.assertEqual(self.calls, [])

    def test_cloud_or_remote_identities_fail_before_prompt(self):
        self.cloud = False
        with self.assertRaises(ProtocolError):
            self.generate()
        self.cloud = True
        self.tag["remote_host"] = "https://example.test"
        with self.assertRaises(ProtocolError):
            self.generate()
        del self.tag["remote_host"]
        self.tag["digest"] = "b" * 64
        with self.assertRaises(ProtocolError):
            self.generate()
        self.tag["digest"] = DIGEST
        self.show["remote_model"] = "fixture"
        with self.assertRaises(ProtocolError):
            self.generate()
        self.assertNotIn("/api/chat", [c[1] for c in self.calls])

    def test_bad_generation_does_not_retry_or_execute_tools(self):
        self.chat["message"]["tool_calls"] = [{"function": {"name": "fixture"}}]
        with self.assertRaises(ProtocolError):
            self.generate()
        self.assertEqual([c[1] for c in self.calls].count("/api/chat"), 1)

    def test_authority_change_before_dispatch(self):
        old = self.client.workspace
        def changed():
            if self.client.calls:
                self.client.role = "admin"
            return old()
        self.client.workspace = changed
        with self.assertRaises(AccessDeniedError):
            self.generate()
        self.assertNotIn("/api/chat", [c[1] for c in self.calls])


class TestLoopbackTransport(unittest.TestCase):
    def test_fixed_transport_rejects_redirect(self):
        class Response:
            status = 302
        class Connection:
            sock = None
            def __init__(self, host, port, **kwargs):
                self_test.assertEqual((host, port), ("127.0.0.1", 11434))
            def request(self, method, path, *, body=None, headers=None):
                self_test.assertEqual((method, path), ("GET", "/api/status"))
                self_test.assertIsNone(body)
                self_test.assertNotIn("Authorization", headers)
                self_test.assertNotIn("Cookie", headers)
            def getresponse(self):
                return Response()
            def close(self):
                pass
        self_test = self
        with patch.object(lm.http.client, "HTTPConnection", side_effect=Connection) as transport:
            with self.assertRaises(TransportError):
                lm._request("GET", "/api/status")
            with self.assertRaises(ValueError):
                lm._request("POST", "/api/pull", {"model": MODEL})
            self.assertEqual(transport.call_count, 1)


if __name__ == "__main__":
    unittest.main()
