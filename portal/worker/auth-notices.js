import {randomToken,validId} from './crypto.js';

// Separate from successful session issuance. Receipts contain a random event
// reference, bounded retry metadata, verified email and coarse Cloudflare location.
// No headers, IP addresses, coordinates, credentials or session data are retained.
const locationName=v=>{
 if(typeof v!=='string')return null;
 const name=v.normalize('NFC').trim();
 return [...name].length<=64&&/^\p{L}[\p{L}\p{M} .'’\-]*$/u.test(name)?name:null;
};
const verifiedEmailValue=v=>{
 if(typeof v!=='string')return null;
 const email=v.trim().toLowerCase();
 return email.length<=254&&/^[a-z0-9._%+~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(email)&&!email.split('@')[0].startsWith('.')&&!email.split('@')[0].endsWith('.')&&!email.includes('..')?email:null;
};
export const authenticationLocation=(cf,verifiedEmail=null)=>({schema:4,city:locationName(cf?.city),country:typeof cf?.country==='string'&&/^[A-Z]{2}$/.test(cf.country)?cf.country:null,email:verifiedEmailValue(verifiedEmail)});
const now=()=>Math.floor(Date.now()/1000);
const MAX_AGE=86400,RETRY_WAIT=300;
const ready=env=>!!env.WORKFLOW_DB&&typeof env.CONSOLE_SHARED?.authenticationNotice==='function';
async function dispatch(env,id,t=now()){
 if(!ready(env)||!validId(id))return;
 const db=env.WORKFLOW_DB;
 try{
  const claim=await db.prepare('UPDATE portal_auth_notice_receipts SET attempts=attempts+1,next_attempt=? WHERE id=? AND attempts<3 AND next_attempt<=? AND created>? AND created<=?').bind(t+RETRY_WAIT,id,t,t-MAX_AGE,t).run();
  if(claim.meta?.changes!==1)return;
  // The receiver deduplicates this exact opaque event against its durable
  // outbox. No provider retry or destination is selected by the Portal.
  if(await env.CONSOLE_SHARED.authenticationNotice(id)===true)
   await db.prepare('DELETE FROM portal_auth_notice_receipts WHERE id=?').bind(id).run();
 }catch{/* Notification availability must never invalidate the login. */}
}
export async function recoverAuthenticationNotices(env){
 if(!ready(env))return;
 const db=env.WORKFLOW_DB,t=now();
 try{
  await db.prepare('DELETE FROM portal_auth_notice_receipts WHERE id IN (SELECT id FROM portal_auth_notice_receipts WHERE created<=? OR (attempts>=3 AND next_attempt<=?) LIMIT 100)').bind(t-MAX_AGE,t).run();
  const due=await db.prepare('SELECT id FROM portal_auth_notice_receipts WHERE attempts<3 AND next_attempt<=? AND created>? AND created<=? ORDER BY next_attempt,created,id LIMIT 10').bind(t,t-MAX_AGE,t).all();
  for(const row of due.results||[])await dispatch(env,row.id);
 }catch{/* Legacy or unavailable storage cannot block auth or pruning. */}
}
export async function recordAuthenticationNotice(env,ctx,sessionHash,cf,verifiedEmail){
 if(!ready(env))return;
 const details=authenticationLocation(cf,verifiedEmail),detailsJson=details.city||details.country||details.email?JSON.stringify(details):null;
 const task=(async()=>{
  try{
   const db=env.WORKFLOW_DB,t=now(),id=randomToken(16);
   // Guard the committed session locally. The digest is never retained
   // in a receipt or sent through the private RPC.
   const result=await db.prepare('INSERT INTO portal_auth_notice_receipts(id,created,next_attempt,details_json) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM portal_key_sessions WHERE id=? AND expires>?) AND (SELECT COUNT(*) FROM portal_auth_notice_receipts)<100').bind(id,t,t,detailsJson,sessionHash,t).run();
   if(result.meta?.changes===1)await dispatch(env,id);
   await recoverAuthenticationNotices(env);
  }catch{/* Authentication success is independent of the notification path. */}
 })();
 try{if(typeof ctx?.waitUntil==='function')ctx.waitUntil(task);else await task}catch{}
}
