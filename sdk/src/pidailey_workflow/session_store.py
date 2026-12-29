"""Private CLI session credentials in an OS-protected credential store.

Only the default Workflow origin may be remembered. Do not use keyring's
configured/default selection: third-party, plaintext and chained backends
are not a safe fallback for an authenticated session. No files, environment
variables, email addresses, verification codes or cached access roles are written here.
"""

import json
import os
import platform
import plistlib
import re
import sys
import sysconfig
import time
from dataclasses import dataclass, field

PORTAL_ORIGIN = "https://workflow.pidailey.workers.dev"
SESSION_TTL = 7 * 86400  # portal/worker/auth.js; bounded further by the received cookie
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
_SERVICE = "pidailey-workflow-cli"


@dataclass(frozen=True)
class SessionRecord:
    origin: str
    token: str = field(repr=False)
    expires_at: int

    def valid(self):
        now = time.time()
        return (self.origin == PORTAL_ORIGIN and isinstance(self.token, str)
                and TOKEN.fullmatch(self.token) is not None and type(self.expires_at) is int
                and now < self.expires_at <= now + SESSION_TTL)


class SessionStoreError(Exception):
    def __init__(self):
        super().__init__("Secure session storage is unavailable.")


def _apple_mobile():
    if sys.platform == "ios" or hasattr(sys, "getiosversion"):
        return True
    if sys.platform != "darwin":
        return False
    # Older iOS interpreters report Darwin. Actual device identifiers or
    # the Apple system product name distinguish them from desktop macOS.
    if (platform.system() in ("iOS", "iPadOS")
            or platform.machine().startswith(("iPhone", "iPad", "iPod"))):
        return True
    # Embedded interpreters can report Darwin/arm64 even though their
    # compiled target and native app bundle are iOS (e.g. a-Shell).
    for lookup in (sysconfig.get_platform, lambda: sysconfig.get_config_var("HOST_GNU_TYPE"),
                   lambda: sysconfig.get_config_var("MULTIARCH"), lambda: sysconfig.get_config_var("MACHDEP")):
        try:
            value = lookup()
        except Exception:
            continue  # embedded Python may omit build-time sysconfig data
        if isinstance(value, str):
            value = value.lower()
            if ("apple-ios" in value or value in ("ios", "iphoneos", "iphonesimulator")
                    or value.startswith(("ios-", "iphoneos-", "iphonesimulator-"))):
                return True
    for path in (sys.executable, sys.prefix):
        if isinstance(path, str) and os.path.isabs(path):
            path = os.path.normpath(path)
            if path.startswith(("/private/var/mobile/Containers/", "/var/mobile/Containers/",
                                "/private/var/containers/Bundle/Application/", "/var/containers/Bundle/Application/")):
                return True
    try:
        with open("/System/Library/CoreServices/SystemVersion.plist", "rb") as fp:
            raw = fp.read(16385)
        if len(raw) <= 16384:
            info = plistlib.loads(raw)
            return isinstance(info, dict) and info.get("ProductName") in ("iPhone OS", "iOS", "iPadOS")
    except Exception:
        # The system plist can be inaccessible in an app sandbox.
        pass
    return False


def _legacy_incompatible(exc):
    # Only API incompatibility, never lock/permission/auth failures. Native
    # macOS keyring wraps Security.framework statuses in a chained api.Error.
    for _ in range(4):
        if exc is None:
            break
        if isinstance(exc, (AttributeError, NotImplementedError)):
            return True
        if (type(exc).__module__ == "keyring.backends.macOS.api" and exc.args
                and type(exc.args[0]) is int and exc.args[0] in (-4, -50)):
            # errSecUnimplemented / errSecParam, not a locked or denied item.
            return True
        exc = exc.__cause__
    return False


class _DarwinKeychain:
    """Preserve old Mac items; switch only before a first unsupported read."""
    def __init__(self, backend):
        self._backend = backend
        self._read_ok = False

    def get_password(self, service, account):
        try:
            value = self._backend.get_password(service, account)
        except Exception as exc:
            if self._read_ok or not _legacy_incompatible(exc):
                raise
            from .apple_keychain import AppleKeychain
            self._backend = AppleKeychain(mobile=_apple_mobile())
            value = self._backend.get_password(service, account)
        self._read_ok = True
        return value

    def set_password(self, service, account, password):
        self._backend.set_password(service, account, password)

    def delete_password(self, service, account):
        self._backend.delete_password(service, account)


def _native_backend():
    if sys.platform in ("ios", "darwin"):
        from .apple_keychain import AppleKeychain
        if _apple_mobile():
            return AppleKeychain(mobile=True)
        # Preserve existing desktop Keychain sessions. The data-protection
        # API is a native alternative only when the legacy backend cannot
        # be initialized; never fall back on an operation/permission failure.
        try:
            from keyring.backends.macOS import Keyring
            backend = Keyring()
            if backend.priority > 0:
                return _DarwinKeychain(backend)
        except Exception:
            pass
        return AppleKeychain(mobile=False)
    elif sys.platform == "win32":
        from keyring.backends.Windows import WinVaultKeyring as Keyring
    elif sys.platform.startswith("linux"):
        from keyring.backends.SecretService import Keyring
    else:
        return None
    backend = Keyring()
    return backend if backend.priority > 0 else None


def open_session_store(origin=PORTAL_ORIGIN):
    if origin != PORTAL_ORIGIN:
        return None
    try:
        backend = _native_backend()
    except Exception:
        # Missing/locked/unavailable native keychain is not permission to fall
        # back to files or to an untrusted backend. No raw backend error logs.
        return None
    return SessionStore(backend) if backend is not None else None


class SessionStore:
    def __init__(self, backend):
        self._backend = backend

    def _read(self):
        try:
            return self._backend.get_password(_SERVICE, PORTAL_ORIGIN)
        except Exception:
            raise SessionStoreError() from None

    def _delete(self):
        try:
            self._backend.delete_password(_SERVICE, PORTAL_ORIGIN)
        except Exception:
            # A second process may already have removed it. Do not pretend a
            # locked store or a still-present value was successfully cleared.
            if self._read() is not None:
                raise SessionStoreError() from None

    def load(self):
        raw = self._read()
        if raw is None:
            return None
        try:
            if not isinstance(raw, str) or len(raw) > 512:
                raise ValueError
            value = json.loads(raw)
            if type(value) is not dict or set(value) != {"version", "origin", "token", "expires_at"} or type(value["version"]) is not int or value["version"] != 1:
                raise ValueError
            record = SessionRecord(value["origin"], value["token"], value["expires_at"])
            if not record.valid():
                raise ValueError
            return record
        except (TypeError, ValueError, RecursionError):
            # Malformed or locally expired records aren't presented to the
            # portal. Clear only what was read, not a newly replaced record.
            if self._read() == raw:
                self._delete()
            return None

    def save(self, record):
        if not isinstance(record, SessionRecord) or not record.valid():
            raise SessionStoreError()
        raw = json.dumps({"version": 1, "origin": record.origin, "token": record.token,
                          "expires_at": record.expires_at}, separators=(",", ":"))
        try:
            self._backend.set_password(_SERVICE, PORTAL_ORIGIN, raw)
        except Exception:
            raise SessionStoreError() from None

    def clear(self, record):
        # Don't delete another process's newly saved, different session.
        # The server still authoritatively revokes the token being signed out.
        if self.load() == record and record is not None:
            self._delete()
