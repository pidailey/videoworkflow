import datetime as dt
import hashlib
import json
import unittest
from project_mail_events import plan_updates, scheduled_notifications
from project_mail_delivery import send_verified_event
from pathlib import Path
import sqlite3
class UpdateTests(unittest.TestCase):
    def test_only_active_generation_current_action_and_verified_completed(self):
        now=dt.datetime.now(dt.timezone.utc).isoformat()
        approved=(dt.datetime.now(dt.timezone.utc)-dt.timedelta(hours=1)).isoformat()
        runs=[{"run":"one","topic":"Original","revision":4,"generation":2,"active":1,"version":7,"format":"short","approval_final":"pending"}]
        stages=[{"run":"one","step":"03-production","state":"done"},{"run":"one","step":"02-voiceover","state":"done"}]
        events=[
          {"id":"one:g2:3:03-production","run":"one","revision":3,"title":"Render and QA completed","detail":"ChatGPT","created":now},
          {"id":"one:g2:4:handoff","run":"one","revision":4,"title":"Upload · pending","detail":"Claude · Final approval required","created":now},
          {"id":"one:1:03-production","run":"one","revision":1,"title":"Render completed","detail":"ChatGPT","created":now},
          {"id":"deleted:4:handoff","run":"deleted","revision":4,"title":"Upload · blocked","detail":"Claude","created":now},
          {"id":"one:g2:1:handoff","run":"one","revision":1,"title":"Upload · pending","detail":"Claude · Final approval required","created":now},
        ]
        result=plan_updates(events,runs,stages,approved)
        self.assertEqual([x["kind"] for x in result],["owner_review","run_update"])
        self.assertEqual(result[1]["context"]["status"],"Completed")
    def test_completed_after_reset_and_preapproval_not_mailed(self):
        now=dt.datetime.now(dt.timezone.utc).isoformat();approved=(dt.datetime.now(dt.timezone.utc)-dt.timedelta(minutes=5)).isoformat()
        runs=[{"run":"one","topic":"Original","revision":3,"generation":1,"active":1,"version":7,"format":"short"}]
        stages=[{"run":"one","step":"03-production","state":"pending"}]
        e={"id":"one:2:03-production","run":"one","revision":2,"title":"Render completed","detail":"ChatGPT","created":now}
        self.assertEqual(plan_updates([e],runs,stages,approved),[])
        stages[0]["state"]="done";e["created"]=(dt.datetime.now(dt.timezone.utc)-dt.timedelta(hours=1)).isoformat()
        self.assertEqual(plan_updates([e],runs,stages,approved),[])

    def test_current_schema_route_milestones(self):
        now=dt.datetime.now(dt.timezone.utc);approved=(now-dt.timedelta(minutes=2)).isoformat()
        schemas=[
            (7,"short",None,{"01-reference":"Reference intelligence and script","02-voiceover":"Voiceover","03-production":"Production and verified QA","04-upload":"Upload"}),
            (8,"video","topic",{"01-research":"Research and chaptered story","02-storyboard":"Storyboard and voice brief","03-voiceover":"Chapter voiceover","04-assembly":"Narration review and assembly","05-render":"Render and QA","06-upload":"Upload"}),
            (8,"video","reference",{"01-reference":"Reference and chaptered production brief","02-voiceover":"Chapter voiceover","03-production":"Narration review, assembly and render","04-upload":"Upload"}),
            (9,"clip",None,{"01-autoclip":"AutoClip","02-upload":"Upload"}),
        ]
        for version,fmt,route,expected in schemas:
            with self.subTest(version=version,route=route):
                run={"run":"fixture","topic":"Synthetic subject","version":version,"format":fmt,"route":route,"revision":5,"generation":2,"active":1}
                stages=[{"run":"fixture","step":step,"state":"done"} for step in expected]
                events=[{"id":f"fixture:g2:5:{step}","run":"fixture","revision":5,"title":"Stage completed","detail":"test","created":now.isoformat()} for step in expected]
                actual=plan_updates(events,[run],stages,approved)
                self.assertEqual([(e["event_id"],e["context"]["stage"]) for e in actual],
                                 [(f"fixture:g2:5:{step}",name) for step,name in expected.items()])
                self.assertTrue(all(e["kind"]=="run_update" for e in actual))
                self.assertTrue(all(e["context"]["status"]=="Completed" for e in actual))

    def test_retired_and_mismatched_schemas_do_not_emit(self):
        now=dt.datetime.now(dt.timezone.utc);approved=(now-dt.timedelta(minutes=2)).isoformat()
        run={"run":"fixture","topic":"Synthetic","revision":5,"generation":1,"active":1}
        event=lambda step:{"id":f"fixture:5:{step}","run":"fixture","revision":5,"title":"Stage completed","detail":"test","created":now.isoformat()}
        stage=lambda step:{"run":"fixture","step":step,"state":"done"}
        bad=[
            {"version":8,"format":"video"}, {"version":8,"format":"video","route":"wrong"},
            {"version":8,"format":"short","route":"topic"}, {"version":9,"format":"clip","route":"topic"},
            {"version":9,"format":"video"}, {"version":7,"format":"video"},
            {"version":7,"format":"short","route":"topic"}, {"version":6,"format":"clip","route":"reference"},
            {"version":10,"format":"video","route":"reference"}, {"version":"8","format":"video","route":"topic"},
            {"format":"video","route":"topic"}, {}, {"version":6,"format":"video"}, {"version":6,"format":"short"}, {"version":6,"format":"clip"},
        ]
        for fields in bad:
            with self.subTest(fields=fields):
                self.assertEqual(plan_updates([event("09-render-qa"),event("03-production")],
                    [{**run,**fields}],[stage("09-render-qa"),stage("03-production")],approved),[])
        for fields,wrong in (
            ({"version":8,"format":"video","route":"topic"},"04-upload"),
            ({"version":8,"format":"video","route":"reference"},"06-upload"),
            ({"version":9,"format":"clip"},"12-upload"),
        ):
            self.assertEqual(plan_updates([event(wrong)],[{**run,**fields}],[stage(wrong)],approved),[])

    def test_retired_runs_never_generate_forward_notifications(self):
        now=dt.datetime.now(dt.timezone.utc);approved=(now-dt.timedelta(minutes=2)).isoformat()
        run={"run":"old","topic":"Synthetic","revision":3,"generation":1,"active":1}
        stages=[{"run":"old","step":"09-render-qa","state":"done"},{"run":"old","step":"04-script","state":"blocked"}]
        events=[{"run":"old","revision":3,"id":"old:3:09-render-qa","title":"Render completed","created":now.isoformat()},
                {"run":"old","revision":3,"id":"old:3:handoff","title":"Stage · blocked","detail":"Owner · Final approval required","created":now.isoformat()}]
        for fields in ({},{"version":6,"format":"short"},{"version":6,"format":"video"},{"version":6,"format":"clip"}):
            self.assertEqual(plan_updates(events,[{**run,**fields}],stages,approved),[])

    def test_current_blocked_and_owner_review_use_exact_policy(self):
        now=dt.datetime.now(dt.timezone.utc);approved=(now-dt.timedelta(minutes=2)).isoformat()
        run={"run":"fixture","topic":"Synthetic","revision":5,"generation":1,"active":1}
        handoff={"id":"fixture:5:handoff","run":"fixture","revision":5,"title":"Stage · blocked","detail":"Owner","created":now.isoformat()}
        for fields,step,label in (
            ({"version":8,"format":"video","route":"topic"},"04-assembly","Narration review and assembly"),
            ({"version":8,"format":"video","route":"reference"},"03-production","Narration review, assembly and render"),
            ({"version":9,"format":"clip"},"01-autoclip","AutoClip"),
        ):
            actual=plan_updates([handoff],[{**run,**fields}],[{"run":"fixture","step":step,"state":"blocked"}],approved)
            self.assertEqual(actual[0]["context"]["stage"],label)
            self.assertEqual(actual[0]["context"]["status"],"Blocked")
        clip={**run,"version":9,"format":"clip","approval_final":"pending"}
        self.assertEqual(plan_updates([{**handoff,"detail":"Owner · Choose rendering backend"}],[clip],[],approved),[])
        result=plan_updates([{**handoff,"detail":"Owner · Final approval required"}],[clip],[],approved)
        self.assertEqual(result[0]["kind"],"owner_review")
        self.assertEqual(result[0]["context"]["stage"],"Final review")
        result=plan_updates([{**handoff,"detail":"Owner · Topic approval required"}],[{**clip,"approval_topic":"pending"}],[],approved)
        self.assertEqual(result[0]["context"]["stage"],"Source and rights")
        clip["approval_final"]="approved"
        self.assertEqual(plan_updates([{**handoff,"detail":"Owner · Final approval required"}],[clip],[],approved),[])


class LoginProvider:
    def __init__(self):
        self.db=sqlite3.connect(":memory:");self.db.row_factory=sqlite3.Row
        for p in sorted((Path(__file__).parent.parent/"migrations").glob("*.sql")):self.db.executescript(p.read_text())
        self.now=dt.datetime.now(dt.timezone.utc)
        self.approved=(self.now-dt.timedelta(hours=1)).isoformat()
        self.roster=[{"id":"googledrive_a","email":"a@example.test","active":True,"private":True},{"id":"googledrive_b","email":"b@example.test","active":True,"private":True}]
        self.mails=[];self.fail=False;self.sender="project@example.test";self.calls=[];self.queries=[]
        for p in self.roster:
            self.db.execute("INSERT INTO drive_profiles(id,email,label,payload,updated,active) VALUES(?,?,?,?,?,1)",(p["id"],p["email"],"fixture","{}",self.now.isoformat()))
            self.db.execute("INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)",(p["id"],p["email"],"fixture-verifier","fixture-folder","fixture-key",self.now.isoformat()))
            self.db.execute("INSERT INTO project_mail_events(event_key,profile,recipient,kind,template_version,status,created,updated) VALUES(?,?,?,'welcome',1,'sent',?,?)",("welcome-"+p["id"],p["id"],p["email"],self.now.isoformat(),self.now.isoformat()))
        self.db.execute("INSERT INTO workspace(id,payload,updated) VALUES('workflow',?,?)",('{"runs":[]}',self.now.isoformat()))
        self.db.execute("INSERT INTO workspace(id,payload,updated) VALUES('drive_roster','{}',?)",(self.now.isoformat(),))
        self.db.commit()
    def event(self,i,p=None,created=None,recipient=None):
        p=p or self.roster[0];at=(created or self.now-dt.timedelta(minutes=1)).isoformat();ref=f"pm-{i:024x}"
        self.db.execute("INSERT INTO project_mail_events(event_key,profile,recipient,kind,template_version,status,created,updated) VALUES(?,?,?,'drive_login',1,'pending',?,?)",(ref,p["id"],recipient or p["email"],at,at));self.db.commit()
        return ref,at
    def call(self,slug,args,account):
        self.calls.append(slug)
        if slug=="CLOUDFLARE_EXECUTE_D1_QUERY":
            with self.db:
                cur=self.db.execute(args["sql"],args.get("params",[]))
                rows=[dict(x) for x in cur]
            self.queries.append((args["sql"],len(rows)))
            return {"success":True,"result":[{"success":True,"results":rows,"meta":{"changes":max(0,cur.rowcount)}}]}
        if slug=="GMAIL_GET_PROFILE":return {"emailAddress":self.sender}
        if slug=="GMAIL_SEND_EMAIL":
            self.mails.append(args)
            if self.fail:raise RuntimeError("lost provider acceptance")
            return {"id":"fixture-message-"+str(len(self.mails))}
        raise AssertionError(slug)
    def schedule(self,**overrides):
        args=dict(roster=self.roster,sender_email="project@example.test",sender_account="fixture-mailbox",approved_at=self.approved,owner_approved=True,login_owner_approved=True,login_approved_at=self.approved,login_sender_email="project@example.test",invoke=self.call,cf_account="fixture",account_id="fixture",database_id="fixture")
        args.update(overrides)
        return scheduled_notifications(**args)
    def status(self,ref):
        return self.db.execute("SELECT status FROM project_mail_events WHERE event_key=?",(ref,)).fetchone()[0]

class LoginNotificationTests(unittest.TestCase):

    def test_scheduled_workspace_route_loaded_and_deduplicated(self):
        p=LoginProvider()
        created=(p.now-dt.timedelta(minutes=2)).isoformat()
        run={"run":"fixture-v8","topic":"Synthetic","revision":5,"version":8,"format":"video","route":"reference","steps":{"03-production":{"state":"done"}}}
        p.db.execute("UPDATE workspace SET payload=? WHERE id='workflow'",(json.dumps({"runs":[run]}),))
        p.db.execute("INSERT INTO run_lifecycle VALUES(?,?,?,?)",(run["run"],1,1,p.now.isoformat()))
        event_id=run["run"]+":5:03-production"
        p.db.execute("INSERT INTO handoffs VALUES(?,?,?,?,?,?)",(event_id,run["run"],5,"Production completed","Owner",created))
        p.db.commit()
        self.assertEqual(len(p.schedule(login_owner_approved=False)),2)
        self.assertEqual(len(p.mails),2) # fake in-memory provider only
        self.assertTrue(all("Narration review, assembly and render" in m["body"] for m in p.mails))
        self.assertTrue(any("json_extract(r.value,'$.route') route" in q for q,_ in p.queries))
        expected={ "pm-"+hashlib.sha256(f"1\0run_update\0{event_id}\0{row['id']}".encode()).hexdigest()[:24] for row in p.roster }
        self.assertEqual({x[0] for x in p.db.execute("SELECT event_key FROM project_mail_events WHERE kind='run_update' AND status='sent'")},expected)
        self.assertEqual(p.schedule(login_owner_approved=False),[])
        self.assertEqual(len(p.mails),2)
    def test_scheduled_separate_approval_cutoff_limits_and_dedupe(self):
        p=LoginProvider()
        old,_=p.event(1,created=p.now-dt.timedelta(hours=2))
        wrong,_=p.event(2,recipient="b@example.test")
        a=[p.event(i)[0] for i in range(3,7)]
        b,_=p.event(7,p.roster[1])
        p.schedule(login_owner_approved=False);self.assertEqual(len(p.mails),0)
        p.schedule(login_approved_at=None);self.assertEqual(len(p.mails),0)
        p.schedule(login_sender_email="wrong@example.test");self.assertEqual(len(p.mails),0)
        p.sender="other@example.test";p.schedule();self.assertEqual(len(p.mails),0)
        p.sender="project@example.test";jobs=p.schedule()
        self.assertEqual(len(p.mails),4)
        self.assertEqual(sum(x["recipient_email"]=="a@example.test" for x in p.mails),3)
        self.assertEqual(sum(x["recipient_email"]=="b@example.test" for x in p.mails),1)
        self.assertTrue(all(x["from_email"]=="project@example.test" and x["is_html"] for x in p.mails))
        self.assertTrue(all("<table" in x["body"] and "Successful Drive authentication" in x["body"] for x in p.mails))
        self.assertEqual(p.status(b),"sent");self.assertEqual(p.status(old),"cancelled");self.assertEqual(p.status(wrong),"pending")
        p.schedule();self.assertEqual(len(p.mails),5);p.schedule();self.assertEqual(len(p.mails),5)
        self.assertTrue(all(p.status(ref)=="sent" for ref in a))
    def test_idle_twelve_recipient_cycle_uses_one_scoped_login_read(self):
        p=LoginProvider()
        # Native Drive's supported roster bound is twelve; all registered and
        # welcomed, no runs, rotations or pending events.
        for i in range(10):
            row={"id":f"googledrive_fixture{i}","email":f"fixture{i}@example.test","active":True,"private":True}
            p.roster.append(row)
            p.db.execute("INSERT INTO drive_profiles(id,email,label,payload,updated,active) VALUES(?,?,?,?,?,1)",(row["id"],row["email"],"fixture","{}",p.now.isoformat()))
            p.db.execute("INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)",(row["id"],row["email"],"fixture","root","key",p.now.isoformat()))
            p.db.execute("INSERT INTO project_mail_events(event_key,profile,recipient,kind,template_version,status,created,updated) VALUES(?,?,?,'welcome',1,'sent',?,?)",("welcome-"+row["id"],row["id"],row["email"],p.now.isoformat(),p.now.isoformat()))
        p.db.commit()
        self.assertEqual(p.schedule(),[])
        self.assertEqual(p.calls,["CLOUDFLARE_EXECUTE_D1_QUERY"]*6)
        self.assertEqual(sum("ROW_NUMBER()" in q for q,_ in p.queries),1)
        self.assertFalse(any("FROM handoffs" in q or "LIMIT 500" in q and "SELECT event_key,status" in q for q,_ in p.queries))
        self.assertEqual(p.mails,[])
        # Old code used seven base reads, one age sweep and 12 recipient reads.
        print("Idle 12-recipient notification fixture: 20 -> 6 D1 provider calls; zero Gmail calls.")

    def test_exact_journal_lookup_retains_handled_events_beyond_recent_window(self):
        p=LoginProvider()
        created=(p.now-dt.timedelta(minutes=40)).isoformat()
        event_id="fixture-run:2:05-render"
        run={"run":"fixture-run","topic":"Synthetic","revision":2,"version":8,"format":"video","route":"topic","steps":{"05-render":{"state":"done"}}}
        p.db.execute("UPDATE workspace SET payload=? WHERE id='workflow'",(json.dumps({"runs":[run]}),))
        p.db.execute("INSERT INTO run_lifecycle VALUES('fixture-run',1,1,?)",(p.now.isoformat(),))
        p.db.execute("INSERT INTO handoffs VALUES(?,?,?,?,?,?)",(event_id,"fixture-run",2,"Render completed","ChatGPT",created))
        for row,status in zip(p.roster,("sent","uncertain")):
            ref="pm-"+hashlib.sha256(f"1\0run_update\0{event_id}\0{row['id']}".encode()).hexdigest()[:24]
            p.db.execute("INSERT INTO project_mail_events(event_key,profile,recipient,kind,template_version,status,created,updated) VALUES(?,?,?,'run_update',1,?,?,?)",
                         (ref,row["id"],row["email"],status,created,created))
        # Leave both relevant references outside the old 500-most-recent scan.
        for i in range(501):
            p.db.execute("INSERT INTO project_mail_events(event_key,profile,recipient,kind,template_version,status,created,updated) VALUES(?,?,?,'run_update',1,'sent',?,?)",
                         (f"unrelated-{i}","external-fixture","unrelated@example.test",p.now.isoformat(),p.now.isoformat()))
        p.db.commit()
        self.assertEqual(p.schedule(),[])
        self.assertEqual(p.calls,["CLOUDFLARE_EXECUTE_D1_QUERY"]*9)
        matches=[n for q,n in p.queries if "WHERE event_key IN (SELECT value FROM json_each(" in q]
        self.assertEqual(matches,[2])
        self.assertEqual(p.mails,[])
        self.assertFalse(any("WHERE event_key=?" in q for q,_ in p.queries))
        print("Crowded journal fixture: exact two relevant references instead of 500 unrelated rows; no repeated delivery verification or Gmail.")

    def test_inactive_shared_ambiguous_stale_and_uncertain_no_resend(self):
        p=LoginProvider();ref,_=p.event(1)
        p.schedule(roster=[{**p.roster[0],"private":False},p.roster[1]]);self.assertEqual(len(p.mails),0)
        p.schedule(roster=[{**p.roster[0],"active":False},p.roster[1]]);self.assertEqual(len(p.mails),0)
        p.schedule(roster=p.roster+[{"id":"duplicate","email":"a@example.test","active":True,"private":False}]);self.assertEqual(len(p.mails),0)
        p.db.execute("UPDATE workspace SET updated=? WHERE id='drive_roster'",((p.now-dt.timedelta(minutes=71)).isoformat(),));p.db.commit()
        p.schedule();self.assertEqual(len(p.mails),0)
        p.db.execute("UPDATE workspace SET updated=? WHERE id='drive_roster'",(p.now.isoformat(),))
        p.db.execute("UPDATE drive_profiles SET active=0 WHERE id='googledrive_a'");p.db.commit()
        p.schedule();self.assertEqual(len(p.mails),0)
        p.db.execute("UPDATE drive_profiles SET active=1 WHERE id='googledrive_a'");p.db.commit()
        p.fail=True;p.schedule();self.assertEqual(p.status(ref),"uncertain")
        p.schedule();self.assertEqual(len(p.mails),1)
    def test_direct_delivery_cannot_fabricate_or_retarget_login(self):
        p=LoginProvider();ref,at=p.event(1)
        args=dict(kind="drive_login",event_id=ref,profile="googledrive_a",context={"authenticated_at":at},roster=p.roster,sender_email="project@example.test",sender_account="fixture-mailbox",owner_approved=True,allowed_kinds={"drive_login"},login_owner_approved=True,login_sender_email="project@example.test",login_approved_at=p.approved,invoke=p.call,cf_account="fixture",account_id="fixture",database_id="fixture")
        self.assertEqual(send_verified_event(**{**args,"event_id":"pm-"+"f"*24})["status"],"invalid_event")
        self.assertEqual(send_verified_event(**{**args,"profile":"googledrive_b"})["status"],"invalid_event")
        self.assertEqual(send_verified_event(**{**args,"login_owner_approved":False})["status"],"not_authorized")
        self.assertEqual(len(p.mails),0)

if __name__=="__main__":unittest.main()
