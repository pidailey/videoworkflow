"""Guided workflow navigation and explicit creation selection."""
import unittest
import json
from unittest.mock import patch, Mock
from pidailey_workflow import guided_cli, module_cli
from pidailey_workflow.errors import AccessDeniedError, AuthenticationError, TransportError


class GuidedMenuTests(unittest.TestCase):
    def test_launch_defaults_to_workspace_but_does_not_authenticate(self):
        with patch.object(guided_cli.terminal_ui, "menu"), patch.object(guided_cli.terminal_ui, "startup_logo") as logo, patch.object(guided_cli.terminal_ui, "startup_attribution") as attribution, patch("builtins.input", return_value=""):
            self.assertEqual(guided_cli.launch(), ("login",))
            logo.assert_called_once_with()
            attribution.assert_called_once_with()
        with patch.object(guided_cli.terminal_ui, "menu"), patch("builtins.input", return_value="2"):
            self.assertEqual(guided_cli.launch(), ("readiness",))
        with patch.object(guided_cli.terminal_ui, "menu"), patch("builtins.input", return_value="0"):
            self.assertIsNone(guided_cli.launch())

    def test_workspace_enters_selector_then_scoped_dashboard(self):
        nav = guided_cli.WorkspaceNavigation()
        with patch.object(guided_cli.terminal_ui, "menu") as menu, patch("builtins.input", side_effect=["1","2"]):
            self.assertTrue(nav.select())
        self.assertEqual(nav.module, "builder")
        self.assertEqual(menu.call_args_list[0].args[0], "Explore modules")
        self.assertEqual(menu.call_args_list[1].args[0], "Workflow")
        self.assertEqual(menu.call_args_list[2].args[0], "Universal Workflow Builder")
        items = menu.call_args_list[2].args[1]
        self.assertEqual([x[1] for x in items[:2]], ["Runs", "Create run"])

    def test_video_runs_picker_and_open_use_exact_id(self):
        client = Mock()
        client.run_lifecycle.return_value = {"available":True,"runs":[],"source_head":"a"*40}
        authorize = Mock(return_value={"access":"full","runs":[{"name":"first-run","format":"short"},{"name":"second-run","format":"video"}]})
        nav = guided_cli.WorkspaceNavigation()
        nav.module = "video"
        with patch.object(guided_cli.terminal_ui, "menu"), patch("builtins.input", side_effect=["2","1"]):
            self.assertEqual(nav.choose("1", client, authorize), ["video","run","second-run"])
        authorize.assert_called_once_with(client)
        client.run_lifecycle.assert_called_once_with()

    def test_disabled_delete_cannot_mutate_and_read_only_has_no_delete(self):
        client = Mock()
        client.run_lifecycle.return_value = {"available":True,"runs":[],"source_head":"a"*40}
        nav = guided_cli.WorkspaceNavigation()
        nav.module = "video"
        rows = [{"name":"first-run","format":"short"}]
        with patch.object(guided_cli.terminal_ui, "menu"), patch.object(guided_cli.terminal_ui, "message") as msg, patch("builtins.input", side_effect=["1","2","Back"]):
            self.assertEqual(nav.choose("1",client,Mock(return_value={"access":"full","runs":rows})),[])
            client.delete_run.assert_not_called()
        with patch.object(guided_cli.terminal_ui,"menu"), patch("builtins.input",return_value="1"):
            self.assertEqual(nav.choose("1",client,Mock(return_value={"access":"read_only","runs":rows})),["video","run","first-run"])
        self.assertEqual(client.run_lifecycle.call_count,2)

    def test_guided_picker_propagates_newer_authority_failure(self):
        nav = guided_cli.WorkspaceNavigation()
        nav.module = "video"
        authorize = Mock(return_value={"access":"full", "runs":[{"name":"old-run","format":"short"}]})
        for error in (AuthenticationError(401), AuthenticationError(403), AccessDeniedError("approved", "none")):
            with self.subTest(error=type(error).__name__):
                client = Mock()
                client.run_lifecycle.side_effect = error
                with patch.object(guided_cli, "_run_choice") as picker:
                    with self.assertRaises(type(error)):
                        nav.choose("1", client, authorize)
                    picker.assert_not_called()
                client.delete_run.assert_not_called()

    def test_guided_picker_failed_identity_lookup_keeps_reads_without_delete(self):
        nav = guided_cli.WorkspaceNavigation()
        nav.module = "video"
        client = Mock()
        client.run_lifecycle.side_effect = TransportError("fixture")
        authorize = Mock(return_value={"access":"full", "runs":[{"name":"readable","format":"short"}]})
        with patch.object(guided_cli.terminal_ui, "menu") as menu, patch("builtins.input", side_effect=["1", "1"]):
            self.assertEqual(nav.choose("1", client, authorize), ["video", "run", "readable"])
        self.assertEqual([entry[1] for entry in menu.call_args.args[1]], ["Open run"])
        client.delete_run.assert_not_called()

    def test_stale_picker_cannot_offer_delete_of_newer_incarnation(self):
        for module, current_head, workspace_runs, pipeline_rows in (
            ("video", "a"*40, [{"name":"same-run", "format":"short", "revision":2}], []),
            ("education", "b"*40, [], [{"pipeline":"education", "run":"same-run"}]),
        ):
            with self.subTest(module=module):
                nav = guided_cli.WorkspaceNavigation()
                nav.module = module
                client = Mock()
                client.pipelines.return_value = {"source_head":"a"*40, "runs":pipeline_rows}
                client.run_lifecycle.return_value = {
                    "available":True, "source_head":current_head,
                    "runs":[{"pipeline":module, "run":"same-run", "revision":1,
                             "creator":"Latest", "can_delete":True}]}
                authorize = Mock(return_value={"access":"full", "runs":workspace_runs})
                with patch.object(guided_cli.terminal_ui, "menu") as menu, patch("builtins.input", side_effect=["1","1"]):
                    self.assertEqual(nav.choose("1",client,authorize), [module,"run","same-run"])
                    self.assertEqual([item[1] for item in menu.call_args.args[1]], ["Open run"])
                client.delete_run.assert_not_called()

    def test_current_picker_still_offers_explicit_delete(self):
        nav = guided_cli.WorkspaceNavigation()
        nav.module = "video"
        client = Mock()
        client.run_lifecycle.return_value = {"available":True, "source_head":"a"*40,
            "runs":[{"pipeline":"video", "run":"same-run", "revision":1,
                     "creator":"Current", "can_delete":True}]}
        authorize = Mock(return_value={"access":"full",
            "runs":[{"name":"same-run", "format":"short", "revision":1}]})
        with patch.object(guided_cli.terminal_ui, "menu") as menu, patch("builtins.input", side_effect=["1","2"]):
            self.assertEqual(nav.choose("1",client,authorize), ["video","delete","same-run"])
            self.assertEqual([item[1] for item in menu.call_args.args[1]], ["Open run", "Delete run"])
        client.delete_run.assert_not_called()

    def test_generic_run_filter_and_agent_view(self):
        client = Mock()
        client.run_lifecycle.return_value = {"available":True,"runs":[],"source_head":"a"*40}
        client.pipelines.return_value = {"runs":[{"pipeline":"education","run":"school"},{"pipeline":"research","run":"survey"}]}
        nav = guided_cli.WorkspaceNavigation()
        nav.module="education"
        authorize=Mock(return_value={"access":"read_only","runs":[]})
        with patch.object(guided_cli.terminal_ui,"menu") as menu, patch("builtins.input",return_value="1"):
            self.assertEqual(nav.choose("1",client,authorize),["education","run","school"])
            self.assertEqual(menu.call_args.args[1][0][1],"school")
            self.assertEqual(len(menu.call_args.args[1]),1)
            self.assertEqual(nav.choose("3",client,authorize),["education","agents","school"])
        client.pipeline_run.assert_not_called()

    def test_create_guided_generic_collects_actual_definition_and_quote(self):
        nav = guided_cli.WorkspaceNavigation()
        nav.module="education"
        client=Mock()
        client.run_lifecycle.return_value = {"available":True,"runs":[],"source_head":"a"*40}
        client.pipelines.return_value={"catalog":{"pipelines":[{"id":"education","objectiveLabel":"Course goal","inputFields":[{"id":"audience","label":"Audience","type":"text","required":True},{"id":"link","label":"Reference","type":"url","required":False}]}]}}
        with patch.object(guided_cli.terminal_ui,"message"), patch("builtins.input",side_effect=["PUBLIC","course-example","Teach basic maths","Beginners","","I approve this public run"]):
            parts=nav.choose("2",client,Mock(return_value={"access":"full"}))
        self.assertEqual(parts[:4],["education","create","course-example","Teach basic maths"])
        self.assertEqual(json.loads(parts[4]),{"audience":"Beginners"})
        self.assertEqual(parts[5:],["--public-safe"])
        client.create_pipeline_run.assert_not_called()
        with patch.object(guided_cli.terminal_ui,"message"), patch("builtins.input") as prompts:
            self.assertEqual(nav.choose("2",client,Mock(return_value={"access":"read_only"})),[])
            prompts.assert_not_called()
        with patch.object(guided_cli.terminal_ui,"message"), patch("builtins.input",return_value=""):
            self.assertEqual(nav.choose("2",client,Mock(return_value={"access":"full"})),[])
        client.create_pipeline_run.assert_not_called()

    def test_video_create_uses_native_lifecycle(self):
        nav=guided_cli.WorkspaceNavigation()
        nav.module="video"
        client=Mock()
        client.run_lifecycle.return_value={"available":True,"runs":[],"source_head":"a"*40}
        with patch.object(guided_cli.terminal_ui,"menu"), patch.object(guided_cli.terminal_ui,"message"), patch("builtins.input",side_effect=["1","PUBLIC","my-run","Topic","Brief",""]):
            self.assertEqual(nav.choose("2",client,Mock(return_value={"access":"full"})),["video","create","my-run","short","Topic","Brief","--public-safe"])
        with patch.object(guided_cli.terminal_ui,"menu"), patch.object(guided_cli.terminal_ui,"message"), patch("builtins.input",side_effect=["1","PUBLIC","my-run","Topic","Brief","4"]):
            self.assertEqual(nav.choose("2",client,Mock(return_value={"access":"full"}))[-2:],["--effort","high"])
        client.visual_styles.return_value={"available":True,"styles":[{"style_id":"a"*32,"name":"Rea Video"}]}
        with patch.object(guided_cli.terminal_ui,"menu"), patch.object(guided_cli.terminal_ui,"message"), patch("builtins.input",side_effect=["1","PUBLIC","my-run","Topic","Brief","5","1"]):
            self.assertEqual(nav.choose("2",client,Mock(return_value={"access":"full"}))[-2:],["--saved-style","a"*32])
        client.create_video_run.assert_not_called()

    def test_switch_workflow_and_existing_unscoped_commands(self):
        nav=guided_cli.WorkspaceNavigation()
        nav.module="video"
        with patch.object(guided_cli.terminal_ui,"menu"), patch("builtins.input",side_effect=["1","2"]):
            self.assertEqual(nav.choose("4",Mock(),Mock()),[])
            self.assertEqual(nav.module,"builder")
        self.assertEqual(nav.choose("7",Mock(),Mock()),["logout"])
        self.assertEqual(nav.choose("0",Mock(),Mock()),["exit"])
        self.assertIsNone(nav.choose("pipeline-assign x",Mock(),Mock()))

    def test_ecommerce_category_and_shopify_scoped_navigation(self):
        nav=guided_cli.WorkspaceNavigation()
        with patch.object(guided_cli.terminal_ui,"menu") as menu, patch("builtins.input",side_effect=["2","1"]):
            self.assertTrue(nav.select())
        self.assertEqual(nav.module,"e-commerce")
        self.assertEqual([x.args[0] for x in menu.call_args_list],["Explore modules","E-commerce","Shopify"])
        self.assertEqual(nav.choose("6",Mock(),Mock()),["module","e-commerce","shopify","help"])

    def test_menu_no_tty_preserves_script_mode(self):
        with patch.object(guided_cli.sys.stdin,"isatty",return_value=False),patch.object(guided_cli.terminal_ui,"is_interactive",return_value=True):
            self.assertFalse(guided_cli.available())
