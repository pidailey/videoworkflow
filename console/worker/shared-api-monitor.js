// Cross-worker scope: previously validated saved numeric observations only.
// No account identity, billing, connection selector, credentials, or provider calls.
import {projectProviderObservations,PROVIDER_OBSERVATIONS_ROW,PROVIDER_OBSERVATIONS_MAX_BYTES} from './provider-observations.js';
import {projectComposioUsage} from './composio-observations.js';
export async function sharedApiMonitor(db){
 const [providerRow,composioRow]=await Promise.all([
  db.prepare("SELECT payload,updated FROM workspace WHERE id=? AND length(payload)<=?").bind(PROVIDER_OBSERVATIONS_ROW,PROVIDER_OBSERVATIONS_MAX_BYTES).first(),
  db.prepare("SELECT payload,updated FROM workspace WHERE id='composio_usage' AND length(payload)<=16384").first()
 ]);
 const provider=projectProviderObservations(providerRow),composio=projectComposioUsage(composioRow),rows=[];
 const add=(source,metric,account,value,at,state,period)=>{if(value!==null&&value!==undefined)rows.push({source,metric,account,value,observedAt:at,state,period})};
 if(provider?.github)for(const [bucket,b] of Object.entries(provider.github.buckets))if(b)for(const metric of ['limit','used','remaining'])add('github',bucket+'_'+metric,0,b[metric],provider.github.observedAt,b.status,'current_rate_limit_window');
 if(provider?.drive)for(const [i,a] of provider.drive.accounts.entries())for(const metric of ['limitBytes','usageBytes','usageInDriveBytes','usageInDriveTrashBytes'])add('drive',metric,i+1,a[metric],a.observedAt,a.status,'point_in_time');
 if(provider?.vidiq){const a=provider.vidiq;for(const metric of ['totalCredits','renewableCredits','addOnCredits'])add('vidiq',metric,0,a[metric],a.observedAt,a.status,'current_credit_balance')}
 if(composio)for(const [i,a] of composio.accounts.entries()){
  const state=a.stale?'stale':'observed';
  add('composio','toolCallsTotal',i+1,a.toolCallsTotal,a.observedAt,state,a.toolCallsPeriod||'dashboard_total_period_unspecified');
  if(a.platform){add('composio','monthlyToolCallLimit',i+1,a.platform.monthlyToolCallLimit,a.observedAt,state,'monthly_limit');add('composio','last7DaysToolCalls',i+1,a.platform.last7DaysToolCalls,a.observedAt,state,'last_7_days')}
 }
 return rows.length?{status:'ok',rows}:{status:'pending',rows:[]};
}
