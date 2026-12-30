import {EVENT,HOOK_URL} from './composio-drive-webhook.js';
const API='https://backend.composio.dev/api/v3.1/webhook_subscriptions';
const exact=s=>s&&typeof s.id==='string'&&/^[A-Za-z0-9_-]{3,200}$/.test(s.id)&&s.webhook_url===HOOK_URL&&s.version==='V3'&&Array.isArray(s.enabled_events)&&s.enabled_events.length===1&&s.enabled_events[0]===EVENT;
const validSecret=s=>typeof s==='string'&&s.length>=16&&s.length<=2048;
// Server-only helper, never mount directly as an HTTP route. Caller must bind
// isSetupAuthorized() to durable, one-time explicit owner-approved setup intent and
// persistSecret() to sealed private Portal storage; never pass through client-controlled endpoint or project.
export async function bootstrapDriveHook({apiKey,setupApiKey,authConfig,isSetupAuthorized,persistSecret,loadReceipt=async()=>null,persistReceipt=async(id,secret)=>persistSecret(secret),withSetupLease,claimCreateIntent,fetcher=fetch}){
 const safe={status:'blocked'};
 if(typeof apiKey!=='string'||apiKey.length<16||typeof isSetupAuthorized!=='function'||typeof persistSecret!=='function'||typeof withSetupLease!=='function'||typeof claimCreateIntent!=='function'||!await isSetupAuthorized())return safe;
 try{return await withSetupLease(async()=>{
  if(!await isSetupAuthorized())return safe;
  let key=apiKey;
  const request=async(path='',method='GET',body,base=API)=>{
   const r=await fetcher(base+path,{method,headers:{'x-api-key':key,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!r.ok){const error=Error('Provider setup unavailable');error.status=r.status;throw error}
   const reader=r.body?.getReader();if(!reader)throw Error('Provider setup unavailable');let data='',bytes=0;const decoder=new TextDecoder('utf-8',{fatal:true});while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536){await reader.cancel();throw Error('Provider setup unavailable')}data+=decoder.decode(value,{stream:true})}data+=decoder.decode();return {status:r.status,data:JSON.parse(data)};
  };
  const list=async()=>{const r=await request('?limit=50');const a=r.data;if(r.status!==200||!Array.isArray(a.items)||a.items.length>50||a.next_cursor||a.total_items!==undefined&&a.total_items!==a.items.length)throw Error('Provider setup unavailable');return a.items};
  let existing;let created=false;
  try{existing=await list()}catch(error){
   // A dedicated setup key is permitted only after explicit capability denial
   // on the runtime key, never after an ambiguous POST or transport failure.
   if(![401,403].includes(error.status)||typeof setupApiKey!=='string'||setupApiKey.length<=16||setupApiKey===apiKey||!/^ac_[A-Za-z0-9_-]{1,180}$/.test(authConfig||'')||!await isSetupAuthorized())throw error;
   key=setupApiKey;
   // Exact Auth Config is project-scoped. Independently prove this key can
   // read the same enabled Google Drive config before any webhook access.
   const proof=await request('/'+authConfig,'GET',undefined,'https://backend.composio.dev/api/v3.1/auth_configs');
   if(proof.status!==200||proof.data?.id!==authConfig||proof.data?.toolkit?.slug!=='googledrive'||proof.data?.status!=='ENABLED'||proof.data?.auth_scheme!=='OAUTH2'||proof.data?.is_disabled!==undefined&&proof.data.is_disabled!==false)return {status:'blocked'};
   existing=await list();
  }
  if(existing.length&&(existing.length!==1||!exact(existing[0])))return {status:'conflict'};
  const prior=await loadReceipt();
  if(!existing.length){
   // An already captured secret proves creation reached the provider even if
   // listing is temporarily stale: no new create attempt or replacement.
   if(prior)return {status:'uncertain'};
   const types=(await request('/event_types')).data;if(!Array.isArray(types.items)||!types.items.some(x=>x.event_type===EVENT&&Array.isArray(x.supported_versions)&&x.supported_versions.includes('V3')))return {status:'unsupported'};
   if(!await isSetupAuthorized())return safe;
   if(!await claimCreateIntent())return {status:'uncertain'};
   // Single POST. The secret can be returned only once. Seal it along with
   // the exact subscription ID before *any* subsequent provider read.
   const result=await request('','POST',{webhook_url:HOOK_URL,enabled_events:[EVENT],version:'V3'});if(result.status!==201||!exact(result.data)||!validSecret(result.data.secret))return {status:'uncertain'};
   if(!await isSetupAuthorized())return safe;
   await persistReceipt(result.data.id,result.data.secret);
   existing=await list();if(existing.length!==1||!exact(existing[0])||existing[0].id!==result.data.id||existing[0].secret!=null&&existing[0].secret!==result.data.secret)return {status:'uncertain'};
   if(!await isSetupAuthorized())return safe;
   return {status:'ready',created:true};
  }
  const sub=existing[0];
  if(prior?.id&&prior.id!==sub.id)return {status:'conflict'};
  let secret=sub.secret;
  if(secret==null&&prior?.id===sub.id)secret=prior.secret;
  if(secret==null){
   // Some provider list responses omit the secret, even though GET can
   // expose it. Read the exact ID; don't rotate or accept metadata alone.
   const detail=await request('/'+sub.id);
   if(detail.status!==200||!exact(detail.data)||detail.data.id!==sub.id||!validSecret(detail.data.secret))return {status:'uncertain'};
   secret=detail.data.secret;
  }
  if(!validSecret(secret)||prior&&prior.secret!==secret)return {status:'conflict'};
  if(!await isSetupAuthorized())return safe;
  await persistReceipt(sub.id,secret);return {status:'ready',created:false};
 })}catch{return {status:'uncertain'}}
}
