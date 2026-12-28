"""Apple Keychain Services adapter for the CLI's one private session slot.

Native iOS interpreters can expose Security.framework even though the
desktop Python keyring backend needs macOS-only SecKeychain APIs. Use
documented SecItem APIs, scoped to the host app's authorized keychain group.
There is no keychain-file, shell-command, access-group or plaintext fallback.
"""

import ctypes as c
from contextlib import contextmanager, ExitStack

from .session_store import PORTAL_ORIGIN, _SERVICE

_MAX_BYTES = 512
_UTF8 = 0x08000100  # kCFStringEncodingUTF8
_SUCCESS, _DUPLICATE, _NOT_FOUND = 0, -25299, -25300
_SECURITY = "/System/Library/Frameworks/Security.framework/Security"
_FOUNDATION = "/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation"


class AppleKeychainError(Exception):
    def __init__(self):
        super().__init__("Apple Keychain session storage unavailable.")


class _Symbol(str):
    """A named framework CF constant, not a newly constructed CFString."""


_ACCESS = _Symbol("kSecAttrAccessibleWhenUnlockedThisDeviceOnly")
_PASSWORD = _Symbol("kSecClassGenericPassword")
_ONE = _Symbol("kSecMatchLimitOne")


class _SecurityAPI:
    def __init__(self, *, mobile):
        self._security = c.CDLL(_SECURITY)
        self._cf = c.CDLL(_FOUNDATION)
        p, n = c.c_void_p, c.c_long  # CFTypeRef / signed CFIndex
        bind = self._bind
        self._release = bind(self._cf, "CFRelease", None, p)
        self._string = bind(self._cf, "CFStringCreateWithCString", p, p, c.c_char_p, c.c_uint32)
        self._data = bind(self._cf, "CFDataCreate", p, p, p, n)
        self._make_dict = bind(self._cf, "CFDictionaryCreate", p, p, c.POINTER(p), c.POINTER(p), n, p, p)
        self._type = bind(self._cf, "CFGetTypeID", c.c_ulong, p)
        self._data_type = bind(self._cf, "CFDataGetTypeID", c.c_ulong)
        self._length = bind(self._cf, "CFDataGetLength", n, p)
        self._bytes = bind(self._cf, "CFDataGetBytePtr", p, p)
        self._copy = bind(self._security, "SecItemCopyMatching", c.c_int32, p, c.POINTER(p))
        self._add = bind(self._security, "SecItemAdd", c.c_int32, p, c.POINTER(p))
        self._update = bind(self._security, "SecItemUpdate", c.c_int32, p, p)
        self._delete = bind(self._security, "SecItemDelete", c.c_int32, p)
        names = ("kSecClass", "kSecClassGenericPassword", "kSecAttrService", "kSecAttrAccount",
                 "kSecAttrAccessible", "kSecAttrAccessibleWhenUnlockedThisDeviceOnly",
                 "kSecAttrSynchronizable", "kSecValueData", "kSecMatchLimit", "kSecMatchLimitOne", "kSecReturnData")
        if not mobile:
            # macOS explicitly selects the same data-protection keychain as
            # iOS, not the legacy file-based store. iOS needs no selector.
            names += ("kSecUseDataProtectionKeychain",)
        self._symbols = {name: self._pointer(self._security, name) for name in names}
        self._booleans = {True: self._pointer(self._cf, "kCFBooleanTrue"),
                          False: self._pointer(self._cf, "kCFBooleanFalse")}
        # These symbols are the actual callback structures, not pointer globals.
        self._key_callbacks = c.addressof(c.c_byte.in_dll(self._cf, "kCFTypeDictionaryKeyCallBacks"))
        self._value_callbacks = c.addressof(c.c_byte.in_dll(self._cf, "kCFTypeDictionaryValueCallBacks"))

    @staticmethod
    def _bind(lib, name, result, *args):
        fn = getattr(lib, name)
        fn.argtypes = list(args)
        fn.restype = result
        return fn

    @staticmethod
    def _pointer(lib, name):
        value = c.c_void_p.in_dll(lib, name).value
        if not value:
            raise AppleKeychainError()
        return value

    @contextmanager
    def _dictionary(self, fields):
        with ExitStack() as owned:
            def retain_created(value):
                if not value:
                    raise AppleKeychainError()
                owned.callback(self._release, value)
                return value

            keys, values = [], []
            for name, value in fields.items():
                keys.append(self._symbols[name])
                if isinstance(value, _Symbol):
                    pointer = self._symbols[value]
                elif type(value) is bool:
                    pointer = self._booleans[value]
                elif isinstance(value, str):
                    pointer = retain_created(self._string(None, value.encode("utf-8"), _UTF8))
                elif isinstance(value, bytes) and 0 < len(value) <= _MAX_BYTES:
                    # CFData copies input. Clear the transient C buffer even
                    # if the framework rejects the request. No disk writes.
                    buffer = c.create_string_buffer(value, len(value))
                    try:
                        pointer = retain_created(self._data(None, buffer, len(value)))
                    finally:
                        c.memset(buffer, 0, len(value))
                else:
                    raise AppleKeychainError()
                values.append(pointer)
            refs = c.c_void_p * len(keys)
            yield retain_created(self._make_dict(None, refs(*keys), refs(*values), len(keys),
                                                  self._key_callbacks, self._value_callbacks))

    def copy(self, fields):
        result = c.c_void_p()
        try:
            with self._dictionary(fields) as query:
                status = self._copy(query, c.byref(result))
            if status != _SUCCESS:
                return status, None
            if not result.value or self._type(result) != self._data_type():
                raise AppleKeychainError()
            length = self._length(result)
            if not 0 <= length <= _MAX_BYTES:
                raise AppleKeychainError()
            if not length:
                return status, b""
            pointer = self._bytes(result)
            if not pointer:
                raise AppleKeychainError()
            return status, c.string_at(pointer, length)
        finally:
            if result.value:
                self._release(result)

    def add(self, fields):
        with self._dictionary(fields) as query:
            return self._add(query, None)

    def update(self, selector, fields):
        with self._dictionary(selector) as query, self._dictionary(fields) as changes:
            return self._update(query, changes)

    def delete(self, selector):
        with self._dictionary(selector) as query:
            return self._delete(query)


class AppleKeychain:
    """Only the CLI's fixed generic-password record in this app/device."""

    def __init__(self, *, mobile, _api=None):
        self._api = _SecurityAPI(mobile=mobile) if _api is None else _api
        self._mobile = mobile

    def _selector(self, service, account):
        if (service, account) != (_SERVICE, PORTAL_ORIGIN):
            raise AppleKeychainError()
        result = {"kSecClass": _PASSWORD, "kSecAttrService": _SERVICE,
                  "kSecAttrAccount": PORTAL_ORIGIN, "kSecAttrSynchronizable": False}
        if not self._mobile:
            result["kSecUseDataProtectionKeychain"] = True
        return result

    def get_password(self, service, account):
        query = self._selector(service, account)
        # Do not return a migrated, syncable, differently protected or
        # arbitrary app-group item. The OS enforces access and lock state.
        status, raw = self._api.copy({**query, "kSecAttrAccessible": _ACCESS,
                                       "kSecMatchLimit": _ONE, "kSecReturnData": True})
        if status == _NOT_FOUND:
            return None
        if status != _SUCCESS or not isinstance(raw, bytes) or len(raw) > _MAX_BYTES:
            raise AppleKeychainError()
        try:
            return raw.decode("utf-8", errors="strict")
        except UnicodeError:
            raise AppleKeychainError() from None

    def set_password(self, service, account, value):
        selector = self._selector(service, account)
        if not isinstance(value, str) or not 0 < len(value) <= _MAX_BYTES:
            raise AppleKeychainError()
        raw = value.encode("utf-8")
        if len(raw) > _MAX_BYTES:
            raise AppleKeychainError()
        changes = {"kSecAttrAccessible": _ACCESS, "kSecValueData": raw}
        status = self._api.add({**selector, **changes})
        if status == _DUPLICATE:
            status = self._api.update(selector, changes)
            if status == _NOT_FOUND:
                # One bounded retry if another process deleted the existing
                # item during the update. Never delete to make room.
                status = self._api.add({**selector, **changes})
        if status != _SUCCESS:
            raise AppleKeychainError()

    def delete_password(self, service, account):
        status = self._api.delete(self._selector(service, account))
        if status not in (_SUCCESS, _NOT_FOUND):
            raise AppleKeychainError()
