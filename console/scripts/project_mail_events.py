"""Derive and deliver only owner-approved, verified project notification events."""
import datetime as dt
import hashlib
import json
try:
    send_verified_event
except NameError:
    from project_mail_delivery import send_verified_event
    from project_mail import exact_email, short, VERSION

SHORT_V7={"01-reference":"Reference intelligence and script","02-voiceover":"Voiceover","03-production":"Production and verified QA","04-upload":"Upload"}
# Native steps are disambiguated by exact schema + format + immutable route,
# never by ID or stage count alone (v7 Short and v8 reference Video share IDs).
VIDEO_V8_TOPIC={"01-research":"Research and chaptered story","02-storyboard":"Storyboard and voice brief","03-voiceover":"Chapter voiceover","04-assembly":"Narration review and assembly","05-render":"Render and QA","06-upload":"Upload"}
VIDEO_V8_REFERENCE={"01-reference":"Reference and chaptered production brief","02-voiceover":"Chapter voiceover","03-production":"Narration review, assembly and render","04-upload":"Upload"}
CLIP_V9={"01-autoclip":"AutoClip","02-upload":"Upload"}
GATES={"Topic approval required":"topic","Storyline approval required":"storyline","Choose rendering backend":"render","Final approval required":"final"}
def stage_policy(run):
    version,fmt,route=run.get("version"),run.get("format"),run.get("route")
    if type(version) is not int:return None
    if version==7 and fmt=="short" and route is None:
        return SHORT_V7,SHORT_V7,set(GATES.values())
    if version==8 and fmt=="video" and route in ("topic","reference"):
        labels=VIDEO_V8_TOPIC if route=="topic" else VIDEO_V8_REFERENCE
        return labels,labels,set(GATES.values())
    if version==9 and fmt=="clip" and route is None:
        return CLIP_V9,CLIP_V9,{"topic","final"}
    # Unsupported or contradictory current state must never fall back to
    # another graph and accidentally mail a different workflow stage.
    return None
def stamp(v):
    try:
        t=dt.datetime.fromisoformat(v.replace("Z","+00:00"))
        return t.astimezone(dt.timezone.utc) if t.tzinfo else None
    except (ValueError,AttributeError):return None
def plan_updates(events,runs,stages,approved_at):
    """Only retained active-generation events created after explicit policy approval.
    Completed significant stages, current blocked states, current owner reviews.
    """
    threshold=stamp(approved_at)
    if threshold is None:raise ValueError("approval time required")
    threshold=max(threshold,dt.datetime.now(dt.timezone.utc)-dt.timedelta(hours=48))
    current={r["run"]:r for r in runs if isinstance(r.get("run"),str) and r.get("active")==1 and isinstance(r.get("generation"),int)}
    stage_map={(s["run"],s["step"]):s.get("state") for s in stages}
    planned=[]
    for e in events:
        t=stamp(e.get("created"))
        if not t or t<threshold:continue
        r=current.get(e.get("run"))
        if not r:continue
        try:
            run=short(r["run"],120);topic=short(r["topic"])
            revision=e["revision"]
            if type(revision) is not int or revision>r["revision"]:continue
            prefix=run+(f":g{r['generation']}" if r["generation"]>1 else "")+f":{revision}:"
            if not isinstance(e.get("id"),str) or not e["id"].startswith(prefix):continue
            suffix=e["id"][len(prefix):]
            kind="run_update";status=None;stage=None
            policy=stage_policy(r)
            if policy is None:continue
            important,labels,allowed_gates=policy
            if suffix in important and e.get("title","").endswith(" completed") and stage_map.get((run,suffix))=="done":
                status="Completed";stage=important[suffix]
            elif suffix=="handoff" and revision==r["revision"]:
                # The generated handoff title maps to known labels; never mail
                # arbitrary notes or artifact references.
                title=e.get("title","")
                detail=e.get("detail","")
                gate=next((g for label,g in GATES.items() if detail.endswith(" · "+label)),None)
                if gate is not None and gate not in allowed_gates:continue
                if gate and r.get("approval_"+gate)!="approved":
                    kind="owner_review";status="Owner review pending";stage=("Source and rights" if gate=="topic" and r.get("version")==9 else {"topic":"Topic","storyline":"Storyline","render":"Render backend","final":"Final review"}[gate])
                elif title.endswith(" · blocked"):
                    blocked=[s for (rid,s),v in stage_map.items() if rid==run and v=="blocked" and s in labels]
                    if len(blocked)==1:status="Blocked";stage=labels[blocked[0]]
            if status and stage:planned.append({"kind":kind,"event_id":e["id"],"context":{"run":run,"topic":topic,"stage":stage,"status":status},"when":e["created"]})
        except (KeyError,ValueError,TypeError):continue
    # Newest actionable owner-review/blocked notices before milestones.
    return sorted(planned,key=lambda e:(e["context"]["status"]=="Completed",-(stamp(e["when"]).timestamp())))
def scheduled_notifications(*,roster,sender_email,sender_account,approved_at,owner_approved,invoke,cf_account,account_id,database_id,
                            login_owner_approved=False,login_approved_at=None,login_sender_email=None):
    """Call only from the verified owner-authorized scheduled notification job."""
    if owner_approved is not True or stamp(approved_at) is None:return []
    def db(q,p=()):
        d=invoke("CLOUDFLARE_EXECUTE_D1_QUERY",{"account_id":account_id,"database_id":database_id,"sql":q,"params":[str(v) for v in p]},cf_account)
        if not d.get("success") or len(d.get("result",[]))!=1 or not d["result"][0].get("success"):raise RuntimeError("notification database read failed")
        return d["result"][0].get("results",[])
    if not isinstance(roster,list) or not all(isinstance(x,dict) for x in roster):return []
    active=[x for x in roster if x.get("active") is True and x.get("private") is True]
    active_ids={x["id"] for x in active}
    if len(active_ids)!=len(active):return []
    registered=db("SELECT k.profile,k.email FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email") if active else []
    registered_map={x["profile"]:x["email"] for x in registered}
    safe_targets=[x for x in active if registered_map.get(x["id"])==x.get("email","").lower()][:20]
    # Scope all notification-only reads to the bounded currently authorized
    # recipient set, rather than pulling unrelated journal history.
    previously_welcomed={x["recipient"] for x in db("SELECT DISTINCT recipient FROM project_mail_events WHERE kind='welcome' AND status IN ('sent','sending','uncertain') AND recipient IN (SELECT value FROM json_each(?))",
        (json.dumps([x["email"].lower() for x in safe_targets]),))} if safe_targets else set()
    rotations=db("SELECT id,profile,email,updated FROM drive_key_rotations WHERE status='completed' AND updated>=? ORDER BY updated DESC LIMIT 30",(approved_at,)) if safe_targets else []
    runs=db("""SELECT json_extract(r.value,'$.run') run,json_extract(r.value,'$.topic') topic,json_extract(r.value,'$.revision') revision,json_extract(r.value,'$.version') version,json_extract(r.value,'$.format') format,json_extract(r.value,'$.route') route,
        json_extract(r.value,'$.approvals.topic') approval_topic,json_extract(r.value,'$.approvals.storyline') approval_storyline,
        json_extract(r.value,'$.approvals.render') approval_render,json_extract(r.value,'$.approvals.final') approval_final,
        l.generation,l.active FROM workspace w,json_each(json_extract(w.payload,'$.runs')) r
        JOIN run_lifecycle l ON l.run=json_extract(r.value,'$.run') WHERE w.id='workflow' AND l.active=1""") if safe_targets else []
    events=db("SELECT id,run,revision,title,detail,created FROM handoffs WHERE created>=? ORDER BY created DESC LIMIT 100",(approved_at,)) if runs else []
    stages=db("""SELECT json_extract(r.value,'$.run') run,s.key step,json_extract(s.value,'$.state') state FROM workspace w,
        json_each(json_extract(w.payload,'$.runs')) r,json_each(json_extract(r.value,'$.steps')) s WHERE w.id='workflow'""") if events else []
    updates=plan_updates(events,runs,stages,approved_at)
    def reference(kind,event_id,profile):
        return "pm-"+hashlib.sha256(f"{VERSION}\0{kind}\0{event_id}\0{profile}".encode()).hexdigest()[:24]
    # At most 20 * 100 run-event keys plus 30 matching rotation keys. A
    # capped recent-history scan could miss older accepted/uncertain events
    # and repeatedly invoke the delivery verifier for work already handled.
    candidates={reference(e["kind"],e["event_id"],target["id"]) for target in safe_targets for e in updates}
    candidates.update(reference("key_replaced",job["id"],target["id"]) for target in safe_targets
                      for job in rotations if job["profile"]==target["id"] and job["email"]==target["email"].lower())
    existing={x["event_key"] for x in db("SELECT event_key FROM project_mail_events WHERE event_key IN (SELECT value FROM json_each(?)) AND status IN ('sending','sent','uncertain','cancelled')",
               (json.dumps(sorted(candidates)),))} if candidates else set()
    out=[]
    def already_handled(kind,event_id,profile):
        return reference(kind,event_id,profile) in existing
    def send(kind,event_id,target,context):
        result=send_verified_event(kind=kind,event_id=event_id,profile=target["id"],context=context,roster=active,
          sender_email=sender_email,sender_account=sender_account,owner_approved=True,allowed_kinds={"welcome","key_replaced","run_update","owner_review"},
          invoke=invoke,cf_account=cf_account,account_id=account_id,database_id=database_id)
        return {"kind":kind,"profile":target["id"],**result}
    # Login notices have their own authorization, independently of welcome
    # and production-event approval. Never backfill pre-approval events.
    login_start=stamp(login_approved_at)
    try:login_enabled=login_owner_approved is True and login_start is not None and exact_email(login_sender_email)==exact_email(sender_email)
    except ValueError:login_enabled=False
    if login_enabled:
        now=dt.datetime.now(dt.timezone.utc)
        login_start=max(login_start,now-dt.timedelta(hours=48))
        # Only definitive age/approval cancellation; an interrupted send is
        # never cancelled or retried automatically, and a temporarily absent
        # account cannot cause destructive journal changes. Bound each sweep.
        db("UPDATE project_mail_events SET status='cancelled',updated=? WHERE status='pending' AND event_key IN (SELECT event_key FROM project_mail_events WHERE kind='drive_login' AND status='pending' AND julianday(created)<julianday(?) ORDER BY created LIMIT 500)",(now.isoformat(),login_start.isoformat()))
        # One bounded query instead of one remote D1 tool call per recipient.
        # Keep the same exact profile+email scope and per-recipient top-three
        # order; send_verified_event independently rechecks roster, identity,
        # sender, exact persisted event and atomic claim before each send.
        pairs=[{"profile":x["id"],"recipient":x["email"].lower()} for x in safe_targets]
        rows=db("""WITH targets AS (SELECT json_extract(value,'$.profile') profile,json_extract(value,'$.recipient') recipient FROM json_each(?)),
            ranked AS (SELECT e.event_key,e.profile,e.recipient,e.created,
              ROW_NUMBER() OVER (PARTITION BY e.profile,e.recipient ORDER BY e.created DESC,e.event_key) AS rn
              FROM project_mail_events e JOIN targets t ON t.profile=e.profile AND t.recipient=e.recipient
              WHERE e.kind='drive_login' AND e.status='pending' AND julianday(e.created)>=julianday(?) AND julianday(e.created)<=julianday(?))
            SELECT event_key,profile,recipient,created FROM ranked WHERE rn<=3 ORDER BY profile,rn""",
            (json.dumps(pairs),login_start.isoformat(),now.isoformat())) if pairs else []
        for target in safe_targets:
            for event in (e for e in rows if e["profile"]==target["id"] and e["recipient"]==target["email"].lower()):
                result=send_verified_event(kind="drive_login",event_id=event["event_key"],profile=target["id"],context={"authenticated_at":event["created"]},roster=roster,
                  sender_email=sender_email,sender_account=sender_account,owner_approved=True,allowed_kinds={"drive_login"},login_owner_approved=True,
                  login_approved_at=login_approved_at,login_sender_email=login_sender_email,invoke=invoke,cf_account=cf_account,account_id=account_id,database_id=database_id)
                out.append({"kind":"drive_login","profile":target["id"],**result})
    # Owners already welcomed before a reconnect do not get another welcome.
    # Security notifications have priority; avoid burst of stale production mail.
    for target in safe_targets:
        if target["email"].lower() not in previously_welcomed:
            out.append(send("welcome","drive-account-welcome",target,{}))
        for job in rotations:
            if job["profile"]==target["id"] and job["email"]==target["email"].lower() and not already_handled("key_replaced",job["id"],target["id"]):
                out.append(send("key_replaced",job["id"],target,{}))
        attempted=0
        for event in updates:
            if attempted>=3:break
            # Never repeatedly query/send old accepted or ambiguous events.
            if already_handled(event["kind"],event["event_id"],target["id"]):continue
            attempted+=1
            result=send(event["kind"],event["event_id"],target,event["context"])
            if result["status"] not in ("previous_sent","previous_uncertain"):out.append(result)
    return out
