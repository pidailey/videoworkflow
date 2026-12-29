"""Live run commands. All actions use the already configured exact-snapshot session."""

from pathlib import Path
from scripts import workflow as wf
from . import desk, operations, packets, render, short_runtime


def execute_live(a, session, j, cfg, data):
    t = a.task
    if t == "record":
        with session.snapshot(a.run) as run:
            upload = "04-upload" if run.state.get("version") == 7 and run.state.get("format") == "short" else "12-upload"
            if run.st(upload)["state"] != "done" or not run.gate_approved(run.step(upload)):
                raise ValueError("Require a completed upload with current final approval")
            data["run"] = a.run
            if run.state.get("creative"):
                data["controls"] = wf.plan_controls(run.state["creative"])
            j.add("publication", data)
            return {"recorded": "publication"}
    if t == "desk":
        with desk.server(j, session, a.run, a.port) as http:
            print(http.url, flush=True)
            http.serve_forever()
    if t == "tick":
        result = {}
        if "analytics" in cfg.get("adapters", {}) or "analytics_export" in cfg:
            result["learning"] = j.learn(lambda job: operations.adapter(cfg, "analytics", job))
        if not cfg.get("dispatch_steps"):
            return result
        for name in [a.run] if a.run else cfg.get("runs", []):
            result[name] = operations.dispatch(session, j, cfg, name, execute=True)
        return result
    if t == "status" and a.brief:
        return session.brief(a.run)
    if t == "handoff":
        return session.fresh_handoff(a.run)
    if t == "prepare":
        def check_step(current, step):
            if wf.manual_policy.external_step(current,step["id"]):
                return dict(mode=wf.manual_policy.MANUAL_EXTERNAL,errors=current.blockers(step),model=None,
                            eligible_cover_for_owner_review=[])
            def probe(item):
                return operations.adapter(cfg, "artifact", {"run": a.run, "artifact": item})

            health = operations.check_health(current, probe, kinds=step.get("needs", []))
            return operations.preflight(current, a.step, cfg, operations.discover(cfg), health, j.dir)

        connected = "workers" in cfg or "capabilities" in cfg.get("adapters", {})
        return session.prepare(
            a.run,
            a.step,
            a.agent,
            known=a.known_policy,
            preflight=check_step if connected else None,
            budget=a.budget or cfg.get("budgets", {}).get(a.step, 6000),
        )
    if t in ("claim", "complete"):
        return session.transact(
            a.run,
            a.step,
            a.agent,
            a.revision,
            a.head,
            report=getattr(a, "report", None),
            artifacts=wf.jload(a.artifacts) if getattr(a, "artifacts", None) else [],
            publication_evidence=getattr(a,"publication_evidence",None),
        )
    if t == "dispatch":
        return operations.dispatch(session, j, cfg, a.run, a.execute)
    if t == "render":
        verified_short = None
        output_written = False

        def check():
            nonlocal verified_short
            with session.snapshot(a.run, render_scope=True) as run:
                short_v7 = short_runtime.is_short_v7(run)
                s = run.step("03-production" if short_v7 else "09")
                wf.check_agent(s, getattr(a,"agent",None) if run.manual() else "Muse")
                if (
                    run.head != a.head
                    or run.state["revision"] != a.revision
                    or run.st(s["id"])["state"] != "claimed"
                    or run.blockers(s)
                ):
                    raise ValueError("requires a current, approved, claimed render")
                if run.state.get("render_backend", "internal") != cfg.get("backend"):
                    raise ValueError("use the selected backend")
                if short_v7:
                    if cfg.get("backend") == "colab":
                        raise ValueError("Use the owner-run Short v7 Colab notebook with private draft and verified narration/alignment paths.")
                    if cfg.get("backend") != "internal":
                        raise ValueError("Unsupported Short v7 renderer")
                    proof = short_runtime.check_render_plan(run,data,measured=verified_short is None,output_written=output_written,checkout=getattr(session.source,"repo",None))
                    if verified_short is not None and proof != verified_short:
                        raise ValueError("Short narration changed during rendering")
                    verified_short = proof
                    cfg["short_voice_digest"] = proof["inputs_sha256"]
                if run.state.get("creative"):
                    cfg["creative"] = run.state["creative"]
                    cfg["art_plan_digest"] = wf.file_sha256(run.dir / "art/plan.json")
                return run.state["format"]

        fmt = check()
        if cfg.get("backend")=="colab": raise ValueError("Google Colab uses the owner-run notebook; prepare notebooks/colab_render.ipynb from the exact approved claimed revision (docs/colab.md)")
        if cfg.get("backend")=="better_colab_mcp":
            from . import better_colab_mcp
            from .live import Git
            if not isinstance(session.source,Git): raise ValueError("Better Colab MCP requires exact verified local Git source")
            with session.snapshot(a.run,"09",all_reports=True) as run:
                if run.head!=a.head or run.state["revision"]!=a.revision: raise ValueError("stale render plan")
                return better_colab_mcp.execute(session.source,run,j,cfg,data,check)
        result = render.render(
            data["scenes"],
            j.dir / "renders" / a.run,
            cfg,
            fmt,
            check,
            data.get("output"),
            data.get("audio"),
        )
        if verified_short is not None and data.get("output"):
            from scripts import short_contract
            output_written=True
            check()
            result["short_contract"] = short_contract.validate_final(data["draft_dir"],data["narration_path"],data["output"],data["alignment_path"])
        return result
    if t == "review":
        with session.snapshot(a.run,review_gate=a.gate) as run:
            return j.review(run,a.gate)
    with session.snapshot(a.run, a.step if t == "preflight" else None) as run:
        if t == "reserve-upload":
            s = run.step("04-upload" if run.state.get("version") == 7 and run.state.get("format") == "short" else "12")
            wf.check_agent(s, a.agent)
            if (not run.modern() or run.head != a.head or run.state["revision"] != a.revision
                    or run.st(s["id"])["state"] != "claimed" or run.blockers(s)
                    or operations.timeline(run)["changed"]):
                raise ValueError("verified final approval and current upload claim required")
            video = next(x for x in run.arts["artifacts"] if x["type"]=="final_video")
            return j.reserve_upload(run.name, video["sha256"])
        if t == "status":
            return dict(head=run.head, **operations.timeline(run))
        if t == "impact":
            return packets.impact(run, a.changed)
        if t in ("resume", "checkpoint"):
            s = run.step(a.step)
            wf.check_agent(s, a.agent)
            claim = run.st(s["id"])
            if claim["state"] != "claimed" or run.blockers(s):
                raise ValueError("no valid active claim")
            stamp = dict(
                run=a.run,
                step=s["id"],
                claim=claim["claimed_at"],
                revision=run.state["revision"],
                head=run.head,
            )
            if t == "checkpoint":
                if run.head != a.head or stamp["revision"] != a.revision:
                    raise ValueError("stale checkpoint")
                files = {str(Path(p).resolve()): wf.file_sha256(p) for p in data["outputs"]}
                if not files or not data.get("next"):
                    raise ValueError("checkpoint requires outputs and next operation")
                j.add("checkpoint", dict(**stamp, outputs=files, next=data["next"]))
                return stamp
            for row in reversed(j.rows("checkpoint")):
                if all(row[k] == v for k, v in stamp.items()) and all(
                    Path(path).is_file() and wf.file_sha256(path) == sha
                    for path, sha in row["outputs"].items()
                ):
                    return row
            raise ValueError("no intact checkpoint for current claim and revision")
        if t == "preflight" and wf.manual_policy.external_step(run,run.step(a.step)["id"]):
            return operations.preflight(run,a.step,cfg,[],[],j.dir)
        health = operations.check_health(
            run, lambda item: operations.adapter(cfg, "artifact", {"run": a.run, "artifact": item}),
            kinds=None if t == "health" else run.step(a.step).get("needs", []),
        )
        if t == "health":
            return health
        return operations.preflight(run, a.step, cfg, operations.discover(cfg), health, j.dir)

