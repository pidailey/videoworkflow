"""Offline native adapter tests. No real credentials or device Keychain calls."""

import ctypes as c
import json
import time
import unittest
from contextlib import contextmanager
from unittest.mock import Mock, patch

from pidailey_workflow import session_store as storage
from pidailey_workflow.apple_keychain import (
    AppleKeychain, AppleKeychainError, _SecurityAPI, _SUCCESS, _DUPLICATE, _NOT_FOUND,
    _ACCESS, _PASSWORD, _ONE,
)
from pidailey_workflow.session_store import (
    PORTAL_ORIGIN, _SERVICE, SessionRecord, SessionStore, SessionStoreError,
)

_SCOPE = (_SERVICE, PORTAL_ORIGIN)
_SESSION = "z" * 43
_NEW = "y" * 43
_LOCKED = -25308
_DENIED = -25293
_MISSING_ENTITLEMENT = -34018


class SecurityFixture:
    """Mock only the native API boundary; retain exact emitted query fields."""
    def __init__(self):
        self.item = None
        self.calls = []
        self.fault = None
        self.race = False

    def copy(self, fields):
        self.calls.append(("copy", fields))
        if self.fault is not None:
            return self.fault, None
        if self.item is None:
            return _NOT_FOUND, None
        if self.item["kSecAttrAccessible"] != fields["kSecAttrAccessible"]:
            return _NOT_FOUND, None
        return _SUCCESS, self.item["kSecValueData"]

    def add(self, fields):
        self.calls.append(("add", fields))
        if self.fault is not None:
            return self.fault
        if self.item is not None:
            return _DUPLICATE
        self.item = fields
        return _SUCCESS

    def update(self, selector, fields):
        self.calls.append(("update", selector, fields))
        if self.fault is not None:
            return self.fault
        if self.race:
            self.race = False
            self.item = None
            return _NOT_FOUND
        self.item.update(fields)
        return _SUCCESS

    def delete(self, selector):
        self.calls.append(("delete", selector))
        if self.fault is not None:
            return self.fault
        self.item = None
        return _SUCCESS


class AppleNativeStore(unittest.TestCase):
    def setUp(self):
        self.native = SecurityFixture()
        self.backend = AppleKeychain(mobile=True, _api=self.native)
        self.store = SessionStore(self.backend)
        self.record = SessionRecord(PORTAL_ORIGIN, _SESSION, int(time.time()) + 300)

    def test_native_round_trip_update_reopen_and_clear(self):
        self.assertIsNone(self.store.load())
        self.store.save(self.record)
        # A fresh backend instance (later CLI launch) sees the same OS slot.
        second = SessionStore(AppleKeychain(mobile=True, _api=self.native))
        self.assertEqual(second.load(), self.record)
        replacement = SessionRecord(PORTAL_ORIGIN, _NEW, self.record.expires_at)
        second.save(replacement)
        self.assertEqual(self.store.load(), replacement)
        self.store.clear(self.record)  # don't remove another session
        self.assertEqual(second.load(), replacement)
        second.clear(replacement)
        self.assertIsNone(self.store.load())
        self.assertTrue(any(call[0] == "update" for call in self.native.calls))

    def test_real_keychain_request_shape_is_device_only_app_scoped_and_non_sync(self):
        self.store.save(self.record)
        self.store.load()
        self.store.clear(self.record)
        for op, selector, *changes in self.native.calls:
            self.assertEqual(selector["kSecClass"], _PASSWORD)
            self.assertEqual(selector["kSecAttrService"], _SERVICE)
            self.assertEqual(selector["kSecAttrAccount"], PORTAL_ORIGIN)
            self.assertIs(selector["kSecAttrSynchronizable"], False)
            self.assertNotIn("kSecAttrAccessGroup", selector)
            self.assertNotIn("kSecUseDataProtectionKeychain", selector)  # iOS intrinsic
            if op in ("copy", "add"):
                self.assertEqual(selector["kSecAttrAccessible"], _ACCESS)
            if op == "copy":
                self.assertEqual(selector["kSecMatchLimit"], _ONE)
                self.assertIs(selector["kSecReturnData"], True)
            if op == "add":
                payload = json.loads(selector["kSecValueData"])
                self.assertEqual(set(payload), {"version", "token", "origin", "expires_at"})
        mac = AppleKeychain(mobile=False, _api=self.native)
        mac.set_password(*_SCOPE, "synthetic")
        self.assertIs(self.native.item["kSecUseDataProtectionKeychain"], True)

    def test_wrong_scope_cannot_query_or_mutate_other_items(self):
        for method, args in ((self.backend.get_password, ()),
                             (self.backend.set_password, ("synthetic",)),
                             (self.backend.delete_password, ())):
            for service, account in (("another-app", PORTAL_ORIGIN), (_SERVICE, "https://other.invalid")):
                with self.assertRaises(AppleKeychainError):
                    method(service, account, *args)
        self.assertEqual(self.native.calls, [])

    def test_os_lock_denial_entitlement_failure_never_falls_back(self):
        for status in (_LOCKED, _DENIED, _MISSING_ENTITLEMENT):
            self.native.fault = status
            with self.assertRaises(SessionStoreError):
                self.store.load()
            with self.assertRaises(SessionStoreError):
                self.store.save(self.record)
        self.assertIsNone(self.native.item)
        self.assertFalse(any(call[0] in ("update", "delete") for call in self.native.calls))

    def test_oversized_and_invalid_utf8_data_are_refused(self):
        with self.assertRaises(AppleKeychainError):
            self.backend.set_password(*_SCOPE, "ü" * 512)
        for raw in (b"x"*513, b"\xff"):
            self.native.item = {"kSecAttrAccessible": _ACCESS, "kSecValueData": raw}
            with self.assertRaises(AppleKeychainError):
                self.backend.get_password(*_SCOPE)
        self.assertFalse(any(call[0] == "add" for call in self.native.calls))

    def test_duplicate_then_concurrent_delete_retries_add_once(self):
        self.store.save(self.record)
        self.native.race = True
        self.store.save(self.record)
        self.assertEqual([call[0] for call in self.native.calls], ["add", "add", "update", "add"])


class NativeSelection(unittest.TestCase):
    def test_modern_ios_selects_native_without_keyring(self):
        with patch.object(storage.sys, "platform", "ios"), patch("pidailey_workflow.apple_keychain.AppleKeychain") as native:
            self.assertIs(storage._native_backend(), native.return_value)
            native.assert_called_once_with(mobile=True)

    def test_legacy_darwin_machine_or_compiler_target_selects_mobile(self):
        with patch.object(storage.sys, "platform", "darwin"), \
             patch.object(storage.platform, "system", return_value="Darwin"), \
             patch.object(storage.platform, "machine", return_value="iPhone15,4"), \
             patch("pidailey_workflow.apple_keychain.AppleKeychain") as native:
            self.assertIs(storage._native_backend(), native.return_value)
            native.assert_called_once_with(mobile=True)
        with patch.object(storage.sys, "platform", "darwin"), \
             patch.object(storage.platform, "system", return_value="Darwin"), \
             patch.object(storage.platform, "machine", return_value="arm64"), \
             patch.object(storage.sysconfig, "get_platform", return_value="ios-17.0-arm64"), \
             patch("pidailey_workflow.apple_keychain.AppleKeychain") as native:
            self.assertIs(storage._native_backend(), native.return_value)
            native.assert_called_once_with(mobile=True)

    def test_only_incompatible_first_read_can_select_protected_native_alternative(self):
        legacy = Mock()
        legacy.get_password.side_effect = NotImplementedError()
        with patch.object(storage, "_apple_mobile", return_value=False), \
             patch("pidailey_workflow.apple_keychain.AppleKeychain") as native:
            native.return_value.get_password.return_value = "synthetic"
            backend = storage._DarwinKeychain(legacy)
            self.assertEqual(backend.get_password(*_SCOPE), "synthetic")
            native.assert_called_once_with(mobile=False)
            backend.set_password(*_SCOPE, "synthetic2")
            native.return_value.set_password.assert_called_once_with(*_SCOPE, "synthetic2")
            legacy.set_password.assert_not_called()

        legacy = Mock()
        legacy.get_password.side_effect = RuntimeError("locked")
        with patch("pidailey_workflow.apple_keychain.AppleKeychain") as native:
            with self.assertRaises(RuntimeError):
                storage._DarwinKeychain(legacy).get_password(*_SCOPE)
            native.assert_not_called()

    def test_native_framework_unavailable_gracefully_declines_storage(self):
        with patch.object(storage.sys, "platform", "ios"), patch("ctypes.CDLL", side_effect=OSError("unavailable")):
            self.assertIsNone(storage.open_session_store())


class CFBoundary(unittest.TestCase):
    def test_type_length_validation_before_native_bytes_read_and_release(self):
        """Exercise the actual adapter copy logic with fake pointer calls."""
        api = object.__new__(_SecurityAPI)
        released = []
        @contextmanager
        def dictionary(_):
            yield 123
        def copied(query, out):
            c.cast(out, c.POINTER(c.c_void_p))[0] = 456
            return _SUCCESS
        api._dictionary = dictionary
        api._copy = copied
        api._release = released.append
        api._type = Mock(return_value=88)
        api._data_type = Mock(return_value=99)
        api._length = Mock(return_value=513)
        api._bytes = Mock()
        with self.assertRaises(AppleKeychainError):
            api.copy({})
        api._length.assert_not_called()
        api._type.return_value = 99
        with self.assertRaises(AppleKeychainError):
            api.copy({})
        api._bytes.assert_not_called()
        self.assertEqual([x.value for x in released], [456, 456])
        buffer = c.create_string_buffer(b"safe")
        api._length.return_value = 4
        api._bytes.return_value = c.addressof(buffer)
        self.assertEqual(api.copy({}), (_SUCCESS, b"safe"))
        self.assertEqual(len(released), 3)


if __name__ == "__main__":
    unittest.main()
