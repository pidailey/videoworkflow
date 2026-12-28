"""Universal manual workflow subcommands, separated from the Video CLI."""
import argparse
import json
from .pipeline_resolver import resolve_pipeline
from .terminal_ui import spinner
from .pipeline_tools import VIEWS
from .account_tools import MANUAL_AGENTS, canonical_agent

READ_COMMANDS = frozenset(("pipelines", "pipeline-run", "pipeline-view", "pipeline-report", "pipeline-resolve"))
WRITE_COMMANDS = frozenset(("pipeline-create", "pipeline-assign", "pipeline-claim", "pipeline-complete", "pipeline-approve", "pipeline-release"))
COMMANDS = READ_COMMANDS | WRITE_COMMANDS


def json_value(s):
    try:
        return json.loads(s)
    except ValueError:
        raise argparse.ArgumentTypeError("Expected JSON") from None


def register(sub):
    sub.add_parser("pipelines", help="List 20 non-video pipeline definitions and recorded runs.")
    p = sub.add_parser("pipeline-resolve", help="Resolve a single exact workflow starter request (no creation or dispatch).")
    p.add_argument("request", metavar="REQUEST")
    for cmd in ("pipeline-run", "pipeline-view", "pipeline-report", "pipeline-release", "pipeline-create", "pipeline-assign", "pipeline-claim", "pipeline-complete", "pipeline-approve"):
        p = sub.add_parser(cmd, help="Read a pipeline run" if cmd in READ_COMMANDS else "Manual pipeline update (Full; confirm; no dispatch)")
        p.add_argument("pipeline", metavar="PIPELINE")
        p.add_argument("run", metavar="RUN")
        if cmd in READ_COMMANDS:
            if cmd == "pipeline-view": p.add_argument("view", choices=sorted(VIEWS))
            if cmd == "pipeline-report": p.add_argument("step", metavar="STEP")
            continue
        if cmd == "pipeline-create":
            p.add_argument("objective", metavar="OBJECTIVE")
            p.add_argument("inputs", metavar="INPUTS_JSON", type=json_value)
            p.add_argument("quote", metavar="QUOTE")
            p.add_argument("--definition-json", type=json_value, metavar="JSON")
        else:
            p.add_argument("revision", type=int, metavar="REVISION")
            if cmd == "pipeline-assign":
                p.add_argument("changes", type=json_value, metavar="CHANGES_JSON")
            else:
                p.add_argument("step", metavar="STEP")
                if cmd in ("pipeline-claim", "pipeline-complete", "pipeline-release"):
                    p.add_argument("agent", type=canonical_agent, choices=MANUAL_AGENTS, metavar="AGENT")
                if cmd == "pipeline-complete":
                    p.add_argument("report", metavar="REPORT")
                if cmd == "pipeline-approve":
                    p.add_argument("quote", metavar="QUOTE")
        if cmd in ("pipeline-create", "pipeline-complete", "pipeline-approve"):
            p.add_argument("--public-safe", action="store_true", required=True, help="Confirm objective, inputs, report/quote and custom definition contain only material safe to publish in the public repository.")


def execute(client, command, opts, confirm, emit):
    if command == "pipelines":
        emit(spinner(client.pipelines, label="Loading workflows"))
        return 0
    if command == "pipeline-run":
        emit(spinner(client.pipeline_run, opts.pipeline, opts.run, label="Loading run details"))
        return 0
    if command == "pipeline-resolve":
        emit(resolve_pipeline(opts.request))
        return 0
    prefix = (opts.pipeline, opts.run)
    if command == "pipeline-view":
        emit(spinner(client.pipeline_view, *prefix,opts.view, label="Loading workflow view")); return 0
    if command == "pipeline-report":
        emit(spinner(client.pipeline_report, *prefix,opts.step, label="Loading verified report")); return 0
    public = command in ("pipeline-create", "pipeline-complete", "pipeline-approve")
    if public and not opts.public_safe:
        raise ValueError("Public-safe acknowledgement is required")
    warning = (" This commits content to the PUBLIC repository; remove private information." if public else "")
    if not confirm(f"{command}: {opts.pipeline}/{opts.run} (revision {getattr(opts,'revision',0)})? No agent is dispatched." + warning):
        return 1
    kw = dict(expected_revision=getattr(opts,"revision",None), confirmed=True)
    if command == "pipeline-create":
        result = spinner(client.create_pipeline_run, *prefix, opts.objective, opts.inputs, opts.quote,
                                            label="Creating confirmed workflow",
                                            definition=opts.definition_json, public_safe=True, confirmed=True)
    elif command == "pipeline-assign":
        result = spinner(client.assign_pipeline_agents, *prefix, opts.changes, label="Saving confirmed assignments", **kw)
    elif command == "pipeline-claim":
        result = spinner(client.claim_pipeline_step, *prefix, opts.step, opts.agent, label="Recording confirmed claim", **kw)
    elif command == "pipeline-release":
        result = spinner(client.release_pipeline_step, *prefix, opts.step, opts.agent, label="Releasing confirmed claim", **kw)
    elif command == "pipeline-complete":
        result = spinner(client.complete_pipeline_step, *prefix, opts.step, opts.agent, opts.report, public_safe=True, label="Recording confirmed completion", **kw)
    else:
        result = spinner(client.approve_pipeline_step, *prefix, opts.step, opts.quote, public_safe=True, label="Recording confirmed approval", **kw)
    emit(result)
    return 0
