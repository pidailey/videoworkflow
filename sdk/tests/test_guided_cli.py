"""Guided navigation selects verified reads; no source writes/auth requests."""
import unittest
from unittest.mock import patch, Mock
from pidailey_workflow import guided_cli, module_cli


class GuidedMenuTests(unittest.TestCase):
    def test_launch_defaults_to_workspace_but_does_not_authenticate(self):
        with patch.object(guided_cli.terminal_ui, "menu"), patch.object(guided_cli.terminal_ui, "startup_logo") as logo, patch("builtins.input", return_value=""):
            self.assertEqual(guided_cli.launch(), ("login",))
            logo.assert_called_once_with()
        with patch.object(guided_cli.terminal_ui, "menu"), patch("builtins.input", return_value="2"):
            self.assertEqual(guided_cli.launch(), ("help",))
        with patch.object(guided_cli.terminal_ui, "menu"), patch("builtins.input", return_value="0"):
            self.assertIsNone(guided_cli.launch())

    def test_run_choice_reads_only_approved_workspace_and_selects_exact_id(self):
        client = Mock()
        authorize = Mock(return_value={"runs": [{"name": "first-run", "format": "short"}, {"name": "second-run", "format": "video"}]})
        with patch.object(guided_cli.terminal_ui, "menu"), patch("builtins.input", return_value="2"):
            self.assertEqual(guided_cli.choose("2", client, authorize), ["status", "second-run"])
        authorize.assert_called_once_with(client)
        self.assertEqual(client.mock_calls, [])

    def test_workflow_picker_selects_read_only_route(self):
        with patch.object(guided_cli.terminal_ui, "menu"), patch("builtins.input", return_value="2"):
            chosen = guided_cli.choose("4", Mock(), Mock())
        self.assertEqual(chosen, [list(module_cli.MODULES)[1], "list-runs"])
        self.assertEqual(guided_cli.choose("7", Mock(), Mock()), ["logout"])
        self.assertEqual(guided_cli.choose("0", Mock(), Mock()), ["exit"])
        self.assertIsNone(guided_cli.choose("pipeline-assign x", Mock(), Mock()))

    def test_menu_no_tty_preserves_script_mode(self):
        with patch.object(guided_cli.sys.stdin, "isatty", return_value=False), patch.object(guided_cli.terminal_ui, "is_interactive", return_value=True):
            self.assertFalse(guided_cli.available())
