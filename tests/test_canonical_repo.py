import io
import json
import unittest
from scripts.canonical_repo import canonical_repo_name, canonical_repo_url, METADATA_URL

class Reply(io.BytesIO):
    def geturl(self): return METADATA_URL

class RepoIdentityTests(unittest.TestCase):
    def fixture(self,name,**changes):
        data={"id":1510420184,"owner":{"id":316597086,"login":"pidailey"},"full_name":name,**changes}
        return lambda request,timeout: Reply(json.dumps(data).encode())
    def test_exact_identity_before_and_after_rename(self):
        for name in ("pidailey/videoworkflow","pidailey/workflow"):
            self.assertEqual(canonical_repo_name(opener=self.fixture(name)),name)
            self.assertEqual(canonical_repo_url(opener=self.fixture(name)),"https://github.com/"+name+".git")
    def test_fail_closed_other_owner_name_or_id(self):
        for opener in (self.fixture("pidailey/workflow",id=1),self.fixture("pidailey/other"),
                       self.fixture("pidailey/workflow",owner={"id":1,"login":"pidailey"})):
            with self.assertRaises(ValueError): canonical_repo_name(opener=opener)
