// Creator-owned social account control plane. Default off until the exact
// single-project verifier and replacement managed onboarding are proven.
// No platform publication, generic proxy, raw token, or provider ID in status.
import {currentAccount,readCookie,sessionHash} from './auth.js';
import {normalizeEmail,secretReady} from './crypto.js';
import {socialConfig,readSocialLinkedAccount} from './social-account-link.js';
import {createSocialOAuthProvider,validSocialSessionUri} from './social-oauth-provider.js';
import {readSocialOAuthRuntime,reserveSocialOAuthStart,finishSocialOAuthStart,claimSocialOAuthCallback,finishSocialOAuthCallback,readSocialOAuthVerified,reviewSocialOAuthLink,commitSocialOAuthLink,assertSocialOAuthStart,assertSocialOAuthCallback} from './social-oauth-attempt.js';
import {createYouTubeIdentityProvider} from './social-identity-youtube.js';
import {createTikTokIdentityProvider} from './social-identity-tiktok.js';
import {createMetaIdentityProvider} from './social-identity-meta.js';
import {socialPublicationCapability} from './social-upload-workspace.js';
const platforms=['youtube','tiktok','instagram','facebook'];
const routes=new Set(['status','start','complete','review','confirm']);
const headers={'cache-control':'private, no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'};
const json=(v,status=200)=>Response.json(v,{status,headers});
const fail=(status=503)=>{throw Object.assign(Error('Social connection unavailable.'),{status})};
const need=(v,status=503)=>{if(!v)fail(status)};
const actorFields=['id','email','drive_profile','owner_ref','status','access','revision','key_created'];
const same=(a,b,fields)=>!!a&&!!b&&fields.every(k=>a[k]===b[k]);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)&&!/^0+$/.test(v);
const exact=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...fields].sort().join(',');
const sha=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
const denied=()=>({state:'unavailable'});
export function socialLinkConfigured(env){
 return secretReady(env.SOCIAL_OAUTH_STATE_SECRET)&&!/^0+$/.test(env.SOCIAL_OAUTH_STATE_SECRET)&&![env.WORKFLOW_AUTH_SECRET,env.MANAGED_ENROLLMENT_SECRET].some(v=>typeof v==='string'&&v.toLowerCase()===env.SOCIAL_OAUTH_STATE_SECRET.toLowerCase())&&env.SOCIAL_ACCOUNT_LINK_ENABLED==='true'&&env.SOCIAL_CALLBACK_VERIFIER_ENABLED==='true'&&env.SOCIAL_MANAGED_OAUTH_READY==='true'&&typeof env.SOCIAL_VERIFIER_READBACK?.readProjectVerifier==='function'&&!!env.WORKFLOW_DB&&env.SOCIAL_COMPOSIO_PROJECT_ID===env.WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID&&env.SOCIAL_COMPOSIO_PROJECT_ID===env.WORKFLOW_COMPOSIO_PROJECT_ID&&env.SOCIAL_COMPOSIO_PROJECT_ID===env.SERVER_DRIVE_COMPOSIO_PROJECT_ID;
}
async function body(req){
 need(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json',400);
 const max=8192,n=req.headers.get('content-length');need(n===null||/^\d+$/.test(n)&&Number(n)<=max,400);
 const reader=req.body?.getReader();need(reader,400);let size=0,a=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;need(value instanceof Uint8Array&&(size+=value.length)<=max,400);a.push(value)}const v=new Uint8Array(size);let at=0;for(const p of a){v.set(p,at);at+=p.length}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(v))}
 catch{fail(400)}finally{await reader.cancel().catch(()=>{})}
}
async function actorSession(req,env){
 const a=await currentAccount(req,env),token=readCookie(req);need(a&&token,401);need(a.status==='approved'&&a.access==='full',403);
 const actor=Object.freeze({...a}),sid=sessionHash(env,token),db=env.WORKFLOW_DB;
 const current=async()=>{const fresh=await currentAccount(req,env);need(same(actor,fresh,actorFields),403);return true};
 return {actor,sid,db,current};
}
async function scopeFor(env,platform,now){
 need(socialLinkConfigured(env));const scope=socialConfig(env,platform);
 // A connected account cannot serve as proof of project-wide verifier
 // configuration. The private readback binding must be backed by real
 // provider evidence, not a browser boolean or locally fabricated status.
 const v=await env.SOCIAL_VERIFIER_READBACK.readProjectVerifier(scope.project,scope.verifierUrl);
 const t=now();
 need(exact(v,['source','mode','enabled','project','url','observedAt'])&&v.source==='provider_project_readback'&&v.mode==='composio_deferred_oauth'&&v.enabled===true&&v.project===scope.project&&v.url===scope.verifierUrl&&Number.isSafeInteger(v.observedAt)&&v.observedAt<=t&&v.observedAt>t-300);
 return Object.freeze({...scope,verifier:Object.freeze({...v})});
}
function providerTools(scope,a,now,clock,fetcher,authorizeWrite){
 const guarded=async(url,init)=>{await a.current();let r;try{r=await fetcher(url,init);await a.current();return r}catch(e){await r?.body?.cancel().catch(()=>{});throw e}};
 const oauth=createSocialOAuthProvider({scope,actor:a.actor,fetcher:guarded,now:clock,authorizeWrite});
 const recheck=async()=>a.current();
 const opts={scope,actor:a.actor,oauthProvider:oauth,fetcher:guarded,recheck,now:clock};
 const identity=scope.platform==='youtube'?createYouTubeIdentityProvider(opts):scope.platform==='tiktok'?createTikTokIdentityProvider(opts):createMetaIdentityProvider(opts);
 const input=()=>({actor:a.actor,sessionHash:a.sid,scope,secret:a.secret,now:now()});
 return {oauth,identity,input};
}
async function currentRuntime(a,now){
 // Read exact local phase first so callback cannot be routed by provider ID
 // from the URL. A competing managed-service or invitation cookie blocks.
 return readSocialOAuthRuntime(a.db,{actor:a.actor,sessionHash:a.sid,now:now()});
}
async function choices(p,attempt){
 const raw=typeof p.identity.choices==='function'?await p.identity.choices(attempt):[await p.identity.identity(attempt)];
 need(Array.isArray(raw)&&raw.length>0&&raw.length<=50);
 const result=raw.map(x=>{need(id(x.target)&&typeof x.label==='string'&&x.label===x.label.trim()&&x.label.length>0&&x.label.length<=120&&!/[\x00-\x1f\x7f]/.test(x.label));return {id:x.target,label:x.label}});
 need(new Set(result.map(x=>x.id)).size===result.length);return {state:'review',platform:attempt.platform,choices:result};
}
async function exactIdentity(p,value,target){
 const identity=await p.identity.identity(value,target);
 need(identity?.target===target);return identity;
}
async function noCompetingPurpose(a,req,now,expectSocial=true){
 // The single global verifier must not confuse social, owner service, or
 // OTP-invited enrollment. Strict cookie name is reserved for invite flow.
 need(!(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).some(x=>x.startsWith('__Host-pidailey_enrollment=')),403);
 const t=now();
 const p=await a.db.prepare("SELECT (SELECT COUNT(*) FROM portal_social_oauth_runtime WHERE session_hash=? AND expires>?) AS social,(SELECT COUNT(*) FROM portal_social_oauth_runtime WHERE session_hash=? AND account_id=? AND expires>?) AS own_social,(SELECT COUNT(*) FROM portal_managed_oauth_attempts WHERE session_hash=? AND expires>?) AS service").bind(a.sid,t,a.sid,a.actor.id,t,a.sid,t).first();
 need(p?.service===0&&p.social===p.own_social&&(expectSocial===null?[0,1].includes(p.social):p.social===(expectSocial?1:0)),403);
}
function verifiedLinkedIdentity(actor,link,i){
 need(i?.platform===link.platform&&i.connection===link.connection&&i.subject===link.subject&&i.target===link.target&&i.source==='provider'&&i.authorized===true);
 const matched=i.email_verified===true&&normalizeEmail(i.email)===actor.email;
 // Do not advertise a previously email-matched link if live provider
 // evidence now omits/mismatches that verified email.
 need(link.email_matched===1?matched:matched||(['instagram','tiktok'].includes(link.platform)&&i.email==null&&i.email_unavailable===true));
 return i;
}
// Private publishing controller context. No public route returns these
// credentials/receipts; local linked evidence alone never grants provider use.
export async function socialLinkContext(req,env,platform,{clock=Date.now,fetcher=fetch}={}){
 const now=()=>Math.floor(clock()/1000);
 need(socialLinkConfigured(env)&&platforms.includes(platform));
 const a=await actorSession(req,env);a.secret=env.SOCIAL_OAUTH_STATE_SECRET;
 await noCompetingPurpose(a,req,now,false);
 const scope=await scopeFor(env,platform,now);await a.current();
 const p=providerTools(scope,a,now,clock,fetcher),link=await readSocialLinkedAccount(a.db,p.input());need(link);
 const actorCurrent=a.current,receiptFields=['account_id','account_revision','owner_ref','platform','project','config','connection','user_id','subject','target','label','email_matched','callback_verified_at','callback_receipt','link_attempt_hash','linked_at'];
 // Every subsequent provider read and publication lease fence independently
 // verifies the current actor and exact immutable stored link. No concurrent
 // OAuth purpose can hijack a publication context.
 a.current=async()=>{
  await actorCurrent();await noCompetingPurpose(a,req,now,false);
  const fresh=await readSocialLinkedAccount(a.db,p.input());need(same(link,fresh,receiptFields),403);return true;
 };
 const identity=verifiedLinkedIdentity(a.actor,link,await exactIdentity(p,link,link.target));await a.current();
 return {actor:a.actor,sid:a.sid,db:a.db,scope,link,identity,oauth:p.oauth,identityProvider:p.identity,current:a.current};
}
export function createSocialLinkWorkspace({clock=Date.now,fetcher=fetch}={}){
 const now=()=>Math.floor(clock()/1000);
 return async function socialLinkWorkspace(req,env){
  try{
   const url=new URL(req.url),route=url.pathname.split('/').at(-1);need(url.origin===env.WORKFLOW_ORIGIN&&routes.has(route)&&url.pathname==='/api/social-link/'+route&&!url.search&&!url.hash&&req.url===url.origin+url.pathname,404);
   const post=route!=='status';need(req.method===(post?'POST':'GET'),405);
   need(post?req.headers.get('origin')===url.origin:!req.headers.has('origin')||req.headers.get('origin')===url.origin,403);
   const a=await actorSession(req,env);a.secret=env.SOCIAL_OAUTH_STATE_SECRET;
   if(!socialLinkConfigured(env)){need(route==='status');return json({available:true,providers:Object.fromEntries(platforms.map(x=>[x,denied()])),pending:null})}
   const scope=async platform=>{need(platforms.includes(platform),400);const value=await scopeFor(env,platform,now);await a.current();return value};
   const provider=(s,authorizeWrite)=>providerTools(s,a,now,clock,fetcher,authorizeWrite);
   if(route==='status'){
    await noCompetingPurpose(a,req,now,null);
    let pending=null;
    try{const r=await currentRuntime(a,now);if(['verified','redeeming'].includes(r.phase)){const s=await scope(r.platform),p=provider(s),v=await readSocialOAuthVerified(a.db,p.input());pending=await choices(p,v.attempt)}}catch{}
    const entries=await Promise.all(platforms.map(async platform=>{
     try{
      const s=await scope(platform),p=provider(s),linked=await readSocialLinkedAccount(a.db,p.input());
      const existing=await a.db.prepare('SELECT 1 AS found FROM portal_social_links WHERE account_id=? AND platform=?').bind(a.actor.id,platform).first();
      if(!linked)return [platform,existing?denied():{state:'unlinked'}];
      const i=await exactIdentity(p,linked,linked.target);await a.current();
      verifiedLinkedIdentity(a.actor,linked,i);
      const capability=await socialPublicationCapability(env,{actor:a.actor,sid:a.sid,db:a.db,scope:s,link:linked,identity:i,identityProvider:p.identity,current:async()=>{await a.current();const fresh=await readSocialLinkedAccount(a.db,p.input());return same(fresh,linked,['callback_receipt','account_revision','owner_ref','connection','subject','target'])}},now());
      return [platform,{state:'linked',label:i.label,email_matched:!!linked.email_matched,...capability}];
     }catch{return [platform,denied()]}
    }));
    await a.current();return json({available:true,providers:Object.fromEntries(entries),pending});
   }
   const b=await body(req);
   if(route==='start'){
    need(exact(b,['platform','confirmed'])&&b.confirmed===true,400);await noCompetingPurpose(a,req,now,false);const s=await scope(b.platform),base=provider(s),runtime=await reserveSocialOAuthStart(a.db,base.input());
    const p=provider(s,async op=>{need(op.operation==='link');await a.current();return assertSocialOAuthStart(a.db,{...base.input(),runtime})});
    const l=await p.oauth.link();await a.current();await finishSocialOAuthStart(a.db,{...p.input(),runtime,connection:l.connectionId});
    need(l.expiresAt>now());return json({redirect_url:l.redirectUrl,expires_at:l.expiresAt});
   }
   await noCompetingPurpose(a,req,now);
   const runtime=await currentRuntime(a,now),s=await scope(runtime.platform),base=provider(s);
   if(route==='complete'){
    need(exact(b,['session_uri'])&&validSocialSessionUri(b.session_uri),400);await noCompetingPurpose(a,req,now);
    const sessionUriHash=await sha(b.session_uri);await a.current();const claim=await claimSocialOAuthCallback(a.db,{...base.input(),sessionUriHash});
    const p=provider(s,async op=>{need(op.operation==='complete'&&op.connection===claim.attempt.connection&&op.sessionUriHash===sessionUriHash);await noCompetingPurpose(a,req,now);await a.current();return assertSocialOAuthCallback(a.db,{...base.input(),...claim,sessionUriHash})});
    const completion=await p.oauth.complete(claim.attempt,b.session_uri);await a.current();b.session_uri=null;
    const v=await finishSocialOAuthCallback(a.db,{...p.input(),...claim,completion});return json(await choices(p,v.attempt));
   }
   need(route==='review'?exact(b,['target']):exact(b,['target','digest','confirmed'])&&b.confirmed===true&&digest(b.digest),400);need(id(b.target),400);
   const v=await readSocialOAuthVerified(a.db,base.input()),identity=await exactIdentity(base,v.attempt,b.target),account=await base.oauth.account(v.attempt);
   await a.current();const args={...base.input(),identity,account};
   if(route==='review')return json(await reviewSocialOAuthLink(a.db,args));
   const linked=await commitSocialOAuthLink(a.db,{...args,consent:{confirmed:true,digest:b.digest}});return json({state:'linked',...linked});
  }catch(e){const status=[400,401,403,404,405,409].includes(e?.status)?e.status:503;return json({error:status===401?'Sign in required.':status===403?'Verified account access required.':'Social connection unavailable or changed.'},status)}
 };
}
export const socialLinkWorkspace=createSocialLinkWorkspace();
