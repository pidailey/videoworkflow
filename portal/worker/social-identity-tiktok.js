// Read-only identity and granted-scope proof for TikTok inbox drafts. Browser
// callback fields, aliases, requested_scopes and the app's configured scopes
// are not token grants. No credential fields are read or returned; Composio
// injects the account's OAuth credentials at the single fixed provider endpoint.
// https://developers.tiktok.com/docs/en/tiktok-api-v2-get-user-info/
// https://developers.tiktok.com/docs/en/oauth-get-a-user-access-token
// https://docs.composio.dev/docs/security/token-custody
import {createSocialOAuthProvider} from './social-oauth-provider.js';
import {socialUserId} from './social-account-link.js';
const ORIGIN='https://backend.composio.dev/api/v3.1';
const USER_INFO='https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name';
const REQUIRED=Object.freeze(['user.info.basic','video.upload']);
const MAX=256000;
const deny=()=>Error('TikTok account or draft authorization unavailable.');
const need=x=>{if(!x)throw deny()};
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'[A-Za-z0-9_-]{1,180}$').test(x);
const subject=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const label=x=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=120&&!/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const allSame=(x,y,keys)=>obj(x)&&obj(y)&&keys.every(k=>Object.hasOwn(x,k)&&Object.hasOwn(y,k)&&x[k]===y[k]);
async function readJson(r,url){
 need(r instanceof Response&&r.status===200&&!r.redirected&&(!r.url||r.url===url)&&r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'&&r.body);
 const length=r.headers.get('content-length');need(length===null||(/^\d{1,9}$/.test(length)&&Number(length)<=MAX));
 const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;need(value instanceof Uint8Array&&(n+=value.byteLength)<=MAX);raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();need(length===null||r.headers.has('content-encoding')||Number(length)===n);const value=JSON.parse(raw);need(obj(value));return value}catch{throw deny()}finally{await reader.cancel().catch(()=>{})}
}
function parseGrant(account,scope,connection,user){
 // The normalized account proof has already verified the exact owning entity
 // via project/config plus constrained private connected-account list and GET.
 // Reject any conflicting fields or disabled/inactive credentials on this fresh
 // auth-state GET. The raw auth state is never forwarded; only the non-secret
 // provider token metadata `scope` and `open_id` are used. TikTok returns them
 // together in its OAuth exchange/refresh grant. Provider support for preserving
 // that metadata in Composio must be verified in a real approved connection.
 const types=[account?.account_type,account?.experimental?.account_type];
 need(obj(account)&&account.id===connection&&account.toolkit?.slug==='tiktok'&&account.status==='ACTIVE'&&account.is_disabled===false&&account.auth_config?.id===scope.config&&account.auth_config?.is_disabled===false&&account.auth_config?.auth_scheme==='OAUTH2'&&[account.project_id,account.auth_config.project_id].every(v=>v===undefined||v===scope.project)&&[account.user_id].every(v=>v===undefined||v===user)&&types.some(v=>v==='PRIVATE')&&types.every(v=>v===undefined||v==='PRIVATE'));
 const state=account.state,val=state?.val;
 need(obj(state)&&state.authScheme==='OAUTH2'&&obj(val)&&val.status==='ACTIVE'&&subject(val.open_id)&&typeof val.scope==='string'&&val.scope.length<=1000&&!/[\x00-\x1f\x7f]/.test(val.scope));
 const granted=val.scope.split(',').map(x=>x.trim());
 // Least-privileged draft configuration. No video.publish or write/manage
 // extras; a token with a broader grant must be reauthorized narrowly. In
 // particular `requested_scopes` or provider config scopes alone never suffice.
 need(granted.length===REQUIRED.length&&new Set(granted).size===REQUIRED.length&&REQUIRED.every(x=>granted.includes(x)));
 return {openId:val.open_id};
}
function validateAccount(normalized,s,a,user,connection){
 need(obj(normalized)&&normalized.id===connection&&normalized.project_id===s.project&&normalized.user_id===user&&normalized.auth_config?.id===s.config&&normalized.auth_config.auth_scheme==='OAUTH2'&&normalized.auth_config.is_disabled===false&&normalized.toolkit?.slug==='tiktok'&&normalized.status==='ACTIVE'&&normalized.is_disabled===false&&normalized.account_type==='PRIVATE'&&sha(a.owner_ref));
}
export function createTikTokIdentityProvider({scope,actor,fetcher=fetch,now=Date.now,recheck}){
 need(typeof fetcher==='function'&&typeof recheck==='function'&&typeof now==='function'&&scope?.platform==='tiktok');
 const s=Object.freeze({...scope,verifier:Object.freeze({...scope.verifier})}),a=Object.freeze({...actor});
 const user=socialUserId(a.id);
 const current=async()=>{try{need(await recheck(a)===true)}catch{throw deny()}};
 // Guard every outgoing/read-back request as well as publication of the final
 // identity projection. The caller provides a current authenticated session/DB
 // grant check, not a cached browser-supplied principal.
 const guarded=async(url,opts)=>{
  await current();let r;
  try{r=await fetcher(url,opts);await current();return r}catch{await r?.body?.cancel().catch(()=>{});throw deny()}
 };
 const accounts=createSocialOAuthProvider({scope:s,actor:a,fetcher:guarded,now});
 async function request(url,method,body){
  try{return await readJson(await guarded(url,{method,headers:{accept:'application/json','x-api-key':s.key,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)}),url)}catch{throw deny()}
 }
 async function identity(value){
  try{
   const v=Object.freeze({...value});
   need(v.platform==='tiktok'&&v.account_id===a.id&&v.account_revision===a.revision&&v.owner_ref===a.owner_ref&&v.project===s.project&&v.config===s.config&&v.user_id===user&&id(v.connection,'ca_'));
   const readAccount=async()=>{const n=await accounts.account(v);validateAccount(n,s,a,user,v.connection);return n};
   const readGrant=async()=>parseGrant(await request(ORIGIN+'/connected_accounts/'+v.connection,'GET'),s,v.connection,user);
   const before=await readAccount(),grant=await readGrant();
   // Stable already-linked subject must continue to resolve to the same
   // upstream identity; a display-name change is never an identity change.
   if(Object.hasOwn(v,'link_attempt_hash'))need(subject(v.subject)&&v.target===v.subject&&v.subject===grant.openId);
   const r=await request(ORIGIN+'/tools/execute/proxy','POST',{connected_account_id:v.connection,user_id:user,endpoint:USER_INFO,method:'GET'});
   // Proxy HTTP success is not necessarily provider success. Require exact
   // upstream 200 and official TikTok error object code=ok.
   const data=r.data,userInfo=data?.data?.user;
   need(r.status===200&&obj(data)&&obj(data.error)&&data.error.code==='ok'&&obj(userInfo)&&subject(userInfo.open_id)&&userInfo.open_id===grant.openId&&label(userInfo.display_name));
   const after=await readAccount(),latest=await readGrant();
   need(allSame(before,after,['id','project_id','user_id','status','account_type','is_disabled'])&&latest.openId===grant.openId);
   await current();
   return {platform:'tiktok',connection:v.connection,subject:userInfo.open_id,target:userInfo.open_id,label:userInfo.display_name,source:'provider',authorized:true,email:null,email_unavailable:true,granted_scopes:[...REQUIRED]};
  }catch{throw deny()}
 }
 return Object.freeze({identity});
}
