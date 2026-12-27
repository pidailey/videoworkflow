import {createHash} from 'node:crypto';
import {cookie,sessionHash,TTL,portalReady,json,limit,addr} from './auth.js';
import {mac,randomSalt,randomToken,normalizeEmail,validToken,safeEqual} from './crypto.js';

const COOKIE='__Host-pidailey_oauth';
const STATE_TTL=600;
const config={
 google:{authorize:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',keys:'https://www.googleapis.com/oauth2/v3/certs',scope:'openid email',pkce:true},
 github:{authorize:'https://github.com/login/oauth/authorize',token:'https://github.com/login/oauth/access_token',scope:'user:email',pkce:true},
 apple:{authorize:'https://appleid.apple.com/auth/authorize',token:'https://appleid.apple.com/auth/token',keys:'https://appleid.apple.com/auth/keys',scope:'email',pkce:false}
};
const now=()=>Math.floor(Date.now()/1000);
const maxToken=x=>typeof x==='string'&&x.length>0&&x.length<=8192;
const decode=x=>JSON.parse(Buffer.from(x,'base64url').toString('utf8'));
function provider(env,id){
 if(!portalReady(env)||env.WORKFLOW_OAUTH_ENABLED!=='true'||!Object.hasOwn(config,id))return null;
 const key='WORKFLOW_'+id.toUpperCase()+'_CLIENT_',clientId=env[key+'ID'],clientSecret=env[key+'SECRET'];
 if(typeof clientId!=='string'||!clientId.trim()||clientId.length>512||!maxToken(clientSecret))return null;
 // Apple's service JWT expires; keep its button hidden if it is malformed or expired.
 if(id==='apple'){try{const parts=clientSecret.split('.');const h=decode(parts[0]),p=decode(parts[1]);if(parts.length!==3||h.alg!=='ES256'||p.sub!==clientId||p.aud!=='https://appleid.apple.com'||!Number.isInteger(p.exp)||p.exp<=now()+60||p.exp>now()+15800000)return null}catch{return null}}
 return {...config[id],clientId,clientSecret};
}
export async function oauthProviders(env){
 const ids=Object.keys(config).filter(id=>provider(env,id));
 if(!ids.length)return [];
 // An unapplied migration cannot expose a provider on the UI.
 try{await env.WORKFLOW_DB.prepare('SELECT id FROM portal_oauth_states LIMIT 0').all();await env.WORKFLOW_DB.prepare('SELECT provider FROM portal_oauth_identities LIMIT 0').all();return ids}catch{return []}
}
const stateCookie=(t,age=STATE_TTL)=>COOKIE+'='+t+'; Path=/; Secure; HttpOnly; SameSite=None; Max-Age='+age;
function readStateCookie(req){const vals=(req.headers.get('cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(COOKIE+'='));const v=vals.length===1?vals[0].slice(COOKIE.length+1):null;return validToken(v)?v:null}
const callback=(env,id)=>env.WORKFLOW_ORIGIN+'/api/auth/oauth/'+id+'/callback';
const notFound=()=>json({error:'Not found'},404);
function redirect(location, cookies=[]){
 const h=new Headers({'location':location,'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; frame-ancestors 'none'"});
 for(const c of cookies)h.append('set-cookie',c);
 return new Response(null,{status:303,headers:h});
}
const failure=mode=>redirect((mode==='signup'?'/signup':'/login')+'?oauth=failed',[stateCookie('',0)]);
export async function startOAuth(req,env,id){
 const p=provider(env,id);if(!p)return notFound();
 const u=new URL(req.url),mode=u.searchParams.get('mode');
 if(!['login','signup'].includes(mode)||u.searchParams.getAll('mode').length!==1||[...u.searchParams.keys()].some(k=>k!=='mode'))return json({error:'Invalid sign-in request.'},400);
 const fetchSite=req.headers.get('sec-fetch-site');if(fetchSite&&!['same-origin','none'].includes(fetchSite))return json({error:'Forbidden'},403);
 const db=env.WORKFLOW_DB,t=now(),ip=mac(env.WORKFLOW_AUTH_SECRET,'ip',addr(req));
 if(!await limit(db,'oauth-ip:'+ip,600,8,t)||!await limit(db,'global-oauth',600,100,t))return json({error:'Too many attempts. Try again later.'},429,{'retry-after':'600'});
 const state=randomToken(),browser=randomToken(),verifier=randomToken(),nonce=randomToken();
 await db.prepare('INSERT INTO portal_oauth_states(id,browser_hash,provider,mode,nonce,verifier,expires) VALUES(?,?,?,?,?,?,?)').bind(mac(env.WORKFLOW_AUTH_SECRET,'oauth-state',state),mac(env.WORKFLOW_AUTH_SECRET,'oauth-browser',browser),id,mode,nonce,verifier,t+STATE_TTL).run();
 const a=new URL(p.authorize);
 const params={client_id:p.clientId,redirect_uri:callback(env,id),response_type:'code',scope:p.scope,state};
 if(id!=='github')params.nonce=nonce;
 if(id==='apple')params.response_mode='form_post';
 if(p.pkce){params.code_challenge=createHash('sha256').update(verifier).digest('base64url');params.code_challenge_method='S256'}
 a.search=new URLSearchParams(params).toString();
 return redirect(a.href,[stateCookie(browser)]);
}
async function bodyLimited(response,max=131072){
 const reader=response.body?.getReader();
 if(!reader)throw Error('Missing body');
 let n=0;const chunks=[];
 for(;;){const r=await reader.read();if(r.done)break;n+=r.value.byteLength;if(n>max){await reader.cancel();throw Error('Oversized body')}chunks.push(r.value)}
 return Buffer.concat(chunks).toString('utf8');
}
async function providerJSON(url,options={}){
 const response=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('OAuth provider unavailable');
 return JSON.parse(await bodyLimited(response));
}
// Trust only pinned provider key endpoints and the fixed RS256 algorithm.
async function verifyIDToken(token,id,p,state){
 if(!maxToken(token))throw Error('Missing ID token');
 const parts=token.split('.');if(parts.length!==3||parts.some(s=>!s||!(/^[A-Za-z0-9_-]+$/).test(s)))throw Error('Invalid ID token');
 const h=decode(parts[0]),claims=decode(parts[1]),t=now();
 if(h.alg!=='RS256'||typeof h.kid!=='string'||!h.kid||h.kid.length>200)throw Error('Invalid token algorithm');
 const issuers=id==='google'?['https://accounts.google.com','accounts.google.com']:['https://appleid.apple.com'];
 if(!issuers.includes(claims.iss)||claims.aud!==p.clientId||claims.azp!==undefined&&claims.azp!==p.clientId||!Number.isInteger(claims.exp)||claims.exp<=t||!Number.isInteger(claims.iat)||claims.iat>t+60||claims.iat<t-STATE_TTL-60||claims.nbf!==undefined&&(!Number.isInteger(claims.nbf)||claims.nbf>t+60)||!safeEqual(claims.nonce,state.nonce))throw Error('Invalid ID token claims');
 const jwks=await providerJSON(p.keys),keys=Array.isArray(jwks.keys)?jwks.keys.filter(k=>k.kid===h.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig')):[];
 if(keys.length!==1)throw Error('Unknown signing key');
 const key=await crypto.subtle.importKey('jwk',keys[0],{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,Buffer.from(parts[2],'base64url'),Buffer.from(parts[0]+'.'+parts[1])))throw Error('Invalid token signature');
 const verified=claims.email_verified===true||id==='apple'&&claims.email_verified==='true';
 return identity(claims.sub,verified?claims.email:null);
}
function identity(subject,email){
 email=normalizeEmail(email);
 if(typeof subject!=='string'||!subject||subject.length>255||!email)throw Error('Unverified identity');
 return {subject,email};
}
async function exchange(env,id,p,state,code){
 const params={client_id:p.clientId,client_secret:p.clientSecret,redirect_uri:callback(env,id),grant_type:'authorization_code',code};
 if(p.pkce)params.code_verifier=state.verifier;
 const token=await providerJSON(p.token,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',accept:'application/json'},body:new URLSearchParams(params)});
 if(id!=='github')return verifyIDToken(token.id_token,id,p,state);
 if(!maxToken(token.access_token)||String(token.token_type).toLowerCase()!=='bearer')throw Error('Missing access token');
 // Never store the provider token or fetch repositories, contacts, or files.
 const headers={authorization:'Bearer '+token.access_token,accept:'application/vnd.github+json','user-agent':'Pidailey-Workflow','x-github-api-version':'2022-11-28'};
 const [user,emails]=await Promise.all([providerJSON('https://api.github.com/user',{headers}),providerJSON('https://api.github.com/user/emails?per_page=100',{headers})]);
 if(!Number.isSafeInteger(user.id)||user.id<=0||!Array.isArray(emails))throw Error('Invalid identity');
 const matches=emails.filter(e=>e.primary===true&&e.verified===true);
 if(matches.length!==1)throw Error('Unverified primary email');
 return identity(String(user.id),matches[0].email);
}
async function createSession(env,id,p,state,person){
 const db=env.WORKFLOW_DB,t=now(),subject=mac(env.WORKFLOW_AUTH_SECRET,'oauth-subject',id+':'+p.clientId+':'+person.subject);
 const account=randomToken(16),session=randomToken(),stmts=[];
 // A provider identity is bound only when creating a fresh pending account.
 // Never grant login to an existing account merely because the emails match.
 if(state.mode==='signup'){
  stmts.push(db.prepare("INSERT INTO portal_accounts(id,email,salt,password_hash,status,revision,created,updated) SELECT ?,?,?,'oauth-only','pending',1,?,? WHERE NOT EXISTS(SELECT 1 FROM portal_oauth_identities WHERE provider=? AND subject_hash=?) ON CONFLICT(email) DO NOTHING").bind(account,person.email,randomSalt(),t,t,id,subject));
  stmts.push(db.prepare('INSERT INTO portal_oauth_identities(provider,subject_hash,account_id) SELECT ?,?,id FROM portal_accounts WHERE id=? AND email=? ON CONFLICT(provider,subject_hash) DO NOTHING').bind(id,subject,account,person.email));
 }
 stmts.push(db.prepare("INSERT INTO portal_sessions(id,account_id,expires,created) SELECT ?,a.id,?,? FROM portal_oauth_identities i JOIN portal_accounts a ON i.account_id=a.id WHERE i.provider=? AND i.subject_hash=? AND a.email=? AND a.status IN ('pending','approved')").bind(sessionHash(env,session),t+TTL,t,id,subject,person.email));
 const results=await db.batch(stmts);
 if(results.at(-1)?.meta?.changes!==1)throw Error('Account not available');
 return session;
}
export async function finishOAuth(req,env,id){
 const p=provider(env,id);if(!p)return notFound();
 let state=null;
 try{
  let q;
  if(id==='apple'){
   if(req.method!=='POST'||!req.headers.get('content-type')?.toLowerCase().startsWith('application/x-www-form-urlencoded')||Number(req.headers.get('content-length')||0)>16384)return notFound();
   q=new URLSearchParams(await bodyLimited(req,16384));
  }else{
   if(req.method!=='GET'||req.url.length>16384)return notFound();q=new URL(req.url).searchParams;
  }
  const st=q.get('state'),browser=readStateCookie(req);
  if(q.getAll('state').length!==1||!validToken(st)||!browser)return failure(null);
  // Delete and return atomically; copied authorization responses cannot replay.
  state=await env.WORKFLOW_DB.prepare('DELETE FROM portal_oauth_states WHERE id=? AND browser_hash=? AND provider=? AND expires>? RETURNING mode,nonce,verifier').bind(mac(env.WORKFLOW_AUTH_SECRET,'oauth-state',st),mac(env.WORKFLOW_AUTH_SECRET,'oauth-browser',browser),id,now()).first();
  const code=q.get('code');
  if(!state||q.has('error')||q.getAll('code').length!==1||typeof code!=='string'||!code||code.length>4096)return failure(state?.mode);
  const person=await exchange(env,id,p,state,code);
  const session=await createSession(env,id,p,state,person);
  return redirect('/',[stateCookie('',0),cookie(session)]);
 }catch{return failure(state?.mode)}
}
export async function pruneOAuth(env){
 if(!env.WORKFLOW_DB)return;
 try{await env.WORKFLOW_DB.prepare('DELETE FROM portal_oauth_states WHERE id IN (SELECT id FROM portal_oauth_states WHERE expires<? LIMIT 500)').bind(now()).run()}catch(e){if(!String(e).includes('no such table'))throw e}
}
