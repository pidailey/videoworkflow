// Only the explicit public service aliases and observed measures are exposed.
// Shared by the server boundary and serialized browser client; no I/O here.
export function normalizeUptimeMonitor(value){
 const empty=()=>({status:'unavailable',observedAt:null,stale:true,monitors:[]});
 if(!value||typeof value!=='object'||!['ok','unavailable'].includes(value.status)||typeof value.stale!=='boolean')return empty();
 const stamp=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,19)===x.slice(0,19)?x:null;
 if(value.status==='unavailable')return empty();
 const observedAt=stamp(value.observedAt);if(!observedAt||!Array.isArray(value.monitors)||value.monitors.length<1||value.monitors.length>3)return empty();
 const seen=new Set(),monitors=[],num=(x,max)=>x===null||typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=max;
 for(const row of value.monitors){
  if(!row||!['console','workflow','house'].includes(row.service)||seen.has(row.service)||!['up','down','paused','pending','unknown'].includes(row.status)||row.intervalSeconds!==300||!num(row.uptime7d,100)||!num(row.uptime30d,100)||!num(row.responseMs,300000)||!(row.lastIncidentAt===null||stamp(row.lastIncidentAt))||![null,'down','up'].includes(row.lastIncidentState))return empty();
  seen.add(row.service);const measured=['up','down'].includes(row.status);monitors.push({service:row.service,status:row.status,intervalSeconds:300,uptime7d:measured?row.uptime7d:null,uptime30d:measured?row.uptime30d:null,responseMs:measured?row.responseMs:null,lastIncidentAt:row.lastIncidentAt,lastIncidentState:row.lastIncidentAt===null?null:row.lastIncidentState});
 }
 return {status:'ok',observedAt,stale:value.stale,monitors};
}
export function uptimeMonitorMarkup(snapshot,{busy=false}={}){
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const stamp=x=>x&&Number.isFinite(Date.parse(x))?new Date(x).toLocaleString():'Not observed';
 const val=(x,suffix)=>typeof x==='number'&&Number.isFinite(x)?x.toLocaleString(undefined,{maximumFractionDigits:2})+suffix:'—';
 const names={console:'Console',workflow:'Workflow',house:'House'},states={up:'Up',down:'Down',paused:'Paused',pending:'Pending',unknown:'Unknown'};
 const actions='<div class="uptime-summary"><p class="meta" role="status">'+(!snapshot?(busy?'Checking saved uptime observations…':'Awaiting verified uptime observations.') :snapshot.status!=='ok'?'Uptime observations unavailable.':((snapshot.stale||Date.now()-Date.parse(snapshot.observedAt)>=300000)?'Stale observation · ':'Observed · ')+esc(stamp(snapshot.observedAt)))+'</p><button type="button" class="btn" data-uptime-refresh'+(busy?' disabled aria-busy="true"':'')+'>'+(busy?'Checking…':'Refresh uptime')+'</button></div>';
 const rows=(snapshot?.monitors||[]).map(m=>'<article class="uptime-service"><div class="uptime-service-head"><strong>'+esc(names[m.service])+'</strong><span class="uptime-state" data-uptime-state="'+esc(m.status)+'">'+esc(states[m.status])+'</span></div><dl class="uptime-values"><div><dt>7-day uptime</dt><dd>'+esc(val(m.uptime7d,'%'))+'</dd></div><div><dt>30-day uptime</dt><dd>'+esc(val(m.uptime30d,'%'))+'</dd></div><div><dt>Response time</dt><dd>'+esc(val(m.responseMs,' ms'))+'</dd></div><div><dt>Check interval</dt><dd>5 min</dd></div></dl><p class="meta">Last incident: '+esc(m.lastIncidentAt?stamp(m.lastIncidentAt)+(m.lastIncidentState?' · '+states[m.lastIncidentState]:''):'Not observed')+'</p></article>').join('');
 return '<div class="uptime-panel">'+actions+rows+'<p class="meta">Edge reachability only · saved measurements, not internal dependencies.</p></div>';
}
export const uptimeMonitorCss=`.uptime-panel{display:grid;gap:12px;min-width:0}.uptime-summary,.uptime-service-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.uptime-summary p,.uptime-service p{margin:0}.uptime-summary button{min-height:40px}.uptime-service{display:grid;gap:10px;border:1px solid var(--line,#2a2a2a);border-radius:8px;padding:12px;min-width:0}.uptime-state{font-size:12px;color:var(--muted,#aaa)}.uptime-state[data-uptime-state=up]{color:#72d6a0}.uptime-state[data-uptime-state=down]{color:#f08a8a}.uptime-state[data-uptime-state=pending]{color:#ffdf43}.uptime-values{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0}.uptime-values dt{font-size:12px;color:var(--muted,#aaa)}.uptime-values dd{margin:4px 0 0;font-size:15px;overflow-wrap:anywhere}.uptime-health-card{margin:12px 0}.uptime-health-card .uptime-panel{padding:12px}`;
