"""Optional, local guided launch and navigation for interactive terminals.

Existing commands remain available verbatim. The guided session selects a
workflow, and uses only the authorized, explicit command paths. Menu selection
does not constitute confirmation or grant access.
"""
import json
import sys

from . import module_cli, terminal_ui, pipeline_tools
from .errors import WorkflowError, HTTPStatusError, AccessDeniedError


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
        ("Open workspace", "Sign in once, then explore your runs.", ("login",)),
        ("Check service", "Check connection and sign-in availability.", ("readiness",)),
        ("Sign out", "Forget your saved session on this device.", ("logout",)),
    ]
    return _pick("Welcome to Pidailey", entries, hint="Enter opens your workspace. Back closes the app.", default=("login",))


def _workflow_choice():
    entries = [(label, module, module) for module, label in module_cli.MODULES.items()]
    return _pick("Explore workflows", entries, hint="Choose a workflow. Back exits the selector.")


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
        steps = row.get("steps")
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
            ("2", "Create run" if self.module != "video" else "Create run (not available yet)",
             "Start a new reviewed run (Full access required)." if self.module != "video" else
             "Native creation is not enabled; private drafts are available."),
            ("3", "Agent assignments", "See who is assigned to each step."),
            ("4", "Explore workflows", "Choose a different workflow."),
            ("5", "Resources", "View available resources if you have Full access."),
            ("6", "Command help", "Browse commands for this workflow."),
            ("7", "Sign out", "End and forget your saved session."),
            ("0", "Exit", "Close the app without signing out."),
        ], hint="Type a number, a normal command, or Home to return to this menu.")

    def _rows(self, client, workspace):
        if self.module == "video":
            return workspace.get("runs", [])
        data = terminal_ui.spinner(client.pipelines, label="Loading workflow runs")
        return [row for row in data["runs"] if row["pipeline"] == self.module]

    def _runs(self, client, approved_workspace, *, assignment=False):
        workspace = approved_workspace(client)
        run = _run_choice(self._rows(client, workspace), self.module)
        if run is None:
            return []
        if assignment:
            return ["video", "assignments", run] if self.module == "video" else [self.module, "agents", run]
        if workspace.get("access") == "full":
            action = _pick("Run: " + terminal_ui.line(run),
                 [("Open run", "View current progress and details.", "open"),
                  ("Delete run (not available yet)" if self.module == "video" else "Delete run",
                   "Native Video deletion is not enabled." if self.module == "video" else
                   "Review this exact run before confirming Git removal.", "delete")],
                 hint="Back returns to your workflow.", default="open")
            if action == "delete":
                # Native Video's coordinator has a separate lifecycle fence.
                # Until that backend is enabled, do not even request a preview.
                if self.module == "video":
                    terminal_ui.message("Native Video deletion is not available yet. Nothing was deleted.", kind="warning")
                else:
                    self._delete(client, run)
                return []
            if action is None:
                return []
        return [self.module, "run", run]

    def _delete(self, client, run):
        # Capture the selected scope, not a later menu state. The client
        # independently authorizes both preview and publication.
        pipeline = self.module
        try:
            review = terminal_ui.spinner(client.pipeline_deletion_review, pipeline, run,
                                         label="Reviewing exact run deletion")
            review = pipeline_tools._deletion_review(review, pipeline, run)
        except (WorkflowError, ValueError):
            terminal_ui.message("No deletion was submitted. Refresh the run and review again.", kind="warning")
            raise
        marker = "DELETE " + pipeline + "/" + run
        terminal_ui.message(
            f"Remove {pipeline}/{run} from Git? Revision {review['revision']}, "
            f"{review['file_count']} file(s), reviewed commit {review['source_head']}. "
            "This permanently retires this run ID; use a new ID for future runs. Managed data cleanup is separate.",
            kind="warning")
        try:
            # No trimming, casing normalization, default or generic YES.
            typed = input(f"Type {marker} exactly to delete, or Enter to cancel: ")
        except (EOFError, KeyboardInterrupt):
            typed = None
        if typed != marker:
            terminal_ui.message("Cancelled. No deletion was submitted.", kind="info")
            return
        try:
            result = terminal_ui.spinner(client.delete_pipeline_run, pipeline, run, review,
                                         confirmation=typed, confirmed=True,
                                         label="Verifying exact Git removal")
            result = pipeline_tools._deletion_result(result, pipeline, run, review)
        except AccessDeniedError:
            # Local fresh-role preflight blocked the actual submission.
            terminal_ui.message("Full access is no longer available. No deletion was submitted.", kind="warning")
            raise
        except (WorkflowError, KeyboardInterrupt) as exc:
            if isinstance(exc, HTTPStatusError) and exc.status == 409:
                terminal_ui.message("The run is busy, retired, or the reviewed source changed. Check current runs before a new review.", kind="warning")
            else:
                terminal_ui.message("Deletion outcome unconfirmed. Check current runs before any new attempt; do not retry automatically.", kind="warning")
            raise
        terminal_ui.message(
            f"Verified Git removal: {pipeline}/{run}. Commit {result['source_head']}. "
            "Managed data cleanup is separate and has not been verified here.",
            kind="success")

    def _create(self, client, approved_workspace):
        workspace = approved_workspace(client)
        if workspace.get("access") != "full":
            terminal_ui.message("Full access is required to create a run.", kind="warning")
            return []
        if self.module == "video":
            terminal_ui.message("Native Video run creation is not enabled in this terminal. A private draft is not a run.", kind="warning")
            kind = _pick("Create a private video draft instead?",
                         [(name.title(), "No canonical run or agent dispatch.", name)
                          for name in ("short", "video", "clip")],
                         hint="Back cancels.")
            return ["video", "draft", kind] if kind is not None else []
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
            quote = _ask_text("Your public-safe approval statement")
            # The usual pipeline CLI command still shows its final typed CONFIRM
            # before invoking the authenticated, revision-bound creation method.
            return [self.module, "create", name, objective, json.dumps(inputs), quote, "--public-safe"]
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
            return [self.module, "help"]
        if key == "7":
            return ["logout"]
        if key == "0":
            return ["exit"]
        return None
