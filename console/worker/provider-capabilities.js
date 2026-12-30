// Fixed API Monitor capability projection. No provider requests, credentials,
// identity fields, billing assumptions, or caller-supplied measurement writes.
const REGISTRY_MAX=16384, AGE=24*3600000, REGISTRY_AGE=26*3600000;
const MAX_COUNT=1e12;
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=MAX_COUNT?x:null;
const canonicalTime=(value,now)=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))return null;
 const ms=Date.parse(value);if(!Number.isFinite(ms)||ms>now+5000)return null;
 const at=new Date(ms).toISOString();return at===(value.includes('.')?value:value.slice(0,-1)+'.000Z')?at:null
};
const validMetric=x=>count(x)!==null;
const anyNumbers=(v,fields)=>!!v&&fields.some(k=>validMetric(v[k]));
const providers=[
 ['cloudflare','cloudflare','Verified Workers and D1 observations are not available.'],
 ['oracle-cloud',null,'No authorized OCI tenancy-monitoring source is configured.'],
 ['auth0','auth0','No verified Auth0 management API usage or health observation is available.'],
 ['neon','neon','The configured database integration does not provide verified Neon management API usage.'],
 ['github','github','No verified GitHub OAuth rate-limit observation is available.'],
 ['gitlab','gitlab','No verified GitLab project API usage or health observation is available.'],
 ['pypi',null,'No verified PyPI release or download observation is saved.'],
 ['composio',null,'No verified Composio dashboard usage observation is available.'],
 ['google-cloud',null,'Project-scoped Google Cloud API quota telemetry is not configured.'],
 ['google-analytics','google_analytics','No verified Google Analytics reporting or API usage observation is available.'],
 ['hugging-face','hugging_face','No verified Hugging Face API usage or inference observation is available.'],
 ['instagram','instagram','No verified Instagram API usage or content analytics observation is available.'],
 ['sentry','sentry','No verified Sentry project usage or error observation is available.'],
 ['tiktok','tiktok','No verified TikTok API usage or content analytics observation is available.'],
 ['youtube','youtube','No verified project-scoped YouTube API quota source is configured.'],
 ['vidiq',null,'No verified vidIQ credit-balance observation is available.'],
 ['goatcounter',null,'Pageview collection is not a verified authenticated analytics read.'],
 ['uptimerobot','uptimerobot','No verified UptimeRobot monitor or account usage observation is saved.'],
 ['discord','discordbot','No verified Discord project delivery activity or API quota observation is available.'],
 ['discord-user','discord','No verified Discord user API usage observation is available.'],
 ['google-drive','googledrive','No verified Drive storage-quota observation is available.'],
 ['gmail','gmail','No verified project mail delivery observation or Gmail API quota source is available.'],
 ['google-sheets','googlesheets','Project quota telemetry is not configured for Google Sheets.'],
 ['google-calendar','googlecalendar','Project quota telemetry is not configured for Google Calendar.'],
 ['google-docs','googledocs','Project quota telemetry is not configured for Google Docs.'],
 ['vidiq-mcp','vidiq_mcp','No independent vidIQ MCP usage observation is saved.']
];
// Single fixed registry allowlist, shared by saved capability cards,
// Composio's independently verified usage breakdown and reliability.
export const REGISTRY_TOOLKITS=Object.freeze({github:'GitHub',googledrive:'Google Drive',cloudflare:'Cloudflare',youtube:'YouTube',gmail:'Gmail',googlesheets:'Google Sheets',googlecalendar:'Google Calendar',googledocs:'Google Docs',discordbot:'Discord Bot',vidiq_mcp:'vidIQ MCP',uptimerobot:'UptimeRobot',auth0:'Auth0',gitlab:'GitLab',google_analytics:'Google Analytics',hugging_face:'Hugging Face',instagram:'Instagram',neon:'Neon',sentry:'Sentry',tiktok:'TikTok',discord:'Discord'});
const registryKeys=new Set(Object.keys(REGISTRY_TOOLKITS));
function registry(row,now){
 try{
  if(typeof row?.registryPayload!=='string'||row.registryPayload.length>REGISTRY_MAX)return null;
  const v=JSON.parse(row.registryPayload),at=canonicalTime(v?.observedAt,now);
  if(v?.schema!==1||!at||canonicalTime(row.registryUpdated,now)!==at||!Array.isArray(v.items)||v.items.length>100)return null;
  const items=new Map();
  for(const x of v.items){
   if(!registryKeys.has(x?.toolkit))continue;
   if(items.has(x.toolkit)){items.set(x.toolkit,{status:'unknown',privateAccounts:null});continue}
   const n=count(x.privateAccounts),s=x.status;
   const status=s==='connected'&&n>0&&n<=100?'connected':s==='not_connected'&&n===0?'not_connected':'unknown';
   items.set(x.toolkit,{status,privateAccounts:status==='unknown'?null:n});
  }
  return {at,stale:now-Date.parse(at)>REGISTRY_AGE,items};
 }catch{return null}
}
// Same validation used by the owner-only reliability projection, retaining
// only exact known toolkit labels and bounded private-account counts.
export function projectProviderRegistry(row,now=Date.now()){
 const r=registry(row,now);
 return {observedAt:r?.at||null,stale:!r||r.stale,source:'Composio connected-account metadata (not a provider health or billing check)',items:Object.entries(REGISTRY_TOOLKITS).map(([toolkit,label])=>({toolkit,label,...(r?.items.get(toolkit)||{status:'unknown',privateAccounts:null})}))}
}
function activity(source,period,at,metrics){
 if(!Object.values(metrics).every(validMetric))return null;
 return {source,period,observedAt:at,metrics};
}
const mailFields=['accepted','pending','sending','uncertain','cancelled'];
const discordFields=['accepted','pending','sending','uncertain','failed','cancelled'];
const localMetrics=(row,prefix,fields)=>Object.fromEntries(fields.map(k=>[k,row?.[prefix+'_'+k]]));
const total=values=>Object.values(values).reduce((sum,v)=>sum+v,0);
const saved=(row,now,maxAge)=>{const at=canonicalTime(row?.observedAt,now);return at?{status:row.stale===true||now-Date.parse(at)>=maxAge?'stale':'observed',observedAt:at}:null};
function coverage(id,v,local,now){
 if(id==='cloudflare'){
  const c=v.cloudflare,at=canonicalTime(c?.checkedAt,now);
  if(c?.status==='ok'&&at&&(anyNumbers(c.workers?.today,['requests','errors','subrequests'])||anyNumbers(c.workers?.last24h,['requests','errors','subrequests'])||anyNumbers(c.d1,['count','storageBytes'])||Array.isArray(c.d1?.days)&&c.d1.days.some(x=>anyNumbers(x,['rowsRead','rowsWritten','readQueries','writeQueries']))))
   return {status:now-Date.parse(at)>=70*60000?'stale':'observed',observedAt:at,reason:'Saved Workers and D1 telemetry; published limits are not a billing-plan check.'};
 }
 if(id==='composio'){
  const c=v.composioUsage,entry=c?.accounts?.some(x=>anyNumbers(x,['toolCallsTotal','walletBalanceUsdCents','chargedLast30DaysUsdCents'])||anyNumbers(x.platform,['last7DaysToolCalls','monthlyToolCallLimit']));
  if(c?.source==='dashboard_observation'&&entry){const p=saved(c,now,AGE);if(p)return {...p,reason:'Saved dashboard usage and billing scope; not live tool-call metering.'}}
 }
 const p=v.providerObservations;
 if(id==='github'||id==='vidiq'){
  const x=p?.[id];if(x&&['observed','stale'].includes(x.status)){const s=saved(x,now,6*3600000);if(s)return {...s,reason:id==='github'?'Observed OAuth rate-limit windows; not cumulative API calls.':'Observed vidIQ credit balance; not MCP call usage.'}}
 }
 if(id==='google-drive'){
  const x=v.driveProviderObservations||p?.drive;if(x&&(['observed','stale'].includes(x.status)||x.source==='drive_storage_quota_verified'&&Array.isArray(x.accounts)&&x.accounts.some(a=>a.status==='observed'))){const s=saved(x,now,6*3600000);if(s)return {...s,reason:'Reported per-account storage quota; not Google Drive API request usage.'}}
 }
 if(id==='gmail'&&local.mail)return {status:'observed',observedAt:local.mail.observedAt,activity:local.mail,reason:'Project mail delivery journal: accepted means Gmail accepted the request, not inbox delivery or API quota.'};
 if(id==='discord'&&local.discord)return {status:'observed',observedAt:local.discord.observedAt,activity:local.discord,reason:'Project Discord notification journal; not Discord API quota or live health.'};
 if(id==='youtube'&&local.youtube)return {status:now-Date.parse(local.youtube.observedAt)>=AGE?'stale':'observed',observedAt:local.youtube.observedAt,activity:local.youtube,reason:'Saved content analytics (ingestion timestamp); not YouTube API quota or live monitoring.'};
 return null
}
export function projectProviderCapabilities(projections={},row=null,now=Date.now()){
 const reg=registry(row,now),local={},stamp=new Date(now).toISOString();
 // A successful empty local journal is meaningful only with independently
 // observed connection/configuration. Otherwise do not imply provider usage.
 const mail=localMetrics(row,'mail',mailFields);
 if(Object.values(mail).every(validMetric)&&(total(mail)>0||reg?.items.get('gmail')?.status==='connected'&&!reg.stale))local.mail=activity('pidailey_mail_delivery_journal','last_30_days',stamp,mail);
 const discord=localMetrics(row,'discord',discordFields);
 if(Object.values(discord).every(validMetric)&&(total(discord)>0||row?.discordConfigured===1))local.discord=activity('pidailey_discord_delivery_journal','last_30_days',stamp,discord);
 const yAt=canonicalTime(row?.youtubeUpdated,now),views=count(row?.youtubeViews),videosObserved=count(row?.youtubeVideos);
 if(yAt&&row?.youtubeStatus==='ok'&&views!==null&&videosObserved!==null&&videosObserved>0&&videosObserved<=10000)local.youtube=activity('saved_youtube_analytics','saved_content_observation',yAt,{views,videosObserved});
 return {schema:1,items:providers.map(([id,toolkit,reason])=>{
  const metric=coverage(id,projections,local,now);
  const connectionStatus=toolkit&&reg?(reg.items.get(toolkit)?.status||'unknown'):'unknown';
  return {id,status:metric?.status||'unavailable',reason:metric?.reason||reason,observedAt:metric?.observedAt||null,
   connectionStatus,connectionObservedAt:toolkit&&reg?reg.at:null,connectionStale:!!(toolkit&&reg&&reg.stale),
   ...(metric?.activity?{activity:metric.activity}:{})};
 })};
}
// One bounded, read-only supplement query per authorized snapshot. Only
// aggregates are selected; no message IDs, account selectors, channel IDs,
// raw analytics/video rows or credentials. Connection and owner-only content
// projections are opt-in to preserve their prior authorization scopes.
export async function readProviderCapabilitySupplement(db,{connections=false,delivery=false,youtube=false}={},now=Date.now()){
 if(!connections&&!delivery&&!youtube)return null;
 const fields=[],bindings=[];
 if(connections){
  fields.push("(SELECT payload FROM workspace WHERE id='provider_registry' AND length(payload)<=16384) registryPayload",
              "(SELECT updated FROM workspace WHERE id='provider_registry' AND length(payload)<=16384) registryUpdated");
 }
 // Use conditional aggregate subqueries grouped by status rather than expose
 // event bodies. The outer row is one projection, not one call per provider.
 const ctes=[];
 if(delivery){
  const statusFields=(fields,accepted,prefix)=>fields.map(k=>"COALESCE(SUM(status='"+(k==='accepted'?accepted:k)+"'),0) "+prefix+'_'+k).join(',');
  ctes.push("mail AS (SELECT "+statusFields(mailFields,'sent','mail')+" FROM project_mail_events WHERE updated>=?)");
  bindings.push(new Date(now-30*86400000).toISOString());
  ctes.push("discord AS (SELECT "+statusFields(discordFields,'accepted','discord')+" FROM discord_notice_outbox WHERE created>=?)");
  bindings.push(Math.floor((now-30*86400000)/1000));
  fields.push(...mailFields.map(k=>'(SELECT mail_'+k+' FROM mail) mail_'+k),
   ...discordFields.map(k=>'(SELECT discord_'+k+' FROM discord) discord_'+k),
   "EXISTS(SELECT 1 FROM discord_notification_config WHERE id=1 AND enabled=1 AND guild_id IS NOT NULL AND channel_id IS NOT NULL) discordConfigured");
 }
 if(youtube){
  ctes.push("youtube AS (SELECT updated,CASE WHEN json_valid(payload) AND length(payload)<=500000 THEN json_extract(payload,'$.status') END status,CASE WHEN json_valid(payload) AND length(payload)<=500000 THEN json_extract(payload,'$.views') END views,CASE WHEN json_valid(payload) AND length(payload)<=500000 THEN CASE WHEN json_type(payload,'$.videos')='array' THEN json_array_length(payload,'$.videos') END END videos FROM analytics_history ORDER BY updated DESC LIMIT 1)");
  fields.push("(SELECT updated FROM youtube) youtubeUpdated","(SELECT status FROM youtube) youtubeStatus","(SELECT views FROM youtube) youtubeViews","(SELECT videos FROM youtube) youtubeVideos");
 }
 try{
  const q=db.prepare((ctes.length?'WITH '+ctes.join(',')+' ':'')+'SELECT '+fields.join(','));
  return await (bindings.length?q.bind(...bindings):q).first()||null
 }catch{return null}
}
