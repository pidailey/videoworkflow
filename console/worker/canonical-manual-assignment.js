// Canonical manual handoff writer. One exact branch CAS, no provider/API
// execution, no dispatch, never exposes tokens, receipts, identity or raw data.
import {supportedWorkflow,workflowGraph,fixedStepAgent} from './creative-projection.js';
import {readLivePlanSource,sameLiveSource} from './live-plan-source.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const ROSTER=['Gemini','ChatGPT','Claude','Muse'];
const canonicalAgent=a=>a;
const safeRun=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(v)&&!v.startsWith('draft-');
const stepId=v=>typeof v==='string'&&/^(?:0[1-9]|1[0-2])-[a-z][a-z0-9-]{0,40}$/.test(v);
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[0-9a-f]+$/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=1;
const keys=(v,names)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===names.length&&names.every(k=>Object.hasOwn(v,k));
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const to64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=4096)s+=String.fromCharCode(...bytes.subarray(i,i+4096));return btoa(s)};
const b64url=bytes=>to64(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const response=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
class ManualError extends Error{constructor(status){super('Manual assignment unavailable');this.status=status}}
const fail=status=>{throw new ManualError(status)};
export function manualAssignmentAvailable(env){
 return typeof env?.GITHUB_TOKEN==='string'&&/^github_pat_[A-Za-z0-9_]{20,250}$/.test(env.GITHUB_TOKEN)&&hex(env.MANUAL_HANDOFF_AUTH_SECRET,64)&&!/^0+$/.test(env.MANUAL_HANDOFF_AUTH_SECRET)&&env.MANUAL_HANDOFF_AUTH_SECRET!==env.ORCHESTRATION_AUTH_SECRET&&env.MANUAL_HANDOFF_AUTH_SECRET!==env.ORCHESTRATION_PORTAL_AUTH_SECRET&&env.MANUAL_HANDOFF_AUTH_SECRET!==env.GITHUB_SNAPSHOT_SECRET&&env.MANUAL_HANDOFF_AUTH_SECRET!==env.GITHUB_WEBHOOK_SECRET;
}
// Native JSON files are Python-generated. Preserve exact original numeric
// lexemes (0.0, -0.0, scientific notation), which a JS parse would lose.
// Verify the original controller digest before any change; reject duplicates,
// malformed/unbounded structures, and unsupported numeric forms fail closed.
class Num{constructor(raw){this.raw=raw}}
export function parseNative(text){
 if(typeof text!=='string'||enc.encode(text).length>500000)fail(503);
 let i=0,nodes=0;
 const ws=()=>{while(/\s/.test(text[i]||'')&&i<text.length)i++};
 function string(){const start=i++;while(i<text.length){const ch=text[i++];if(ch==='\\'){i++;continue}if(ch==='"')return JSON.parse(text.slice(start,i))}fail(503)}
 function value(depth=0){if(depth>64||++nodes>100000)fail(503);ws();const c=text[i];if(c==='"')return string();
  if(c==='{'){i++;ws();const out=Object.create(null);if(text[i]==='}'){i++;return out}while(i<text.length){ws();if(text[i]!=='"')fail(503);const k=string();if(Object.hasOwn(out,k))fail(503);ws();if(text[i++]!==':')fail(503);out[k]=value(depth+1);ws();const x=text[i++];if(x==='}')return out;if(x!==',')fail(503)}fail(503)}
  if(c==='['){i++;ws();const out=[];if(text[i]===']'){i++;return out}while(i<text.length){out.push(value(depth+1));ws();const x=text[i++];if(x===']')return out;if(x!==',')fail(503)}fail(503)}
  for(const [s,v] of [['true',true],['false',false],['null',null]])if(text.startsWith(s,i)){i+=s.length;return v}
  const m=/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i));if(!m||m[0].length>80||!Number.isFinite(Number(m[0])))fail(503);i+=m[0].length;return new Num(m[0]);
 }
 const v=value();ws();if(i!==text.length)fail(503);return v
}
const codepointOrder=(a,b)=>{const x=Array.from(a,c=>c.codePointAt(0)),y=Array.from(b,c=>c.codePointAt(0));for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];return x.length-y.length};
export function canonical(v){
 if(v instanceof Num)return v.raw;
 if(v===null||typeof v==='boolean'||typeof v==='string')return JSON.stringify(v);
 if(typeof v==='number'){if(!Number.isSafeInteger(v))fail(503);return String(v)}
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(v&&typeof v==='object')return '{'+Object.keys(v).sort(codepointOrder).map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 fail(503)
}
export function normal(v){return JSON.parse(canonical(v))}
const noLog=s=>Object.fromEntries(Object.entries(s).filter(([k])=>k!=='revision_log'));
export async function manualSourceReview(s){
 const map=new Map(s.steps.map(x=>[x.step_id,{...x,deps:[...x.deps].sort()}])),depth=new Map(),visiting=new Set();
 function walk(id){if(depth.has(id))return depth.get(id);if(visiting.has(id)||!map.has(id))fail(409);visiting.add(id);const ds=map.get(id).deps,n=ds.length?1+Math.max(...ds.map(walk)):0;visiting.delete(id);depth.set(id,n);return n}
 const steps=[...map.values()].sort((a,b)=>a.step_id.localeCompare(b.step_id)).map(s=>({...s,layer_id:'layer-'+String(walk(s.step_id)).padStart(2,'0')}));
 const digest=await hash(JSON.stringify([s.run_id,s.source_revision,s.generation,steps.map(({effective_agent,...x})=>x)]));
 return hash(JSON.stringify([s.source_head,s.generation,s.source_revision,digest]))
}
const SRC_QUERY=`query ManualAssignmentSource($head:String!,$state:String!,$arts:String!,$workflow:String!,$status:String!,$runTree:String!){repository:node(id:"R_kgDOWgcu2A"){... on Repository{nameWithOwner databaseId owner{... on User{databaseId}} ref(qualifiedName:"refs/heads/main"){target{oid}} base:object(expression:$head){... on Commit{oid tree{entries{name mode type object{oid}}}}} runTree:object(expression:$runTree){... on Tree{oid entries{name mode type object{oid}}}} state:object(expression:$state){... on Blob{oid text byteSize isBinary isTruncated}} arts:object(expression:$arts){... on Blob{oid text byteSize isBinary isTruncated}} workflow:object(expression:$workflow){... on Blob{oid text byteSize isBinary isTruncated}} status:object(expression:$status){... on Blob{oid text byteSize isBinary isTruncated}}}}}`;
const COMMIT_QUERY=`mutation ManualAssignmentCommit($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid parents(first:2){nodes{oid}}}}}`;
const VERIFY_QUERY=`query ManualAssignmentVerify($head:String!,$state:String!,$status:String!){repository:node(id:"R_kgDOWgcu2A"){... on Repository{nameWithOwner databaseId owner{... on User{databaseId}} commit:object(expression:$head){... on Commit{oid parents(first:2){nodes{oid}}}} state:object(expression:$state){... on Blob{oid text byteSize isBinary isTruncated}} status:object(expression:$status){... on Blob{oid text byteSize isBinary isTruncated}}}}}`;
const repoOk=r=>['pidailey/videoworkflow','pidailey/workflow'].includes(r?.nameWithOwner)&&r.databaseId===1510420184&&r.owner?.databaseId===316597086;
async function graph(env,fetcher,operationName,query,variables,write=false){
 let res;try{res=await fetcher('https://api.github.com/graphql',{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(write?12000:8000),headers:{authorization:'Bearer '+env.GITHUB_TOKEN,'content-type':'application/json','user-agent':'Pidailey-Manual-Handoff/1.0'},body:JSON.stringify({operationName,query,variables})})}catch{fail(503)}
 if(!res.ok)fail(res.status===409?409:503);
 let data;try{const stream=res.body?.getReader();if(!stream)fail(503);let n=0,parts=[];while(true){const {done,value}=await stream.read();if(done)break;n+=value.byteLength;if(n>1700000){await stream.cancel();fail(503)}parts.push(value)}const bytes=new Uint8Array(n);let off=0;for(const p of parts){bytes.set(p,off);off+=p.length}data=JSON.parse(dec.decode(bytes))}catch{fail(503)}
 if(data?.errors?.length)fail(write&&data.errors.some(x=>['STALE_DATA','EXPECTED_HEAD_OID_MISMATCH'].includes(x?.type))?409:503);
 if(!data?.data||typeof data.data!=='object')fail(503);return data.data
}
// Explicit admin check only; never called by ordinary dashboard/assignment reads.
// A read-only API cannot prove a fine-grained PAT's Contents-write scope, so
// this distinguishes observed repository access from tested write capability.
export async function manualAssignmentReadiness(env,fetcher=fetch){
 if(!manualAssignmentAvailable(env))return response({configured:false,repository_verified:false,repository_write_role:false,write_verified:false},503);
 try{
  const q='query ManualAssignmentReadiness{repository:node(id:"R_kgDOWgcu2A"){... on Repository{nameWithOwner databaseId owner{... on User{databaseId}} viewerPermission}}}';
  const d=await graph(env,fetcher,'ManualAssignmentReadiness',q,{}),r=d.repository;
  if(!repoOk(r))fail(503);
  return response({configured:true,repository_verified:true,repository_write_role:['WRITE','MAINTAIN','ADMIN'].includes(r.viewerPermission),write_verified:false});
 }catch{return response({configured:true,repository_verified:false,repository_write_role:false,write_verified:false},503)}
}
function blob(v){if(!v||!hex(v.oid,40)||v.isBinary!==false||v.isTruncated!==false||typeof v.text!=='string'||!Number.isSafeInteger(v.byteSize)||v.byteSize<0||v.byteSize>500000||enc.encode(v.text).length!==v.byteSize)fail(503);return v.text}
export async function verifiedBlob(v){const text=blob(v),bytes=enc.encode(text),prefix=enc.encode('blob '+bytes.length+'\0'),input=new Uint8Array(prefix.length+bytes.length);input.set(prefix);input.set(bytes,prefix.length);const got=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1',input)),x=>x.toString(16).padStart(2,'0')).join('');if(got!==v.oid)fail(503);return text}
function modeEntry(entries,name,oid,type='blob'){
 if(!Array.isArray(entries)||entries.length>1000)fail(503);const found=entries.filter(x=>x?.name===name);if(found.length!==1||found[0].type!==type||found[0].object?.oid!==oid||!(type==='blob'?[33188,33261]:[16384]).includes(found[0].mode))fail(503)
}
const choices=b=>Array.isArray(b?.changes)?b.changes:[{assignment_id:b?.assignment_id,agent_id:b?.agent_id}];
function bodyValid(b){
 if(!(keys(b,['assignment_id','agent_id','expected_source_revision','expected_source_review','confirmed'])||keys(b,['changes','expected_source_revision','expected_source_review','confirmed'])&&Array.isArray(b.changes))||!integer(b.expected_source_revision)||!hex(b.expected_source_review,64)||b.confirmed!==true)return false;
 const rows=choices(b);return rows.length>=1&&rows.length<=12&&new Set(rows.map(x=>x?.assignment_id)).size===rows.length&&rows.every(c=>keys(c,['assignment_id','agent_id'])&&stepId(c.assignment_id)&&(c.agent_id===null||ROSTER.includes(canonicalAgent(c.agent_id))))
}
async function prepare(env,source,body,account,repository){
 const {run_id:run,source_head:head,source_revision:rev}=source;
 if(!repoOk(repository)||repository.ref?.target?.oid!==head||repository.base?.oid!==head)fail(409);
 const [stText,artText,currentWfText]=await Promise.all([verifiedBlob(repository.state),verifiedBlob(repository.arts),verifiedBlob(repository.workflow)]);
 const rootEntries=repository.base.tree?.entries;
 modeEntry(rootEntries,'workflow.json',repository.workflow.oid);
 modeEntry(repository.runTree?.entries,'state.json',repository.state.oid);modeEntry(repository.runTree?.entries,'artifacts.json',repository.arts.oid);
 const state=parseNative(stText),arts=parseNative(artText),s=normal(state),a=normal(arts),currentWf=parseNative(currentWfText);
 const w=normal(currentWf);
 if(!supportedWorkflow(s)||w.schema!=='pidailey.native.formats.v1'||source.workflow_version!==s.version||s.version===8&&source.workflow_route!==s.route)fail(409);
 const last=s.revision_log?.at(-1);
 if(s.run!==run||s.revision!==rev||!integer(rev+1)||!last||last.revision!==rev||last.state_sha256!==await hash(canonical(noLog(state)))||last.artifacts_sha256!==await hash(canonical(arts))||!Array.isArray(a.artifacts)||!Array.isArray(s.revision_log)||s.revision_log.length>100||!w.manual_assignment_policy||w.manual_assignment_policy.version!==1||w.manual_assignment_policy.require_signed_capability!==true||!Array.isArray(w.manual_assignment_policy.agents)||JSON.stringify(w.manual_assignment_policy.agents.map(canonicalAgent).sort())!==JSON.stringify([...ROSTER].sort()))fail(409);
  const container=s.version===7?w.short_cycle:s.version===8?w.video_cycle:s.version===9?w.clip_cycle:null;
 const cycle=s.version===8?container?.routes?.[s.route]:container;
 if(s.version>=7&&(!container||container.version!==s.version||container.format!==s.format||!Array.isArray(cycle?.steps)||JSON.stringify(cycle.steps.map(({id,deps,gate})=>({id,deps,gate})))!==JSON.stringify(workflowGraph(s.format,s.version,s.route))||cycle.steps.some(x=>x.agent!==fixedStepAgent(s.version,x.id,s.route))))fail(409);
 const wfSteps=cycle.steps,expectedIds=wfSteps.map(x=>x.id);
 if(new Set(expectedIds).size!==expectedIds.length||expectedIds.length!==Object.keys(s.steps||{}).length||!expectedIds.every(id=>Object.hasOwn(s.steps,id)))fail(409);
 if(Object.keys(s.steps).length!==Object.keys(s.manual_assignments||{}).length||Object.keys(s.steps).length!==source.steps.length||!source.steps.every(x=>Object.hasOwn(s.steps,x.step_id)&&Object.hasOwn(s.manual_assignments,x.step_id)&&s.steps[x.step_id].state===x.state&&(s.manual_assignments[x.step_id]?.agent??null)===x.canonical_agent))fail(409);
 const pending=choices(body).map(({assignment_id:sid,agent_id:rawAgent})=>{
  const agent=canonicalAgent(rawAgent);
  const step=source.steps.find(x=>x.step_id===sid);
  if(!step||step.state!=='pending'||s.steps?.[sid]?.state!=='pending'||!Object.hasOwn(s.manual_assignments||{},sid)||!wfSteps.some(x=>x.id===sid)||s.version>=7&&agent!==null&&fixedStepAgent(s.version,sid,s.route)!==agent)fail(409);
  const old=s.manual_assignments[sid],before=old?.agent??null;
  return {sid,agent,before,unchanged:canonicalAgent(before)===agent&&(agent===null||old?.mode==='manual_external')}
 }).filter(x=>!x.unchanged);
 if(!pending.length)return {unchanged:true};
 if(!Array.isArray(state.assignment_log??[])||(state.assignment_log?.length??0)+pending.length>1000)fail(503);
 const now=Math.floor(Date.now()/1000),stamp=new Date(now*1000).toISOString().replace('.000Z','+00:00');
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(env.MANUAL_HANDOFF_AUTH_SECRET.match(/../g),x=>parseInt(x,16)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 // Each selection receipt binds the same reviewed original state and head.
 // No assignment changes until every receipt has been generated.
 const records=await Promise.all(pending.map(async({sid,agent,before})=>{
  const quote='Full Access confirmed manual handoff of '+sid+' to '+(agent??'Unassigned')+' at revision '+rev;
  const quoteHash=await hash(quote);
  const intent=await hash(canonical({run,step:sid,agent,head,revision:rev,state,artifacts:arts,policy:currentWf.manual_assignment_policy,owner_quote_sha256:quoteHash,mode:'manual_external'}));
  const claims={aud:'pidailey-controller-manual-handoff-v1',account_id:account,run_id:run,assignment_id:sid,agent_id:agent,selection_revision:rev+1,source_head:head,source_revision:rev,input_digest:intent,owner_quote_sha256:quoteHash,iat:now,exp:now+300};
  const raw=b64url(enc.encode(JSON.stringify(claims)));
  const receipt=raw+'.'+b64url(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(raw)))),receiptHash=await hash(receipt);
  return {sid,record:agent===null?null:{agent,source_head:head,source_revision:rev,selection_revision:rev+1,input_digest:intent,receipt_sha256:receiptHash,owner_quote_sha256:quoteHash,iat:now,exp:now+300,at:stamp,mode:'manual_external'},log:{step:sid,from:before,to:agent,quote,at:stamp,policy:'manual-external-v5',source_revision:rev,receipt_sha256:receiptHash}}
 }));
 if(!state.assignment_log)state.assignment_log=[];
 for(const {sid,record,log} of records){state.manual_assignments[sid]=record;state.assignment_log.push(log)}
 state.revision=rev+1;
 state.revision_log=[...state.revision_log,{revision:rev+1,action:'assign',at:stamp,state_sha256:await hash(canonical(noLog(state))),artifacts_sha256:last.artifacts_sha256}].slice(-100);
 const stateText=canonical(state)+'\n';
 let statusText=null;
 if(repository.status!==null&&repository.status!==undefined){
  const status=await verifiedBlob(repository.status);modeEntry(repository.runTree?.entries,'STATUS.md',repository.status.oid);
  const lines=status.split('\n'),revLine='- Revision: '+rev;
  const replacements=pending.map(({sid,agent,before})=>['| '+sid+' | '+(before??'Unassigned')+' | ','| '+sid+' | '+(agent??'Unassigned')+' | ']);
  if(lines.filter(x=>x===revLine).length!==1||replacements.some(([from])=>lines.filter(x=>x.startsWith(from)).length!==1))fail(409);
  statusText=lines.map(x=>{if(x===revLine)return '- Revision: '+(rev+1);const match=replacements.find(([from])=>x.startsWith(from));return match?match[1]+x.slice(match[0].length):x}).join('\n')
 }
 if(enc.encode(stateText).length>500000)fail(503);
 return {stateText,statusText,stamp}
}
export async function canonicalManualAssign(env,run,body,auth,fetcher=fetch){
 try{
  if(!safeRun(run)||!bodyValid(body))fail(400);
  if(typeof auth?.accountId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(auth.accountId)||typeof auth.recheck!=='function'||!await auth.recheck())fail(403);
  if(!manualAssignmentAvailable(env))fail(503);
  const source=await readLivePlanSource(env.DB,run);
  if(!source||source.source_revision!==body.expected_source_revision||await manualSourceReview(source)!==body.expected_source_review||!choices(body).every(c=>source.steps.some(x=>x.step_id===c.assignment_id&&x.state==='pending')&&(source.workflow_version===6||c.agent_id===null||canonicalAgent(c.agent_id)===fixedStepAgent(source.workflow_version,c.assignment_id,source.workflow_route))))fail(409);
  const head=source.source_head,prefix='runs/'+run+'/',vars={head,state:head+':'+prefix+'state.json',arts:head+':'+prefix+'artifacts.json',workflow:head+':workflow.json',status:head+':'+prefix+'STATUS.md',runTree:head+':runs/'+run};
  const sourceData=await graph(env,fetcher,'ManualAssignmentSource',SRC_QUERY,vars);
  const prepared=await prepare(env,source,body,auth.accountId,sourceData.repository);
  // Auth and exact observed local source again immediately before the sole
  // write. GitHub expectedHeadOid prevents every concurrent branch change.
  if(!await auth.recheck())fail(403);
  if(!sameLiveSource(source,await readLivePlanSource(env.DB,run)))fail(409);
  const result=(publication,source_head,source_revision)=>response({ok:true,publication,...(Array.isArray(body.changes)?{changes:choices(body).map(c=>({assignment_id:c.assignment_id,canonical_agent:canonicalAgent(c.agent_id)}))}:{assignment_id:body.assignment_id,canonical_agent:canonicalAgent(body.agent_id)}),source_head,source_revision,execution_authorized:false});
  if(prepared.unchanged)return result('unchanged',head,source.source_revision);
  const additions=[{path:prefix+'state.json',contents:to64(enc.encode(prepared.stateText))}];
  if(prepared.statusText!==null)additions.push({path:prefix+'STATUS.md',contents:to64(enc.encode(prepared.statusText))});
  const commitData=await graph(env,fetcher,'ManualAssignmentCommit',COMMIT_QUERY,{input:{branch:{repositoryNameWithOwner:sourceData.repository.nameWithOwner,branchName:'main'},expectedHeadOid:head,message:{headline:'Confirm manual workflow handoff'},fileChanges:{additions}}},true);
  const commit=commitData.createCommitOnBranch?.commit,newHead=commit?.oid;
  if(!hex(newHead,40)||newHead===head||commit.parents?.nodes?.length!==1||commit.parents.nodes[0]?.oid!==head)fail(503);
  const check=await graph(env,fetcher,'ManualAssignmentVerify',VERIFY_QUERY,{head:newHead,state:newHead+':'+prefix+'state.json',status:newHead+':'+prefix+'STATUS.md'});
  const r=check.repository;
  if(!repoOk(r)||r.commit?.oid!==newHead||r.commit.parents?.nodes?.length!==1||r.commit.parents.nodes[0]?.oid!==head||await verifiedBlob(r.state)!==prepared.stateText||prepared.statusText!==null&&await verifiedBlob(r.status)!==prepared.statusText)fail(503);
  // Cross-database permission change cannot undo a committed Git object. Do
  // not reveal privileged results or automatically retry a racing/ambiguous write.
  if(!await auth.recheck())fail(403);
  return result('committed',newHead,source.source_revision+1)
 }catch(e){const status=e instanceof ManualError?e.status:503;return response({ok:false,error:status===409?'Exact source changed. Refresh and review.':status===403?'Access denied.':status===400?'Invalid manual assignment.':'Manual assignment unavailable or outcome unconfirmed. Refresh before another attempt.'},status)}
}
