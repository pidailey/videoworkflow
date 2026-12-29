import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {getUptimeMonitor} from '../worker/uptime-monitor.js';
const sql=new DatabaseSync(':memory:');
sql.exec('CREATE TABLE workspace(id TEXT PRIMARY KEY,payload TEXT NOT NULL,updated TEXT NOT NULL)');
const db={prepare(q){return {bind(...args){return {first:async()=>sql.prepare(q).get(...args)||null,run:async()=>({meta:{changes:Number(sql.prepare(q).run(...args).changes)}})}}}}};
const env={DB:db,COMPOSIO_API_KEY:'synthetic-key-not-a-credential',COMPOSIO_USER_ID:'synthetic-owner'};
let now=Date.parse('2026-12-30T03:00:00.000Z'),calls=[],can=true,fail=false,hold=null,roster=null,intercept;
const auth=async()=>can,opt={now:()=>now,fetcher:async (url,req)=>{
 calls.push(url);assert.equal(req.redirect,'error');assert.equal(req.cache,'no-store');
 if(intercept)intercept(url);
 if(url.includes('connected_accounts')){
  const u=new URL(url);
  assert.equal(u.origin,'https://backend.composio.dev');assert.equal(u.searchParams.get('toolkit_slugs'),'uptimerobot');assert.equal(u.searchParams.get('user_ids'),env.COMPOSIO_USER_ID);assert.equal(u.searchParams.get('account_type'),'PRIVATE');
  if(hold)await hold;
  return Response.json(roster||{items:[{id:'ca_synthetic',user_id:env.COMPOSIO_USER_ID,toolkit:{slug:'uptimerobot'},account_type:'PRIVATE',status:'ACTIVE',is_disabled:false}]});
 }
 assert.equal(url,'https://backend.composio.dev/api/v3.1/tools/execute/UPTIMEROBOT_GET_MONITORS');
 assert.deepEqual(JSON.parse(req.body),{connected_account_id:'ca_synthetic',user_id:env.COMPOSIO_USER_ID,arguments:{limit:50,offset:0,logs:1,alert_contacts:0,response_times:1,response_times_limit:1,custom_uptime_ratios:'7-30'}});
 if(fail)return new Response('bad gateway',{status:502});
 const monitor=(name,url,status)=>({friendly_name:name,url,status,id:'DO_NOT_PERSIST',type:1,interval:300,custom_uptime_ratio:'99.000-99.500',logs:[{type:2,datetime:now/1000-6},{type:1,datetime:now/1000-4,reason:{detail:'PRIVATE'}},{type:0,datetime:now/1000-1}],response_times:[{datetime:now/1000-10,value:113}]});
 return Response.json({successful:true,data:{stat:'ok',pagination:{offset:0,total:4,limit:50},monitors:[
  monitor('Pidailey Console','https://console.pidailey.workers.dev/healthz',2),monitor('Pidailey Workflow','https://workflow.pidailey.workers.dev/healthz',1),
  monitor('Pidailey House','https://pidailey.github.io/house/',9),monitor('PRIVATE','https://unrelated.example/',2)]}});
}};
can=false;assert.equal(await getUptimeMonitor(env,auth,opt),null);assert.equal(calls.length,0);can=true;
let release;hold=new Promise(r=>release=r);const first=getUptimeMonitor(env,auth,opt);
while(!calls.length)await new Promise(r=>setTimeout(r,1));
const contender=await getUptimeMonitor(env,auth,opt);assert.equal(contender.status,'unavailable');assert.equal(calls.length,1);release();
const a=await first;hold=null;assert.equal(a.status,'ok');assert.equal(a.stale,false);assert.deepEqual(a.monitors.map(m=>m.service),['console','workflow','house']);
assert.equal(a.monitors[0].status,'up');assert.equal(a.monitors[1].status,'pending');assert.equal(a.monitors[1].uptime7d,null);assert.equal(a.monitors[2].status,'down');assert.equal(a.monitors[0].uptime7d,99);assert.equal(a.monitors[0].uptime30d,99.5);assert.equal(a.monitors[0].responseMs,113);assert.equal(a.monitors[0].lastIncidentState,'down');
assert(!JSON.stringify(sql.prepare('SELECT * FROM workspace').all()).match(/DO_NOT_PERSIST|PRIVATE|ca_synthetic|synthetic-owner|synthetic-key|unrelated/));
assert.equal(calls.length,2);assert.deepEqual(await getUptimeMonitor(env,auth,opt),a);assert.equal(calls.length,2);
now+=300001;fail=true;const stale=await getUptimeMonitor(env,auth,opt);assert.equal(stale.status,'ok');assert.equal(stale.stale,true);assert.equal(calls.length,4);
assert.equal((await getUptimeMonitor(env,auth,opt)).stale,true);assert.equal(calls.length,4);
now+=300001;fail=false;roster={items:[{id:'ca_synthetic',user_id:env.COMPOSIO_USER_ID,toolkit:{slug:'uptimerobot'},account_type:'PRIVATE',status:'ACTIVE'},{id:'ca_other',user_id:env.COMPOSIO_USER_ID,toolkit:{slug:'uptimerobot'},account_type:'PRIVATE',status:'ACTIVE'}]};assert.equal((await getUptimeMonitor(env,auth,opt)).stale,true);assert.equal(calls.length,5);
now+=300001;roster=null;intercept=v=>{if(v.includes('connected_accounts'))can=false};assert.equal(await getUptimeMonitor(env,auth,opt),null);assert.equal(calls.length,6);
now+=300001;can=true;intercept=v=>{if(v.includes('/execute/'))can=false};assert.equal(await getUptimeMonitor(env,auth,opt),null);assert.equal(calls.length,8);
can=true;now+=300001;intercept=null;const fresh=await getUptimeMonitor(env,auth,opt);assert.equal(fresh.stale,false);assert.equal(calls.length,10);
console.log('PASS exact private account, one tool, allowlisted metrics, pending null, no private persistence, concurrent durable cooldown, cached/stale, provider failure, ambiguous account and auth loss fail closed');
