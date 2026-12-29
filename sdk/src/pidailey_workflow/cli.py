"""Command-line interface for the Pidailey Workflow Python package."""

import argparse
import getpass
import os
import shlex
import sys
import warnings

from .client import WorkflowClient
from .auth_token import normalized_token, read_auth_file
from .session_store import open_session_store, SessionStoreError
from . import pipeline_cli, module_cli, terminal_ui, guided_cli, lifecycle_cli
from .account_tools import MANUAL_AGENTS, assignment_rows, canonical_agent, new_draft_id
from .errors import (
    AccessDeniedError, AuthenticationError, HTTPStatusError, InvalidCredentialsError, InvalidVerificationCodeError, ProtocolError, RateLimitError,
    RequestTimeoutError, TransportError, WorkflowError,
)

BANNER = "Installation complete.\nPython package created by Subhajit Maji."
_COMMANDS = "Choose a module: pidailey help"
_OPERATIONS = frozenset(("workspace", "list-runs", "status", "run", "assignments", "resources",
                         "plan", "draft", "assign", "assign-live", "users", "restore-user", "set-user-access", "revoke-user")) | pipeline_cli.COMMANDS | module_cli.INTERNAL_READS | lifecycle_cli.COMMANDS
_FULL_COMMANDS = frozenset(("resources", "draft", "assign", "assign-live", "users", "restore-user", "set-user-access", "revoke-user")) | pipeline_cli.WRITE_COMMANDS | lifecycle_cli.COMMANDS
_OWNER_COMMANDS = frozenset(("users", "restore-user", "set-user-access", "revoke-user"))
_SCOPED_READS = frozenset(("resources", "plan", "users")) | pipeline_cli.READ_COMMANDS | module_cli.INTERNAL_READS
_END_SESSION = 2
_SIGN_OUT = 3


def _parser():
    parser = argparse.ArgumentParser(
        prog="pidailey-workflow", description="Pidailey Workflow Python package",
        epilog="Discover current modules with pidailey help.",
    )
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("help", help="Show command descriptions and examples.")
    sub.add_parser("readiness", help="Check public portal readiness without signing in.")
    login = sub.add_parser("login", help="Sign in with an auth token or restore a saved session.")
    login.add_argument("key_mode", nargs="?", choices=("written_key",), help=argparse.SUPPRESS)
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
    draft.add_argument("--route", choices=("topic", "reference"), help="Required for current Video v8 drafts.")
    assign = sub.add_parser("assign", help="Save a reviewed shadow plan choice (Full; confirm, no dispatch).")
    assign.add_argument("run", metavar="RUN")
    assign.add_argument("step", metavar="STEP")
    assign.add_argument("agent", type=canonical_agent, metavar="AGENT")
    assign.add_argument("plan_revision", type=int, metavar="PLAN_REV")
    assign.add_argument("source_revision", type=int, metavar="SOURCE_REV")
    assign.add_argument("--source-review", metavar="SOURCE_REVIEW", help="Exact live source review for a private choice.")
    live_assign = sub.add_parser("assign-live", help="Record or clear one canonical manual handoff (Full; confirm, no dispatch).")
    live_assign.add_argument("run", metavar="RUN")
    live_assign.add_argument("step", metavar="STEP")
    live_assign.add_argument("agent", type=canonical_agent, choices=(*MANUAL_AGENTS, "Unassigned"), metavar="AGENT")
    live_assign.add_argument("source_revision", type=int, metavar="SOURCE_REV")
    live_assign.add_argument("source_review", metavar="SOURCE_REVIEW")
    users = sub.add_parser("users", help="List one page of portal accounts (Workflow owner only).")
    users.add_argument("status", nargs="?", choices=("pending", "all"), default="all", metavar="all")
    users.add_argument("after", nargs="?", metavar="CURSOR")
    for name, desc in (
        ("restore-user", "Restore a revoked portal account with an explicit role"),
        ("set-user-access", "Change an approved portal account's access"),
        ("revoke-user", "Revoke a portal account and its sessions"),
    ):
        action = sub.add_parser(name, help=desc + " (Workflow owner; confirm).")
        action.add_argument("account", metavar="ACCOUNT_ID")
        action.add_argument("revision", type=int, metavar="REVISION")
        if name != "revoke-user":
            action.add_argument("access", choices=("full", "read_only", "none"))
    pipeline_cli.register(sub)
    lifecycle_cli.register(sub)
    sub.add_parser("logout", help="Revoke and remove the saved CLI session.")
    return parser


def _spinner(call, *args, label="Connecting to Workflow", **kwargs):
    return terminal_ui.spinner(call, *args, label=label, **kwargs)


def _tty_input():
    try:
        return sys.stdin.isatty()
    except (AttributeError, OSError, ValueError):
        return False


class _SecureInputUnavailable(WorkflowError):
    pass


def _secret(prompt):
    # Explicit redirected input remains supported for existing scripts. The
    # hidden-input path must never fall back to an echoing prompt.
    if not _tty_input():
        return input(prompt)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            return getpass.getpass(prompt)
    except (getpass.GetPassWarning, OSError):
        raise _SecureInputUnavailable() from None


def _visible_credential(prompt, hide_flag):
    """Visible entry, without retaining the credential in CLI history."""
    hide = bool(hide_flag) and os.environ.get(hide_flag, "").strip().lower() in (
        "1", "true", "yes", "on")
    if hide:
        return _secret(prompt)
    # Python input can add the line to GNU readline history if loaded.
    # Remove any history entries created by this specific prompt.
    history = sys.modules.get("readline")
    previous = None
    if history is not None:
        try:
            previous = history.get_current_history_length()
        except (AttributeError, OSError, ValueError):
            pass
    try:
        return input(prompt)
    finally:
        if history is not None and previous is not None:
            try:
                while history.get_current_history_length() > previous:
                    history.remove_history_item(history.get_current_history_length() - 1)
            except (AttributeError, OSError, ValueError):
                # Never include user input or raw backend exceptions in output.
                pass


def _verification_code():
    return _visible_credential("CODE: ", "PIDAILEY_HIDE_CODE")


def _authenticate(client, *, written=False):
    if written:
        # Do not fall back to an echoing terminal for the written secret.
        if not _tty_input():
            raise _SecureInputUnavailable()
        key = normalized_token(_secret("Auth token: "))
    else:
        path = _visible_credential("Auth token (drag auth.subhajitkey here or enter its path): ", "")
        try:
            key = read_auth_file(path)
        finally:
            del path
    try:
        result = _spinner(client.begin_login, key, label="Requesting verification code")
    finally:
        del key
    # Explicit display of the verified, bound address is restricted to a real
    # human terminal; scripted output/JSON never exposes the address.
    if terminal_ui.is_interactive(sys.stderr):
        print("Verification code has been sent to " + result["email"] + ".", file=sys.stderr)
    if terminal_ui.is_interactive(sys.stderr):
        print("Please check your inbox for the six digit code.", file=sys.stderr)
    try:
        code = _verification_code().strip()
        try:
            _spinner(client.verify, result["challenge"], code, label="Verifying sign-in")
        finally:
            del code
    finally:
        del result


def _json(value):
    terminal_ui.emit(value)


def _report_error(exc):
    if isinstance(exc, _SecureInputUnavailable):
        message = "Hidden input unavailable. Use a private compatible terminal."
    elif isinstance(exc, InvalidCredentialsError):
        message = ("Auth token was not accepted. Check the registered auth.subhajitkey file."
                   if terminal_ui.is_interactive(sys.stderr) else exc.code)
    elif isinstance(exc, InvalidVerificationCodeError):
        message = "The verification code is invalid or expired. Request a new code."
    elif isinstance(exc, AccessDeniedError):
        if exc.owner_required:
            message = "Only the verified Workflow owner can manage account access."
        elif exc.status == "pending":
            message = "Account is not active. Operational commands are unavailable."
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
    terminal_ui.message(message, kind="error", stream=sys.stderr)


def _approved_workspace(client):
    workspace = client.workspace()
    if workspace["status"] != "approved" or workspace["access"] == "none":
        raise AccessDeniedError(workspace["status"], workspace["access"])
    if workspace["access"] not in ("read_only", "full"):
        raise ProtocolError("Unexpected account access status.")
    return workspace


def _confirm(message):
    terminal_ui.message(message, kind="warning")
    if input("Type CONFIRM to continue: ") != "CONFIRM":
        print("Cancelled without changes.")
        return False
    return True


def _after_user_change(client):
    # Show the confirmed change, then refresh authority. The owner cannot
    # revoke or demote their protected account; another session change may
    # still terminate operations.
    try:
        state = client.workspace()
    except (WorkflowError, ValueError):
        print("Account change saved. Session ended; sign in again to check access.")
        return _END_SESSION
    if state["status"] != "approved" or state["access"] not in ("full", "read_only"):
        print("Account change saved. Operational access ended.")
        return _END_SESSION
    if state.get("can_admin_users") is not True:
        print("Account change saved. Account administration authority ended.")
    return 0


def _action(client, command, run=None, *, workspace=None, options=None):
    # These public client methods already read and recheck current workspace
    # before their scoped GET. Do not duplicate the preflight in interactive
    # mode. Initial authentication and post-confirmation mutation checks remain.
    if workspace is None and command not in _SCOPED_READS:
        workspace = _spinner(_approved_workspace, client, label="Refreshing access")
    if workspace is not None and command in _OWNER_COMMANDS and workspace.get("can_admin_users") is not True:
        raise AccessDeniedError(workspace["status"], workspace["access"], owner=True)
    if workspace is not None and command in _FULL_COMMANDS and workspace["access"] != "full":
        raise AccessDeniedError(workspace["status"], workspace["access"], full=True)
    # Only the authenticated, approved projection is used. Every subsequent
    # action obtains a fresh projection and re-checks the server status.
    if command in module_cli.INTERNAL_READS:
        _json(_spinner(module_cli.scoped_catalog, client, command, options.pipeline, label="Loading workflow"))
        return 0
    if command in lifecycle_cli.COMMANDS:
        return lifecycle_cli.execute(client, command, options, _json)
    if command in pipeline_cli.COMMANDS:
        return pipeline_cli.execute(client, command, options, _confirm, _json)
    if command == "workspace":
        _json({"status": workspace["status"], "access": workspace["access"], "runs": workspace["runs"],
               **({"can_admin_users": workspace["can_admin_users"]} if "can_admin_users" in workspace else {})})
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
        _json(_spinner(client.resources, label="Loading resource usage"))
    elif command == "plan":
        _json(_spinner(client.assignment_plan, run, label="Loading assignment plan"))
    elif command == "draft":
        kwargs = {}
        if options.route is not None:
            kwargs["route"] = options.route
        run = new_draft_id(options.format, **kwargs)
        if not _confirm(f"Create or refresh the {run} private shadow draft? No canonical run is created."):
            return 1
        _json(_spinner(client.create_assignment_draft, options.format, confirmed=True,
                       **kwargs, label="Creating reviewed draft"))
    elif command == "assign":
        if not _confirm(f"Save {options.agent} for {options.run}/{options.step} "
                        f"(plan {options.plan_revision}, source {options.source_revision})? No agent is dispatched."):
            return 1
        _json(_spinner(client.assign_agent, options.run, options.step, options.agent, label="Saving reviewed choice",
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
            result = _spinner(client.assign_live_agent, options.run, options.step, agent, label="Recording confirmed handoff",
                                              expected_source_revision=options.source_revision,
                                              expected_source_review=options.source_review, confirmed=True)
        except (TransportError, ProtocolError, HTTPStatusError) as exc:
            if isinstance(exc, (TransportError, ProtocolError)) or exc.status >= 500:
                print("Manual assignment outcome unconfirmed. Review a fresh plan before any retry.", file=sys.stderr)
            raise
        _json(result)
    elif command == "users":
        _json(_spinner(client.list_users, options.status, after=options.after, label="Loading accounts"))
    elif command in ("restore-user", "set-user-access", "revoke-user"):
        action = {"restore-user": "restore", "set-user-access": "access", "revoke-user": "revoke"}[command]
        access = getattr(options, "access", None)
        description = (f"{action} portal account {options.account}, revision {options.revision}"
                       + (f", role {access}" if access is not None else ", revoke active sessions"))
        if not _confirm(description + "?"):
            return 1
        _json(_spinner(client.update_user, options.account, revision=options.revision, action=action, label="Applying reviewed account change",
                                 access=access, confirmed=True))
        return _after_user_change(client)
    return 0


def _interactive(client):
    terminal_ui.welcome()
    navigation = guided_cli.WorkspaceNavigation() if guided_cli.available() else None
    if navigation is not None and not navigation.select():
        return 0
    while True:
        try:
            command_line = input(terminal_ui.prompt())
        except EOFError:
            return 0
        try:
            selected = (navigation.choose(command_line, client,
                        lambda c: _spinner(_approved_workspace, c, label="Checking workflow access"))
                        if navigation is not None else None)
            parts = shlex.split(command_line) if selected is None else selected
        except AuthenticationError:
            raise
        except AccessDeniedError as exc:
            if exc.status != "approved" or exc.access == "none":
                raise
            _report_error(exc)
            continue
        except WorkflowError as exc:
            _report_error(exc)
            continue
        except ValueError:
            print(_COMMANDS)
            continue
        if parts and parts[0] in ("pidailey", "/pidailey", "pidailey-workflow", "/pidailey-workflow"):
            parts = parts[1:]
        if not parts:
            continue
        command = parts[0]
        if command in ("logout", "exit", "quit") and len(parts) == 1:
            return _SIGN_OUT if command == "logout" else 0
        if parts in (["help"],["--help"],["-h"]):
            terminal_ui.help_text(module_cli.top_help())
            continue
        result=module_cli.route(parts)
        if result and result[0] in ("help","error"):
            terminal_ui.help_text(result[1]) if result[0]=="help" else terminal_ui.message(result[1], kind="error", stream=sys.stderr)
            continue
        if result and result[0]=="legacy":
            parts=result[1]
        if result and result[0]=="namespace":
            options=result[1]
        else:
            if parts[0] == "approve-user":
                parts = ["restore-user", *parts[1:]]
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
                return _END_SESSION
        except AuthenticationError:
            raise
        except AccessDeniedError as exc:
            if exc.status != "approved" or exc.access == "none":
                raise
            _report_error(exc)
        except (WorkflowError, ValueError) as exc:
            _report_error(exc)


def _storage_warning():
    print("This terminal cannot access a secure credential store; this sign-in is temporary.", file=sys.stderr)


def _clear_saved(store, saved):
    if store is None or saved is None:
        return True
    try:
        store.clear(saved)
        return True
    except SessionStoreError:
        print("Saved session could not be removed from secure storage.", file=sys.stderr)
        return False


def _finish_logout(client, store, saved, result, *, announce=False):
    cleared = False
    try:
        cleared = _clear_saved(store, saved)
        if saved is not None and client._session_record() is None:
            # Authentication errors clear the in-memory handle. Revocation
            # is still appropriate for this exact saved token, never reuse
            # it for another operation.
            try:
                client._restore_session(saved)
            except ValueError:
                pass
        _spinner(client.logout, label="Signing out")
        if announce and cleared:
            print("Signed out.")
        elif not cleared:
            print("Server session revoked; the invalid local record could not be removed.", file=sys.stderr)
    except (WorkflowError, ValueError) as exc:
        _report_error(exc)
        print("Local session cleared; server logout could not be confirmed." if cleared else
              "Local removal and server logout could not be confirmed.", file=sys.stderr)
        if result == 0:
            result = 1
    except KeyboardInterrupt:
        print("\nLocal session cleared; server logout could not be confirmed." if cleared else
              "\nLocal removal and server logout could not be confirmed.", file=sys.stderr)
        if result == 0:
            result = 130
    return result if cleared or result else 1


def _logout_saved():
    try:
        store = open_session_store()
        if store is None:
            print("No stored CLI session is accessible. Secure session storage is unavailable.")
            return 0
        saved = _spinner(store.load, label="Opening secure stored session")
    except KeyboardInterrupt:
        print("\nCancelled.", file=sys.stderr)
        return 130
    except SessionStoreError:
        print("Unable to read secure session storage; logout could not be confirmed.", file=sys.stderr)
        return 1
    if saved is None:
        print("No stored CLI session.")
        return 0
    client = WorkflowClient()
    try:
        client._restore_session(saved)
    except ValueError:
        # An expired record may cross the clock boundary after the read.
        if _clear_saved(store, saved):
            print("No active saved CLI session.")
            return 0
        return 1
    return _finish_logout(client, store, saved, 0, announce=True)


def _authenticated_command(client, args):
    # Scripts supplying credentials retain the existing temporary-session
    # contract. A terminal user can also redirect stdout and keep sign-in.
    written = getattr(args, "key_mode", None) == "written_key"
    use_storage = _tty_input() and os.environ.get("PIDAILEY_NO_REMEMBER", "").strip().lower() not in ("1", "true", "yes", "on")
    store = saved = None
    try:
        if use_storage:
            store = _spinner(open_session_store, client.origin, label="Checking secure saved sign-in")
            if store is not None:
                saved = _spinner(store.load, label="Opening secure stored session")
                if written and saved is not None:
                    # Explicit token sign-in must never silently reuse another
                    # identity or overwrite its remembered session. Use this
                    # invocation temporarily instead.
                    store = saved = None
                    use_storage = False
    except SessionStoreError:
        store = None
    except KeyboardInterrupt:
        print("\nCancelled.", file=sys.stderr)
        return 130
    if use_storage and store is None:
        _storage_warning()

    authenticated = False
    workspace = None
    revoke = False
    result = 0
    try:
        if saved is not None:
            try:
                client._restore_session(saved)
                authenticated = True
                # No cached role or authorization. The normal server workspace
                # authorization is required before every resumed invocation.
                workspace = _spinner(_approved_workspace, client, label="Checking workspace access")
            except AuthenticationError as exc:
                # 401 is expired/absent/revoked; use a fresh *user* login.
                # A 403 is an authority change: end the invocation, never
                # auto-retry the action or immediately start another sign-in.
                if exc.status != 401:
                    revoke = True
                    raise
                if not _clear_saved(store, saved):
                    revoke = True
                    raise
                saved = None
                authenticated = False
            except ValueError:
                # Local expiry between loading and attaching. No server
                # action occurred; allow a fresh login only if cleared.
                if authenticated or not _clear_saved(store, saved):
                    revoke = True
                    raise
                saved = None
        if workspace is None:
            _authenticate(client, written=getattr(args, "key_mode", None) == "written_key")
            authenticated = True
            workspace = _spinner(_approved_workspace, client, label="Checking workspace access")
            if store is not None:
                record = client._session_record()
                if record is not None:
                    try:
                        _spinner(store.save, record, label="Remembering verified session")
                        saved = record
                    except SessionStoreError:
                        _storage_warning()
                        # The OS may report a failed write after performing
                        # it. Remove any matching record before revocation.
                        _clear_saved(store, record)
                else:
                    _storage_warning()
        if args.command == "login":
            result = _interactive(client)
        else:
            result = _action(client, args.command, getattr(args, "run", None), workspace=workspace, options=args)
        if result in (_END_SESSION, _SIGN_OUT):
            revoke = True
            result = 0
    except (WorkflowError, ValueError) as exc:
        if isinstance(exc, AuthenticationError) or (isinstance(exc, AccessDeniedError)
                and (exc.status != "approved" or exc.access == "none")):
            revoke = True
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
            if saved is None or revoke:
                result = _finish_logout(client, store, saved, result, announce=args.command == "login")
            else:
                # Exit/quit ends only this process. A valid saved session
                # remains available for a later fresh server check.
                client._discard_session()
    return result


def main(argv=None):
    if not os.getenv("PIDAILEY_SDK_SENTRY_DSN"):
        return _main(argv)
    from .monitoring import monitored
    return monitored(lambda: _main(argv), "Workflow CLI", "PIDAILEY_SDK_SENTRY_DSN")


def _main(argv=None):
    """Run a guided interactive launch or preserve existing scripted commands."""
    parts = list(sys.argv[1:] if argv is None else argv)
    if parts in (["version"], ["--version"]):
        from importlib.metadata import version, PackageNotFoundError
        try:
            print("pidailey " + version("pidailey"))
        except PackageNotFoundError:
            print("pidailey (source checkout)")
        return 0
    if not parts and guided_cli.available():
        try:
            chosen = guided_cli.launch()
        except KeyboardInterrupt:
            print("\nCancelled.", file=sys.stderr)
            return 130
        if chosen is None:
            return 0
        parts = list(chosen)
    if parts in (["help"],["--help"],["-h"]):
        terminal_ui.help_text(module_cli.top_help())
        return 0
    routed = module_cli.route(parts)
    if routed and routed[0] in ("help","error"):
        terminal_ui.help_text(routed[1]) if routed[0]=="help" else terminal_ui.message(routed[1], kind="error", stream=sys.stderr)
        return 0 if routed[0]=="help" else 1
    if routed and routed[0]=="namespace":
        args = routed[1]
    else:
        if routed and routed[0]=="legacy":
            parts = routed[1]
        if parts and parts[0] == "approve-user":
            parts = ["restore-user", *parts[1:]]
        parser = _parser()
        args = parser.parse_args(parts)
    if args.command is None:
        terminal_ui.banner(BANNER)
        return 0
    if args.command == "help":
        terminal_ui.help_text(module_cli.top_help())
        return 0
    if args.command == "logout":
        return _logout_saved()
    if args.command == "pipeline-resolve":
        try:
            return pipeline_cli.execute(None,args.command,args,_confirm,_json)
        except ValueError as exc:
            _report_error(exc)
            return 1
    client = WorkflowClient()
    if args.command == "readiness":
        try:
            _json(_spinner(client.readiness, label="Checking service connection"))
            return 0
        except (WorkflowError, ValueError) as exc:
            _report_error(exc)
            return 1
        except KeyboardInterrupt:
            print("\nCancelled.", file=sys.stderr)
            return 130
    return _authenticated_command(client, args)
