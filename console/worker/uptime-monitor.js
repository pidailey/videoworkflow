// Owner-scoped, read-only Composio provider observation. The only persisted
// provider information is the explicit public service metrics below.
const ORIGIN='https://backend.composio.dev';
const TOOL='UPTIMEROBOT_GET_MONITORS';
const CACHE='uptime_monitor_v1',LEASE='uptime_monitor_lease_v1',COOLDOWN=300000;
const SERVICES=[
 {service:'console',name:'Pidailey Console',url:'https://console.pidailey.workers.dev/healthz'},
 {service:'workflow',name:'Pidailey Workflow',url:'https://workflow.pidailey.workers.dev/healthz'},
 {service:'house',name:'Pidailey House',url:'https://pidailey.github.io/house/'}
];
const stateMap={0:'paused',1:'pending',2:'up',8:'unknown',9:'down'};
const statuses=new Set(['up','down','paused','pending','unknown']);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const bounded=(n,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max;
const numeric=(v,max)=>{if(typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v))v=Number(v);return bounded(v,max)?v:null};
const observed=(v,now)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v&&Date.parse(v)<=now+5000?v:null;
const unavailable=()=>({status:'unavailable',observedAt:null,stale:true,monitors:[]});
const isoEpoch=(v,now)=>{const n=numeric(v,Math.floor((now+5000)/1000));return Number.isSafeInteger(n)&&n>0?new Date(n*1000).toISOString():null};
async function allowed(authorize){try{return await authorize()===true}catch{return false}}
// Explicit, independent bindings. Activating this monitor must never activate
// the legacy native Drive/Cloudflare account scanner in a shared project.
function credentials(env){
 const key=env.UPTIMEROBOT_COMPOSIO_API_KEY,user=env.UPTIMEROBOT_COMPOSIO_USER_ID,config=env.UPTIMEROBOT_COMPOSIO_AUTH_CONFIG_ID,account=env.UPTIMEROBOT_COMPOSIO_CONNECTION_ID;
 if(typeof key!=='string'||!/^\S{17,4096}$/.test(key)||typeof user!=='string'||!/^\S{1,200}$/.test(user)||typeof config!=='string'||!/^ac_[A-Za-z0-9_-]{1,128}$/.test(config)||typeof account!=='string'||!/^ca_[A-Za-z0-9_-]{1,128}$/.test(account))return null;
 return {key,user,config,account};
}
const accountDigest=async c=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['uptime-account-v1',c.user,c.config,c.account])))),v=>v.toString(16).padStart(2,'0')).join('');
class AccountMismatch extends Error{constructor(){super('provider unavailable')}}

async function json(url,init,fetcher,limit){
 const r=await fetcher(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('provider unavailable');
 const claimed=r.headers.get('content-length');
 if(claimed&&Number(claimed)>limit)throw Error('provider unavailable');
 // Bound actual bytes, including compressed/chunked replies.
 const reader=r.body?.getReader();if(!reader)throw Error('provider unavailable');
 const decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
 try{for(;;){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;if(size>limit)throw Error('provider unavailable');text+=decoder.decode(chunk.value,{stream:true})}text+=decoder.decode();return JSON.parse(text)}finally{try{await reader.cancel()}catch{}}
}
async function account(c,authorize,fetcher){
 const q=new URLSearchParams({toolkit_slugs:'uptimerobot',user_ids:c.user,auth_config_ids:c.config,account_type:'PRIVATE',limit:'100'});
 const d=await json(ORIGIN+'/api/v3/connected_accounts?'+q,{headers:{'x-api-key':c.key}},fetcher,262144);
 if(!await allowed(authorize))return null;
 // Require the exact configured account, not the first or newest connection.
 // The PRIVATE query is authoritative; reject contradictory account metadata.
 // No additional page/call or fallback account on unavailable metadata.
 if(!Array.isArray(d?.items)||d.items.length>100||d.next_cursor)throw new AccountMismatch();
 const seen=new Set();let matched=null;
 for(const x of d.items){
  if(!x||x.user_id!==c.user||x.toolkit?.slug!=='uptimerobot'||x.auth_config?.id!==c.config||Object.hasOwn(x.auth_config,'is_disabled')&&x.auth_config.is_disabled!==false||[x.account_type,x.experimental?.account_type].some(v=>v!==undefined&&String(v).toUpperCase()!=='PRIVATE')||typeof x.id!=='string'||!/^ca_[A-Za-z0-9_-]{1,128}$/.test(x.id)||seen.has(x.id))throw new AccountMismatch();
  seen.add(x.id);
  if(x.id===c.account&&String(x.status).toLowerCase()==='active'&&(x.is_disabled===undefined||x.is_disabled===false))matched=x.id;
 }
 if(!matched)throw new AccountMismatch();
 return matched;
}
function project(d,now){
 if(d?.stat!=='ok'||!Array.isArray(d.monitors)||d.monitors.length>100||!d.pagination||d.pagination.offset!==0||d.pagination.total!==d.monitors.length)throw Error('provider unavailable');
 const monitors=[];
 for(const s of SERVICES){
  const matches=d.monitors.filter(m=>m&&m.url===s.url&&m.friendly_name===s.name);
  if(matches.length>1)throw Error('provider unavailable');
  if(!matches.length)continue;
  const m=matches[0];if(Number(m.interval)!==300||Number(m.type)!==1)throw Error('provider unavailable');
  const code=numeric(m.status,9),status=Number.isSafeInteger(code)&&Object.hasOwn(stateMap,code)?stateMap[code]:'unknown';
  const ratios=typeof m.custom_uptime_ratio==='string'?m.custom_uptime_ratio.split('-'):[]; 
  const live=status==='up'||status==='down';
  const uptime7d=live&&ratios.length===2?numeric(ratios[0],100):null;
  const uptime30d=live&&ratios.length===2?numeric(ratios[1],100):null;
  let responseMs=null,lastIncidentAt=null,lastIncidentState=null;
  if(m.response_times!==undefined&&(!Array.isArray(m.response_times)||m.response_times.length>1))throw Error('provider unavailable');
  if(live&&m.response_times?.length&&isoEpoch(m.response_times[0]?.datetime,now))responseMs=numeric(m.response_times[0]?.value,300000);
  if(m.logs!==undefined&&(!Array.isArray(m.logs)||m.logs.length>21))throw Error('provider unavailable');
  for(const l of m.logs||[]){
   const kind=numeric(l?.type,2)===1?'down':numeric(l?.type,2)===2?'up':null,at=isoEpoch(l?.datetime,now);
   if(kind&&at&&(lastIncidentAt===null||at>lastIncidentAt)){lastIncidentAt=at;lastIncidentState=kind}
  }
  monitors.push({service:s.service,status,intervalSeconds:300,uptime7d,uptime30d,responseMs,lastIncidentAt,lastIncidentState});
 }
 if(!monitors.length)throw Error('provider unavailable');
 return {status:'ok',observedAt:new Date(now).toISOString(),stale:false,monitors};
}
function saved(row,now,binding){
 try{
  if(typeof row?.payload!=='string'||row.payload.length>4096)return null;
  const envelope=JSON.parse(row.payload),at=observed(row.updated,now);
  if(!exact(envelope,['binding','observation'])||envelope.binding!==binding)return null;
  const d=envelope.observation;
  if(!exact(d,['status','observedAt','stale','monitors'])||d.status!=='ok'||!at||d.observedAt!==at||d.stale!==false||!Array.isArray(d.monitors)||!d.monitors.length||d.monitors.length>3)return null;
  const seen=new Set();
  for(const m of d.monitors){
   if(!exact(m,['service','status','intervalSeconds','uptime7d','uptime30d','responseMs','lastIncidentAt','lastIncidentState'])||!SERVICES.some(s=>s.service===m.service)||seen.has(m.service)||!statuses.has(m.status)||m.intervalSeconds!==300||![m.uptime7d,m.uptime30d].every(n=>n===null||bounded(n,100))||m.responseMs!==null&&!bounded(m.responseMs,300000))return null;
   if((m.status==='pending'||m.status==='unknown'||m.status==='paused')&&[m.uptime7d,m.uptime30d,m.responseMs].some(n=>n!==null))return null;
   if(m.lastIncidentAt===null?m.lastIncidentState!==null:!observed(m.lastIncidentAt,now)||!['up','down'].includes(m.lastIncidentState))return null;
   seen.add(m.service);
  }
  return {...d,stale:now-Date.parse(at)>=COOLDOWN};
 }catch{return null}
}
const read=(db,key)=>db.prepare('SELECT payload,updated FROM workspace WHERE id=? AND length(payload)<=4096').bind(key).first();
export async function getUptimeMonitor(env,authorize,{fetcher=fetch,now=Date.now}={}){
 if(!await allowed(authorize))return null;
 const db=env.DB,t=now(),c=credentials(env);
 const deliver=async v=>await allowed(authorize)?v:null;
 if(!db||!c)return deliver(unavailable());
 let prior=null,priorRow=null,binding;
 try{binding=await accountDigest(c);priorRow=await read(db,CACHE);prior=saved(priorRow,t,binding)}catch{return deliver(unavailable())}
 if(prior&&!prior.stale)return deliver(prior);
 try{
  // Persist cooldown before any external call, atomically across isolates.
  if(!await allowed(authorize))return null;
  const token=crypto.randomUUID(),stamp=new Date(t).toISOString(),cutoff=new Date(t-COOLDOWN).toISOString();
  const got=await db.prepare("INSERT INTO workspace(id,payload,updated) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated WHERE workspace.updated<=?").bind(LEASE,token,stamp,cutoff).run();
  if(got?.meta?.changes!==1){const current=saved(await read(db,CACHE),now(),binding);return deliver(current||prior||unavailable())}
  if(!await allowed(authorize))return null;
  let chosen;
  try{chosen=await account(c,authorize,fetcher)}catch(e){
   if(!(e instanceof AccountMismatch))throw e;
   if(!await allowed(authorize))return null;
   // A provider-confirmed identity mismatch invalidates the same-source cache.
   // An unrelated new account or stale worker cannot delete a newer snapshot.
   if(prior)try{await db.prepare('DELETE FROM workspace WHERE id=? AND payload=? AND updated=? AND EXISTS(SELECT 1 FROM workspace WHERE id=? AND payload=? AND updated=?)').bind(CACHE,priorRow.payload,priorRow.updated,LEASE,token,stamp).run()}catch{}
   return deliver(unavailable());
  }
  if(!chosen||!await allowed(authorize))return null;
  const wrapper=await json(ORIGIN+'/api/v3.1/tools/execute/'+TOOL,{method:'POST',headers:{'x-api-key':c.key,'content-type':'application/json'},body:JSON.stringify({connected_account_id:chosen,user_id:c.user,arguments:{limit:50,offset:0,logs:1,alert_contacts:0,response_times:1,response_times_limit:1,custom_uptime_ratios:'7-30'}})},fetcher,262144);
  if(!await allowed(authorize))return null;
  if(wrapper?.successful!==true)throw Error('provider unavailable');
  const current=project(wrapper.data,now());
  if(!await allowed(authorize))return null;
  const result=await db.prepare("INSERT INTO workspace(id,payload,updated) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM workspace WHERE id=? AND payload=? AND updated=?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated WHERE workspace.updated<=excluded.updated").bind(CACHE,JSON.stringify({binding,observation:current}),current.observedAt,LEASE,token,stamp).run();
  if(result?.meta?.changes!==1)return deliver(saved(await read(db,CACHE),now(),binding)||prior||unavailable());
  return deliver(current);
 }catch{return deliver(prior||unavailable())}
}
