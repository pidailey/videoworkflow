import {EVENT,HOOK_URL} from './composio-drive-webhook.js';
const API='https://backend.composio.dev/api/v3.1/webhook_subscriptions';
const exact=s=>s&&typeof s.id==='string'&&/^[A-Za-z0-9_-]{3,200}$/.test(s.id)&&s.webhook_url===HOOK_URL&&s.version==='V3'&&Array.isArray(s.enabled_events)&&s.enabled_events.length===1&&s.enabled_events[0]===EVENT&&typeof s.secret==='string'&&s.secret.length>=16&&s.secret.length<=2048;
// Server-only helper, never mount directly as an HTTP route. Caller must bind
// isSetupAuthorized() to durable, one-time explicit owner-approved setup intent and
// persistSecret() to sealed private Portal storage; never pass through client-controlled endpoint or project.
export async function bootstrapDriveHook({apiKey,isSetupAuthorized,persistSecret,withSetupLease,claimCreateIntent,fetcher=fetch}){
 const safe={status:'blocked'};
 if(typeof apiKey!=='string'||apiKey.length<16||typeof isSetupAuthorized!=='function'||typeof persistSecret!=='function'||typeof withSetupLease!=='function'||typeof claimCreateIntent!=='function'||!await isSetupAuthorized())return safe;
 try{return await withSetupLease(async()=>{
  if(!await isSetupAuthorized())return safe;
  const request=async(path='',method='GET',body)=>{
   const r=await fetcher(API+path,{method,headers:{'x-api-key':apiKey,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw Error('Provider setup unavailable');
   const reader=r.body?.getReader();if(!reader)throw Error('Provider setup unavailable');let data='',bytes=0;const decoder=new TextDecoder('utf-8',{fatal:true});while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536){await reader.cancel();throw Error('Provider setup unavailable')}data+=decoder.decode(value,{stream:true})}data+=decoder.decode();return {status:r.status,data:JSON.parse(data)};
  };
  const list=async()=>{const r=await request('?limit=50');const a=r.data;if(r.status!==200||!Array.isArray(a.items)||a.items.length>50||a.next_cursor||a.total_items!==undefined&&a.total_items!==a.items.length)throw Error('Provider setup unavailable');return a.items};
  let existing=await list();let created=false;
  if(existing.length&&(existing.length!==1||!exact(existing[0])))return {status:'conflict'};
  if(!existing.length){
   const types=(await request('/event_types')).data;if(!Array.isArray(types.items)||!types.items.some(x=>x.event_type===EVENT&&Array.isArray(x.supported_versions)&&x.supported_versions.includes('V3')))return {status:'unsupported'};
   if(!await isSetupAuthorized())return safe;
   if(!await claimCreateIntent())return {status:'uncertain'};
   // Single POST only. If ambiguous, no retry; recover by list on next
   // explicitly authorized setup. A 409 never overwrites a different URL.
   const result=await request('','POST',{webhook_url:HOOK_URL,enabled_events:[EVENT],version:'V3'});if(result.status!==201||!exact(result.data))return {status:'uncertain'};
   existing=await list();if(existing.length!==1||!exact(existing[0])||existing[0].id!==result.data.id||existing[0].secret!==result.data.secret)return {status:'uncertain'};created=true;
  }
  if(!await isSetupAuthorized())return safe;
  await persistSecret(existing[0].secret);return {status:'ready',created};
 })}catch{return {status:'uncertain'}}
}
