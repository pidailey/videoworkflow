"""Private workspace files. Never sends media or recipient addresses to Git."""
import hashlib
import re
import unicodedata

from .account_tools import EMAIL, integer, matches
from .errors import ProtocolError
from .platform_jobs import ROOT, check

FILES = ROOT + "/files"
MAX_BYTES = 1 << 20
FILE_ID = re.compile(r"[0-9a-f]{32}")
CURSOR = re.compile(r"v1\.[A-Za-z0-9_-]{64}")
SHA = re.compile(r"[0-9a-f]{64}")
MIME = re.compile(r"[a-z0-9][a-z0-9+.\-]*/[a-z0-9][a-z0-9+.\-]*")


def label(value, limit, allow_empty=False):
    return (isinstance(value, str) and len(value) <= limit and value == value.strip()
            and unicodedata.normalize("NFC", value) == value
            and (bool(value) or allow_empty) and value not in (".", "..")
            and "/" not in value and "\\" not in value
            and all(not unicodedata.category(ch).startswith("C") for ch in value))


def identifier(value):
    if not matches(FILE_ID, value):
        raise ValueError("Use the 32-character private file ID")
    return value


def record(raw, expected=None):
    check(isinstance(raw, dict) and matches(FILE_ID, raw.get("id")) and
          (expected is None or raw["id"] == expected) and label(raw.get("name"), 120)
          and label(raw.get("collection"), 80, True) and matches(MIME, raw.get("mime_type"))
          and len(raw["mime_type"]) <= 127 and integer(raw.get("size_bytes"), 1)
          and raw["size_bytes"] <= MAX_BYTES and matches(SHA, raw.get("sha256"))
          and integer(raw.get("revision"), 1) and type(raw.get("owned")) is bool
          and raw.get("state") in ("pending", "ready") and (raw["owned"] or raw["state"] == "ready"))
    return {k:raw[k] for k in ("id", "name", "collection", "mime_type", "size_bytes", "sha256", "revision", "owned", "state")}


class PlatformFiles:
    def files(self, *, cursor=None):
        """One page of your files and private shares. Use next_cursor for the next page."""
        if cursor is not None and not matches(CURSOR,cursor):
            raise ValueError("Use the continuation from this account's previous file page")
        self._platform_access()
        data, _ = self._request("GET", FILES + ("?cursor=" + cursor if cursor else ""), 200, authenticated=True)
        rows, following = data.get("files"), data.get("next_cursor")
        check(isinstance(rows, list) and len(rows) <= 512 and "next_cursor" in data and
              (following is None or matches(CURSOR, following) and following != cursor)
              and type(data.get("uploads_available")) is bool and integer(data.get("max_file_bytes"), 1))
        out = [record(row) for row in rows]
        check(len({r["id"] for r in out}) == len(out))
        return {"files":out, "next_cursor":following, "uploads_available":data["uploads_available"],
                "max_file_bytes":min(MAX_BYTES, data["max_file_bytes"])}

    def file(self, file_id):
        identifier(file_id)
        self._platform_access()
        data, _ = self._request("GET", FILES + "/" + file_id, 200, authenticated=True)
        return record(data.get("file"), file_id)

    def upload_file(self, name, data, *, request_id, collection="", mime_type="application/octet-stream"):
        """Reserve, upload and verify 1 byte–1 MiB. Retry with the identical request ID and bytes."""
        if (not label(name, 120) or not label(collection, 80, True) or not matches(MIME, mime_type)
                or len(mime_type) > 127 or not isinstance(data, bytes) or not 1 <= len(data) <= MAX_BYTES):
            raise ValueError("Invalid filename, label, MIME type or file size (maximum 1 MiB)")
        identifier(request_id)
        self._platform_access(write=True)
        expected = {"name":name, "collection":collection, "mime_type":mime_type,
                    "size_bytes":len(data), "sha256":hashlib.sha256(data).hexdigest()}
        response, _ = self._request("POST", FILES + "/uploads", (200, 201),
                                    body={**expected, "request_id":request_id}, authenticated=True)
        item = record(response.get("file"))
        check(item["owned"] and all(item[key] == val for key,val in expected.items()))
        # A reservation replay is metadata, not proof that immutable provider
        # bytes are still accessible. On a ready file PUT verifies them without
        # writing another object; a provider outage must not report success.
        response, _ = self._request("PUT", FILES + "/" + item["id"] + "/content", 200,
                                    octets=data, authenticated=True)
        ready = record(response.get("file"), item["id"])
        check(ready["owned"] and ready["state"] == "ready" and ready["revision"] >= item["revision"] and
              all(ready[key] == val for key,val in expected.items()))
        return ready

    def download_file(self, file_id):
        """Return verified bytes; refuse size or digest mismatches before caller writes."""
        item = self.file(file_id)
        if item["state"] != "ready":
            raise ValueError("The upload is not ready to download")
        raw, h = self._request("GET", FILES + "/" + item["id"] + "/content", 200,
                               authenticated=True, binary_limit=item["size_bytes"])
        if (h.get("Content-Length") != str(item["size_bytes"]) or h.get("X-Content-SHA256") != item["sha256"]
                or hashlib.sha256(raw).hexdigest() != item["sha256"]):
            raise ProtocolError("File integrity check failed. No content returned.")
        return raw

    def organize_file(self, file_id, *, revision, name, collection):
        identifier(file_id)
        if not integer(revision, 1) or not label(name, 120) or not label(collection, 80, True):
            raise ValueError("Review the filename, collection and current revision")
        self._platform_access(write=True)
        response, _ = self._request("PATCH", FILES + "/" + file_id, 200,
                                    body=dict(revision=revision, name=name, collection=collection), authenticated=True)
        item = record(response.get("file"), file_id)
        check(item["owned"] and item["name"] == name and item["collection"] == collection
              and item["revision"] == revision+1)
        return item

    def file_shares(self, file_id):
        """Return only this file's owner-visible current recipients and revision."""
        identifier(file_id)
        self._platform_access()
        response, _ = self._request("GET", FILES + "/" + file_id + "/shares", 200,
                                    authenticated=True)
        recipients = response.get("recipients")
        check(integer(response.get("revision"), 1) and isinstance(recipients, list)
              and len(recipients) <= 24 and all(matches(EMAIL,r) and len(r) <= 254 for r in recipients)
              and len(set(recipients)) == len(recipients))
        return {"revision": response["revision"], "recipients": recipients}

    def share_file(self, file_id, recipient_email, *, revision, confirmed=False, revoke=False):
        """Grant/revoke private file access for one explicitly confirmed verified member."""
        identifier(file_id)
        if (not integer(revision, 1) or type(revoke) is not bool or confirmed is not True
                or not matches(EMAIL, recipient_email) or len(recipient_email) > 254):
            raise ValueError("Confirm the current file revision and exact recipient")
        self._platform_access(write=True)
        response, _ = self._request("DELETE" if revoke else "POST", FILES + "/" + file_id + "/shares", 200,
                                    body=dict(revision=revision, recipient_email=recipient_email), authenticated=True)
        item = record(response.get("file"), file_id)
        check(item["owned"] and item["state"] == "ready" and item["revision"] == revision+1)
        return item
