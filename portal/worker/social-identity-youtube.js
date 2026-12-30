// Exact connected-account Google/YouTube identity. This is a read-only
// adapter, not a login route, token broker or publishing capability.
// The OAuth provider verifies the exact completed attempt/current private
// account under the operator-pinned Composio project key and Auth Config.
// Google access tokens remain in Composio's credential store at all times.
// Sources: developers.google.com/identity/openid-connect/openid-connect,
// developers.google.com/youtube/data/reference/rest/v3/channels/list,
// docs.composio.dev/reference/api-reference/tools/postToolsExecuteProxy.
import {normalizeEmail} from './crypto.js';
import {socialUserId} from './social-account-link.js';

const PROXY='https://backend.composio.dev/api/v3.1/tools/execute/proxy';
const USERINFO='https://openidconnect.googleapis.com/v1/userinfo';
const CHANNELS='https://www.googleapis.com/youtube/v3/channels?part=id%2Csnippet&mine=true&maxResults=2&fields=kind%2CnextPageToken%2CpageInfo%28totalResults%2CresultsPerPage%29%2Citems%28id%2Csnippet%28title%29%29';
const MAX_RESPONSE=64000;
const ACCOUNT=/^[A-Za-z0-9_-]{22}$/;
const SHA=/^[a-f0-9]{64}$/;
const ID=/^[A-Za-z0-9_-]{1,160}$/;
const CHANNEL=/^UC[A-Za-z0-9_-]{22}$/;
const OPENID='openid',EMAIL=new Set(['email','https://www.googleapis.com/auth/userinfo.email']);
const READ_SCOPE='https://www.googleapis.com/auth/youtube.readonly';
const UPLOAD_SCOPE='https://www.googleapis.com/auth/youtube.upload';
const denied=()=>Error('YouTube identity or required permissions unavailable.');
const need=x=>{if(!x)throw denied()};
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const match=(v,re)=>typeof v==='string'&&re.test(v);
const sha=v=>match(v,SHA)&&!/^0+$/.test(v);
const integer=(v,min=1)=>Number.isSafeInteger(v)&&v>=min;
const printable=v=>typeof v==='string'&&/^[!-~]+$/.test(v);
const same=(a,b,keys)=>keys.every(k=>a?.[k]===b?.[k]);

// The documented Composio requested_scopes field is NOT a report of all
// actual granted scopes. Require this explicit request intent, then check
// live UserInfo and channels.list with mine=true to prove identity/read
// authorization. Actual write-scope consent/canary is separately required;
// never infer a usable upload grant from this result or the account ACTIVE
// label. Google managed defaults often lack openid/email entirely.
export function youtubeRequestedScopes(value){
 need(Array.isArray(value)&&value.length>=4&&value.length<=128&&value.every(v=>printable(v)&&v.length<=200)&&new Set(value).size===value.length);
 const scopes=new Set(value);
 need(scopes.has(OPENID)&&[...EMAIL].some(s=>scopes.has(s))&&scopes.has(READ_SCOPE)&&scopes.has(UPLOAD_SCOPE));
 return [...scopes].sort();
}
function scopeValue(scope,actor){
 need(obj(scope)&&scope.platform==='youtube'&&match(scope.project,/^pr_[A-Za-z0-9_-]{1,180}$/)&&match(scope.config,/^ac_[A-Za-z0-9_-]{1,180}$/)&&printable(scope.key)&&scope.key.length>16&&scope.key.length<=1000);
 need(obj(actor)&&match(actor.id,ACCOUNT)&&sha(actor.owner_ref)&&integer(actor.revision)&&actor.status==='approved'&&actor.access==='full'&&typeof actor.email==='string'&&normalizeEmail(actor.email)===actor.email);
}
function valueScope(v,s,a,user,now){
 need(obj(v)&&v.account_id===a.id&&v.account_revision===a.revision&&v.owner_ref===a.owner_ref&&v.platform==='youtube'&&v.project===s.project&&v.config===s.config&&match(v.connection,/^ca_[A-Za-z0-9_-]{1,180}$/)&&v.user_id===user&&sha(v.callback_receipt)&&integer(v.callback_verified_at)&&v.callback_verified_at<=now);
 if(Object.hasOwn(v,'state_hash')){
  need(sha(v.state_hash)&&sha(v.session_hash)&&sha(v.callback_session_hash)&&integer(v.issued)&&v.expires===v.issued+600&&v.issued<=v.callback_verified_at&&v.expires>now&&v.verifier_url===s.verifierUrl);
 }else{
  need(sha(v.link_attempt_hash)&&integer(v.linked_at)&&v.linked_at>=v.callback_verified_at&&v.linked_at<=now&&(v.email_matched===true||v.email_matched===1)&&match(v.subject,ID)&&match(v.target,CHANNEL));
 }
}
function accountScope(account,scope,user,connection){
 need(obj(account)&&account.id===connection&&account.project_id===scope.project&&account.user_id===user&&account.toolkit?.slug==='youtube'&&account.auth_config?.id===scope.config&&account.auth_config.auth_scheme==='OAUTH2'&&account.auth_config.is_disabled===false&&account.status==='ACTIVE'&&account.account_type==='PRIVATE'&&account.is_disabled===false);
 return youtubeRequestedScopes(account.requested_scopes);
}
function currentTime(now){const t=Math.floor(now()/1000);need(integer(t));return t}
async function readJson(r){
 need(r instanceof Response&&r.status===200&&!r.redirected&&(!r.url||r.url===PROXY)&&r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'&&r.body);
 const len=r.headers.get('content-length');need(len===null||match(len,/^\d{1,9}$/)&&Number(len)<=MAX_RESPONSE);
 const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{
  while(true){const {done,value}=await reader.read();if(done)break;need(value instanceof Uint8Array&&(size+=value.byteLength)<=MAX_RESPONSE);raw+=decoder.decode(value,{stream:true})}
  raw+=decoder.decode();need(len===null||r.headers.has('content-encoding')||Number(len)===size);
  const result=JSON.parse(raw);
  // Composio wraps the upstream provider HTTP status; outer 200 does not
  // imply upstream success. Reject binary or unexpected error responses.
  need(obj(result)&&result.status===200&&obj(result.data)&&!result.error&&!result.data.error&&(result.binary_data===undefined||result.binary_data===null));
  return result.data;
 }catch{throw denied()}finally{await reader.cancel().catch(()=>{})}
}
function identityValue(profile,actor){
 need(obj(profile)&&match(profile.sub,ID)&&profile.email_verified===true&&typeof profile.email==='string'&&normalizeEmail(profile.email)!==null&&normalizeEmail(profile.email)===actor.email);
 // Don't return arbitrary Google profile fields (picture, addresses, claims).
 return {subject:profile.sub,email:actor.email};
}
function channelValue(data){
 need(obj(data)&&data.kind==='youtube#channelListResponse'&&Array.isArray(data.items)&&data.items.length===1&&data.pageInfo?.totalResults===1&&integer(data.pageInfo?.resultsPerPage)&&data.pageInfo.resultsPerPage<=2&&(data.nextPageToken===undefined||data.nextPageToken===null||data.nextPageToken===''));
 const c=data.items[0],label=c?.snippet?.title;
 need(obj(c)&&match(c.id,CHANNEL)&&typeof label==='string'&&label===label.trim()&&label.length>0&&label.length<=120&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(label));
 return {target:c.id,label};
}
export function createYouTubeIdentityProvider({scope,actor,oauthProvider,fetcher=fetch,recheck,now=Date.now}){
 need(typeof fetcher==='function'&&typeof recheck==='function'&&typeof now==='function'&&typeof oauthProvider?.account==='function');
 const s=Object.freeze({...scope}),a=Object.freeze({...actor});scopeValue(s,a);
 const user=socialUserId(a.id);
 const lookup=oauthProvider.account.bind(oauthProvider);
 const fresh=async v=>{
  valueScope(v,s,a,user,currentTime(now));
  let latest;try{latest=await recheck(v)}catch{throw denied()}
  need(latest===true||obj(latest)&&same(a,latest,['id','owner_ref','email','revision','status','access']));
  valueScope(v,s,a,user,currentTime(now));
 };
 async function account(v){
  await fresh(v);
  let connected;try{connected=await lookup(v)}catch{throw denied()}
  const scopes=accountScope(connected,s,user,v.connection);
  await fresh(v);return scopes;
 }
 async function proxy(v,endpoint){
  need(endpoint===USERINFO||endpoint===CHANNELS);
  await fresh(v);
  try{
   const result=await fetcher(PROXY,{method:'POST',headers:{'accept':'application/json','content-type':'application/json','x-api-key':s.key},body:JSON.stringify({connected_account_id:v.connection,user_id:user,endpoint,method:'GET'}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
   const data=await readJson(result);
   await fresh(v);return data;
  }catch{throw denied()}
 }
 async function resolve(input,target){
  const v=Object.freeze({...input});
  need(target===undefined||match(target,CHANNEL));
  const prior=await account(v);
  const google=identityValue(await proxy(v,USERINFO),a);
  const channel=channelValue(await proxy(v,CHANNELS));
  // Re-read current connected-account existence, scope and private owner after
  // provider calls; a different project/config/account must not slip through.
  const latest=await account(v);
  need(JSON.stringify(prior)===JSON.stringify(latest));
  await fresh(v);
  if(target!==undefined)need(channel.target===target);
  // Durable existing link rechecks must also preserve immutable Google
  // subject and YouTube channel, not only email or display label.
  if(!Object.hasOwn(v,'state_hash'))need(same(v,google,['subject'])&&same(v,channel,['target']));
  return {platform:'youtube',connection:v.connection,subject:google.subject,target:channel.target,label:channel.label,source:'provider',authorized:true,email:google.email,email_verified:true};
 }
 return Object.freeze({
  async choices(value){const i=await resolve(value);return [{target:i.target,label:i.label}]},
  identity:resolve
 });
}
