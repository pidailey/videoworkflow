"""Optional, local guided launch and navigation for interactive terminals.

Existing commands remain available verbatim. Choosing a menu item selects a
read or an entry point; it never creates a run, confirms a mutation, or grants
access. Exact run selection comes only from the approved workspace projection.
"""
import sys

from . import module_cli, terminal_ui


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
    entries = [
        ("Open workspace", "Sign in once, then explore your runs.", ("login",)),
        ("Explore workflows", "Browse available frameworks and commands.", ("help",)),
        ("Check service", "Check connection and sign-in availability.", ("readiness",)),
        ("Sign out", "Forget your saved session on this device.", ("logout",)),
    ]
    return _pick("Welcome to Pidailey", entries, hint="Enter opens your workspace. Back closes the app.", default=("login",))


def dashboard():
    terminal_ui.menu("Your workspace", [
        ("1", "Show my runs", "View current video production runs."),
        ("2", "Open a run", "Choose a run and see its latest progress."),
        ("3", "Agent assignments", "See who's assigned to each step."),
        ("4", "Explore workflows", "Choose any of the supported frameworks."),
        ("5", "Resources", "View available resources if you have Full access."),
        ("6", "Command help", "Browse all commands, including advanced ones."),
        ("7", "Sign out", "End and forget your saved session."),
        ("0", "Exit", "Close the app without signing out."),
    ], hint="Type a number, a normal command, or Home to see this menu again.")


def _run_choice(workspace):
    rows = workspace.get("runs", []) if isinstance(workspace, dict) else []
    entries = []
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("name"), str):
            continue
        name = row["name"]
        title = terminal_ui.line(name)
        kind = terminal_ui.line(str(row.get("format") or "video")).upper()
        entries.append((title, kind, name))
    if not entries:
        terminal_ui.message("No shared video runs are currently available.", kind="info")
        return None
    return _pick("Choose a run", entries, hint="Back returns to your workspace.")


def choose(command, client, approved_workspace):
    """Return explicit CLI parts, [] for a local action, or None if unhandled.

    The callback reads a fresh authorized workspace and can raise an existing
    access or transport error. The caller retains all command/role guards.
    """
    key = command.strip().lower()
    if key in {"home", "menu"}:
        dashboard()
        return []
    if key == "1":
        return ["list-runs"]
    if key == "2":
        run = _run_choice(approved_workspace(client))
        return ["status", run] if run is not None else []
    if key == "3":
        return ["assignments"]
    if key == "4":
        entries = [(label, module, module) for module, label in module_cli.MODULES.items()]
        selected = _pick("Choose a workflow", entries, hint="Back returns to your workspace.")
        if selected is not None:
            return [selected, "list-runs"]
        return []
    if key == "5":
        return ["resources"]
    if key == "6":
        return ["help"]
    if key == "7":
        return ["logout"]
    if key == "0":
        return ["exit"]
    return None
