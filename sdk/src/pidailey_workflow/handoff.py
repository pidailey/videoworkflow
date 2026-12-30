"""Private, exact-run handoff transport. Never expose provider IDs or file bytes."""
import base64
import binascii
import datetime as dt
import hashlib
import io
import re
import stat
import zipfile
import zlib

from .account_tools import HEAD, MANUAL_AGENTS, NATIVE_STEPS, canonical_agent, integer, matches
from .errors import ProtocolError
from .run_lifecycle import INSTANCE, valid_run

PATH = "/api/run-handoff"
MAX_ARCHIVE = 1024 * 1024
MAX_HANDOFF_JSON = 1_400_000
MAX_UNPACKED = 8 * 1024 * 1024
MAX_MEMBERS = 128
RECEIPT_VERSION = 2
_EPOCH = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|[+-][0-9]{2}:[0-9]{2})")
_SHA = re.compile(r"[a-f0-9]{64}")
_MD5 = re.compile(r"[a-f0-9]{32}")
_DEVICE = re.compile(r"(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?", re.I)
_COMPONENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}")
_SENSITIVE = re.compile(r"(?:auth[._-]?(?:key|token)|secret|credential|password|\.key$|\.pem$|\.env$)", re.I)


def _step(value):
    return isinstance(value, str) and value in NATIVE_STEPS


def validate_archive(data):
    """Validate bounded ZIP entries and CRCs without extracting or evaluating them."""
    if type(data) is not bytes or not (0 < len(data) <= MAX_ARCHIVE):
        raise ValueError("Handoff ZIP must be at most 1 MiB.")
    # zipfile accepts self-extracting archives with leading executable or
    # arbitrary bytes. The server accepts only ordinary ZIP local headers.
    if not data.startswith(b"PK\x03\x04"):
        raise ValueError("Handoff must be an ordinary ZIP archive.")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            members = z.infolist()
            if not 1 <= len(members) <= MAX_MEMBERS:
                raise ValueError("Invalid handoff ZIP member count.")
            files, folders = set(), set()
            total = 0
            for item in members:
                name = item.orig_filename
                parts = name.split("/")
                mode = stat.S_IFMT(item.external_attr >> 16)
                if (not 0 < len(name) <= 160 or name != item.filename or item.is_dir()
                        or any(not _COMPONENT.fullmatch(part) or ".." in part or part.endswith(".")
                               or part.lower() == "auth.subhajitkey" or _SENSITIVE.search(part)
                               or _DEVICE.fullmatch(part) for part in parts)
                        or mode not in (0, stat.S_IFREG) or item.flag_bits & 1
                        or item.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                        or item.file_size < 1):
                    raise ValueError("Unsafe handoff ZIP entry.")
                # Prevent paths colliding on case-insensitive filesystems.
                normalized = name.casefold()
                parents = {"/".join(normalized.split("/")[:i]) for i in range(1, len(parts))}
                if normalized in files or parents & files or normalized in folders:
                    raise ValueError("Duplicate or conflicting handoff ZIP path.")
                files.add(normalized)
                folders.update(parents)
                total += item.file_size
                if total > MAX_UNPACKED:
                    raise ValueError("Handoff ZIP expansion exceeds 8 MiB.")
            if z.testzip() is not None:
                raise ValueError("Invalid handoff ZIP integrity.")
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, RuntimeError,
            NotImplementedError, EOFError, OSError, UnicodeError, OverflowError):
        raise ValueError("Invalid handoff ZIP.") from None
    return data


def _hashes(data):
    return hashlib.sha256(data).hexdigest(), hashlib.md5(data, usedforsecurity=False).hexdigest()


def _scope(pipeline, run, instance, step, agent, head, revision):
    agent = canonical_agent(agent)
    if (pipeline != "video" or not valid_run(pipeline, run) or not matches(INSTANCE, instance) or not _step(step)
            or agent not in MANUAL_AGENTS or not matches(HEAD, head) or not integer(revision, 1)):
        raise ValueError("Invalid handoff scope or reviewed source.")
    return dict(pipeline=pipeline, run=run, creation_instance=instance, step=step,
                agent=agent, expected_head=head, expected_revision=revision)


def _receipt(scope, sha256, size, md5):
    if (not matches(_SHA, sha256) or not matches(_MD5, md5) or type(size) is not int
            or not 4 <= size <= MAX_ARCHIVE):
        raise ValueError("Invalid handoff checksum or size.")
    return {**{k: scope[k] for k in ("pipeline", "run", "creation_instance", "step")},
            "sha256": sha256, "size": size, "md5": md5}


def _valid_claim_epoch(value):
    if not matches(_EPOCH, value):
        return False
    try:
        return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).tzinfo is not None
    except ValueError:
        return False


def _verified_response(response, expected, download):
    keys = {"receipt", "bytes_base64"} if download else {"receipt"}
    if not isinstance(response, dict) or set(response) != keys or not isinstance(response["receipt"], dict):
        raise ProtocolError("Invalid handoff receipt.")
    received = response["receipt"]
    if (set(received) != set(expected) | {"receipt_version", "claimed_at"}
            or type(received.get("receipt_version")) is not int
            or received["receipt_version"] != RECEIPT_VERSION
            or not _valid_claim_epoch(received.get("claimed_at"))
            or type(received.get("size")) is not int
            or any(received[k] != v for k, v in expected.items())):
        raise ProtocolError("Invalid handoff receipt.")
    if not download:
        return dict(received)
    encoded = response["bytes_base64"]
    if not isinstance(encoded, str) or len(encoded) != 4 * ((expected["size"] + 2) // 3):
        raise ProtocolError("Invalid handoff bytes.")
    try:
        data = base64.b64decode(encoded, validate=True)
        if (len(data) != expected["size"] or _hashes(data) != (expected["sha256"], expected["md5"])
                or base64.b64encode(data).decode("ascii") != encoded):
            raise ValueError("Handoff checksum mismatch.")
        validate_archive(data)
    except (ValueError, binascii.Error):
        raise ProtocolError("Invalid or changed handoff archive.") from None
    return dict(received), data


class HandoffOperations:
    """Full creator account only; live server revalidates scope and assignment."""

    def _handoff_read(self, scope, receipt, consumer_step):
        if not _step(consumer_step):
            raise ValueError("Invalid handoff consumer stage.")
        payload = {"action": "handoff-get", "receipt_version": RECEIPT_VERSION, **scope,
                   **{k: receipt[k] for k in ("sha256", "size", "md5")},
                   "consumer_step": consumer_step}
        result, _ = self._request("POST", PATH, 200, body=payload, authenticated=True)
        return _verified_response(result, receipt, True)

    def handoff_put(self, pipeline, run, creation_instance, step, agent, expected_head, expected_revision, archive):
        """Store a private ZIP, then independently read back the exact bytes.

        A server put receipt alone is not proof of usable handoff. Continue once
        only after an exact durable-reservation acknowledgment; never retry
        uncertain errors or issue a receipt without verified readback.
        """
        scope = _scope(pipeline, run, creation_instance, step, agent, expected_head, expected_revision)
        validate_archive(archive)
        sha256, md5 = _hashes(archive)
        receipt = _receipt(scope, sha256, len(archive), md5)
        self._approved_workspace(full=True)
        payload = {"action": "handoff-put", "receipt_version": RECEIPT_VERSION, **scope,
                   **{k: receipt[k] for k in ("sha256", "size", "md5")},
                   "bytes_base64": base64.b64encode(archive).decode("ascii")}
        result, _, status = self._request("POST", PATH, 200, body=payload, authenticated=True,
                                          handoff_continuation=True)
        if status == 202:
            # Provider has confirmed a durable reservation, not a completed
            # upload. Repeat precisely the same content/scope once. Any 202
            # after that, or other uncertain response, requires reconciliation.
            if set(result) != {"pending"} or result["pending"] is not True:
                raise ProtocolError("Invalid handoff reservation acknowledgment.")
            result, _ = self._request("POST", PATH, 200, body=payload, authenticated=True)
        put_receipt = _verified_response(result, receipt, False)
        # The independent read must attest the exact same producer claim,
        # not merely a later claim containing an identical package.
        confirmed, readback = self._handoff_read(scope, put_receipt, step)
        if readback != archive:
            raise ProtocolError("Stored handoff differs from source ZIP.")
        return confirmed

    def handoff_get(self, pipeline, run, creation_instance, step, agent, expected_head, expected_revision,
                    sha256, size, md5, consumer_step):
        """Get an exact approved private handoff for an authorized consumer."""
        scope = _scope(pipeline, run, creation_instance, step, agent, expected_head, expected_revision)
        receipt = _receipt(scope, sha256, size, md5)
        if not _step(consumer_step):
            raise ValueError("Invalid handoff consumer stage.")
        self._approved_workspace(full=True)
        return self._handoff_read(scope, receipt, consumer_step)
