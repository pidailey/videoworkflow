"""Explicit owner-only local Ollama text assistance; no workflow authority.

There is no automatic download, remote provider, tool execution, inference
retry, or publishing. The reviewed runtime must be running on this machine.
"""

import http.client
import json
import re
import time

from . import platform_access
from .errors import AccessDeniedError, ProtocolError, TransportError

LOCAL_MODELS = ("qwen3.5:9b", "gpt-oss:20b", "qwen3.6:35b-a3b", "qwen4:35b-a3b")
HOST, PORT = "127.0.0.1", 11434
METADATA_TIMEOUT, GENERATION_TIMEOUT = 8, 120
MAX_RESPONSE, MAX_PROMPT = 262144, 4096
MAX_OUTPUT, CONTEXT = 1024, 8192
_DIGEST = re.compile(r"(?:sha256:)?([a-f0-9]{64})")
_ENDPOINTS = {("GET", "/api/status"), ("GET", "/api/tags"), ("POST", "/api/show"), ("POST", "/api/chat")}


def _owner(client):
    # A fresh Portal response; old Full or local cached state grants nothing.
    workspace = client.workspace()
    platform_access.require(workspace, "manage_admins")
    if workspace.get("platform_role") != "owner" or not isinstance(workspace.get("email"), str) or not workspace["email"]:
        raise AccessDeniedError(workspace.get("status"), workspace.get("access"), owner=True)
    return workspace["email"]


def _digest(value):
    result = _DIGEST.fullmatch(value) if isinstance(value, str) else None
    if not result:
        raise ValueError("A full reviewed local model SHA-256 digest is required.")
    return result.group(1)


def _check_model(model, digest):
    if model not in LOCAL_MODELS:
        raise ValueError("Choose an exact model from the supported local catalog.")
    return _digest(digest)


def _strict_json(raw):
    def pairs(items):
        result = {}
        for k, v in items:
            if k in result:
                raise ValueError("Duplicate JSON field")
            result[k] = v
        return result
    return json.loads(raw, object_pairs_hook=pairs,
                      parse_constant=lambda _: (_ for _ in ()).throw(ValueError("Invalid number")))


def _request(method, path, payload=None, *, timeout=METADATA_TIMEOUT):
    if (method, path) not in _ENDPOINTS:
        raise ValueError("Unsupported local endpoint.")
    # Literal loopback HTTP only; no proxies, redirects, auth cookies, provider
    # credentials, external URLs or response body logging. No automatic retries.
    connection = http.client.HTTPConnection(HOST, PORT, timeout=timeout)
    started = time.monotonic()
    try:
        data = None if payload is None else json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        connection.request(method, path, body=data, headers={"Accept": "application/json", "Content-Type": "application/json", "Connection": "close"})
        response = connection.getresponse()
        if response.status != 200:
            raise TransportError("Local model request refused or unavailable; no automatic retry.")
        if response.getheader("Content-Type", "").split(";")[0].strip().lower() != "application/json" or response.getheader("Content-Encoding", "identity") != "identity":
            raise ProtocolError("Unexpected local runtime response format.")
        declared = response.getheader("Content-Length")
        if declared is not None and (not declared.isdecimal() or len(declared) > 9 or int(declared) > MAX_RESPONSE):
            raise ProtocolError("Local runtime response exceeds the allowed size.")
        chunks, size = [], 0
        while True:
            remaining = timeout - (time.monotonic() - started)
            if remaining <= 0:
                raise TimeoutError()
            if connection.sock is not None:
                connection.sock.settimeout(remaining)
            chunk = response.read1(min(8192, MAX_RESPONSE + 1 - size))
            if not chunk:
                break
            size += len(chunk)
            if size > MAX_RESPONSE:
                raise ProtocolError("Local runtime response exceeds the allowed size.")
            chunks.append(chunk)
        if declared is not None and size != int(declared):
            raise ProtocolError("Incomplete local runtime response.")
        result = _strict_json(b"".join(chunks))
        if not isinstance(result, dict) or "error" in result:
            raise ProtocolError("Invalid local runtime response.")
        return result
    except (OSError, http.client.HTTPException, TimeoutError):
        raise TransportError("Local runtime unavailable or result unverified; no automatic retry.") from None
    except (ValueError, UnicodeError, RecursionError):
        raise ProtocolError("Invalid local runtime JSON response.") from None
    finally:
        connection.close()


def _cloud_disabled():
    # Verified against Ollama upstream CloudStatusExperimental (/api/status),
    # not a client-side environment flag or a model tag alone. Old servers
    # without this positive observation fail closed before prompt submission.
    cloud = _request("GET", "/api/status").get("cloud")
    if not isinstance(cloud, dict) or cloud.get("disabled") is not True or cloud.get("source") not in ("env", "config", "both"):
        raise ProtocolError("This Ollama server has not verified cloud features disabled.")


def _remote(value):
    return any(k in value and value[k] not in (None, "") for k in ("remote_host", "remote_model"))


def _installed(model, digest):
    models = _request("GET", "/api/tags").get("models")
    if not isinstance(models, list) or len(models) > 512 or any(not isinstance(m, dict) for m in models):
        raise ProtocolError("Invalid installed model inventory.")
    matched = [m for m in models if m.get("model") == model or m.get("name") == model]
    if len(matched) != 1:
        raise ProtocolError("Exact local model is not installed; no automatic download.")
    item = matched[0]
    size = item.get("size")
    try:
        valid_digest = _digest(item.get("digest")) == digest
    except ValueError:
        valid_digest = False
    if (item.get("name") not in (None, model) or item.get("model") not in (None, model) or not valid_digest or _remote(item)
            or type(size) is not int or not 100_000_000 <= size <= 1_000_000_000_000):
        raise ProtocolError("The installed model identity or local weights could not be verified.")
    # Reject remote aliases even when the display name resembles a local model.
    details = _request("POST", "/api/show", {"model": model})
    if _remote(details) or not isinstance(details.get("capabilities"), list) or "completion" not in details["capabilities"]:
        raise ProtocolError("Local text generation capability could not be verified.")
    return size


def _preflight(model, digest):
    _cloud_disabled()
    size = _installed(model, digest)
    return {"status": "local_metadata_verified", "provider": "ollama", "model": model, "digest": digest,
            "installed_bytes": size, "cloud_disabled": True, "inference_performed": False, "usage": None}


def local_model_status(client, model, expected_digest):
    digest = _check_model(model, expected_digest)
    identity = _owner(client)
    result = _preflight(model, digest)
    if _owner(client) != identity:
        raise AccessDeniedError(None, None, owner=True)
    return result


def local_model_generate(client, model, expected_digest, prompt, *, confirmed=False):
    digest = _check_model(model, expected_digest)
    if confirmed is not True:
        raise ValueError("Explicit owner confirmation is required for this prompt.")
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt.encode("utf-8")) > MAX_PROMPT:
        raise ValueError("Enter a nonempty text prompt within 4096 UTF-8 bytes.")
    identity = _owner(client)
    verified = _preflight(model, digest)
    if _owner(client) != identity:
        raise AccessDeniedError(None, None, owner=True)
    _cloud_disabled()  # immediately before the one local dispatch
    response = _request("POST", "/api/chat", {"model": model, "stream": False,
                        "messages": [{"role": "user", "content": prompt}],
                        "options": {"num_ctx": CONTEXT, "num_predict": MAX_OUTPUT}}, timeout=GENERATION_TIMEOUT)
    message = response.get("message")
    if (response.get("model") != model or _remote(response) or response.get("done") is not True
            or response.get("done_reason") != "stop" or not isinstance(message, dict) or message.get("role") != "assistant"
            or message.get("tool_calls") or message.get("function_call") or not isinstance(message.get("content"), str)
            or not message["content"].strip() or len(message["content"].encode("utf-8")) > 65536):
        raise ProtocolError("Local output incomplete or unverified; no automatic retry.")
    # Verify exact installed identity and cloud status again after the call,
    # rather than displaying a result after a model/authority change. The
    # owner must separately review the returned text; nothing is executed.
    _preflight(model, digest)
    if _owner(client) != identity:
        raise AccessDeniedError(None, None, owner=True)
    metrics = (response.get("prompt_eval_count"), response.get("eval_count"))
    usage = {"input_tokens": metrics[0], "output_tokens": metrics[1]} if all(type(x) is int and 0 <= x <= 10_000_000 for x in metrics) else None
    return {**verified, "status": "local_text_generated", "inference_performed": True,
            "text": message["content"], "usage": usage, "human_review_required": True}
