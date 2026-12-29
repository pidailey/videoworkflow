"""Friendly private-service commands; no keys, file contents or prompts in logs."""
import json
import mimetypes
import os
import stat
import sys
import uuid
from contextlib import contextmanager
from pathlib import Path

from . import terminal_ui
from .errors import ProtocolError, TransportError, WorkflowError
from .platform_files import MAX_BYTES

COMMANDS = frozenset(("services", "jobs", "files", "triggers", "admins", "local-model", "byok-model"))


class PlatformInputError(ValueError):
    """Only fixed, CLI-authored instructions. Never print server text or file content."""


def register(sub):
    p = sub.add_parser("services", help="Browse or run built-in services (no AI API).")
    s = p.add_subparsers(dest="action")
    run = s.add_parser("run", help="Run a service on text or a JSON file.")
    run.add_argument("service", metavar="SERVICE")
    inputs = run.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--text", help="Non-sensitive sample text. Use a file for private input.")
    inputs.add_argument("--input-file", metavar="JSON_FILE")
    run.add_argument("--options-file", metavar="JSON_FILE")
    run.add_argument("--request-id", help="Reuse this ID and the same input only to recover an uncertain request.")
    p = sub.add_parser("jobs", help="Browse your jobs, inspect results, or approve a step.")
    s = p.add_subparsers(dest="action")
    s.add_parser("show").add_argument("job", metavar="JOB")
    graph = s.add_parser("create", help="Run a JSON definition with steps and input.")
    graph.add_argument("spec", metavar="JSON_FILE"); graph.add_argument("--request-id")
    approve = s.add_parser("approve", help="Approve one reviewed, waiting step.")
    approve.add_argument("job"); approve.add_argument("step"); approve.add_argument("revision", type=int)
    p = sub.add_parser("triggers", help="List your scheduled jobs and signed webhooks.")
    s = p.add_subparsers(dest="action")
    create = s.add_parser("create", help="Choose a daily UTC schedule or receive a private webhook.")
    create.add_argument("kind", choices=("daily_utc", "webhook")); create.add_argument("spec", metavar="JSON_FILE")
    create.add_argument("--request-id"); create.add_argument("--signing-key-out", metavar="NEW_PRIVATE_FILE")
    disable = s.add_parser("disable"); disable.add_argument("trigger"); disable.add_argument("revision", type=int)
    p = sub.add_parser("files", help="Browse, store and privately share workspace files.")
    p.add_argument("--cursor", help="Continue a file listing.")
    s = p.add_subparsers(dest="action")
    show=s.add_parser("show"); show.add_argument("id")
    s.add_parser("recipients", help="Owner: review who can read this file.").add_argument("id")
    up=s.add_parser("upload"); up.add_argument("source", metavar="FILE"); up.add_argument("--name")
    up.add_argument("--collection", default=""); up.add_argument("--mime-type"); up.add_argument("--request-id")
    dl=s.add_parser("download"); dl.add_argument("id"); dl.add_argument("destination", metavar="NEW_FILE")
    mv=s.add_parser("organize"); mv.add_argument("id"); mv.add_argument("revision", type=int)
    mv.add_argument("name"); mv.add_argument("--collection", required=True, help="Folder label; empty for top level.")
    for action in ("share", "unshare"):
        q=s.add_parser(action); q.add_argument("id"); q.add_argument("revision",type=int)
    p = sub.add_parser("admins", help="Owner: review or change administrators.")
    p.add_argument("--after", help="Continue the account directory.")
    s=p.add_subparsers(dest="action")
    for action in ("appoint", "remove"):
        q=s.add_parser(action); q.add_argument("account"); q.add_argument("revision",type=int)
    p = sub.add_parser("local-model", help="Verify or use an installed, owner-approved local model.")
    s=p.add_subparsers(dest="action",required=True)
    for action in ("status", "generate"):
        q=s.add_parser(action); q.add_argument("model"); q.add_argument("digest",help="Full reviewed installed digest.")
        if action == "generate":
            q.add_argument("--prompt-file", metavar="FILE", help="Private UTF-8 prompt; omit to enter interactively.")
    p = sub.add_parser("byok-model", help="Technical Admin/Owner: explicitly use your own hosted provider key.")
    s = p.add_subparsers(dest="action", required=True)
    q = s.add_parser("generate", help="Send a private prompt once to the named provider. Billing may apply.")
    q.add_argument("provider", choices=("openai","anthropic","google")); q.add_argument("model")
    q.add_argument("--prompt-file", required=True, metavar="FILE", help="UTF-8 text, up to 4096 bytes. No keys in this file.")


def _private_prompt(read_input):
    # A prompt is not an option, a saved shell-history line or a terminal echo.
    if sys.stdin.isatty():
        from getpass import getpass
        return getpass("Private prompt: ")
    return read_input("Private prompt: ")


def _read(path, limit):
    try:
        fd=os.open(path, os.O_RDONLY | getattr(os, "O_NONBLOCK", 0) | getattr(os,"O_BINARY",0))
        with os.fdopen(fd,"rb") as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                raise ValueError("Choose a regular file")
            data=f.read(limit+1)
            if len(data)>limit:
                raise ValueError("File exceeds the allowed size")
            return data
    except OSError:
        raise PlatformInputError("The selected file could not be read.") from None


def _json_file(path):
    try:
        return json.loads(_read(path,32768).decode("utf-8"))
    except (UnicodeError, ValueError, RecursionError):
        raise PlatformInputError("Choose a valid UTF-8 JSON file, up to 32 KiB.") from None


def _spec(path):
    spec=_json_file(path)
    if (not isinstance(spec,dict) or "input" not in spec or
            set(spec) not in ({"steps","input"},{"service","input"},{"service","input","options"})):
        raise PlatformInputError("The job file needs input and exactly one service or step graph.")
    return spec


def _request_id(value):
    key=value or uuid.uuid4().hex
    # Receipt for recovery, never a credential. No input data is logged.
    terminal_ui.message("Request ID: "+terminal_ui.line(key), stream=sys.stderr)
    return key


@contextmanager
def _new_file(path):
    """Exclusively create a private output; do not overwrite or follow a symlink."""
    try:
        fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,"O_BINARY",0),0o600)
    except OSError:
        raise PlatformInputError("Choose a new, writable file in a private directory.") from None
    st=os.fstat(fd)
    try:
        with os.fdopen(fd,"wb") as f:
            yield f
    except BaseException as exc:
        try:
            if os.path.samestat(st,os.lstat(path)):
                os.unlink(path)
        except OSError:
            pass
        if isinstance(exc, OSError):
            raise PlatformInputError("Could not save the private file. Review the existing request before trying again.") from None
        raise


def execute(client, cmd, args, confirm, emit, private_input):
    a=args.action
    if cmd=="services":
        if a is None: result=client.services()
        else:
            value=args.text if args.text is not None else _json_file(args.input_file)
            result=client.run_service(args.service,value,idempotency_key=_request_id(args.request_id),
                                      options=_json_file(args.options_file) if args.options_file else None)
    elif cmd=="jobs":
        if a is None:result=client.jobs()
        elif a=="show":result=client.job(args.job)
        elif a=="approve":
            if not confirm(f"Approve step {args.step} in job {args.job} at revision {args.revision}?"):return 1
            result=client.approve_job_step(args.job,args.step,revision=args.revision,confirmed=True)
        else:
            spec=_spec(args.spec); key=_request_id(args.request_id)
            result=(client.run_steps(spec["steps"],spec["input"],idempotency_key=key) if "steps" in spec else
                    client.run_service(spec["service"],spec["input"],options=spec.get("options"),idempotency_key=key))
    elif cmd=="triggers":
        if a is None:result=client.triggers()
        elif a=="disable":
            if not confirm(f"Disable trigger {args.trigger} at revision {args.revision}?"):return 1
            result=client.disable_trigger(args.trigger,revision=args.revision,confirmed=True)
        else:
            spec=_spec(args.spec)
            if bool(args.signing_key_out)!=(args.kind=="webhook"):
                raise PlatformInputError("For a webhook, choose a new private --signing-key-out file.")
            if not confirm(f"Create this {'daily UTC schedule' if args.kind=='daily_utc' else 'signed webhook'}?"):return 1
            inp=spec.pop("input"); key=_request_id(args.request_id)
            if args.kind=="webhook":
                # Reserve destination BEFORE remote create; never print key, even in JSON mode.
                with _new_file(args.signing_key_out) as f:
                    result=client.create_trigger(args.kind,inp,idempotency_key=key,confirmed=True,**spec)
                    secret=result.pop("signing_secret",None)
                    if secret is None:
                        raise PlatformInputError("The trigger already exists; its signing key cannot be shown again. Disable and replace it if the original key is lost.")
                    f.write(secret.encode("ascii")+b"\n")
            else:result=client.create_trigger(args.kind,inp,idempotency_key=key,confirmed=True,**spec)
    elif cmd=="files":
        if a is None:result=client.files(cursor=args.cursor)
        elif a=="show":result=client.file(args.id)
        elif a=="recipients":result=client.file_shares(args.id)
        elif a=="upload":
            name=args.name or Path(args.source).name
            data=_read(args.source,MAX_BYTES)
            result=client.upload_file(name,data,collection=args.collection,request_id=_request_id(args.request_id),
                mime_type=args.mime_type or mimetypes.guess_type(name)[0] or "application/octet-stream")
        elif a=="download":
            # Validate the response before even creating the target. Output path is always chosen locally.
            data=client.download_file(args.id)
            with _new_file(args.destination) as f:f.write(data)
            result={"saved":True,"bytes":len(data)}
        elif a=="organize":result=client.organize_file(args.id,revision=args.revision,name=args.name,collection=args.collection)
        else:
            item=client.file(args.id)
            if not item.get("owned") or item["revision"]!=args.revision or item["state"]!="ready":
                raise ValueError("Review the current file first")
            verb="Remove access to" if a=="unshare" else "Share"
            email=private_input("Verified recipient email: ").strip().lower()
            if private_input(f"{verb} {terminal_ui.line(item['name'])}: type the exact recipient email again: ").strip().lower()!=email:
                print("Cancelled without changes.");return 1
            result=client.share_file(args.id,email,revision=args.revision,confirmed=True,revoke=a=="unshare")
    elif cmd=="admins":
        if a is None:result=client.platform_admins(after=args.after)
        else:
            role="admin" if a=="appoint" else "user"
            if not confirm(f"Set account {args.account} to {role.title()} at revision {args.revision}?"):return 1
            result=client.set_platform_role(args.account,role,expected_revision=args.revision,confirmed=True)
    elif cmd=="local-model":
        from .local_models import local_model_generate, local_model_status
        try:
            if a=="status":result=local_model_status(client,args.model,args.digest)
            else:
                prompt=(_read(args.prompt_file,4096).decode("utf-8") if args.prompt_file else
                        _private_prompt(private_input))
                if not confirm(f"Run {args.model} on this computer using the displayed installed digest {args.digest}?"):return 1
                result=local_model_generate(client,args.model,args.digest,prompt,confirmed=True)
        except (ProtocolError,TransportError):
            raise PlatformInputError("Could not verify the local model result. Check your Portal session, Ollama cloud-disabled status, installed model and full digest. No hosted fallback was used.") from None
    elif cmd=="byok-model":
        from .byok_models import BYOK_MODELS, byok_generate
        if args.model not in BYOK_MODELS.get(args.provider, ()):
            raise PlatformInputError("Choose a supported exact provider/model pair. See the SDK model guide.")
        prompt=_read(args.prompt_file,4096).decode("utf-8")
        if not confirm(f"Send the selected prompt to {args.provider} ({args.model}) using your own API key? The provider may charge even if no result comes back. There is no automatic retry."):return 1
        try:
            result=byok_generate(client,args.provider,args.model,prompt,confirmed=True)
        except WorkflowError as exc:
            # A failed result or final account recheck is not evidence that the
            # provider never received the request. Preserve the real exception
            # type so session-invalidating failures still clear the saved login.
            exc.byok_unconfirmed = True
            raise
        except ValueError:
            raise PlatformInputError("Check the provider's private process key setting, supported model and UTF-8 prompt. Never paste a key into the prompt.") from None
    else:
        raise PlatformInputError("Unknown platform command.")
    emit(result)
    return 0
