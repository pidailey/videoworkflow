import {currentRun} from './current-run-fixture.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import worker,{processInbox} from '../worker/index.js';
const host='https://console.example.test',sha=n=>n.repeat(40),hookSecret='synthetic-webhook-fixture-credential',snapshotSecret='synthetic-snapshot-fixture-credential';
const run=currentRun({revision:2,assigned:false});
function fixture(action=true){
 const raw=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const DB={prepare(sql){const p=raw.prepare(sql);const bind=(...a)=>({first:async()=>p.get(...a),all:async()=>({results:p.all(...a)}),run:async()=>({meta:p.run(...a)})});return{bind,...bind()}},batch:async items=>{raw.exec('BEGIN');try{let r=[];for(const item of items)r.push(await item.run());raw.exec('COMMIT');return r}catch(e){raw.exec('ROLLBACK');throw e}}};
 return {raw,env:{DB,GITHUB_WEBHOOK_SECRET:hookSecret,...(action?{GITHUB_SNAPSHOT_SECRET:snapshotSecret}:{})},status:id=>raw.prepare('SELECT * FROM sync_inbox WHERE id=?').get(id),runs:()=>JSON.parse(raw.prepare("SELECT payload FROM workspace WHERE id='workflow'").get().payload).runs};
}
let branch=sha('a'),state=run,names=['example'],providerCalls=0,tree=sha('b'),runsTree=sha('c');
const provider=async url=>{
 providerCalls++;const u=new URL(url);
 if(u.hostname==='api.github.com'){if(u.pathname==='/repositories/1510420184')return Response.json({id:1510420184,owner:{id:316597086},full_name:'pidailey/videoworkflow'});
  if(u.pathname.endsWith('/git/ref/heads/main'))return Response.json({ref:'refs/heads/main',object:{sha:branch,type:'commit'}});
  if(u.pathname.endsWith('/git/commits/'+branch))return Response.json({sha:branch,tree:{sha:tree}});
  if(u.pathname.endsWith('/git/trees/'+tree))return Response.json({sha:tree,truncated:false,tree:[{path:'runs',type:'tree',mode:'040000',sha:runsTree}]});
  if(u.pathname.endsWith('/git/trees/'+runsTree))return Response.json({sha:runsTree,truncated:false,tree:names.map(path=>({path,type:'tree',mode:'040000',sha:state?sha(String(state.revision)) :sha('f')}))});
  throw Error('Unexpected GitHub API');
 }
 assert.equal(u.hostname,'raw.githubusercontent.com');assert(u.pathname.includes('/'+branch+'/runs/example/'));
 return Response.json(u.pathname.endsWith('/state.json')?state:{artifacts:[]});
};
const sign=async(secret,body)=>{
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return 'sha256='+Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(body))).toString('hex');
};
const ordinary=(head=branch,changes={})=>({
 repository:{full_name:'pidailey/videoworkflow',id:1510420184,owner:{id:316597086}},ref:'refs/heads/main',
 before:sha('e'),after:head,created:false,deleted:false,forced:false,size:1,head_commit:{id:head},
 commits:[{id:head,added:[],modified:['runs/example/state.json'],removed:[]}],...changes
});
const delivery=n=>'12345678-0000-0000-0000-'+String(n).padStart(12,'0');
async function webhook(f,event,n){
 const body=JSON.stringify(event);
 return worker.fetch(new Request(host+'/hooks/github',{method:'POST',body,headers:{'X-Hub-Signature-256':await sign(hookSecret,body),'X-GitHub-Event':'push','X-GitHub-Delivery':delivery(n)}}),f.env);
}
async function snapshot(f,head,runs,n,observedAt=new Date().toISOString()){
 const body=JSON.stringify({schema:1,repository_id:1510420184,owner_id:316597086,ref:'refs/heads/main',head,observedAt,delivery:'fixture-'+n,sequence:n,runs});
 return worker.fetch(new Request(host+'/hooks/snapshot',{method:'POST',body,headers:{'content-type':'application/json','X-Pidailey-Snapshot-Signature':await sign(snapshotSecret,body)}}),f.env);
}
const priorFetch=globalThis.fetch;globalThis.fetch=provider;
try{
 // The baseline webhook-only current-main proof remains unchanged.
 let f=fixture(false),before=providerCalls;
 assert.equal((await webhook(f,ordinary(),1)).status,202);await processInbox(f.env);
 assert.equal(f.status('github:'+delivery(1)).status,'done');assert.equal(f.runs()[0].revision,2);
 const baseline=providerCalls-before;assert.equal(baseline,7);
 // Only a verified, exact same-head accepted action can suppress a
 // subsequent ordinary duplicate; no provider, no refreshed observation.
 f=fixture(true);before=providerCalls;
 assert.equal((await snapshot(f,branch,[run],1)).status,202);await processInbox(f.env);
 const observed=f.raw.prepare("SELECT payload FROM workspace WHERE id='github_observation'").get().payload;
 assert.equal((await webhook(f,ordinary(),2)).status,202);
 let job=f.status('github:'+delivery(2));assert.equal(job.status,'done');assert.equal(job.attempts,0);
 await processInbox(f.env);assert.equal(f.runs()[0].revision,2);
 assert.equal(f.raw.prepare("SELECT payload FROM workspace WHERE id='github_observation'").get().payload,observed);
 const primary=providerCalls-before;assert.equal(primary,0);
 // A normal webhook that hasn't already been covered is immediately
 // eligible. If both deliveries happen to be queued, the accepted signed
 // source can safely settle the matching, never-attempted duplicate.
 const both=fixture(true);before=providerCalls;
 assert.equal((await webhook(both,ordinary(),7)).status,202);
 job=both.status('github:'+delivery(7));assert.equal(job.status,'pending');assert.equal(job.next_attempt,null);
 assert.equal(JSON.parse(job.payload).github.ordinaryUpdate,true);
 assert.equal((await snapshot(both,branch,[run],1)).status,202);await processInbox(both.env);
 assert.equal(both.status('github:'+delivery(7)).status,'done');assert.equal(both.status('github:'+delivery(7)).attempts,0);
 assert.equal(providerCalls,before);
 // A half-published or corrupted action marker is not evidence, even with
 // a matching observation HEAD and run list.
 const mismatched=fixture(true);assert.equal((await snapshot(mismatched,branch,[run],1)).status,202);await processInbox(mismatched.env);
 mismatched.raw.prepare("UPDATE workspace SET payload=? WHERE id='github_action_observation'").run(JSON.stringify({head:sha('f'),sequence:1,observedAt:new Date().toISOString()}));
 assert.equal((await webhook(mismatched,ordinary(),8)).status,202);
 assert.equal(mismatched.status('github:'+delivery(8)).status,'pending');
 assert.equal(mismatched.status('github:'+delivery(8)).next_attempt,null);
 before=providerCalls;await processInbox(mismatched.env);
 assert.equal(providerCalls-before,7);assert.equal(mismatched.status('github:'+delivery(8)).status,'done');
 // Missing or mismatched accepted action never delays an ordinary webhook:
 // even with the signed publisher configured, process current main now.
 branch=sha('d');tree=sha('e');runsTree=sha('f');state={...run,revision:3};
 assert.equal((await webhook(f,ordinary(),3)).status,202);
 assert.equal(f.status('github:'+delivery(3)).next_attempt,null);
 before=providerCalls;await processInbox(f.env);
 assert.equal(f.status('github:'+delivery(3)).status,'done');assert.equal(f.runs()[0].revision,3);assert.equal(providerCalls-before,7);
 // Deletion, forced and truncated/ambiguous events are never deduped.
 for(const [n,event] of [[4,ordinary(branch,{forced:true})],[5,ordinary(branch,{size:2})],[6,ordinary(branch,{commits:[{id:branch,added:[],modified:[],removed:['runs/example/state.json']}]})]]){
  const x=fixture(true);assert.equal((await webhook(x,event,n)).status,202);
  const j=x.status('github:'+delivery(n));assert.equal(j.next_attempt,null);assert.equal(JSON.parse(j.payload).github.ordinaryUpdate,undefined);x.raw.close();
 }
 // Signed changed-head removal cannot alter lifecycle without independent
 // current-main native proof, but now queues that verification immediately.
 branch=sha('7');tree=sha('8');runsTree=sha('9');names=[];
 before=providerCalls;assert.equal((await snapshot(f,branch,[],2)).status,202);await processInbox(f.env);
 assert.equal(f.status('snapshot:fixture-2').status,'failed');assert.equal(f.runs().length,1);assert.equal(providerCalls,before);
 const removal='native:github:action-removal-'+branch;assert.equal(f.status(removal).status,'pending');
 await processInbox(f.env);assert.equal(f.status(removal).status,'done');assert.equal(f.runs().length,0);assert.equal(providerCalls-before,6);
 // Even a signed deletion (and matching ordinary webhook) respects a stored
 // transient horizon. Action coalescing does not clear transient records.
 const c=fixture(true);branch=sha('a');tree=sha('b');runsTree=sha('c');names=['example'];state=run;
 assert.equal((await snapshot(c,branch,[run],1)).status,202);await processInbox(c.env);
 const t=new Date().toISOString(),until=new Date(Date.now()+3600000).toISOString(),failed='native:github:fixture-cooldown';
 c.raw.prepare("INSERT INTO sync_inbox(id,payload,status,created,updated,next_attempt,failure_kind) VALUES(?,'{}','failed',?,?,?,'transient')").run(failed,t,t,until);
 before=providerCalls;assert.equal((await webhook(c,ordinary(),9)).status,202);
 assert.equal(c.status('github:'+delivery(9)).status,'done');assert.equal(providerCalls,before);
 assert.equal(c.status(failed).next_attempt,until,'duplicate settlement never clears provider cooldown');
 branch=sha('d');tree=sha('e');runsTree=sha('f');names=[];before=providerCalls;
 assert.equal((await snapshot(c,branch,[],2)).status,202);await processInbox(c.env);
 const pending='native:github:action-removal-'+branch;assert.equal(c.status(pending).next_attempt,until);
 await processInbox(c.env);assert.equal(providerCalls,before);assert.equal(c.runs().length,1);assert.equal(c.status(failed).next_attempt,until);
 c.raw.prepare("UPDATE sync_inbox SET next_attempt=? WHERE id IN (?,?)").run('2020-01-01T00:00:00.000Z',failed,pending);
 await processInbox(c.env);assert.equal(c.runs().length,0);assert.equal(providerCalls-before,6);
 console.log('PASS exact already-verified ordinary duplicate: baseline '+baseline+' GitHub reads, covered '+primary+'; immediate unmatched webhook, naturally queued duplicate, forced/ambiguous/deletion native verification and cooldown retained.');
}finally{globalThis.fetch=priorFetch}
