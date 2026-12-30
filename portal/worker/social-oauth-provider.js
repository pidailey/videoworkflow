// Narrow trusted Composio Platform OAuth transport (US deployment). No route,
// generic proxy, provider token access, project/credential writes or logging.
// The caller supplies an authenticated current Pidailey actor, operator-pinned
// project/config/key, fresh verified project callback setting, and durable
// local initiation/callback claims. Never accept these values from the browser.
// Docs: /reference/api-reference/connected-accounts/{postConnectedAccountsLink,
// postConnectedAccountsCompleteAuth,getConnectedAccountsByNanoid,getConnectedAccounts}
// and /reference/api-reference/auth-configs/getAuthConfigsByNanoid.
import {normalizeEmail} from './crypto.js';
import {SOCIAL_CONFIG_NAMES,socialUserId} from './social-account-link.js';
const ORIGIN='https://backend.composio.dev';
const CONNECT_ORIGIN='https://connect.composio.dev';
const BASE='/api/v3.1';
const PROJECT=/^pr_[A-Za-z0-9_-]{1,180}$/;
const CONFIG=/^ac_[A-Za-z0-9_-]{1,180}$/;
const CONNECTION=/^ca_[A-Za-z0-9_-]{1,180}$/;
const ACTOR=/^[A-Za-z0-9_-]{22}$/;
const SHA=/^[a-f0-9]{64}$/;
const MAX_RESPONSE=256000,TIMEOUT_MS=15000;
const PENDING=new Set(['INITIALIZING','INITIATED']);
const denied=()=>Error('Social account connection unavailable or outside verified scope.');
const requireValue=x=>{if(!x)throw denied()};
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const matches=(x,re)=>typeof x==='string'&&re.test(x);
const sha=x=>matches(x,SHA)&&!/^0+$/.test(x);
const print=x=>typeof x==='string'&&/^[!-~]+$/.test(x);
const knownPlatform=x=>typeof x==='string'&&Object.hasOwn(SOCIAL_CONFIG_NAMES,x);
const projectMatches=(x,project)=>[x?.project_id,x?.auth_config?.project_id].every(v=>v===undefined||v===project);
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
function canonicalVerifierUrl(raw){
 if(typeof raw!=='string'||raw.length>400)return false;
 let u;try{u=new URL(raw)}catch{return false}
 return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.pathname==='/api/social-link/callback'&&u.href===raw;
}
// These are opaque provider-issued handles. The URI is never fetched,
// redirected to, persisted raw or included in an error. It only goes in the
// JSON body sent to the fixed complete_auth endpoint.
export function validSocialSessionUri(value){return print(value)&&value.length>=8&&value.length<=4096}
export function validateSocialConnectUrl(raw){
 requireValue(typeof raw==='string'&&raw.length<=512);
 let u;try{u=new URL(raw)}catch{throw denied()}
 // Managed hosted links are documented as connect.composio.dev/link/ln_
 // or /lk_...; keep exact host, path, no appended query or redirect target.
 requireValue(u.origin===CONNECT_ORIGIN&&u.href===raw&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&/^\/link\/(?:ln|lk)_[A-Za-z0-9_-]{1,256}$/.test(u.pathname));
 return u.href;
}
function checkedClock(now){const t=now();requireValue(Number.isSafeInteger(t)&&t>0);return t}
function scopeReady(s,a,now){
 requireValue(obj(s)&&knownPlatform(s.platform)&&matches(s.project,PROJECT)&&matches(s.config,CONFIG)&&print(s.key)&&s.key.length>16&&s.key.length<=1000&&canonicalVerifierUrl(s.verifierUrl));
 requireValue(obj(a)&&matches(a.id,ACTOR)&&a.status==='approved'&&a.access==='full'&&sha(a.owner_ref)&&Number.isSafeInteger(a.revision)&&a.revision>0&&typeof a.email==='string'&&normalizeEmail(a.email)===a.email);
 const t=Math.floor(checkedClock(now)/1000),v=s.verifier;
 requireValue(obj(v)&&v.source==='provider_project_readback'&&v.mode==='composio_deferred_oauth'&&v.enabled===true&&v.project===s.project&&v.url===s.verifierUrl&&Number.isSafeInteger(v.observedAt)&&v.observedAt<=t&&v.observedAt>t-300);
 return t;
}
function accountScope(x,s,a,user){
 requireValue(obj(x)&&x.account_id===a.id&&x.account_revision===a.revision&&x.owner_ref===a.owner_ref&&x.platform===s.platform&&x.project===s.project&&x.config===s.config&&x.user_id===user&&matches(x.connection,CONNECTION));
}
function pendingAttempt(x,s,a,user,t){
 accountScope(x,s,a,user);
 requireValue(x.verifier_url===s.verifierUrl&&sha(x.state_hash)&&sha(x.session_hash)&&Number.isSafeInteger(x.issued)&&x.issued>0&&x.expires===x.issued+600&&t>=x.issued&&t<x.expires&&x.callback_verified_at===null&&x.callback_session_hash===null&&x.callback_receipt===null);
}
function privateModel(x){
 const values=[x?.account_type,x?.experimental?.account_type];
 return values.some(v=>v==='PRIVATE')&&values.every(v=>v===undefined||v==='PRIVATE');
}
function validateAccountShape(x,s,user,connection,status){
 // Authenticated project key scopes reads. A separately verified config ID
 // uniquely pins that project. The GET response may omit deprecated user_id
 // and undocumented project_id; conflicting fields always fail. The exact
 // owner-filtered single list result is required in addition to this GET.
 requireValue(obj(x)&&x.id===connection&&x.toolkit?.slug===s.platform&&x.auth_config?.id===s.config&&x.auth_config.auth_scheme==='OAUTH2'&&x.auth_config.is_disabled===false&&x.is_disabled===false&&x.status===status&&privateModel(x)&&projectMatches(x,s.project)&&[x.user_id].every(v=>v===undefined||v===user)&&[x.authScheme].every(v=>v===undefined||v==='OAUTH2'));
}
async function readJson(response,url,status){
 requireValue(response instanceof Response&&response.status===status&&!response.redirected&&(!response.url||response.url===url)&&response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'&&response.body);
 const length=response.headers.get('content-length');
 requireValue(length===null||(/^\d{1,9}$/.test(length)&&Number(length)<=MAX_RESPONSE));
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',count=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;requireValue(value instanceof Uint8Array&&(count+=value.byteLength)<=MAX_RESPONSE);raw+=decoder.decode(value,{stream:true})}
  raw+=decoder.decode();
  // Fetch may transparently decompress encoded bodies. The bounded actual
  // bytes above are authoritative; compare declared length only unencoded.
  requireValue(length===null||response.headers.has('content-encoding')||count===Number(length));
  const data=JSON.parse(raw);requireValue(obj(data));return data;
 }catch{throw denied()}finally{await reader.cancel().catch(()=>{})}
}
function requestedScopeProjection(detail,list){
 const extract=x=>{const v=x?.requested_scopes;if(v===undefined||v===null)return undefined;requireValue(Array.isArray(v)&&v.length<=128&&v.every(k=>print(k)&&k.length<=200)&&new Set(v).size===v.length);return [...v].sort()};
 const d=extract(detail),l=extract(list);if(d&&l)requireValue(JSON.stringify(d)===JSON.stringify(l));return d;
}
function normalizedAccount(s,user,connection,status,requested){
 // project_id is *our operator-pinned, authenticated config/project scope*,
 // never claimed as a field the provider returned when its schema omits it.
 return {id:connection,project_id:s.project,user_id:user,auth_config:{id:s.config,auth_scheme:'OAUTH2',is_disabled:false},toolkit:{slug:s.platform},status,account_type:'PRIVATE',is_disabled:false,...(requested!==undefined?{requested_scopes:requested}:{})};
}
export function createSocialOAuthProvider({scope,actor,fetcher=fetch,now=Date.now,authorizeWrite}){
 requireValue(typeof fetcher==='function'&&typeof now==='function');
 // Snapshot immutable operator/account scope so an in-flight mutation cannot
 // switch a key, actor, auth config or provider by modifying an input object.
 const s=Object.freeze({...scope,verifier:Object.freeze({...scope?.verifier})}),a=Object.freeze({...actor});
 scopeReady(s,a,now);const user=socialUserId(a.id);
 const fresh=()=>scopeReady(s,a,now);
 async function request(path,method,expected,body){
  // Only fixed internal paths assembled from validated identifiers get here.
  const url=ORIGIN+BASE+path;
  try{
   const r=await fetcher(url,{method,headers:{'accept':'application/json','x-api-key':s.key,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(TIMEOUT_MS)});
   return await readJson(r,url,expected);
  }catch{throw denied()}
 }
 async function authConfig(){
  fresh();const c=await request('/auth_configs/'+s.config,'GET',200);
  // Current config GET is scoped by the project key; exact friendly config
  // name is a routing requirement too, not a stand-in for identity.
  requireValue(c.id===s.config&&c.toolkit?.slug===s.platform&&c.name===SOCIAL_CONFIG_NAMES[s.platform]&&c.auth_scheme==='OAUTH2'&&c.status==='ENABLED'&&projectMatches(c,s.project)&&[c.is_disabled].every(v=>v===undefined||v===false));
 }
 async function lookup(connection,allowed){
  requireValue(matches(connection,CONNECTION));
  await authConfig();
  const d=await request('/connected_accounts/'+connection,'GET',200),status=d.status;
  requireValue(allowed.has(status));validateAccountShape(d,s,user,connection,status);
  // user_id is deprecated on GET; exact owner filters are documented. Never
  // accept an empty, multiple, paginated, wrong, or shared list result.
  const q=new URLSearchParams({connected_account_ids:connection,user_ids:user,auth_config_ids:s.config,toolkit_slugs:s.platform,statuses:status,account_type:'PRIVATE',limit:'2'});
  const l=await request('/connected_accounts?'+q.toString(),'GET',200);
  requireValue(Array.isArray(l.items)&&l.items.length===1&&(l.next_cursor===undefined||l.next_cursor===null||l.next_cursor==='')&&(l.total_items===undefined||l.total_items===1)&&(l.total_pages===undefined||l.total_pages===1));
  validateAccountShape(l.items[0],s,user,connection,status);const requested=requestedScopeProjection(d,l.items[0]);fresh();return normalizedAccount(s,user,connection,status,requested);
 }
 async function link(){
  // Caller acquires one durable initiation claim before invoking this POST.
  await authConfig();const issued=fresh();
  requireValue(typeof authorizeWrite==='function'&&await authorizeWrite({operation:'link'})===true);fresh();
  const d=await request('/connected_accounts/link','POST',201,{auth_config_id:s.config,user_id:user,callback_url:s.verifierUrl,experimental:{account_type:'PRIVATE'}});
  requireValue(matches(d.connected_account_id,CONNECTION)&&[d.account_type,d.experimental?.account_type].every(v=>v===undefined||v==='PRIVATE')&&projectMatches(d,s.project)&&[d.user_id].every(v=>v===undefined||v===user)&&[d.auth_config_id].every(v=>v===undefined||v===s.config)&&[d.toolkit_slug].every(v=>v===undefined||v===s.platform));
  const redirectUrl=validateSocialConnectUrl(d.redirect_url);
  // Expiry is only an upper bound from the provider; Pidailey's own attempt
  // additionally expires ten minutes after issuance.
  requireValue(typeof d.expires_at==='string'&&d.expires_at.length<=64&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(d.expires_at));
  const expiresAt=Math.min(Math.floor(Date.parse(d.expires_at)/1000),issued+600);
  requireValue(Number.isSafeInteger(expiresAt)&&expiresAt>issued);
  await lookup(d.connected_account_id,PENDING);
  requireValue(expiresAt>fresh());
  // link_token / arbitrary credentials / status_reason never returned.
  return {connectionId:d.connected_account_id,redirectUrl,expiresAt};
 }
 async function complete(attemptValue,sessionUri){
  // Caller has claimed exact local callback under authenticated same-session
  // scope; lost provider acknowledgment is ambiguous, never retried solely
  // because an account is active.
  const attempt=Object.freeze({...attemptValue});
  pendingAttempt(attempt,s,a,user,fresh());requireValue(validSocialSessionUri(sessionUri));
  const connection=attempt.connection;
  await lookup(connection,PENDING);pendingAttempt(attempt,s,a,user,fresh());
  const sessionUriHash=await hash(sessionUri);pendingAttempt(attempt,s,a,user,fresh());
  requireValue(typeof authorizeWrite==='function'&&await authorizeWrite({operation:'complete',connection,sessionUriHash})===true);pendingAttempt(attempt,s,a,user,fresh());
  const d=await request('/connected_accounts/complete_auth','POST',200,{session_uri:sessionUri,user_id:user});
  requireValue(d.connected_account_id===connection&&d.toolkit_slug===s.platform);
  // Return only the acknowledged completion receipt fields; caller persists
  // this before any follow-on profile/account reads. Never infer from ACTIVE.
  return {source:'composio_complete_auth',httpStatus:200,project:s.project,userId:user,response:{connected_account_id:connection,toolkit_slug:s.platform},sessionUriHash};
 }
 async function account(valueInput){
  const value=Object.freeze({...valueInput});
  accountScope(value,s,a,user);const t=fresh();
  if(Object.hasOwn(value,'state_hash')){
   requireValue(value.verifier_url===s.verifierUrl&&sha(value.state_hash)&&sha(value.session_hash)&&sha(value.callback_session_hash)&&sha(value.callback_receipt)&&Number.isSafeInteger(value.issued)&&value.expires===value.issued+600&&value.expires>t&&Number.isSafeInteger(value.callback_verified_at)&&value.callback_verified_at>=value.issued&&value.callback_verified_at<=t);
  }else{
   requireValue(sha(value.link_attempt_hash)&&sha(value.callback_receipt)&&Number.isSafeInteger(value.callback_verified_at)&&value.callback_verified_at>0&&Number.isSafeInteger(value.linked_at)&&value.linked_at>=value.callback_verified_at&&value.linked_at<=t);
  }
  return lookup(value.connection,new Set(['ACTIVE']));
 }
 return Object.freeze({link,complete,account});
}
