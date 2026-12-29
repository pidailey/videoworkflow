import json
import os
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch

monitor = runpy.run_path(str(Path(__file__).resolve().parents[1] /
                             "sdk/src/pidailey_workflow/monitoring.py"))["monitored"]


class MonitoringTest(unittest.TestCase):
    @patch("urllib.request.build_opener")
    def test_cli(self, opener):
        opener.return_value.open.side_effect = TimeoutError()
        dsn = "https://" + "a"*32 + "@o1.ingest.de.sentry.io/1"
        with patch.dict(os.environ, TEST_DSN=dsn, PIDAILEY_SENTRY_TRACE_RATE="0"):
            run = lambda fn: monitor(fn, "Workflow CLI", "TEST_DSN")
            self.assertEqual(run(lambda: 0), 0)
            opener.assert_not_called()
            self.assertEqual(run(lambda: 2), 2)
            with self.assertRaisesRegex(ValueError, "PRIVATE"):
                run(lambda: int("PRIVATE"))
            os.environ["PIDAILEY_SENTRY_TRACE_RATE"] = "1"
            self.assertEqual(run(lambda: 0), 0)
            os.environ["TEST_DSN"] = ""
            self.assertEqual(run(lambda: 1), 1)
        calls = opener.return_value.open.call_args_list
        self.assertEqual(len(calls), 3)
        for call, kind in zip(calls, ["event", "event", "transaction"]):
            body = call.args[0].data
            self.assertNotIn(b"PRIVATE", body)
            header, item, event = map(json.loads, body.splitlines())
            self.assertEqual(header["event_id"], event["event_id"])
            self.assertEqual(item["type"], kind)


if __name__ == "__main__":
    unittest.main()
