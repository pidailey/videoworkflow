"""Optional desktop BYOK text request. Never part of default workflows.

Only an explicitly confirmed request by a currently authorized Admin/Owner
may use a key supplied by the operator's own process secret environment.
There are no tools, agent actions, provider fallbacks, retries or key storage.
"""

import http.client
import json
import os
import re
import ssl
import time
from types import MappingProxyType

from . import platform_access
from .errors import AccessDeniedError, ProtocolError, TransportError
from .local_models import _strict_json

BYOK_MODELS = MappingProxyType({"openai": ("gpt-6-luna",), "anthropic": ("claude-haiku-5-5",), "google": ("gemini-4-hydrogen",)})
KEY_ENV = MappingProxyType({p: "PIDAILEY_BYOK_" + p.upper() + "_KEY" for p in BYOK_MODELS})
_HOST = MappingProxyType({"openai": "api.openai.com", "anthropic": "api.anthropic.com", "google": "generativelanguage.googleapis.com"})
MAX_PROMPT_BYTES, MAX_OUTPUT_TOKENS, MAX_RESPONSE_BYTES, TIMEOUT = 4096, 1024, 262144, 90
_KEY = re.compile(r"[A-Za-z0-9._~-]{16,512}")


def _authorized(client):
    # Never infer this capability from legacy Full access or an old session.
    workspace = client.workspace()
    platform_access.require(workspace, "manage_technical")
    if workspace.get("platform_role") not in ("admin", "owner") or not isinstance(workspace.get("email"), str) or not workspace["email"]:
        raise AccessDeniedError(workspace.get("status"), workspace.get("access"), capability="manage_technical")
    return workspace["email"], workspace["platform_role"]


def _valid_model(provider, model):
    return isinstance(provider, str) and provider in BYOK_MODELS and isinstance(model, str) and model in BYOK_MODELS[provider]


def _credentials(provider):
    # Do not auto-read conventional API key variables, config files or SDK
    # sessions; only the intentionally supplied operator secret reference.
    value = os.environ.get(KEY_ENV[provider])
    if not isinstance(value, str) or not _KEY.fullmatch(value):
        raise ValueError("Supply the selected provider key through the private process secret environment.")
    return value


def _contract(provider, model, prompt, key):
    headers = {"Accept": "application/json", "Content-Type": "application/json", "Connection": "close"}
    messages = [{"role": "user", "content": prompt}]
    if provider == "openai":
        headers["Authorization"] = "Bearer " + key
        return "/v1/chat/completions", {"model": model, "messages": messages, "max_completion_tokens": MAX_OUTPUT_TOKENS,
            "n": 1, "stream": False, "store": False, "service_tier": "default", "reasoning_effort": "none"}, headers
    if provider == "anthropic":
        headers.update({"x-api-key": key, "anthropic-version": "2023-06-01"})
        return "/v1/messages", {"model": model, "messages": messages, "max_tokens": MAX_OUTPUT_TOKENS,
            "stream": False, "service_tier": "standard_only", "output_config": {"effort": "low"}}, headers
    headers["x-goog-api-key"] = key
    return "/v1beta/models/" + model + ":generateContent", {"contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"candidateCount": 1, "maxOutputTokens": MAX_OUTPUT_TOKENS,
                             "thinkingConfig": {"thinkingLevel": "LOW", "includeThoughts": False}}}, headers


def _request(provider, model, prompt, key):
    if not _valid_model(provider, model):
        raise ValueError("Choose a supported exact provider and model.")
    path, payload, headers = _contract(provider, model, prompt, key)
    # Official TLS host only, certificate validation required; no URL options,
    # proxies, redirects, remote key sharing, cookies or alternate transports.
    connection = http.client.HTTPSConnection(_HOST[provider], 443, context=ssl.create_default_context(), timeout=TIMEOUT)
    started = time.monotonic()
    try:
        raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        connection.request("POST", path, body=raw, headers=headers)
        response = connection.getresponse()
        if response.status != 200:
            # Error responses can contain private input, account data or a
            # reflected key. Report no raw body, headers or exception detail.
            raise TransportError("Provider request not completed; charges may apply. Do not retry automatically.")
        if response.getheader("Content-Type", "").split(";")[0].strip().lower() != "application/json" or response.getheader("Content-Encoding", "identity") != "identity":
            raise ProtocolError("Provider response not verified; charges may apply.")
        declared = response.getheader("Content-Length")
        if declared is not None and (len(declared)>9 or not declared.isdecimal() or int(declared)>MAX_RESPONSE_BYTES):
            raise ProtocolError("Provider response exceeds the allowed size; charges may apply.")
        chunks, size = [], 0
        while True:
            remaining = TIMEOUT-(time.monotonic()-started)
            if remaining <= 0:
                raise TimeoutError()
            if connection.sock is not None:
                connection.sock.settimeout(remaining)
            chunk = response.read1(min(8192, MAX_RESPONSE_BYTES+1-size))
            if not chunk:
                break
            size += len(chunk)
            if size > MAX_RESPONSE_BYTES:
                raise ProtocolError("Provider response exceeds the allowed size; charges may apply.")
            chunks.append(chunk)
        if declared is not None and size != int(declared):
            raise ProtocolError("Provider response incomplete; charges may apply.")
        value = _strict_json(b"".join(chunks))
        if not isinstance(value, dict) or "error" in value:
            raise ProtocolError("Provider response not verified; charges may apply.")
        return value
    except (OSError, http.client.HTTPException, TimeoutError):
        raise TransportError("Provider outcome unverified; charges may apply. Do not retry automatically.") from None
    except (ValueError, UnicodeError, RecursionError):
        raise ProtocolError("Provider response not verified; charges may apply.") from None
    finally:
        connection.close()


def _usage(a, b):
    return {"input_tokens": a, "output_tokens": b} if type(a) is int and type(b) is int and 0 <= a <= 10_000_000 and 0 <= b <= MAX_OUTPUT_TOKENS else None


def _parse(provider, model, result, key):
    # A successful HTTP status alone does not establish exact model, complete
    # text, safety, cost, or tool absence. Never execute returned content.
    failure = "Provider result refused, incomplete or unverified; charges may apply. Do not retry automatically."
    try:
        if provider == "openai":
            choices = result.get("choices")
            if result.get("model") != model or result.get("service_tier") not in (None, "default") or not isinstance(choices,list) or len(choices)!=1 or choices[0].get("finish_reason")!="stop":
                raise ValueError()
            msg=choices[0]["message"]
            if msg.get("role")!="assistant" or msg.get("refusal") or msg.get("tool_calls") or msg.get("function_call") or msg.get("audio"):
                raise ValueError()
            text=msg["content"]
            metrics=result.get("usage") or {}
            usage=_usage(metrics.get("prompt_tokens"),metrics.get("completion_tokens"))
            if type(metrics.get("completion_tokens")) is int and metrics["completion_tokens"]>MAX_OUTPUT_TOKENS:
                raise ValueError()
        elif provider == "anthropic":
            if result.get("model") != model or result.get("type")!="message" or result.get("role")!="assistant" or result.get("stop_reason")!="end_turn":
                raise ValueError()
            blocks=result["content"]
            if not isinstance(blocks,list) or not 1<=len(blocks)<=32 or any(not isinstance(x,dict) for x in blocks):
                raise ValueError()
            # Ignore only known thinking metadata. Do not display reasoning or
            # accept server tools, citations, function calls, or other blocks.
            meaningful=[]
            for b in blocks:
                if b.get("type")=="text" and not b.get("citations") and isinstance(b.get("text"),str):
                    meaningful.append(b["text"])
                elif b.get("type") not in ("thinking","redacted_thinking"):
                    raise ValueError()
            text="\n".join(meaningful)
            metrics=result.get("usage") or {}
            if metrics.get("service_tier") not in (None,"standard") or metrics.get("speed") not in (None,"standard"):
                raise ValueError()
            tools=metrics.get("server_tool_use") or {}
            if not isinstance(tools,dict) or any(type(v) is not int or v!=0 for v in tools.values()):
                raise ValueError()
            if type(metrics.get("output_tokens")) is int and metrics["output_tokens"]>MAX_OUTPUT_TOKENS:
                raise ValueError()
            usage=_usage(metrics.get("input_tokens"),metrics.get("output_tokens"))
        else:
            if result.get("modelVersion") != model or (result.get("promptFeedback") or {}).get("blockReason"):
                raise ValueError()
            candidates=result["candidates"]
            if not isinstance(candidates,list) or len(candidates)!=1 or candidates[0].get("finishReason")!="STOP":
                raise ValueError()
            candidate=candidates[0];content=candidate["content"]
            if content.get("role")!="model" or candidate.get("groundingMetadata") or candidate.get("citationMetadata"):
                raise ValueError()
            parts=content["parts"]
            if not isinstance(parts,list) or not 1<=len(parts)<=32 or any(not isinstance(p,dict) or set(p)-{"text","thought","thoughtSignature"} or not isinstance(p.get("text"),str) or p.get("thought") not in (None,False,True) for p in parts):
                raise ValueError()
            text="\n".join(p["text"] for p in parts if p.get("thought") is not True)
            metrics=result.get("usageMetadata") or {};a=metrics.get("promptTokenCount");total=metrics.get("totalTokenCount")
            if metrics.get("serviceTier") not in (None,"unspecified","standard") or metrics.get("toolUsePromptTokenCount",0)!=0:
                raise ValueError()
            b=total-a if type(a) is int and type(total) is int and total>=a else None
            if type(b) is int and b>MAX_OUTPUT_TOKENS:
                raise ValueError()
            usage=_usage(a,b)
        if not isinstance(text,str) or not text.strip() or len(text.encode("utf-8"))>65536 or key in text:
            raise ValueError()
        return text,usage
    except (AttributeError,KeyError,TypeError,ValueError,UnicodeError,RecursionError):
        raise ProtocolError(failure) from None


def byok_generate(client, provider, model, prompt, *, confirmed=False):
    if not _valid_model(provider,model):
        raise ValueError("Choose an exact model from a supported BYOK provider.")
    if confirmed is not True:
        raise ValueError("Explicit consent to send this prompt and possible provider charges is required.")
    if not isinstance(prompt,str) or not prompt.strip() or len(prompt.encode("utf-8"))>MAX_PROMPT_BYTES:
        raise ValueError("Enter a nonempty text prompt within 4096 UTF-8 bytes.")
    identity=_authorized(client)
    key=_credentials(provider)
    if key in prompt:
        raise ValueError("The prompt includes provider authentication material; remove it before sending.")
    if _authorized(client)!=identity:
        raise AccessDeniedError(None,None,capability="manage_technical")
    text,usage=_parse(provider,model,_request(provider,model,prompt,key),key)
    if _authorized(client)!=identity:
        raise AccessDeniedError(None,None,capability="manage_technical")
    return {"status":"byok_text_generated","provider":provider,"model":model,"text":text,"usage":usage,
            "provider_billing_possible":True,"human_review_required":True}
