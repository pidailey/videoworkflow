// Canonical API-monitor presentation used by Console and Workflow. Keep the mirrors byte-identical.
// Inputs are validated server-side projections; all rendered observation strings are escaped.
export function createApiMonitorPresentation({infra,esc,fmt,pill,stat,monitorBadge,nfmt,bytesfmt,observed,monitorAccess,technicalWrite,canPoll}){
function usagePeriod(v){return v==='current_billing_period'?'Current billing period':v==='lifetime'?'Lifetime':v==='last_7_days'?'Last 7 days':v==='last_30_days'?'Last 30 days':'Period not reported'}
function composioUsagePanel(usage,title='Composio usage & billing'){
 const stamp=typeof usage?.observedAt==='string'?Date.parse(usage.observedAt):NaN,age=Date.now()-stamp;
 const valid=usage?.source==='dashboard_observation'&&Number.isFinite(stamp)&&age>=-300000;
 if(!valid)return '<p class="meta">No verified Composio billing observation is available yet.</p>';
 const count=v=>Number.isSafeInteger(v)&&v>=0?nfmt(v):'Unavailable',usd=v=>Number.isSafeInteger(v)&&v>=0?'USD '+(v/100).toFixed(2):'Unavailable',period=usagePeriod(usage.toolCallsPeriod),stale=usage.stale===true||age>86400000;
 const p=usage.platform;
 let body='<div class="row"><p class="meta">Source: Composio dashboard observation · '+esc(new Date(stamp).toISOString())+'</p>'+monitorBadge(stale?'warn':'neutral',stale?'Observation stale':'Observation recent')+'</div><div class="cf-metrics">'+stat(count(usage.toolCallsTotal),'Total tool calls')+stat(usd(usage.walletBalanceUsdCents),'Wallet balance (USD)')+'</div><p class="small">Total tool calls period: '+esc(period)+'.</p>';
 if(p&&p.plan==='Hobby')body+='<div class="row"><span class="small">Platform plan · separate allowance '+pill('pending','Hobby')+'</span>'+stat(count(p.monthlyToolCallLimit),'Monthly tool-call limit')+'</div>';
 else body+='<p class="small">Platform allowance: not reported.</p>';
 return apiUsageGroup(title,body);
}
function apiUsageGroup(title,body){return '<article class="task"><h3>'+esc(title)+'</h3>'+body+'</article>'}
function cloudflareApiUsage(){
 const s=infra,details='<button data-tab="cloudflare" type="button">Open Resource Monitor</button>';
 if(s?.status!=='ok')return apiUsageGroup('Cloudflare usage','<p class="meta">No verified Cloudflare usage snapshot is available.</p>'+details);
 const today=s.workers?.today||{},day=s.window?.todayUTC,age=Date.now()-Date.parse(s.checkedAt),current=Number.isFinite(age)&&age>=-60000&&age<=45*60000;
 return apiUsageGroup('Cloudflare usage','<div class="row"><p class="meta">UTC day '+esc(day||'not reported')+' · Observed '+esc(fmt(s.checkedAt))+'</p>'+monitorBadge(current?'neutral':'warn',current?'Observation recent':'Observation stale or unverified')+'</div><div class="cf-metrics">'+stat(nfmt(today.requests),'Account UTC-day requests')+stat(nfmt(today.errors),'Account UTC-day errors')+stat(nfmt(today.subrequests),'Account UTC-day subrequests')+'</div>'+details)
}
function ownerProviderObservations(provider=null){
 if(!monitorAccess()||!canPoll())return '';
 const p=infra?.providerObservations,stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):NaN,validTime=v=>Number.isFinite(stamp(v))&&stamp(v)<=Date.now()+5000;
 if(p?.schema!==1||!validTime(p.observedAt))return '';
 const when=v=>validTime(v)?v:'Unavailable',reset=v=>Number.isFinite(stamp(v))?v:'Unavailable',aged=v=>!validTime(v)||Date.now()-stamp(v)>=6*3600000;
 const state=(v,at,until)=>v?.status==='unavailable'?'Unavailable':v?.stale===true||v?.status==='stale'||aged(at)||(Number.isFinite(stamp(until))&&stamp(until)<=Date.now())?'Last observation stale':'Observed';
 const badge=(v,at,until)=>{const text=state(v,at,until);return monitorBadge(text==='Last observation stale'?'warn':'neutral',text)};
 const count=v=>observed(v)?nfmt(v):'Unavailable';
 let out='',g=p.github,q=p.vidiq;
 if((provider===null||provider==='github')&&g?.source==='github_oauth_rate_limit'&&g.period==='current_rate_limit_window'&&validTime(g.observedAt)&&g.buckets&&typeof g.buckets==='object'){
  const families=[['core','Core REST'],['graphql','GraphQL'],['search','Search'],['code_search','Code search']];
  out+=apiUsageGroup('GitHub · API rate windows','<p class="meta">Source: authenticated OAuth rate-limit observation · '+esc(when(g.observedAt))+'</p><p class="small">Saved rate-limit windows, not cumulative API calls.</p>'+families.map(([key,label])=>{const b=g.buckets[key];return '<article class="task"><div class="row"><strong>'+esc(label)+'</strong>'+(b?badge(b,g.observedAt,b.resetAt):pill('warning','Unavailable'))+'</div>'+(b?'<div class="cf-metrics">'+stat(count(b.limit),'Observed window limit')+stat(count(b.used),'Observed window used')+stat(count(b.remaining),'Observed window remaining')+'</div><p class="small">Reset: '+esc(reset(b.resetAt))+(Number.isFinite(stamp(b.resetAt))&&stamp(b.resetAt)<=Date.now()?' · Window reset since observation.':'')+'</p>':'<p class="small">No verified counts for this resource family.</p>')+'</article>'}).join(''));
 }

 if((provider===null||provider==='vidiq')&&q?.source==='vidiq_credit_balance'&&q.period==='current_credit_balance'&&validTime(q.observedAt)&&['limited','unlimited'].includes(q.type)){
  out+=apiUsageGroup('vidIQ · credit balance','<div class="row"><p class="meta">Source: vidIQ credit balance · '+esc(when(q.observedAt))+'</p>'+badge(q,q.observedAt,q.renewableResetsAt)+'</div><div class="cf-metrics">'+stat(q.type==='unlimited'?'Unlimited as reported':count(q.totalCredits),'Credits balance')+stat(count(q.renewableCredits),'Renewable credits')+stat(count(q.maxRenewableCredits),'Renewable credit limit')+stat(count(q.addOnCredits),'Add-on credits')+stat(count(q.maxAddOnCredits),'Add-on credit limit')+'</div><p class="small">Renewable reset: '+esc(reset(q.renewableResetsAt))+(Number.isFinite(stamp(q.renewableResetsAt))&&stamp(q.renewableResetsAt)<=Date.now()?' · Renewal passed since observation.':'')+' · Credits are not API request counts or billing plan inference.</p>');
 }
 return out
}
function driveProviderQuota(){
 if(!monitorAccess()||!canPoll())return '';
 const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):NaN,validTime=v=>Number.isFinite(stamp(v))&&stamp(v)<=Date.now()+5000;
 const valid=(d,source)=>d?.source===source&&d.period==='point_in_time'&&validTime(d.observedAt)&&Array.isArray(d.accounts)&&d.accounts.length>0&&d.accounts.length<=20&&d.accounts.every(a=>a&&typeof a.id==='string'&&/^drive-(?:[1-9]|1[0-9]|20)$/.test(a.id)&&validTime(a.observedAt))&&new Set(d.accounts.map(a=>a.id)).size===d.accounts.length;
 const verified=infra?.driveProviderObservations,paired=valid(verified,'drive_storage_quota_verified'),historic=monitorAccess()&&infra?.providerObservations?.schema===1&&validTime(infra.providerObservations.observedAt)?infra.providerObservations.drive:null;
 const d=paired?verified:valid(historic,'drive_storage_quota')?historic:null;if(!d)return '';
 const email=a=>technicalWrite()&&paired&&a.stale===false&&a.status==='observed'&&Date.now()-stamp(a.observedAt)<6*3600000&&typeof a.email==='string'&&a.email.length<=254&&/^[A-Za-z0-9_%+-]+(?:[.][A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}$/.test(a.email)?a.email:'';
 const duplicates=new Set(),seen=new Set();for(const a of d.accounts){const e=email(a).toLowerCase();if(e&&seen.has(e))duplicates.add(e);seen.add(e)}
 const bytes=v=>observed(v)?bytesfmt(v):'Unavailable';
 return apiUsageGroup('Google Drive · storage quota','<p class="meta">Source: '+(paired?'verified Drive account and storage-quota observation':'Drive storage-quota observation')+' · per account, point in time</p><p class="small">Reported storage usage is not API usage. '+(paired?'Account observations remain separate.':'Historical numeric observations; account identity unavailable.')+'</p>'+d.accounts.map(a=>{const e=email(a),old=a.stale===true||a.status==='stale'||Date.now()-stamp(a.observedAt)>=6*3600000,unavailable=a.status==='unavailable',label=e&&!duplicates.has(e.toLowerCase())?e:'Drive account '+a.id.slice(6);return '<article class="task"><div class="row"><strong>'+esc(label)+'</strong>'+monitorBadge(unavailable?'neutral':old?'warn':'neutral',unavailable?'Unavailable':old?'Last observation stale':'Observed')+'</div><p class="small">Observed '+esc(a.observedAt)+'</p><div class="cf-metrics">'+stat(bytes(a.limitBytes),'Storage limit')+stat(bytes(a.usageBytes),'Storage usage')+stat(bytes(a.usageInDriveBytes),'Usage in Drive')+stat(bytes(a.usageInDriveTrashBytes),'Usage in Drive trash')+'</div></article>'}).join(''));
}

 function composioAccounts(){const usage=infra?.composioUsage;
 const accounts=usage?.source==='dashboard_observation'&&typeof usage.observedAt==='string'&&Number.isFinite(Date.parse(usage.observedAt))&&Date.now()-Date.parse(usage.observedAt)>=-300000&&Array.isArray(usage.accounts)?usage.accounts:null;
 const safe=accounts!==null&&accounts.length>0&&accounts.length<=20&&accounts.every(a=>a&&typeof a.id==='string'&&/^account-(?:[1-9]|1[0-9]|20)$/.test(a.id))&&new Set(accounts.map(a=>a.id)).size===accounts.length;
 let accountStats='';if(safe){const ids=canPoll()&&technicalWrite()&&Array.isArray(infra?.composioAccountIdentities)?infra.composioAccountIdentities:[];for(const a of accounts){const match=ids.filter(i=>i?.id===a.id&&typeof i.email==='string'&&i.email.length<=254),email=match.length===1?match[0].email:'';accountStats+=composioUsagePanel({...a,source:'dashboard_observation'},'Composio · Account '+a.id.slice(8)+(email?' · '+email:''))}}
 else accountStats=composioUsagePanel(null);
 return accountStats;
 }
 function providerCapability(id,label=''){
  const capabilities=infra?.providerCapabilities;
  const items=capabilities?.schema===1&&Array.isArray(capabilities.items)?capabilities.items:Array.isArray(capabilities)?capabilities:[];
  if(items.length>40)return '';
  const rows=items.filter(r=>r?.id===id);
  if(rows.length!==1)return '';
  const x=rows[0],state={observed:'Observed',stale:'Last observation stale',unavailable:'Unavailable'};
  if(!Object.hasOwn(state,x.status))return '';
  const connection={connected:'Connection reported',not_connected:'Not connected',unknown:'Connection unknown'};
  const reason=x.status==='unavailable'&&typeof x.reason==='string'&&x.reason.length<=250?x.reason:'';
  const connectionText=Object.hasOwn(connection,x.connectionStatus)?connection[x.connectionStatus]+(x.connectionStale?' · last observation stale':''):'';
  const observation=typeof x.observedAt==='string'&&Number.isFinite(Date.parse(x.observedAt))?'Observed '+fmt(x.observedAt):'';
  const activitySpecs={gmail:['pidailey_mail_delivery_journal','last_30_days','Local project mail delivery · last 30 days',['accepted','pending','sending','uncertain','cancelled']],discord:['pidailey_discord_delivery_journal','last_30_days','Local project Discord delivery · last 30 days',['accepted','pending','sending','uncertain','failed','cancelled']],youtube:['saved_youtube_analytics','saved_content_observation','Saved YouTube content observation',['views','videosObserved']]};
  const spec=activitySpecs[id],a=x.activity,counts=a?.metrics,labels={accepted:'Accepted',pending:'Pending',sending:'Sending',uncertain:'Uncertain',cancelled:'Cancelled',failed:'Failed',views:'Views',videosObserved:'Videos observed'};
  const activity=spec&&a?.source===spec[0]&&a.period===spec[1]&&typeof a.observedAt==='string'&&Number.isFinite(Date.parse(a.observedAt))&&counts&&typeof counts==='object'&&Object.keys(counts).length===spec[3].length&&spec[3].every(k=>Number.isSafeInteger(counts[k])&&counts[k]>=0)?'<article class="task"><h3>'+esc(spec[2])+'</h3><p class="meta">Observed '+esc(fmt(a.observedAt))+' · not API quota.</p><div class="cf-metrics">'+spec[3].map(k=>stat(nfmt(counts[k]),labels[k])).join('')+'</div></article>':'';
  return '<div class="provider-capability">'+(label?'<strong>'+esc(label)+'</strong>':'')+monitorBadge(x.status==='stale'?'warn':'neutral',state[x.status])+(connectionText?'<p class="meta">'+esc(connectionText)+'</p>':'')+(observation?'<p class="meta">'+esc(observation)+'</p>':'')+(reason?'<p class="meta">'+esc(reason)+'</p>':'')+'</div>'+activity
 }
 function providerPanels(discord=''){
  if(!monitorAccess())return {};
  const metrics={'cloudflare':cloudflareApiUsage(),'github':ownerProviderObservations('github'),'composio':'<h3>Composio usage &amp; billing</h3>'+composioAccounts(),'google-drive':driveProviderQuota(),'vidiq':ownerProviderObservations('vidiq'),'discord':discord};
  const out={};
  for(const id of ['cloudflare','oracle-cloud','neon','github','gitlab','pypi','composio','google-cloud','google-drive','gmail','google-analytics','hugging-face','instagram','sentry','tiktok','youtube','vidiq','goatcounter','uptimerobot','discord','auth0']){
   let detail=providerCapability(id),sub='';
   if(id==='google-cloud')for(const [k,label] of [['google-sheets','Google Sheets'],['google-calendar','Google Calendar'],['google-docs','Google Docs']])sub+=providerCapability(k,label);
   if(id==='vidiq')sub+=providerCapability('vidiq-mcp','vidIQ MCP');
   if(id==='discord')sub+=providerCapability('discord-user','Discord user');
   out[id]=detail+sub+(metrics[id]||(!detail&&!sub?'<p class="meta">No verified observation available.</p>':''));
  }
  return out
 }
 return {apiUsageGroup,composioUsagePanel,cloudflareApiUsage,ownerProviderObservations,driveProviderQuota,composioAccounts,providerPanels};
}
