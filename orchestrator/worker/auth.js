// No public token issuer. An independently authorized control plane mints
// short-lived scoped tokens outside this service; this verifier never logs them.
export const AUDIENCE='pidailey-orchestration-shadow-v1';
export const safeRun=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
export const safeAccount=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
export const safeAgent=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}$/.test(v);
export const safeIdentity=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,95}$/.test(v);
export const hex64=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export const hex40=v=>typeof v==='string'&&/^[0-9a-f]{40}$/.test(v);
export const secretReady=v=>hex64(v)&&!/^0+$/.test(v);
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
export const bytesToHex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
export async function digest(v){return bytesToHex(await crypto.subtle.digest('SHA-256',typeof v==='string'?encoder.encode(v):v))}
export function b64url(bytes){let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function unb64(s){if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s))throw Error('invalid encoding');const out=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),x=>x.charCodeAt(0));if(b64url(out)!==s)throw Error('noncanonical encoding');return out}
function secretBytes(secret){return Uint8Array.from(secret.match(/../g),s=>parseInt(s,16))}
export async function verifyToken(request,secret,t,portalSecret){
 try{
  if(!secretReady(secret))return null;
  const a=request.headers.get('authorization');if(!a||a.length>2048)return null;
  const m=/^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(a);if(!m)return null;
  const [,encoded,signature]=m,sig=unb64(signature);if(sig.length!==32)return null;
  const p=JSON.parse(decoder.decode(unb64(encoded)));
  if(!p||typeof p!=='object'||Array.isArray(p)||!['owner','coordinator','agent','planner','viewer'].includes(p.role))return null;
  // The unverified account and role select a signing domain, not authority.
  // Only portal-prefixed planner/viewer claims use the distinct portal key.
  // Console plan claims use the private key and an exact opaque account namespace.
  const planRole=['planner','viewer'].includes(p.role);
  const portalPlan=planRole&&typeof p.account_id==='string'&&p.account_id.startsWith('portal-')&&p.account_id.length>7;
  const consolePlan=planRole&&typeof p.account_id==='string'&&/^console-(?:drive|master)-[0-9a-f]{64}$/.test(p.account_id)&&p.sub===p.account_id;
  if(planRole&&(!portalPlan&&!consolePlan||portalSecret===secret||portalPlan&&!secretReady(portalSecret)))return null;
  const signingSecret=portalPlan?portalSecret:secret;
  const key=await crypto.subtle.importKey('raw',secretBytes(signingSecret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('HMAC',key,sig,encoder.encode(encoded)))return null;
  const fields=p.role==='agent'?'account_id,agent,aud,exp,iat,role,run_id,sub':'account_id,aud,exp,iat,role,run_id,sub';
  if(Object.keys(p).sort().join(',')!==fields||p.aud!==AUDIENCE||!safeIdentity(p.sub)||!safeRun(p.run_id)||!safeAccount(p.account_id))return null;
  if(!Number.isSafeInteger(p.iat)||!Number.isSafeInteger(p.exp)||p.iat<0||p.iat>t+5||p.exp<=t||p.exp<=p.iat||p.exp-p.iat>900)return null;
  if(p.role==='agent'&&!safeAgent(p.agent))return null;
  return Object.freeze(p);
 }catch{return null}
}

// Coordinator-only endpoint calls this after reading the exact account plan.
// Domain-separated manual-choice receipt is never an actor bearer token.
export async function signSelectionReceipt(payload,secret){
 if(!secretReady(secret)||payload.aud!=='pidailey-assignment-selection-v1')throw Error('unavailable');
 const encoded=b64url(encoder.encode(JSON.stringify(payload)));
 const key=await crypto.subtle.importKey('raw',secretBytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=await crypto.subtle.sign('HMAC',key,encoder.encode(encoded));
 return encoded+'.'+b64url(new Uint8Array(signature));
}
