"""Exercise the bounded canonical pipeline schema at its SDK boundary."""
import hashlib
import json
import unittest

from pidailey_workflow import ProtocolError, WorkflowClient
from test_client import MockOpener, Response, DEFAULT_ORIGIN
from test_pipelines_sdk import FULL, HEAD, state, mutation


def custom_definition():
    return {
        "id": "custom-" + "x" * 57, "label": "L" * 2000,
        "description": "D" * 2000, "objectiveLabel": "O" * 2000,
        # Canonical DAGs do not require topological serialization order.
        "stages": [
            {"id": "review", "label": "R" * 4000, "role": "R" * 4000,
             "deliverable": "D" * 4000, "dependsOn": ["scope"], "approvalRequired": True},
            {"id": "scope", "label": "Scope", "role": "Analyst",
             "deliverable": "Outline", "dependsOn": [], "approvalRequired": True},
        ],
        "metrics": [{"key": f"m{i}", "label": "M" * 20} for i in range(24)],
        "inputFields": [
            {"id": "brief", "label": "Brief", "required": True, "type": "textarea"},
            {"id": "reference", "label": "Reference", "required": False, "type": "url"},
        ],
    }


def custom_state(d, inputs, quote="Public approval"):
    return {
        "schema": 1, "pipeline": "builder", "run": "example", "revision": 1,
        "objective": "Public objective", "inputs": inputs, "definition": d,
        "definition_sha256": hashlib.sha256(json.dumps(
            d, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest(),
        "steps": {s["id"]: {"agent": None, "state": "pending"} for s in d["stages"]},
        "approvals": {}, "events": [{"revision": 1, "action": "create", "quote": quote}],
    }


class CanonicalContractTests(unittest.TestCase):
    def client(self, *responses):
        opener = MockOpener(*responses)
        return WorkflowClient(_opener=opener), opener

    def test_custom_dag_limits_and_inert_http_input(self):
        d = custom_definition()
        inputs = {"brief": "অ" * 4000, "reference": "http://example.invalid/brief"}
        quote = "Create builder/example"
        payload = {"state": custom_state(d, inputs, quote),
                   "publication": "committed", "execution_authorized": False, "source_head": "b"*40,
                   "action":"create","pipeline":"builder","run":"example","revision":1,"drive_pending":False,"creation_instance":"d"*32}
        c, o = self.client(Response(FULL), Response(payload), Response(FULL), Response(payload))
        result = c.create_pipeline_run("builder", "example", "Public objective", inputs, quote,
                                       definition=d, expected_head=HEAD, confirmed=True, public_safe=True)
        self.assertEqual(result["state"]["definition"], d)
        self.assertEqual(c.pipeline_run("builder", "example")["state"]["inputs"], inputs)
        self.assertNotIn("quote", result["state"]["events"][0])
        self.assertEqual([r.full_url for r, _ in o.calls],
                         [DEFAULT_ORIGIN + p for p in ("/api/workspace","/api/run-lifecycle","/api/workspace","/api/pipelines/builder/example")])
        self.assertEqual(json.loads(o.calls[1][0].data)["inputs"], inputs)

    def test_reject_invalid_dag_and_input_before_request(self):
        cases = []
        for dependencies in (["review"], ["missing"], ["scope", "scope"]):
            d = custom_definition()
            d["stages"][1]["dependsOn"] = dependencies
            cases.append((d, {"brief": "B"}))
        d = custom_definition()
        d["metrics"].append({"key": "extra", "label": "Extra"})
        cases.append((d, {"brief": "B"}))
        for inputs in ({"brief": "অ" * 4001}, {"brief": "B", "reference": "http://u:p@example.invalid/"},
                       {"brief": "B", "reference": "file:///secret"},
                       {"brief": "B", "reference": "   "}, {"brief": "bad\x00value"},
                       {"brief": "\ud800"}):
            cases.append((custom_definition(), inputs))
        for d, inputs in cases:
            c, o = self.client()
            with self.assertRaises(ValueError):
                c.create_pipeline_run("builder", "example", "O", inputs, "Q",
                                      definition=d, expected_head=HEAD, confirmed=True, public_safe=True)
            self.assertFalse(o.calls)

    def test_max_unicode_report_uses_utf8_and_preserves_verified_digest(self):
        # Bengali BMP characters occupy 3 UTF-8 bytes but six escaped bytes.
        # The old ASCII encoding inflated this valid report past 131,072 bytes.
        report = "অ" * 21845 + "X"
        self.assertEqual(len(report.encode()), 65536)
        self.assertGreater(len(json.dumps({"report": report, "action": "complete"}).encode()), 131072)
        c, o = self.client(Response(FULL), mutation(5, agent="ChatGPT", approved=True, status="done", report=report))
        result = c.complete_pipeline_step("research", "example", "scope", "ChatGPT", report,
                                          expected_revision=4, public_safe=True, confirmed=True)
        request_body = o.calls[-1][0].data
        self.assertLessEqual(len(request_body), 131072)
        self.assertEqual(json.loads(request_body)["report"], report)
        self.assertEqual(result["state"]["steps"]["scope"]["report_sha256"], hashlib.sha256(report.encode()).hexdigest())
        self.assertFalse(result["execution_authorized"])
        c, o = self.client()
        with self.assertRaises(ValueError):
            c.complete_pipeline_step("research", "example", "scope", "ChatGPT", report + "X",
                                     expected_revision=4, public_safe=True, confirmed=True)
        self.assertFalse(o.calls)

    def test_read_rejects_cycle_despite_valid_pin(self):
        d = custom_definition()
        d["stages"][1]["dependsOn"] = ["review"]
        c, _ = self.client(Response(FULL), Response({"state": custom_state(d, {"brief": "B"}), "source_head": HEAD}))
        with self.assertRaises(ProtocolError):
            c.pipeline_run("builder", "example")

    def test_quality_projection_accepts_canonical_stage_text(self):
        c, _ = self.client(Response(FULL), Response({
            "pipeline": "builder", "run": "example", "view": "quality", "revision": 1,
            "source_head": HEAD, "data": {"gates": [], "reports": [],
                    "criteria": [{"step": "scope", "role": "R" * 4000, "deliverable": "D" * 4000}]},
        }))
        result = c.pipeline_view("builder", "example", "quality")
        self.assertEqual(len(result["data"]["criteria"][0]["deliverable"]), 4000)


if __name__ == "__main__":
    unittest.main()
