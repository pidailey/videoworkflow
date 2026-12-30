"""Explicit human-confirmed, snapshot-bound shared run lifecycle operations."""
import re
from urllib.parse import parse_qsl, urlsplit

from .account_tools import HEAD, integer, matches
from .errors import AccessDeniedError, AuthenticationError, HTTPStatusError, ProtocolError, WorkflowError
from .pipeline_tools import IDS, RUN, _id, _state, _text, MAX_TEXT
from .visual_quality import selection, projected_quality

PATH = "/api/run-lifecycle"
NATIVE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,99}")
INSTANCE = re.compile(r"[a-f0-9]{32}")
USERNAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{2,31}")
_MAX_STORAGE_CONTINUATIONS = 4


def valid_run(pipeline, run):
    return isinstance(pipeline,str) and (pipeline in IDS or pipeline == "video") and (
        matches(NATIVE, run) and not run.startswith("draft-") and run not in ("constructor", "prototype", "__proto__")
        if pipeline == "video" else _id(RUN, run))


def creator_label(record):
    """Only the server's bounded public-safe creator username, never email/id."""
    c = record.get("creator") if isinstance(record, dict) else None
    if isinstance(c, dict):
        label = c.get("label")
        if (isinstance(c.get("id"), str) and re.fullmatch(r"[a-f0-9]{64}", c["id"])
                and (label in ("Drive creator", "Drive creator "+c["id"][:8]) or matches(USERNAME, label))):
            return label
        if c.get("kind") in ("portal", "console_drive") and matches(USERNAME, c.get("username")):
            return c["username"]
    return "Unknown"


def confirmation(action, pipeline, run):
    if action not in ("create", "delete", "repair-drive") or not valid_run(pipeline, run):
        raise ValueError("Invalid lifecycle operation")
    return f"{'Repair Drive' if action == 'repair-drive' else action.capitalize()} {pipeline}/{run}"


def _protocol(ok):
    if not ok:
        raise ProtocolError("Invalid reviewed run lifecycle response.")


def _native_fields(format, topic, brief, route, reference, minutes, direction):
    if format not in ("short", "video", "clip") or not _text(topic, MAX_TEXT, False) or not _text(brief, MAX_TEXT):
        raise ValueError("Valid format, topic and brief required")
    if format == "video":
        if route not in ("topic", "reference"):
            raise ValueError("Choose the explicit Video topic/reference route")
        if minutes is not None and (type(minutes) is not int or not 1 <= minutes <= 25):
            raise ValueError("Video duration must be an integer 1 to 25 minutes")
    elif route is not None or minutes is not None:
        raise ValueError("Route and duration only apply to long-form Video")
    if reference is not None:
        if not _text(reference, 2048):
            raise ValueError("Invalid public reference URL")
        try:
            # Match the native lifecycle worker's supported public video URL
            # shapes, not just the hostname. Invalid data must not send a
            # reviewed create request that the server necessarily rejects.
            u = urlsplit(reference.strip())
            if (u.scheme != "https" or u.username not in (None, "")
                    or u.password not in (None, "") or u.port not in (None, 443)):
                raise ValueError("Use a public YouTube video reference")
            if u.hostname == "youtu.be":
                video_id = u.path.strip("/")
            elif u.hostname in ("youtube.com", "www.youtube.com", "m.youtube.com"):
                if u.path == "/watch":
                    video_id = next((v for k, v in parse_qsl(u.query, keep_blank_values=True) if k == "v"), "")
                else:
                    match = re.match(r"^/(?:shorts|live)/([^/]+)", u.path)
                    video_id = match[1] if match else ""
            else:
                video_id = ""
            if not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
                raise ValueError("Use a public YouTube video reference")
        except ValueError:
            raise ValueError("Use a public YouTube video reference") from None
    if format == "video" and route == "reference" and not reference:
        raise ValueError("Reference Video requires a source")
    if format == "video" and route == "topic" and reference:
        raise ValueError("Topic Video has no reference source")
    if not reference and not topic.strip():
        raise ValueError("Topic is required")
    if format == "short" and reference and topic.strip():
        raise ValueError("Reference Short does not accept a separate topic")
    if direction is not None and (format == "clip" or reference or direction not in ("original", "default")):
        raise ValueError("Invalid direction for the selected format")
    return dict(format=format, topic=topic, brief=brief, **{
        k:v for k,v in dict(route=route, reference=reference, minutes=minutes, direction=direction).items()
        if v is not None
    })


def _repair_body(pipeline, run, head, revision, instance):
    return dict(action="repair-drive", pipeline=pipeline, run=run,
                expected_head=head, expected_revision=revision, confirmed=True,
                public_safe=True, quote=confirmation("repair-drive", pipeline, run),
                creation_instance=instance)


def _continuation(data, original):
    # Only a durable, explicitly healthy backend phase can authorize an
    # automatic storage-only follow-up. Never interpret generic pending as
    # retry permission. Exact fields, flags, source and instance must agree.
    if (original["action"] not in ("create", "repair-drive")
            or not integer(original["revision"], 1)
            or data.get("drive_pending") is not True
            or data.get("drive_pending_reason") != "continuation_required"):
        return None
    expected = _repair_body(original["pipeline"], original["run"],
                            original["source_head"], original["revision"],
                            original["creation_instance"])
    candidate = data.get("drive_continuation")
    if (not isinstance(candidate, dict) or candidate.keys() != expected.keys()
            or candidate.get("confirmed") is not True
            or candidate.get("public_safe") is not True
            or type(candidate.get("expected_revision")) is not int
            or candidate != expected):
        return None
    return expected


def _repair_result(data, body):
    _protocol(data.get("action") == "repair-drive"
              and data.get("pipeline") == body["pipeline"]
              and data.get("run") == body["run"]
              and data.get("publication") == "unchanged"
              and data.get("execution_authorized") is False
              and data.get("source_head") == body["expected_head"]
              and integer(data.get("revision"))
              and data["revision"] == body["expected_revision"]
              and data.get("creation_instance") == body["creation_instance"]
              and type(data.get("drive_pending")) is bool)
    return {k:data[k] for k in ("action","pipeline","run","publication",
                                "execution_authorized","source_head","revision",
                                "drive_pending","creation_instance")}


class RunLifecycleOperations:
    def _continue_storage(self, out, data, actor, session):
        # The user's prior reviewed Create/Repair authorizes only these bounded
        # healthy storage phases. Keep its verified canonical result unchanged.
        # No second Create/Delete, reauthentication, polling or blind retry.
        for _ in range(_MAX_STORAGE_CONTINUATIONS):
            body = _continuation(data, out)
            if body is None or not session or self._session != session:
                return out
            try:
                current = self._approved_workspace(full=True)
                if current.get("email") != actor or self._session != session:
                    return out
                reviewed = self._lifecycle_snapshot()
                if (not reviewed["available"] or reviewed["source_head"] != body["expected_head"]
                        or self._session != session):
                    return out
                row = next((r for r in reviewed["runs"] if r["pipeline"] == body["pipeline"]
                            and r["run"] == body["run"]), None)
                if (row is None or row["revision"] != body["expected_revision"]
                        or row.get("creation_instance") != body["creation_instance"]
                        or row.get("drive_pending") is not True):
                    return out
                data, _ = self._request("POST", PATH, 200, body=body, authenticated=True)
                result = _repair_result(data, body)
                out["drive_pending"] = result["drive_pending"]
            except (AuthenticationError, AccessDeniedError) as exc:
                # Keep existing session revocation semantics; give callers the
                # already verified canonical result before surfacing the error.
                exc.lifecycle_result = dict(out)
                raise
            except (WorkflowError, ValueError):
                # Uncertain follow-up is not a second Git mutation and is not
                # eligible for another automated phase.
                return out
        if _continuation(data, out) is not None:
            out["drive_pending_reason"] = "continuation_required"
        return out

    def run_lifecycle(self):
        """Get one reviewed, server-sourced run list and exact Git source head."""
        self._approved_workspace()
        return self._lifecycle_snapshot()

    def _lifecycle_snapshot(self):
        payload, _ = self._request("GET", PATH, 200, authenticated=True)
        available, head, rows = payload.get("available"), payload.get("source_head"), payload.get("runs")
        _protocol(type(available) is bool and isinstance(rows, list) and len(rows) <= 1100)
        _protocol(matches(HEAD, head) or (not available and head is None and not rows))
        seen, safe = set(), []
        for row in rows:
            _protocol(isinstance(row, dict))
            p, run, rev = row.get("pipeline"), row.get("run"), row.get("revision")
            _protocol(isinstance(p, str) and valid_run(p, run) and integer(rev, 1)
                      and (p, run) not in seen and type(row.get("can_delete")) is bool)
            seen.add((p, run))
            label = creator_label(row)
            creator = row.get("creator")
            verified = isinstance(creator, dict) and isinstance(creator.get("id"), str) and re.fullmatch(r"[a-f0-9]{64}", creator["id"]) is not None
            # If the backend marks the creator label unknown, deny deletion by
            # default even if a contradictory flag was returned.
            eligible = available and verified and row["can_delete"] and label != "Unknown"
            item = {"pipeline": p, "run": run, "revision": rev, "creator": label, "can_delete": eligible}
            # Owner-only instance metadata is independent of deletion eligibility.
            # Claimed runs cannot be deleted, but their managed Drive folder
            # may still need explicit recovery by that exact creator.
            if available and verified and label != "Unknown" and matches(INSTANCE,row.get("creation_instance")):
                item["creation_instance"] = row["creation_instance"]
                if type(row.get("drive_pending")) is bool:
                    item["drive_pending"] = row["drive_pending"]
            if p == "video" and "visual_quality" in row:
                item["visual_quality"] = projected_quality(row["visual_quality"])
                _protocol(row.get("format") != "clip" or item["visual_quality"]["mode"] == "effort")
            safe.append(item)
        repairs = payload.get("repairs", [])
        _protocol(isinstance(repairs,list) and len(repairs) <= 1100)
        pending = []
        seen_repairs=set()
        for repair in repairs:
            _protocol(isinstance(repair,dict))
            pipeline,run,revision,instance=(repair.get(k) for k in ("pipeline","run","revision","creation_instance"))
            _protocol(valid_run(pipeline,run) and integer(revision) and matches(INSTANCE,instance)
                      and (pipeline,run,instance) not in seen_repairs)
            seen_repairs.add((pipeline,run,instance))
            if available:
                pending.append(dict(pipeline=pipeline,run=run,revision=revision,creation_instance=instance))
        return {"available": available, "source_head": head, "runs": safe, "repairs": pending}

    def _lifecycle_write(self, action, pipeline, run, quote, expected_head, expected_revision, fields, *, confirmed, public_safe):
        if (confirmed is not True or public_safe is not True or quote != confirmation(action,pipeline,run)
                or not matches(HEAD, expected_head)
                or not integer(expected_revision, 0 if action == "create" else 1)
                or action == "create" and expected_revision != 0):
            raise ValueError("Explicit confirmation, public-safe input and exact reviewed head/revision required")
        actor = self._approved_workspace(full=True)["email"]
        session = self._session
        body = dict(action=action,pipeline=pipeline,run=run,expected_head=expected_head,
                    expected_revision=expected_revision,confirmed=True,public_safe=True,quote=quote,**fields)
        data, _ = self._request("POST", PATH, 200, body=body, authenticated=True)
        _protocol(data.get("action") == action and data.get("pipeline") == pipeline and data.get("run") == run
                  and data.get("publication") == "committed" and data.get("execution_authorized") is False and type(data.get("drive_pending")) is bool
                  and matches(INSTANCE, data.get("creation_instance"))
                  and matches(HEAD, data.get("source_head")) and data["source_head"] != expected_head
                  and integer(data.get("revision"),1)
                  and data["revision"] == (1 if action == "create" else expected_revision))
        out = {k:data[k] for k in ("action","pipeline","run","publication","execution_authorized","source_head","revision","drive_pending","creation_instance")}
        if action == "create" and pipeline == "video":
            if "visual_quality" in fields:
                out["visual_quality"] = projected_quality(data.get("visual_quality"), fields["visual_quality"])
            elif "visual_quality" in data:
                raise ProtocolError("Unexpected visual-quality choice.")
        if action == "create" and pipeline != "video":
            state = _state(data.get("state"), pipeline, run)
            _protocol(state["revision"] == 1 and state["objective"] == fields["objective"] and state["inputs"] == fields["inputs"])
            if "definition" in fields:
                _protocol(state["definition"] == fields["definition"])
            out["state"] = state
        return self._continue_storage(out, data, actor, session)

    def create_video_run(self, run, format, topic, brief, quote, *, expected_head, route=None, reference=None,
                         minutes=None, direction=None, visual_quality=None, confirmed=False, public_safe=False):
        fields = _native_fields(format, topic, brief, route, reference, minutes, direction)
        if visual_quality is not None:
            choice = selection(visual_quality)
            if format == "clip" and choice["mode"] == "saved_style":
                raise ValueError("Saved reference styles are only supported for Short and Video.")
            fields["visual_quality"] = choice
        return self._lifecycle_write("create","video",run,quote,expected_head,0,fields,
                                     confirmed=confirmed,public_safe=public_safe)

    def delete_run(self, pipeline, run, quote, *, expected_head, expected_revision, confirmed=False):
        """Delete only an exact reviewed run through the creator-verified server route."""
        # Server independently authorizes the actor and checks ownership. The
        # SDK also checks the exact reviewed row rather than trusting a username.
        if (not matches(HEAD,expected_head) or not integer(expected_revision,1) or confirmed is not True
                or quote != confirmation("delete",pipeline,run)):
            raise ValueError("Explicit confirmation and reviewed run required")
        reviewed = self.run_lifecycle()
        if not reviewed["available"] or reviewed["source_head"] != expected_head:
            raise HTTPStatusError(409)
        row = next((r for r in reviewed["runs"] if r["pipeline"] == pipeline and r["run"] == run), None)
        if row is None or row["revision"] != expected_revision:
            raise HTTPStatusError(409)
        if not row["can_delete"]:
            raise AccessDeniedError("approved","none")
        return self._lifecycle_write("delete",pipeline,run,quote,expected_head,expected_revision,{},
                                     confirmed=confirmed,public_safe=True)

    def repair_run_drive(self, pipeline, run, quote, *, expected_head, expected_revision,
                         creation_instance, confirmed=False):
        """Retry only the managed Drive side of an already committed lifecycle."""
        if (confirmed is not True or quote != confirmation("repair-drive",pipeline,run)
                or not matches(HEAD, expected_head) or not integer(expected_revision)
                or not matches(INSTANCE,creation_instance)):
            raise ValueError("Explicit confirmation, reviewed source/revision and run instance required")
        reviewed = self.run_lifecycle()
        if not reviewed["available"] or reviewed["source_head"] != expected_head:
            raise HTTPStatusError(409)
        row = next((r for r in reviewed["runs"] if r["pipeline"] == pipeline and r["run"] == run),None)
        if expected_revision == 0:
            if row is not None:
                raise HTTPStatusError(409)
        elif row is None or row["revision"] != expected_revision or row.get("creation_instance") != creation_instance:
            raise HTTPStatusError(409)
        actor = self._approved_workspace(full=True)["email"]
        session = self._session
        body = _repair_body(pipeline, run, expected_head, expected_revision, creation_instance)
        result, _ = self._request("POST", PATH, 200, body=body, authenticated=True)
        out = _repair_result(result, body)
        return self._continue_storage(out, result, actor, session)
