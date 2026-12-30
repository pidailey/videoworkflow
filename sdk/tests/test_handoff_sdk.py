"""Private handoff transport and CLI file-write regression tests."""
import base64
import hashlib
import io
import json
import os
import stat
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
import zipfile

from pidailey_workflow import AccessDeniedError, HTTPStatusError, ProtocolError, WorkflowClient
from pidailey_workflow import cli, handoff_cli
from pidailey_workflow.handoff import MAX_ARCHIVE, MAX_HANDOFF_JSON, validate_archive
from test_client import MockOpener, Response, SESSION, failure
from test_pipelines_sdk import FULL, READ_ONLY, HEAD


def zipped(entries=None, *, compression=zipfile.ZIP_DEFLATED):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=compression) as z:
        for name, contents in entries or [("script.md", b"approved"), ("dynamic/new-file.json", b"{}")]:
            z.writestr(name, contents)
    return buf.getvalue()


INSTANCE = "d" * 32
CLAIMED_AT = "2026-12-30T12:30:45.123456+00:00"
SCOPE = ("video", "Run-1", INSTANCE, "01-reference", "ChatGPT", HEAD, 7)
DOWNLOAD_SCOPE = ("video", "Run-1", INSTANCE, "01-reference", "Gemini", HEAD, 8)


def receipt(data):
    return dict(pipeline="video", run="Run-1", creation_instance=INSTANCE, step="01-reference",
                sha256=hashlib.sha256(data).hexdigest(), size=len(data), md5=hashlib.md5(data).hexdigest(),
                receipt_version=2, claimed_at=CLAIMED_AT)


def encoded(data):
    return base64.b64encode(data).decode("ascii")


def response(data, **updates):
    return Response({"receipt": receipt(data), "bytes_base64": encoded(data), **updates})


def args_for_download(data):
    r = receipt(data)
    return (r["sha256"], r["size"], r["md5"], "02-voiceover")


class HandoffTests(unittest.TestCase):
    def client(self, *responses):
        opener = MockOpener(*responses)
        client = WorkflowClient(_opener=opener)
        client._session = SESSION
        return client, opener

    def test_store_then_exact_readback_and_scope(self):
        data = zipped()
        r = receipt(data)
        c, o = self.client(Response(FULL), Response({"receipt": r}), response(data))
        self.assertEqual(r, c.handoff_put(*SCOPE, data))
        self.assertEqual(len(o.calls), 3)
        put, get = (q for q, _ in o.calls if q.get_method() == "POST")
        scope = {"action": "handoff-put", **{k:v for k,v in r.items() if k != "claimed_at"},
                 "agent": "ChatGPT", "expected_head": HEAD, "expected_revision": 7}
        self.assertEqual(json.loads(put.data), {**scope, "bytes_base64": encoded(data)})
        self.assertEqual(json.loads(get.data), {**scope, "action": "handoff-get", "consumer_step": "01-reference"})
        for req in (put, get):
            self.assertTrue(req.full_url.endswith("/api/run-handoff"))
            self.assertEqual(req.get_header("Cookie"), "__Host-pidailey_workflow=" + SESSION)
            self.assertEqual(req.get_header("Origin"), c.origin)

    def test_pending_reservation_only_one_identical_continuation(self):
        data = zipped()
        r = receipt(data)
        c, o = self.client(Response(FULL), Response({"pending": True}, 202),
                           Response({"receipt": r}), response(data))
        self.assertEqual(r, c.handoff_put(*SCOPE, data))
        first, second, get = (q for q, _ in o.calls if q.get_method() == "POST")
        self.assertEqual(first.data, second.data)
        self.assertEqual(first.header_items(), second.header_items())
        self.assertEqual(json.loads(get.data)["action"], "handoff-get")
        for malformed in (
            Response({"pending": False}, 202), Response({"pending": 1}, 202),
            Response({"pending": True, "unexpected": True}, 202),
            Response(None, 202, raw=b'{"pending":false,"pending":true}'),
            Response({"pending": True}, 200),
        ):
            c, o = self.client(Response(FULL), malformed)
            with self.assertRaises(ProtocolError):
                c.handoff_put(*SCOPE, data)
            self.assertEqual(len(o.calls), 2)
        for followup in (Response({"pending": True}, 202), failure(503), failure(409)):
            c, o = self.client(Response(FULL), Response({"pending": True}, 202), followup)
            with self.assertRaises(HTTPStatusError):
                c.handoff_put(*SCOPE, data)
            self.assertEqual(len(o.calls), 3)
        c, o = self.client(Response(FULL), Response({"pending": True}, 202))
        with self.assertRaises(HTTPStatusError):
            c.handoff_get(*DOWNLOAD_SCOPE, *args_for_download(data))
        self.assertEqual(len(o.calls), 2)

    def test_get_consumer_and_dynamic_archive(self):
        data = zipped()
        c, o = self.client(Response(FULL), response(data))
        self.assertEqual(c.handoff_get(*DOWNLOAD_SCOPE, *args_for_download(data)), (receipt(data), data))
        req, _ = o.calls[-1]
        body = json.loads(req.data)
        self.assertEqual(body["agent"], "Gemini")
        self.assertEqual(body["consumer_step"], "02-voiceover")
        self.assertEqual(body["expected_revision"], 8)

    def test_bad_receipt_or_readback_no_retry(self):
        data = zipped()
        r = receipt(data)
        for responses in [
            (Response({"receipt": {**r, "size": r["size"] + 1}}),),
            (Response({"receipt": {k:v for k,v in r.items() if k not in ("claimed_at", "receipt_version")}}),),
            (Response({"receipt": {**r, "receipt_version": 2.0}}),),
            (Response({"receipt": {**r, "claimed_at": "2026-02-30T12:00:00Z"}}),),
            (Response({"receipt": {**r, "claimed_at": "2026-12-30T12:00:00"}}),),
            (Response({"receipt": r}), response(data, receipt={**r, "claimed_at": "2026-12-30T12:30:46.123456+00:00"})),
            (Response({"receipt": r, "provider_file_id": "must-not-pass"}),),
            (Response({"receipt": r}), response(data, bytes_base64=encoded(data[:-1]+b"x"))),
            (Response({"receipt": r}), response(data, receipt={**r, "creation_instance": "e"*32})),
        ]:
            with self.subTest(responses=responses):
                c, o = self.client(Response(FULL), *responses)
                with self.assertRaises(ProtocolError):
                    c.handoff_put(*SCOPE, data)
                self.assertEqual(len(o.calls), len(responses)+1)
        c, o = self.client(Response(FULL), Response({"receipt": r}), failure(503))
        with self.assertRaises(HTTPStatusError):
            c.handoff_put(*SCOPE, data)
        self.assertEqual(len(o.calls), 3)

    def test_fail_closed_before_network_invalid_scope_zip_or_access(self):
        data = zipped()
        c, o = self.client()
        for val in (b"not zip", b"", b"x"*(MAX_ARCHIVE+1),
                    zipped([("../unsafe", b"x")]), zipped([("folder/../../x", b"x")]),
                    zipped([("C:/unsafe", b"x")]), zipped([("folder\\unsafe", b"x")]),
                    zipped([("CON.txt", b"x")]), zipped([("script..md", b"x")]),
                    zipped([("auth.subhajitkey", b"x")]), zipped([("auth-token.json", b"x")]),
                    zipped([("secret.txt", b"x")]), zipped([("credential.txt", b"x")]),
                    zipped([("password.txt", b"x")]), zipped([("id.pem", b"x")]),
                    zipped([("id.key", b"x")]), zipped([("prod.env", b"x")]),
                    zipped([("ü.txt", b"x")]), zipped([("z"*81, b"x")]),
                    zipped([("a"*80 + "/" + "b"*80, b"x")]), zipped([("dir/", b"")]),
                    zipped([("empty.txt", b"")]),
                    zipped([("x", b"x"), ("X", b"y")]), zipped([("x", b"x"), ("x/y", b"y")]),
                    zipped([("dir/x", b"x"), ("dir", b"y")]), zipped([("huge", b"x"*(9*1024*1024))])):
            with self.subTest(length=len(val)):
                with self.assertRaises(ValueError):
                    c.handoff_put(*SCOPE, val)
        for pos, value in [(0,"other"), (1,"../escape"), (2,"d"*31), (3,"../step"), (4,"unknown"), (5,"z"*40), (6,True)]:
            scope = list(SCOPE); scope[pos] = value
            with self.assertRaises(ValueError):
                c.handoff_put(*scope, data)
        with self.assertRaises(ValueError):
            c.handoff_get(*DOWNLOAD_SCOPE, *args_for_download(data)[:-1], "../consumer")
        self.assertFalse(o.calls)
        c, o = self.client(Response(READ_ONLY))
        with self.assertRaises(AccessDeniedError):
            c.handoff_put(*SCOPE, data)
        self.assertEqual(len(o.calls), 1)

    def test_rejects_non_native_scope_prefixed_archive_and_impossible_size_locally(self):
        data = zipped()
        c, o = self.client()
        # Both inputs were previously accepted by the SDK despite the API
        # admitting native pipeline/stage names and ZIP local headers only.
        for scope in (("education", "run-1", *SCOPE[2:]),
                      (*SCOPE[:3], "generic-stage", *SCOPE[4:])):
            with self.assertRaises(ValueError):
                c.handoff_put(*scope, data)
        with self.assertRaises(ValueError):
            c.handoff_put(*SCOPE, b"#!/usr/bin/python\n" + data)
        r = receipt(data)
        for size in (1, 2, 3):
            with self.assertRaises(ValueError):
                c.handoff_get(*DOWNLOAD_SCOPE, r["sha256"], size, r["md5"], "02-voiceover")
        with self.assertRaises(ValueError):
            c.handoff_get(*DOWNLOAD_SCOPE, r["sha256"], r["size"], r["md5"], "generic-stage")
        self.assertFalse(o.calls)
        with patch("sys.stderr", new=io.StringIO()), self.assertRaises(SystemExit):
            cli._parser().parse_args(["handoff-put", "run-1", INSTANCE, "01-reference",
                                     "ChatGPT", HEAD, "7", "package.zip", "--pipeline", "education"])

    def test_symlink_rejected(self):
        link = zipfile.ZipInfo("link")
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        with self.assertRaises(ValueError):
            validate_archive(zipped([(link, b"../../private")]))

    def test_larger_than_generic_http_limits_scoped(self):
        data = zipped([("dynamic.bin", os.urandom(900_000))], compression=zipfile.ZIP_STORED)
        c, o = self.client(Response(FULL), Response({"receipt": receipt(data)}), response(data))
        self.assertEqual(c.handoff_put(*SCOPE, data), receipt(data))
        self.assertTrue(512*1024 < len(o.calls[-2][0].data) < MAX_HANDOFF_JSON)
        c, o = self.client()
        with self.assertRaises(ValueError):
            c._request("POST", "/api/run-lifecycle", 200, body={"x": "a"*200_000}, authenticated=True)
        self.assertFalse(o.calls)
        c, o = self.client(Response(None,raw=b"x"*(MAX_HANDOFF_JSON+1)))
        with self.assertRaises(ProtocolError):
            c._request("POST", "/api/run-handoff", 200, body={}, authenticated=True)


class HandoffCLITests(unittest.TestCase):
    def test_explicit_commands_save_only_verified_output(self):
        data = zipped()
        r = receipt(data)
        emit = MagicMock()
        client = MagicMock()
        client.handoff_put.return_value = r
        client.handoff_get.return_value = (r, data)
        with tempfile.TemporaryDirectory() as td, patch.object(handoff_cli.terminal_ui, "spinner", side_effect=lambda fn,*args,**kw: fn(*args)):
            archive = Path(td)/"package.zip"
            archive.write_bytes(data)
            put = cli._parser().parse_args(["handoff-put","Run-1",INSTANCE,"01-reference","ChatGPT",HEAD,"7",str(archive)])
            self.assertEqual(handoff_cli.execute(client, put.command, put, emit), 0)
            receipt_path = Path(str(archive)+".receipt.json")
            self.assertEqual(json.loads(receipt_path.read_bytes()), r)
            self.assertEqual(client.handoff_put.call_args.args, (*SCOPE, data))
            client.handoff_put.reset_mock()
            with self.assertRaises(ValueError):
                handoff_cli.execute(client, put.command, put, emit)
            client.handoff_put.assert_not_called()
            output = Path(td)/"received.zip"
            get = cli._parser().parse_args(["handoff-get","Run-1",INSTANCE,"01-reference","Gemini",HEAD,"8",
                                           r["sha256"],str(r["size"]),r["md5"],"02-voiceover",str(output)])
            self.assertEqual(handoff_cli.execute(client, get.command, get, emit), 0)
            self.assertEqual(output.read_bytes(), data)
            self.assertEqual(client.handoff_get.call_args.args, (*DOWNLOAD_SCOPE,*args_for_download(data)))
            self.assertEqual(emit.call_args.args, (r,))
            if os.name == "posix":
                self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o600)
            with self.assertRaises(ValueError):
                handoff_cli.execute(client, get.command, get, emit)
            self.assertEqual(output.read_bytes(), data)

    def test_failed_local_write_does_not_leave_partial_output_or_delete_existing(self):
        # A failure after bytes have reached the file must allow a safe retry.
        real_fdopen = os.fdopen

        class ShortWriter:
            def __init__(self, fd, mode):
                self.stream = real_fdopen(fd, mode)

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                self.stream.close()

            def write(self, data):
                self.stream.write(data[:2])
                raise OSError("simulated disk failure")

        with tempfile.TemporaryDirectory() as td:
            target = Path(td) / "handoff.zip"
            with patch.object(handoff_cli.os, "fdopen", side_effect=ShortWriter):
                with self.assertRaises(ValueError):
                    handoff_cli._safe_write(target, b"verified bytes")
            self.assertFalse(target.exists())
            handoff_cli._safe_write(target, b"verified bytes")
            with self.assertRaises(ValueError):
                handoff_cli._safe_write(target, b"unrelated")
            self.assertEqual(target.read_bytes(), b"verified bytes")

    @unittest.skipUnless(os.name == "posix", "POSIX symlink behavior")
    def test_archive_rejects_symlink_before_read(self):
        with tempfile.TemporaryDirectory() as td:
            source = Path(td) / "source.zip"
            source.write_bytes(zipped())
            link = Path(td) / "link.zip"
            link.symlink_to(source)
            self.assertEqual(handoff_cli._archive(source), source.read_bytes())
            with self.assertRaises(ValueError):
                handoff_cli._archive(link)

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "mkfifo"), "POSIX FIFO behavior")
    def test_replaced_archive_fifo_does_not_block_open(self):
        with tempfile.TemporaryDirectory() as td:
            source = Path(td) / "source.zip"
            source.write_bytes(zipped())
            reviewed = source.lstat()
            source.unlink()
            os.mkfifo(source)
            # Simulate replacement precisely after the initial lstat.
            with patch.object(Path, "lstat", return_value=reviewed), self.assertRaises(ValueError):
                handoff_cli._archive(source)

    def test_failed_readback_writes_no_receipt_or_zip(self):
        data = zipped()
        r = receipt(data)
        client = MagicMock()
        client.handoff_put.side_effect = ProtocolError("unconfirmed")
        client.handoff_get.side_effect = ProtocolError("unconfirmed")
        emit = MagicMock()
        with tempfile.TemporaryDirectory() as td, patch.object(handoff_cli.terminal_ui, "spinner", side_effect=lambda fn,*args,**kw: fn(*args)):
            archive = Path(td)/"package.zip"; archive.write_bytes(data)
            target = Path(td)/"receipt.json"
            opts = cli._parser().parse_args(["handoff-put","Run-1",INSTANCE,"01-reference","ChatGPT",HEAD,"7",
                                           str(archive),"--receipt",str(target)])
            with self.assertRaises(ProtocolError):
                handoff_cli.execute(client, opts.command, opts, emit)
            self.assertFalse(target.exists())
            opts = cli._parser().parse_args(["handoff-get","Run-1",INSTANCE,"01-reference","Gemini",HEAD,"8",
                                           r["sha256"],str(r["size"]),r["md5"],"02-voiceover",str(target)])
            with self.assertRaises(ProtocolError):
                handoff_cli.execute(client, opts.command, opts, emit)
            self.assertFalse(target.exists())
            emit.assert_not_called()

if __name__ == "__main__":
    unittest.main()
