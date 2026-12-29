// Only fixed aggregate metric names and scalar values cross the named RPC.
// All caller identities and permissions are independently checked by auth.js.
const periods={
 github:['current_rate_limit_window'],
 drive:['point_in_time'],
 vidiq:['current_credit_balance'],
 composio:['dashboard_total_period_unspecified','current_billing_period','lifetime','last_30_days','last_7_days','monthly_limit']
};
const metrics={
 github:['core','graphql','search','code_search'].flatMap(b=>['limit','used','remaining'].map(m=>b+'_'+m)),
 drive:['limitBytes','usageBytes','usageInDriveBytes','usageInDriveTrashBytes'],
 vidiq:['totalCredits','renewableCredits','addOnCredits'],
 composio:['toolCallsTotal','monthlyToolCallLimit','last7DaysToolCalls']
};
export function safeApiMonitor(data){
 if(!data||!['pending','ok'].includes(data.status)||!Array.isArray(data.rows)||data.rows.length>160)return null;
 if(data.status==='pending')return data.rows.length===0?{status:'pending',rows:[]}:null;
 if(!data.rows.length)return null;
 const rows=[],keys=new Set();
 for(const r of data.rows){
  if(!r||!Object.hasOwn(metrics,r.source)||!metrics[r.source].includes(r.metric)||!periods[r.source].includes(r.period)||!['observed','stale'].includes(r.state)||!Number.isSafeInteger(r.value)||r.value<0||r.value>1e15||!Number.isInteger(r.account)||(['github','vidiq'].includes(r.source)?r.account!==0:r.account<1||r.account>20)||typeof r.observedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(r.observedAt)||!Number.isFinite(Date.parse(r.observedAt))||Date.parse(r.observedAt)>Date.now()+5000)return null;
  const key=r.source+'|'+r.account+'|'+r.metric;if(keys.has(key))return null;keys.add(key);
  const {source,metric,account,value,observedAt,state,period}=r;
  rows.push({source,metric,account,value,observedAt,state,period});
 }
 return {status:'ok',rows};
}
