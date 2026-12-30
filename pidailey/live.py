"""Verified ephemeral workspaces. No implicit trust in local branch or STATUS.md."""

import base64
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import tempfile
from scripts import workflow as wf, canonical_repo
from .packets import packet


def safe(name):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}", name):
        raise ValueError("unsafe identifier")
    return name


def git_blob(data):
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def current_native_version(state):
    """Admit only current native formats, even on metadata-only reads."""
    version=state.get("version"); formats={7:"short",8:"video",9:"clip"}
    if type(version) is not int or version not in formats or formats[version]!=state.get("format"):
        raise ValueError("unsupported retired native workflow schema")
    if version==8:
        if state.get("route") not in ("topic","reference") or (state.get("reference") is not None)!=(state["route"]=="reference"):
            raise ValueError("invalid immutable video route")
    elif "route" in state:raise ValueError("unexpected native route")
    return version


class Git:
    """Fetch into the object database only. Never touch the checkout or its index."""

    def __init__(self, repo):
        self.repo = repo

    def git(self, *args, data=None, env=None):
        return subprocess.run(
            ["git", *args],
            cwd=self.repo,
            input=data,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=True,
            env=env,
            timeout=180,
        ).stdout

    def refresh(self):
        self.git(
            "fetch",
            "--no-write-fetch-head",
            "--no-tags",
            "origin",
            "+refs/heads/main:refs/pidailey/current",
        )
        return self.current()

    def current(self):
        raw = self.git("ls-remote", "--exit-code", "origin", "refs/heads/main")
        head = raw.split()[0].decode()
        if head != self.git("rev-parse", "refs/pidailey/current").decode().strip():
            raise ValueError("main changed during operation, refresh")
        return head

    def metadata(self, head, paths):
        entries = self.git("ls-tree", "-z", head, "--", *paths)
        blobs = {}
        for item in entries.split(b"\0"):
            if item:
                meta, name = item.split(b"\t", 1)
                mode, kind, sha = meta.split()
                if mode != b"100644" or kind != b"blob":
                    raise ValueError("invalid metadata file")
                blobs[name.decode()] = sha.decode()
        if set(blobs) != set(paths):
            raise ValueError("missing live metadata")
        return self.read(head, blobs)

    def tree(self, head, run):
        raw = self.git(
            "ls-tree",
            "-rz",
            head,
            "--",
            "AGENTS.md",
            "agents",
            "roles",
            "skills",
            "workflow.json",
            "orchestrator/SHORT_MASTER.md",
            "orchestrator/VIDEO_MASTER.md",
            "orchestrator/CLIP_MASTER.md",
            "memory/retention-lessons.md",
            "scripts",
            "pidailey",
            "codevideo/presets",
            "codevideo/styles/learned",
            "codevideo/motion/learned",
            "runs/" + run,
        )
        result = {}
        for item in raw.split(b"\0"):
            if not item:
                continue
            meta, path = item.split(b"\t", 1)
            mode, _, oid = meta.split()
            if mode not in (b"100644", b"100755"):
                raise ValueError("unexpected non-regular file")
            result[path.decode()] = oid.decode()
        return result

    def read(self, head, paths):
        if not paths:
            return {}
        raw = io.BytesIO(
            self.git(
                "cat-file", "--batch", data=b"".join(v.encode() + b"\n" for v in paths.values())
            )
        )
        files = {}
        for name, oid in paths.items():
            got, kind, size = raw.readline().split()
            if got.decode() != oid or kind != b"blob" or int(size) > 8_388_608:
                raise ValueError("invalid or oversized input")
            files[name] = raw.read(int(size))
            if raw.read(1) != b"\n":
                raise ValueError("short read")
        return files

    def require_ancestor(self, revision, head):
        if self.git("rev-parse", "--verify", revision + "^{commit}").decode().strip() != revision:
            raise ValueError("reference publication commit differs")
        self.git("merge-base", "--is-ancestor", revision, head)

    def immutable_files(self, revision, paths):
        verified = self.metadata(revision, paths)
        for path, raw in verified.items():
            oid = self.git("rev-parse", revision + ":" + path).decode().strip()
            if git_blob(raw) != oid:
                raise ValueError("reference blob mismatch")
        return verified

    def publish(self, head, files, message):
        with tempfile.TemporaryDirectory() as folder:
            env = dict(os.environ, GIT_INDEX_FILE=folder + "/index")
            self.git("read-tree", head, env=env)
            for name, data in files.items():
                oid = self.git("hash-object", "-w", "--stdin", data=data).strip().decode()
                self.git("update-index", "--add", "--cacheinfo", "100644", oid, name, env=env)
            tree = self.git("write-tree", env=env).strip().decode()
            commit = self.git("commit-tree", tree, "-p", head, "-m", message).strip().decode()
            if self.current() != head:
                raise ValueError("stale transaction")
            # Exact expected parent + a single child commit. No automatic rebase.
            self.git(
                "push",
                "--force-with-lease=refs/heads/main:" + head,
                "origin",
                commit + ":refs/heads/main",
            )
            if self.refresh() != commit:
                raise ValueError("ambiguous result, inspect remote before retry")
            return commit


class Composio:
    """Inject a connected batch function returning decoded GitHub API objects in order."""

    def __init__(self, batch, *, repo=None, repository=None):
        self.batch = batch
        self.repo = Path(repo or Path(__file__).resolve().parents[1]).resolve()
        self.repository = repository
        self._tree_modes = {}
        if repository is not None and repository not in canonical_repo.NAMES:
            raise ValueError("unexpected canonical repository")

    def current(self):
        return self.batch([("GITHUB_GET_A_BRANCH", {"branch": "main"})])[0]["commit"]["sha"]

    refresh = current

    def tree(self, head, run):
        data = self.batch([("GITHUB_GET_A_TREE", {"tree_sha": head, "recursive": True})])[0]
        if data.get("truncated", True):
            raise ValueError("partial tree")
        blobs, modes = {}, {}
        for entry in data["tree"]:
            kind, mode, name, oid = entry["type"], entry["mode"], entry["path"], entry["sha"]
            if kind == "tree" and mode == "040000":
                continue
            if kind != "blob" or mode not in ("100644", "100755") or name in blobs:
                raise ValueError("unexpected non-regular or duplicate tree entry")
            blobs[name], modes[name] = oid, mode
        self._tree_modes[head] = modes
        while len(self._tree_modes) > 4:
            self._tree_modes.pop(next(iter(self._tree_modes)))
        return blobs

    def read(self, head, paths):
        result = {}
        names = list(paths)
        for i in range(0, len(names), 8):
            chunk = names[i : i + 8]
            items = self.batch(
                [("GITHUB_GET_REPOSITORY_CONTENT", {"ref": head, "path": n}) for n in chunk]
            )
            for name, item in zip(chunk, items, strict=True):
                if isinstance(item.get("content"), dict):
                    item = item["content"]
                if item["path"] != name or item["encoding"] != "base64":
                    raise ValueError("unexpected response")
                result[name] = base64.b64decode(item["content"])
                if item.get("sha") and git_blob(result[name]) != item["sha"]:
                    raise ValueError("metadata blob mismatch")
        return result


    def metadata(self, head, paths):
        return self.read(head, paths)

    def require_ancestor(self, revision, head):
        if not all(re.fullmatch(r"[0-9a-f]{40}", v) for v in (revision, head)):
            raise ValueError("invalid immutable commit")
        if revision == head:
            return
        result = self.batch([("GITHUB_COMPARE_TWO_COMMITS", {"basehead": revision + "..." + head, "per_page": 1})])[0]
        if (result.get("status") != "ahead" or result.get("behind_by") != 0
                or result.get("base_commit", {}).get("sha") != revision
                or result.get("merge_base_commit", {}).get("sha") != revision):
            raise ValueError("reference publication commit is not an ancestor")

    def immutable_files(self, revision, paths):
        data = self.batch([("GITHUB_GET_A_TREE", {"tree_sha": revision, "recursive": True})])[0]
        if data.get("truncated", True):
            raise ValueError("partial reference tree")
        selected = {item["path"]: item["sha"] for item in data["tree"]
                    if item["path"] in paths and item["mode"] == "100644" and item["type"] == "blob"}
        if set(selected) != set(paths):
            raise ValueError("reference publication must contain a regular file")
        data = self.read(revision, selected)
        if set(data) != set(selected) or any(git_blob(data[path]) != oid for path, oid in selected.items()):
            raise ValueError("reference blob mismatch")
        return data

    def publish(self, head, files, message):
        if self.repository is None:
            raise ValueError("atomic writes require an explicitly configured canonical repository")
        repo = self.batch([("GITHUB_GET_A_REPOSITORY", {})])[0]
        if (repo.get("id") != canonical_repo.REPOSITORY_ID or repo.get("full_name") != self.repository
                or repo.get("owner", {}).get("id") != canonical_repo.OWNER_ID
                or repo.get("owner", {}).get("login") != "pidailey"):
            raise ValueError("connector repository identity mismatch")
        if not re.fullmatch(r"[0-9a-f]{40}", head) or self.current() != head:
            raise ValueError("stale transaction")
        if not files:
            raise ValueError("empty transaction")
        additions = [{"path": path, "contents": base64.b64encode(data).decode("ascii")} for path, data in files.items()]
        query = "mutation Commit($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid parents(first:2){nodes{oid}}}}}"
        variables = {"input": {"branch": {"repositoryNameWithOwner": self.repository, "branchName": "main"},
                               "expectedHeadOid": head, "message": {"headline": message},
                               "fileChanges": {"additions": additions}}}
        data = self.batch([("GITHUB_RUN_GRAPH_QL_QUERY", {"query": query, "variables": variables})])[0]
        for _ in range(3):
            if not isinstance(data, dict) or data.get("errors") or data.get("error"):
                raise ValueError("atomic commit rejected or uncertain, reconcile main before retrying")
            if "data" not in data:
                break
            data = data["data"]
        if not isinstance(data, dict) or data.get("errors") or data.get("error"):
            raise ValueError("atomic commit rejected or uncertain, reconcile main before retrying")
        payload = data.get("createCommitOnBranch")
        commit = payload.get("commit") if isinstance(payload, dict) else None
        if not isinstance(commit, dict):
            raise ValueError("ambiguous atomic commit, inspect main before retrying")
        oid = commit.get("oid", "")
        parents = commit.get("parents")
        if (not re.fullmatch(r"[0-9a-f]{40}", oid) or oid == head
                or not isinstance(parents, dict) or parents.get("nodes") != [{"oid": head}]):
            raise ValueError("ambiguous atomic commit, inspect main before retrying")
        if self.current() != oid:
            raise ValueError("ambiguous atomic commit readback, inspect main before retrying")
        return oid

    def verify_publication_modes(self, old, new, files):
        before, after = self._tree_modes.get(old), self._tree_modes.get(new)
        if before is None or after is None or after != {**before, **{path: "100644" for path in files}}:
            raise ValueError("transaction mode verification failed, reconcile")


class Session:
    MAX_BLOB_BYTES = 8_388_608
    MAX_IMMUTABLE_MEMORY = 16 * 1024 * 1024

    def __init__(self, source, cache):
        self.source = source
        self.cache = Path(cache)
        self.cache.mkdir(mode=0o700, parents=True, exist_ok=True)

    def _cached_blob(self, oid):
        """Bounded regular immutable content: one read, one hash."""
        path = self.cache / oid
        try:
            if path.is_symlink(): return None
            fd = os.open(path, os.O_RDONLY | getattr(os,"O_NOFOLLOW",0) | getattr(os,"O_NONBLOCK",0))
            with os.fdopen(fd,"rb") as f:
                info = os.fstat(f.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_size > self.MAX_BLOB_BYTES:
                    return None
                raw = f.read(self.MAX_BLOB_BYTES + 1)
            return raw if len(raw) <= self.MAX_BLOB_BYTES and git_blob(raw) == oid else None
        except OSError:
            return None

    def brief(self, name):
        """Recorded progress only. No dependency or approval evaluation."""
        prefix = "runs/" + safe(name) + "/"
        head = self.source.refresh()
        paths = [prefix + "state.json", prefix + "artifacts.json"]
        data = self.source.metadata(head, paths)
        state, registry = (json.loads(data[p]) for p in paths)
        current_native_version(state)
        if state.get("run") != name or self.source.current() != head:
            raise ValueError("live metadata changed or mismatched")
        return dict(run=name, head=head, revision=state["revision"], readiness_checked=False,
                    steps={k: v["state"] for k, v in state["steps"].items()},
                    registered_artifacts=len(registry["artifacts"]))

    @contextlib.contextmanager
    def snapshot(self, name, step=None, *, all_reports=False, incoming=None, review_gate=None, render_scope=False, agent=None):
        prefix = "runs/" + safe(name) + "/"
        head = self.source.refresh()
        tree = self.source.tree(head, name)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)

            immutable = {}
            immutable_bytes = 0

            def remember(oid, raw):
                nonlocal immutable_bytes
                if oid not in immutable and immutable_bytes + len(raw) <= self.MAX_IMMUTABLE_MEMORY:
                    immutable[oid] = raw
                    immutable_bytes += len(raw)

            def sync(paths):
                need, fanout, queued = {}, {}, {}
                for path in sorted(set(paths)):
                    if path.startswith("/") or ".." in PurePosixPath(path).parts or "\\" in path:
                        raise ValueError("unsafe snapshot path")
                    oid = tree[path]
                    if not re.fullmatch("[0-9a-f]{40}", oid):
                        raise ValueError("invalid blob")
                    dest = root / path
                    if dest.exists():
                        continue
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    # Never cache or group any mutable run bytes, even on
                    # unchanged HEAD. Source freshness and blob verification
                    # apply to every snapshot of state, registry and evidence.
                    if not path.startswith("runs/"):
                        if oid in queued:
                            fanout[queued[oid]].append(path)
                            continue
                        raw = immutable.get(oid)
                        if raw is None:
                            raw = self._cached_blob(oid)
                        if raw is not None:
                            remember(oid,raw)
                            dest.write_bytes(raw)
                            continue
                        queued[oid] = path
                    need[path] = oid
                    fanout[path] = [path]
                if not need:
                    return
                data = self.source.read(head, need)
                if set(data) != set(need):
                    raise ValueError("partial or unexpected source paths")
                for path, oid in need.items():
                    raw = data[path]
                    if len(raw) > self.MAX_BLOB_BYTES or git_blob(raw) != oid:
                        raise ValueError("input changed or partial")
                    for target in fanout[path]:
                        (root / target).write_bytes(raw)
                    if not path.startswith("runs/"):
                        remember(oid,raw)
                        with tempfile.NamedTemporaryFile(dir=self.cache, delete=False) as temp:
                            temp.write(raw)
                        os.replace(temp.name, self.cache / oid)

            sync(["workflow.json", prefix + "state.json", prefix + "artifacts.json"])
            state = wf.jload(root / (prefix + "state.json"))
            native_version=current_native_version(state)
            if native_version in (8,9):
                from scripts import native_formats, long_contract, clip_contract, short_contract
                policies={"scripts/native_formats.py":native_formats,"scripts/short_contract.py":short_contract,
                          **({"scripts/long_contract.py":long_contract} if native_version==8 else {"scripts/long_contract.py":long_contract,"scripts/clip_contract.py":clip_contract})}
                for path,module in policies.items():
                    if path not in tree or wf.git_blob(Path(module.__file__))!=tree[path]:
                        raise ValueError("local native format validation policy differs from main")
                sync(policies)
                if not step or all_reports or render_scope:sync(["orchestrator/"+("VIDEO_MASTER.md" if native_version==8 else "CLIP_MASTER.md")])
                if native_version==9:
                    sync(["skills/clip/SKILL.md"])
            run = wf.Run(root, name).load()
            run.head,run.tree=head,tree
            if run.state.get("run") != name:
                raise ValueError("run identity mismatch")
            short_v7=native_version==7
            if render_scope:
                if step is not None:raise ValueError("ambiguous render scope")
                step=run.render_step()["id"]
                all_reports=True
            if short_v7:
                sync(["scripts/short_contract.py"])
                if not step or all_reports or render_scope:sync(["orchestrator/SHORT_MASTER.md"])
            if step:
                # Reject a mismatched declared agent before fetching another
                # selected role/card/packet. Owner-only readiness snapshots
                # without a role still retain their verification scope.
                if agent is not None:wf.check_agent(run.step(step),agent)
                plan = wf.context_files(run, step)
                files = [
                    *plan["instructions"],
                    *plan["skills"],
                    *plan["optional"],
                    *plan["inputs"],
                    *plan["verify_only"],
                ]
                sync([p for p in files if p in tree])
                for folder_name in plan.get("evidence_trees", []):
                    sync(p for p in tree if p.startswith(folder_name))
            if not step or all_reports:
                # Only canonical report paths and gate-specific evidence.
                # Keep the complete immutable tree map (used by CAS), but do
                # not materialize unrelated run notes, drafts or attachments.
                required = {prefix + s["report"] for s in run.steps.values()}
                required.add(prefix + "art/plan.json")
                if native_version==7:
                    required.add(prefix+"03-quality-check.md")
                if native_version in (8,9): required.add(prefix+wf.native_formats.qa_name(run))
                if review_gate in ("render","final") or any(run.state.get("approvals",{}).get(g) == "approved" for g in ("render","final")):
                    required.update(p for p in tree if p.startswith((prefix+"art/",prefix+"motion/")))
                # Current artifact locations are opaque private digests; materialize
                # only public-safe reviewed canonical source/report files.
                sync(p for p in required if p in tree)
            if not step or all_reports or plan.get("presets"):
                ref_id = "01-reference"
                if (ref_id in run.steps or native_version==8) and run.state.get("format") != "clip":
                    index = "codevideo/presets/index.json"
                    sync([index])
                    catalog = wf.jload(root / index)
                    report = run.dir / run.step(ref_id)["report"] if ref_id in run.steps else run.dir/"01-research.md"
                    c = run.state.get("creative", {})
                    keys = set(c.get("presets", catalog["defaults"]).values())
                    if c.get("captionPreset") not in (None, "brand"):
                        keys.add(c["captionPreset"])
                    if incoming and step and ref_id in run.steps and run.step(step)["id"] == ref_id:
                        text = wf.section(Path(incoming).read_text()) or ""
                        keys.update(re.findall(r"(?:motion|style)-[a-f0-9]{16}", text))
                    if report.is_file() and step and ref_id in run.steps and run.step(step)["id"]==ref_id and not c.get("style_manifest"):
                        keys.update(
                            re.findall(r"(?:motion|style)-[a-f0-9]{16}", report.read_text())
                        )
                    sync(catalog["presets"][k]["path"] for k in keys if k in catalog["presets"])
            # Loading an outdated local controller would undermine a fresh snapshot.
            controller = "scripts/workflow.py"
            if controller in tree and wf.git_blob(Path(wf.__file__)) != tree[controller]:
                raise ValueError("local controller differs from main, refresh the runner")
            assignment = "scripts/assignment_policy.py"
            if assignment not in tree or wf.git_blob(Path(wf.manual_policy.__file__)) != tree[assignment]:
                raise ValueError("local manual assignment policy differs from main")
            manifest_helper="scripts/style_manifest.py"
            if manifest_helper not in tree or wf.git_blob(Path(wf.style_manifest.__file__)) != tree[manifest_helper]:
                raise ValueError("local style manifest policy differs from main")
            repo_helper="scripts/canonical_repo.py"
            if repo_helper not in tree or wf.git_blob(Path(canonical_repo.__file__)) != tree[repo_helper]:
                raise ValueError("local canonical repository identity policy differs from main")
            if native_version==7:
                short_policy="scripts/short_contract.py"
                from scripts import short_contract
                if short_policy not in tree or wf.git_blob(Path(short_contract.__file__))!=tree[short_policy]:
                    raise ValueError("local Short validation policy differs from main")
            if self.source.current() != head:
                raise ValueError("snapshot expired")
            run.head = head
            run.tree = tree
            yield run

    def prepare(self, name, step, agent, *, preflight=None, **kwargs):
        with self.snapshot(name, step, agent=agent) as run:
            s = run.step(step)
            wf.check_agent(s, agent)
            for dep in s["inputs"]:
                key = dep.split(":")[0]
                report = run.dir / run.steps[key]["report"]
                if (
                    run.st(key)["state"] == "done"
                    and (
                        not report.is_file()
                        or wf.file_sha256(report) != run.st(key).get("report_sha256")
                    )
                ):
                    raise ValueError("changed input: " + key)
            result = dict(head=run.head, blockers=run.blockers(s), **packet(run, step, **kwargs))
            if preflight is not None:
                result["preflight"] = preflight(run, s)
                if self.source.current() != run.head:
                    raise ValueError("main changed during preflight, refresh")
            return result

    def fresh_handoff(self, name, *, completed=None):
        """Read the current canonical run, never reuse staged completion output."""
        with self.snapshot(name) as run:
            if completed is not None:
                # Refuse a deleted/recreated, recovered, rewritten or otherwise
                # superseded completion. Its committed result is still known,
                # but there is no verified continuation of that result.
                self.source.require_ancestor(completed["commit"],run.head)
                if "creation_instance" not in completed:
                    raise ValueError("completion is missing run incarnation evidence")
                instance=completed["creation_instance"]
                if instance is None:
                    # Historic runs have no immutable incarnation marker. The
                    # exact verified completion commit is safe, but later main
                    # could contain a same-named recreation; don't infer lineage.
                    if "creation_instance" in run.state or run.head!=completed["commit"]:
                        raise ValueError("historic run lineage cannot be verified after main changed")
                elif (not wf.manual_policy.hex_value(instance,32) or not instance.strip("0")
                      or run.state.get("creation_instance")!=instance):
                    raise ValueError("completion belongs to a different run incarnation")
                row = run.st(completed["step"])
                epoch=completed.get("claimed_at")
                if not isinstance(epoch,str) or not epoch or row.get("claimed_at")!=epoch:
                    raise ValueError("completion belongs to a different claim epoch")
                report=run.dir/run.step(completed["step"])["report"]
                if (run.state["revision"] < completed["revision"] or row["state"] != "done"
                        or row.get("report_sha256") != completed["report_sha256"]
                        or not report.is_file() or report.is_symlink()
                        or wf.file_sha256(report)!=completed["report_sha256"]):
                    raise ValueError("completion no longer present in current run")
            message = wf.handoff(run)
            if self.source.current() != run.head:
                raise ValueError("main changed while preparing handoff, refresh")
            return {"handoff":message,"handoff_verified":True,"handoff_head":run.head,
                    "handoff_revision":run.state["revision"]}

    def transact(self, name, step, agent, revision, expected_head, *, report=None, artifacts=(), publication_evidence=None, analysis_evidence=None, handoff_inputs=(), review_evidence=None):
        """Claim or atomically complete a claimed step. Never manufacture approvals."""
        if not isinstance(self.source, (Git, Composio)):
            raise ValueError("atomic writes require a trusted expected-head transport")
        if isinstance(self.source, Composio) and self.source.repository is None:
            raise ValueError("atomic writes require an explicitly configured canonical repository")
        with self.snapshot(name, step, all_reports=True, incoming=report, agent=agent) as run:
            if run.head != expected_head or run.state["revision"] != revision:
                raise ValueError("stale transaction")
            s = run.step(step)
            wf.check_agent(s, agent)
            for sid, spec in run.steps.items():
                if run.st(sid)["state"] == "done":
                    path = run.dir / spec["report"]
                    if not path.is_file() or wf.file_sha256(path) != run.st(sid).get(
                        "report_sha256"
                    ):
                        raise ValueError("changed upstream evidence: " + sid)
            if handoff_inputs and report is not None:raise ValueError("Private handoff inputs apply only to a claim")
            if artifacts and report is None:
                raise ValueError("artifacts require completion")
            if (publication_evidence is not None or analysis_evidence is not None or review_evidence is not None) and report is None:
                raise ValueError("Publication evidence requires completion, not a claim")
            changed = [run.dir / "state.json"]

            def verify_reference(revision,paths):
                if self.source.current()!=run.head:
                    raise ValueError("main changed during reference publication verification")
                self.source.require_ancestor(revision,run.head)
                verified=self.source.immutable_files(revision,paths)
                if self.source.current()!=run.head:
                    raise ValueError("main changed during reference publication verification")
                return verified

            def apply(action, *args):
                latest = wf.jload(run.dir / "state.json")["revision"]
                with contextlib.redirect_stdout(io.StringIO()):
                    rc = wf.main(
                        [
                            "--root",
                            str(run.root),
                            action,
                            "--run",
                            name,
                            "--agent",
                            agent,
                            "--expect-revision",
                            str(latest),
                            *args,
                        ], reference_verifier=verify_reference, verified_source_snapshot=(run.head,run.tree)
                    )
                if rc:
                    raise ValueError("controller rejected " + action)

            for item in artifacts:
                from .short_runtime import _private
                _private(item["path"],Path(self.source.repo))
                if item.get("render_provenance") or item.get("license") or item.get("source"):
                    raise ValueError("Use current private artifact proof; retired provenance and raw source fields are not accepted")
                if item["type"] not in s.get("produces", []):
                    raise ValueError("unexpected artifact")
                apply(
                    "artifact",
                    "add",
                    "--id",
                    item["id"],
                    "--type",
                    item["type"],
                    "--location",
                    item["location"],
                    "--file",
                    Path(item["path"]).name,
                )
                proof=[]
                fields=("draft_dir","alignment_path","audio_path") if run.short_cycle() else ("draft_dir","alignment_path","audio_path","takes_dir","takes_manifest","qa_path","captions_path","chapter_times_path","source_receipt","source_path")
                for field in fields:
                    flag="--"+field.replace("_","-")
                    if item.get(field):
                        actual=_private(item[field],Path(self.source.repo),directory=field in ("draft_dir","takes_dir"))
                        proof.extend([flag,str(actual)])
                apply("artifact", "verify", "--id", item["id"], "--path", item["path"], *proof)
            if artifacts:
                changed.append(run.dir / "artifacts.json")
            if report is None:
                from .short_runtime import _private
                inputs=[]
                for archive in handoff_inputs:inputs.extend(["--handoff-input",str(_private(archive,Path(self.source.repo)))])
                apply("claim", "--step", step, *inputs)
            else:
                if publication_evidence is not None and s["id"]!=run.upload_step()["id"]:
                    raise ValueError("Publication evidence is only valid for the current native upload")
                if publication_evidence is not None:
                    from .short_runtime import _private
                    evidence=_private(publication_evidence,Path(self.source.repo))
                    extra=["--publication-evidence",str(evidence)]
                else:extra=[]
                if review_evidence is not None:
                    if s["id"]!=run.upload_step()["id"] or not run.final_review_mode():raise ValueError("Review evidence requires the current final review stage")
                    from .short_runtime import _private
                    extra.extend(["--review-evidence",str(_private(review_evidence,Path(self.source.repo))),"--expect-head",run.head])
                if analysis_evidence is not None:
                    if not (run.new_format() and run.state.get("version")==8 and run.state.get("route")=="topic" and s["id"]=="01-research"):
                        raise ValueError("Research evidence requires current original-topic video research")
                    from .short_runtime import _private
                    extra.extend(["--analysis-evidence",str(_private(analysis_evidence,Path(self.source.repo)))])
                apply("complete", "--step", step, "--report", str(report), *extra)
                changed.append(run.dir / s["report"])
            files = {p.relative_to(run.root).as_posix(): p.read_bytes() for p in changed}
            completed = None
            if report is not None:
                saved = json.loads(files[f"runs/{name}/state.json"])
                completed = {"step":s["id"],"revision":saved["revision"],
                             "creation_instance":saved.get("creation_instance"),
                             "claimed_at":saved["steps"][s["id"]].get("claimed_at"),
                             "report_sha256":saved["steps"][s["id"]]["report_sha256"]}
            commit = self.source.publish(
                run.head, files, f"{name} {agent} {s['id']} at revision {revision}"
            )
            actual = self.source.tree(commit, name)
            if actual != {**run.tree, **{k: git_blob(v) for k, v in files.items()}}:
                raise ValueError("transaction verification failed, reconcile")
            if isinstance(self.source, Composio):
                self.source.verify_publication_modes(run.head, commit, files)
            result = {"commit": commit, "files": sorted(files)}
            if completed is not None:
                completed["commit"] = commit
        if completed is not None:
            try:
                result.update(self.fresh_handoff(name,completed=completed))
            except Exception:
                # A read failure AFTER the verified write is not a failed
                # completion. Do not trigger a duplicate claim/complete.
                result.update(handoff="Completion committed. Current next assignment could not be verified; refresh before continuing.",
                              handoff_verified=False,handoff_head=None,handoff_revision=None)
        return result
