// Saved observations, shared by the existing Console and restricted Workflow monitor.
const parse=(s,fallback=null)=>{try{return JSON.parse(s)}catch{return fallback}};
const isTime=t=>typeof t==='string'&&Number.isFinite(Date.parse(t));
export const REGISTRY_TOOLKITS={github:'GitHub',googledrive:'Google Drive',cloudflare:'Cloudflare',youtube:'YouTube',gmail:'Gmail',googlesheets:'Google Sheets',googlecalendar:'Google Calendar',googledocs:'Google Docs',discordbot:'Discord Bot',vidiq_mcp:'vidIQ MCP',uptimerobot:'UptimeRobot'};
const COMPOSIO_PERIODS=new Set(['dashboard_total_period_unspecified','current_billing_period','lifetime','last_30_days','last_7_days']);
const COMPOSIO_OBSERVATION_MAX_AGE=24*3600000;
const usageNumber=v=>Number.isSafeInteger(v)&&v>=0&&v<=1e12?v:null;
export function observationTime(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v)||!isTime(v))return null;
 const canonical=new Date(v).toISOString();return canonical===(v.includes('.')?v:v.slice(0,-1)+'.000Z')?canonical:null;
}
function observedBreakdown(value,kind='provider'){
 if(!Array.isArray(value)||!value.length||value.length>20)return null;
 const out=[],seen=new Set();for(const x of value){
  const provider=x?.provider,tool=x?.tool,connectionAlias=x?.connectionAlias,calls=usageNumber(x?.toolCalls),period=COMPOSIO_PERIODS.has(x?.period)?x.period:null;
  if(typeof provider!=='string'||!Object.hasOwn(REGISTRY_TOOLKITS,provider)||calls===null)return null;
  if(kind==='tool'&&(typeof tool!=='string'||tool.length>80||!(/^[A-Z][A-Z0-9_]*$/).test(tool)||!tool.startsWith(provider.toUpperCase()+'_')||tool===provider.toUpperCase()+'_'))return null;
  if(kind==='connection'&&(typeof connectionAlias!=='string'||!(/^connection-(?:[1-9]|1[0-9]|20)$/).test(connectionAlias)))return null;
  const key=kind==='tool'?provider+'|'+tool:kind==='connection'?provider+'|'+connectionAlias:provider;if(seen.has(key))return null;seen.add(key);
  const row={provider,toolCalls:calls,period};
  if(kind==='tool')row.tool=tool;if(kind==='connection')row.connectionAlias=connectionAlias;out.push(row);
 }
 return out;
}
function observedAccount(a){
 if(!a||typeof a.id!=='string'||!(/^account-(?:[1-9]|1[0-9]|20)$/).test(a.id))return null;
 const observedAt=observationTime(a.observedAt);if(!observedAt||Date.parse(observedAt)>Date.now()+5000)return null;
 const toolCallsTotal=usageNumber(a.toolCallsTotal),result={
  id:a.id,observedAt,stale:Date.now()-Date.parse(observedAt)>COMPOSIO_OBSERVATION_MAX_AGE,
  toolCallsTotal,toolCallsPeriod:toolCallsTotal!==null&&COMPOSIO_PERIODS.has(a.toolCallsPeriod)?a.toolCallsPeriod:null,
  walletBalanceUsdCents:usageNumber(a.walletBalanceUsdCents),chargedLast30DaysUsdCents:usageNumber(a.chargedLast30DaysUsdCents),
  quotaRemaining:null,providerBreakdown:observedBreakdown(a.providerBreakdown),toolBreakdown:observedBreakdown(a.toolBreakdown,'tool'),connectionBreakdown:observedBreakdown(a.connectionBreakdown,'connection')
 };
 if(a.platform?.plan==='Hobby')result.platform={plan:'Hobby',monthlyToolCallLimit:usageNumber(a.platform.monthlyToolCallLimit),last7DaysToolCalls:usageNumber(a.platform.last7DaysToolCalls)};
 return result;
}
export function projectComposioUsage(row){
 try{
  const s=typeof row?.payload==='string'&&row.payload.length<=16384?parse(row.payload,null):null;
  const observedAt=observationTime(s?.observedAt),storedAt=observationTime(row?.updated);
  if(s?.schema!==2||s.source!=='dashboard_observation'||!observedAt||storedAt!==observedAt||!Array.isArray(s.accounts)||!s.accounts.length||s.accounts.length>20)return null;
  const accounts=s.accounts.map(observedAccount);
  if(accounts.some(a=>!a)||new Set(accounts.map(a=>a.id)).size!==accounts.length||accounts.map(a=>a.observedAt).sort().at(-1)!==observedAt)return null;
  // Account observations are independent; never infer a global total or
  // combine separate For You and Platform scopes into a fabricated quota.
  return {source:'dashboard_observation',observedAt,stale:accounts.some(a=>a.stale),accounts};
 }catch{return null} // Optional observation failure must not hide Cloudflare data.
}
