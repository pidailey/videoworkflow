import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {getUptimeMonitor} from '../worker/uptime-monitor.js';
const sql=new DatabaseSync(':memory:');
sql.exec('CREATE TABLE workspace(id TEXT PRIMARY KEY,payload TEXT NOT NULL,updated TEXT NOT NULL)');
const db={prepare(q){return {bind(...args){return {first:async()=>sql.prepare(q).get(...args)||null,run:async()=>({meta:{changes:Number(sql.prepare(q).run(...args).changes)}})}}}}};
const env={DB:db,UPTIMEROBOT_COMPOSIO_API_KEY:'synthetic-uptime-key-not-a-credential',UPTIMEROBOT_COMPOSIO_USER_ID:'synthetic-owner',UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID:'ac_synthetic',UPTIMEROBOT_COMPOSIO_CONNECTION_ID:'ca_synthetic'};
// The old generic keys, even if present, never authorize this monitor.
const legacy={DB:db,COMPOSIO_API_KEY:'legacy-trap-key-not-a-credential',COMPOSIO_USER_ID:'legacy-trap-user',CLOUDFLARE_CONNECTION_ID:'cloudflare_trap'};
const connection=(overrides={})=>({id:env.UPTIMEROBOT_COMPOSIO_CONNECTION_ID,user_id:env.UPTIMEROBOT_COMPOSIO_USER_ID,toolkit:{slug:'uptimerobot'},auth_config:{id:env.UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID,is_disabled:false},account_type:'PRIVATE',status:'ACTIVE',is_disabled:false,...overrides});
let now=Date.parse('2026-12-30T03:00:00.000Z'),calls=[],can=true,fail=false,hold=null,roster=null,intercept;
const auth=async()=>can,opt={now:()=>now,fetcher:async (url,req)=>{
 calls.push(url);assert.equal(req.redirect,'error');assert.equal(req.cache,'no-store');assert.equal(req.headers['x-api-key'],env.UPTIMEROBOT_COMPOSIO_API_KEY);
 if(intercept)intercept(url);
 if(url.includes('connected_accounts')){
  const u=new URL(url);
  assert.equal(u.origin,'https://backend.composio.dev');assert.equal(u.searchParams.get('toolkit_slugs'),'uptimerobot');assert.equal(u.searchParams.get('user_ids'),env.UPTIMEROBOT_COMPOSIO_USER_ID);assert.equal(u.searchParams.get('auth_config_ids'),env.UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID);assert.equal(u.searchParams.get('account_type'),'PRIVATE');
  if(hold)await hold;
  return Response.json(roster||{items:[connection({id:'ca_other'}),connection()]});
 }
 assert.equal(url,'https://backend.composio.dev/api/v3.1/tools/execute/UPTIMEROBOT_GET_MONITORS');
 assert.deepEqual(JSON.parse(req.body),{connected_account_id:env.UPTIMEROBOT_COMPOSIO_CONNECTION_ID,user_id:env.UPTIMEROBOT_COMPOSIO_USER_ID,arguments:{limit:50,offset:0,logs:1,alert_contacts:0,response_times:1,response_times_limit:1,custom_uptime_ratios:'7-30'}});
 if(fail)return new Response('bad gateway',{status:502});
 const monitor=(name,url,status)=>({friendly_name:name,url,status,id:'DO_NOT_PERSIST',type:1,interval:300,custom_uptime_ratio:'99.000-99.500',logs:[{type:2,datetime:now/1000-6},{type:1,datetime:now/1000-4,reason:{detail:'PRIVATE'}},{type:0,datetime:now/1000-1}],response_times:[{datetime:now/1000-10,value:113}]});
 return Response.json({successful:true,data:{stat:'ok',pagination:{offset:0,total:4,limit:50},monitors:[
  monitor('Pidailey Console','https://console.pidailey.workers.dev/healthz',2),monitor('Pidailey Workflow','https://workflow.pidailey.workers.dev/healthz',1),
  monitor('Pidailey House','https://pidailey.github.io/house/',9),monitor('PRIVATE','https://unrelated.example/',2)]}});
}};
can=false;assert.equal(await getUptimeMonitor(env,auth,opt),null);assert.equal(calls.length,0);can=true;
assert.equal((await getUptimeMonitor(legacy,auth,opt)).status,'unavailable');
for(const name of ['UPTIMEROBOT_COMPOSIO_API_KEY','UPTIMEROBOT_COMPOSIO_USER_ID','UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID','UPTIMEROBOT_COMPOSIO_CONNECTION_ID'])assert.equal((await getUptimeMonitor({...legacy,...env,[name]:undefined},auth,opt)).status,'unavailable');
for(const bad of [{UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID:'uptimerobot_analytics'},{UPTIMEROBOT_COMPOSIO_CONNECTION_ID:'uptimerobot_legacy_word_id'},{UPTIMEROBOT_COMPOSIO_USER_ID:'   '},{UPTIMEROBOT_COMPOSIO_API_KEY:'bad'}])assert.equal((await getUptimeMonitor({...legacy,...env,...bad},auth,opt)).status,'unavailable');
assert.equal(calls.length,0);assert.equal(sql.prepare('SELECT count(*) AS n FROM workspace').get().n,0);
// Old unbound v1 observations are not reused even if their timestamp is fresh.
const old={status:'ok',observedAt:new Date(now).toISOString(),stale:false,monitors:[{service:'console',status:'up',intervalSeconds:300,uptime7d:42,uptime30d:42,responseMs:42,lastIncidentAt:null,lastIncidentState:null}]};
sql.prepare('INSERT INTO workspace VALUES(?,?,?)').run('uptime_monitor_v1',JSON.stringify(old),old.observedAt);

let release;hold=new Promise(r=>release=r);const first=getUptimeMonitor(env,auth,opt);
while(!calls.length)await new Promise(r=>setTimeout(r,1));
const contender=await getUptimeMonitor(env,auth,opt);assert.equal(contender.status,'unavailable');assert.equal(calls.length,1);release();
const a=await first;hold=null;assert.equal(a.status,'ok');assert.equal(a.stale,false);assert.deepEqual(a.monitors.map(m=>m.service),['console','workflow','house']);
assert.equal(a.monitors[0].status,'up');assert.equal(a.monitors[1].status,'pending');assert.equal(a.monitors[1].uptime7d,null);assert.equal(a.monitors[2].status,'down');assert.equal(a.monitors[0].uptime7d,99);assert.equal(a.monitors[0].uptime30d,99.5);assert.equal(a.monitors[0].responseMs,113);assert.equal(a.monitors[0].lastIncidentState,'down');
assert(!JSON.stringify(sql.prepare('SELECT * FROM workspace').all()).match(/DO_NOT_PERSIST|PRIVATE|ca_synthetic|ca_other|ac_synthetic|synthetic-owner|synthetic-uptime-key|legacy-trap|unrelated/));
assert.equal(calls.length,2);assert.deepEqual(await getUptimeMonitor(env,auth,opt),a);assert.equal(calls.length,2);
// A removed binding or changed account/config/user cannot inherit fresh or
// stale metrics, even during an old shared cooldown. No generic fallback.
assert.equal((await getUptimeMonitor(legacy,auth,opt)).status,'unavailable');
for(const bad of [{UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID:'ac_new'},{UPTIMEROBOT_COMPOSIO_CONNECTION_ID:'ca_new'},{UPTIMEROBOT_COMPOSIO_USER_ID:'different-owner'}])assert.equal((await getUptimeMonitor({...legacy,...env,...bad},auth,opt)).status,'unavailable');
assert.equal(calls.length,2);assert.deepEqual(await getUptimeMonitor(env,auth,opt),a);

now+=300001;fail=true;const stale=await getUptimeMonitor(env,auth,opt);assert.equal(stale.status,'ok');assert.equal(stale.stale,true);assert.equal(calls.length,4);
assert.equal((await getUptimeMonitor(env,auth,opt)).stale,true);assert.equal(calls.length,4);
now+=300001;fail=false;
// Exact identity/config changes are not treated like a transient GET_MONITORS
// failure. Never execute against a wrong/missing/ambiguous/disabled account.
for(const invalid of [
 {items:[connection({id:'ca_other'})]},
 {items:[connection(),connection()]},
 {items:[connection({auth_config:{id:'ac_wrong'}})]},
 {items:[connection({auth_config:{id:env.UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID,is_disabled:true}})]},
 {items:[connection({auth_config:undefined})]},
 {items:[connection({user_id:'wrong-owner'})]},
 {items:[connection({toolkit:{slug:'googledrive'}})]},
 {items:[connection({account_type:'SHARED'})]},
 {items:[connection({account_type:undefined,experimental:{account_type:'SHARED'}})]},
 {items:[connection({is_disabled:true})]},
 {items:[connection({status:'EXPIRED'})]},
 {items:[connection()],next_cursor:'not-complete'},
 {items:null},
]){
 roster=invalid;const before=calls.length;
 assert.equal((await getUptimeMonitor(env,auth,opt)).status,'unavailable');assert.equal(calls.length,before+1);
 assert.equal((await getUptimeMonitor(env,auth,opt)).status,'unavailable');assert.equal(calls.length,before+1);
 now+=300001;
}
// The mismatch clears the previously verified cache; unrelated deployment
// instances cannot see old scope metrics by selecting a different identity.
assert.equal(sql.prepare('SELECT count(*) AS n FROM workspace WHERE id=?').get('uptime_monitor_v1').n,0);
roster=null;intercept=v=>{if(v.includes('connected_accounts'))can=false};let before=calls.length;
assert.equal(await getUptimeMonitor(env,auth,opt),null);assert.equal(calls.length,before+1);
now+=300001;can=true;intercept=v=>{if(v.includes('/execute/'))can=false};before=calls.length;
assert.equal(await getUptimeMonitor(env,auth,opt),null);assert.equal(calls.length,before+2);
can=true;now+=300001;intercept=null;before=calls.length;const fresh=await getUptimeMonitor(env,auth,opt);assert.equal(fresh.stale,false);assert.equal(calls.length,before+2);
// A new configured identity receives a new observation only after exact
// verification; the cached old digest cannot be returned under either scope.
const previous={...env};env.UPTIMEROBOT_COMPOSIO_CONNECTION_ID='ca_reconnected';now+=300001;fail=true;
assert.equal((await getUptimeMonitor(env,auth,opt)).status,'unavailable');
now+=300001;fail=false;assert.equal((await getUptimeMonitor(env,auth,opt)).status,'ok');
assert.equal((await getUptimeMonitor(previous,auth,opt)).status,'unavailable');
console.log('PASS dedicated exact account/config, no generic fallback, allowlisted tool/metrics, pending null, no private persistence, concurrent durable cooldown, scoped cached/stale, provider failure, invalid identity and auth loss fail closed');
