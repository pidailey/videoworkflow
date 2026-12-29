import {createHash,createHmac,hkdfSync,randomUUID,timingSafeEqual} from 'node:crypto';
import {currentAccount,readCookie,sessionHash} from './auth.js';
import {ServiceError,SERVICES,advance,canonical,exact,finalOutput,normalizeSpec,validateValue} from './platform-engine.js';

const DAY=86400,TTL=7*DAY,MAX_JOBS=64,MAX_TRIGGERS=12,DAILY_CAP=6;
const BASE='/api/platform',META={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const res=(data,status=200)=>Response.json(data,{status,headers:META});
const err=(message,status)=>{throw new ServiceError(message,status)};
const outage=()=>res({error:'Service temporarily unavailable. Retry with the same request key.'},503);
const rawKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{8,96}$/.test(s);
const goodId=s=>typeof s==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(s);
const sha=s=>createHash('sha256').update(s).digest('hex');
const now=()=>Math.floor(Date.now()/1000);
const iso=t=>new Date(t*1000).toISOString();
const nextDay=t=>(Math.floor(t/DAY)+1)*DAY;
const sql=(db,s,...args)=>db.prepare(s).bind(...args);
const changes=x=>Number(x?.meta?.changes||0);
const authSQL="EXISTS (SELECT 1 FROM portal_key_accounts a WHERE a.id=? AND a.status='approved' AND a.access='full' AND a.revision=? AND a.owner_ref=? AND a.drive_profile=?)";
const durableGuard=a=>({sql:authSQL,args:[a.id,a.revision,a.owner_ref,a.drive_profile]});
async function humanGuard(req,env,a){
 const token=readCookie(req);if(!token)err('Sign in again before changing a job.',401);
 const b=await currentAccount(req,env);if(!b||['id','status','access','revision','email','owner_ref','drive_profile','key_created'].some(k=>b[k]!==a[k]))err('Account access changed. Sign in again.',403);
 return {sql:`EXISTS (SELECT 1 FROM portal_key_accounts a JOIN portal_key_sessions s ON s.account_id=a.id
 WHERE a.id=? AND a.revision=? AND a.owner_ref=? AND a.drive_profile=? AND a.status='approved' AND a.access='full'
 AND s.id=? AND s.key_created=? AND s.expires>unixepoch())`,
 args:[a.id,a.revision,a.owner_ref,a.drive_profile,sessionHash(env,token),a.key_created]};
}
const claimSQL="EXISTS (SELECT 1 FROM platform_service_triggers t WHERE t.id=? AND t.account_id=? AND t.revision=? AND t.enabled=1 AND t.account_revision=?)";
const codeError=(e)=>e instanceof ServiceError?res({error:e.message},e.status):outage();
const allowed=a=>a?.status==='approved'&&typeof a.id==='string'&&a.id.length>0&&Number.isSafeInteger(a.revision)&&a.revision>0&&['full','read_only'].includes(a.access);
const ensureWrite=a=>{if(a.access!=='full')err('This account is read-only.',403)};
async function bodyBytes(req,limit=32768){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))err('Use a JSON request.',415);
 const size=req.headers.get('content-length');if(size!==null&&(!/^\d+$/.test(size)||Number(size)>limit))err('Request is too large.',413);
 if(req.headers.has('content-encoding'))err('Send uncompressed JSON.',415);
 const rd=req.body?.getReader();if(!rd)err('A JSON body is required.',400);
 let total=0;const chunks=[];try{for(;;){const r=await rd.read();if(r.done)break;total+=r.value.byteLength;if(total>limit){await rd.cancel();err('Request is too large.',413)}chunks.push(r.value)}}finally{rd.releaseLock()}
 if(size!==null&&Number(size)!==total)err('Invalid body length.',400);
 const bytes=new Uint8Array(total);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length}return bytes;
}
function parse(bytes){try{const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!v||Array.isArray(v)||typeof v!=='object')throw Error();return v}catch{err('Invalid JSON request.',400)}}
async function read(req){return parse(await bodyBytes(req))}
function baseView(row,steps=null){
 const count=steps?.length??row.step_count,first=steps?.[0]?.service??row.first_service,single=count===1&&SERVICES.find(s=>s.id===first);
 return {id:row.id,status:row.status,revision:row.revision,trigger:row.trigger_kind,created_at:iso(row.created_at),...(single?{service:first,label:single.label}:{label:count+'-step workflow'})};
}
function detail(row){
 const spec=JSON.parse(row.spec_json),state=JSON.parse(row.state_json),base=baseView(row,spec.steps);
 const steps=spec.steps.map(s=>({id:s.id,service:s.service,status:state[s.id].status,...(state[s.id].error?{error:state[s.id].error}:{})}));
 return {...base,steps,output:finalOutput(spec.steps,state,row.status),...(row.status==='failed'?{error:steps.find(s=>s.status==='failed')?.error||'Step failed.'}:{})};
}
function savedSpec(spec,status){return JSON.stringify(status==='waiting_approval'?spec:{version:spec.version,steps:spec.steps})}
function triggerView(row){return {id:row.id,kind:row.kind,enabled:Boolean(row.enabled),revision:row.revision,created_at:iso(row.created_at),next_due:row.enabled&&row.kind==='daily_utc'?iso(row.next_due):null,...(row.kind==='webhook'?{path:BASE+'/hooks/'+row.id}:{})}}
function replay(row,fingerprint,t){if(row.request_digest!==fingerprint)err('Request key already used with different input.',409);if(row.expires_at<=t)err('This request key has expired; use a new key.',409);return {job:detail(row),replayed:true}}
async function createJob(env,a,spec,key,kind='manual',trigger=null,t=now(),manualRequest=null){
 if((kind==='manual')!==Boolean(manualRequest))err('No valid service authorization.',403);
 const db=env.WORKFLOW_DB,fp=sha(canonical(spec)),find=()=>sql(db,'SELECT * FROM platform_service_jobs WHERE account_id=? AND owner_ref=? AND request_key=?',a.id,a.owner_ref,key).first();
 const existing=await find();if(existing)return replay(existing,fp,t);
 const issued=await advance(spec),id=randomUUID();
 // Crypto/native steps may yield. Re-check the live linked grant at admission,
 // in addition to the account and trigger generation predicates *inside* SQL.
 if(trigger&&!await revalidate(env,trigger))err('Trigger is not authorized.',403);
 const guard=manualRequest?await humanGuard(manualRequest,env,a):durableGuard(a);
 const stmt=`INSERT INTO platform_service_jobs(id,account_id,owner_ref,request_key,request_digest,trigger_kind,trigger_id,status,revision,spec_json,state_json,approvals_json,created_at,expires_at)
 SELECT ?,?,?,?,?,?,?,?,1,?,?,'[]',?,? WHERE ${guard.sql}${trigger?' AND '+claimSQL:''} AND
 (SELECT count(*) FROM platform_service_jobs WHERE account_id=? AND created_at>?)<? ON CONFLICT(account_id,owner_ref,request_key) DO NOTHING`;
 const result=await sql(db,stmt,id,a.id,a.owner_ref,key,fp,kind,trigger?.id??null,issued.status,savedSpec(spec,issued.status),JSON.stringify(issued.state),t,t+TTL,...guard.args,...(trigger?[trigger.id,a.id,trigger.revision,a.revision]:[]),a.id,t-DAY,MAX_JOBS).run();
 const row=await find();if(!row){
  if(changes(result))err('Job outcome unconfirmed.',503);
  if(!(await sql(db,'SELECT 1 AS ok WHERE '+guard.sql,...guard.args).first()))err('Your account access changed. Sign in again.',403);
  if(trigger&&!(await sql(db,'SELECT 1 AS ok WHERE '+claimSQL,trigger.id,a.id,trigger.revision,a.revision).first()))err('This trigger changed. No job was created.',409);
  err('Daily service limit reached. Try again later.',429);
 }
 if(!changes(result))return replay(row,fp,t);
 return {job:detail(row),replayed:false};
}
async function approve(req,env,a,id,t){
 const body=await read(req);if(!exact(body,['revision','step_id'])||!Number.isSafeInteger(body.revision)||body.revision<1||typeof body.step_id!=='string')err('Invalid approval.',400);
 const db=env.WORKFLOW_DB,find=()=>sql(db,'SELECT * FROM platform_service_jobs WHERE account_id=? AND owner_ref=? AND id=? AND expires_at>?',a.id,a.owner_ref,id,t).first();
 const row=await find();if(!row)err('Job not found.',404);if(row.revision!==body.revision||row.status!=='waiting_approval')err('Job changed. Refresh before approving.',409);
 const spec=JSON.parse(row.spec_json),state=JSON.parse(row.state_json),step=spec.steps.find(s=>s.id===body.step_id);
 if(!step||!step.requires_approval||state[step.id]?.status!=='waiting_approval')err('That step is not awaiting approval.',409);
 const approvals=[...JSON.parse(row.approvals_json),step.id],result=await advance(spec,state,approvals);
 const guard=await humanGuard(req,env,a);
 const change=await sql(db,`UPDATE platform_service_jobs SET revision=revision+1,status=?,spec_json=?,state_json=?,approvals_json=? WHERE id=? AND account_id=? AND owner_ref=? AND revision=? AND expires_at>? AND ${guard.sql}`,result.status,savedSpec(spec,result.status),JSON.stringify(result.state),JSON.stringify(approvals),id,a.id,a.owner_ref,row.revision,t,...guard.args).run();
 if(!changes(change))err('Job or account changed. Refresh before approving.',409);return {job:detail(await find())};
}
function webhookKey(env,id){
 const master=env.PLATFORM_WEBHOOK_SECRET??env.WORKFLOW_AUTH_SECRET;
 if(typeof master!=='string'||!/^[0-9a-fA-F]{64}$/.test(master))err('Signed webhooks are not configured.',503);
 return Buffer.from(hkdfSync('sha256',Buffer.from(master,'hex'),Buffer.from('pidailey/platform/webhook/v1'),Buffer.from(id),32));
}
function template(request){
 const chosen=Object.create(null);for(const k of ['service','input','options','steps'])if(Object.hasOwn(request,k))chosen[k]=request[k];
 return normalizeSpec(chosen);
}
function validTriggerConfig(a){return typeof a.key_created==='string'&&a.key_created.length>0&&a.key_created.length<=100&&typeof a.owner_ref==='string'&&/^[a-f0-9]{64}$/.test(a.owner_ref)}
async function createTrigger(req,env,a,t){
 const b=await read(req);if(!exact(b,['idempotency_key','kind','input'],['service','options','steps'])||!rawKey(b.idempotency_key)||!['webhook','daily_utc'].includes(b.kind))err('Invalid trigger definition.',400);
 if(!validTriggerConfig(a)||typeof env.CONSOLE_SHARED?.workflowKeyGrant!=='function')err('Verified linked automation access is unavailable.',503);
 const spec=template(b),fp=sha(canonical({spec,kind:b.kind})),db=env.WORKFLOW_DB;
 const find=()=>sql(db,'SELECT * FROM platform_service_triggers WHERE account_id=? AND owner_ref=? AND request_key=?',a.id,a.owner_ref,b.idempotency_key).first();
 const existing=await find();if(existing){if(existing.request_digest!==fp)err('Request key already used.',409);return {trigger:triggerView(existing),replayed:true}}
 const id=randomUUID(),secret=b.kind==='webhook'?webhookKey(env,id):null;
 const guard=await humanGuard(req,env,a);
 const q=`INSERT INTO platform_service_triggers(id,account_id,account_revision,owner_ref,key_created,request_key,request_digest,kind,revision,enabled,spec_json,created_at,next_due)
 SELECT ?,?,?,?,?,?,?,?,1,1,?,?,? WHERE ${guard.sql}
 AND (SELECT count(*) FROM platform_service_triggers WHERE account_id=? AND enabled=1)<?
 AND (SELECT count(*) FROM platform_service_triggers WHERE account_id=? AND created_at>?)<32
 AND (?<>'daily_utc' OR (SELECT count(*) FROM platform_service_triggers WHERE kind='daily_utc' AND enabled=1)<?)
 ON CONFLICT(account_id,owner_ref,request_key) DO NOTHING`;
 const change=await sql(db,q,id,a.id,a.revision,a.owner_ref,a.key_created,b.idempotency_key,fp,b.kind,JSON.stringify(b.kind==='webhook'?{...spec,input:null}:spec),t,b.kind==='daily_utc'?nextDay(t):null,...guard.args,a.id,MAX_TRIGGERS,a.id,t-DAY,b.kind,DAILY_CAP).run();
 const row=await find();if(!row)err('Trigger capacity or account eligibility changed.',409);
 if(row.request_digest!==fp)err('Request key already used.',409);
 return {trigger:triggerView(row),replayed:!changes(change),...(secret&&changes(change)?{signing_secret:'whsec_'+secret.toString('base64')}:{})};
}
async function disableTrigger(req,env,a,id){
 const b=await read(req);if(!exact(b,['revision'])||!Number.isSafeInteger(b.revision)||b.revision<1)err('Supply the reviewed revision.',400);
 const db=env.WORKFLOW_DB,guard=await humanGuard(req,env,a);const out=await sql(db,`UPDATE platform_service_triggers SET enabled=0,revision=revision+1,spec_json='{}' WHERE account_id=? AND owner_ref=? AND id=? AND enabled=1 AND revision=? AND ${guard.sql}`,a.id,a.owner_ref,id,b.revision,...guard.args).run();
 const row=await sql(db,'SELECT * FROM platform_service_triggers WHERE account_id=? AND owner_ref=? AND id=?',a.id,a.owner_ref,id).first();
 if(!row)err('Trigger not found.',404);if(!changes(out))err('Trigger or account changed.',409);return {trigger:triggerView(row)};
}
// Durable triggers are explicit grants, not permanent copies of a session.
// Check both authoritative account sources again immediately before execution.
async function revalidate(env,tr){
 const a=await sql(env.WORKFLOW_DB,"SELECT id,email,drive_profile,owner_ref,revision,status,access FROM portal_key_accounts WHERE id=? AND revision=? AND owner_ref=? AND status='approved' AND access='full'",tr.account_id,tr.account_revision,tr.owner_ref).first();
 if(!a)return null;
 const live=await env.CONSOLE_SHARED?.workflowKeyGrant({profile:a.drive_profile,email:a.email,keyCreated:tr.key_created});
 return live&&live.profile===a.drive_profile&&live.email===a.email&&live.ownerRef===a.owner_ref&&live.keyCreated===tr.key_created&&live.access==='full'?a:null;
}
async function handleHook(req,env,id,t){
 if(req.method!=='POST'||req.headers.has('cookie')||req.headers.has('origin'))err('Authenticated sender required.',401);
 const eid=req.headers.get('webhook-id'),ts=req.headers.get('webhook-timestamp')||'',signatures=req.headers.get('webhook-signature')||'';
 if(!rawKey(eid)||!/^\d{10}$/.test(ts)||Math.abs(t-Number(ts))>300||!signatures||signatures.length>512)err('Invalid delivery signature.',401);
 const bytes=await bodyBytes(req);
 const expected=createHmac('sha256',webhookKey(env,id)).update(eid+'.'+ts+'.').update(bytes).digest();
 const ok=signatures.split(' ').slice(0,8).some(s=>{if(!/^v1,[A-Za-z0-9+/]{43}=$/.test(s))return false;const v=Buffer.from(s.slice(3),'base64');return v.length===expected.length&&timingSafeEqual(v,expected)});
 if(!ok)err('Invalid delivery signature.',401);
 const tr=await sql(env.WORKFLOW_DB,"SELECT * FROM platform_service_triggers WHERE id=? AND kind='webhook' AND enabled=1",id).first();
 if(!tr)err('Trigger not found.',404);
 const window=Math.floor(t/60)*60;
 const permitted=await sql(env.WORKFLOW_DB,"INSERT INTO portal_key_limits(bucket,window,count) VALUES(?,?,1) ON CONFLICT(bucket,window) DO UPDATE SET count=count+1 WHERE count<60",'platform-signed-hook:'+id,window).run();
 if(!changes(permitted))err('Too many signed deliveries. Retry later.',429);
 const a=await revalidate(env,tr);if(!a)err('Trigger is not authorized.',403);
 const b=parse(bytes);if(!exact(b,['input']))err('Expected an input value.',400);
 const spec=JSON.parse(tr.spec_json);spec.input=validateValue(b.input);
 const r=await createJob(env,a,spec,'hook:'+id+':'+eid,'webhook',tr,t);
 // The webhook credential authorizes a trigger only, not reading job results.
 return res({accepted:true,job_id:r.job.id,replayed:r.replayed},r.replayed?200:202);
}
export async function handlePlatformServices(req,env,context={}){
 try{
  const u=new URL(req.url),path=u.pathname,m=req.method,t=now(),db=env.WORKFLOW_DB;
  if(!db||!env.WORKFLOW_ORIGIN)return outage();
  if(u.origin!==env.WORKFLOW_ORIGIN||u.search||u.hash)return res({error:'Not found.'},404);
  const hook=/^\/api\/platform\/hooks\/([a-f0-9-]{36})$/.exec(path);if(hook&&goodId(hook[1]))return await handleHook(req,env,hook[1],t);
  if(req.headers.get('sec-fetch-site')==='cross-site'||(req.headers.has('origin')&&req.headers.get('origin')!==u.origin)||(m!=='GET'&&req.headers.get('origin')!==u.origin))return res({error:'Access denied.'},403);
  const a=context.account;if(!a?.id)return res({error:'Sign in required.'},401);if(!allowed(a))return res({error:'Access denied.'},403);
  if(path===BASE+'/services'&&m==='GET'){
   const canRun=a.access==='full',canAutomate=canRun&&validTriggerConfig(a)&&typeof env.CONSOLE_SHARED?.workflowKeyGrant==='function';
   const triggers=canRun?['manual']:[];if(canAutomate){triggers.push('daily_utc');const secret=env.PLATFORM_WEBHOOK_SECRET??env.WORKFLOW_AUTH_SECRET;if(typeof secret==='string'&&/^[0-9a-fA-F]{64}$/.test(secret))triggers.push('webhook')}
   return res({services:SERVICES,triggers,can_run:canRun,can_create_triggers:canAutomate});
  }
  if(path===BASE+'/jobs'&&m==='GET'){
   const rows=await sql(db,"SELECT id,status,revision,trigger_kind,created_at,json_array_length(spec_json,'$.steps') AS step_count,json_extract(spec_json,'$.steps[0].service') AS first_service FROM platform_service_jobs WHERE account_id=? AND owner_ref=? AND expires_at>? ORDER BY created_at DESC,id DESC LIMIT 64",a.id,a.owner_ref,t).all();
   return res({jobs:rows.results.map(row=>baseView(row))});
  }
  if(path===BASE+'/jobs'&&m==='POST'){
   ensureWrite(a);const b=await read(req);if(!exact(b,['idempotency_key','input'],['service','options','steps'])||!rawKey(b.idempotency_key))err('Invalid request key or job fields.',400);
   const r=await createJob(env,a,template(b),'manual:'+b.idempotency_key,'manual',null,t,req);return res(r,r.replayed?200:201);
  }
  const job=/^\/api\/platform\/jobs\/([a-f0-9-]{36})(\/approve)?$/.exec(path);
  if(job&&goodId(job[1])){
   if(!job[2]&&m==='GET'){const row=await sql(db,'SELECT * FROM platform_service_jobs WHERE account_id=? AND owner_ref=? AND id=? AND expires_at>?',a.id,a.owner_ref,job[1],t).first();return row?res({job:detail(row)}):res({error:'Job not found.'},404)}
   if(job[2]&&m==='POST'){ensureWrite(a);return res(await approve(req,env,a,job[1],t))}
  }
  if(path===BASE+'/triggers'&&m==='GET'){
   const rows=await sql(db,'SELECT id,kind,enabled,revision,created_at,next_due FROM platform_service_triggers WHERE account_id=? AND owner_ref=? ORDER BY created_at DESC,id DESC LIMIT 64',a.id,a.owner_ref).all();
   return res({triggers:rows.results.map(triggerView)});
  }
  if(path===BASE+'/triggers'&&m==='POST'){ensureWrite(a);const r=await createTrigger(req,env,a,t);return res(r,r.replayed?200:201)}
  const disable=/^\/api\/platform\/triggers\/([a-f0-9-]{36})\/disable$/.exec(path);
  if(disable&&goodId(disable[1])&&m==='POST'){ensureWrite(a);return res(await disableTrigger(req,env,a,disable[1]))}
  return res({error:'Not found.'},404);
 }catch(e){return codeError(e)}
}
export async function runPlatformSchedules(env,scheduledTime){
 const db=env.WORKFLOW_DB,t=now(),tick=Math.floor(scheduledTime/1000);
 if(!db||!Number.isSafeInteger(scheduledTime)||!Number.isSafeInteger(tick)||tick>t+300||t-tick>=DAY)return {processed:0};
 const slot=Math.floor(tick/DAY);let processed=0;
 // No global backlog/replay flood: skip missed days, run at most once for the
 // current UTC slot. The enabled schedule cap equals this bounded sweep.
 const pending=await sql(db,"SELECT * FROM platform_service_triggers WHERE enabled=1 AND kind='daily_utc' AND next_due<=? ORDER BY next_due,id LIMIT ?",tick,DAILY_CAP).all();
 for(const tr of pending.results){
  try{
   const a=await revalidate(env,tr);if(!a)continue;
   const spec=JSON.parse(tr.spec_json);await createJob(env,a,spec,'daily:'+tr.id+':'+slot,'schedule',tr,t);
   const advanced=await sql(db,'UPDATE platform_service_triggers SET next_due=? WHERE id=? AND enabled=1 AND revision=? AND next_due=?',nextDay(tick),tr.id,tr.revision,tr.next_due).run();if(changes(advanced))processed++;
  }catch{/* Failure of one private account cannot stall other scheduled jobs. */}
 }
 await db.prepare('DELETE FROM platform_service_jobs WHERE id IN (SELECT id FROM platform_service_jobs WHERE expires_at<=? ORDER BY expires_at LIMIT 256)').bind(t).run();
 await db.prepare('DELETE FROM platform_service_triggers WHERE id IN (SELECT id FROM platform_service_triggers WHERE enabled=0 AND created_at<=? LIMIT 64)').bind(t-TTL).run();
 return {processed};
}
