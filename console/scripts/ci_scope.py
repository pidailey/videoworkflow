"""Conservative exact-parent classifier for changed-area CI.

Only a regular, single-parent canonical-main push changing known paths
selects a narrow lane. Everything ambiguous or shared runs the full suite.
The signed snapshot publisher remains independent.
"""
import os
from pathlib import Path
import re
import subprocess

SHA = re.compile(r"[0-9a-f]{40}\Z")
RUN_FILE = re.compile(rb"runs/[A-Za-z0-9][A-Za-z0-9._-]{0,119}/(?:state\.json|artifacts\.json|STATUS\.md|(?:0[1-9]|1[0-2])-[a-z][a-z0-9-]{0,40}\.md)\Z")
UNIVERSAL_RUN_FILE = re.compile(rb"pipeline-runs/[a-z0-9][a-z0-9-]{0,63}/[a-z0-9][a-z0-9-]{0,63}/(?:state\.json|reports/[a-z0-9][a-z0-9-]{0,63}\.md)\Z")
RAW = re.compile(rb":(000000|100644) (000000|100644) ([a-f0-9]{40}) ([a-f0-9]{40}) ([AMD])\Z")
ZERO = b"0" * 40


def git(repo, *args):
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_NO_REPLACE_OBJECTS="1", GIT_TERMINAL_PROMPT="0",
               GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
               GIT_NO_LAZY_FETCH="1")
    raw = subprocess.run(["git", "--no-replace-objects", "-C", str(repo), *args],
                         env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                         stderr=subprocess.DEVNULL, check=True, timeout=15).stdout
    if len(raw) > 131072:
        raise ValueError("CI scope listing unavailable")
    return raw


# Closed allowlists: auth/API handlers, shared controller, migrations,
# dependency manifests, workflow definitions, CI, new/removed non-run files
# and mixed independent scopes deliberately take full CI.
SDK_FILE = re.compile(rb"sdk/(?:src/pidailey_workflow/(?:__init__|__main__|account_tools|cli|client|errors)\.py|tests/(?:test_account_tools|test_cli|test_client)\.py)\Z")
DOC_FILE = re.compile(rb"docs/[A-Za-z0-9][A-Za-z0-9._-]{0,100}\.md\Z")
PORTAL_UI = frozenset(b"portal/worker/" + x for x in (b"page.js", b"agent-icons.js", b"scoped-poll.js"))
CONSOLE_UI = frozenset(b"console/worker/" + x for x in (b"studio-client.js", b"studio-page.js", b"studio-style.js", b"studio-assets.js", b"agent-icons.js", b"scoped-poll.js"))


def classify(repo, env):
    """Return a narrow scope only for a proven ordinary exact-parent commit."""
    if (env.get("GITHUB_EVENT_NAME") != "push"
            or env.get("GITHUB_REF") != "refs/heads/main"
            or env.get("GITHUB_REPOSITORY") not in {"pidailey/workflow", "pidailey/videoworkflow"}
            or env.get("GITHUB_REPOSITORY_ID") != "1510420184"
            or env.get("GITHUB_REPOSITORY_OWNER_ID") != "316597086"
            or any(env.get(k) != "false" for k in
                   ("PIDAILEY_PUSH_FORCED", "PIDAILEY_PUSH_DELETED", "PIDAILEY_PUSH_CREATED"))):
        return "full"
    head, before = env.get("GITHUB_SHA", ""), env.get("PIDAILEY_PREVIOUS_HEAD", "")
    if not SHA.fullmatch(head) or not SHA.fullmatch(before) or head == before or before == "0" * 40:
        return "full"
    try:
        if git(repo, "rev-parse", "--verify", "HEAD").strip() != head.encode():
            return "full"
        # A shallow two-commit checkout proves the ordinary single-child
        # transaction. Multi-commit, merge, rewritten or missing history falls
        # back to full CI rather than guessing changed paths.
        if git(repo, "rev-list", "--parents", "-n", "1", head).split() != [head.encode(), before.encode()]:
            return "full"
        raw = git(repo, "diff", "--raw", "-z", "--no-abbrev", "--no-renames",
                  "--no-ext-diff", before, head, "--")
        parts = raw.split(b"\0")
        if len(parts) < 3 or parts[-1] or len(parts) % 2 != 1 or len(parts) > 2001:
            return "full"
        areas = set()
        for meta, path in zip(parts[0:-1:2], parts[1:-1:2], strict=True):
            m = RAW.fullmatch(meta)
            if not m:
                return "full"
            old_mode, new_mode, old_sha, new_sha, status = m.groups()
            if ((old_mode == b"000000") != (old_sha == ZERO)
                    or (new_mode == b"000000") != (new_sha == ZERO)
                    or (old_mode, new_mode) != {b"A": (b"000000", b"100644"),
                                                b"D": (b"100644", b"000000"),
                                                b"M": (b"100644", b"100644")}[status]):
                return "full"
            if RUN_FILE.fullmatch(path):
                areas.add("run")
            elif UNIVERSAL_RUN_FILE.fullmatch(path) and b"constructor" not in path.split(b"/") and not path.endswith(b"/constructor.md"):
                areas.add("universal_run")
            elif status != b"M":  # non-run additions/deletions may introduce dependencies
                return "full"
            elif SDK_FILE.fullmatch(path):
                areas.add("sdk")
            elif path in PORTAL_UI:
                areas.add("portal_ui")
            elif path in CONSOLE_UI:
                areas.add("console_ui")
            elif DOC_FILE.fullmatch(path):
                areas.add("docs")
            else:
                return "full"
        if areas == {"portal_ui", "console_ui"}:
            return "frontend_ui"
        return next(iter(areas)) if len(areas) == 1 else "full"
    except (OSError, ValueError, subprocess.SubprocessError):
        return "full"


def run_only(repo, env):
    """Compatibility helper for existing run-only proof tests."""
    return classify(repo, env) == "run"


def main():
    scope = classify(Path.cwd(), os.environ)
    print("CI scope: " + scope + " (exact single-parent proof required for narrow lanes).")
    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a", encoding="utf-8") as f:
            f.write("scope=" + scope + "\n")


if __name__ == "__main__":
    main()
