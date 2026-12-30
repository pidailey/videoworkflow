"""Optional, local guided launch and navigation for interactive terminals.

Existing commands remain available verbatim. The guided session selects a
workflow, and uses only the authorized, explicit command paths. Menu selection
does not constitute confirmation or grant access.
"""
import json
import sys

from . import module_cli, terminal_ui, pipeline_tools
from .account_tools import SHORT_SCHEMA, VIDEO_SCHEMA, CLIP_SCHEMA


def available():
    """Menus are for real terminal input/output, never scripts or pipelines."""
    try:
        return sys.stdin.isatty() and terminal_ui.is_interactive()
    except (AttributeError, OSError, ValueError):
        return False


def _pick(title, entries, *, hint, default=None):
    terminal_ui.menu(title, [(str(i + 1), label, note) for i, (label, note, _) in enumerate(entries)], hint=hint)
    while True:
        try:
            answer = input("Choose a number (or Back): ").strip().lower()
        except EOFError:
            return None
        if not answer and default is not None:
            return default
        if answer in {"0", "back", "b", "q", "quit", "exit"}:
            return None
        if len(answer) <= 4 and answer.isascii() and answer.isdigit():
            idx = int(answer) - 1
            if 0 <= idx < len(entries):
                return entries[idx][2]
        terminal_ui.message("Choose one of the numbers shown, or Back.", kind="info")


def launch():
    """Return a command tuple chosen from the local landing menu."""
    terminal_ui.startup_logo()
    terminal_ui.startup_attribution()
    entries = [
        ("Sign in", "Use your email and verification code.", ("login",)),
        ("Check service", "Check connection and sign-in availability.", ("readiness",)),
        ("Sign out", "Forget your saved session on this device.", ("logout",)),
    ]
    return _pick("Welcome to Pidailey", entries, hint="Enter opens your workspace. Back closes the app.", default=("login",))


def _workflow_choice():
    while True:
        categories=[(label, "", key) for key,label in module_cli.CATEGORIES.items()]
        category=_pick("Explore modules", categories, hint="Choose a module. Back exits the selector.")
        if category is None:
            return None
        entries=( [(label,module,module) for module,label in module_cli.WORKFLOW_MODULES.items()]
                  if category=="workflow" else [("Shopify", "Workflow planning", "e-commerce")] )
        selected=_pick(module_cli.CATEGORIES[category], entries, hint="Choose a framework or feature. Back returns to modules.")
        if selected is not None:
            return selected


def _commands(module):
    # Retained guided internal routing is compatible; Shopify has only the
    # explicit category/feature namespace and is never an implicit alias.
    return module_cli.command_prefix(module) if module=="e-commerce" else [module]


def _run_choice(rows, module):
    entries = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        name = row.get("name" if module == "video" else "run")
        if not isinstance(name, str):
            continue
        if module != "video" and row.get("pipeline") != module:
            continue
        title = terminal_ui.line(name)
        kind = terminal_ui.line(str(row.get("format") or module)).upper()
        kind += " | Creator: " + terminal_ui.line(str(row.get("creator") or "Unknown"))
        steps = row.get("steps")
        if module == "video" and isinstance(steps, list):
            if row.get("format") == "short":
                kind += " | Four-lock Short" if row.get("version") == SHORT_SCHEMA else ""
            elif row.get("format") == "video":
                kind += (" | Topic Video" if row.get("route") == "topic" else " | Reference Video") if row.get("version") == VIDEO_SCHEMA else ""
            elif row.get("format") == "clip":
                kind += " | Two-lock Clip" if row.get("version") == CLIP_SCHEMA else ""
        if isinstance(steps, list) and steps and all(isinstance(step, dict) for step in steps):
            done = sum(step.get("state") == "done" for step in steps)
            kind += f" | {done}/{len(steps)} completed"
        entries.append((title, kind, name))
    if not entries:
        terminal_ui.message("No runs are currently available in this workflow.", kind="info")
        return None
    return _pick("Runs", entries, hint="Select a run to continue, or Back.")


def _ask_text(label, *, required=True):
    while True:
        value = input(label + (": " if required else " (optional): ")).strip()
        if not value and required:
            terminal_ui.message("This field is required.", kind="info")
        else:
            return value


class WorkspaceNavigation:
    """A selected workflow belongs only to this interactive CLI session."""

    def __init__(self):
        self.module = None

    def select(self):
        selected = _workflow_choice()
        if selected is not None:
            self.module = selected
        if self.module is not None:
            self.dashboard()
        return self.module is not None

    def dashboard(self):
        if self.module is None:
            return
        terminal_ui.menu(module_cli.MODULES[self.module], [
            ("1", "Runs", "Browse and open runs in this workflow."),
            ("2", "Create run", "Start a new reviewed run (verified Full access required)."),
            ("3", "Agent assignments", "See who is assigned to each step."),
            ("4", "Explore workflows", "Choose a different workflow."),
            ("5", "Resources", "View available resources if you have Full access."),
            ("6", "Command help", "Browse commands for this workflow."),
            ("7", "Sign out", "End and forget your saved session."),
            ("0", "Exit", "Close the app without signing out."),
        ], hint="Type a number, a normal command, or Home to return to this menu.")

    def _rows(self, client, workspace):
        head = None
        if self.module == "video":
            rows = workspace.get("runs", [])
        else:
            data = terminal_ui.spinner(client.pipelines, label="Loading workflow runs")
            head = data.get("source_head")
            rows = [row for row in data["runs"] if row["pipeline"] == self.module]
        return rows, head

    def _runs(self, client, approved_workspace, *, assignment=False):
        workspace = approved_workspace(client)
        rows, head = self._rows(client, workspace)
        reviewed = None
        if not assignment and rows:
            from .errors import AccessDeniedError, AuthenticationError, WorkflowError
            try:
                reviewed = terminal_ui.spinner(client.run_lifecycle, label="Checking run ownership")
            except (AuthenticationError, AccessDeniedError):
                # A newer authority failure supersedes the earlier workspace.
                # Let the interactive session handle revocation/denial without
                # presenting a stale run picker or privileged controls.
                raise
            except WorkflowError:
                # Identity lookup unavailable, but authorization itself has
                # not been rejected: keep reads and fail closed on deletion.
                pass
        matches = {}
        if isinstance(reviewed,dict):
            matches = {r["run"]:r for r in reviewed["runs"] if r["pipeline"] == self.module}
        annotated = []
        current_runs = set()
        for row in rows:
            name = row.get("name" if self.module == "video" else "run")
            current = matches.get(name)
            # Never attribute a stale snapshot to a new incarnation of its run.
            valid = current and (row.get("revision") == current["revision"]
                                 if self.module == "video" else head == reviewed["source_head"])
            if valid:
                current_runs.add(name)
            annotated.append(dict(row, creator=current["creator"] if valid else row.get("creator","Unknown")))
        run = _run_choice(annotated, self.module)
        if run is None:
            return []
        if assignment:
            return ["video", "assignments", run] if self.module == "video" else [*_commands(self.module), "agents", run]
        if workspace.get("access") == "full":
            eligible = bool(isinstance(reviewed,dict) and reviewed["available"] and run in current_runs and matches[run]["can_delete"])
            actions = [("Open run", "View current progress and details.", "open")]
            if eligible:
                actions.append(("Delete run", "Permanently delete your own verified run.", "delete"))
            action = _pick("Run: " + terminal_ui.line(run), actions,
                           hint="Back returns to your workflow.", default="open")
            if action == "delete":
                return [*_commands(self.module), "delete", run]
            if action is None:
                return []
        return [*_commands(self.module), "run", run]

    def _create(self, client, approved_workspace):
        workspace = approved_workspace(client)
        if workspace.get("access") != "full":
            terminal_ui.message("Full access is required to create a run.", kind="warning")
            return []
        reviewed = terminal_ui.spinner(client.run_lifecycle, label="Checking run creation access")
        if not reviewed["available"]:
            terminal_ui.message("Run creation requires a verified creator account.", kind="warning")
            return []
        if self.module == "video":
            kind = _pick("Choose native format", [
                ("Short (topic)", "Four-lock Short v7.", ("short", None, False)),
                ("Short (reference)", "Four-lock Short v7 with reference.", ("short", None, True)),
                ("Video (topic)", "Six-lock Video v8.", ("video", "topic", False)),
                ("Video (reference)", "Four-lock Video v8.", ("video", "reference", True)),
                ("Clip (topic)", "Two-lock Clip v9.", ("clip", None, False)),
                ("Clip (reference)", "Two-lock Clip v9 with reference.", ("clip", None, True)),
            ], hint="Back cancels.")
            if kind is None:
                return []
            format, route, has_reference = kind
            terminal_ui.message("Run details are committed to the PUBLIC repository. Use only public-safe data.", kind="warning")
            try:
                if input("Type PUBLIC to continue, or Enter to cancel: ").strip() != "PUBLIC":
                    return []
                name = _ask_text("Run ID")
                from .run_lifecycle import valid_run
                if not valid_run("video", name):
                    terminal_ui.message("Invalid run ID.", kind="error")
                    return []
                topic = "" if format == "short" and has_reference else _ask_text("Topic", required=not has_reference)
                brief = _ask_text("Brief")
                parts = ["video","create",name,format,topic,brief,"--public-safe"]
                if route is not None:
                    parts += ["--route", route]
                if has_reference:
                    parts += ["--reference", _ask_text("Public YouTube reference URL")]
                if format == "video":
                    minutes = _ask_text("Duration in whole minutes (1–25)",required=False)
                    if minutes:
                        if not minutes.isascii() or not minutes.isdigit() or not 1 <= int(minutes) <= 25:
                            terminal_ui.message("Invalid duration.",kind="error")
                            return []
                        parts += ["--minutes",minutes]
                choices = [("Default", "Keep existing production policy.", "default"),
                           ("Low", "Visual guidance", "low"),
                           ("Medium", "Visual guidance", "medium"),
                           ("High", "Visual guidance", "high")]
                if format != "clip":
                    choices.append(("Saved style", "Reuse a verified reference style.", "saved"))
                visual = _pick("Visual Quality", choices, hint="Enter keeps the existing policy. Back cancels.", default="default")
                if visual is None:
                    return []
                if visual == "saved":
                    styles = terminal_ui.spinner(client.visual_styles, label="Loading saved visual styles")["styles"]
                    if not styles:
                        terminal_ui.message("No saved visual styles are available.",kind="warning")
                        return []
                    style = _pick("Saved styles", [(terminal_ui.line(v["name"]), "", v["style_id"]) for v in styles],
                                  hint="Choose a style. Back cancels.")
                    if style is None:
                        return []
                    parts += ["--saved-style", style]
                elif visual != "default":
                    parts += ["--effort",visual]
                return parts
            except EOFError:
                return []
        definitions = terminal_ui.spinner(client.pipelines, label="Loading workflow definition")
        definition = next((item for item in definitions["catalog"]["pipelines"]
                           if item["id"] == self.module), None)
        if definition is None:
            terminal_ui.message("The workflow definition is unavailable.", kind="error")
            return []
        terminal_ui.message("Run details are committed to the PUBLIC repository. Use only public-safe data; never enter credentials or unpublished material.", kind="warning")
        try:
            if input("Type PUBLIC to continue, or Enter to cancel: ").strip() != "PUBLIC":
                return []
            name = _ask_text("Run ID (lowercase letters, digits, hyphens)")
            if not pipeline_tools._id(pipeline_tools.RUN, name):
                terminal_ui.message("Invalid run ID. Use 1–64 lowercase letters, digits or hyphens.", kind="error")
                return []
            objective = _ask_text(terminal_ui.line(definition["objectiveLabel"]))
            fields = definition["inputFields"]
            inputs = {}
            for field in fields:
                value = _ask_text(terminal_ui.line(field["label"]), required=field["required"])
                if value or field["required"]:
                    inputs[field["id"]] = value
            if not pipeline_tools._input(fields, inputs):
                terminal_ui.message("Some inputs do not match the workflow requirements.", kind="error")
                return []
            # Exact confirmation is requested after a fresh server review.
            return [*_commands(self.module), "create", name, objective, json.dumps(inputs), "--public-safe"]
        except EOFError:
            return []

    def choose(self, command, client, approved_workspace):
        """Return exact command parts, [] for local action, or None if unhandled."""
        key = command.strip().lower()
        if key in {"home", "menu"}:
            self.dashboard()
            return []
        if key in {"4", "back", "switch", "explore workflows"}:
            self.select()
            return []
        if self.module is None:
            return None
        if key == "1":
            return self._runs(client, approved_workspace)
        if key == "2":
            return self._create(client, approved_workspace)
        if key == "3":
            return self._runs(client, approved_workspace, assignment=True)
        if key == "5":
            return ["resources"]
        if key == "6":
            return [*module_cli.command_prefix(self.module), "help"]
        if key == "7":
            return ["logout"]
        if key == "0":
            return ["exit"]
        return None
