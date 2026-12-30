// Owner-authorized private setup, receipt and retry orchestration. Public
// webhook data is never a provisioning command or a source of authorization.
import {driveProviderCredentials} from './drive-provider-config.js';
import {secretReady,mac} from './crypto.js';
import {HOOK_PATH,HOOK_URL,receiveDriveActivation,drainDriveWake,pruneDriveWakes} from './composio-drive-webhook.js';
import {bootstrapDriveHook as bootstrapSubscription} from './composio-drive-bootstrap.js';
import {sealedHookStorage} from './drive-hook-seal.js';
export {HOOK_PATH};
const epoch=()=>Math.floor(Date.now()/1000);
const scopeValid=(row,creds,project)=>!!row&&!!creds?.dedicated&&/^pr_[A-Za-z0-9_-]{1,180}$/.test(row.project_id||'')&&(project===undefined||project===row.project_id)&&row.auth_config_id===creds.config&&row.provider_user_id===creds.user&&creds.user.length<=200;
const result=status=>({status});
const publicResponse=status=>new Response(null,{status,headers:{'cache-control':'no-store'}});
const setupRow=db=>db.prepare('SELECT project_id,auth_config_id,provider_user_id,state,create_attempted,setup_attempts,next_attempt,lease,lease_until,verified_at FROM workflow_drive_hook_setup WHERE id=1').first();
async function scope(env,setup=null){
 const db=env.WORKFLOW_DB,creds=driveProviderCredentials(env);
 if(!db||!secretReady(env.WORKFLOW_AUTH_SECRET)||!creds?.dedicated)return null;
 const row=setup||await setupRow(db);if(!scopeValid(row,creds,env.WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID))return null;
 const config={projectId:row.project_id,authConfig:creds.config,userId:creds.user,keyBinding:mac(env.WORKFLOW_AUTH_SECRET,'drive-hook-provider-key-v1',creds.key)};
 return {db,creds,row,config,storage:sealedHookStorage(db,env.WORKFLOW_AUTH_SECRET,config)};
}
const identityArgs=s=>[s.config.projectId,s.config.authConfig,s.config.userId];
const sameScope='project_id=? AND auth_config_id=? AND provider_user_id=?';
export async function driveHookStatus(env){
 const unavailable={ready:false,verified:false,bootstrapPending:false,due:false,state:'unavailable',established:null};
 if(!env.WORKFLOW_DB)return {...unavailable,state:'unconfigured',established:false};
 let row=null;
 try{
  row=await setupRow(env.WORKFLOW_DB);if(!row)return {...unavailable,state:'unconfigured',established:false};
  const established=row.state==='ready';
  const s=await scope(env,row);
  if(!s)return {...unavailable,state:established?'unavailable':row.state,established};
  const {db,storage}=s,t=epoch();
  const ready=established&&!!await storage.load();
  const bootstrapPending=['pending','uncertain'].includes(row.state)&&row.setup_attempts<5&&row.next_attempt<=t&&row.lease_until<=t;
  let due=false;
  if(ready){const work=await db.prepare("SELECT EXISTS(SELECT 1 FROM workflow_drive_wakes WHERE binding_hash=? AND ((status='pending' AND attempts<5 AND created>? AND next_attempt<=?) OR (status='working' AND lease_until<=?))) due").bind(await storage.bindingHash(),t-86400,t,t).first();due=work?.due===1||work?.due===true}
  return {ready,verified:ready&&Number.isInteger(row.verified_at),bootstrapPending,due,state:established&&!ready?'unavailable':row.state,established};
 }catch{return {...unavailable,established:row?.state==='ready'?true:null}}
}
// Never mounted as HTTP. Only an explicitly armed, exact private account
// scope can lease setup. A lost create response can reconcile by GET only.
export async function bootstrapDriveHook(env,fetcher=fetch,verifyScope){
 try{
  const s=await scope(env);if(!s)return result('blocked');
  const {db,row,storage,creds}=s,t=epoch();
  if(row.state==='ready')return result(await storage.load()?'ready':'blocked');
  if(typeof verifyScope!=='function'||!['pending','uncertain'].includes(row.state)||row.setup_attempts>=5||row.next_attempt>t||row.lease_until>t)return result('blocked');
  let lease=null;
  const auth=async()=>{
   const r=await setupRow(db);
   return scopeValid(r,creds,env.WORKFLOW_DRIVE_COMPOSIO_PROJECT_ID)&&r.project_id===s.config.projectId&&['pending','uncertain'].includes(r.state)&&(lease===null?r.setup_attempts<5&&r.next_attempt<=epoch()&&r.lease_until<=epoch():r.lease===lease&&r.lease_until>epoch());
  };
  const withSetupLease=async work=>{
   lease=crypto.randomUUID().replaceAll('-','');
   const at=epoch();
   const lock=await db.prepare("UPDATE workflow_drive_hook_setup SET lease=?,lease_until=?,setup_attempts=setup_attempts+1 WHERE id=1 AND "+sameScope+" AND state IN ('pending','uncertain') AND setup_attempts<5 AND next_attempt<=? AND lease_until<=?").bind(lease,at+180,...identityArgs(s),at,at).run();
   if(lock.meta?.changes!==1)return result('busy');
   try{
    let out;try{out=await verifyScope(s.config)===true?await work():result('blocked')}catch{out=result('uncertain')}
    const state=['ready','conflict','unsupported','blocked'].includes(out?.status)?out.status:'uncertain';
    const now=epoch();
    const saved=await db.prepare("UPDATE workflow_drive_hook_setup SET state=?,next_attempt=?,lease=NULL,lease_until=0 WHERE id=1 AND "+sameScope+" AND lease=? AND lease_until>? AND state IN ('pending','uncertain')").bind(state,now+(state==='uncertain'?Math.min(120*2**row.setup_attempts,1800):0),...identityArgs(s),lease,now).run();
    return saved.meta?.changes===1?out:result('uncertain');
   }finally{try{await db.prepare('UPDATE workflow_drive_hook_setup SET lease=NULL,lease_until=0 WHERE id=1 AND lease=?').bind(lease).run()}catch{}}
  };
  const claimCreateIntent=async()=>{
   if(!lease||!await auth())return false;
   const r=await db.prepare("UPDATE workflow_drive_hook_setup SET create_attempted=1 WHERE id=1 AND "+sameScope+" AND lease=? AND lease_until>? AND create_attempted=0 AND state IN ('pending','uncertain')").bind(...identityArgs(s),lease,epoch()).run();
   return r.meta?.changes===1;
  };
  return await bootstrapSubscription({apiKey:creds.key,setupApiKey:env.WORKFLOW_DRIVE_WEBHOOK_SETUP_API_KEY,authConfig:s.config.authConfig,isSetupAuthorized:auth,persistSecret:storage.persistSecret,loadReceipt:storage.loadReceipt,persistReceipt:storage.persistReceipt,withSetupLease,claimCreateIntent,fetcher});
 }catch{return result('uncertain')}
}
export async function runDriveWake(env,receipt=null){
 try{
  const s=await scope(env);if(!s||s.row.state!=='ready'||!await s.storage.load()||typeof env.CONSOLE_SHARED?.reconcileDriveActivation!=='function')return result('blocked');
  return await drainDriveWake(s.db,target=>env.CONSOLE_SHARED.reconcileDriveActivation(target),Date.now,receipt,await s.storage.bindingHash());
 }catch{return result('unavailable')}
}
export async function pruneDriveHook(env){try{if(env.WORKFLOW_DB)await pruneDriveWakes(env.WORKFLOW_DB)}catch{}}
export async function handleDriveHook(req,env,ctx){
 const u=new URL(req.url);if(req.method!=='POST'||u.origin!==new URL(HOOK_URL).origin||u.pathname!==HOOK_PATH||u.search||u.hash)return publicResponse(404);
 try{
  const s=await scope(env);if(!s||s.row.state!=='ready')return publicResponse(503);
  const secret=await s.storage.load();if(!secret)return publicResponse(503);
  const bindingHash=await s.storage.bindingHash();
  return receiveDriveActivation(req,env,ctx,{config:{...s.config,secret},bindingHash,kick:id=>runDriveWake(env,id),markVerified:async id=>{
   // This marker proves an actual valid signed, scoped activation made it
   // to durable storage. Setup success alone never establishes delivery.
   const r=await s.db.prepare("UPDATE workflow_drive_hook_setup SET verified_at=COALESCE(verified_at,?) WHERE id=1 AND "+sameScope+" AND state='ready' AND EXISTS(SELECT 1 FROM workflow_drive_wakes WHERE id=? AND binding_hash=?)").bind(epoch(),...identityArgs(s),id,bindingHash).run();
   return r.meta?.changes===1;
  }});
 }catch{return publicResponse(503)}
}
