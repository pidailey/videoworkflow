// General pipeline state: independent canonical namespace, manual agent handoff only.
import catalog from './pipeline-catalog.js';
import {newCreationInstance,reserveRunCreator,finalizeRunCreator} from './run-creators-write.js';
import {creatorCandidatePaths,projectRunCreator,readRunCreatorAvatar} from './run-creators-read.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const ids=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(x)&&!['__proto__','constructor'].includes(x);
const runs=ids;
const agents=['ChatGPT','Gemini','Claude','Muse'],canonicalAgent=a=>a==='Muse/Subhajit'?'Muse':a,knownAgent=a=>agents.includes(canonicalAgent(a)),hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s);
const keyed=(a,ks)=>obj(a)&&Object.keys(a).sort().join(',')===ks.slice().sort().join(',');
const txt=(s,n)=>typeof s==='string'&&!!s.trim()&&!s.includes('\0')&&enc.encode(s).length<=n;
const json=(x,s=200)=>Response.json(x,{status:s,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
class Issue extends Error{constructor(status){super('Pipeline operation failed');this.status=status}}
class RetiredRun extends Issue{constructor(){super(409);this.retired=true}}
class DeletionReserved extends Issue{constructor(){super(503);this.reserved=true}}
function fail(s){throw new Issue(s)}
const hash=async(s,algorithm='SHA-256')=>Array.from(new Uint8Array(await crypto.subtle.digest(algorithm,enc.encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
const canonical=v=>v===null||typeof v==='string'||typeof v==='boolean'||Number.isSafeInteger(v)?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':obj(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':fail(400);
const definitions=new Map(catalog.pipelines.map(d=>[d.id,d]));
export const pipelineRoute=p=>p==='/api/pipelines'||p.startsWith('/api/pipelines/');
const views=new Set(['agents','recovery','quality','handoffs','review','analytics','reports','deletion']);
function pathParts(path){
 const m=/^\/api\/pipelines\/([a-z0-9-]+)\/([a-z0-9-]+)(?:\/([a-z]+)(?:\/([a-z0-9-]+))?)?$/.exec(path);
 if(!m||!ids(m[1])||!runs(m[2])||!definitions.has(m[1])||m[3]&&!views.has(m[3])||m[4]&&(m[3]!=='reports'||!ids(m[4])))fail(404);
 return m.slice(1);
}
const repoOk=r=>['pidailey/videoworkflow','pidailey/workflow'].includes(r?.nameWithOwner)&&r.databaseId===1510420184&&r.owner?.databaseId===316597086;
const repoFields='nameWithOwner databaseId owner{... on User{databaseId}}';
const wrap=s=>'repository:node(id:"R_kgDOWgcu2A"){... on Repository{'+repoFields+' '+s+'}}';
const HEAD='query PipelineHead{'+wrap('ref(qualifiedName:"refs/heads/main"){target{oid}}')+'}';
const LIST='query PipelineList($tree:String!){'+wrap('root:object(expression:$tree){... on Tree{entries{name mode type object{... on Tree{entries{name mode type}}}}}}')+'}';
const DETAIL='query PipelineDetail($tree:String!,$state:String!){'+wrap('runTree:object(expression:$tree){... on Tree{entries{name mode type object{oid}}}} state:object(expression:$state){... on Blob{oid text byteSize isBinary isTruncated}}')+'}';
const COMMIT='mutation PipelineCommit($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid parents(first:2){nodes{oid}}}}}';
const VERIFY='query PipelineVerify($state:String!,$report:String!,$commit:String!){'+wrap('commit:object(expression:$commit){... on Commit{oid parents(first:2){nodes{oid}}}} state:object(expression:$state){... on Blob{oid text byteSize isBinary isTruncated}} report:object(expression:$report){... on Blob{oid text byteSize isBinary isTruncated}}')+'}';
const TREE_FIELDS='oid entries{name nameRaw mode type oid}';
const DELETE_SOURCE='query PipelineDeleteSource($head:String!,$root:String!,$kind:String!,$scope:String!,$reports:String!,$state:String!){'+wrap(
 'source:object(expression:$head){... on Commit{oid tree{'+TREE_FIELDS+'}}} '+
 ['root','kind','scope','reports'].map(k=>k+':object(expression:$'+k+'){... on Tree{'+TREE_FIELDS+'}}').join(' ')+
 ' state:object(expression:$state){... on Blob{oid text byteSize isBinary isTruncated}}')+'}';
const DELETE_VERIFY='query PipelineDeleteVerify($commit:String!,$scope:String!){'+wrap(
 'commit:object(expression:$commit){... on Commit{oid parents(first:2){nodes{oid}} tree{oid}}} removed:object(expression:$scope){oid}')+'}';

async function graph(env,fetcher,operationName,query,variables={},write=false){
 if(typeof env.GITHUB_TOKEN!=='string'||!/^github_pat_[A-Za-z0-9_]{20,250}$/.test(env.GITHUB_TOKEN))fail(503);
 let r;try{r=await fetcher('https://api.github.com/graphql',{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(write?12000:8000),headers:{authorization:'Bearer '+env.GITHUB_TOKEN,'content-type':'application/json','user-agent':'Pidailey-Pipelines/1.0'},body:JSON.stringify({operationName,query,variables})})}catch{fail(503)}
 if(!r.ok)fail(r.status===409?409:503);
 let d;try{const rd=r.body.getReader();let length=0,parts=[];while(true){let {done,value}=await rd.read();if(done)break;length+=value.length;if(length>2000000){await rd.cancel();fail(503)}parts.push(value)}let all=new Uint8Array(length),offset=0;for(let p of parts){all.set(p,offset);offset+=p.length}d=JSON.parse(dec.decode(all))}catch{fail(503)}
 if(d.errors?.length)fail(write&&d.errors.some(x=>['STALE_DATA','EXPECTED_HEAD_OID_MISMATCH'].includes(x.type))?409:503);
 if(!obj(d.data))fail(503);return d.data
}
async function blob(b,max=500000){
 if(!b||!hex(b.oid,40)||b.isBinary!==false||b.isTruncated!==false||typeof b.text!=='string'||!Number.isSafeInteger(b.byteSize)||b.byteSize<0||b.byteSize>max||enc.encode(b.text).length!==b.byteSize||await hash('blob '+b.byteSize+'\0'+b.text,'SHA-1')!==b.oid)fail(503);return b.text
}
function validateDefinition(d,pipeline){
 const custom=pipeline==='builder'&&ids(d?.id)&&d.id.startsWith('custom-')&&d.id.length>7;
 if(!keyed(d,['id','label','description','objectiveLabel','stages','metrics','inputFields'])||!custom&&d.id!==pipeline||!txt(d.label,2000)||!txt(d.description,2000)||!txt(d.objectiveLabel,2000)||!Array.isArray(d.stages)||d.stages.length<1||d.stages.length>24||!Array.isArray(d.inputFields)||d.inputFields.length>24||!Array.isArray(d.metrics)||d.metrics.length>24)fail(503);
 const map=new Map();
 for(const s of d.stages){if(!keyed(s,['id','label','role','deliverable','dependsOn','approvalRequired'])||!ids(s.id)||map.has(s.id)||!txt(s.label,4000)||!txt(s.role,4000)||!txt(s.deliverable,4000)||!Array.isArray(s.dependsOn)||s.dependsOn.some(x=>!ids(x))||new Set(s.dependsOn).size!==s.dependsOn.length||typeof s.approvalRequired!=='boolean'||custom&&!s.approvalRequired)fail(503);map.set(s.id,s.dependsOn)}
 const active=new Set(),done=new Set();function visit(id){if(done.has(id))return;if(active.has(id)||!map.has(id))fail(503);active.add(id);for(const dep of map.get(id))visit(dep);active.delete(id);done.add(id)}for(const id of map.keys())visit(id)
 const fields=new Set();for(const f of d.inputFields){if(!keyed(f,['id','label','required','type'])||!ids(f.id)||fields.has(f.id)||!txt(f.label,2000)||!['text','textarea','url'].includes(f.type)||typeof f.required!=='boolean')fail(503);fields.add(f.id)}
 const metrics=new Set();for(const m of d.metrics){if(!keyed(m,['key','label'])||!ids(m.key)||metrics.has(m.key)||!txt(m.label,2000))fail(503);metrics.add(m.key)}
}
function validateInputs(def,inputs){if(!obj(inputs))fail(400);const fields=new Map(def.inputFields.map(f=>[f.id,f]));for(const [k,v] of Object.entries(inputs)){const f=fields.get(k);if(!f||typeof v!=='string'||enc.encode(v).length>12000||v!==''&&!txt(v,12000)||f.required&&!v.trim())fail(400);if(f.type==='url'&&v.trim()){let u;try{u=new URL(v)}catch{fail(400)}if(!['https:','http:'].includes(u.protocol)||u.username||u.password)fail(400)}}for(const f of fields.values())if(f.required&&!txt(inputs[f.id],12000))fail(400)}
async function checkState(s,pipeline,run){
 // Optional public incarnation is opaque and immutable; existing v1 states
 // without it remain valid. No creator identity is stored in canonical Git.
 const fields=['schema','pipeline','run','objective','inputs','revision','definition','definition_sha256','steps','approvals','events'];
 if(obj(s)&&Object.hasOwn(s,'creation_instance')){if(!hex(s.creation_instance,32))fail(503);fields.push('creation_instance')}
 if(!keyed(s,fields)||s.schema!==1||s.pipeline!==pipeline||s.run!==run||!txt(s.objective,12000)||!Number.isSafeInteger(s.revision)||s.revision<1||s.revision>1000||!obj(s.steps)||!obj(s.approvals)||!Array.isArray(s.events)||s.events.length!==s.revision)fail(503);
 validateDefinition(s.definition,pipeline);if(await hash(canonical(s.definition))!==s.definition_sha256)fail(503);
 validateInputs(s.definition,s.inputs);
 const defs=new Map(s.definition.stages.map(d=>[d.id,d]));if(Object.keys(s.steps).length!==defs.size||Object.keys(s.steps).some(k=>!defs.has(k))||Object.keys(s.approvals).some(k=>!defs.has(k)))fail(503);
 for(const [k,v] of Object.entries(s.steps)){
  if(!keyed(v,v?.state==='done'?['state','agent','report_sha256']:['state','agent'])||!['pending','claimed','done'].includes(v.state)||(v.agent!==null&&!knownAgent(v.agent))||v.state!=='pending'&&v.agent===null||v.state==='done'&&!hex(v.report_sha256,64))fail(503);
  if(v.state!=='pending'&&defs.get(k).dependsOn.some(x=>s.steps[x].state!=='done'))fail(503);
  if(v.state!=='pending'&&defs.get(k).approvalRequired&&!obj(s.approvals[k]))fail(503);
  if(Object.hasOwn(s.approvals,k)){let a=s.approvals[k];if(!defs.get(k).approvalRequired||!keyed(a,['quote','revision','agent'])||!txt(a.quote,4000)||!Number.isSafeInteger(a.revision)||a.revision<2||a.revision>s.revision||a.agent!==v.agent||v.agent===null)fail(503)}
 }
 if(s.events.some((e,i)=>!obj(e)||e.revision!==i+1||!['create','assign','claim','approve','complete','release'].includes(e.action))||s.events[0].action!=='create')fail(503);
 for(const e of s.events){const base=['revision','action'];if(e.action==='create'){if(!keyed(e,[...base,'quote'])||!txt(e.quote,4000))fail(503)}else if(e.action==='assign'){if(!keyed(e,[...base,'changes'])||!Array.isArray(e.changes)||e.changes.length<1||e.changes.length>defs.size||e.changes.some(x=>!keyed(x,['step','agent'])||!defs.has(x.step)||x.agent!==null&&!knownAgent(x.agent)))fail(503)}else if(e.action==='approve'){if(!keyed(e,[...base,'step','quote'])||!defs.has(e.step)||!txt(e.quote,4000))fail(503)}else if(!keyed(e,[...base,'step','agent',...(e.action==='complete'?['report_sha256']:[])])||!defs.has(e.step)||!knownAgent(e.agent)||e.action==='complete'&&!hex(e.report_sha256,64))fail(503)}

 // Replay the public journal before accepting any state from GitHub. Static
 // shape checks alone miss approvals or claims fabricated without their event.
 const replay=Object.fromEntries([...defs.keys()].map(id=>[id,{state:'pending',agent:null}])),replayApprovals={};
 for(const e of s.events.slice(1)){
  if(e.action==='create')fail(503);
  if(e.action==='assign'){
   if(new Set(e.changes.map(x=>x.step)).size!==e.changes.length)fail(503);
   for(const x of e.changes){const v=replay[x.step];if(v.state!=='pending'||v.agent===x.agent)fail(503);v.agent=x.agent;delete replayApprovals[x.step]}
   continue
  }
  const v=replay[e.step],d=defs.get(e.step);
  if(v.agent===null||d.dependsOn.some(id=>replay[id].state!=='done'))fail(503);
  if(e.action==='approve'){
   if(!d.approvalRequired||v.state!=='pending')fail(503);replayApprovals[e.step]={quote:e.quote,revision:e.revision,agent:v.agent}
  }else{
   if(canonicalAgent(v.agent)!==canonicalAgent(e.agent))fail(503);
   if(e.action==='claim'){if(v.state!=='pending'||d.approvalRequired&&replayApprovals[e.step]?.agent!==v.agent)fail(503);v.state='claimed'}
   else if(e.action==='release'){if(v.state!=='claimed')fail(503);v.state='pending';delete replayApprovals[e.step]}
   else if(e.action==='complete'){if(v.state!=='claimed')fail(503);v.state='done';v.report_sha256=e.report_sha256}
  }
 }
 if(canonical(replay)!==canonical(s.steps)||canonical(replayApprovals)!==canonical(s.approvals))fail(503);
 return s
}
async function head(env,fetcher){const r=(await graph(env,fetcher,'PipelineHead',HEAD)).repository;if(!repoOk(r)||!hex(r.ref?.target?.oid,40))fail(503);return {oid:r.ref.target.oid,name:r.nameWithOwner}}
async function detail(env,fetcher,h,pipeline,run){const prefix='pipeline-runs/'+pipeline+'/'+run;const r=(await graph(env,fetcher,'PipelineDetail',DETAIL,{tree:h+':'+prefix,state:h+':'+prefix+'/state.json'})).repository;if(!repoOk(r))fail(503);
 if(r.state===null&&r.runTree===null)return {state:null,prefix};
 if(!r.state||!Array.isArray(r.runTree?.entries)||r.runTree.entries.length>64||r.runTree.entries.filter(e=>e.name==='state.json'&&e.type==='blob'&&e.mode===33188&&e.object?.oid===r.state.oid).length!==1)fail(503);
 let s;try{s=JSON.parse(await blob(r.state))}catch{fail(503)}return {state:await checkState(s,pipeline,run),prefix}
}
// A current, checked canonical state proves the run instance and its original
// creation payload. Do not expose the private ledger digest or account id.
async function creatorMember(state){
 if(!state||!hex(state.creation_instance,32))return null;
 const genesis={...state,revision:1,steps:Object.fromEntries(state.definition.stages.map(s=>[s.id,{state:'pending',agent:null}])),approvals:{},events:[state.events[0]]};
 return {pipeline:state.pipeline,run:state.run,creation_instance:state.creation_instance,state_sha256:await hash(canonical(genesis)+'\n')}
}
export async function resolveCurrentCreatorMember(env,pipeline,run,fetcher=fetch){
 if(!ids(pipeline)||!ids(run)||!definitions.has(pipeline))return null;
 const {oid:h}=await head(env,fetcher),{state}=await detail(env,fetcher,h,pipeline,run);
 const member=await creatorMember(state);
 return member&&(await head(env,fetcher)).oid===h?member:null
}
export async function creatorRunAvatar(env,scope,recheck,fetcher=fetch){
 return readRunCreatorAvatar(env.WORKFLOW_DB,scope,recheck,(pipeline,run)=>resolveCurrentCreatorMember(env,pipeline,run,fetcher))
}
async function verifyEvidence(env,fetcher,h,prefix,state,extraStep){
 const done=state?Object.entries(state.steps).filter(([,v])=>v.state==='done'):[],targets=done.map(([id,v])=>({id,digest:v.report_sha256}));
 if(extraStep&&!targets.some(x=>x.id===extraStep))targets.push({id:extraStep,digest:null});
 if(!targets.length)return new Map();
 // At most four 64 KiB reports per GraphQL response, even if every byte
 // expands to a six-byte JSON escape. Keep the original transport cap intact.
 // Typical small runs still require just one evidence request.
 const reports=new Map();
 for(let at=0;at<targets.length;at+=4){
  const batch=targets.slice(at,at+4);
  const args=Object.fromEntries(batch.map((x,i)=>['p'+i,h+':'+prefix+'/reports/'+x.id+'.md']));
  const query='query PipelineEvidence('+batch.map((_,i)=>'$p'+i+':String!').join(',')+'){'+wrap(batch.map((_,i)=>'r'+i+':object(expression:$p'+i+'){... on Blob{oid text byteSize isBinary isTruncated}}').join(' '))+'}';
  const r=(await graph(env,fetcher,'PipelineEvidence',query,args)).repository;if(!repoOk(r))fail(503);
  for(let i=0;i<batch.length;i++){let t=batch[i],b=r['r'+i];if(t.digest===null){if(b!==null)fail(409)}else{const text=await blob(b,65536);if(await hash(text)!==t.digest)fail(409);reports.set(t.id,text)}}
 }
 return reports
}
async function list(env,fetcher){
 const {oid:h}=await head(env,fetcher),r=(await graph(env,fetcher,'PipelineList',LIST,{tree:h+':pipeline-runs'})).repository;if(!repoOk(r))fail(503);
 if(r.root===null)return {catalog,runs:[],source_head:h};if(!Array.isArray(r.root?.entries)||r.root.entries.length>1000)fail(503);
 const out=[];for(const p of r.root.entries){if(!definitions.has(p.name))continue;if(p.type!=='tree'||p.mode!==16384||!Array.isArray(p.object?.entries)||p.object.entries.length>1000)fail(503);for(const run of p.object.entries)if(run.type==='tree'&&run.mode===16384&&runs(run.name)){if(out.length>=1000)fail(503);out.push({pipeline:p.name,run:run.name})}}
 // Only actual current run paths with a private verified candidate need a
 // canonical state read. Historical runs never cause a remote detail fanout.
 // Omitted metadata is explicit rather than falsely labeling a proved creator
 // unknown when the bounded lookup cannot verify it on this response.
 if(!env.WORKFLOW_DB)return {catalog,runs:out,source_head:h};
 const {paths,partial:inventoryPartial}=await creatorCandidatePaths(env.WORKFLOW_DB);
 const candidates=out.filter(x=>paths.has(x.pipeline+'/'+x.run));let partial=inventoryPartial||candidates.length>12;
 if(!inventoryPartial)for(const r of out)if(!paths.has(r.pipeline+'/'+r.run))r.creator=null;
 const chosen=candidates.slice(0,12);
 for(let i=0;i<chosen.length;i+=3)await Promise.all(chosen.slice(i,i+3).map(async r=>{
  try{
   const {state}=await detail(env,fetcher,h,r.pipeline,r.run);
   const creator=await projectRunCreator(env.WORKFLOW_DB,await creatorMember(state));
   if(creator===undefined||!state)partial=true;else r.creator=creator
  }catch{partial=true}
 }));
 if(chosen.length&&(await head(env,fetcher)).oid!==h){for(const r of out)delete r.creator;partial=true}
 return {catalog,runs:out,source_head:h,...(partial?{creator_metadata_partial:true}:{})}
}
function to64(s){const bytes=enc.encode(s);let raw='';for(let i=0;i<bytes.length;i+=4096)raw+=String.fromCharCode(...bytes.subarray(i,i+4096));return btoa(raw)}
export async function pipelineTransition(state,pipeline,run,b,creationInstance=null){
 if(!obj(b)||b.confirmed!==true||!Number.isSafeInteger(b.expected_revision)||b.expected_revision<0)fail(400);
 const action=b.action,base=['action','confirmed','expected_revision'];
 // Fifth argument is trusted server creation metadata, never a request field.
 if(creationInstance!==null&&(!hex(creationInstance,32)||action!=='create'))fail(400);
 if(state&&Object.hasOwn(state,'creation_instance')&&!hex(state.creation_instance,32))fail(503);
 if(['create','complete','approve'].includes(action)){if(b.public_safe!==true)fail(400);base.push('public_safe')}
 if(action==='create'){
  if(!(keyed(b,[...base,'objective','inputs','quote'])||pipeline==='builder'&&keyed(b,[...base,'objective','inputs','quote','definition']))||!txt(b.objective,12000)||!txt(b.quote,4000))fail(400);
  if(state||b.expected_revision!==0)fail(409);const definition=structuredClone(b.definition??definitions.get(pipeline));if(Object.hasOwn(b,'definition')&&(!obj(b.definition)||!ids(b.definition.id)||!b.definition.id.startsWith('custom-')||b.definition.id.length<=7))fail(400);try{validateDefinition(definition,pipeline)}catch{fail(Object.hasOwn(b,'definition')?400:503)}validateInputs(definition,b.inputs);
  return {state:{schema:1,pipeline,run,objective:b.objective,inputs:b.inputs,revision:1,...(creationInstance===null?{}:{creation_instance:creationInstance}),definition,definition_sha256:await hash(canonical(definition)),steps:Object.fromEntries(definition.stages.map(s=>[s.id,{state:'pending',agent:null}])),approvals:{},events:[{revision:1,action:'create',quote:b.quote}]}}
 }
 if(!state||state.revision!==b.expected_revision||state.revision>=1000)fail(409);const s=structuredClone(state),rev=s.revision+1;let event={revision:rev,action},report;
 if(action==='assign'){
  if(!keyed(b,[...base,'changes'])||!Array.isArray(b.changes)||b.changes.length<1||b.changes.length>Object.keys(s.steps).length||new Set(b.changes.map(x=>x?.step)).size!==b.changes.length||b.changes.some(x=>!keyed(x,['step','agent'])||!ids(x.step)||x.agent!==null&&!knownAgent(x.agent)))fail(400);
  if(b.changes.some(x=>!Object.hasOwn(s.steps,x.step)||s.steps[x.step]?.state!=='pending'))fail(409);
  let changes=b.changes.map(x=>({...x,agent:canonicalAgent(x.agent)})).filter(x=>canonicalAgent(s.steps[x.step].agent)!==x.agent);if(!changes.length)return {state,unchanged:true};
  for(const x of changes){s.steps[x.step].agent=x.agent;delete s.approvals[x.step]}event.changes=changes;
 }else{
  if(!ids(b.step)||!Object.hasOwn(s.steps,b.step))fail(400);const step=s.steps[b.step],d=s.definition.stages.find(x=>x.id===b.step);
  if(step.agent===null||d.dependsOn.some(x=>s.steps[x].state!=='done'))fail(409);
  event.step=b.step;
  if(action==='approve'){
   if(!keyed(b,[...base,'step','quote'])||!txt(b.quote,4000))fail(400);if(!d.approvalRequired||step.state!=='pending')fail(409);
   s.approvals[b.step]={quote:b.quote,revision:rev,agent:step.agent};event.quote=b.quote;
  }else if(action==='claim'){
   if(!keyed(b,[...base,'step','agent'])||!knownAgent(b.agent))fail(400);if(canonicalAgent(b.agent)!==canonicalAgent(step.agent)||step.state!=='pending'||d.approvalRequired&&s.approvals[b.step]?.agent!==step.agent)fail(409);event.agent=canonicalAgent(step.agent);step.state='claimed'
  }else if(action==='release'){
   if(!keyed(b,[...base,'step','agent'])||!knownAgent(b.agent))fail(400);if(step.state!=='claimed'||canonicalAgent(b.agent)!==canonicalAgent(step.agent))fail(409);
   event.agent=canonicalAgent(step.agent);step.state='pending';delete s.approvals[b.step]
  }else if(action==='complete'){
   if(!keyed(b,[...base,'step','agent','report'])||!knownAgent(b.agent)||!txt(b.report,65536))fail(400);if(step.state!=='claimed'||canonicalAgent(b.agent)!==canonicalAgent(step.agent))fail(409);
   event.agent=canonicalAgent(step.agent);step.state='done';step.report_sha256=await hash(b.report);event.report_sha256=step.report_sha256;report={path:'reports/'+b.step+'.md',text:b.report}
  }else fail(400)
 }
 s.revision=rev;s.events.push(event);await checkState(s,pipeline,run);return {state:s,report}
}
// Scoped views derive from the same validated state + verified canonical reports.
// No provider activity, uptime, or quality scores are invented. A gate approval is
// recorded human authorization, not an external test result.
function projectView(s,view,reports){
 const ds=s.definition.stages,steps=s.steps;
 const missing=d=>d.dependsOn.filter(id=>steps[id].state!=='done');
 const approved=d=>!!s.approvals[d.id];
 const gates=()=>ds.filter(d=>d.approvalRequired).map(d=>({step:d.id,required:true,approved:approved(d),agent:canonicalAgent(steps[d.id].agent),approval_revision:s.approvals[d.id]?.revision??null}));
 const reportIndex=()=>ds.filter(d=>reports.has(d.id)).map(d=>({step:d.id,sha256:steps[d.id].report_sha256,verified:true}));
 const ready=d=>steps[d.id].state==='pending'&&steps[d.id].agent!==null&&!missing(d).length&&(!d.approvalRequired||approved(d));
 switch(view){
 case 'agents':return {agents:agents.map(agent=>{const own=ds.filter(d=>canonicalAgent(steps[d.id].agent)===agent);return {agent,assigned:own.length,claimed:own.filter(d=>steps[d.id].state==='claimed').length,done:own.filter(d=>steps[d.id].state==='done').length,pending:own.filter(d=>steps[d.id].state==='pending').length,steps:own.map(d=>d.id)}}),unassigned:ds.filter(d=>steps[d.id].agent===null).map(d=>d.id)};
 case 'recovery':return {blocked:ds.filter(d=>steps[d.id].state==='pending'&&!ready(d)).map(d=>({step:d.id,reason:missing(d).length?'dependencies':steps[d.id].agent===null?'unassigned':'approval',dependencies:missing(d)})),releasable:ds.filter(d=>steps[d.id].state==='claimed').map(d=>({step:d.id,agent:canonicalAgent(steps[d.id].agent)}))};
 case 'quality':return {gates:gates(),reports:reportIndex(),criteria:ds.map(d=>({step:d.id,deliverable:d.deliverable,role:d.role}))};
 case 'handoffs':return {edges:ds.flatMap(d=>d.dependsOn.map(id=>({from:id,to:d.id,ready:steps[id].state==='done'}))),ready:ds.filter(ready).map(d=>d.id),events:s.events.filter(e=>['claim','complete','release'].includes(e.action))};
 case 'review':return {gates:gates(),events:s.events};
 case 'analytics':{const count=state=>ds.filter(d=>steps[d.id].state===state).length;return {total:ds.length,pending:count('pending'),claimed:count('claimed'),done:count('done'),assigned:ds.filter(d=>steps[d.id].agent!==null).length,approved:Object.keys(s.approvals).length,revision:s.revision,events:Object.fromEntries(['create','assign','approve','claim','complete','release'].map(a=>[a,s.events.filter(e=>e.action===a).length]))}}
 case 'reports':return {reports:reportIndex()};
 default:fail(404)
 }
}
// Run deletion is separate from the existing state-transition journal. Only
// the named Portal service binding provides a private session-bound scope.
// Direct Console routes, ordinary read roles and old clients cannot use it.
const DELETE_MODES=new Map([[16384,'tree'],[33188,'blob'],[33261,'blob'],[40960,'blob'],[57344,'commit']]);
const DELETE_TREE_LIMIT=1024,DELETE_FILE_LIMIT=25;

function treeCompare(a,b){
 const x=a.rawName,y=b.rawName,n=Math.min(x.length,y.length);
 for(let k=0;k<n;k++)if(x[k]!==y[k])return x[k]-y[k];
 // Git sorts a directory as if its name ended with '/', not a NUL.
 const end=(e,i)=>i<e.rawName.length?e.rawName[i]:e.type==='tree'?47:0;
 return end(a,n)-end(b,n);
}
async function treeOid(entries){
 const ordered=[...entries].sort(treeCompare),chunks=[];let length=0;
 for(const e of ordered){
  const prefix=enc.encode(e.mode.toString(8)+' '),sha=Uint8Array.from(e.oid.match(/../g),x=>parseInt(x,16));
  chunks.push(prefix,e.rawName,new Uint8Array([0]),sha);length+=prefix.length+e.rawName.length+1+sha.length;
 }
 const header=enc.encode('tree '+length+'\0'),bytes=new Uint8Array(header.length+length);bytes.set(header);let at=header.length;
 for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
async function checkedTree(node,max=DELETE_TREE_LIMIT){
 if(!hex(node?.oid,40)||!Array.isArray(node.entries)||node.entries.length>max)fail(503);
 const names=new Set(),entries=[];
 for(const e of node.entries){
  if(!e||typeof e.name!=='string'||!e.name||e.name==='.'||e.name==='..'||/[\0/]/.test(e.name)||names.has(e.name)||typeof e.nameRaw!=='string'||e.nameRaw.length>1024||!hex(e.oid,40)||!DELETE_MODES.has(e.mode)||DELETE_MODES.get(e.mode)!==e.type)fail(503);
  let raw;
  try{raw=atob(e.nameRaw);if(btoa(raw).replace(/=+$/,'')!==e.nameRaw.replace(/=+$/,''))fail(503);raw=Uint8Array.from(raw,c=>c.charCodeAt(0));if(dec.decode(raw)!==e.name)fail(503)}catch{fail(503)}
  if(!raw.length||raw.length>255||raw.includes(0)||raw.includes(47))fail(503);
  names.add(e.name);entries.push({name:e.name,rawName:raw,mode:e.mode,type:e.type,oid:e.oid});
 }
 if(await treeOid(entries)!==node.oid)fail(503);
 return {oid:node.oid,entries};
}
function exactTreeChild(parent,name,child,type='tree',mode=16384){
 const e=parent.entries.find(x=>x.name===name);
 if(!e||e.type!==type||e.mode!==mode||e.oid!==child.oid)fail(503);
 return e;
}
async function replaceTreeChild(parent,name,child,newOid){
 exactTreeChild(parent,name,child);
 const entries=newOid?parent.entries.map(e=>e.name===name?{...e,oid:newOid}:e):parent.entries.filter(e=>e.name!==name);
 return entries.length?await treeOid(entries):null;
}
// JSON.parse validates grammar; this bounded second pass rejects duplicate
// object names (including equivalent escaped spellings) before state replay.
function uniqueJSON(raw){
 let parsed;
 try{parsed=JSON.parse(raw)}catch{fail(503)}
 let i=0;const ws=()=>{while(/[ \t\r\n]/.test(raw[i]||'')&&i<raw.length)i++};
 const stringToken=()=>{if(raw[i++]!=='"')fail(503);const start=i-1;while(i<raw.length){const c=raw[i++];if(c==='\\'){i++;continue}if(c==='"')return raw.slice(start,i)}fail(503)};
 const value=depth=>{
  if(depth>64)fail(503);ws();const c=raw[i];
  if(c==='{'){
   i++;ws();const seen=new Set();if(raw[i]==='}'){i++;return}
   for(;;){ws();const name=JSON.parse(stringToken());if(seen.has(name))fail(503);seen.add(name);ws();if(raw[i++]!==':')fail(503);value(depth+1);ws();const next=raw[i++];if(next==='}')return;if(next!==',')fail(503)}
  }else if(c==='['){
   i++;ws();if(raw[i]===']'){i++;return}
   for(;;){value(depth+1);ws();const next=raw[i++];if(next===']')return;if(next!==',')fail(503)}
  }else if(c==='"')stringToken();
  else{const start=i;while(i<raw.length&&!/[ \t\r\n,}\]]/.test(raw[i]))i++;if(i===start)fail(503)}
 };
 value(0);ws();if(i!==raw.length)fail(503);return parsed;
}
async function creationSettled(env,state){
 // Newly published runs have a server-issued incarnation. Do not delete
 // one whose exact creator transaction is still pending or unverified.
 const member=await creatorMember(state);
 if(!member)return; // legacy states predate the creator ledger
 if(!env.WORKFLOW_DB)fail(503);
 const receipt=await env.WORKFLOW_DB.prepare('SELECT status FROM portal_run_creators WHERE pipeline=? AND run=? AND creation_instance=? AND state_sha256=?').bind(member.pipeline,member.run,member.creation_instance,member.state_sha256).first();
 if(receipt?.status!=='verified')fail(409);
}
// Revision-only legacy mutation contracts cannot distinguish a deleted and
// recreated run. A protected deletion therefore permanently retires this
// exact namespace/run ID. No missing-DB fallback is permitted for writes.
async function assertRunIdWritable(env,pipeline,run){
 if(!env.WORKFLOW_DB)fail(503);
 const row=await env.WORKFLOW_DB.prepare('SELECT status FROM portal_pipeline_run_deletions WHERE pipeline=? AND run=?').bind(pipeline,run).first();
 if(row)throw new RetiredRun();
}
function deletionPrincipal(auth){
 const p=auth.deletionPrincipal;
 if(!p||!keyed(p,['accountId','revision','sessionHash'])||typeof p.accountId!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(p.accountId)||!Number.isSafeInteger(p.revision)||p.revision<1||!hex(p.sessionHash,64))fail(403);
 return p;
}
async function reserveDeletion(env,auth,receipt){
 const p=deletionPrincipal(auth),token=newCreationInstance();
 // Reservation and the current Full grant are one private D1 write. The
 // unique pathname also serializes two concurrent reviews/deletion attempts.
 const row=await env.WORKFLOW_DB.prepare("INSERT OR IGNORE INTO portal_pipeline_run_deletions(pipeline,run,reservation_id,source_head,source_revision,creation_instance,state_sha256,review_sha256,account_id,grant_revision,created) SELECT ?,?,?,?,?,?,?,?,?,?,unixepoch() WHERE EXISTS(SELECT 1 FROM portal_sessions s JOIN portal_accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires>unixepoch() AND a.id=? AND a.status='approved' AND a.access='full' AND a.revision=?) RETURNING reservation_id").bind(receipt.pipeline,receipt.run,token,receipt.head,receipt.revision,receipt.instance,receipt.stateDigest,receipt.review,p.accountId,p.revision,p.sessionHash,p.accountId,p.revision).first();
 if(row?.reservation_id!==token){
  if(!await auth.recheck(true))fail(403);
  throw new RetiredRun();
 }
 return token;
}
async function finalizeDeletion(env,receipt,token,commit){
 const row=await env.WORKFLOW_DB.prepare("UPDATE portal_pipeline_run_deletions SET status='verified',deletion_commit=?,verified=unixepoch() WHERE pipeline=? AND run=? AND reservation_id=? AND source_head=? AND source_revision=? AND creation_instance IS ? AND state_sha256=? AND review_sha256=? AND status='pending' RETURNING reservation_id").bind(commit,receipt.pipeline,receipt.run,token,receipt.head,receipt.revision,receipt.instance,receipt.stateDigest,receipt.review).first();
 if(row?.reservation_id!==token)throw new DeletionReserved();
}
async function deletionPlan(env,fetcher,pipeline,run,auth,body,write){
 if(!hex(auth.deletionScope,64)||!await auth.recheck(true))fail(403);
 deletionPrincipal(auth);await assertRunIdWritable(env,pipeline,run);
 const confirmation='DELETE '+pipeline+'/'+run;
 if(write&&(!keyed(body,['confirmed','confirmation','expected_revision','expected_source_head','expected_source_review'])||body.confirmed!==true||body.confirmation!==confirmation||!Number.isSafeInteger(body.expected_revision)||body.expected_revision<1||body.expected_revision>1000||!hex(body.expected_source_head,40)||!hex(body.expected_source_review,64)))fail(400);
 const {oid:h,name}=await head(env,fetcher);
 if(write&&body.expected_source_head!==h)fail(409);
 const prefix='pipeline-runs/'+pipeline+'/'+run;
 const r=(await graph(env,fetcher,'PipelineDeleteSource',DELETE_SOURCE,{head:h,root:h+':pipeline-runs',kind:h+':pipeline-runs/'+pipeline,scope:h+':'+prefix,reports:h+':'+prefix+'/reports',state:h+':'+prefix+'/state.json'})).repository;
 if(!repoOk(r)||r.source?.oid!==h)fail(503);
 if(r.scope===null&&r.state===null)fail(write?409:404);
 const [root,runRoot,kind,scope]=await Promise.all([checkedTree(r.source.tree),checkedTree(r.root),checkedTree(r.kind),checkedTree(r.scope,2)]);
 exactTreeChild(root,'pipeline-runs',runRoot);exactTreeChild(runRoot,pipeline,kind);exactTreeChild(kind,run,scope);
 if(!r.state)fail(503);
 exactTreeChild(scope,'state.json',r.state,'blob',33188);
 const raw=await blob(r.state),state=await checkState(uniqueJSON(raw),pipeline,run);
 if(write&&state.revision!==body.expected_revision)fail(409);
 // Generic workflows have no autonomous dispatch. A canonical claimed step
 // is the authoritative in-flight marker and must be released/recovered
 // separately before an explicitly confirmed cancellation is permitted.
 if(Object.values(state.steps).some(v=>v.state==='claimed'))fail(409);
 const done=Object.entries(state.steps).filter(([,v])=>v.state==='done').map(([id])=>id);
 const files=[{path:prefix+'/state.json',oid:r.state.oid}];
 if(done.length){
  const reports=await checkedTree(r.reports,24);
  if(scope.entries.length!==2||reports.entries.length!==done.length)fail(503);
  exactTreeChild(scope,'reports',reports);
  const evidence=await verifyEvidence(env,fetcher,h,prefix,state);
  for(const id of done){
   const entry=reports.entries.find(e=>e.name===id+'.md'),text=evidence.get(id);
   if(!entry||entry.type!=='blob'||entry.mode!==33188||typeof text!=='string'||await hash('blob '+enc.encode(text).length+'\0'+text,'SHA-1')!==entry.oid)fail(503);
   files.push({path:prefix+'/reports/'+id+'.md',oid:entry.oid});
  }
 }else if(scope.entries.length!==1||r.reports!==null)fail(503);
 if(files.length>DELETE_FILE_LIMIT)fail(503);
 await creationSettled(env,state);
 // Rehash only the three ancestor trees after removing the exact run
 // directory. Each original tree was checked cryptographically against
 // its immutable oid. The expected root therefore binds ALL siblings,
 // not merely the absence of the named run after the write.
 const afterKind=await replaceTreeChild(kind,run,scope,null);
 const afterRoot=await replaceTreeChild(runRoot,pipeline,kind,afterKind);
 const expectedTree=await replaceTreeChild(root,'pipeline-runs',runRoot,afterRoot);
 if(!expectedTree)fail(503);
 files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 const instance=state.creation_instance??null,stateDigest=await hash(raw);
 const review=await hash(canonical({schema:1,scope:auth.deletionScope,pipeline,run,revision:state.revision,source_head:h,instance,state_sha256:stateDigest,files,resulting_tree:expectedTree}));
 if((await head(env,fetcher)).oid!==h)fail(409);
 if(!await auth.recheck(true))fail(403);
 if(!write){await assertRunIdWritable(env,pipeline,run);return {pipeline,run,revision:state.revision,source_head:h,source_review:review,file_count:files.length,confirmation,eligible:true}}
 if(body.expected_source_review!==review)fail(409);
 const receipt={pipeline,run,head:h,revision:state.revision,instance,stateDigest,review};let token;
 try{token=await reserveDeletion(env,auth,receipt)}catch(e){if(e instanceof Issue)throw e;throw new DeletionReserved()}
 // The ID is now permanently guarded, including for revision-only old
 // clients. Git and D1 cannot share a transaction. Any result after this
 // point that cannot be proved leaves the guard pending, never unlocks or
 // retries; even a competing HEAD update requires explicit reconciliation.
 try{
  const c=(await graph(env,fetcher,'PipelineCommit',COMMIT,{input:{branch:{repositoryNameWithOwner:name,branchName:'main'},expectedHeadOid:h,message:{headline:'Delete confirmed manual pipeline run'},fileChanges:{deletions:files.map(({path})=>({path}))}}},true)).createCommitOnBranch?.commit;
  if(!hex(c?.oid,40)||c.oid===h||c.parents?.nodes?.length!==1||c.parents.nodes[0]?.oid!==h)fail(503);
  const verified=(await graph(env,fetcher,'PipelineDeleteVerify',DELETE_VERIFY,{commit:c.oid,scope:c.oid+':'+prefix})).repository;
  if(!repoOk(verified)||verified.commit?.oid!==c.oid||verified.commit.parents?.nodes?.length!==1||verified.commit.parents.nodes[0].oid!==h||verified.commit.tree?.oid!==expectedTree||verified.removed!==null)fail(503);
  // Record the verified immutable receipt even if access changes or main
  // advances before the response. It does not authorize another mutation.
  await finalizeDeletion(env,receipt,token,c.oid);
  if((await head(env,fetcher)).oid!==c.oid)fail(503);
  if(!await auth.recheck(true))fail(403);
  return {pipeline,run,revision:state.revision,publication:'deleted',source_head:c.oid,execution_authorized:false};
 }catch(e){
  if(e instanceof Issue&&e.status===403)throw e;
  throw new DeletionReserved();
 }
}
export async function universalPipelines(env,path,method,body,auth,fetcher=fetch){
 try{
  const write=method==='POST';if(!['GET','POST'].includes(method)||typeof auth?.recheck!=='function'||!await auth.recheck(write))fail(403);
  if(path==='/api/pipelines'&&method==='GET'){const v=await list(env,fetcher);if(!await auth.recheck(false))fail(403);return json(v)}
  const [pipeline,run,view,reportStep]=pathParts(path);if(view==='deletion')return json(await deletionPlan(env,fetcher,pipeline,run,auth,body,write));if(write&&view)fail(404);
  if(write)await assertRunIdWritable(env,pipeline,run);
  const {oid:h,name}=await head(env,fetcher),{state,prefix}=await detail(env,fetcher,h,pipeline,run);
  if(!write){
   if(!state)fail(404);if(reportStep&&state.steps[reportStep]?.state!=='done')fail(404);
   const reports=await verifyEvidence(env,fetcher,h,prefix,state);if(!await auth.recheck(false))fail(403);
   const scope={pipeline,run,revision:state.revision,source_head:h};
   if(reportStep)return json({...scope,step:reportStep,report:reports.get(reportStep),sha256:state.steps[reportStep].report_sha256});
   if(view)return json({...scope,view,data:projectView(state,view,reports)});
   let creator;
   if(env.WORKFLOW_DB){
    const member=await creatorMember(state);
    creator=await projectRunCreator(env.WORKFLOW_DB,member);
    if(member&&creator!==undefined&&(await head(env,fetcher)).oid!==h)creator=undefined
   }
   if(!await auth.recheck(false))fail(403);
   return json({state,source_head:h,...(creator!==undefined?{creator}:{})})
  }
  const creationInstance=body?.action==='create'?newCreationInstance():null;
  const q=await pipelineTransition(state,pipeline,run,body,creationInstance);await verifyEvidence(env,fetcher,h,prefix,state,q.report?body.step:null);
  if(!await auth.recheck(true))fail(403);
  if(q.unchanged)return json({state,publication:'unchanged',source_head:h,execution_authorized:false});
  const stateText=canonical(q.state)+'\n';if(enc.encode(stateText).length>500000)fail(400);
  let creatorReceipt=null;
  if(creationInstance!==null){
   if(q.state.creation_instance!==creationInstance)fail(503);
   const principal=typeof auth.creation==='function'?await auth.creation():null;
   if(!principal||!await auth.recheck(true))fail(403);
   creatorReceipt={pipeline,run,instance:creationInstance,baseHead:h,stateDigest:await hash(stateText)};
   if(!await reserveRunCreator(env.WORKFLOW_DB,creatorReceipt,principal)||!await auth.recheck(true))fail(403);
  }
  const additions=[{path:prefix+'/state.json',contents:to64(stateText)}];
  if(q.report)additions.push({path:prefix+'/'+q.report.path,contents:to64(q.report.text)});
  // A deletion reservation may have appeared while earlier source or
  // creator checks awaited D1/GitHub. Recheck it before the canonical CAS;
  // if the two requests still race, only one exact parent can commit.
  await assertRunIdWritable(env,pipeline,run);
  if(!await auth.recheck(true))fail(403);
  const c=(await graph(env,fetcher,'PipelineCommit',COMMIT,{input:{branch:{repositoryNameWithOwner:name,branchName:'main'},expectedHeadOid:h,message:{headline:'Update manual pipeline '+pipeline},fileChanges:{additions}}},true)).createCommitOnBranch?.commit;
  if(!hex(c?.oid,40)||c.oid===h||c.parents?.nodes?.length!==1||c.parents.nodes[0]?.oid!==h)fail(503);
  const verify=(await graph(env,fetcher,'PipelineVerify',VERIFY,{commit:c.oid,state:c.oid+':'+prefix+'/state.json',report:c.oid+':'+prefix+'/'+(q.report?.path||'state.json')})).repository;
  if(!repoOk(verify)||verify.commit?.oid!==c.oid||verify.commit.parents?.nodes?.length!==1||verify.commit.parents.nodes[0].oid!==h||await blob(verify.state)!==stateText||q.report&&await blob(verify.report,65536)!==q.report.text)fail(503);
  if(creatorReceipt&&!await finalizeRunCreator(env.WORKFLOW_DB,creatorReceipt,c.oid))fail(503);
  if(!await auth.recheck(true))fail(403);return json({state:q.state,publication:'committed',source_head:c.oid,execution_authorized:false});
 }catch(e){const s=e instanceof Issue?e.status:503;return json({error:e instanceof DeletionReserved?'Deletion or reservation outcome unconfirmed. Run ID may be reserved; reconciliation required, do not retry.':e instanceof RetiredRun?'Run ID retired or deletion pending. Use a new run ID; pending deletion requires reconciliation.':s===409?'Exact state changed or action unavailable; refresh.':s===403?'Access denied.':s===404?'Pipeline or run not found.':s===400?'Invalid pipeline action.':'Pipeline unavailable or write outcome unconfirmed; refresh before retry.'},s)}
}

