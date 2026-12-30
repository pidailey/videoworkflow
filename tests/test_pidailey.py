"""Network-free integration tests, including real Git remotes and decoded media."""

import base64
import contextlib
from datetime import timedelta
import io
import hashlib
import hmac
import json
import os
import time
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from scripts import workflow as wf, cards
from pidailey import desk, editorial, media, operations, packets, render
from pidailey.live import Composio, Git, Session
from pidailey.store import Journal, now
from pidailey.__main__ import parser, execute

ROOT = Path(__file__).resolve().parents[1]


class Sandbox(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.home = Path(t.name)
        self.root = self.home / "repo"
        for pattern in (
            "AGENTS.md",
            "workflow.json",
            "scripts/workflow.py",
            "scripts/assignment_policy.py",
            "scripts/style_manifest.py","scripts/canonical_repo.py",
            "roles/**/*.md",
            "orchestrator/*MASTER.md",
            "scripts/native_formats.py","scripts/short_contract.py","scripts/long_contract.py","scripts/clip_contract.py",
            "agents/*.md",
            "skills/*/SKILL.md",
            "codevideo/presets/index.json",
            "codevideo/*/learned/*.json",
        ):
            for p in ROOT.glob(pattern):
                dest = self.root / p.relative_to(ROOT)
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(p, dest)
        self.local_git("init","-b","main")
        self.local_git("config","user.email","test@example.invalid")
        self.local_git("config","user.name","Synthetic test")
        self.local_commit()
        self.j = Journal(self.home / "data", "default")
        self.addCleanup(self.j.db.close)

    def local_git(self,*args):
        return subprocess.check_output(["git",*args],cwd=self.root,stderr=subprocess.PIPE)
    def local_commit(self):
        self.local_git("add",".")
        self.local_git("commit","--allow-empty","-m","Synthetic fixture")
        return self.local_git("rev-parse","HEAD").decode().strip()
    def run_cmd(self, cmd, *args, verifier=None):
        args=list(args)
        if cmd=="init":
            if "--agent" in args:
                i=args.index("--agent");del args[i:i+2]
            args+=["--owner-authorized","--quote","Approved synthetic fixture"]
            if "--reference" not in args and "--topic" not in args:args+=["--topic","Synthetic topic"]
        if cmd in ("claim","complete","artifact","release") and "--expect-revision" not in args:
            args+=["--expect-revision",str(self.run_state().state["revision"])]
        with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()) as err:
            rc=wf.main(["--root",str(self.root),cmd,"--run","demo",*args],reference_verifier=verifier)
        self.assertEqual(rc,0,err.getvalue())
        return out.getvalue()
    def assign_fixture(self,sid,agent):
        head=self.local_commit();revision=self.run_state().state["revision"];quote="Approved synthetic assignment"
        flags=["--step",sid,"--agent",agent,"--expect-head",head,"--expect-revision",str(revision),"--owner-authorized","--quote",quote]
        claim=json.loads(self.run_cmd("assignment-intent",*flags))
        now_stamp=int(time.time())
        claim.update(aud="pidailey-controller-assignment-v1",account_id="synthetic-fixture",selection_revision=revision+1,capability_verified=True,capability_digest="c"*64,iat=now_stamp,exp=now_stamp+300)
        payload=base64.urlsafe_b64encode(json.dumps(claim,separators=(",",":")).encode()).rstrip(b"=")
        secret="09"*32;signature=base64.urlsafe_b64encode(hmac.digest(bytes.fromhex(secret),payload,"sha256")).rstrip(b"=")
        rp=self.home/"synthetic-receipt";rp.write_bytes(payload+b"."+signature)
        with patch.dict(os.environ,{"ORCHESTRATION_AUTH_SECRET":secret,"ORCHESTRATION_ACCOUNT_ID":"synthetic-fixture"}):
            self.run_cmd("assign",*flags,"--receipt-file",str(rp))
    def run_state(self):
        return wf.Run(self.root, "demo").load()


class LiveTests(Sandbox):
    def setUp(self):
        super().setUp()
        self.run_cmd("init","--format","video","--topic","Synthetic topic")
        self.assign_fixture("01-research","Gemini")
        self.assign_fixture("02-storyboard","ChatGPT")
        self.base_revision=self.run_state().state["revision"]
        self.remote=self.home/"main.git";self.git("init","--bare",str(self.remote));self.git("remote","add","origin",str(self.remote));self.commit()
        self.session=Session(Git(self.root),self.j.dir/"cache")
        self.evidence=self.home/"research-evidence.json"
        wf.jdump(self.evidence,{"findings":[{"area":"story","label":"RECOMMENDED","finding":"Synthetic scenario","basis":"Fixture only, no actual research"}]})
    def git(self,*args):return subprocess.check_output(["git",*args],cwd=self.root,stderr=subprocess.PIPE)
    def commit(self):
        self.git("add",".");self.git("commit","--allow-empty","-m","Synthetic source");self.git("push","origin","main")
    def prepare(self):return self.session.prepare("demo","01-research","Gemini")
    def report(self):
        p=self.home/"research.md";p.write_text("Synthetic fixture only\n## Handoff\n- Topic: Synthetic topic\n- Decision: ocean | Reason: clear visual\n");return p
    def transaction(self,report=None):
        fresh=self.prepare()
        return self.session.transact("demo","01-research","Gemini",fresh["revision"],fresh["head"],report=report,analysis_evidence=self.evidence if report else None)
    def test_rejects_retired_workflow_snapshot_even_brief(self):
        p=self.root/"runs/demo/state.json";state=wf.jload(p);state["version"]=6;wf.jdump(p,state);self.commit()
        with self.assertRaises((ValueError,wf.Err)):self.session.brief("demo")
        with self.assertRaises((ValueError,wf.Err)):
            with self.session.snapshot("demo"):self.fail("old native schema accepted")
    def test_atomic_and_fresh_current_native_transaction(self):
        p=self.session.prepare("demo","01-research","Gemini",budget=1);self.assertGreater(p["budget"]["over_by"],0)
        self.assertNotIn("creation_instance",p)
        self.assertIn("Task packet",p["packet"]);self.assertNotIn("roles/short/03-production.md",str(p));self.transaction()
        with self.assertRaisesRegex(ValueError,"stale"):self.session.transact("demo","01-research","Gemini",self.base_revision,p["head"])
        fresh=self.prepare();self.assertEqual(fresh["revision"],self.base_revision+1)
        bad=self.home/"incomplete.md";bad.write_text("missing handoff")
        with self.assertRaises(ValueError),contextlib.redirect_stderr(io.StringIO()):self.transaction(bad)
        self.assertEqual(self.session.source.current(),fresh["head"])
        with patch.object(self.session,"fresh_handoff",wraps=self.session.fresh_handoff) as verified:
            result=self.transaction(self.report())
        completed=verified.call_args.kwargs["completed"];self.assertIsNone(completed["creation_instance"])
        self.assertEqual(len(result["files"]),2);self.assertTrue(result["handoff_verified"]);self.assertEqual(result["handoff_head"],self.session.source.current());self.assertEqual(result["handoff_revision"],self.base_revision+2)
        self.assertEqual(self.session.fresh_handoff("demo")["handoff"],result["handoff"])
        with self.session.snapshot("demo") as run:self.assertEqual(run.st("01-research")["state"],"done")
        p=self.session.prepare("demo","02-storyboard","ChatGPT");self.assertIn("topic",str(p["blockers"]));self.assertIn("Synthetic topic",p["packet"]);self.assertEqual(self.run_state().state["revision"],self.base_revision)
        self.session.source.publish(result["commit"],{"synthetic-unrelated.md":b"Test unrelated commit"},"Synthetic main advancement")
        with self.assertRaisesRegex(ValueError,"historic run lineage"):
            self.session.fresh_handoff("demo",completed=completed)
        self.assertTrue(self.session.fresh_handoff("demo")["handoff_verified"])
    def test_handoff_rejects_same_report_in_recreated_run(self):
        r=self.run_state();r.state["creation_instance"]="a"*32;r.save("synthetic-original-instance");self.commit()
        self.assertEqual(self.prepare()["creation_instance"],"a"*32)
        self.transaction()
        with patch.object(self.session,"fresh_handoff",wraps=self.session.fresh_handoff) as verified:
            result=self.transaction(self.report())
        self.assertTrue(result["handoff_verified"])
        completed=verified.call_args.kwargs["completed"]
        self.assertEqual(completed["creation_instance"],"a"*32)
        advanced=self.session.source.publish(result["commit"],{"synthetic-unrelated.md":b"Test unrelated commit"},"Synthetic main advancement")
        continued=self.session.fresh_handoff("demo",completed=completed)
        self.assertTrue(continued["handoff_verified"]);self.assertEqual(continued["handoff_head"],advanced)
        with self.session.snapshot("demo") as run:
            self.assertEqual(completed["claimed_at"],run.st("01-research")["claimed_at"])
            # Re-completion of identical report bytes after a recovery has a
            # distinct claim epoch, even in the same run incarnation.
            run.st("01-research")["claimed_at"]="2000-01-01T00:00:00+00:00"
            run.save("synthetic-recompleted-claim")
            path=run.dir/"state.json"
            self.session.source.publish(run.head,{path.relative_to(run.root).as_posix():path.read_bytes()},"Synthetic re-completion")
        with self.assertRaisesRegex(ValueError,"different claim epoch"):
            self.session.fresh_handoff("demo",completed=completed)
        with self.session.snapshot("demo") as run:
            # Reproduce a same-named recreation: canonical descendant, same
            # report, revision at least old completion, new incarnation.
            self.assertEqual(run.st("01-research")["report_sha256"],completed["report_sha256"])
            run.state["creation_instance"]="b"*32;run.save("synthetic-recreated-instance")
            path=run.dir/"state.json"
            self.session.source.publish(run.head,{path.relative_to(run.root).as_posix():path.read_bytes()},"Synthetic recreated run")
        with self.assertRaisesRegex(ValueError,"different run incarnation"):
            self.session.fresh_handoff("demo",completed=completed)

    def test_completion_verified_even_if_current_handoff_read_fails(self):
        self.transaction()
        with patch.object(self.session,"fresh_handoff",side_effect=ValueError("refresh unavailable")):result=self.transaction(self.report())
        self.assertEqual(self.session.source.current(),result["commit"]);self.assertFalse(result["handoff_verified"]);self.assertIn("Completion committed",result["handoff"])
        with self.session.snapshot("demo") as run:self.assertEqual(run.st("01-research")["state"],"done")
    def test_context_budget_without_agent_usage_logging(self):
        old={"tokens":12,"source":"estimated"}
        with self.j.db:self.j.db.execute("INSERT INTO events(kind,id,at,body) VALUES(?,?,?,?)",("usage","legacy",now().isoformat(),json.dumps(old)))
        wf.jdump(self.j.dir/"profile.json",dict(repo=str(self.root),channel="default"));args=["--home",str(self.j.dir.parent)]
        p=execute(parser().parse_args(args+["prepare","--run","demo","--step","01-research","--agent","Gemini","--budget","1"]));self.assertGreater(p["budget"]["over_by"],0);self.assertEqual(self.j.rows("usage"),[old])
        summary=execute(parser().parse_args(args+["report"]));self.assertNotIn("usage",summary);self.assertIn("styles",summary)
        with self.assertRaisesRegex(ValueError,"retired"):self.j.add("usage",old)
    def test_run_publication_requires_completed_approved_upload(self):
        wf.jdump(self.j.dir/"profile.json",dict(repo=str(self.root),channel="default"));record=self.home/"publication.json";wf.jdump(record,dict(video="fixture",published=now().isoformat()))
        with self.assertRaisesRegex(ValueError,"completed upload with current final approval"):execute(parser().parse_args(["--home",str(self.j.dir.parent),"record","--run","demo","--kind","publication","--input",str(record)]))
        self.assertEqual(self.j.rows("publication"),[])
    def test_remote_outage_and_assignment(self):
        with self.assertRaises(wf.Err):self.session.prepare("demo","01-research","Claude")
        self.remote.rename(self.home/"gone")
        with self.assertRaises(subprocess.CalledProcessError):self.prepare()
    def test_composio_batches_and_cache(self):
        calls=[];source=self.session.source;head=source.refresh();tree=source.tree(head,"demo")
        def batch(items):
            calls.append(items);results=[]
            for slug,args in items:
                if slug=="GITHUB_GET_A_BRANCH":results.append({"commit":{"sha":head}})
                elif slug=="GITHUB_GET_A_TREE":results.append({"truncated":False,"tree":[dict(type="blob",path=p,sha=v,mode="100644") for p,v in tree.items()]})
                else:p=args["path"];results.append(dict(path=p,encoding="base64",content=base64.b64encode((self.root/p).read_bytes())))
            return results
        session=Session(Composio(batch),self.j.dir/"cache");session.prepare("demo","01-research","Gemini");calls.clear();session.prepare("demo","01-research","Gemini")
        self.assertEqual(sorted(a["path"] for call in calls for _,a in call if "path" in a),["runs/demo/artifacts.json","runs/demo/state.json"])
        calls.clear();self.assertFalse(session.brief("demo")["readiness_checked"]);self.assertFalse(any(slug=="GITHUB_GET_A_TREE" for call in calls for slug,_ in call))
        self.assertEqual([a["path"] for call in calls for _,a in call if "path" in a],["runs/demo/state.json","runs/demo/artifacts.json"])
    def test_composio_atomic_native_claim_and_completion(self):
        # Simulate the actual connector with our isolated bare Git remote. No
        # external calls, real account IDs, credentials or actual run mutation.
        source = self.session.source
        writes = []
        rejected = []

        def batch(items):
            results = []
            for slug, args in items:
                if slug == "GITHUB_GET_A_BRANCH":
                    results.append({"commit": {"sha": source.refresh()}})
                elif slug == "GITHUB_GET_A_TREE":
                    results.append({"truncated": False, "tree": [dict(type="blob", path=p, sha=v, mode="100644") for p, v in source.tree(args["tree_sha"], "demo").items()]})
                elif slug == "GITHUB_GET_REPOSITORY_CONTENT":
                    p = args["path"]
                    head = args["ref"]
                    oid = source.tree(head, "demo")[p]
                    raw = source.read(head, {p: oid})[p]
                    results.append(dict(path=p, encoding="base64", sha=oid, content=base64.b64encode(raw)))
                elif slug == "GITHUB_GET_A_REPOSITORY":
                    results.append(dict(id=1510420184, full_name="pidailey/workflow", owner=dict(id=316597086, login="pidailey")))
                elif slug == "GITHUB_RUN_GRAPH_QL_QUERY":
                    inp = args["variables"]["input"]
                    self.assertEqual(inp["branch"], {"repositoryNameWithOwner": "pidailey/workflow", "branchName": "main"})
                    self.assertIn("createCommitOnBranch", args["query"])
                    head = inp["expectedHeadOid"]
                    self.assertEqual(head, source.current())
                    files = {a["path"]: base64.b64decode(a["contents"]) for a in inp["fileChanges"]["additions"]}
                    writes.append(set(files))
                    if rejected:
                        results.append(rejected[0])
                        continue
                    oid = source.publish(head, files, inp["message"]["headline"])
                    results.append({"data": {"createCommitOnBranch": {"commit": {"oid": oid, "parents": {"nodes": [{"oid": head}]}}}}})
                else:
                    self.fail("unexpected tool " + slug)
            return results

        transport = Composio(batch, repo=self.root, repository="pidailey/workflow")
        session = Session(transport, self.j.dir / "cache")
        fresh = session.prepare("demo", "01-research", "Gemini")
        with self.assertRaises(wf.Err):
            session.transact("demo", "01-research", "ChatGPT", fresh["revision"], fresh["head"])
        self.assertEqual(writes, [])
        for response, error in (({"data": None, "errors": [{"message": "stale fixture"}]}, "atomic commit rejected"),
                                ({"data": None}, "atomic commit rejected"),
                                ({"data": {"createCommitOnBranch": {"commit": {"oid": "a" * 40, "parents": {"nodes": [{"oid": "b" * 40}]}}}}}, "ambiguous atomic commit")):
            rejected[:] = [response]
            with self.assertRaisesRegex(ValueError, error):
                session.transact("demo", "01-research", "Gemini", fresh["revision"], fresh["head"])
            self.assertEqual(source.current(), fresh["head"])
        rejected.clear()
        claimed = session.transact("demo", "01-research", "Gemini", fresh["revision"], fresh["head"])
        self.assertEqual(source.current(), claimed["commit"])
        with self.assertRaisesRegex(ValueError, "stale"):
            session.transact("demo", "01-research", "Gemini", fresh["revision"], fresh["head"])
        fresh = session.prepare("demo", "01-research", "Gemini")
        result = session.transact("demo", "01-research", "Gemini", fresh["revision"], fresh["head"], report=self.report(), analysis_evidence=self.evidence)
        self.assertTrue(result["handoff_verified"])
        self.assertEqual(result["handoff_head"], source.current())
        self.assertEqual(writes, [{"runs/demo/state.json"}] * 4 + [{"runs/demo/01-research.md", "runs/demo/state.json"}])
        with session.snapshot("demo") as run:
            self.assertEqual(run.st("01-research")["state"], "done")
            self.assertEqual(run.st("01-research")["report_sha256"], wf.file_sha256(self.report()))
            self.assertEqual(run.st("02-storyboard")["state"], "pending")
            self.assertEqual(run.arts["artifacts"], [])
        self.assertEqual(self.run_state().state["revision"], self.base_revision)

    def test_composio_read_only_cannot_claim_and_immutable_reference_checks(self):
        read_only = Session(Composio(lambda _: self.fail("must not call connector")), self.j.dir / "cache")
        with self.assertRaisesRegex(ValueError, "explicitly configured canonical repository"):
            read_only.transact("demo", "01-research", "Gemini", 1, "a" * 40)
        rev, head = "a" * 40, "b" * 40
        comparable = {"status": "ahead", "behind_by": 0, "base_commit": {"sha": rev}, "merge_base_commit": {"sha": rev}}
        def batch(items):
            return [comparable]
        connector = Composio(batch, repository="pidailey/workflow")
        connector.require_ancestor(rev, head)
        for status in ("diverged", "behind", "identical"):
            comparable["status"] = status
            with self.assertRaisesRegex(ValueError, "not an ancestor"):
                connector.require_ancestor(rev, head)

    def test_composio_reference_mode_and_hash_and_full_tree_proof(self):
        from pidailey.live import git_blob
        raw = b"synthetic public-safe proof"
        entry = dict(type="blob", mode="100644", path="proof.md", sha=git_blob(raw))
        other = dict(type="blob", mode="100644", path="other.md", sha="f" * 40)
        data = dict(truncated=False, tree=[entry, other])
        body = dict(path="proof.md", encoding="base64", content=base64.b64encode(raw))
        def batch(items):
            return [data if slug == "GITHUB_GET_A_TREE" else body for slug, _ in items]
        connector = Composio(batch, repository="pidailey/workflow")
        self.assertEqual(connector.immutable_files("a" * 40, ["proof.md"]), {"proof.md": raw})
        connector.tree("a" * 40, "demo")
        other["mode"] = "100755"
        connector.tree("b" * 40, "demo")
        with self.assertRaisesRegex(ValueError, "mode verification"):
            connector.verify_publication_modes("a" * 40, "b" * 40, {"proof.md": raw})
        entry["mode"] = "100755"
        with self.assertRaisesRegex(ValueError, "regular file"):
            connector.immutable_files("a" * 40, ["proof.md"])
        entry["mode"] = "120000"
        with self.assertRaisesRegex(ValueError, "non-regular"):
            connector.tree("a" * 40, "demo")
        entry["mode"] = "100644"
        body["content"] = base64.b64encode(b"changed bytes")
        with self.assertRaisesRegex(ValueError, "blob mismatch"):
            connector.immutable_files("a" * 40, ["proof.md"])

    def test_role_snapshot_deduplicates_immutable_sha_and_refetches_mutable(self):
        from pidailey.live import git_blob
        shared=b"# Synthetic active-role fixture\nRequired instruction.\n";card="agents/gemini.md";role="roles/video/topic/01-research.md"
        for name in (card,role):(self.root/name).write_bytes(shared)
        self.commit();source=self.session.source;oid=git_blob(shared)
        with patch.object(source,"read",wraps=source.read) as cold:self.prepare()
        paths=[p for call in cold.call_args_list for p in call.args[1]];self.assertEqual(len(set((card,role)).intersection(paths)),1);self.assertNotIn("agents/claude.md",paths);self.assertNotIn("roles/short/03-production.md",paths)
        with patch.object(self.session,"_cached_blob",wraps=self.session._cached_blob) as cache,patch.object(source,"read",wraps=source.read) as warm:self.prepare()
        self.assertEqual([c.args[0] for c in cache.call_args_list].count(oid),1);self.assertEqual(sorted(p for c in warm.call_args_list for p in c.args[1]),["runs/demo/artifacts.json","runs/demo/state.json"])
        (self.session.cache/oid).write_bytes(b"wrong")
        with patch.object(source,"read",wraps=source.read) as repaired:p=self.prepare()
        self.assertEqual(len(set((card,role)).intersection(p for c in repaired.call_args_list for p in c.args[1])),1);self.assertEqual((self.session.cache/oid).read_bytes(),shared);self.assertIn("Synthetic active-role fixture",p["packet"])
    def test_full_snapshot_scopes_run_files_but_preserves_required_evidence(self):
        d=self.run_state().dir
        for name,text in (("01-research.md","Synthetic canonical report"),("debug-draft.txt","Unrelated draft"),("art/plan.json","{}"),("art/scene.mjs","// reviewed source"),("motion/timeline.mjs","// reviewed motion"),("private-video.mp4","must not materialize")):
            p=d/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(text)
        self.commit()
        with self.session.snapshot("demo") as run:
            self.assertTrue((run.dir/"01-research.md").is_file());self.assertFalse((run.dir/"art/scene.mjs").exists());self.assertFalse((run.dir/"debug-draft.txt").exists())
        with self.session.snapshot("demo",review_gate="final") as run:
            self.assertTrue((run.dir/"art/scene.mjs").is_file());self.assertTrue((run.dir/"motion/timeline.mjs").is_file());self.assertFalse((run.dir/"private-video.mp4").exists())
    def test_brief_status_live_and_no_reports(self):
        with patch.object(self.session.source,"tree",side_effect=AssertionError("no listing")):
            first=self.session.brief("demo");self.run_cmd("claim","--step","01-research","--agent","Gemini");self.commit();second=self.session.brief("demo")
        self.assertGreater(second["revision"],first["revision"]);self.assertEqual(second["steps"]["01-research"],"claimed");self.assertNotIn("ready",second)
    def test_preflight_reuses_one_snapshot_and_checks_freshness(self):
        def moved(run,step):(self.root/"note").write_text("parallel change");self.commit();return {}
        with self.assertRaisesRegex(ValueError,"main changed"):self.session.prepare("demo","01-research","Gemini",preflight=moved)
        wf.jdump(self.j.dir/"profile.json",dict(channel="default",repo=str(self.root),workers=["Gemini"]))
        with patch.object(operations,"adapter",side_effect=AssertionError("no automatic provider")):
            p=execute(parser().parse_args(["--home",str(self.j.dir.parent),"prepare","--run","demo","--step","01-research","--agent","Gemini"]))
        self.assertIn("manual external handoff",p["preflight"]["errors"]);self.assertIsNone(p["preflight"]["model"])
    def test_health_probes_only_requested_artifacts(self):
        run=self.run_state();run.arts["artifacts"]=[{"id":"thumb","type":"thumbnail"},{"id":"audio","type":"narration"}];seen=[]
        def probe(a):seen.append(a["type"]);return {"accessible":False}
        operations.check_health(run,probe,kinds=["thumbnail"]);self.assertEqual(seen,["thumbnail"])
    def test_checkpoint(self):
        wf.jdump(self.j.dir/"profile.json",dict(channel="default",repo=str(self.root)));self.run_cmd("claim","--step","01-research","--agent","Gemini");self.commit();head=self.session.source.refresh()
        p=self.home/"draft";p.write_text("research");wf.jdump(self.home/"job",dict(next="rank",outputs=[str(p)]))
        def call(task,*args):return execute(parser().parse_args(["--home",str(self.j.dir.parent),task,"--agent","Gemini","--step","01-research","--run","demo",*args]))
        call("checkpoint","--revision",str(self.base_revision+1),"--head",head,"--input",str(self.home/"job"));self.assertEqual(call("resume")["next"],"rank");p.write_text("corrupt")
        with self.assertRaises(ValueError):call("resume")
    def test_dispatch_never_probes_or_enqueues_current_native(self):
        with patch.object(operations,"adapter",side_effect=AssertionError("no provider calls")),patch.object(operations,"discover",side_effect=AssertionError("no discovery")):
            for execute in (False,True):self.assertEqual(operations.dispatch(self.session,self.j,{"channel":"default","dispatch_steps":["01-research"]},"demo",execute),[])
    def test_explicit_capability_units_fail_closed_and_manual_preflight(self):
        candidate=dict(connected=True,authorized=True,steps=["01-research"],tools=[],cost_usd=0,agent="Gemini",level="reasoning",model="M",at=now().isoformat())
        rows=[candidate]+[dict(candidate,remaining=v) for v in (None,True,False,"1",0,-1,float("inf"),float("nan"))];good=dict(candidate,remaining=1.5)
        with patch.object(operations,"adapter",return_value=rows+[good]):self.assertEqual(operations.discover({}),[good])
        check=operations.preflight(self.run_state(),"01-research",{},[good],[],self.home);self.assertIsNone(check["model"]);self.assertIn("manual external handoff",check["errors"])
    def test_review_and_impact(self):
        run=self.run_state();self.assertTrue(self.j.review(run,"topic")["first"]);(run.dir/"01-research.md").write_text("new idea")
        self.assertIn("new idea",self.j.review(run,"topic")["changes"]["01-research.md"]["diff"]);self.assertIn("06-upload",packets.impact(run,["01-research"])["steps"])
    def test_no_native_graph_activation(self):
        for task in ("blueprint","activate"):
            with contextlib.redirect_stderr(io.StringIO()),self.assertRaises(SystemExit):parser().parse_args([task])
    def test_live_multichannel_isolation(self):
        wf.jdump(self.j.dir/"profile.json",dict(repo=str(self.root),channel="default",runs=["demo"]));other=self.j.dir.parent/"second";other.mkdir();wf.jdump(other/"profile.json",dict(repo=str(self.root),channel="second",runs=["demo"]))
        with self.assertRaisesRegex(ValueError,"another channel"):execute(parser().parse_args(["--home",str(self.j.dir.parent),"--channel","second","status","--run","demo"]))
    def test_current_input_requires_verified_hash(self):
        self.run_cmd("claim","--step","01-research","--agent","Gemini");p=self.run_state().dir/"01-research.md";p.write_text(self.report().read_text());self.run_cmd("complete","--step","01-research","--agent","Gemini","--analysis-evidence",str(self.evidence));p.write_text("tampered public report");self.commit()
        with self.assertRaisesRegex(ValueError,"changed input"):self.session.prepare("demo","02-storyboard","ChatGPT")
    def test_local_artifact_mirror(self):
        run=self.run_state();folder=self.home/"cloud/demo";folder.mkdir(parents=True);p=folder/"voice";p.write_bytes(b"abc");run.arts["artifacts"]=[dict(type="narration",file="voice",id="a",verified=True,sha256=wf.file_sha256(p),size=3)];profile={"synced_artifacts":str(folder.parent)}
        for content,expected in ((b"abc","ok"),(b"def","changed"),(None,"unavailable")):
            if content:p.write_bytes(content)
            else:p.unlink()
            self.assertEqual(operations.check_health(run,lambda item:operations.adapter(profile,"artifact",dict(run="demo",artifact=item)))[0]["status"],expected)
    def test_private_desk(self):
        s=desk.dashboard(self.j,self.session,"demo");self.assertEqual(s["live"]["ready"],["01-research"]);self.assertEqual(list(s["graph"]),["01-research","02-storyboard","03-voiceover","04-assembly","05-render","06-upload"]);self.assertIn("performance",s);self.assertIn("library",s);self.assertNotIn("stats",s)
        html=(ROOT/"pidailey/desk.html").read_text();self.assertNotIn('id="Usage"',html);self.assertIn('id="Styles"',html);self.assertNotIn('id="export"',html)


class Learning(Sandbox):
    @unittest.skipUnless(shutil.which("node"), "Node required for local desk callback test")
    def test_local_library_save_confirms_revision(self):
        # Exercise the actual inline callback with a synthetic API, including
        # malformed success responses. No network/server data is used.
        html = (ROOT / "pidailey/desk.html").read_text()
        body = html.split("save:async library=>{", 1)[1].split("\n   }", 1)[0]
        script = """import assert from 'node:assert/strict';
let revision=4, reply={revision:5}, sent=[];
const api=async (route,body)=>{sent.push([route,body]);return reply};
const save=async library=>{""" + body + """};
assert.equal(await save({versions:[]}),true);
assert.equal(revision,5);assert.equal(sent[0][1].revision,4);
reply={revision:7};await assert.rejects(save({versions:[]}),/not confirmed/);
assert.equal(revision,5);assert.equal(sent[1][1].revision,5);
reply={revision:6};assert.equal(await save({versions:[]}),true);
assert.equal(revision,6);assert.equal(sent[2][1].revision,5);
"""
        subprocess.run(["node", "--input-type=module", "-e", script], check=True)

    def test_channel_and_metrics(self):
        other = Journal(self.home / "data", "other")
        self.assertEqual(other.metrics(), [])
        other.db.close()
        self.j.add(
            "publication", dict(video="v", published=(now() - timedelta(days=29)).isoformat())
        )
        self.assertEqual(len(list(self.j.due())), 3)

        def fetch(job):
            return [
                dict(
                    observed=True,
                    at=now().isoformat(),
                    source="test",
                    kind="hook",
                    video="v",
                    experiment="length",
                    variant="A",
                    sample=200,
                    score=80,
                    outcome=60,
                    hours=job["hours"],
                )
            ]

        self.assertEqual(len(self.j.learn(fetch)), 3)
        self.assertEqual(self.j.learn(fetch), [])
        self.assertEqual(self.j.experiments()[0]["videos"], 1)
        with self.assertRaises(ValueError):
            self.j.add("metric", {"observed": False})

    def test_upload_reservation_is_not_repeatable(self):
        self.assertFalse(self.j.reserve_upload("demo", "a"*64)["uploaded"])
        other = Journal(self.j.dir.parent, self.j.channel)
        with self.assertRaisesRegex(ValueError, "already reserved"):
            other.reserve_upload("other-run", "a"*64)
        other.db.close()

    def test_unresolved(self):
        with self.assertRaises(ZeroDivisionError):
            self.j.once("job", lambda: 1 / 0)
        with self.assertRaisesRegex(ValueError, "reconcile"):
            self.j.once("job", lambda: "oops")

    def test_editorial(self):
        data = dict(
            lines=["Why 45?", "It took 45 years."],
            hook="Why 45?",
            payoff="It took 45 years.",
            words=[dict(word="Why", start=0, end=0.4), dict(word="45", start=0.5, end=1)],
            scenes=[
                dict(word=0, objects=[dict(id="car", palette="red")]),
                dict(word=1, objects=[dict(id="car", palette="blue")]),
            ],
            evidence=[
                dict(line=2, url="https://example.org", source_text="35 years", quote="35 years")
            ],
            scores={"hook": 80},
        )
        history = [dict(kind="hook", score=80, outcome=60, sample=100) for _ in range(5)]
        out = editorial.evaluate(data, history, [dict(video="a", hook="Why 45?")])
        self.assertEqual(out["scoring"]["hook"]["calibrated"], 70)
        self.assertTrue(out["continuity"] and out["similar"])
        self.assertEqual(out["timeline"][0]["seconds"], 0.5)
        self.assertEqual(out["citations"][1]["citations"][0]["missing_numbers"], ["45"])
        self.assertTrue(out["payoff"]["present_at_end"])

    def test_conflict_and_scope(self):
        path = self.root / "roles/short/01-reference.md"
        with path.open("a") as f:
            f.write("\nMust count all hooks.\nNever count all hooks.\n")
        self.assertIn("conflict", str(packets.lint(self.root)))
        chosen, omitted = packets.sections(
            "# Skill\n## Hooks\nDo this.\n## Export\nLater.", "hooks"
        )
        self.assertIn("Do this", chosen)
        self.assertEqual(omitted, ["## Export"])


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires FFmpeg")
class RenderTests(Sandbox):
    def test_review_samples_complete_current_duration_not_old_cap(self):
        # Actual synthetic long files, under and over the current hard 25m
        # export cap. Comparison-only references may be longer but are
        # explicitly marked partial. No real source or production media.
        def fixture(name,duration,fps=1):
            p=self.home/name
            media.ff("-f","lavfi","-i",f"color=c=blue:s=32x32:r={fps}:d={duration}","-c:v","libx264","-threads",1,"-preset","ultrafast","-pix_fmt","yuv420p",p)
            return p
        under=fixture("synthetic-1202s.mp4",1202)
        self.assertGreaterEqual(len(media.frames(under)),1202*6-2)
        over=fixture("synthetic-1501s.mp4",1501)
        with self.assertRaisesRegex(ValueError,"25-minute"):media.frames(over)
        short=fixture("synthetic-reference-comparison.mp4",1,6)
        self.assertEqual(media.motion(short,over)["reference_sample_scope"],{"source_duration_seconds":1501.0,"sample_start_seconds":0,"sample_end_seconds":1500,"status":"partial"})

    def test_resume_and_review(self):
        def color(name, color):
            path = self.home / name
            media.ff(
                "-f",
                "lavfi",
                "-i",
                f"color=c={color}:s=64x64:r=30:d=15.2",
                "-c:v",
                "libx264",
                "-y",
                path,
            )
            return str(path)

        blue = color("blue.mp4", "blue")
        white = color("white.mp4", "white")
        self.assertTrue(media.motion(blue, white)["regressions"])
        self.assertTrue(media.motion(blue)["static_intervals"])
        thumb = self.home / "test.png"
        media.ff("-i", blue, "-frames:v", 1, "-threads", 1, thumb)
        self.assertTrue(media.thumbnail(thumb, self.home / "preview")[0]["low_contrast"])
        wav = self.home / "voice.wav"
        media.ff("-f", "lavfi", "-i", "sine=d=30", "-af", "volume=3", wav)
        self.assertTrue(media.sound_review(wav, dict(script="one", recognized="two"))["transcript"])
        scenes = [dict(id="a", source=blue, seconds=15), dict(id="b", source=white, seconds=15)]

        def build(check=lambda: None, **kwargs):
            return render.render(
                scenes, self.home / "segments", {"channel": "demo"}, "short", check, **kwargs
            )

        with self.assertRaises(StopIteration):
            build(iter([True, True]).__next__)
        parts = build()["completed"]
        self.assertEqual([p["reused"] for p in parts], [True, False])
        scenes[1]["source"] = blue
        parts = build(output=self.home / "out.mp4", audio=wav)["completed"]
        self.assertEqual([p["reused"] for p in parts], [True, False])
        (self.home / "segments" / (parts[0]["key"] + ".mp4")).write_bytes(b"bad")
        self.assertFalse(build()["completed"][0]["reused"])


class CreativeFlow(Sandbox):
    def test_independent_caption_archive_and_retained_run(self):
        from codevideo import library, learn
        controls = dict(palette=["#112233", "#F0F0F0"],
                        captionEstimate=dict(baseline=.79, letterHeight=.03))
        ids, updates = learn.prepare(self.root, {"style": controls}, 12)
        learn.install(self.root, updates)
        donor = ids["style"]
        selection = dict(presets=library.listing(self.root)["defaults"], captionPreset=donor,
                         name="private name", palette=["#000000", "#FFFFFF"])
        path = self.home / "pick.json"
        wf.jdump(path, selection)
        self.run_cmd("init", "--format", "short", "--direction", "saved", "--selection", str(path))
        run = self.run_state()
        self.assertNotIn("private name",json.dumps(run.state.get("creative",{})))
        self.assertEqual(run.state["creative"]["caption"]["baseline"], .79)
        library.change(self.root, "archive", donor, donor)
        self.assertNotIn(donor, library.listing(self.root)["entries"])
        self.assertEqual(run.state["creative"]["presets"],selection["presets"])
        with self.assertRaisesRegex(wf.Err, "archived"):
            wf.direction(self.root, "saved", selection)
        with self.assertRaisesRegex(ValueError, "Retained usage"):
            library.change(self.root, "delete", donor, donor)
        key = selection["presets"]["motion"]
        with self.assertRaises(ValueError):
            library.change(self.root, "archive", key, key)
        library.change(self.root, "restore", donor, donor)
        self.assertIn(donor, library.listing(self.root)["entries"])

    def test_private_versions_and_measured_outcomes(self):
        self.j.save_library({"favorite": "", "versions": []}, 0)
        with self.assertRaises(ValueError):
            self.j.save_library({}, 0)
        c = wf.plan_controls(wf.direction(self.root, "default"))
        self.j.add("publication", dict(published=now().isoformat(), video="v", controls=c))
        for hours, value in ((24, 49), (24, 62), (168, 67)):
            self.j.add("metric", dict(video="v", kind="retention", hours=hours, score=99,
                                      observed=True, at=now().isoformat(), sample=10,
                                      outcome=value, source="fixture"))
        group, = self.j.style_report()
        self.assertEqual(group["uploads"], 1)
        self.assertEqual(group["metrics"]["retention · 24h"], dict(meanPct=62, videos=1))
        self.assertEqual(group["metrics"]["retention · 168h"]["meanPct"], 67)
        # Both reports share the exact observation retrieval but retain their
        # distinct window semantics, even when data arrives via learning.
        self.assertEqual(self.j.metrics()[0]["outcome"], 67)
        row = dict(video="v", kind="retention", hours=24, score=99,
                   observed=True, at=now().isoformat(), sample=10,
                   outcome=64, source="fixture-learning")
        self.j.add("learning", dict(video="v", hours=24, metrics=[row]))
        self.assertEqual(self.j.metrics()[0]["outcome"], 64)
        group, = self.j.style_report()
        self.assertEqual(group["metrics"]["retention · 24h"]["meanPct"], 64)
        self.assertEqual(group["metrics"]["retention · 168h"]["meanPct"], 67)


    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"media tools required")
    def test_measured_style_from_decoded_frames(self):
        import hashlib
        from codevideo.analysis.extract import extract
        try:
            import cv2  # noqa: F401
        except ImportError:
            self.skipTest("Optional learning environment required")
        video = self.home / "motion.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                        "testsrc2=size=320x180:duration=2:rate=12", "-c:v", "libx264",
                        str(video)], check=True)
        report = dict(schema="rea_video.breakdown.v1", source=dict(
            width=320, height=180, fps=12, duration=2,
            sha256_head=hashlib.sha256(video.read_bytes()).hexdigest()),
            shots=[dict(start=0, end=1), dict(start=1, end=2)])
        recipes, count = extract(video, report, "both")
        self.assertEqual(count, 24)
        metrics = recipes["style"]["composition"]
        self.assertEqual(set(metrics), {"luma","contrast","saturation","edgeDensity","edgeX","edgeY"})
        self.assertTrue(all(0 < v < 1 for v in metrics.values()))
        check = wf.style_check(video, 2, dict(palette=recipes["style"]["palette"],
                                             composition=metrics, beatSeconds=1))
        self.assertEqual(check["samples"], 8)
        self.assertAlmostEqual(check["luma"], metrics["luma"], delta=.1)
        self.assertGreater(check["meanFrameChange"], 0)
