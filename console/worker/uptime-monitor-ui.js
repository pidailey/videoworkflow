// Standalone browser component, serialized into the authenticated Console.
// A single in-memory cache is shared by the two monitor views; never persists.
export function createUptimeMonitorView({scope,eligible,read,paint,esc,fmt,monitorBadge,now=Date.now,ttl=300000}){
 const labels={console:'Console',workflow:'Workflow',house:'House'},states={up:['up','Up'],down:['down','Down'],paused:['warn','Paused'],pending:['neutral','Pending'],unknown:['neutral','Unknown']};
 let key=null,snapshot=null,checkedAt=null,flight=null,failed=false;
 const time=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=now()+5000&&new Date(Date.parse(v)).toISOString().slice(0,19)===v.slice(0,19)?v:null;
 const number=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?v:null;
 function normalize(v){
  if(!v||!['ok','unavailable'].includes(v.status)||typeof v.stale!=='boolean'||!Array.isArray(v.monitors)||v.monitors.length>3)return null;
  const observedAt=time(v.observedAt);
  if(v.status==='unavailable')return v.monitors.length===0?{status:'unavailable',observedAt,stale:true,monitors:[]}:null;
  if(!observedAt||!v.monitors.length)return null;
  const monitors=[],seen=new Set();
  for(const m of v.monitors){
   if(!m||!Object.hasOwn(labels,m.service)||seen.has(m.service)||!Object.hasOwn(states,m.status)||m.intervalSeconds!==300)return null;
   seen.add(m.service);
   const measured=['up','down'].includes(m.status),incidentAt=time(m.lastIncidentAt),incidentState=['down','up'].includes(m.lastIncidentState)?m.lastIncidentState:null;
   monitors.push({service:m.service,status:m.status,intervalSeconds:300,uptime7d:measured?number(m.uptime7d,100):null,uptime30d:measured?number(m.uptime30d,100):null,responseMs:measured?number(m.responseMs,86400000):null,lastIncidentAt:incidentState?incidentAt:null,lastIncidentState:incidentAt?incidentState:null});
  }
  return {status:'ok',observedAt,stale:v.stale,monitors};
 }
 function cancel(){if(flight){const old=flight;flight=null;old.controller.abort()}}
 function clear(){cancel();key=null;snapshot=null;checkedAt=null;failed=false}
 function sync(){
  const current=scope();
  if(current!==key){clear();key=current}
  if(!current||!eligible())cancel();
  return !!current&&eligible();
 }
 async function update(force=false){
  if(!sync()||flight||(!force&&checkedAt!==null&&now()-checkedAt<ttl))return false;
  const request={key,controller:new AbortController()};flight=request;
  const owns=()=>flight===request&&scope()===request.key&&key===request.key&&eligible();
  paint();
  let timer;
  try{
   const result=await Promise.race([read(request.controller.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{request.controller.abort();reject(Error('Service health read timed out'))},15000)})]);
   if(!owns())return false;
   const normalized=normalize(result?.body);
   if(result?.status!==200||!normalized){snapshot=null;failed=true;return false}
   snapshot=normalized;failed=false;return normalized.status==='ok';
  }catch{if(owns()){snapshot=null;failed=true}return false}
  finally{clearTimeout(timer);if(owns()){flight=null;checkedAt=now();paint()}else if(flight===request){flight=null;request.controller.abort()}}
 }
 function render(){
  if(!scope()||scope()!==key)return '<p class="small">Awaiting service health observations.</p>';
  const value=snapshot,stale=value?.stale===true||!!value?.observedAt&&now()-Date.parse(value.observedAt)>ttl,reading=!!flight;
  const label=reading?'Checking service health…':failed||value?.status==='unavailable'?'Service health unavailable':value?.status==='ok'?(stale?'Saved observation · stale':'Observed '+fmt(value.observedAt)):'Awaiting service health observations';
  const button='<button type="button" data-uptime-refresh '+(reading?'disabled aria-busy="true"':'')+'>Refresh service health</button>';
  let body='<p class="small" role="status">'+esc(label)+'</p>';
  if(value?.status==='ok'){
   if(stale&&value.observedAt)body+='<p class="small">Last observed '+esc(fmt(value.observedAt))+'</p>';
   const pct=v=>v===null?'—':v.toLocaleString(undefined,{maximumFractionDigits:3})+'%';
   const ms=v=>v===null?'—':v.toLocaleString(undefined,{maximumFractionDigits:2})+' ms';
   for(const id of Object.keys(labels)){
    const m=value.monitors.find(x=>x.service===id),[tone,state]=states[m?.status||'unknown'];
    const incident=m?.lastIncidentAt?((m.lastIncidentState==='down'?'Down':'Recovered')+' · '+fmt(m.lastIncidentAt)):'Not reported';
    body+='<article class="task"><div class="row"><strong>'+labels[id]+'</strong>'+monitorBadge(stale?'warn':tone,stale?'Last observed: '+state:state)+'</div><div class="uptime-metrics"><span><small>7-day uptime</small><strong>'+esc(pct(m?.uptime7d??null))+'</strong></span><span><small>30-day uptime</small><strong>'+esc(pct(m?.uptime30d??null))+'</strong></span><span><small>Response</small><strong>'+esc(ms(m?.responseMs??null))+'</strong></span></div><p class="small">Latest incident: '+esc(incident)+'</p></article>';
   }
   body+='<p class="small">UptimeRobot · checks every 5 minutes. Missing or pending observations are not estimated.</p>';
  }
  return body+button;
 }
 return {update,render,sync,cancel,clear};
}
