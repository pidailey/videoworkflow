"""Synthetic control records only. No video, provider or GitHub access."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from scripts import style_manifest as sm


def encoded(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":")).encode()


class StyleManifestTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.revision = "1" * 40
        self.report = "2" * 64
        self.ids, self.files = {}, {}
        catalog = {"schema": "pidailey.catalog.v1", "presets": {}}
        # Tiny synthetic control metadata, not real reference content.
        for kind, controls in (("style", {"palette": ["#000000", "#FFFFFF"]}), ("motion", {"beatSeconds": 1.0})):
            body = encoded({"schema": "pidailey." + kind + ".v1", "controls": controls})
            key = kind + "-" + hashlib.sha256(body).hexdigest()[:16]
            self.ids[kind] = key
            rel = "codevideo/" + ("styles" if kind == "style" else "motion") + "/learned/" + key + ".json"
            self.files[rel] = body
            catalog["presets"][key] = {"path": rel}
        self.files[sm.INDEX] = encoded(catalog)
        for name, data in self.files.items():
            p = self.root / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
        self.calls = []

    def tearDown(self):
        self.tmp.cleanup()

    def verifier(self, rev, paths):
        self.calls.append((rev, paths))
        self.assertEqual(rev, self.revision)
        self.assertEqual(set(paths), set(self.files))
        return {p: self.files[p] for p in paths}

    def build(self):
        return sm.build(self.root, self.ids, self.revision, self.report, self.verifier)

    def test_exact_publication_and_determinism(self):
        m = self.build()
        self.assertEqual(m, self.build())
        self.assertEqual(m["catalog_sha256"], hashlib.sha256(self.files[sm.INDEX]).hexdigest())
        self.assertEqual(m["revision"], self.revision)
        self.assertEqual(m["reference_report_sha256"], self.report)
        for k, row in m["records"].items():
            self.assertEqual(row["id"], self.ids[k])
            self.assertEqual(row["sha256"], hashlib.sha256(self.files[row["path"]]).hexdigest())
        self.assertEqual(sm.verify(self.root, m, self.ids, self.report), m["digest"])
        self.assertEqual(len(self.calls), 2)

    def test_unrelated_catalog_append_allowed(self):
        m = self.build()
        p = self.root / sm.INDEX
        current = json.loads(p.read_bytes())
        current["presets"]["style-" + "b" * 16] = {"path": "codevideo/styles/learned/other.json"}
        p.write_bytes(encoded(current))
        self.assertNotEqual(hashlib.sha256(p.read_bytes()).hexdigest(), m["catalog_sha256"])
        self.assertEqual(sm.verify(self.root, m, self.ids, self.report), m["digest"])
        self.assertEqual(self.build(), m, "historical catalog, not current appended bytes, is pinned")

    def test_missing_or_reindexed_record_denied(self):
        m = self.build()
        p = self.root / sm.INDEX
        catalog = json.loads(p.read_bytes())
        catalog["presets"][self.ids["style"]]["path"] = "codevideo/styles/learned/other.json"
        p.write_bytes(encoded(catalog))
        with self.assertRaisesRegex(ValueError, "substituted"):
            sm.verify(self.root, m, self.ids, self.report)
        p.write_bytes(self.files[sm.INDEX])
        (self.root / m["records"]["style"]["path"]).unlink()
        with self.assertRaises(ValueError):
            sm.verify(self.root, m, self.ids, self.report)

    def test_current_record_mutation_and_symlink_denied(self):
        m = self.build()
        p = self.root / m["records"]["style"]["path"]
        p.write_bytes(p.read_bytes() + b" ")
        with self.assertRaises(ValueError):
            sm.verify(self.root, m, self.ids, self.report)
        p.unlink()
        elsewhere = self.root / "elsewhere.json"
        elsewhere.write_bytes(self.files[m["records"]["style"]["path"]])
        p.symlink_to(elsewhere)
        with self.assertRaises(ValueError):
            sm.verify(self.root, m, self.ids, self.report)

    def test_fake_receipt_incomplete_history_and_wrong_report_denied(self):
        with self.assertRaises(ValueError):
            sm.build(self.root, self.ids, "0" * 40, self.report, self.verifier)
        with self.assertRaises(ValueError):
            sm.build(self.root, self.ids, self.revision, self.report, lambda rev, paths: {})
        # No live Git origin/ancestry is available in this synthetic temp root.
        with self.assertRaises(ValueError):
            sm.build(self.root, self.ids, self.revision, self.report)
        m = self.build()
        with self.assertRaises(ValueError):
            sm.verify(self.root, m, self.ids, "3" * 64)
        m["revision"] = "4" * 40
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            sm.verify(self.root, m, self.ids, self.report)

    def test_historical_record_and_catalog_tampering_denied(self):
        bad = dict(self.files)
        key = next(p for p in bad if "/learned/" in p)
        bad[key] += b" "
        with self.assertRaises(ValueError):
            sm.build(self.root, self.ids, self.revision, self.report, lambda *_: bad)
        bad = dict(self.files)
        bad[sm.INDEX] = b'{"schema":"pidailey.catalog.v1","presets":{},"presets":{}}'
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            sm.build(self.root, self.ids, self.revision, self.report, lambda *_: bad)
        m = self.build()
        m["records"]["style"]["sha256"] = m["records"]["style"]["sha256"][:16] + "f" * 48
        m["digest"] = sm._hash(sm._canonical({k:v for k,v in m.items() if k!="digest"}))
        with self.assertRaisesRegex(ValueError, "full SHA256 mismatch"):
            sm.verify(self.root, m, self.ids, self.report)


if __name__ == "__main__":
    unittest.main()
