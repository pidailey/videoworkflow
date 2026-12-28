"""Command-line interface for the Pidailey Workflow Python package."""

import argparse
import json
import shlex
import sys
import threading
from itertools import cycle

from .client import WorkflowClient
from . import pipeline_cli, module_cli
from .account_tools import MANUAL_AGENTS, assignment_rows
from .errors import (
    AccessDeniedError, AuthenticationError, HTTPStatusError, InvalidCredentialsError, InvalidVerificationCodeError, ProtocolError, RateLimitError,
    RequestTimeoutError, TransportError, WorkflowError,
)

BANNER = "Installation complete.\nPython package created by Subhajit Maji."
_COMMANDS = "Choose a module: pidailey help"
_OPERATIONS = frozenset(("workspace", "list-runs", "status", "run", "assignments", "resources",
                         "plan", "draft", "assign", "assign-live", "users", "approve-user", "set-user-access", "revoke-user")) | pipeline_cli.COMMANDS | module_cli.INTERNAL_READS
_FULL_COMMANDS = frozenset(("resources", "draft", "assign", "assign-live", "users", "approve-user", "set-user-access", "revoke-user")) | pipeline_cli.WRITE_COMMANDS
_SCOPED_READS = frozenset(("resources", "plan", "users")) | pipeline_cli.READ_COMMANDS | module_cli.INTERNAL_READS
_END_SESSION = 2
_EXAMPLES = """Examples:
  pidailey-workflow help
  pidailey-workflow readiness
  pidailey-workflow login
  pidailey-workflow workspace
  pidailey-workflow list-runs
  pidailey-workflow status example-run
  pidailey-workflow run example-run
  pidailey-workflow assignments
  pidailey-workflow assignments example-run
  pidailey-workflow resources
  pidailey-workflow plan draft-current-short
  pidailey-workflow draft short
  pidailey-workflow assign draft-current-short 01-reference Gemini 0 0
  pidailey-workflow assign-live example-run 01-reference Gemini SOURCE_REV SOURCE_REVIEW
  pidailey-workflow users pending
  pidailey-workflow approve-user ACCOUNT_ID REVISION read_only
  pidailey-workflow set-user-access ACCOUNT_ID REVISION full
  pidailey-workflow revoke-user ACCOUNT_ID REVISION
  pidailey-workflow pipelines
  pidailey-workflow pipeline-run research example-run
  pidailey-workflow logout

Operational commands require email/password, emailed code and account approval
(owner approval or approval by a Full administrator).
Password and code input are visible. Use a private terminal; do not share your screen.
Read only and Full can view runs, recorded assignments and their own shadow plans.
Full can view resources, create drafts, save private choices, record explicit
canonical live manual handoffs and manage portal accounts. Every mutation requires
CONFIRM and fresh reviewed revisions where applicable. None and pending are locked.
Neither private choices nor canonical manual handoffs launch or dispatch agents.
No credentials or sessions are saved; logout within login ends that session.
The public readiness command reports service health only.
Use python -m pidailey_workflow in place of pidailey-workflow if preferred.
"""


def _parser():
    parser = argparse.ArgumentParser(
        prog="pidailey-workflow", description="Pidailey Workflow Python package",
        epilog=_EXAMPLES, formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("help", help="Show command descriptions and examples.")
    sub.add_parser("readiness", help="Check public portal readiness without signing in.")
    sub.add_parser("login", help="Open an interactive session; tokens stay in memory.")
    sub.add_parser("workspace", help="Sign in and show workspace status and shared runs.")
    sub.add_parser("list-runs", help="Sign in and list available shared run summaries.")
    status = sub.add_parser("status", aliases=["run"], help="Show one shared run (Read only or Full).")
    status.add_argument("run", metavar="RUN")
    assignments = sub.add_parser("assignments", help="Show recorded AI assignments (Read only or Full).")
    assignments.add_argument("run", metavar="RUN", nargs="?")
    sub.add_parser("resources", help="Show safe resource usage summary (Full access only).")
    plan = sub.add_parser("plan", help="Read your plan and live-source review (Read only or Full).")
    plan.add_argument("run", metavar="RUN")
    draft = sub.add_parser("draft", help="Create or refresh an unassigned account draft (Full; confirm).")
    draft.add_argument("format", choices=("short", "video", "clip"))
    assign = sub.add_parser("assign", help="Save a reviewed shadow plan choice (Full; confirm, no dispatch).")
    assign.add_argument("run", metavar="RUN")
    assign.add_argument("step", metavar="STEP")
    assign.add_argument("agent", metavar="AGENT")
    assign.add_argument("plan_revision", type=int, metavar="PLAN_REV")
    assign.add_argument("source_revision", type=int, metavar="SOURCE_REV")
    assign.add_argument("--source-review", metavar="SOURCE_REVIEW", help="Exact live source review for a private choice.")
    live_assign = sub.add_parser("assign-live", help="Record or clear one canonical manual handoff (Full; confirm, no dispatch).")
    live_assign.add_argument("run", metavar="RUN")
    live_assign.add_argument("step", metavar="STEP")
    live_assign.add_argument("agent", choices=(*MANUAL_AGENTS, "Unassigned"), metavar="AGENT")
    live_assign.add_argument("source_revision", type=int, metavar="SOURCE_REV")
    live_assign.add_argument("source_review", metavar="SOURCE_REVIEW")
    users = sub.add_parser("users", help="List one page of portal accounts (Full only).")
    users.add_argument("status", nargs="?", choices=("pending", "all"), default="pending")
    users.add_argument("after", nargs="?", metavar="CURSOR")
    for name, desc in (
        ("approve-user", "Approve a pending or revoked portal account with an explicit role"),
        ("set-user-access", "Change an approved portal account's access"),
        ("revoke-user", "Revoke a portal account and its sessions"),
    ):
        action = sub.add_parser(name, help=desc + " (Full; confirm).")
        action.add_argument("account", metavar="ACCOUNT_ID")
        action.add_argument("revision", type=int, metavar="REVISION")
        if name != "revoke-user":
            action.add_argument("access", choices=("full", "read_only", "none"))
    pipeline_cli.register(sub)
    sub.add_parser("logout", help="Explain how to end an interactive session.")
    return parser


def _spinner(call, *args):
    """Animate only an actual TTY with portable ASCII; leave pipes unchanged."""
    out = sys.stdout
    try:
        tty = out.isatty()
    except (AttributeError, OSError, ValueError):
        tty = False
    if not tty:
        return call(*args)
    try:
        out.write("\r|")
        out.flush()
    except (OSError, ValueError):
        return call(*args)

    stopped = threading.Event()

    def rotate():
        try:
            for frame in cycle(("/", "-", "\\", "|")):
                if stopped.wait(0.12):
                    return
                out.write("\r" + frame)
                out.flush()
        except (OSError, ValueError):
            return

    worker = threading.Thread(target=rotate, daemon=True)
    try:
        try:
            worker.start()
        except RuntimeError:
            # Terminals/interpreters without threads still submit exactly once.
            stopped.set()
        return call(*args)
    finally:
        stopped.set()
        if worker.ident is not None:
            worker.join(timeout=0.5)
        if not worker.is_alive():
            try:
                out.write("\r \r")
                out.flush()
            except (OSError, ValueError):
                pass


def _authenticate(client):
    email = input("Email: ").strip()
    password = input("Password: ")
    try:
        challenge = _spinner(client.begin_login, email, password)
    finally:
        del password
    code = input("CODE: ").strip()
    try:
        _spinner(client.verify, challenge, code)
    finally:
        del code, challenge


def _json(value):
    print(json.dumps(value, indent=2, ensure_ascii=True))


def _report_error(exc):
    if isinstance(exc, InvalidCredentialsError):
        message = exc.code
    elif isinstance(exc, InvalidVerificationCodeError):
        message = "The verification code is invalid or expired. Request a new code."
    elif isinstance(exc, AccessDeniedError):
        if exc.status == "pending":
            message = "Account approval is pending. Operational commands are unavailable."
        elif exc.access == "none":
            message = "Your account has not been granted operational access."
        else:
            message = "Full access is required for this operation."
    elif isinstance(exc, AuthenticationError):
        message = "Authentication required or account access changed."
    elif isinstance(exc, RateLimitError):
        message = "Too many attempts. Try again later."
        if exc.retry_after is not None:
            message += f" Retry after {exc.retry_after} seconds."
    elif isinstance(exc, HTTPStatusError):
        if exc.status == 409:
            message = "Plan or account changed. Reload and review before confirming again."
        else:
            message = f"Workflow request failed (HTTP {exc.status})."
    elif isinstance(exc, ProtocolError):
        message = "The Workflow portal returned an unexpected response."
    elif isinstance(exc, RequestTimeoutError):
        message = ("Workflow request timed out. Check your connection using pidailey readiness; "
                   "if you requested a code, wait for email before retrying.")
    elif isinstance(exc, TransportError):
        message = "Unable to contact the Workflow portal. Try pidailey readiness to check your connection."
    elif isinstance(exc, ValueError):
        message = "Invalid input."
    else:
        message = "Workflow request failed."
    print(message, file=sys.stderr, flush=True)


def _approved_workspace(client):
    workspace = client.workspace()
    if workspace["status"] != "approved" or workspace["access"] == "none":
        raise AccessDeniedError(workspace["status"], workspace["access"])
    if workspace["access"] not in ("read_only", "full"):
        raise ProtocolError("Unexpected account access status.")
    return workspace


def _confirm(message):
    print(message, flush=True)
    if input("Type CONFIRM to continue: ") != "CONFIRM":
        print("Cancelled without changes.")
        return False
    return True


def _after_user_change(client):
    # A Full user may revoke/demote their own account. Show the confirmed
    # mutation first, then refresh actor access before any further command.
    try:
        state = client.workspace()
    except (WorkflowError, ValueError):
        print("Account change saved. Session ended; sign in again to check access.")
        return _END_SESSION
    if state["status"] != "approved" or state["access"] not in ("full", "read_only"):
        print("Account change saved. Operational access ended.")
        return _END_SESSION
    if state["access"] != "full":
        print("Account change saved. Your access is now Read only.")
    return 0


def _action(client, command, run=None, *, workspace=None, options=None):
    # These public client methods already read and recheck current workspace
    # before their scoped GET. Do not duplicate the preflight in interactive
    # mode. Initial authentication and post-confirmation mutation checks remain.
    if workspace is None and command not in _SCOPED_READS:
        workspace = _approved_workspace(client)
    if workspace is not None and command in _FULL_COMMANDS and workspace["access"] != "full":
        raise AccessDeniedError(workspace["status"], workspace["access"], full=True)
    # Only the authenticated, approved projection is used. Every subsequent
    # action obtains a fresh projection and re-checks the server status.
    if command in module_cli.INTERNAL_READS:
        _json(module_cli.scoped_catalog(client,command,options.pipeline))
        return 0
    if command in pipeline_cli.COMMANDS:
        return pipeline_cli.execute(client, command, options, _confirm, _json)
    if command == "workspace":
        _json({"status": workspace["status"], "access": workspace["access"], "runs": workspace["runs"]})
    elif command == "list-runs":
        _json(workspace["runs"])
    elif command in ("status", "run"):
        summary = next((row for row in workspace["runs"] if row["name"] == run), None)
        if summary is None:
            print("Run is not in the approved shared-run projection.", file=sys.stderr)
            return 1
        _json(summary)
    elif command == "assignments":
        _json(assignment_rows(workspace, run))
    elif command == "resources":
        _json(client.resources())
    elif command == "plan":
        _json(client.assignment_plan(run))
    elif command == "draft":
        if not _confirm(f"Create or refresh your {options.format} shadow draft? No canonical run is created."):
            return 1
        _json(client.create_assignment_draft(options.format, confirmed=True))
    elif command == "assign":
        if not _confirm(f"Save {options.agent} for {options.run}/{options.step} "
                        f"(plan {options.plan_revision}, source {options.source_revision})? No agent is dispatched."):
            return 1
        _json(client.assign_agent(options.run, options.step, options.agent,
                                 expected_plan_revision=options.plan_revision,
                                 expected_source_revision=options.source_revision,
                                 **({"expected_source_review": options.source_review} if options.source_review else {}),
                                 confirmed=True))
    elif command == "assign-live":
        agent = None if options.agent == "Unassigned" else options.agent
        selection = f"to {agent}" if agent is not None else "as Unassigned"
        if not _confirm(f"Record canonical manual handoff of {options.run}/{options.step} {selection} "
                        f"(source revision {options.source_revision})? No agent is dispatched."):
            return 1
        try:
            result = client.assign_live_agent(options.run, options.step, agent,
                                              expected_source_revision=options.source_revision,
                                              expected_source_review=options.source_review, confirmed=True)
        except (TransportError, ProtocolError, HTTPStatusError) as exc:
            if isinstance(exc, (TransportError, ProtocolError)) or exc.status >= 500:
                print("Manual assignment outcome unconfirmed. Review a fresh plan before any retry.", file=sys.stderr)
            raise
        _json(result)
    elif command == "users":
        _json(client.list_users(options.status, after=options.after))
    elif command in ("approve-user", "set-user-access", "revoke-user"):
        action = {"approve-user": "approve", "set-user-access": "access", "revoke-user": "revoke"}[command]
        access = getattr(options, "access", None)
        description = (f"{action} portal account {options.account}, revision {options.revision}"
                       + (f", role {access}" if access is not None else ", revoke active sessions"))
        if not _confirm(description + "?"):
            return 1
        _json(client.update_user(options.account, revision=options.revision, action=action,
                                 access=access, confirmed=True))
        return _after_user_change(client)
    return 0


def _interactive(client):
    print("AUTHORIZED\nTo get started, use command: pidailey help", flush=True)
    while True:
        try:
            command_line = input("pidailey-workflow> ")
        except EOFError:
            return 0
        try:
            parts = shlex.split(command_line)
        except ValueError:
            print(_COMMANDS)
            continue
        if parts and parts[0] in ("pidailey", "/pidailey", "pidailey-workflow", "/pidailey-workflow"):
            parts = parts[1:]
        if not parts:
            continue
        command = parts[0]
        if command in ("logout", "exit", "quit") and len(parts) == 1:
            return 0
        if parts in (["help"],["--help"],["-h"]):
            print(module_cli.top_help())
            continue
        result=module_cli.route(parts)
        if result and result[0] in ("help","error"):
            print(result[1],file=sys.stdout if result[0]=="help" else sys.stderr)
            continue
        if result and result[0]=="legacy":
            parts=result[1]
        if result and result[0]=="namespace":
            options=result[1]
        else:
            if parts[0] not in _OPERATIONS:
                print(_COMMANDS)
                continue
            try:
                options = _parser().parse_args(parts)
            except SystemExit:
                continue
        command=options.command
        try:
            result = _action(client, command, getattr(options, "run", None), options=options)
            if result == _END_SESSION:
                return 0
        except AuthenticationError:
            raise
        except AccessDeniedError as exc:
            if exc.status != "approved" or exc.access == "none":
                raise
            _report_error(exc)
        except (WorkflowError, ValueError) as exc:
            _report_error(exc)


def _authenticated_command(client, args):
    authenticated = False
    result = 0
    try:
        _authenticate(client)
        authenticated = True
        workspace = _spinner(_approved_workspace, client)
        if args.command == "login":
            result = _interactive(client)
        else:
            result = _action(client, args.command, getattr(args, "run", None), workspace=workspace, options=args)
            if result == _END_SESSION:
                result = 0
    except (WorkflowError, ValueError) as exc:
        _report_error(exc)
        result = 1
    except EOFError:
        print("Input ended.", file=sys.stderr)
        result = 1
    except KeyboardInterrupt:
        print("\nCancelled.", file=sys.stderr)
        result = 130
    finally:
        if authenticated:
            try:
                client.logout()
                if args.command == "login":
                    print("Signed out.")
            except (WorkflowError, ValueError) as exc:
                _report_error(exc)
                print("Local session cleared; server logout could not be confirmed.", file=sys.stderr)
                if result == 0:
                    result = 1
            except KeyboardInterrupt:
                print("\nLocal session cleared; server logout could not be confirmed.", file=sys.stderr)
                if result == 0:
                    result = 130
    return result


def main(argv=None):
    """Run a command; no arguments prints only the installation banner."""
    parts = list(sys.argv[1:] if argv is None else argv)
    if parts in (["help"],["--help"],["-h"]):
        print(module_cli.top_help())
        return 0
    routed = module_cli.route(parts)
    if routed and routed[0] in ("help","error"):
        print(routed[1], file=sys.stdout if routed[0]=="help" else sys.stderr)
        return 0 if routed[0]=="help" else 1
    if routed and routed[0]=="namespace":
        args = routed[1]
    else:
        if routed and routed[0]=="legacy":
            parts = routed[1]
        parser = _parser()
        args = parser.parse_args(parts)
    if args.command is None:
        print(BANNER)
        return 0
    if args.command == "help":
        print(module_cli.top_help())
        return 0
    if args.command == "logout":
        print("No stored CLI session. Use logout inside an interactive login session.")
        return 0
    if args.command == "pipeline-resolve":
        try:
            return pipeline_cli.execute(None,args.command,args,_confirm,_json)
        except ValueError as exc:
            _report_error(exc)
            return 1
    client = WorkflowClient()
    if args.command == "readiness":
        try:
            _json(client.readiness())
            return 0
        except (WorkflowError, ValueError) as exc:
            _report_error(exc)
            return 1
        except KeyboardInterrupt:
            print("\nCancelled.", file=sys.stderr)
            return 130
    return _authenticated_command(client, args)
