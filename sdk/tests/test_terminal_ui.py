"""Offline terminal presentation contracts, including the public CLI entrypoint."""
import contextlib
import io
import json
import os
import re
import time
import unittest
from unittest.mock import Mock, patch

from pidailey_workflow import cli, terminal_ui as ui

class TTY(io.StringIO):
    @property
    def encoding(self):
        return "utf-8"

    def isatty(self):
        return True

class ASCIITTY(TTY):
    @property
    def encoding(self):
        return "ascii"

RUN = {"name": "example-run", "format": "short", "revision": 3,
       "steps": [{"id": "01-reference", "state": "done", "agent": "Muse"},
                 {"id": "02-research", "state": "claimed", "agent": "Gemini"},
                 {"id": "03-hooks", "state": "pending"},
                 {"id": "04-script", "state": "blocked", "agent": "ChatGPT"}]}
ANSI = re.compile(r"\x1b\[[0-9;]*m")

class TerminalUITests(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, {"TERM":"xterm-256color", "COLUMNS":"80", "LINES":"24",
                                     "PIDAILEY_OUTPUT":"", "PIDAILEY_REDUCED_MOTION":""}, clear=True)
        env.start()
        self.addCleanup(env.stop)

    def test_exact_pipe_bytes_and_explicit_json(self):
        sample = {"name": "caf\u00e9", "status": "done", "unsafe": "\x1b[2J"}
        expected = json.dumps(sample, indent=2, ensure_ascii=True) + "\n"
        stream = io.StringIO()
        ui.emit(sample, stream=stream)
        self.assertEqual(stream.getvalue(), expected)
        with patch.dict(os.environ, {"PIDAILEY_OUTPUT":"json"}):
            stream = TTY()
            ui.emit(sample, stream=stream)
            self.assertEqual(stream.getvalue(), expected)
            self.assertFalse(ui.is_interactive(stream))

    def test_human_resource_and_storage_labels_keep_exact_json(self):
        value = {"checkedAt":"2026-12-30T00:00:00Z",
                 "workers":{"last24h":{"cpuP50Ms":3,"cpuP99Ms":9}},
                 "d1":{"storageBytes":1024},
                 "limits":{"d1ReadsDaily":100,"d1SingleBytes":1000},
                 "build":{"has_reached_build_minutes_limit":False},
                 "drive_pending":True,"creation_instance":"a"*32}
        stream = TTY()
        ui.emit(value, stream=stream)
        clean = ANSI.sub("",stream.getvalue())
        for label in ("Checked at:", "Last 24 hours", "CPU p50 (ms): 3",
                      "CPU p99 (ms): 9", "D1 databases", "Storage (bytes): 1024",
                      "Daily D1 reads: 100", "Single database storage (bytes): 1000",
                      "Build minute limit reached: No", "Storage pending: Yes",
                      "Run instance ID:", "a"*32):
            self.assertIn(label,clean)
        for wire in ("CheckedAt","CpuP50Ms","StorageBytes","Drive pending"):
            self.assertNotIn(wire,clean)
        plain=io.StringIO()
        ui.emit(value,stream=plain)
        self.assertEqual(plain.getvalue(),json.dumps(value,indent=2,ensure_ascii=True)+"\n")

    def test_run_details_actual_states_and_ansi_only_from_palette(self):
        stream = TTY()
        ui.emit(RUN, stream=stream)
        raw = stream.getvalue()
        self.assertIn("\x1b[1;33m", raw)
        out = ANSI.sub("", raw)
        for expected in ("example-run", "1/4 completed", "Muse", "Gemini", "Unassigned",
                         "Completed", "Claimed", "Pending", "Blocked", "Revision 3"):
            self.assertIn(expected, out)
        self.assertNotIn("Running", out)
        self.assertNotIn("\x1b", out)

    def test_assignment_table(self):
        stream = TTY()
        ui.emit([{"run":"demo","step":"02-research","state":"done","agent":"Gemini",
                  "assignment_mode":"manual_external"}], stream=stream)
        out = ANSI.sub("", stream.getvalue())
        for expected in ("Agent assignments", "demo / 02-research", "Gemini", "Completed",
                         "manual_external"):
            self.assertIn(expected, out)

    def test_pipeline_agent_counts_remain_real(self):
        stream = TTY()
        value = {"pipeline":"education","run":"demo","view":"agents","revision":4,
                 "source_head":"a"*40,"data":{"agents":[{"agent":"Muse","assigned":3,
                 "claimed":1,"done":2,"pending":0,"steps":["a","b","c"]}],"unassigned":["d"]}}
        ui.emit(value, stream=stream)
        clean = ANSI.sub("", stream.getvalue())
        for expected in ("Muse", "Assigned 3", "Claimed 1", "Done 2", "Pending 0", "Unassigned"):
            self.assertIn(expected, clean)

    def test_escaped_controls_and_private_material_in_tty_results(self):
        stream = TTY()
        value = {"email":"private@example.test", "password":"fixture-password", "token":"fixture-token",
                 "description":"prefix\x1b]52;c;clipboard\x07\nprivate@example.test\u202e",
                 "nested":{"report":"API key=zsecret\nordinary public line"}}
        ui.emit(value, stream=stream)
        clean = ANSI.sub("", stream.getvalue())
        for hidden in ("private@example.test","fixture-password","fixture-token","zsecret","\x1b","\x07","\u202e"):
            self.assertNotIn(hidden, clean)
        self.assertIn("[private]", clean)
        self.assertIn("ordinary public line", clean)
        self.assertIn("\\x1b", clean)

    def test_no_color_and_ascii_narrow_width(self):
        with patch.dict(os.environ, {"NO_COLOR":"", "COLUMNS":"28"}):
            stream = ASCIITTY()
            ui.emit(dict(RUN, name="東京-" + "long-run-"*9), stream=stream)
            result = stream.getvalue()
            self.assertNotIn("\x1b", result)
            self.assertNotIn("●", result)
            result.encode("ascii")
            self.assertTrue(all(len(row) <= 28 for row in result.splitlines()), result)
            self.assertIn("1/4", result)

    def test_no_motion_non_tty_and_quick_request_once(self):
        for stream in (io.StringIO(), TTY()):
            for env in ({"PIDAILEY_REDUCED_MOTION":"1"}, {"TERM":"dumb"},{"PIDAILEY_OUTPUT":"json"}):
                with patch.dict(os.environ, env):
                    mock = Mock(return_value="ok")
                    self.assertEqual(ui.spinner(mock, 1, stream=stream, foo=2), "ok")
                    mock.assert_called_once_with(1, foo=2)
                    self.assertEqual(stream.getvalue(), "")
        stream = TTY()
        mock = Mock(return_value="ok")
        self.assertEqual(ui.spinner(mock, stream=stream), "ok")
        mock.assert_called_once_with()
        self.assertEqual(stream.getvalue(), "")
        # CLI wrapper's default label and no-TTY error propagation; the real
        # animation is already exercised below, rather than sleeping twice.
        with patch.object(ui, "spinner", return_value="ok") as spinner:
            self.assertEqual(cli._spinner(mock), "ok")
            spinner.assert_called_once_with(mock, label="Connecting to Workflow")
        stream = io.StringIO()
        mock = Mock(side_effect=ValueError("synthetic"))
        with contextlib.redirect_stdout(stream), self.assertRaises(ValueError):
            cli._spinner(mock)
        mock.assert_called_once_with()
        self.assertEqual(stream.getvalue(), "")

    def test_orbit_frames_single_gold_dot_and_ascii(self):
        rich = ui.Terminal(TTY())
        frames = tuple(ui.orbit_frames(rich, 7))
        self.assertEqual(len(frames), 12)
        self.assertTrue(all("\x1b[1;33m" in f and "\x1b[36m" not in f for f in frames))
        clean = [ANSI.sub("", f) for f in frames]
        self.assertTrue(all(len(f) == 7 and f.count("●") == 1 and set(f) <= {"●", " "} for f in clean))
        positions = [f.index("●") for f in clean]
        self.assertTrue(all(abs(a-b)==1 for a,b in zip(positions, positions[1:]+positions[:1])))
        with patch.dict(os.environ, {"NO_COLOR":"1"}):
            frames = tuple(ui.orbit_frames(ui.Terminal(ASCIITTY()), 7))
            self.assertTrue(all(len(f)==7 and f.count("O")==1 and "\x1b" not in f for f in frames))
            self.assertEqual(frames[0], "O      ")

    def test_spinner_actual_wait_and_cleanup_success_or_error(self):
        for fail in (False, True):
            stream = ASCIITTY()
            calls = []
            with patch.dict(os.environ, {"NO_COLOR":"1"}):
                def request():
                    calls.append(True)
                    time.sleep(0.26)
                    if fail:
                        raise RuntimeError("synthetic")
                    return "ok"
                if fail:
                    with self.assertRaisesRegex(RuntimeError, "synthetic"):
                        ui.spinner(request, stream=stream, label="Waiting")
                else:
                    self.assertEqual(ui.spinner(request, stream=stream, label="Waiting"), "ok")
            self.assertEqual(calls, [True])
            raw = stream.getvalue()
            self.assertIn("\rO          Waiting", raw)
            self.assertIn("\r O         Waiting", raw)
            self.assertTrue(raw.endswith("\r" + " "*18 + "\r"))
            self.assertNotIn("\x1b", raw)

    def test_help_and_banner_use_entrypoint_without_network(self):
        for args, text in (([], "Installation complete"), (["help"], "Available modules"),
                           (["education", "help"], "pidailey education")):
            stream = TTY()
            with contextlib.redirect_stdout(stream), patch.object(cli,"WorkflowClient") as client:
                self.assertEqual(cli.main(args), 0)
                client.assert_not_called()
            self.assertIn(text, ANSI.sub("", stream.getvalue()))

    def test_authenticated_entrypoint_mock_has_pretty_read_only_run(self):
        stream, err = TTY(), io.StringIO()
        fake = Mock()
        fake.begin_login.return_value = {"challenge":"A"*43,"email":"private@example.test","expiresIn":600}
        fake.workspace.return_value = {"status":"approved","access":"read_only","runs":[RUN],
                                       "email":"private@example.test"}
        with contextlib.redirect_stdout(stream), contextlib.redirect_stderr(err), \
                patch.object(cli,"WorkflowClient",return_value=fake), \
                patch("builtins.input",side_effect=["private@example.test","012345"]):
            self.assertEqual(cli.main(["status","example-run"]), 0)
        self.assertEqual(err.getvalue(), "")
        clean = ANSI.sub("", stream.getvalue())
        self.assertIn("Run details", clean)
        self.assertIn("1/4 completed", clean)
        self.assertNotIn("private@example.test", clean)
        self.assertNotIn("012345", clean)
        self.assertNotIn("secret", clean)
        fake.workspace.assert_called_once_with()
        fake.logout.assert_called_once_with()

    def test_startup_logo_motion_and_final_frame(self):
        stream = TTY()
        size = os.terminal_size((80, 30))
        with patch.object(ui.os, "get_terminal_size", return_value=size), \
                patch.object(stream, "fileno", return_value=1), \
                patch.object(ui.time, "sleep") as sleep:
            ui.startup_logo(stream=stream)
        raw = stream.getvalue()
        frames = raw.split("\x1b[7A\r")
        self.assertEqual(len(frames), len(ui._LOGO_PATH))
        self.assertEqual(len(frames), 14)
        self.assertEqual(sleep.call_count, len(frames)-1)
        self.assertAlmostEqual(sum(c.args[0] for c in sleep.call_args_list), 0.4)
        for f in frames:
            clean = ANSI.sub("", f)
            self.assertEqual(len(clean.splitlines()), 7)
            # All frames keep the p exactly left-aligned, and the circle never
            # overlaps the original mark through any of the curved entry steps.
            for row, original in zip(clean.splitlines(), ui._LOGO):
                self.assertTrue(row.startswith(original), (row,original))
            gold = re.findall(r"\x1b\[1;33m(⬤)\x1b\[0m", f)
            self.assertEqual(gold, ["⬤"])
            self.assertTrue(all(len(row) < 80 for row in clean.splitlines()))
        final = ANSI.sub("", frames[-1])
        self.assertTrue(final.splitlines()[0].startswith("▄▄▄ ▄▄▄▄   ⬤"))
        self.assertTrue(final.splitlines()[1].startswith("████▀▀███▄"))
        self.assertNotIn("·", final)
        self.assertNotIn("\x1b[2J", raw)
        self.assertNotIn("\x1b[?25", raw)
        self.assertEqual(final.count("⬤"), 1)
        self.assertTrue(all(abs(a[0]-b[0])<=1 and abs(a[1]-b[1])<=1
                            for a,b in zip(ui._LOGO_PATH, ui._LOGO_PATH[1:])))

    def test_startup_logo_static_and_compatibility(self):
        for options in ({"PIDAILEY_REDUCED_MOTION":"1"}, {"NO_COLOR":"1"}, {"TERM":"dumb"}):
            stream = TTY()
            with patch.dict(os.environ, options), \
                    patch.object(ui.os, "get_terminal_size", return_value=os.terminal_size((80, 30))), \
                    patch.object(stream, "fileno", return_value=1), \
                    patch.object(ui.time, "sleep") as sleep:
                ui.startup_logo(stream=stream)
            clean = ANSI.sub("", stream.getvalue())
            self.assertTrue(clean.startswith("▄▄▄ ▄▄▄▄   ⬤"))
            self.assertEqual(len(clean.splitlines()), 7)
            self.assertNotIn("\x1b[7A", stream.getvalue())
            sleep.assert_not_called()
            if "NO_COLOR" in options or "TERM" in options:
                self.assertNotIn("\x1b", stream.getvalue())
        stream = ASCIITTY()
        self.assertEqual(ui._round_logo_dot(ui.Terminal(stream)), "*")
        with patch.dict(os.environ, {"NO_COLOR":"1", "COLUMNS":"16"}):
            ui.startup_logo(stream=stream)
            self.assertEqual(stream.getvalue(), "p *\n")
        for stream in (io.StringIO(), TTY()):
            with patch.dict(os.environ, {"PIDAILEY_OUTPUT":"json"}):
                ui.startup_logo(stream=stream)
                self.assertEqual(stream.getvalue(), "")

    def test_startup_resize_stops_without_cursor_rewind(self):
        stream = TTY()
        size = os.terminal_size((80, 30))
        smaller = os.terminal_size((20, 10))
        with patch.object(stream, "fileno", return_value=1), \
                patch.object(ui.os, "get_terminal_size", side_effect=[size,size,smaller,smaller]), \
                patch.object(ui.time, "sleep"):
            ui.startup_logo(stream=stream)
        self.assertNotIn("\x1b[7A", stream.getvalue())
        self.assertTrue(ANSI.sub("", stream.getvalue()).endswith("p ●\n"))

    def test_header_without_dot_and_launcher_only_attribution(self):
        stream = TTY()
        ui.Terminal(stream).heading("Example")
        clean = ANSI.sub("", stream.getvalue())
        self.assertIn("PIDAILEY WORKFLOW", clean)
        self.assertNotIn("PIDAILEY  ●", clean)
        self.assertNotIn("Subhajit Maji", clean)
        ui.startup_attribution(stream=stream)
        self.assertIn("© 2026 Subhajit Maji", ANSI.sub("", stream.getvalue()))
        stream = io.StringIO()
        ui.startup_attribution(stream=stream)
        self.assertEqual(stream.getvalue(), "")

    def test_menu_plain_prompt_and_terminal_injection(self):
        stream = TTY()
        ui.menu("Choose a workflow", [(1, "Video", "No changes"),
                                     (2, "Education\x1b[2J", "Open module")], stream=stream)
        result = ANSI.sub("", stream.getvalue())
        self.assertIn("1  Video", result)
        self.assertNotIn("\x1b", result)
        self.assertNotIn("\x1b", ui.prompt(stream=stream))
        with patch.dict(os.environ, {"PIDAILEY_OUTPUT":"json"}):
            self.assertEqual(ui.prompt(stream=stream), "pidailey-workflow> ")

if __name__ == "__main__":
    unittest.main()

