"""Private CLI session credentials in an OS-protected credential store.

Only the default Workflow origin may be remembered. Do not use keyring's
configured/default selection: third-party, plaintext and chained backends
are not a safe fallback for an authenticated session. No files, environment
variables, passwords, OTPs or cached access roles are written here.
"""

import json
import re
import sys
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


def _native_backend():
    if sys.platform == "darwin":
        from keyring.backends.macOS import Keyring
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
