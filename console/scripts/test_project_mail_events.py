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
        runs=[{"run":"one","topic":"Original","revision":4,"generation":2,"active":1,"approval_final":"pending"}]
        stages=[{"run":"one","step":"09-render-qa","state":"done"},{"run":"one","step":"11-quality-check","state":"done"}]
        events=[
          {"id":"one:g2:3:09-render-qa","run":"one","revision":3,"title":"Render and QA completed","detail":"Muse","created":now},
          {"id":"one:g2:4:handoff","run":"one","revision":4,"title":"Upload · pending","detail":"Claude · Final approval required","created":now},
          {"id":"one:1:09-render-qa","run":"one","revision":1,"title":"Render completed","detail":"Muse","created":now},
          {"id":"deleted:4:handoff","run":"deleted","revision":4,"title":"Upload · blocked","detail":"Claude","created":now},
          {"id":"one:g2:1:handoff","run":"one","revision":1,"title":"Upload · pending","detail":"Claude · Final approval required","created":now},
        ]
        result=plan_updates(events,runs,stages,approved)
        self.assertEqual([x["kind"] for x in result],["owner_review","run_update"])
        self.assertEqual(result[1]["context"]["status"],"Completed")
    def test_v6_significant_stage_labels(self):
        now=dt.datetime.now(dt.timezone.utc)
        runs=[{"run":"one","topic":"Fixture","revision":4,"version":6,"generation":1,"active":1}]
        stage={"run":"one","step":"04-script","state":"done"}
        event={"id":"one:4:04-script","run":"one","revision":4,"title":"Script completed","detail":"Gemini","created":now.isoformat()}
        approved=(now-dt.timedelta(minutes=2)).isoformat()
        self.assertEqual(plan_updates([event],runs,[stage],approved)[0]["context"]["stage"],"Script")
        runs[0]["version"]=5;stage["step"]="04-critic";event["id"]="one:4:04-critic"
        self.assertEqual(plan_updates([event],runs,[stage],approved)[0]["context"]["stage"],"Script review")

    def test_completed_after_reset_and_preapproval_not_mailed(self):
        now=dt.datetime.now(dt.timezone.utc).isoformat();approved=(dt.datetime.now(dt.timezone.utc)-dt.timedelta(minutes=5)).isoformat()
        runs=[{"run":"one","topic":"Original","revision":3,"generation":1,"active":1}]
        stages=[{"run":"one","step":"09-render-qa","state":"pending"}]
        e={"id":"one:2:09-render-qa","run":"one","revision":2,"title":"Render completed","detail":"Muse","created":now}
        self.assertEqual(plan_updates([e],runs,stages,approved),[])
        stages[0]["state"]="done";e["created"]=(dt.datetime.now(dt.timezone.utc)-dt.timedelta(hours=1)).isoformat()
        self.assertEqual(plan_updates([e],runs,stages,approved),[])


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
        event_id="fixture-run:2:09-render-qa"
        run={"run":"fixture-run","topic":"Synthetic","revision":2,"steps":{"09-render-qa":{"state":"done"}}}
        p.db.execute("UPDATE workspace SET payload=? WHERE id='workflow'",(json.dumps({"runs":[run]}),))
        p.db.execute("INSERT INTO run_lifecycle VALUES('fixture-run',1,1,?)",(p.now.isoformat(),))
        p.db.execute("INSERT INTO handoffs VALUES(?,?,?,?,?,?)",(event_id,"fixture-run",2,"Render completed","Muse",created))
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
