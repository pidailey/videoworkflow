"""Live run commands. All actions use the already configured exact-snapshot session."""

from pathlib import Path
from scripts import workflow as wf
from . import desk, operations, packets, render, short_runtime, long_runtime


def execute_live(a, session, j, cfg, data):
    t = a.task
    if t == "record":
        with session.snapshot(a.run) as run:
            upload = run.upload_step()["id"]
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
        return result
    if t == "status" and a.brief:
        return session.brief(a.run)
    if t == "handoff":
        return session.fresh_handoff(a.run)
    if t == "prepare":
        def check_step(current, step):
            return operations.preflight(current,step["id"],cfg)

        return session.prepare(
            a.run,
            a.step,
            a.agent,
            known=a.known_policy,
            preflight=check_step,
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
            analysis_evidence=getattr(a,"analysis_evidence",None),
            handoff_inputs=getattr(a,"handoff_input",()),
        )
    if t == "dispatch":
        return operations.dispatch(session, j, cfg, a.run, a.execute)
    if t == "render":
        verified_short = None
        verified_long = None
        output_written = False

        def check():
            nonlocal verified_short, verified_long
            with session.snapshot(a.run, render_scope=True) as run:
                short_v7=short_runtime.is_short_v7(run)
                if run.state.get("version")==9:raise ValueError("Clip v9 uses the approved pidailey-autoclip skill and private artifact verification, not the video scene renderer")
                long_v8=run.state.get("version")==8 and run.state.get("format")=="video"
                if not (short_v7 or long_v8):raise ValueError("Current Short or Video rendering only")
                s=run.render_step()
                wf.check_agent(s,a.agent)
                if (
                    run.head != a.head
                    or run.state["revision"] != a.revision
                    or run.st(s["id"])["state"] != "claimed"
                    or run.blockers(s)
                ):
                    raise ValueError("requires a current, approved, claimed render")
                if run.state.get("render_backend")!="internal" or cfg.get("backend","internal")!="internal":
                    raise ValueError("The exact current owner-approved Internal Hardware render is required")
                if short_v7:
                    proof = short_runtime.check_render_plan(run,data,measured=verified_short is None,output_written=output_written,checkout=getattr(session.source,"repo",None))
                    if verified_short is not None and proof != verified_short:
                        raise ValueError("Short narration changed during rendering")
                    verified_short = proof
                    cfg["verified_voice_digest"] = proof["inputs_sha256"]
                if long_v8:
                    verified_long=long_runtime.check_render_plan(run,data,previous=verified_long,output_written=output_written,checkout=getattr(session.source,"repo",None))
                    cfg["verified_voice_digest"]=verified_long["inputs_sha256"]
                if run.state.get("creative"):
                    cfg["creative"] = run.state["creative"]
                    if not long_v8:cfg["art_plan_digest"] = wf.file_sha256(run.dir / "art/plan.json")
                return run.state["format"]

        fmt = check()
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
        if verified_long is not None:
            output_written=True
            check()
            result["review_required"]=True
        return result
    if t == "review":
        with session.snapshot(a.run,review_gate=a.gate) as run:
            return j.review(run,a.gate)
    with session.snapshot(a.run, a.step if t == "preflight" else None) as run:
        if t == "reserve-upload":
            s = run.upload_step()
            wf.check_agent(s, a.agent)
            if (run.head != a.head or run.state["revision"] != a.revision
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
        if t=="preflight":return operations.preflight(run,a.step,cfg)
        return operations.check_health(run,lambda item:operations.adapter(cfg,"artifact",{"run":a.run,"artifact":item}))
