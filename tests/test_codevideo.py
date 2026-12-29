import contextlib
import io
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from codevideo.analysis.rea import summarize
from scripts import workflow as wf

ROOT = Path(__file__).resolve().parents[1]


class CodeVideo(unittest.TestCase):
    def test_analysis_allowlist(self):
        data = {
            "schema": "rea_video.breakdown.v1",
            "source": dict(width=1080, height=1920, fps=30, duration=3, path="PRIVATE"),
            "shots": [
                dict(start=0, end=1, features=dict(luma=20, moving_pair_ratio=0.8)),
                dict(
                    start=1, end=3, text="PRIVATE", features=dict(dup_ratio="PRIVATE")
                ),
            ],
        }
        result = summarize(data)
        self.assertNotIn("PRIVATE", json.dumps(result))
        self.assertEqual(result["detected_length_s"]["median"], 1.5)
        self.assertEqual(
            result["shot_feature_medians"]["moving_pair_ratio"]["shots"], 1
        )
        self.assertTrue(result["review_required"])
        for start in (float("nan"), -1, 0, 1.2, 3):
            data["shots"][1]["start"] = start
            with self.assertRaises(ValueError):
                summarize(data)

    def test_style_and_routing(self):
        style = json.loads((ROOT / "codevideo/styles/ink.json").read_text())
        self.assertEqual(style["fps"], 30)
        self.assertEqual(style["design"], {"short": [540, 960], "video": [960, 540]})

        # Resolve the real current-format graph. All reference-based production
        # must receive the reference and narration handoff; topic projects need
        # the original storyboard and verified narration before render.
        for version, route in ((7, None), (8, "reference")):
            with self.subTest(version=version, route=route):
                steps = {s["id"]: s for s in wf.definition(ROOT, version, route)["steps"]}
                self.assertNotIn("optional", steps["01-reference"])
                self.assertEqual(steps["01-reference"]["deps"], [])
                self.assertEqual(steps["02-voiceover"]["deps"], ["01-reference"])
                self.assertIn("01-reference:full", steps["02-voiceover"]["inputs"])
                self.assertEqual(steps["03-production"]["deps"], ["02-voiceover"])
                self.assertIn("01-reference:full", steps["03-production"]["inputs"])
                self.assertIn("02-voiceover:full", steps["03-production"]["inputs"])
                self.assertEqual(steps["03-production"]["gate"], "render")
                self.assertIn("final_video", steps["03-production"]["produces"])
                self.assertEqual(steps["04-upload"]["deps"], ["03-production"])
                self.assertIn("03-production:full", steps["04-upload"]["inputs"])
                self.assertEqual(steps["04-upload"]["needs"], ["final_video"])
                self.assertEqual(steps["04-upload"]["gate"], "final")

        steps = {s["id"]: s for s in wf.definition(ROOT, 8, "topic")["steps"]}
        self.assertEqual(steps["02-storyboard"]["deps"], ["01-research"])
        self.assertIn("01-research:full", steps["02-storyboard"]["inputs"])
        self.assertEqual(steps["03-voiceover"]["deps"], ["02-storyboard"])
        self.assertIn("02-storyboard:full", steps["03-voiceover"]["inputs"])
        self.assertEqual(steps["04-assembly"]["deps"], ["03-voiceover"])
        self.assertEqual(steps["04-assembly"]["needs"], ["narration_takes"])
        self.assertIn("02-storyboard:full", steps["04-assembly"]["inputs"])
        self.assertIn("03-voiceover:full", steps["04-assembly"]["inputs"])
        self.assertEqual(steps["05-render"]["deps"], ["04-assembly"])
        self.assertIn("04-assembly:full", steps["05-render"]["inputs"])
        self.assertEqual(steps["05-render"]["needs"], ["narration", "timestamps"])
        self.assertEqual(steps["05-render"]["gate"], "render")
        self.assertEqual(steps["06-upload"]["deps"], ["05-render"])
        self.assertIn("05-render:full", steps["06-upload"]["inputs"])
        self.assertEqual(steps["06-upload"]["gate"], "final")

        # Exercise the actual controller, not retired graph documentation notes.
        # Synthetic runs only, in a temporary local fixture with exact presets.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copyfile(ROOT / "workflow.json", root / "workflow.json")
            shutil.copytree(ROOT / "codevideo", root / "codevideo")
            defaults = wf.jload(root / "codevideo/presets/index.json")["defaults"]

            def init(fmt, name, *flags):
                with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()) as err:
                    rc = wf.main(["--root", directory, "init", "--run", name,
                                  "--format", fmt, "--topic", "Synthetic seed",
                                  "--owner-authorized", "--quote", "Synthetic test only", *flags])
                return rc, err.getvalue()

            for fmt, version in (("short", 7), ("video", 8)):
                with self.subTest(format=fmt):
                    rc, error = init(fmt, fmt, "--direction", "default")
                    self.assertEqual(rc, 0, error)
                    run = wf.Run(root, fmt).load()
                    self.assertEqual(run.state["version"], version)
                    self.assertEqual(wf.codevideo_pair(run), defaults)
                    plan = {"style": style["id"], "format": fmt,
                            "character": "Original synthetic character",
                            "environment": "Original synthetic setting",
                            **wf.plan_controls(run.state["creative"])}
                    path = run.dir / "art/plan.json"
                    path.parent.mkdir()
                    wf.jdump(path, plan)
                    self.assertEqual(wf.codevideo_pair(run, check_plan=True), defaults)
                    for key, wrong in (("style", "wrong-style"), ("format", "clip"),
                                       ("presets", {"style": "wrong-style", "motion": defaults["motion"]})):
                        wf.jdump(path, {**plan, key: wrong})
                        with self.assertRaises(wf.Err):
                            wf.codevideo_pair(run, check_plan=True)

            rc, error = init("clip", "invalid-clip", "--direction", "default")
            self.assertEqual(rc, 2, error)
            self.assertIn("Clips use their own source intake", error)
            self.assertFalse((root / "runs/invalid-clip").exists())
            rc, error = init("clip", "clip")
            self.assertEqual(rc, 0, error)
            run = wf.Run(root, "clip").load()
            self.assertEqual(run.state["version"], 9)
            self.assertNotIn("creative", run.state)
            self.assertEqual(list(run.steps), ["01-autoclip", "02-upload"])
            self.assertEqual(run.steps["02-upload"]["gate"], "final")
