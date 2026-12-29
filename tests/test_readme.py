"""Keep installation and workflow resources reachable from the root README."""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
README = (ROOT / "README.md").read_text(encoding="utf-8")
INDEX = (ROOT / "docs/resource-directory.md").read_text(encoding="utf-8")
LINKS = set(re.findall(r"\]\(([^)\n]+)\)", README))
INDEX_LINKS = {url.removeprefix("../") for url in re.findall(r"\]\(([^)\n]+)\)", INDEX)}
RESOURCE_LINKS = LINKS | INDEX_LINKS


class ReadmeTests(unittest.TestCase):
    def test_local_files_and_sections(self):
        for url in sorted(RESOURCE_LINKS):
            if url.startswith("https://"):
                continue
            with self.subTest(link=url):
                name, _, anchor = url.partition("#")
                path = ROOT / (name or "README.md")
                self.assertTrue(path.exists(), url)
                if anchor:
                    headings = re.findall(
                        r"^#{1,6} (.+)$", path.read_text(encoding="utf-8"), re.MULTILINE
                    )
                    slugs = {
                        re.sub(r"[^\w -]", "", h.strip().lower()).replace(" ", "-")
                        for h in headings
                    }
                    self.assertIn(anchor, slugs)

    def test_current_native_roles_and_docs(self):
        from scripts.cards import card, AGENTS
        graph = json.loads((ROOT / "workflow.json").read_text())
        self.assertEqual(graph["schema"], "pidailey.native.formats.v1")
        self.assertFalse(list((ROOT / "roles").glob("[0-9][0-9]-*.md")))
        for name in AGENTS:
            self.assertEqual((ROOT / "agents" / f"{name}.md").read_text(), card(graph, name))
        for path in [ROOT / "README.md", ROOT / "AGENTS.md", *ROOT.glob("agents/*.md"),
                     *ROOT.glob("docs/*.md"), *ROOT.glob("orchestrator/*.md"),
                     *ROOT.glob("templates/*/README.md"), *ROOT.glob("roles/**/*.md"),
                     ROOT / "codevideo/README.md", ROOT / "codevideo/presets/README.md",
                     ROOT / "skills/short/SKILL.md"]:
            self.assertNotRegex(path.read_text(), r"(?i)\bv6\b|roles/[0-9]{2}-|01 Intake before 02 Research", path)

    def test_retired_render_routes_and_cosmetic_card_absent(self):
        for name in ("docs/colab.md","scripts/colab.sh","notebooks/colab_render.ipynb",
                     "pidailey/colab_runtime.py","references/render-status-card.html"):
            self.assertFalse((ROOT / name).exists(), name)
        paths = [ROOT / "README.md", ROOT / "AGENTS.md", *ROOT.glob("agents/*.md"),
                 *ROOT.glob("docs/*.md"), *ROOT.glob("orchestrator/*.md"),
                 *ROOT.glob("roles/**/*.md"), *ROOT.glob("templates/*/README.md"),
                 ROOT / "skills/short/SKILL.md"]
        for path in paths:
            self.assertNotRegex(path.read_text(), r"(?i)colab|render-status-card|render status card|matching (?:configured )?status card|backend card|GPU connected", path)

    def test_installation_directory(self):
        # Index stable resources. Generated run reports and new individual
        # presets belong in their run folder and catalog respectively.
        patterns = (
            "*.md",
            "agents/*.md",
            "docs/*.md",
            "roles/*.md",
            "references/*.md",
            "*/README.md",
            "templates/*/README.md",
            "skills/*/SKILL.md",
            "skills/*/assets/*.md",
            "skills/*/references/*.md",
            "scripts/*.py",
            "scripts/*.sh",
            "codevideo/*.py",
            "codevideo/*.mjs",
            "codevideo/*/*.md",
            "codevideo/*/*.py",
            "codevideo/*/*.mjs",
            "codevideo/*/*.json",
        )
        required = {
            p.relative_to(ROOT).as_posix()
            for pattern in patterns
            for p in ROOT.glob(pattern)
            if p.name != "README.md" or p.parent != ROOT
        }
        required.update(
            {"workflow.json", "scripts/deps.json", "assets/Pidailey-logo.png.b64"}
        )
        index = json.loads((ROOT / "codevideo/presets/index.json").read_text())
        required.update(
            index["presets"][key]["path"] for key in index["defaults"].values()
        )
        self.assertEqual(sorted(required - RESOURCE_LINKS), [])
        for path in [ROOT / "AGENTS.md", *ROOT.glob("agents/*.md")]:
            self.assertIn("README.md#fresh-install", path.read_text(), path.name)
