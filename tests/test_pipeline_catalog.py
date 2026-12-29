"""Ensure the domain catalog is complete, deterministic, and safe to stage."""
import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG = json.loads((ROOT / "pipelines/catalog.json").read_text(encoding="utf-8"))
IDS = "builder software research projects orchestration data-analysis security design marketing documents game-development support audio education e-commerce".split()
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


class CatalogTests(unittest.TestCase):
    def test_canonical_and_generated_parity(self):
        self.assertEqual(CATALOG["schemaVersion"], 1)
        self.assertEqual([p["id"] for p in CATALOG["pipelines"]], IDS)
        subprocess.run([sys.executable, str(ROOT / "scripts/generate-pipeline-catalog.py"), "--check"], check=True)

    def test_domain_folders_are_canonical_and_isolated(self):
        paths = {p.parent.name: p for p in (ROOT / "pipelines").glob("*/definition.json")}
        self.assertEqual(set(paths), set(IDS))
        for definition in CATALOG["pipelines"]:
            with self.subTest(pipeline=definition["id"]):
                source = json.loads(paths[definition["id"]].read_text(encoding="utf-8"))
                self.assertEqual(source, definition)
                # Dependencies may only target a stage in the same domain.
                members = {stage["id"] for stage in source["stages"]}
                for stage in source["stages"]:
                    self.assertTrue(set(stage["dependsOn"]) <= members)
        self.assertEqual(len({p["id"] for p in CATALOG["pipelines"]}), len(IDS))

    def test_publication_and_authorization_borders(self):
        p = {d["id"]: d for d in CATALOG["pipelines"]}
        for slug, gate_id in (("security", "approve"), ("marketing", "launch"), ("e-commerce", "approve"), ("support", "review"), ("audio", "approve")):
            stage = next(s for s in p[slug]["stages"] if s["id"] == gate_id)
            with self.subTest(domain=slug):
                self.assertTrue(stage["approvalRequired"])
                self.assertTrue(stage["dependsOn"])
        audio_production = next(s for s in p["audio"]["stages"] if s["id"] == "brief")
        self.assertIn("do not reproduce protected music", audio_production["deliverable"])
        security_scope = next(s for s in p["security"]["stages"] if s["id"] == "approve")
        self.assertIn("prohibit unauthorized access", security_scope["deliverable"])

    def test_definitions_are_distinct_and_valid(self):
        signatures = set()
        for definition in CATALOG["pipelines"]:
            self.assertEqual(set(definition), {"id", "label", "description", "objectiveLabel", "stages", "metrics", "inputFields"})
            for key in ["label", "description", "objectiveLabel"]:
                self.assertTrue(definition[key].strip())
            signatures.add(tuple(s["id"] for s in definition["stages"]))
            seen = set()
            for stage in definition["stages"]:
                self.assertEqual(set(stage), {"id", "label", "role", "deliverable", "dependsOn", "approvalRequired"})
                self.assertRegex(stage["id"], SLUG)
                self.assertNotIn(stage["id"], {"constructor", "prototype", "__proto__"})
                self.assertNotIn(stage["id"], seen)
                self.assertTrue(set(stage["dependsOn"]) <= seen, "dependencies must precede their dependent")
                self.assertIs(type(stage["approvalRequired"]), bool)
                self.assertTrue(all(stage[k].strip() for k in ("label", "role", "deliverable")))
                seen.add(stage["id"])
            self.assertGreaterEqual(len(seen), 4)
            self.assertEqual(len({f["id"] for f in definition["inputFields"]}), len(definition["inputFields"]))
            for field in definition["inputFields"]:
                self.assertRegex(field["id"], SLUG)
                self.assertNotIn(field["id"], {"constructor", "prototype", "__proto__"})
                self.assertIn(field["type"], {"text", "textarea", "url"})
                self.assertIs(type(field["required"]), bool)
            self.assertEqual({m["key"] for m in definition["metrics"]}, {"runs", "completed", "approvals"})
        self.assertEqual(len(signatures), len(IDS))

    def test_approved_consolidations_and_shopify_scaffold(self):
        p = {d["id"]: d for d in CATALOG["pipelines"]}
        retired = {"knowledge","business-intelligence","social-media","seo","localization","productivity"}
        self.assertEqual(len(p),15)
        self.assertTrue(retired.isdisjoint(p))
        expected = {
            "research": ("taxonomy","provenance","no external sharing without explicit owner approval"),
            "data-analysis": ("KPI","dashboard","reconcile"),
            "marketing": ("editorial calendar","SEO","no automatic publishing"),
            "documents": ("localized","terminology","sharing scope"),
            "projects": ("personal tasks","time blocks","no external communications"),
        }
        for slug, phrases in expected.items():
            text = " ".join(s["deliverable"] for s in p[slug]["stages"]).lower()
            for phrase in phrases:
                self.assertIn(phrase.lower(),text)
        commerce=p["e-commerce"]
        self.assertEqual([s["id"] for s in commerce["stages"]],["scope","audit","draft","qa","approve"])
        self.assertEqual(commerce["stages"][1]["label"],"Shopify store review")
        self.assertIn("authorized read-only Shopify",commerce["stages"][1]["deliverable"])
        self.assertIn("no automatic live publishing",commerce["stages"][-1]["deliverable"])
        self.assertTrue(commerce["stages"][-1]["approvalRequired"])
        self.assertEqual([(f["id"],f["required"]) for f in commerce["inputFields"]],[("brief",True),("constraints",True),("shopify-store",False)])

    def test_sensitive_work_is_gated(self):
        p = {d["id"]: d for d in CATALOG["pipelines"]}
        for slug in ("builder", "software", "projects", "orchestration", "security", "design", "marketing", "documents", "game-development", "support", "audio", "e-commerce"):
            self.assertTrue(any(s["approvalRequired"] for s in p[slug]["stages"]), slug)
        self.assertIn("defensive", p["security"]["description"].lower())
        self.assertTrue(any("no simulated" in s["deliverable"] for s in p["orchestration"]["stages"]))


if __name__ == "__main__":
    unittest.main()
