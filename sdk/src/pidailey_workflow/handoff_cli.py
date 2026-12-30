"""Read/write a private handoff ZIP, without ever printing archive bytes."""
import json
import os
import stat
from pathlib import Path

from . import terminal_ui
from .account_tools import MANUAL_AGENTS, canonical_agent
from .handoff import MAX_ARCHIVE

COMMANDS = frozenset(("handoff-put", "handoff-get"))


def register(sub):
    for command in sorted(COMMANDS):
        put = command == "handoff-put"
        p = sub.add_parser(command, help=("Store and read back a private handoff ZIP." if put
                                         else "Retrieve a checksum-verified private handoff ZIP."))
        for name in ("run", "creation_instance", "step"):
            p.add_argument(name, metavar=name.upper())
        p.add_argument("agent", type=canonical_agent, choices=MANUAL_AGENTS, metavar="AGENT")
        p.add_argument("expected_head", metavar="HEAD")
        p.add_argument("expected_revision", type=int, metavar="REVISION")
        p.add_argument("--pipeline", choices=("video",), default="video",
                       help="Native Short, Video or Clip only; other modules do not support private ZIP transfers.")
        if put:
            p.add_argument("archive", type=Path, metavar="ZIP")
            p.add_argument("--receipt", type=Path, metavar="FILE")
        else:
            p.add_argument("sha256", metavar="SHA256")
            p.add_argument("size", type=int, metavar="SIZE")
            p.add_argument("md5", metavar="MD5")
            p.add_argument("consumer_step", metavar="CONSUMER_STEP")
            p.add_argument("output", type=Path, metavar="OUTPUT")


def _destination(path):
    # Detect normal files, directories and dangling symlinks alike.
    if os.path.lexists(path) or not path.parent.is_dir():
        raise ValueError("Choose a new output file in an existing folder.")


def _safe_write(path, data):
    # Exclusive create even if another process races the preflight. Private
    # mode applies on POSIX; Windows uses the user's own directory ACL.
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0)
    created = None
    fd = None
    try:
        fd = os.open(path, flags, stat.S_IRUSR | stat.S_IWUSR)
        created = os.fstat(fd)
        with os.fdopen(fd, "wb") as stream:
            fd = None  # stream owns the descriptor
            if stream.write(data) != len(data):
                raise OSError("Incomplete write")
    except (OSError, KeyboardInterrupt) as exc:
        if fd is not None:
            try:
                os.close(fd)
            except OSError:
                pass
        # A failed disk write must not leave a corrupt ZIP/receipt blocking
        # the next attempt, nor remove a pre-existing output or a replacement.
        if created is not None:
            try:
                if os.path.samestat(created, os.lstat(path)):
                    os.unlink(path)
            except OSError:
                pass
        if isinstance(exc, KeyboardInterrupt):
            raise
        raise ValueError("Could not save the new private handoff file.") from None


def _archive(path):
    try:
        source = path.lstat()
        if not stat.S_ISREG(source.st_mode):
            raise ValueError("Choose a regular ZIP file.")
        flags = os.O_RDONLY | getattr(os, "O_BINARY", 0)
        # A substituted FIFO must not block the CLI; reject redirected input
        # and verify the opened file is the same ordinary file as the review.
        flags |= getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(path, flags)
        with os.fdopen(fd, "rb") as stream:
            actual = os.fstat(stream.fileno())
            if not stat.S_ISREG(actual.st_mode) or not os.path.samestat(source, actual):
                raise ValueError("Choose a regular ZIP file.")
            data = stream.read(MAX_ARCHIVE + 1)
        if len(data) > MAX_ARCHIVE:
            raise ValueError("Handoff ZIP must be at most 1 MiB.")
        return data
    except OSError:
        raise ValueError("Could not read the private handoff ZIP.") from None


def execute(client, command, opts, emit):
    scope = (opts.pipeline, opts.run, opts.creation_instance, opts.step, opts.agent,
             opts.expected_head, opts.expected_revision)
    if command == "handoff-put":
        target = opts.receipt or opts.archive.with_name(opts.archive.name + ".receipt.json")
        _destination(target)
        data = _archive(opts.archive)
        receipt = terminal_ui.spinner(client.handoff_put, *scope, data, label="Storing and verifying private handoff")
        _safe_write(target, (json.dumps(receipt, indent=2, sort_keys=True) + "\n").encode("utf-8"))
    else:
        _destination(opts.output)
        receipt, data = terminal_ui.spinner(client.handoff_get, *scope, opts.sha256, opts.size,
                                            opts.md5, opts.consumer_step, label="Retrieving private handoff")
        _safe_write(opts.output, data)
    emit(receipt)
    return 0
