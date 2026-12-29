"""Module help and command routing preserve auth and namespace isolation."""
import contextlib
import io
import unittest
from unittest.mock import Mock,patch
from pidailey_workflow import cli,module_cli
from pidailey_workflow.pipeline_resolver import ALIASES
import test_cli
from test_cli import EMAIL,TOKEN,OTP,APPROVED,FULL,PENDING,AUTH_CHALLENGE

class ModuleCLI(unittest.TestCase):
    def invoke(self,args,client=None,inputs=(),secrets=()):
        return test_cli.CLITests().invoke(args,client,inputs,secrets)

    def signed_in(self,access):
        c=Mock()
        c.begin_login.return_value=AUTH_CHALLENGE
        c.workspace.return_value=access
        return c

    def test_all_module_help_local_and_scoped(self):
        self.assertEqual(set(module_cli.MODULES),set(ALIASES))
        for module in module_cli.MODULES:
            for args in ([module],[module,"help"],[module,"framework"],[module+" framework","--help"]):
                rc,out,err,factory,prompt=self.invoke(args)
                self.assertEqual((rc,err),(0,""))
                self.assertIn("pidailey "+module+" ",out)
                for other in set(module_cli.MODULES)-{module}:
                    self.assertNotIn("pidailey "+other+" ",out)
                self.assertNotIn("pipeline-create",out)
                self.assertNotIn("approve-user",out)
                if module=="video":
                    self.assertIn("draft FORMAT",out)
                    self.assertNotIn("create RUN OBJECTIVE",out)
                elif module=="builder":
                    self.assertIn("--definition-json JSON",out)
                else:
                    self.assertNotIn("--definition-json",out)
                    self.assertNotIn("draft FORMAT",out)
                factory.assert_not_called();prompt.assert_not_called()
        for args in (["educational"],["music","framework"],["game","development","framework"],["video framework"]):
            rc,out,err,factory,prompt=self.invoke(args)
            self.assertEqual((rc,err),(0,""));factory.assert_not_called();prompt.assert_not_called()

    def test_account_help_shows_restore_not_manual_acceptance(self):
        rc,out,err,factory,prompt=self.invoke(["account","help"])
        self.assertEqual((rc,err),(0,""))
        self.assertIn("pidailey account restore ACCOUNT_ID REVISION ROLE",out)
        self.assertIn("Registered accounts onboard automatically.",out)
        self.assertNotIn("approve-user",out)
        self.assertNotIn("pending|all",out)
        factory.assert_not_called()
        prompt.assert_not_called()
        for cmd in ("restore","approve-user"):
            c=self.signed_in(dict(FULL,can_admin_users=True))
            c.update_user.return_value={"ok":True}
            rc,_,err,*_=self.invoke(["account",cmd,"A"*22,"2","read_only"],c,[EMAIL,"CONFIRM"],[TOKEN,OTP])
            self.assertEqual((rc,err),(0,""))
            c.update_user.assert_called_once_with("A"*22,revision=2,action="restore",access="read_only",confirmed=True)

    def test_scoped_run_projection_and_native_video(self):
        c=self.signed_in(APPROVED)
        c.pipeline_run.return_value={"state":{"run":"demo","pipeline":"education"}}
        rc,out,err,*_=self.invoke(["educational","run","demo"],c,[EMAIL],[TOKEN,OTP])
        self.assertEqual((rc,err),(0,""))
        c.pipeline_run.assert_called_once_with("education","demo")
        c.logout.assert_called_once()
        c=self.signed_in(APPROVED)
        rc,out,err,*_=self.invoke(["video","run","demo"],c,[EMAIL],[TOKEN,OTP])
        self.assertEqual((rc,err),(0,""))
        self.assertIn('"name": "demo"',out)
        c.pipeline_run.assert_not_called()
        c.logout.assert_called_once()

    def test_catalog_filters_selected_domain(self):
        for cmd in ("list-runs","definition"):
            c=self.signed_in(APPROVED)
            c.pipelines.return_value={"runs":[{"pipeline":"education","run":"edu-example"},{"pipeline":"audio","run":"sound-example"}],
               "catalog":{"pipelines":[{"id":"education","label":"Education"},{"id":"audio","label":"Audio"}]},"source_head":"a"*40}
            rc,out,err,*_=self.invoke(["education",cmd],c,[EMAIL],[TOKEN,OTP])
            self.assertEqual((rc,err),(0,""))
            self.assertIn('"education"',out)
            self.assertNotIn('"audio"',out)
            self.assertNotIn("sound-example",out)
            c.pipelines.assert_called_once()

    def test_protected_commands_fail_on_pending_and_readonly_writes(self):
        for module,args,access in (("education",["run","demo"],PENDING),
               ("audio",["list-runs"],PENDING),
               ("video",["list-runs"],PENDING),
               ("education",["claim","demo","2","scope","ChatGPT"],APPROVED)):
            c=self.signed_in(access)
            rc,out,err,*_=self.invoke([module,*args],c,[EMAIL],[TOKEN,OTP])
            self.assertEqual(rc,1)
            self.assertIn("not active" if access==PENDING else "Full access",err)
            c.pipeline_run.assert_not_called();c.pipelines.assert_not_called();c.claim_pipeline_step.assert_not_called()
            c.logout.assert_called_once()

    def test_scoped_mutation_never_injects_other_domain(self):
        c=self.signed_in(FULL)
        c.claim_pipeline_step.return_value={"publication":"committed"}
        rc,out,err,*_=self.invoke(["education","claim","demo","2","scope","ChatGPT"],c,[EMAIL,"CONFIRM"],[TOKEN,OTP])
        self.assertEqual((rc,err),(0,""))
        c.claim_pipeline_step.assert_called_once_with("education","demo","scope","ChatGPT",expected_revision=2,confirmed=True)
        c=self.signed_in(FULL)
        rc,out,err,*_=self.invoke(["education","claim","demo","2","scope","ChatGPT"],c,[EMAIL,"CANCEL"],[TOKEN,OTP])
        self.assertEqual(rc,1);c.claim_pipeline_step.assert_not_called()
        for args in (["education","pipeline-run","audio","demo"],["video","pipeline-create","demo"],["education","agents","demo","audio"],["audio","create","demo","O","{}","Q","--public-safe","--definition-json","{}"]):
            rc,out,err,factory,prompt=self.invoke(args)
            self.assertEqual(rc,1);factory.assert_not_called();prompt.assert_not_called()
        c=self.signed_in(APPROVED)
        c.pipeline_view.return_value={"pipeline":"audio","view":"quality"}
        rc,out,err,*_=self.invoke(["music","framework","quality","demo"],c,[EMAIL],[TOKEN,OTP])
        self.assertEqual((rc,err),(0,""))
        c.pipeline_view.assert_called_once_with("audio","demo","quality")

    def test_interactive_module_help_and_authenticated_run(self):
        c=self.signed_in(APPROVED)
        c.pipeline_run.return_value={"state":{"pipeline":"education","run":"demo"}}
        rc,out,err,*_=self.invoke(["login"],c,[EMAIL,"pidailey education","audio help","education run demo","logout"],[TOKEN,OTP])
        self.assertEqual((rc,err),(0,""))
        self.assertIn("pidailey education run RUN",out);self.assertIn("pidailey audio run RUN",out)
        c.pipeline_run.assert_called_once_with("education","demo")
        c.logout.assert_called_once()

if __name__=="__main__":
    unittest.main()
