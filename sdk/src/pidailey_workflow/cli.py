"""Command-line interface for the Pidailey Workflow Python package."""

import argparse
import json
import shlex
import sys

from .client import WorkflowClient
from .terminal import SecureInputUnavailable, masked_input
from .errors import (
    AccessDeniedError, AuthenticationError, HTTPStatusError, ProtocolError, RateLimitError,
    RequestTimeoutError, TransportError, WorkflowError,
)

BANNER = "Installation complete.\nPython package created by Subhajit Maji."
_COMMANDS = "Commands: workspace | list-runs | status RUN (run RUN) | assignments [RUN] | resources (Full only) | logout | help"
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
  pidailey-workflow logout

Operational commands require email/password, emailed code and owner approval.
Passwords and codes are masked with ● in supported secure terminals.
Read only and Full access can view runs and recorded assignments.
Only Full access can view the safe resource summary. None and pending are locked.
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
    sub.add_parser("logout", help="Explain how to end an interactive session.")
    return parser


def _authenticate(client):
    email = input("Email: ").strip()
    password = masked_input("Password (hidden as ●, press Return): ")
    try:
        print("Password entered. Requesting email verification code...", flush=True)
        challenge = client.begin_login(email, password)
    finally:
        del password
    print("Check your mail inbox for a six digit code.", flush=True)
    code = masked_input("Verification code (hidden as ●, press Return): ")
    try:
        print("Code entered. Verifying your account and owner access...", flush=True)
        client.verify(challenge, code)
    finally:
        del code, challenge


def _json(value):
    print(json.dumps(value, indent=2, ensure_ascii=True))


def _report_error(exc):
    if isinstance(exc, SecureInputUnavailable):
        message = ("This terminal cannot provide secure masked input. No visible-input fallback is used. "
                   "Use a terminal with secure TTY input, or open https://workflow.pidailey.workers.dev/login in your browser. "
                   "If terminal input remains affected, restart the terminal.")
    elif isinstance(exc, AccessDeniedError):
        if exc.status == "pending":
            message = "Owner approval is pending. Operational commands are unavailable."
        elif exc.access == "none":
            message = "The owner has not granted operational access."
        else:
            message = "Full access is required for this operation."
    elif isinstance(exc, AuthenticationError):
        message = "Authentication required or account access changed."
    elif isinstance(exc, RateLimitError):
        message = "Too many attempts. Try again later."
        if exc.retry_after is not None:
            message += f" Retry after {exc.retry_after} seconds."
    elif isinstance(exc, HTTPStatusError):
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


def _action(client, command, run=None, *, workspace=None):
    if workspace is None:
        workspace = _approved_workspace(client)
    # Only the authenticated, approved projection is used. Every subsequent
    # action obtains a fresh projection and re-checks the server status.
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
        _json([
            {"run": row["name"], "step": step["id"], "state": step["state"], "agent": step["agent"]}
            for row in workspace["runs"] if run is None or row["name"] == run
            for step in row["steps"] if "agent" in step
        ])
    elif command == "resources":
        if workspace["access"] != "full":
            raise AccessDeniedError(workspace["status"], workspace["access"], full=True)
        _json(client.resources())
    return 0


def _interactive(client, workspace):
    print("Signed in. Owner approval confirmed. Access: " + workspace["access"] + ". " + _COMMANDS)
    _action(client, "workspace", workspace=workspace)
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
        if not parts:
            continue
        command = parts[0]
        if command in ("logout", "exit", "quit") and len(parts) == 1:
            return 0
        if command == "help" and len(parts) == 1:
            _parser().print_help()
            continue
        if not ((command in ("workspace", "list-runs", "resources") and len(parts) == 1)
                or (command in ("status", "run") and len(parts) == 2)
                or (command == "assignments" and len(parts) in (1, 2))):
            print(_COMMANDS)
            continue
        try:
            _action(client, command, parts[1] if len(parts) == 2 else None)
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
        workspace = _approved_workspace(client)
        if args.command == "login":
            result = _interactive(client, workspace)
        else:
            result = _action(client, args.command, getattr(args, "run", None), workspace=workspace)
    except (WorkflowError, ValueError, SecureInputUnavailable) as exc:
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
    parser = _parser()
    args = parser.parse_args(argv)
    if args.command is None:
        print(BANNER)
        return 0
    if args.command == "help":
        parser.print_help()
        return 0
    if args.command == "logout":
        print("No stored CLI session. Use logout inside an interactive login session.")
        return 0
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
