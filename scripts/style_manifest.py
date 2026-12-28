"""Immutable reference-style provenance, using verified public control records only.

No reference video, soundtrack, frame, provider credential or private connection
is read here. A receipt string alone is not publication proof. The optional
verifier must be trusted controller code that reads the exact ancestor commit
from the canonical repository; the default requires a live canonical-main Git
checkout. Downstream verification allows unrelated catalog additions, but never
changed selected bytes, missing index entries, or substituted reference reports.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess

INDEX = "codevideo/presets/index.json"
KINDS = ("style", "motion")
MAX = 8 * 1024 * 1024
FIELDS = {"version", "revision", "catalog_sha256", "records", "reference_report_sha256", "digest"}
RECORD_FIELDS = {"id", "path", "sha256"}


def _hex(value, size):
    return isinstance(value, str) and bool(re.fullmatch(r"[0-9a-f]{" + str(size) + r"}", value)) and value != "0" * size


def _hash(data):
    return hashlib.sha256(data).hexdigest()


def _git_blob(data):
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def _canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")


def _json(raw):
    if not isinstance(raw, bytes) or not 0 < len(raw) <= MAX:
        raise ValueError("Missing or oversized style manifest evidence")

    def pairs(items):
        out = {}
        for key, value in items:
            if key in out:
                raise ValueError("Duplicate style manifest JSON key")
            out[key] = value
        return out

    def invalid(_):
        raise ValueError("Non-finite style manifest JSON")

    try:
        return json.loads(raw.decode("utf-8"), object_pairs_hook=pairs, parse_constant=invalid)
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError("Invalid style manifest JSON") from exc


def _selected(ids):
    if not isinstance(ids, dict) or set(ids) != set(KINDS):
        raise ValueError("Style manifest requires exact style and motion IDs")
    paths = {}
    for kind in KINDS:
        key = ids[kind]
        if not isinstance(key, str) or not re.fullmatch(kind + r"-[0-9a-f]{16}", key):
            raise ValueError("Invalid style manifest preset ID")
        paths[kind] = "codevideo/" + ("styles" if kind == "style" else "motion") + "/learned/" + key + ".json"
    return paths


def _read(root, rel):
    root = Path(root).resolve(strict=True)
    target = root / rel
    try:
        if target.resolve(strict=True) != target or not stat.S_ISREG(target.lstat().st_mode) or not 0 < target.stat().st_size <= MAX:
            raise ValueError("Style manifest evidence is not a bounded regular file")
        data = target.read_bytes()
    except OSError as exc:
        raise ValueError("Style manifest evidence unavailable: " + rel) from exc
    if not 0 < len(data) <= MAX:
        raise ValueError("Style manifest evidence is oversized")
    return data


def _records(evidence, ids, paths):
    if not isinstance(evidence, dict) or set(evidence) != {INDEX, *paths.values()}:
        raise ValueError("Incomplete style publication evidence")
    catalog = _json(evidence[INDEX])
    if not isinstance(catalog, dict) or catalog.get("schema") != "pidailey.catalog.v1" or not isinstance(catalog.get("presets"), dict):
        raise ValueError("Invalid Codevideo catalog")
    records = {}
    for kind in KINDS:
        key, rel = ids[kind], paths[kind]
        entry = catalog["presets"].get(key)
        if not isinstance(entry, dict) or entry.get("path") != rel:
            raise ValueError("Pinned preset absent or substituted: " + kind)
        data = evidence[rel]
        rec = _json(data)
        digest = _hash(data)
        if (
            not isinstance(rec, dict)
            or set(rec) != {"schema", "controls"}
            or rec["schema"] != "pidailey." + kind + ".v1"
            or not isinstance(rec["controls"], dict)
            or key != kind + "-" + digest[:16]
        ):
            raise ValueError("Pinned preset record damaged: " + kind)
        records[kind] = {"id": key, "path": rel, "sha256": digest}
    return records


def _local_publication(root, revision, paths):
    """Do not equate unpushed HEAD, an arbitrary local tag, or a stale ref with main."""
    root = Path(root).resolve(strict=True)

    def git(*args):
        try:
            result = subprocess.run(
                ["git", "--no-replace-objects", "-C", str(root), *args],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=30,
                check=True,
                env={**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_NO_REPLACE_OBJECTS": "1"},
            ).stdout
        except (OSError, subprocess.SubprocessError) as exc:
            raise ValueError("Verified canonical style publication unavailable; refresh main or use trusted live snapshot") from exc
        if len(result) > MAX:
            raise ValueError("Style publication object too large")
        return result

    if Path(git("rev-parse", "--show-toplevel").decode().strip()).resolve() != root:
        raise ValueError("Verified style publication requires the canonical checkout")
    head = git("rev-parse", "HEAD").decode().strip()

    try:
        from .canonical_repo import canonical_repo_url
    except ImportError:
        from canonical_repo import canonical_repo_url
    repo = canonical_repo_url()

    def canonical_head():
        row = git("ls-remote", "--exit-code", repo, "refs/heads/main").decode().splitlines()
        if len(row) != 1:
            raise ValueError("Canonical style publication ref ambiguous")
        fields = row[0].split()
        if len(fields) != 2 or fields[1] != "refs/heads/main" or not _hex(fields[0], 40):
            raise ValueError("Invalid canonical style publication ref")
        return fields[0]

    if not _hex(head, 40) or canonical_head() != head:
        raise ValueError("Refresh canonical main before pinning the style publication")
    if git("rev-parse", "--verify", revision + "^{commit}").decode().strip() != revision:
        raise ValueError("Style publication is not the exact commit")
    git("merge-base", "--is-ancestor", revision, head)
    out = {}
    for rel in paths:
        entries = git("ls-tree", "-z", revision, "--", rel).split(b"\0")
        if len(entries) != 2 or entries[-1] != b"":
            raise ValueError("Style publication tree entry missing")
        meta, name = entries[0].split(b"\t", 1)
        mode, kind, oid = meta.split()
        if mode != b"100644" or kind != b"blob" or name.decode() != rel:
            raise ValueError("Style publication is not a regular file")
        data = git("show", revision + ":" + rel)
        if _git_blob(data).encode() != oid:
            raise ValueError("Style publication blob proof mismatch")
        out[rel] = data
    if canonical_head() != head:
        raise ValueError("Canonical main moved during style publication verification")
    return out


def build(root, ids, revision, report_sha256, verifier=None):
    """Pin exact historical catalog and selected immutable record bytes.

    verifier(revision, paths) is an injected trusted server callback, not user
    data; it must read the complete exact commit tree on verified canonical
    ancestry. A local Git proof is mandatory when no callback is supplied.
    """
    if not _hex(revision, 40) or not _hex(report_sha256, 64):
        raise ValueError("A verified publication commit and reference report hash are required")
    paths = _selected(ids)
    wanted = [INDEX, *(paths[kind] for kind in KINDS)]
    current = {p: _read(root, p) for p in wanted}
    if verifier is None:
        historic = _local_publication(root, revision, wanted)
    else:
        if not callable(verifier):
            raise ValueError("Invalid trusted style publication verifier")
        historic = verifier(revision, wanted)
    published = _records(historic, ids, paths)
    visible = _records(current, ids, paths)
    if published != visible:
        raise ValueError("Current selected style controls differ from verified publication")
    manifest = {
        "version": 1,
        "revision": revision,
        "catalog_sha256": _hash(historic[INDEX]),
        "records": published,
        "reference_report_sha256": report_sha256,
    }
    manifest["digest"] = _hash(_canonical(manifest))
    return manifest


def verify(root, manifest, ids, report_sha256):
    """Return pinned manifest digest if current selected records still match.

    Historical catalog digest was verified by build; current catalog may have
    unrelated append-only changes. Record paths/IDs and complete SHA256s must
    remain identical. This is not a substitute for verifying source ancestry
    at creation or for the controller's approval/assignment gates.
    """
    paths = _selected(ids)
    if (
        not isinstance(manifest, dict)
        or set(manifest) != FIELDS
        or type(manifest["version"]) is not int
        or manifest["version"] != 1
        or not _hex(manifest["revision"], 40)
        or not _hex(manifest["catalog_sha256"], 64)
        or not _hex(manifest["reference_report_sha256"], 64)
        or manifest["reference_report_sha256"] != report_sha256
        or not _hex(manifest["digest"], 64)
        or not isinstance(manifest["records"], dict)
        or set(manifest["records"]) != set(KINDS)
    ):
        raise ValueError("Missing or invalid pinned style manifest")
    core = {k: v for k, v in manifest.items() if k != "digest"}
    try:
        if _hash(_canonical(core)) != manifest["digest"]:
            raise ValueError("Pinned style manifest digest mismatch")
    except (TypeError, OverflowError, RecursionError) as exc:
        raise ValueError("Invalid pinned style manifest data") from exc
    for kind in KINDS:
        row = manifest["records"][kind]
        if (
            not isinstance(row, dict)
            or set(row) != RECORD_FIELDS
            or row["id"] != ids[kind]
            or row["path"] != paths[kind]
            or not _hex(row["sha256"], 64)
            or ids[kind] != kind + "-" + row["sha256"][:16]
        ):
            raise ValueError("Pinned style manifest record mismatch")
    current = {p: _read(root, p) for p in [INDEX, *paths.values()]}
    if _records(current, ids, paths) != manifest["records"]:
        raise ValueError("Pinned style record full SHA256 mismatch")
    return manifest["digest"]
