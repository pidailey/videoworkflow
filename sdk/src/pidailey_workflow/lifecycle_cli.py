"""Human-reviewed canonical creation/deletion; never dispatch or retry."""
from . import terminal_ui
import sys
from .errors import AccessDeniedError, HTTPStatusError, ProtocolError, TransportError
from .run_lifecycle import INSTANCE, confirmation, valid_run
from .account_tools import matches

COMMANDS = frozenset(("native-create","run-delete","run-repair-drive","run-repair-list"))


def register(sub):
    p = sub.add_parser("native-create", help="Create a reviewed native Video run (verified creator; no dispatch).")
    p.add_argument("run", metavar="RUN")
    p.add_argument("format", choices=("short","video","clip"))
    p.add_argument("topic", metavar="TOPIC")
    p.add_argument("brief", metavar="BRIEF")
    p.add_argument("--route", choices=("topic","reference"))
    p.add_argument("--reference", metavar="URL")
    p.add_argument("--minutes", type=int)
    p.add_argument("--direction", choices=("original","default"))
    visual = p.add_mutually_exclusive_group()
    visual.add_argument("--effort", choices=("low","medium","high"), help="Visual guidance only.")
    visual.add_argument("--saved-style", metavar="STYLE_ID", help="Reuse a saved Short/Video visual style.")
    p.add_argument("--public-safe", action="store_true", required=True)
    p = sub.add_parser("run-delete", help="Delete an exact reviewed shared run (verified creator only).")
    p.add_argument("pipeline", metavar="WORKFLOW")
    p.add_argument("run", metavar="RUN")

    p = sub.add_parser("run-repair-drive",help="Repair pending storage for a confirmed creator-owned run.")
    p.add_argument("pipeline",metavar="WORKFLOW")
    p.add_argument("run",metavar="RUN")
    p.add_argument("--creation-instance",metavar="ID",help="Previous Delete result's opaque instance ID when the run is gone.")
    p = sub.add_parser("run-repair-list",help="List pending storage repairs for your owned runs.")
    p.add_argument("pipeline",metavar="WORKFLOW")


def _review(client, action, pipeline, run, instance=None):
    if not valid_run(pipeline,run):
        raise ValueError("Invalid run ID")
    reviewed = terminal_ui.spinner(client.run_lifecycle,label="Reviewing current shared runs")
    if not reviewed["available"]:
        terminal_ui.message("Run lifecycle requires a verified, linked Full-access creator account.",kind="warning")
        return None
    row = next((r for r in reviewed["runs"] if r["pipeline"] == pipeline and r["run"] == run),None)
    if action == "create":
        if row is not None:
            terminal_ui.message("That run already exists. Choose another ID.",kind="error")
            return None
    elif action == "delete" and (row is None or not row["can_delete"]):
        terminal_ui.message("Deletion is only available to the verified creator of a current run.",kind="warning")
        return None
    elif action == "repair-drive":
        if row is not None and (not matches(INSTANCE,row.get("creation_instance"))
                                or instance is not None and instance != row["creation_instance"]):
            terminal_ui.message("Repair requires the current verified creator and exact instance.",kind="warning")
            return None
        if row is None and not matches(INSTANCE,instance):
            terminal_ui.message("For a deleted run, provide the instance ID returned by deletion.",kind="warning")
            return None
    message = f"Reviewed source: {reviewed['source_head'][:12]}."
    if row is not None:
        message += f" Revision {row['revision']}; Creator: {row['creator']}."
    if action == "create":
        message += " Creates a PUBLIC Git run; use only public-safe data. No agent is dispatched."
    elif action == "repair-drive":
        message += " Retry only the pending managed storage action; no Git run is created or deleted."
        if row is None:
            message += f" Reviewed deleted instance: {instance}."
    else:
        message += " Permanently removes this current run and its authorized managed records. No other run is affected."
    terminal_ui.message(message,kind="warning")
    phrase = confirmation(action,pipeline,run)
    if input(f"Type {phrase} to continue: ") != phrase:
        terminal_ui.message("Cancelled without changes.",kind="info")
        return None
    return reviewed,row,phrase


def execute(client, command, opts, emit):
    pipeline = "video" if command == "native-create" else opts.pipeline
    if command == "run-repair-list":
        review=terminal_ui.spinner(client.run_lifecycle,label="Reviewing pending storage repairs")
        if not review["available"]:
            terminal_ui.message("Storage repairs require a verified linked Full-access creator account.",kind="warning")
            return 1
        emit({"source_head":review["source_head"],"repairs":[r for r in review.get("repairs",[]) if r["pipeline"]==pipeline]})
        return 0
    action = {"run-delete":"delete","run-repair-drive":"repair-drive"}.get(command,"create")
    if action == "create" and not opts.public_safe:
        raise ValueError("Public-safe acknowledgement is required")
    if command == "pipeline-create" and opts.quote is not None and opts.quote != confirmation(action,pipeline,opts.run):
        raise ValueError("Creation confirmation must match the displayed exact phrase")
    if command == "native-create":
        from .visual_quality import selection
        selected = ({"mode":"effort","level":opts.effort} if getattr(opts,"effort",None) else
                    {"mode":"saved_style","style_id":opts.saved_style} if getattr(opts,"saved_style",None) else None)
        if selected is not None:
            selection(selected)
            if selected["mode"] == "saved_style":
                if opts.format == "clip":
                    raise ValueError("Saved reference styles are only supported for Short and Video.")
                styles = terminal_ui.spinner(client.visual_styles,label="Loading saved styles")["styles"]
                match = next((row for row in styles if row["style_id"] == selected["style_id"]),None)
                if match is None:
                    raise ValueError("Choose an available saved visual style.")
                terminal_ui.message("Visual Quality: "+match["name"],kind="info")
            else:
                terminal_ui.message("Visual Quality: "+selected["level"].capitalize(),kind="info")
    review = _review(client,action,pipeline,opts.run,getattr(opts,"creation_instance",None))
    if review is None:
        return 1
    reviewed,row,phrase=review
    kw=dict(expected_head=reviewed["source_head"],confirmed=True)
    try:
        if action == "delete":
            result=terminal_ui.spinner(client.delete_run,pipeline,opts.run,phrase,expected_revision=row["revision"],
                                      label="Deleting confirmed run",**kw)
        elif action == "repair-drive":
            result=terminal_ui.spinner(client.repair_run_drive,pipeline,opts.run,phrase,
                                       creation_instance=row["creation_instance"] if row else opts.creation_instance,
                                       expected_revision=row["revision"] if row else 0, label="Repairing confirmed storage operation",**kw)
        elif command == "native-create":
            quality = {"visual_quality": selected} if selected is not None else {}
            result=terminal_ui.spinner(client.create_video_run,opts.run,opts.format,opts.topic,opts.brief,phrase,
                                      route=opts.route,reference=opts.reference,minutes=opts.minutes,direction=opts.direction,
                                      public_safe=True,label="Creating confirmed Video run",**kw,**quality)
        else:
            result=terminal_ui.spinner(client.create_pipeline_run,pipeline,opts.run,opts.objective,opts.inputs,phrase,
                                      definition=opts.definition_json,public_safe=True,label="Creating confirmed run",**kw)
    except (AccessDeniedError, TransportError, ProtocolError, HTTPStatusError) as exc:
        committed = getattr(exc, "lifecycle_result", None)
        if committed is not None:
            emit(committed)
            terminal_ui.message("Reviewed run result verified; storage remains pending. Sign in and review before repair.",kind="warning",stream=sys.stderr)
            raise
        if isinstance(exc,(TransportError,ProtocolError)) or isinstance(exc,HTTPStatusError) and exc.status >= 500:
            terminal_ui.message("Run change outcome unconfirmed. Review current runs before any retry.",kind="warning",stream=sys.stderr)
        raise
    emit(result)
    if result.get("drive_pending"):
        message = ("Storage repair remains pending; no new Git change was made. Review the run before another repair."
                   if action == "repair-drive" else
                   "Git change is committed; managed storage work remains pending. Use the reviewed repair-drive command, not another Git change.")
        terminal_ui.message(message,kind="warning")
        return 1
    return 0
