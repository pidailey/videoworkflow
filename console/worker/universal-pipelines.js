// General pipeline state: independent canonical namespace, manual agent handoff only.
import catalog from './pipeline-catalog.js';
import {creatorCandidatePaths,projectRunCreator,readRunCreatorAvatar} from './run-creators-read.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const ids=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(x)&&!['__proto__','constructor','prototype'].includes(x);
const runs=ids;
const agents=['ChatGPT','Gemini','Claude','Muse'],canonicalAgent=a=>a==='Muse/Subhajit'?'Muse':a,knownAgent=a=>agents.includes(canonicalAgent(a)),hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s);
const keyed=(a,ks)=>obj(a)&&Object.keys(a).sort().join(',')===ks.slice().sort().join(',');
const txt=(s,n)=>typeof s==='string'&&!!s.trim()&&!s.includes('\0')&&enc.encode(s).length<=n;
const json=(x,s=200)=>Response.json(x,{status:s,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
class Issue extends Error{constructor(status){super('Pipeline operation failed');this.status=status}}
function fail(s){throw new Issue(s)}
const hash=async(s,algorithm='SHA-256')=>Array.from(new Uint8Array(await crypto.subtle.digest(algorithm,enc.encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
const canonical=v=>v===null||typeof v==='string'||typeof v==='boolean'||Number.isSafeInteger(v)?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':obj(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':fail(400);
const definitions=new Map(catalog.pipelines.map(d=>[d.id,d]));
export const pipelineRoute=p=>p==='/api/pipelines'||p.startsWith('/api/pipelines/');
const views=new Set(['agents','recovery','quality','handoffs','review','analytics','reports']);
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
const DETAIL='query PipelineDetail($tree:String!,$state:String!){'+wrap('runTree:object(expression:$tree){... on Tree{entries{name mode type object{oid ... on Tree{entries{name mode type object{oid}}}}}}} state:object(expression:$state){... on Blob{oid text byteSize isBinary isTruncated}}')+'}';
const COMMIT='mutation PipelineCommit($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid parents(first:2){nodes{oid}}}}}';
const VERIFY='query PipelineVerify($state:String!,$report:String!,$commit:String!){'+wrap('commit:object(expression:$commit){... on Commit{oid parents(first:2){nodes{oid}}}} state:object(expression:$state){... on Blob{oid text byteSize isBinary isTruncated}} report:object(expression:$report){... on Blob{oid text byteSize isBinary isTruncated}}')+'}';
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
export async function checkState(s,pipeline,run){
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
 let s;try{s=JSON.parse(await blob(r.state))}catch{fail(503)}
 const state=await checkState(s,pipeline,run),expected=Object.entries(state.steps).filter(([,step])=>step.state==='done').map(([id])=>id+'.md');
 // Match CI's exact immutable run inventory: state plus one regular report
 // per completed stage. Never treat extra, missing or nonregular evidence as
 // an otherwise verified projection while CI is still processing.
 const entries=r.runTree.entries,reportDir=entries.find(e=>e.name==='reports');
 if(entries.length!==(expected.length?2:1))fail(503);
 if(expected.length&&(!reportDir||reportDir.type!=='tree'||reportDir.mode!==16384||!Array.isArray(reportDir.object?.entries)||reportDir.object.entries.length!==expected.length||new Set(reportDir.object.entries.map(e=>e.name)).size!==expected.length||reportDir.object.entries.some(e=>!expected.includes(e.name)||e.type!=='blob'||e.mode!==33188||!hex(e.object?.oid,40))))fail(503);
 return {state,prefix}
}
// A current, checked canonical state proves the run instance and its original
// creation payload. Do not expose the private ledger digest or account id.
export async function creatorMember(state){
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
 return readRunCreatorAvatar(env.WORKFLOW_DB,scope,recheck,(pipeline,run)=>resolveCurrentCreatorMember(env,pipeline,run,fetcher),env.WORKFLOW_DRIVE_PROVIDER)
}
export async function verifyEvidence(env,fetcher,h,prefix,state,extraStep){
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
  for(let i=0;i<batch.length;i++){let t=batch[i],b=r['r'+i];if(t.digest===null){if(b!==null)fail(409)}else{const text=await blob(b,65536);if(!txt(text,65536)||await hash(text)!==t.digest)fail(409);reports.set(t.id,text)}}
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
 if(!definitions.has(pipeline)||!runs(run))fail(404);
 if(state&&(state.pipeline!==pipeline||state.run!==run))fail(409);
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
export async function universalPipelines(env,path,method,body,auth,fetcher=fetch){
 try{
  const write=method==='POST';if(!['GET','POST'].includes(method)||typeof auth?.recheck!=='function'||!await auth.recheck(write))fail(403);
  if(path==='/api/pipelines'&&method==='GET'){const v=await list(env,fetcher);if(!await auth.recheck(false))fail(403);return json(v)}
  if(write&&['create','delete'].includes(body?.action))fail(403); // lifecycle requires a verified interactive Drive session
  const [pipeline,run,view,reportStep]=pathParts(path);if(write&&view)fail(404);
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
  const q=await pipelineTransition(state,pipeline,run,body);await verifyEvidence(env,fetcher,h,prefix,state,q.report?body.step:null);
  if(!await auth.recheck(true))fail(403);
  if(q.unchanged)return json({state,publication:'unchanged',source_head:h,execution_authorized:false});
  const stateText=canonical(q.state)+'\n';if(enc.encode(stateText).length>500000)fail(400);
  const additions=[{path:prefix+'/state.json',contents:to64(stateText)}];
  if(q.report)additions.push({path:prefix+'/'+q.report.path,contents:to64(q.report.text)});
  const c=(await graph(env,fetcher,'PipelineCommit',COMMIT,{input:{branch:{repositoryNameWithOwner:name,branchName:'main'},expectedHeadOid:h,message:{headline:'Update manual pipeline '+pipeline},fileChanges:{additions}}},true)).createCommitOnBranch?.commit;
  if(!hex(c?.oid,40)||c.oid===h||c.parents?.nodes?.length!==1||c.parents.nodes[0]?.oid!==h)fail(503);
  const verify=(await graph(env,fetcher,'PipelineVerify',VERIFY,{commit:c.oid,state:c.oid+':'+prefix+'/state.json',report:c.oid+':'+prefix+'/'+(q.report?.path||'state.json')})).repository;
  if(!repoOk(verify)||verify.commit?.oid!==c.oid||verify.commit.parents?.nodes?.length!==1||verify.commit.parents.nodes[0].oid!==h||await blob(verify.state)!==stateText||q.report&&await blob(verify.report,65536)!==q.report.text)fail(503);
  if(!await auth.recheck(true))fail(403);return json({state:q.state,publication:'committed',source_head:c.oid,execution_authorized:false});
 }catch(e){const s=e instanceof Issue?e.status:503;return json({error:s===409?'Exact state changed or action unavailable; refresh.':s===403?'Access denied.':s===404?'Pipeline or run not found.':s===400?'Invalid pipeline action.':'Pipeline unavailable or write outcome unconfirmed; refresh before retry.'},s)}
}

