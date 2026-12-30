// Read-only Meta identity evidence for the account-link confirmation flow.
// Requires a freshly authenticated Pidailey actor, exact persisted callback
// attempt/linked record and trusted social OAuth account lookup. Browser
// choices may select a target but cannot supply provenance or permissions.
// This module cannot issue a provider write or arbitrary proxy request.
import {normalizeEmail} from './crypto.js';
import {socialUserId} from './social-account-link.js';
const ORIGIN='https://backend.composio.dev/api/v3.1/tools/execute/';
const MAX_BYTES=256000,MAX_PAGES=10,PAGE_SIZE=25;
const PLATFORM=new Set(['facebook','instagram']);
const TYPES=new Set(['BUSINESS','CREATOR','MEDIA_CREATOR']);
const PROVIDER=/^[1-9][0-9]{0,29}$/;
const ACCOUNT=/^[A-Za-z0-9_-]{22}$/;
const CONNECTION=/^ca_[A-Za-z0-9_-]{1,180}$/;
const PROJECT=/^pr_[A-Za-z0-9_-]{1,180}$/;
const CONFIG=/^ac_[A-Za-z0-9_-]{1,180}$/;
const SHA=/^[0-9a-f]{64}$/;
const FB_PERMISSIONS=['email','pages_show_list','pages_read_engagement','pages_manage_posts'];
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const matches=(v,re)=>typeof v==='string'&&re.test(v);
const sha=x=>matches(x,SHA)&&!/^0+$/.test(x);
const label=x=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=120&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(x);
const denied=()=>Error('Meta account identity unavailable or outside verified scope.');
const need=x=>{if(!x)throw denied()};
function scopeCheck(s,a){
 need(obj(s)&&PLATFORM.has(s.platform)&&matches(s.project,PROJECT)&&matches(s.config,CONFIG)&&typeof s.key==='string'&&/^[!-~]{17,1000}$/.test(s.key));
 need(obj(a)&&a.status==='approved'&&a.access==='full'&&matches(a.id,ACCOUNT)&&sha(a.owner_ref)&&Number.isSafeInteger(a.revision)&&a.revision>0&&typeof a.email==='string'&&normalizeEmail(a.email)===a.email);
}
function localPin(s,a,v){
 need(obj(v)&&v.account_id===a.id&&v.owner_ref===a.owner_ref&&v.account_revision===a.revision&&v.platform===s.platform&&v.project===s.project&&v.config===s.config&&v.user_id===socialUserId(a.id)&&matches(v.connection,CONNECTION)&&sha(v.callback_receipt)&&Number.isSafeInteger(v.callback_verified_at)&&v.callback_verified_at>0);
}
// Linked records use the exact subject and destination originally consented
// to. Provider membership may evolve, but cannot silently select a new Page.
function committed(v){return Object.hasOwn(v,'link_attempt_hash')}
function normalizedPin(x,s,a,v){
 need(obj(x)&&x.id===v.connection&&x.project_id===s.project&&x.user_id===socialUserId(a.id)&&x.auth_config?.id===s.config&&x.auth_config.auth_scheme==='OAUTH2'&&x.auth_config.is_disabled===false&&x.toolkit?.slug===s.platform&&x.status==='ACTIVE'&&x.account_type==='PRIVATE'&&x.is_disabled===false);
}
function currentActor(a,latest){
 // Trusted recheck returns true only after validating *the exact* live
 // owner/session/revision/role. Alternatively return the current actor row;
 // that row must match the snapshot, never a browser-supplied object.
 if(latest===true)return true;
 return obj(latest)&&['id','owner_ref','email','revision','status','access'].every(k=>latest[k]===a[k]);
}
async function responseData(r,url){
 need(r instanceof Response&&r.status===200&&!r.redirected&&(!r.url||r.url===url)&&r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'&&r.body);
 const declared=r.headers.get('content-length');need(declared===null||(/^\d{1,9}$/.test(declared)&&Number(declared)<=MAX_BYTES));
 const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let n=0,raw='';
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;need(value instanceof Uint8Array&&(n+=value.byteLength)<=MAX_BYTES);raw+=decoder.decode(value,{stream:true})}
  raw+=decoder.decode();need(declared===null||r.headers.has('content-encoding')||n===Number(declared));
  const j=JSON.parse(raw);need(obj(j)&&j.successful===true&&!j.error&&obj(j.data));return j.data;
 }catch{throw denied()}finally{await reader.cancel().catch(()=>{})}
}
export function createMetaIdentityProvider({scope,actor,oauthProvider,fetcher=fetch,recheck}){
 // The caller owns currentAccount + durable attempt authorization. Snapshot
 // every pin and the trusted account lookup; no mutable browser values.
 const s=Object.freeze({...scope}),a=Object.freeze({...actor});scopeCheck(s,a);
 need(typeof oauthProvider?.account==='function'&&typeof fetcher==='function'&&typeof recheck==='function');
 const lookup=oauthProvider.account.bind(oauthProvider),user=socialUserId(a.id);
 const fence=async(v)=>{let live;try{live=await recheck(v)}catch{throw denied()}need(currentActor(a,live))};
 async function account(v){await fence(v);let pin;try{pin=await lookup(v)}catch{throw denied()}normalizedPin(pin,s,a,v);await fence(v);return pin}
 async function call(v,slug,args){
  // Only fixed read operations, selected internally by platform. All use
  // the same verified connection and immutable server-derived Pidailey user.
  const allowed=s.platform==='instagram'?['INSTAGRAM_GET_USER_INFO']:['FACEBOOK_GET_CURRENT_USER','FACEBOOK_LIST_PERMISSIONS','FACEBOOK_LIST_MANAGED_PAGES'];
  need(allowed.includes(slug));
  await fence(v);let data;const url=ORIGIN+slug;
  try{const r=await fetcher(url,{method:'POST',headers:{accept:'application/json','content-type':'application/json','x-api-key':s.key},body:JSON.stringify({user_id:user,connected_account_id:v.connection,arguments:args}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});data=await responseData(r,url)}catch{throw denied()}
  await fence(v);return data;
 }
 async function instagram(v){
  const p=await call(v,'INSTAGRAM_GET_USER_INFO',{ig_user_id:'me',fields:'id,username,account_type'});
  need(matches(p.id,PROVIDER)&&typeof p.username==='string'&&/^[A-Za-z0-9_.]{1,30}$/.test(p.username)&&TYPES.has(p.account_type));
  // Instagram Login's documented authenticated profile omits email. Do not
  // claim a matching email from nickname, account alias or requested scopes.
  // If a future API returns an actual email claim, it must be independently
  // verified and match rather than treating it as absent.
  let email=null,email_verified=false,email_unavailable=true;
  if(p.email!==undefined&&p.email!==null){need(typeof p.email==='string'&&p.email_verified===true&&normalizeEmail(p.email)===a.email);email=a.email;email_verified=true;email_unavailable=false}
  return {subject:p.id,email,email_verified,email_unavailable,account_type:p.account_type,targets:[{id:p.id,label:'@'+p.username}]};
 }
 async function facebook(v){
  const p=await call(v,'FACEBOOK_GET_CURRENT_USER',{fields:'id,name,email'});
  // The authenticated Facebook Login /me returns the validated primary email
  // only when available and granted. The documented API does not return an
  // OIDC email_verified flag. Here the common flag means the actual /me email
  // matched the verified Pidailey identity, with live email permission; never
  // infer it from an alias, username or general account verification badge.
  need(matches(p.id,PROVIDER)&&typeof p.email==='string'&&p.email_verified!==false&&normalizeEmail(p.email)===a.email);
  const perms=await call(v,'FACEBOOK_LIST_PERMISSIONS',{status:'granted'});
  need(Array.isArray(perms.data)&&perms.data.length<=200&&!perms.paging?.next);
  const grants=new Map();
  for(const permission of perms.data){need(obj(permission)&&typeof permission.permission==='string'&&/^[A-Za-z0-9_.-]{1,128}$/.test(permission.permission)&&['granted','declined','expired'].includes(permission.status)&&!grants.has(permission.permission));grants.set(permission.permission,permission.status)}
  need(FB_PERMISSIONS.every(p=>grants.get(p)==='granted'));
  const ids=new Set(),cursors=new Set(),targets=[];let after;
  for(let i=0;i<MAX_PAGES;i++){
   const result=await call(v,'FACEBOOK_LIST_MANAGED_PAGES',{user_id:'me',fields:'id,name,tasks',limit:PAGE_SIZE,...(after?{after}:{})});
   need(Array.isArray(result.data)&&result.data.length<=PAGE_SIZE);
   for(const page of result.data){
    need(obj(page)&&matches(page.id,PROVIDER)&&!ids.has(page.id));ids.add(page.id);
    // Provider may omit tasks for pages on which this user has no content
    // scope. Omit such destinations rather than assume an absent permission.
    if(page.tasks===undefined||page.tasks===null)continue;
    need(Array.isArray(page.tasks)&&page.tasks.length<=64&&page.tasks.every(t=>typeof t==='string'&&/^[A-Z_]{1,64}$/.test(t)));
    if(page.tasks.includes('CREATE_CONTENT')){need(label(page.name));targets.push({id:page.id,label:page.name})}
   }
   const next=result.paging?.next;
   if(next===undefined||next===null||next==='')return {subject:p.id,email:a.email,email_verified:true,email_unavailable:false,targets};
   // Never follow a provider next URL. Only pass a bounded opaque cursor to
   // the same fixed tool with all original fields/user/account/filters.
   need(typeof next==='string'&&next.length<=4096);
   after=result.paging?.cursors?.after;need(typeof after==='string'&&/^[!-~]{1,900}$/.test(after)&&!cursors.has(after));cursors.add(after);
  }
  throw denied(); // incomplete target list must not authorize a selection
 }
 async function evidence(value){
  const v=Object.freeze({...value});localPin(s,a,v);
  await account(v);const e=s.platform==='instagram'?await instagram(v):await facebook(v);
  // Reverify connected account after reading identity/destinations; any
  // revocation or relink during a provider read aborts authorization.
  await account(v);
  if(committed(v))need(sha(v.link_attempt_hash)&&matches(v.subject,PROVIDER)&&matches(v.target,PROVIDER)&&v.subject===e.subject&&e.targets.some(t=>t.id===v.target));
  return {v,e};
 }
 async function choices(value){
  const {v,e}=await evidence(value);
  return e.targets.filter(x=>!committed(v)||x.id===v.target).map(x=>({target:x.id,label:x.label}));
 }
 async function identity(value,target){
  // Target is a client choice only; never a trusted provider identity.
  need(matches(target,PROVIDER));const {v,e}=await evidence(value),selected=e.targets.filter(t=>t.id===target);
  need(selected.length===1&&(!committed(v)||target===v.target));return {platform:s.platform,connection:v.connection,subject:e.subject,target:selected[0].id,label:selected[0].label,source:'provider',authorized:true,email:e.email,email_verified:e.email_verified,email_unavailable:e.email_unavailable,...(s.platform==='instagram'?{account_type:e.account_type}:{page_authorized:true})};
 }
 return Object.freeze({choices,identity});
}
