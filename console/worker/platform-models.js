// Optional model runtime registration and bounded metadata preflight.
// No prompts, inference dispatch, billing, public URLs, or provider keys.
import {technicalGuard,technicalBindings,driveRosterBounds} from './monitor.js';
import {canViewTechnical,canChange,sameConsoleActor} from './console-roles.js';

const ORIGIN='https://console.pidailey.workers.dev',PATH='/api/platform/models';
const MAX_BODY=2048,MAX_MANIFEST=32768,MAX_PROFILES=24,MAX_SAVED=16384,MAX_REPLY=4096;
const FRESH_MS=5*60*1000,DEADLINE_MS=8000;
const HEADERS={'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:HEADERS});
const denied=()=>json({error:'Model administration is not available for this account'},403);
const conflict=()=>json({error:'Model settings changed. Refresh before continuing.'},409);
const unavailable=()=>json({error:'Model settings temporarily unavailable'},503);
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys;
const safeRevision=v=>Number.isSafeInteger(v)&&v>=0;
const alias=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,47}$/.test(v)&&!/^(?:sk|key|token)[_-]/.test(v);
const modelId=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/.test(v)&&!v.includes('..')&&!v.includes('//');
const iso=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const hosted=new Set(['openai','anthropic','google','openrouter']);
const providerType=v=>v==='ollama'?'local':hosted.has(v)?'byok':null;
const catalogItem=(id,label,model,license,source,packageGb,hardware,capabilities)=>Object.freeze({id,label,provider:'ollama',model,license,source,packageGb,hardware,capabilities:Object.freeze(capabilities)});
export const MODEL_CATALOG=Object.freeze([
 catalogItem('qwen35-9b','Qwen3.5 9B','qwen3.5:9b','Apache-2.0','https://huggingface.co/Qwen/Qwen3.5-9B',6.6,'12–16 GB available RAM/VRAM recommended; measure context and concurrency.',['text','vision']),
 catalogItem('gpt-oss-20b','GPT OSS 20B','gpt-oss:20b','Apache-2.0 + usage policy','https://openai.com/index/introducing-gpt-oss/',14,'16 GB published minimum; allow additional runtime and context headroom.',['text','reasoning']),
 catalogItem('qwen36-35b','Qwen3.6 35B A3B','qwen3.6:35b-a3b','Apache-2.0','https://huggingface.co/Qwen/Qwen3.6-35B-A3B',23,'32 GB or more recommended; 35B total, 3B active does not mean 3B storage.',['text','vision','coding']),
 catalogItem('qwen4-35b','Qwen4 35B A3B','qwen4:35b-a3b','Apache-2.0','https://huggingface.co/Qwen/Qwen4-35B-A3B',37,'48 GB or more recommended; benchmark on the actual workstation.',['text','vision','coding'])
]);
const localModels=new Set(MODEL_CATALOG.map(x=>x.model));
const availableModel=(provider,model)=>modelId(model)&&(provider==='ollama'?localModels.has(model):hosted.has(provider)&&!['auto','free','router'].includes(model.toLowerCase()));

function scopeFor(actor){
 // The verified, stable Portal account plus identity binding (not mutable
 // profile, email, caller-supplied ID or session token) scopes registration.
 // The private master maintenance principal is separate.
 if(actor?.scope==='owner')return 'owner';
 const p=actor?.platformSnapshot,a=p?.account;
 if(actor?.scope==='drive'&&['admin','owner'].includes(p?.platform_role)&&actor.capabilities?.manage_technical===true&&a?.drive_profile===actor.profile&&/^[A-Za-z0-9_-]{22}$/.test(a?.id||'')&&/^[a-f0-9]{64}$/.test(a?.owner_ref||'')&&typeof actor.recheckPlatform==='function')return 'account:'+a.id+':'+a.owner_ref;
 return null;
}
function parse(text,max){if(typeof text!=='string'||text.length>max)return null;try{return JSON.parse(text)}catch{return null}}
// Server/deployment configuration, not a request field. Store opaque aliases
// to existing authorized private runner/secret-store records only. Secret
// values stay in that private store. Any invalid manifest fails closed.
export function scopedModelReferences(raw,scope){
 if(raw===undefined||raw===null||raw==='')return [];
 const entries=parse(raw,MAX_MANIFEST);
 if(!Array.isArray(entries)||entries.length>96)return null;
 const seen=new Set(),result=[];
 for(const e of entries){
  if(!exact(e,'id,models,provider,scope')||!alias(e.id)||typeof e.scope!=='string'||!/^(?:owner|account:[A-Za-z0-9_-]{22}:[a-f0-9]{64})$/.test(e.scope)||!providerType(e.provider)||!Array.isArray(e.models)||e.models.length<1||e.models.length>16||e.models.some(m=>!availableModel(e.provider,m))||new Set(e.models).size!==e.models.length)return null;
  const key=e.scope+'\0'+e.id;if(seen.has(key))return null;seen.add(key);
  if(e.scope===scope)result.push({id:e.id,provider:e.provider,type:providerType(e.provider),models:[...e.models]});
 }
 return result.length<=MAX_PROFILES?result:null;
}
async function bodyText(message,max,signal=null){
 const declared=message.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>max))return null;
 if(!message.body)return '';
 const reader=message.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let length=0,text='';
 const cancel=()=>{void reader.cancel().catch(()=>{})};signal?.addEventListener('abort',cancel,{once:true});
 try{for(;;){if(signal?.aborted)return null;const {done,value}=await reader.read();if(signal?.aborted)return null;if(done)return text+decoder.decode();length+=value.byteLength;if(length>max){cancel();return null}text+=decoder.decode(value,{stream:true})}}catch{return null}finally{signal?.removeEventListener('abort',cancel);reader.releaseLock()}
}
function validProfile(p){
 return exact(p,'consent,model,provider,reference,verifiedAt')&&alias(p.reference)&&providerType(p.provider)!==null&&availableModel(p.provider,p.model)&&p.consent===(providerType(p.provider)==='byok')&&(p.verifiedAt===null||iso(p.verifiedAt));
}
async function readState(db,actor,scope,write){
 const row=await db.prepare('SELECT p.scope AS configScope,p.revision,p.payload,p.updated FROM (SELECT 1) anchor LEFT JOIN platform_model_profiles p ON p.scope=? WHERE '+technicalGuard(actor,write)).bind(scope,...technicalBindings(actor,driveRosterBounds())).first();
 if(!row)return {denied:true};
 if(row.configScope===null)return {revision:0,profiles:[],row:null};
 const profiles=parse(row.payload,MAX_SAVED);
 if(row.configScope!==scope||!safeRevision(row.revision)||row.revision===0||!iso(row.updated)||!Array.isArray(profiles)||profiles.length>MAX_PROFILES||profiles.some(p=>!validProfile(p))||new Set(profiles.map(x=>x.reference)).size!==profiles.length)return null;
 return {revision:row.revision,profiles,row};
}
function match(ref,p){return ref&&ref.id===p.reference&&ref.provider===p.provider&&ref.models.includes(p.model)}
function statusFor(profile,references,brokerConfigured,now){
 const ref=references.find(x=>match(x,profile));
 if(!ref)return 'reference_unavailable';
 if(!brokerConfigured)return 'broker_not_configured';
 if(!profile.verifiedAt)return 'unverified';
 const age=now-Date.parse(profile.verifiedAt);
 return age>=-5000&&age<=FRESH_MS?'preflight_verified':'stale';
}
function view(state,references,brokerConfigured){
 const now=Date.now();
 return {catalog:MODEL_CATALOG,references,config:{revision:state.revision,profiles:state.profiles.map(p=>({...p,type:providerType(p.provider),status:statusFor(p,references,brokerConfigured,now),executionReady:false}))},brokerConfigured,executionReady:false};
}
function validAction(body){
 if(body?.confirmed!==true||!safeRevision(body.expectedRevision)||!alias(body.reference))return false;
 if(body.action==='register')return exact(body,'action,confirmed,consent,expectedRevision,model,reference')&&typeof body.consent==='boolean'&&modelId(body.model);
 return ['remove','verify'].includes(body.action)&&exact(body,'action,confirmed,expectedRevision,reference');
}
function verifiedReply(value,request,now){
 // This signal can only come from a private service binding. Neither an
 // echoed browser flag nor presence of a key/reference constitutes proof.
 if(!exact(value,'available,credentialVerified,inferencePerformed,localOnly,model,modelVerified,noBilling,observedAt,provider,reference,schema,scope')||value.schema!==1||value.scope!==request.scope||value.reference!==request.reference||value.provider!==request.provider||value.model!==request.model||value.available!==true||value.modelVerified!==true||value.inferencePerformed!==false||value.noBilling!==true||value.localOnly!==(request.provider==='ollama')||value.credentialVerified!==(request.provider!=='ollama')||!iso(value.observedAt)||Date.parse(value.observedAt)<now-FRESH_MS||Date.parse(value.observedAt)>now+5000)return null;
 return value.observedAt;
}
async function verifyReference(binding,scope,profile){
 // Fixed destination and transport. No arbitrary browser URL, no public
 // fetch, no provider/job execution and no credentials in the request.
 if(typeof binding?.fetch!=='function')return null;
 const input={schema:1,scope,reference:profile.reference,provider:profile.provider,model:profile.model,purpose:'metadata_preflight',allowInference:false,allowBilling:false};
 const controller=new AbortController();let timeout;
 const work=(async()=>{try{
  const result=await binding.fetch(new Request('https://platform-model-runtime.internal/v1/preflight',{method:'POST',headers:{'content-type':'application/json','accept':'application/json'},body:JSON.stringify(input),redirect:'error',signal:controller.signal}));
  if(!result?.ok||result.redirected||result.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return null;
  return verifiedReply(parse(await bodyText(result,MAX_REPLY,controller.signal),MAX_REPLY),input,Date.now());
 }catch{return null}})();
 try{return await Promise.race([work,new Promise(resolve=>{timeout=setTimeout(()=>{controller.abort();resolve(null)},DEADLINE_MS)})])}finally{clearTimeout(timeout)}
}
async function writeState(db,actor,scope,state,profiles){
 const payload=JSON.stringify(profiles),revision=state.revision+1,stamp=new Date().toISOString(),guard=technicalGuard(actor,true),args=technicalBindings(actor,driveRosterBounds());
 if(!safeRevision(revision)||payload.length>MAX_SAVED)return false;
 const result=state.row?await db.prepare('UPDATE platform_model_profiles SET revision=?,payload=?,updated=? WHERE scope=? AND revision=? AND payload=? AND updated=? AND '+guard).bind(revision,payload,stamp,scope,state.revision,state.row.payload,state.row.updated,...args).run():await db.prepare('INSERT OR IGNORE INTO platform_model_profiles(scope,revision,payload,updated) SELECT ?,?,?,? WHERE '+guard).bind(scope,revision,payload,stamp,...args).run();
 return result?.meta?.changes===1;
}
export async function handlePlatformModels(request,env,context={}){
 const url=new URL(request.url),actor=context.actor,write=request.method==='POST',scope=scopeFor(actor);
 if(url.origin!==ORIGIN||url.pathname!==PATH||url.search||url.hash||!['GET','POST'].includes(request.method)||!scope||!canViewTechnical(actor)||write&&(!canChange(actor)||request.headers.get('origin')!==ORIGIN))return denied();
 if(write&&request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return json({error:'JSON required'},400);
 // Parent route performs existing fresh step-up for a delegated write. Its
 // recheck must represent that authenticated actor, not a browser role.
 const recheck=async()=>await sameConsoleActor(env.DB,actor)&&(!context.recheck||await context.recheck(write));
 try{
  if(!await recheck())return denied();
  const refs=scopedModelReferences(env.PLATFORM_MODEL_REFERENCES,scope);if(refs===null)return unavailable();
  const brokerConfigured=typeof env.PLATFORM_MODEL_RUNTIME?.fetch==='function';
  const state=await readState(env.DB,actor,scope,write);if(state?.denied)return denied();if(!state)return unavailable();
  if(!write)return await recheck()?json(view(state,refs,brokerConfigured)):denied();
  const body=parse(await bodyText(request,MAX_BODY),MAX_BODY);if(!validAction(body))return json({error:'Invalid model settings'},400);
  if(body.expectedRevision!==state.revision)return conflict();
  const profiles=[...state.profiles],position=profiles.findIndex(x=>x.reference===body.reference),ref=refs.find(x=>x.id===body.reference);
  let verifyFailed=false;
  if(body.action==='register'){
   if(!ref||!ref.models.includes(body.model)||body.consent!==(ref.type==='byok'))return json({error:'Approved reference and matching model required; BYOK requires consent'},409);
   const next={reference:ref.id,provider:ref.provider,model:body.model,consent:body.consent,verifiedAt:null};
   if(position<0){if(profiles.length>=MAX_PROFILES)return json({error:'Model registration limit reached'},409);profiles.push(next)}else profiles[position]=next;
  }else if(body.action==='remove'){
   if(position<0)return json({error:'Registered reference not found'},404);profiles.splice(position,1);
  }else {
   if(position<0)return json({error:'Registered reference not found'},404);
   const profile=profiles[position];
   if(!match(ref,profile)||!brokerConfigured)return json({error:'Private runtime or credential reference not configured'},409);
   if(!await recheck())return denied();
   const verifiedAt=await verifyReference(env.PLATFORM_MODEL_RUNTIME,scope,profile);verifyFailed=!verifiedAt;
   profiles[position]={...profile,verifiedAt};
  }
  if(!await recheck())return denied();
  const changed=await writeState(env.DB,actor,scope,state,profiles);
  if(!await recheck())return denied();if(!changed)return conflict();
  const updated=view({revision:state.revision+1,profiles},refs,brokerConfigured);
  return verifyFailed?json({...updated,error:'Runtime verification failed; no inference was performed'},409):json(updated);
 }catch{return unavailable()}
}
