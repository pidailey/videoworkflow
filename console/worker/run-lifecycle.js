// Canonical run lifecycle. Only a server-verified interactive Drive principal
// is admitted. Never use a request header, agent claim or client-supplied ID.
import catalog from './pipeline-catalog.js';
import {manualAssignment,displayAgent} from './manual-assignment.js';
import {pipelineTransition,checkState,creatorMember,verifyEvidence,creatorRunAvatar as legacyCreatorRunAvatar} from './universal-pipelines.js';
import {ownershipCreatorRow,projectOwnershipCreator,readRunCreatorAvatar} from './run-creators-read.js';
import {canonical,normal,parseNative,verifiedBlob} from './canonical-manual-assignment.js';
import {supportedWorkflow,workflowGraph,projectRunCreative,projectVisualQuality,projectSavedStyleControls,publicationProjection} from './creative-projection.js';
import {queueNative} from './native-sync.js';
import {ensureCreatorRunFolder,trashCreatorRunFolder,creatorRunStorageConnection,creatorRunStorageConnections,pinCentralRunCreation,healthyDriveContinuation,connectExistingServer} from './creator-run-storage.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const domains=new Set(catalog.pipelines.map(p=>p.id)),hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s);
const generic=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(s)&&!['constructor','prototype','__proto__'].includes(s);
const native=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(s)&&!s.startsWith('draft-')&&!['constructor','prototype','__proto__'].includes(s);
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v),safe=(v,max)=>typeof v==='string'&&!v.includes('\0')&&enc.encode(v).length<=max;
const now=()=>Math.floor(Date.now()/1000),stamp=()=>new Date(now()*1000).toISOString().replace('.000Z','+00:00');
const hash=async(s,algorithm='SHA-256')=>Array.from(new Uint8Array(await crypto.subtle.digest(algorithm,enc.encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
const instance=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const b64=s=>{let text='',b=enc.encode(s);for(let i=0;i<b.length;i+=8192)text+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(text)};
class Reject extends Error{constructor(status){super('Run lifecycle unavailable');this.status=status}}
class BatchTooLarge extends Reject{constructor(){super(503)}}
const fail=s=>{throw new Reject(s)};
const response=(x,s=200)=>Response.json(x,{status:s,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const valid=(p,r)=>p==='video'?native(r):domains.has(p)&&generic(r);
const prefix=(p,r)=>p==='video'?'runs/'+r:'pipeline-runs/'+p+'/'+r;
const repoOk=r=>['pidailey/workflow','pidailey/videoworkflow'].includes(r?.nameWithOwner)&&r.databaseId===1510420184&&r.owner?.databaseId===316597086;
const wrap=s=>'repository:node(id:"R_kgDOWgcu2A"){... on Repository{nameWithOwner databaseId owner{... on User{databaseId}} '+s+'}}';
const T='... on Tree{oid entries{name mode type object{oid}}}',B='... on Blob{oid text byteSize isBinary isTruncated}';
async function graph(env,fetcher,op,q,vars={},write=false){
 if(!/^github_pat_[A-Za-z0-9_]{20,250}$/.test(env.GITHUB_TOKEN||''))fail(503);
 let r;try{r=await fetcher('https://api.github.com/graphql',{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(write?12000:8000),headers:{authorization:'Bearer '+env.GITHUB_TOKEN,'content-type':'application/json','user-agent':'Pidailey-Run-Lifecycle/1.0'},body:JSON.stringify({operationName:op,query:q,variables:vars})})}catch{fail(503)}
 if(!r.ok)fail(r.status===409?409:503);
 let d;try{const reader=r.body.getReader();let parts=[],n=0;while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>2000000){await reader.cancel();throw new BatchTooLarge()}parts.push(value)}let a=new Uint8Array(n),at=0;for(const p of parts){a.set(p,at);at+=p.length}d=JSON.parse(dec.decode(a))}catch(e){if(e instanceof BatchTooLarge)throw e;fail(503)}
 if(d.errors?.length)fail(write&&d.errors.some(e=>['STALE_DATA','EXPECTED_HEAD_OID_MISMATCH'].includes(e.type))?409:503);
 if(!obj(d.data))fail(503);return d.data
}
async function read(env,fetcher,op,selection,vars={}){const keys=Object.keys(vars);const q='query '+op+(keys.length?'('+keys.map(k=>'$'+k+':String!').join(',')+')':'')+'{'+wrap(selection)+'}';const r=(await graph(env,fetcher,op,q,vars)).repository;if(!repoOk(r))fail(503);return r}
async function head(env,f){const r=await read(env,f,'LifecycleHead','ref(qualifiedName:"refs/heads/main"){target{oid}}');if(!hex(r.ref?.target?.oid,40))fail(503);return {oid:r.ref.target.oid,name:r.nameWithOwner}}
async function tree(env,f,h,path){const r=await read(env,f,'LifecycleTree','item:object(expression:$path){'+T+'}',{path:h+':'+path});if(r.item===null)return null;if(!hex(r.item?.oid,40)||!Array.isArray(r.item.entries)||r.item.entries.length>1000)fail(503);return r.item}
async function file(env,f,h,path){const r=await read(env,f,'LifecycleFile','item:object(expression:$path){'+B+'}',{path:h+':'+path});return verifiedBlob(r.item)}
async function details(env,f,h,p,r){
 const base=prefix(p,r),fields={tree:base,state:base+'/state.json',...(p==='video'?{arts:base+'/artifacts.json'}:{})};
 const x=await read(env,f,'LifecycleDetail',Object.keys(fields).map(k=>k+':object(expression:$'+k+'){'+(k==='tree'?T:B)+'}').join(' '),Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,h+':'+v])));
 return decodeDetails(x,p,r,base)
}
async function decodeDetails(x,p,r,base=prefix(p,r)){
 if(x.tree===null&&x.state===null&&(p!=='video'||x.arts===null))return null;
 if(!Array.isArray(x.tree?.entries)||!x.tree.entries.some(e=>e.name==='state.json'&&e.mode===33188&&e.type==='blob'&&e.object?.oid===x.state?.oid))fail(503);
 let text=await verifiedBlob(x.state),s,raw,handoffPackages,artifacts;
 try{if(p==='video'){raw=parseNative(text);s=normal(raw)}else{s=JSON.parse(text);await checkState(s,p,r)}}catch{fail(503)}
 if(!Number.isSafeInteger(s.revision)||s.revision<1||!obj(s.steps))fail(503);
 if(p==='video'){
  if(s.run!==r||!supportedWorkflow(s)||!Array.isArray(s.revision_log)||!s.revision_log.length||!x.tree.entries.some(e=>e.name==='artifacts.json'&&e.mode===33188&&e.type==='blob'&&e.object?.oid===x.arts?.oid))fail(503);
  const arts=parseNative(await verifiedBlob(x.arts)),last=s.revision_log.at(-1),clean=Object.fromEntries(Object.entries(raw).filter(([k])=>k!=='revision_log'));
  handoffPackages=normal(arts.handoff_packages??[]);artifacts=normal(arts.artifacts);
  if(!Array.isArray(arts.artifacts)||last.revision!==s.revision||last.state_sha256!==await hash(canonical(clean))||last.artifacts_sha256!==await hash(canonical(arts)))fail(503);
  const ids=workflowGraph(s.format,s.version,s.route).map(x=>x.id);
  if(ids.length!==Object.keys(s.steps).length||ids.some(id=>!['pending','claimed','blocked','done'].includes(s.steps[id]?.state)))fail(503);
 }
 return {state:s,text,base,tree:x.tree,handoffPackages,artifacts}
}
// Pin every object expression to the same reviewed source or exact historic
// creation commit. Only transport batching changes: each blob and controller
// journal is validated by the same decoder as a single-run lifecycle action.
async function batchedDetails(env,f,targets,budget){
 const results=[];
 const batch=async group=>{
  if(!group.length)return [];
  if(--budget.remaining<0)fail(503);
  const vars={},selection=[];
  for(const [i,{h,p,r}] of group.entries()){
   const base=prefix(p,r),fields={tree:base,state:base+'/state.json',...(p==='video'?{arts:base+'/artifacts.json'}:{})};
   for(const [k,path] of Object.entries(fields)){const n='r'+i+k;vars[n]=h+':'+path;selection.push(n+':object(expression:$'+n+'){'+(k==='tree'?T:B)+'}')}
  }
  let response;
  try{response=await read(env,f,'LifecycleDetails',selection.join(' '),vars)}
  catch(e){if(!(e instanceof BatchTooLarge)||group.length===1)throw e;const mid=Math.ceil(group.length/2);return [...await batch(group.slice(0,mid)),...await batch(group.slice(mid))]}
  return Promise.all(group.map(({p,r},i)=>{const x={tree:response['r'+i+'tree'],state:response['r'+i+'state']};if(p==='video')x.arts=response['r'+i+'arts'];return decodeDetails(x,p,r)}))
 };
 for(let i=0;i<targets.length;i+=20)results.push(...await batch(targets.slice(i,i+20)));
 return results
}
async function principal(env,auth,write){
 const a=await auth.actor(write);if(!a||!['full','read_only'].includes(a.access)||write&&a.access!=='full')fail(403);
 if(!a.profile)return {access:a.access,owner:null};
 const row=await env.DB.prepare("SELECT k.folder_id,k.email,k.created FROM drive_access_keys k JOIN drive_profiles p ON p.id=k.profile AND p.active=1 AND lower(p.email)=k.email WHERE p.id=? AND (SELECT COUNT(*) FROM drive_profiles d WHERE d.active=1 AND lower(d.email)=k.email)=1").bind(a.profile).first();
 if(!row||!safe(row.folder_id,200)||!row.folder_id||!safe(row.email,320)||!row.email||!safe(row.created,100)||!row.created) {if(write)fail(403);return {access:a.access,owner:null}}
 const id=await hash(JSON.stringify(['workflow-run-creator-v1',row.folder_id,row.email.toLowerCase()]));
 return {access:a.access,owner:{id,profile:a.profile,generation:row.created}}
}
const sameOwner=(a,b)=>a?.id===b?.id&&a?.profile===b?.profile&&a?.generation===b?.generation&&!!a?.id&&!!a?.generation;
const ownershipFields='o.pipeline,o.run,o.creation_instance,o.creator_id,o.drive_profile,o.base_head,o.state_sha256,o.status,o.creation_commit';
const noDeletion="NOT EXISTS(SELECT 1 FROM run_ownership_deletions d WHERE d.pipeline=o.pipeline AND d.run=o.run AND d.creation_instance=o.creation_instance)";
const scopeKey=(p,r,instance)=>JSON.stringify([p,r,instance]);
const validOwnership=(row,p,r,s)=>row?.pipeline===p&&row.run===r&&row.creation_instance===s.creation_instance&&row.status==='verified'&&hex(row.creator_id,64)&&hex(row.state_sha256,64)&&hex(row.creation_commit,40)&&row.creation_commit!==row.base_head;
async function verifyOwnership(row,p,r,s,currentText,original=null){
 if(!validOwnership(row,p,r,s))return null;
 if(p==='video'){
  // Native journal truncation prevents reconstruction; the original verified
  // single-parent creation blob and current opaque instance bind ownership.
  if(s.revision===1){if(await hash(currentText)!==row.state_sha256)return null}
  else if(!original||original.state.revision!==1||original.state.creation_instance!==s.creation_instance||await hash(original.text)!==row.state_sha256||styleCanonical(original.state.visual_quality??null)!==styleCanonical(s.visual_quality??null))return null;
 }else if((await creatorMember(s))?.state_sha256!==row.state_sha256)return null;
 return row
}
async function receipt(env,p,r,s,f,currentText){
 if(!hex(s.creation_instance,32))return null;
 const row=await env.WORKFLOW_DB.prepare("SELECT "+ownershipFields+" FROM run_ownership o WHERE o.pipeline=? AND o.run=? AND o.creation_instance=? AND "+noDeletion).bind(p,r,s.creation_instance).first();
 if(!validOwnership(row,p,r,s))return null;
 const original=p==='video'&&s.revision!==1?await details(env,f,row.creation_commit,p,r):null;
 return verifyOwnership(row,p,r,s,currentText,original)
}
async function batchedReceipts(env,f,targets,decoded,budget){
 const selection=JSON.stringify(targets.flatMap(({p,r},i)=>hex(decoded[i]?.state.creation_instance,32)?[[p,r,decoded[i].state.creation_instance]]:[]));
 const data=await env.WORKFLOW_DB.prepare("WITH wanted AS (SELECT DISTINCT json_extract(value,'$[0]') AS pipeline,json_extract(value,'$[1]') AS run,json_extract(value,'$[2]') AS creation_instance FROM json_each(?)) SELECT "+ownershipFields+" FROM run_ownership o JOIN wanted w ON o.pipeline=w.pipeline AND o.run=w.run AND o.creation_instance=w.creation_instance WHERE o.status='verified' AND "+noDeletion).bind(selection).all();
 if(!Array.isArray(data?.results))fail(503);
 const byScope=new Map(data.results.map(row=>[scopeKey(row.pipeline,row.run,row.creation_instance),row]));
 const rows=targets.map(({p,r},i)=>{const st=decoded[i].state,row=byScope.get(scopeKey(p,r,st.creation_instance));return validOwnership(row,p,r,st)?row:null});
 const historical=[],positions=[];
 for(const [i,row] of rows.entries())if(row&&targets[i].p==='video'&&decoded[i].state.revision!==1){historical.push({h:row.creation_commit,p:row.pipeline,r:row.run});positions.push(i)}
 const originals=await batchedDetails(env,f,historical,budget),byPosition=new Map(positions.map((i,j)=>[i,originals[j]]));
 return Promise.all(targets.map(({p,r},i)=>verifyOwnership(rows[i],p,r,decoded[i].state,decoded[i].text,byPosition.get(i))))
}
const inactive=s=>Object.values(s.steps).every(v=>v.state!=='claimed'&&!(v.state==='blocked'&&v.claimed_at));
async function creator(env,row,profiles){
 if(!row)return null;
 try{
  const k=row.creator_id;if(!profiles.has(k))profiles.set(k,ownershipCreatorRow(env,row).catch(()=>null));
  const projected=projectOwnershipCreator(row,await profiles.get(k));
  if(projected)return {id:row.creator_id,label:projected.username||'Drive creator '+row.creator_id.slice(0,8),...projected,creation_instance:row.creation_instance};
 }catch{}
 return {id:row.creator_id,label:'Drive creator '+row.creator_id.slice(0,8)};
}
async function repairable(env,actor,rows){
 if(actor.access!=='full'||!actor.owner)return [];
 // Only the exact creator's durable tombstones; never expose unrelated
 // deletions or IDs, and don't repair a slug while a new instance exists.
 const q=await env.WORKFLOW_DB.prepare("SELECT pipeline,run,creation_instance FROM run_ownership_deletions WHERE creator_id=? ORDER BY deleted DESC LIMIT 100").bind(actor.owner.id).all();
 const own=rows.filter(r=>r.creation_instance&&r.drive_pending).map(r=>({pipeline:r.pipeline,run:r.run,creation_instance:r.creation_instance,revision:r.revision}));
 const absent=(q.results||[]).filter(x=>valid(x.pipeline,x.run)&&hex(x.creation_instance,32)&&!rows.some(r=>r.pipeline===x.pipeline&&r.run===x.run));
 const storage=await creatorRunStorageConnections(env,absent.map(x=>({...x,creator_id:actor.owner.id})));
 for(const x of absent)if(storage.get(scopeKey(x.pipeline,x.run,x.creation_instance))?.status!=='trashed')own.push({pipeline:x.pipeline,run:x.run,creation_instance:x.creation_instance,revision:0});
 return own
}
async function listing(env,f,h,actor){
 // One pinned enumeration instead of one latency-bound read per pipeline.
 // Return nested directory names only, not run texts or provider metadata.
 const x=await read(env,f,'LifecycleList','nativeRoot:object(expression:$native){... on Tree{oid entries{name mode type}}} genericRoot:object(expression:$generic){... on Tree{oid entries{name mode type object{... on Tree{oid entries{name mode type}}}}}}',{native:h+':runs',generic:h+':pipeline-runs'});
 const entries=t=>{if(t===null)return[];if(!hex(t?.oid,40)||!Array.isArray(t.entries)||t.entries.length>1000)fail(503);return t.entries};
 const refs=[];
 for(const e of entries(x.nativeRoot))if(e.type==='tree'&&e.mode===16384&&native(e.name))refs.push(['video',e.name]);
 for(const e of entries(x.genericRoot))if(domains.has(e.name)){
  if(e.type!=='tree'||e.mode!==16384)fail(503);
  for(const v of entries(e.object))if(v.type==='tree'&&v.mode===16384&&generic(v.name))refs.push([e.name,v.name]);
 }
 if(new Set(refs.map(x=>x.join('/'))).size!==refs.length)fail(503);
 if(refs.length>300)fail(503);
 const labels=new Map(),targets=refs.map(([p,r])=>({h,p,r})),budget={remaining:44};
 const decoded=await batchedDetails(env,f,targets,budget);if(decoded.some(d=>!d))fail(503);
 const receipts=await batchedReceipts(env,f,targets,decoded,budget);
 const mine=row=>!!(row&&actor.access==='full'&&row.creator_id===actor.owner?.id);
 const allStorage=await creatorRunStorageConnections(env,receipts.filter(mine));
 // Within a reviewed list only, reuse each verified creator label lookup.
 // No cross-request identity or grant cache is kept. A malformed run never
 // disappears from a partially successful projection.
 const runs=[];
 for(let i=0;i<targets.length;i+=8)runs.push(...await Promise.all(targets.slice(i,i+8).map(async({p,r},n)=>{
  const j=i+n,s=decoded[j].state,row=receipts[j],own=mine(row),storage=own?allStorage.get(scopeKey(p,r,row.creation_instance)):null;
  return {pipeline:p,run:r,revision:s.revision,...(p==='video'?{format:s.format,version:s.version,...(s.route?{route:s.route}:{}),...(s.visual_quality?{visual_quality:projectVisualQuality(s.visual_quality,s.format)}:{}),visual_style_eligible:own&&visualStyleEligible(s)}:{}),creator:await creator(env,row,labels),...(storage?.serverConnected?{server_connected:true}:{}),...(own?{creation_instance:row.creation_instance,drive_pending:storage?.status!=='active',...(storage?.centralPending?{server_pending:true,server_retry_after_seconds:storage.retryAfter}:{})}:{}),can_delete:!!(actor.access==='full'&&actor.owner&&row?.creator_id===actor.owner.id&&inactive(s))};
 })));
 return runs
}
function reference(value){
 if(value==null||value==='')return null;
 if(!safe(value,2048))fail(400);
 let u;try{u=new URL(value.trim())}catch{fail(400)}
 if(u.protocol!=='https:'||u.username||u.password||u.port)fail(400);
 let id;if(u.hostname==='youtu.be')id=u.pathname.replace(/^\/+|\/+$/g,'');else if(['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname))id=u.pathname==='/watch'?u.searchParams.get('v'):/^\/(shorts|live)\/([^/]+)/.exec(u.pathname)?.[2];
 if(!/^[A-Za-z0-9_-]{11}$/.test(id||''))fail(400);
 return 'https://www.youtube.com/watch?v='+id
}
async function creative(env,f,h,mode){
 if(mode==='reference')return {mode};
 const c=normal(parseNative(await file(env,f,h,'codevideo/presets/index.json')));
 if(c.schema!=='pidailey.catalog.v1'||!obj(c.defaults)||Object.keys(c.defaults).sort().join(',')!=='motion,style')fail(503);
 const cs={};for(const k of ['style','motion']){
  const id=c.defaults[k],path=c.presets?.[id]?.path;
  if(!new RegExp('^'+k+'-[a-f0-9]{16}$').test(id)||path!=='codevideo/'+(k==='style'?'styles':'motion')+'/learned/'+id+'.json'||c.archived?.includes(id))fail(503);
  const text=await file(env,f,h,path),d=parseNative(text);if(d.schema!=='pidailey.'+k+'.v1'||!obj(d.controls)||!(await hash(text)).startsWith(id.slice(k.length+1)))fail(503);
  cs[k]=d.controls
 }
 return {mode,presets:c.defaults,captionPreset:mode==='original'?'brand':c.defaults.style,palette:mode==='original'?['#172238','#195761','#E58560','#FFD677','#FFF9EA']:cs.style.palette,caption:mode==='original'?null:cs.style.captionEstimate,beatSeconds:cs.motion.beatSeconds,zoom:cs.motion.zoom,pan:cs.motion.pan,transitions:cs.motion.transitions,composition:mode==='original'?{}:cs.style.composition||{}}
}
export async function nativeGenesis(env,f,h,b,ci,quality=null){
 const {format,run,quote}=b;
 if(quality===null&&b.visual_quality!==undefined){if(b.visual_quality?.mode!=='effort')fail(400);try{quality=projectVisualQuality(b.visual_quality,format)}catch{fail(400)}}
 if(!['short','video','clip'].includes(format)||!safe(b.topic,12000)||!safe(b.brief,12000))fail(400);
 const ref=reference(b.reference),topic=b.topic.trim();
 if((!ref&&!topic)||format==='short'&&ref&&topic)fail(400);
 const route=format==='video'?(ref?'reference':'topic'):null,version={short:7,video:8,clip:9}[format];
 if(b.route!==undefined&&b.route!==route||b.minutes!==undefined&&b.minutes!==null&&(format!=='video'||!Number.isSafeInteger(b.minutes)||b.minutes<1||b.minutes>25))fail(400);
 if(format==='clip'&&b.direction!==undefined||format!=='clip'&&b.direction!==undefined&&(!['original','default','reference'].includes(b.direction)||!!ref!==(b.direction==='reference')))fail(400);
 const mode=ref?'reference':quality?.mode==='saved_style'?'saved':b.direction||'original',at=stamp();
 const wf=normal(parseNative(await file(env,f,h,'workflow.json'))),g=workflowGraph(format,version,route);
 const definition=format==='short'?wf.short_cycle:format==='clip'?wf.clip_cycle:route==='reference'?wf.video_cycle?.routes?.reference:wf.video_cycle?.routes?.topic;
 // Validate the checked-in format and topology independently of submitted data.
 const specs=definition?.steps||definition;if(!Array.isArray(specs)||specs.length!==g.length||specs.some((x,i)=>x.id!==g[i].id||x.gate!==g[i].gate||JSON.stringify(x.deps)!==JSON.stringify(g[i].deps)))fail(503);
 const gates=format==='clip'?['topic','final']:['topic','storyline','render','final'];
 const s={started_by:'Owner',format,minutes:b.minutes??null,version,run,topic,brief:b.brief,revision:1,creation_instance:ci,approvals:Object.fromEntries(gates.map(k=>[k,'pending'])),steps:Object.fromEntries(g.map(x=>[x.id,{state:'pending'}])),manual_assignments:Object.fromEntries(g.map(x=>[x.id,null])),start_authorization:{quote,at},...(format==='short'?{short_review:{}}:{format_review:{}}),...(route?{route}:{}),...(ref?{reference:ref}:{}),intake:{version:2,source_kind:format==='clip'&&ref?'clip_source':ref?'reference':'topic',topic_confirmed:!!topic,direction_authorized:quote,...(topic?{topic_quote:quote}:{})}};
 if(format!=='clip')s.creative=mode==='saved'?{...quality.controls,mode:'saved'}:await creative(env,f,h,mode);
 if(quality!==null){projectVisualQuality(normal(quality),format);s.visual_quality=quality}
 const arts={artifacts:[]};
 s.revision_log=[{revision:1,action:'init',at,state_sha256:await hash(canonical(s)),artifacts_sha256:await hash(canonical(arts))}];
 const status=['# STATUS — '+run,'','<!-- generated from state.json; do not edit -->','', '- Topic: '+topic,'- '+(format==='clip'?'Source lead':'Visual reference')+': '+(ref||'none (topic intake)'),'- Format: '+format,'- Target minutes: '+(b.minutes||'suggest'),'- Brief: '+b.brief,...(format==='clip'?[]:['- Direction: '+mode]),...(quality?['- Visual Quality: '+(quality.mode==='effort'?'Effort '+quality.level[0].toUpperCase()+quality.level.slice(1):'Saved Rea Video style')]:[]),'- Approvals: '+gates.map(k=>k+'=pending').join(' '),'- Render backend: '+(format==='clip'?'not applicable (clip)':'not recorded'),'- Revision: 1','','| Step | Agent | State | Updated | Note |','|---|---|---|---|---|',...g.map(x=>'| '+x.id+' | Unassigned | pending |  |  |'),''].join('\n');
 return {state:normal(s),files:{'state.json':canonical(s)+'\n','artifacts.json':canonical(arts)+'\n','STATUS.md':status}}
}
async function enumerate(env,f,h,path,out,depth=0){
 if(depth>10||out.length>500)fail(409);
 const t=await tree(env,f,h,path);if(!t)fail(409);
 for(const e of t.entries){
  if(typeof e.name!=='string'||!e.name||e.name==='.'||e.name==='..'||/[\/\\\x00-\x1f]/.test(e.name))fail(409);
  const p=path+'/'+e.name;
  if(e.type==='tree'&&e.mode===16384)await enumerate(env,f,h,p,out,depth+1);
  else if(e.type==='blob'&&[33188,33261].includes(e.mode))out.push({path:p});else fail(409);
  if(out.length>500)fail(409)
 }
}
async function reserve(env,p,r,ci,owner,h,text){const result=await env.WORKFLOW_DB.prepare("INSERT INTO run_ownership(pipeline,run,creation_instance,creator_id,drive_profile,base_head,state_sha256,created,status) VALUES(?,?,?,?,?,?,?,?,'pending')").bind(p,r,ci,owner.id,owner.profile,h,await hash(text),now()).run();if(result?.meta?.changes!==1)fail(503)}
async function finalize(env,p,r,ci,commit){const result=await env.WORKFLOW_DB.prepare("UPDATE run_ownership SET status='verified',creation_commit=?,verified=? WHERE pipeline=? AND run=? AND creation_instance=? AND status='pending'").bind(commit,now(),p,r,ci).run();if(result?.meta?.changes!==1)fail(503)}
function checkedBody(b){
 if(b?.action==='connect-server'){
  if(!obj(b)||Object.keys(b).sort().join(',')!=='action,creation_instance,expected_head,expected_revision,pipeline,run'||!valid(b.pipeline,b.run)||!hex(b.creation_instance,32)||!hex(b.expected_head,40)||!Number.isSafeInteger(b.expected_revision)||b.expected_revision<1)fail(400);
  return b
 }
 if(!obj(b)||!['create','delete','repair-drive'].includes(b.action)||!valid(b.pipeline,b.run)||!hex(b.expected_head,40)||!Number.isSafeInteger(b.expected_revision)||b.expected_revision<0||b.confirmed!==true||b.public_safe!==true)fail(400);
 const cap=b.action==='create'?'Create':b.action==='delete'?'Delete':'Repair Drive';
 if(b.quote!==cap+' '+b.pipeline+'/'+b.run)fail(400);
 const common=['action','pipeline','run','expected_head','expected_revision','confirmed','public_safe','quote'];
 const fields=b.action==='create'?(b.pipeline==='video'?['format','topic','brief','reference','route','minutes','direction','visual_quality']:['objective','inputs',...(b.pipeline==='builder'?['definition']:[])]):b.action==='repair-drive'?['creation_instance']:[];
 if(Object.keys(b).some(k=>!common.includes(k)&&!fields.includes(k))||b.creation_instance!==undefined&&!hex(b.creation_instance,32))fail(400);
 return b
}
export async function runLifecycle(env,method,body,auth,fetcher=fetch){
 try{
  if(!['GET','POST'].includes(method)||typeof auth?.actor!=='function'||!env.WORKFLOW_DB||!env.DB)fail(403);
  const actor=await principal(env,auth,method==='POST');
  if(method==='POST'&&!actor.owner)fail(403);
  const b=method==='POST'?checkedBody(body):null,{oid:h,name}=await head(env,fetcher);
  if(method==='GET'){
   const rows=await listing(env,fetcher,h,actor),repairs=await repairable(env,actor,rows),fresh=await principal(env,auth,false);
   if(fresh.access!==actor.access||actor.owner&&!sameOwner(actor.owner,fresh.owner)||(await head(env,fetcher)).oid!==h)fail(409);
   return response({available:actor.access==='full'&&!!actor.owner,source_head:h,runs:rows,repairs})
  }
  const p=b.pipeline,r=b.run,base=prefix(p,r);
  if(h!==b.expected_head)fail(409);
  const d=await details(env,fetcher,h,p,r);
  // Repair a deleted folder only from an immutable verified tombstone and
  // current absent canonical run. A replacement run cannot be trashed.
  if(b.action==='repair-drive'&&!d){
   if(b.expected_revision!==0||!hex(b.creation_instance,32))fail(409);
   const row=await env.WORKFLOW_DB.prepare("SELECT creator_id,base_head,deletion_commit FROM run_ownership_deletions WHERE pipeline=? AND run=? AND creation_instance=?").bind(p,r,b.creation_instance).first();
   if(row?.creator_id!==actor.owner.id||!hex(row.deletion_commit,40)||!hex(row.base_head,40)||row.deletion_commit===row.base_head)fail(403);
   const proof=await read(env,fetcher,'LifecycleVerify','commit:object(expression:$commit){... on Commit{oid parents(first:2){nodes{oid}}}}',{commit:row.deletion_commit});
   if(proof.commit?.oid!==row.deletion_commit||proof.commit.parents?.nodes?.length!==1||proof.commit.parents.nodes[0].oid!==row.base_head||await tree(env,fetcher,row.deletion_commit,base)!==null)fail(503);
   if(!sameOwner(actor.owner,(await principal(env,auth,true)).owner)||(await head(env,fetcher)).oid!==h)fail(409);
   let pending=false;try{const q=await trashCreatorRunFolder(env,{pipeline:p,run:r,profile:actor.owner.profile,key_created:actor.owner.generation,creation_instance:b.creation_instance,creator_id:actor.owner.id,source_head:row.deletion_commit},fetcher);if(q?.trashed!==true)pending=true}catch{pending=true}
   return response({action:b.action,pipeline:p,run:r,creation_instance:b.creation_instance,source_head:h,revision:0,publication:'unchanged',execution_authorized:false,drive_pending:pending})
  }
  if(b.action==='create'?(d!==null||b.expected_revision!==0):(!d||d.state.revision!==b.expected_revision))fail(409);
  // Native snapshots use a durable per-slug revision/event generation.
  // If the previous incarnation was deleted in Git but is still published in
  // the Console, reusing its slug now would make honest revision 1 look
  // regressed (or borrow its event generation). Wait for the normal native
  // current-main reconciliation to observe removal; never weaken revision
  // checks or synthesize a deletion from a lifecycle request.
  if(b.action==='create'&&p==='video'){
   const prior=await env.DB.prepare("SELECT 1 AS present FROM workspace w,json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,'$.runs') r WHERE w.id='workflow' AND json_extract(r.value,'$.run')=? LIMIT 1").bind(r).first();
   if(prior){
    if(!sameOwner(actor.owner,(await principal(env,auth,true)).owner))fail(403);
    try{await queueNative(env,['github'])}catch{} // normal scheduled reconciliation remains authoritative
    return response({error:'This run ID is still in the last verified dashboard. Wait for Workflow sync to confirm deletion, then refresh and retry, or choose another run ID.'},409);
   }
  }
  let ci,state,files,changes,revision;
  if(b.action==='create'){
   ci=instance();
   if(p==='video'){const quality=await resolveQuality(env,b,actor.owner,auth,fetcher,h);({state,files}=await nativeGenesis(env,fetcher,h,b,ci,quality))}
   else{const {expected_head,pipeline,run,...q}=b;({state}=await pipelineTransition(null,p,r,q,ci));files={'state.json':canonical(state)+'\n'}}
   revision=1;changes={additions:Object.entries(files).map(([path,text])=>({path:base+'/'+path,contents:b64(text)}))};
   if(!sameOwner(actor.owner,(await principal(env,auth,true)).owner))fail(403);
   await reserve(env,p,r,ci,actor.owner,h,files['state.json'])
  }else{
   const row=await receipt(env,p,r,d.state,fetcher,d.text);if(!row||row.creator_id!==actor.owner.id)fail(403);
   ci=row.creation_instance;revision=d.state.revision;
   if(b.action==='repair-drive'||b.action==='connect-server'){
    if(b.creation_instance!==undefined&&b.creation_instance!==ci)fail(409);
    if(b.action==='connect-server'){
     const storage=await creatorRunStorageConnection(env,{pipeline:p,run:r,creation_instance:ci,creator_id:actor.owner.id});
     if(!storage.centralPending&&!storage.serverConnected)fail(403)
    }
    if(!sameOwner(actor.owner,(await principal(env,auth,true)).owner)||(await head(env,fetcher)).oid!==h)fail(409);
    let pending=false,continuation={};try{const storageScope={pipeline:p,run:r,profile:actor.owner.profile,key_created:actor.owner.generation,creation_instance:ci,creator_id:actor.owner.id,source_head:h};const q=b.action==='connect-server'?await connectExistingServer(env,storageScope,fetcher):await ensureCreatorRunFolder(env,storageScope,fetcher,true);if(q?.ready!==true)pending=true;continuation=healthyDriveContinuation(q,p,r,ci,h,revision)}catch{pending=true;continuation={}}
    const storage=await creatorRunStorageConnection(env,{pipeline:p,run:r,creation_instance:ci,creator_id:actor.owner.id});
    const pendingInfo=pending&&!continuation.drive_pending_reason?{drive_pending_reason:storage.retryAfter?'storage_busy':'storage_unverified',...(storage.retryAfter?{retry_after_seconds:storage.retryAfter}:{})}:{};
    return response({action:b.action,pipeline:p,run:r,creation_instance:ci,source_head:h,revision,publication:'unchanged',execution_authorized:false,drive_pending:pending,...(storage.serverConnected&&!pending?{server_connected:true}:{}),...pendingInfo,...continuation})
   }
   if(!inactive(d.state))fail(409);
   if(p!=='video')await verifyEvidence(env,fetcher,h,base,d.state);
   const deletions=[];await enumerate(env,fetcher,h,base,deletions);if(!deletions.length)fail(409);changes={deletions}
  }
  if(!sameOwner(actor.owner,(await principal(env,auth,true)).owner))fail(403);
  const c=(await graph(env,fetcher,'LifecycleCommit','mutation LifecycleCommit($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid parents(first:2){nodes{oid}}}}}',{input:{branch:{repositoryNameWithOwner:name,branchName:'main'},expectedHeadOid:h,message:{headline:(b.action==='create'?'Create ':'Delete ')+p+'/'+r},fileChanges:changes}},true)).createCommitOnBranch?.commit;
  if(!hex(c?.oid,40)||c.oid===h||c.parents?.nodes?.length!==1||c.parents.nodes[0].oid!==h)fail(503);
  const proof=await read(env,fetcher,'LifecycleVerify','commit:object(expression:$commit){... on Commit{oid parents(first:2){nodes{oid}}}}',{commit:c.oid});
  if(proof.commit?.oid!==c.oid||proof.commit.parents?.nodes?.length!==1||proof.commit.parents.nodes[0].oid!==h)fail(503);
  if(b.action==='create'){
   for(const [path,text] of Object.entries(files))if(await file(env,fetcher,c.oid,base+'/'+path)!==text)fail(503);
   // The Git commit has been independently verified. Persist the selected
   // central mode before exposing a verified ownership row to repair.
   await pinCentralRunCreation(env,{pipeline:p,run:r,creation_instance:ci,creator_id:actor.owner.id,source_head:c.oid});
   await finalize(env,p,r,ci,c.oid)
  }else{
   if(await tree(env,fetcher,c.oid,base)!==null)fail(503);
   const receipt=await env.WORKFLOW_DB.prepare("INSERT INTO run_ownership_deletions(pipeline,run,creation_instance,creator_id,base_head,deletion_commit,revision,deleted) VALUES(?,?,?,?,?,?,?,?)").bind(p,r,ci,actor.owner.id,h,c.oid,revision,now()).run();
   if(receipt?.meta?.changes!==1)fail(503)
  }
  // Repository commit is verified independently. Never claim Drive completion
  // before its own readback; an interrupted provider operation is repairable.
  let drive_pending=false,continuation={};
  try{if(!sameOwner(actor.owner,(await principal(env,auth,true)).owner))throw Error();
   const q=await (b.action==='create'?ensureCreatorRunFolder:trashCreatorRunFolder)(env,{pipeline:p,run:r,profile:actor.owner.profile,key_created:actor.owner.generation,creation_instance:ci,creator_id:actor.owner.id,source_head:c.oid},fetcher);
   if(b.action==='create'?q?.ready!==true:q?.trashed!==true)drive_pending=true;
   if(b.action==='create')continuation=healthyDriveContinuation(q,p,r,ci,c.oid,revision)
  }catch{drive_pending=true;continuation={}}
  return response({action:b.action,pipeline:p,run:r,creation_instance:ci,revision,source_head:c.oid,publication:'committed',execution_authorized:false,drive_pending,...continuation,...(b.action==='create'&&p!=='video'?{state}:{}),...(b.action==='create'&&state?.visual_quality?{visual_quality:state.visual_quality}:{})})
 }catch(e){const s=e instanceof Reject?e.status:[400,403,409,503].includes(e?.status)?e.status:503;return response({error:s===409?'Exact state changed or run action unavailable; refresh.':s===403?'Verified creator access required.':s===400?'Invalid confirmed lifecycle action.':'Lifecycle unavailable or outcome unconfirmed; refresh before retry.'},s)}
}

// Creator-private analyzed visual styles. Only a safe projection of a
// completed reference analysis crosses into a new, explicitly created run.
// The source and name never enter public canonical run state.
const styleCanonical=v=>Array.isArray(v)?'['+v.map(styleCanonical).join(',')+']':obj(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+styleCanonical(v[k])).join(',')+'}':JSON.stringify(v);
const styleName=v=>typeof v==='string'&&v.trim()===v&&safe(v,70)&&v.length>0&&!/[\x00-\x1f\x7f-\x9f]/.test(v);
const styleSummary=r=>({style_id:r.style_id,name:r.name,style_sha256:r.style_sha256,createdAt:new Date(r.created*1000).toISOString()});
const styleLookup=(env,owner,id)=>env.DB.prepare("SELECT * FROM saved_visual_styles WHERE creator_id=? AND style_id=?").bind(owner,id).first();
const styleRPC=env=>{const rpc=env.WORKFLOW_DRIVE_PROVIDER;if(typeof rpc?.serverStorageIdentity!=='function'||typeof rpc?.serverStorageStyle!=='function')fail(503);return rpc};
const styleArgs=r=>({expectedIdentity:r.storage_identity,sha256:r.style_sha256,size:r.size,md5:r.md5,...(r.file_id?{fileId:r.file_id}:{})});
async function styleInvoke(rpc,owner,r,verb,args={}){
 const q=await rpc.serverStorageStyle({accountId:owner,styleId:r.style_id},verb,{...styleArgs(r),...args});
 if(!q||q.identity!==r.storage_identity||q.sha256!==r.style_sha256||q.size!==r.size||!storageId(q.fileId)||r.file_id&&q.fileId!==r.file_id||q.state!==(verb==='reserve'?'reserved':'ready'))fail(503);
 return q
}
async function readPrivateStyle(rpc,owner,r){
 const q=await styleInvoke(rpc,owner,r,'get'),bytes=q.bytes;
 if(!(bytes instanceof Uint8Array)||bytes.length!==r.size||await handoffDigest('SHA-256',bytes)!==r.style_sha256||await handoffDigest('MD5',bytes)!==r.md5)fail(503);
 let text,value;try{text=dec.decode(bytes);value=JSON.parse(text)}catch{fail(503)}
 if(!obj(value)||Object.keys(value).sort().join(',')!=='account_id,controls,name,schema,source,style_id'||value.schema!=='pidailey.saved_style.v1'||value.account_id!==owner||value.style_id!==r.style_id||value.name!==r.name||styleCanonical(value)+'\n'!==text)fail(503);
 const source=value.source;
 if(!obj(source)||Object.keys(source).sort().join(',')!=='creation_instance,head,reference_report_sha256,revision,run,style_manifest_sha256'||!native(source.run)||!hex(source.creation_instance,32)||!hex(source.head,40)||!Number.isSafeInteger(source.revision)||source.revision<1||!hex(source.reference_report_sha256,64)||!hex(source.style_manifest_sha256,64))fail(503);
 return projectSavedStyleControls(value.controls)
}
async function resolveQuality(env,b,owner,auth,f,h){
 const v=b.visual_quality;if(v===undefined)return null;
 if(!obj(v))fail(400);
 if(v.mode==='effort'&&Object.keys(v).sort().join(',')==='level,mode'&&['low','medium','high'].includes(v.level))return {mode:'effort',level:v.level};
 if(b.format==='clip'||v.mode!=='saved_style'||Object.keys(v).sort().join(',')!=='mode,style_id'||!hex(v.style_id,32)||/^0+$/.test(v.style_id))fail(400);
 const rpc=styleRPC(env),r=await styleLookup(env,owner.id,v.style_id);if(!r||r.status!=='ready'||!storageId(r.file_id))fail(409);
 if(!sameOwner(owner,(await principal(env,auth,true)).owner))fail(403);
 const controls=await readPrivateStyle(rpc,owner.id,r);
 if(!sameOwner(owner,(await principal(env,auth,true)).owner))fail(403);
 // Verify selected immutable content again against the current catalog.
 // Preserve the raw Python numeric lexemes for the canonical genesis digest.
 const ids=controls.presets,cat=normal(parseNative(await file(env,f,h,'codevideo/presets/index.json'))),records={};
 if(cat.schema!=='pidailey.catalog.v1')fail(409);
 for(const k of ['style','motion']){
  const id=ids[k],path='codevideo/'+(k==='style'?'styles':'motion')+'/learned/'+id+'.json';
  if(cat.presets?.[id]?.path!==path||cat.archived?.includes(id))fail(409);
  const text=await file(env,f,h,path),record=parseNative(text);
  if(record.schema!=='pidailey.'+k+'.v1'||!(await hash(text)).startsWith(id.slice(k.length+1)))fail(409);
  records[k]=record.controls
 }
 const st=records.style,mo=records.motion,raw={mode:'default',presets:ids,captionPreset:ids.style,palette:st.palette,caption:st.captionEstimate,beatSeconds:mo.beatSeconds,zoom:mo.zoom,pan:mo.pan,transitions:mo.transitions,composition:st.composition||{}};
 const checked=projectSavedStyleControls(normal(raw));
 if(styleCanonical(checked)!==styleCanonical(controls))fail(409);
 return {mode:'saved_style',style_id:r.style_id,style_sha256:r.style_sha256,controls:raw}
}
export function visualStyleEligible(s){return ['short','video'].includes(s?.format)&&s?.intake?.source_kind==='reference'&&s?.creative?.mode==='reference'&&!!s.creative.style_manifest&&s.steps?.['01-reference']?.state==='done'&&s.approvals?.topic==='approved'&&s.approvals?.storyline==='approved'}
async function verifiedAnalyzedControls(env,f,h,d){
 const s=d.state,ref=s.steps?.['01-reference'];
 if(!['short','video'].includes(s.format)||s.intake?.source_kind!=='reference'||s.creative?.mode!=='reference'||ref?.state!=='done'||s.approvals?.topic!=='approved'||s.approvals?.storyline!=='approved')fail(409);
 let projected;try{const {publication,final_review,...state}=s;projected=projectRunCreative({...state,...publicationProjection(s,{artifacts:d.artifacts,handoff_packages:d.handoffPackages}),artifacts:d.artifacts.map(({type,file,location,verified,duration,short_contract,format_contract})=>({type,file,location,verified,duration,...(short_contract!==undefined?{short_contract}:{}),...(format_contract!==undefined?{format_contract}:{})}))})}catch{fail(409)}
 const {style_manifest:m,...controls}=projected.creative;
 if(!m||m.reference_report_sha256!==ref.report_sha256)fail(409);
 // Read exact bytes at the pinned publication and current source. The style
 // manifest already proves both records' SHA-256 and report binding.
 const style=m.records.style,motion=m.records.motion;
 const [catalogText,styleText,motionText,currentStyle,currentMotion]=await Promise.all([file(env,f,m.revision,'codevideo/presets/index.json'),file(env,f,m.revision,style.path),file(env,f,m.revision,motion.path),file(env,f,h,style.path),file(env,f,h,motion.path)]);
 if(await hash(catalogText)!==m.catalog_sha256||await hash(styleText)!==style.sha256||await hash(motionText)!==motion.sha256||styleText!==currentStyle||motionText!==currentMotion)fail(409);
 const catalog=normal(parseNative(catalogText)),st=normal(parseNative(styleText)),mo=normal(parseNative(motionText));
 if(catalog.schema!=='pidailey.catalog.v1'||catalog.presets?.[style.id]?.path!==style.path||catalog.presets?.[motion.id]?.path!==motion.path||st.schema!=='pidailey.style.v1'||mo.schema!=='pidailey.motion.v1')fail(409);
 const expected=projectSavedStyleControls({mode:'default',presets:{style:style.id,motion:motion.id},captionPreset:style.id,palette:st.controls.palette,caption:st.controls.captionEstimate,beatSeconds:mo.controls.beatSeconds,zoom:mo.controls.zoom,pan:mo.controls.pan,transitions:mo.controls.transitions,composition:st.controls.composition||{}});
 const selected=projectSavedStyleControls({...controls,mode:'default'});
 if(styleCanonical(expected)!==styleCanonical(selected))fail(409);
 return {controls:selected,reference_report_sha256:m.reference_report_sha256,style_manifest_sha256:m.digest};
}
export async function visualQualityRequest(env,method,b,auth,fetcher=fetch){
 try{
  if(!['GET','POST'].includes(method)||typeof auth?.actor!=='function'||!env.DB||!env.WORKFLOW_DB)fail(403);
  const actor=await principal(env,auth,true),owner=actor.owner;if(!owner)fail(403);
  const rpc=styleRPC(env);
  const fresh=async()=>{if(!sameOwner(owner,(await principal(env,auth,true)).owner))fail(403)};
  if(method==='GET'){
   const rows=(await env.DB.prepare("SELECT style_id,name,style_sha256,created FROM saved_visual_styles WHERE creator_id=? AND status='ready' ORDER BY created DESC,style_id LIMIT 100").bind(owner.id).all()).results;
   await fresh();return response({available:true,styles:rows.map(styleSummary)})
  }
  if(!obj(b)||Object.keys(b).sort().join(',')!=='action,confirmed,creation_instance,expected_head,expected_revision,name,run'||b.action!=='save-style'||b.confirmed!==true||!styleName(b.name)||!native(b.run)||!hex(b.expected_head,40)||!hex(b.creation_instance,32)||!Number.isSafeInteger(b.expected_revision)||b.expected_revision<1)fail(400);
  const h=(await head(env,fetcher)).oid;if(h!==b.expected_head)fail(409);
  const d=await details(env,fetcher,h,'video',b.run);
  if(!d||d.state.revision!==b.expected_revision||d.state.creation_instance!==b.creation_instance)fail(409);
  const proof=await receipt(env,'video',b.run,d.state,fetcher,d.text);if(!proof||proof.creator_id!==owner.id)fail(403);
  const {controls,reference_report_sha256,style_manifest_sha256}=await verifiedAnalyzedControls(env,fetcher,h,d);
  const source={run:b.run,creation_instance:b.creation_instance,head:h,revision:b.expected_revision,reference_report_sha256,style_manifest_sha256};
  const style_id=(await hash(canonical({owner:owner.id,name:b.name,source}))).slice(0,32);
  const bytes=enc.encode(styleCanonical({schema:'pidailey.saved_style.v1',account_id:owner.id,style_id,name:b.name,controls,source})+'\n');
  if(bytes.length>65536)fail(400);
  const style_sha256=await handoffDigest('SHA-256',bytes),md5=await handoffDigest('MD5',bytes);
  const stillCurrent=async()=>{await fresh();if((await head(env,fetcher)).oid!==h)fail(409)};
  await stillCurrent();
  let row=await styleLookup(env,owner.id,style_id);
  if(!row){
   const identity=await rpc.serverStorageIdentity();
   if(identity?.ready!==true||!hex(identity.identity,64)||!Number.isSafeInteger(identity.availableBytes)||identity.availableBytes<bytes.length)fail(503);
   await stillCurrent();
   await env.DB.prepare("INSERT OR IGNORE INTO saved_visual_styles(creator_id,style_id,name,style_sha256,md5,size,storage_identity,status,created,updated) SELECT ?,?,?,?,?,?,?,'pending',?,? WHERE (SELECT COUNT(*) FROM saved_visual_styles WHERE creator_id=?)<100").bind(owner.id,style_id,b.name,style_sha256,md5,bytes.length,identity.identity,now(),now(),owner.id).run();
   row=await styleLookup(env,owner.id,style_id);
  }
  if(!row||row.style_sha256!==style_sha256||row.md5!==md5||row.size!==bytes.length||row.name!==b.name)fail(409);
  if(row.status==='ready'){await stillCurrent();return response(styleSummary(row))}
  const lease=instance(),at=now(),locked=await env.DB.prepare("UPDATE saved_visual_styles SET lease_token=?,lease_until=?,updated=? WHERE creator_id=? AND style_id=? AND lease_until<=? AND status<>'ready' RETURNING style_id").bind(lease,at+90,at,owner.id,style_id,at).first();
  if(!locked)return response({pending:true,retry_after_seconds:1},202);
  const current=async()=>{await stillCurrent();const r=await styleLookup(env,owner.id,style_id);if(!r||r.lease_token!==lease||r.lease_until<=now()||r.style_sha256!==style_sha256||r.storage_identity!==row.storage_identity)fail(409);return r};
  const pending=()=>response({pending:true,retry_after_seconds:1},202);
  try{
   row=await current();
   if(row.status==='pending'){
    const q=await styleInvoke(rpc,owner.id,row,'reserve');
    await current();const x=await env.DB.prepare("UPDATE saved_visual_styles SET file_id=?,status='reserved',updated=? WHERE creator_id=? AND style_id=? AND lease_token=? AND lease_until>? AND status='pending' AND file_id IS NULL RETURNING style_id").bind(q.fileId,now(),owner.id,style_id,lease,now()).first();if(!x)fail(409);return pending()
   }
   if(row.status==='reserved'){
    // Treat the external write as potentially committed once attempted.
    // A lost acknowledgement is recovered by exact-ID readback, never a second PUT.
    const x=await env.DB.prepare("UPDATE saved_visual_styles SET status='writing',updated=? WHERE creator_id=? AND style_id=? AND lease_token=? AND lease_until>? AND status='reserved' RETURNING style_id").bind(now(),owner.id,style_id,lease,now()).first();if(!x)fail(409);
    await current();await styleInvoke(rpc,owner.id,row,'put',{bytes});await current();return pending()
   }
   if(row.status==='writing'){
    const saved=await readPrivateStyle(rpc,owner.id,row);if(styleCanonical(saved)!==styleCanonical(controls))fail(503);
    await current();const done=await env.DB.prepare("UPDATE saved_visual_styles SET status='ready',updated=? WHERE creator_id=? AND style_id=? AND lease_token=? AND lease_until>? AND status='writing' RETURNING style_id,name,style_sha256,created").bind(now(),owner.id,style_id,lease,now()).first();if(!done)fail(409);return response(styleSummary(done))
   }
   fail(503)
  }finally{await env.DB.prepare("UPDATE saved_visual_styles SET lease_token=NULL,lease_until=0 WHERE creator_id=? AND style_id=? AND lease_token=?").bind(owner.id,style_id,lease).run()}
 }catch(e){const status=e instanceof Reject?e.status:503;return response({error:status===400?'Invalid visual quality request.':status===403?'Verified creator access required.':status===409?'Exact reviewed reference analysis or saved style changed; refresh before retrying.':'Private style storage unavailable or outcome unconfirmed; refresh before retrying.'},status)}
}

// Manual transport is separate from run mutation. The creator session, exact
// current run and assignment, and active private central namespace authorize
// only immutable package bytes; no Git changes, link sharing or dispatch.
const handoffMax=1048576;
const storageId=v=>typeof v==='string'&&/^[-_A-Za-z0-9]{1,180}$/.test(v);
// Cloudflare Workers supports native MD5 for Drive compatibility metadata.
// SHA-256 remains the integrity authority; MD5 prevents invalid reservations
// and is independently verified by the private provider on every operation.
const handoffDigest=async (algorithm,bytes)=>Array.from(new Uint8Array(await crypto.subtle.digest(algorithm,bytes)),v=>v.toString(16).padStart(2,'0')).join('');
function encodePackage(bytes){let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(text)}
async function packageBytes(b){
 const raw=b.bytes_base64,alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
 if(typeof raw!=='string'||raw.length!==4*Math.ceil(b.size/3)||!/^[+A-Za-z0-9/]+={0,2}$/.test(raw))fail(400);
 const padding=(3-b.size%3)%3,observed=raw.endsWith('==')?2:raw.endsWith('=')?1:0;
 // Enforce canonical last-chunk pad bits without re-encoding the full file.
 if(observed!==padding||padding&&(alphabet.indexOf(raw[raw.length-1-padding])&(padding===2?15:3)))fail(400);
 let bytes;try{const decoded=atob(raw);bytes=new Uint8Array(decoded.length);for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i)}catch{fail(400)}
 if(!await validPackage(bytes,b))fail(400);
 return bytes
}
async function validPackage(bytes,b){
 if(!(bytes instanceof Uint8Array)||bytes.length!==b.size||bytes.length<4||bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4)return false;
 const [sha,md5]=await Promise.all([handoffDigest('SHA-256',bytes),handoffDigest('MD5',bytes)]);
 return sha===b.sha256&&md5===b.md5
}
function checkedHandoff(b){
 const fields=['action','agent','creation_instance','expected_head','expected_revision','md5','pipeline','run','sha256','size','step',b?.action==='handoff-put'?'bytes_base64':'consumer_step',...(b?.receipt_version===2?['receipt_version']:[])].sort().join(',');
 if(!obj(b)||!['handoff-put','handoff-get'].includes(b.action)||Object.keys(b).sort().join(',')!==fields||b.pipeline!=='video'||!native(b.run)||!hex(b.creation_instance,32)||!hex(b.expected_head,40)||!Number.isSafeInteger(b.expected_revision)||b.expected_revision<1||typeof b.step!=='string'||!/^\d{2}-[a-z][a-z0-9-]{0,40}$/.test(b.step)||!['ChatGPT','Gemini','Claude','Muse','Muse/Subhajit'].includes(b.agent)||b.action==='handoff-get'&&(typeof b.consumer_step!=='string'||!/^\d{2}-[a-z][a-z0-9-]{0,40}$/.test(b.consumer_step))||!hex(b.sha256,64)||!hex(b.md5,32)||!Number.isSafeInteger(b.size)||b.size<4||b.size>handoffMax)fail(400);
 return b
}
async function handoffStorage(env,b,row){
 const s=await env.DB.prepare("SELECT folder_id,storage_identity,layout_json FROM server_run_drive WHERE pipeline=? AND run=? AND creation_instance=? AND creator_id=? AND source_head=? AND status='active'").bind(b.pipeline,b.run,b.creation_instance,row.creator_id,row.creation_commit).first();
 if(!storageId(s?.folder_id)||!hex(s.storage_identity,64)||typeof s.layout_json!=='string'||s.layout_json.length>2048)fail(503);
 let layout;try{layout=JSON.parse(s.layout_json)}catch{fail(503)}
 if(!obj(layout)||Object.keys(layout).sort().join(',')!=='captions,manifest,packages,temporary,thumbnails,videos'||Object.values(layout).some(v=>!storageId(v)||v===s.folder_id)||new Set(Object.values(layout)).size!==6)fail(503);
 return {expectedIdentity:s.storage_identity,folderId:s.folder_id,containerId:layout.packages}
}
export async function runHandoff(env,body,auth,fetcher=fetch){
 try{
  if(typeof auth?.actor!=='function'||!env.DB||!env.WORKFLOW_DB||typeof env.WORKFLOW_DRIVE_PROVIDER?.serverStorageHandoff!=='function')fail(503);
  const actor=await principal(env,auth,true);if(!actor.owner)fail(403);
  const b=checkedHandoff(body),bytes=b.action==='handoff-put'?await packageBytes(b):null;
  if((await head(env,fetcher)).oid!==b.expected_head)fail(409);
  const d=await details(env,fetcher,b.expected_head,b.pipeline,b.run);
  if(!d||d.state.revision!==b.expected_revision||d.state.creation_instance!==b.creation_instance)fail(409);
  const proof=await receipt(env,b.pipeline,b.run,d.state,fetcher,d.text);
  if(!proof||proof.creator_id!==actor.owner.id)fail(403);
  const st=Object.hasOwn(d.state.steps,b.step)?d.state.steps[b.step]:null,a=manualAssignment(d.state,b.step);
  if(!st||!['claimed','done'].includes(st.state)||!a||displayAgent(st.agent)!==displayAgent(a.agent)||typeof st.claimed_at!=='string'||st.claimed_at.length>100||!Number.isFinite(Date.parse(st.claimed_at)))fail(403);
  if(b.action==='handoff-put'&&displayAgent(b.agent)!==displayAgent(a.agent))fail(403);
  if(b.action==='handoff-get'){
   const consumer=Object.hasOwn(d.state.steps,b.consumer_step)?d.state.steps[b.consumer_step]:null,assignment=manualAssignment(d.state,b.consumer_step);
   if(!consumer||!assignment||displayAgent(b.agent)!==displayAgent(assignment.agent))fail(403);
   if(b.consumer_step!==b.step){
    const graph=workflowGraph(d.state.format,d.state.version,d.state.route),ids=graph.map(v=>v.id),draft=d.state.version===9?null:d.state.version===8&&d.state.route==='topic'?'02-storyboard':'01-reference';
    const deps=new Set(graph.find(x=>x.id===b.consumer_step)?.deps||[]);
    if(draft&&b.consumer_step.endsWith('-voiceover')){deps.clear();deps.add(draft)}
    else if(draft&&!b.consumer_step.endsWith('-upload')&&ids.indexOf(b.consumer_step)>ids.indexOf(draft))deps.add(draft);
    if(st.state!=='done'||!deps.has(b.step)||!['pending','claimed','blocked','done'].includes(consumer.state)||consumer.state!=='pending'&&displayAgent(consumer.agent)!==displayAgent(assignment.agent))fail(403);
    const packages=d.handoffPackages;
    if(!Array.isArray(packages)||packages.length>128)fail(409);
    const matching=packages.filter(v=>v?.pipeline===b.pipeline&&v.run===b.run&&v.creation_instance===b.creation_instance&&v.step===b.step&&v.sha256===b.sha256&&v.size===b.size&&v.md5===b.md5);
    if(matching.length!==1)fail(409);
    const registered=matching[0];if(!(registered.receipt_version===2?registered.claimed_at===st.claimed_at:!Object.hasOwn(registered,'receipt_version')&&!Object.hasOwn(registered,'claimed_at')))fail(409)
   }
  }
  const storage=await handoffStorage(env,b,proof);
  const scope={pipeline:b.pipeline,run:b.run,creation_instance:b.creation_instance};
  const meta={...scope,step:b.step,sha256:b.sha256,size:b.size,md5:b.md5,...(b.receipt_version===2?{receipt_version:2,claimed_at:st.claimed_at}:{})};
  const key=[b.pipeline,b.run,b.creation_instance,b.step,b.sha256,a.agent,st.claimed_at],params={sha256:b.sha256,size:b.size,md5:b.md5,...storage};
  const lookup=()=>env.DB.prepare('SELECT * FROM manual_run_handoff WHERE pipeline=? AND run=? AND creation_instance=? AND step=? AND sha256=? AND agent=? AND claimed_at=?').bind(...key).first();
  const matches=r=>r&&r.creator_id===proof.creator_id&&r.agent===a.agent&&r.claimed_at===st.claimed_at&&r.storage_identity===storage.expectedIdentity&&r.sha256===b.sha256&&r.md5===b.md5&&r.size===b.size&&storageId(r.file_id);
  const fresh=async()=>{
   if(!sameOwner(actor.owner,(await principal(env,auth,true)).owner)||(await head(env,fetcher)).oid!==b.expected_head)fail(409);
   const o=await env.WORKFLOW_DB.prepare("SELECT creator_id,creation_commit FROM run_ownership WHERE pipeline=? AND run=? AND creation_instance=? AND status='verified' AND NOT EXISTS(SELECT 1 FROM run_ownership_deletions t WHERE t.pipeline=run_ownership.pipeline AND t.run=run_ownership.run AND t.creation_instance=run_ownership.creation_instance)").bind(b.pipeline,b.run,b.creation_instance).first();
   if(o?.creator_id!==proof.creator_id||o.creation_commit!==proof.creation_commit||JSON.stringify(await handoffStorage(env,b,proof))!==JSON.stringify(storage))fail(409)
  };
  const invoke=async(verb,args)=>{const r=await env.WORKFLOW_DRIVE_PROVIDER.serverStorageHandoff(scope,verb,args);if(!r||r.identity!==storage.expectedIdentity||!storageId(r.fileId)||r.sha256!==b.sha256||r.size!==b.size||args.fileId&&r.fileId!==args.fileId)fail(503);return r};
  let rec=await lookup();
  if(b.action==='handoff-get'){
   if(!matches(rec)||rec.status!=='ready')fail(409);
   await fresh();const q=await invoke('get',{...params,fileId:rec.file_id});if(q.state!=='ready'||!await validPackage(q.bytes,b))fail(503);
   await fresh();const latest=await lookup();if(!matches(latest)||latest.status!=='ready'||latest.file_id!==rec.file_id)fail(409);
   return response({receipt:meta,bytes_base64:encodePackage(q.bytes)})
  }
  if(!rec){
   await fresh();const q=await invoke('reserve',params);if(q.state!=='reserved')fail(503);
   await fresh();await env.DB.prepare("INSERT OR IGNORE INTO manual_run_handoff(pipeline,run,creation_instance,step,sha256,agent,claimed_at,md5,size,creator_id,storage_identity,file_id,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(...key,b.md5,b.size,proof.creator_id,storage.expectedIdentity,q.fileId,now(),now()).run();rec=await lookup()
   // Reserve and upload use separate bounded provider invocations. The only
   // pending response follows a durable exact-ID journal, not remote bytes.
   if(!matches(rec))fail(409);await fresh();
   return response({pending:true},202)
  }
  if(!matches(rec))fail(409);
  if(rec.status==='ready'){
   await fresh();const q=await invoke('get',{...params,fileId:rec.file_id});if(q.state!=='ready'||!await validPackage(q.bytes,b))fail(503);
   await fresh();return response({receipt:meta})
  }
  const lease=instance(),t=now();
  const lock=await env.DB.prepare("UPDATE manual_run_handoff SET lease_token=?,lease_until=?,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND step=? AND sha256=? AND agent=? AND claimed_at=? AND status='reserved' AND file_id=? AND lease_until<=? RETURNING file_id").bind(lease,t+180,t,...key,rec.file_id,t).first();
  if(lock?.file_id!==rec.file_id)fail(409);
  let uncertain=false;
  try{
   await fresh();uncertain=true;
   const q=await invoke('put',{...params,fileId:rec.file_id,bytes});if(q.state!=='ready')fail(503);
   // Provider verifies immutable uploaded bytes/metadata and private ACL before
   // returning ready. The separate GET performs full independent byte readback.
   await fresh();const end=await env.DB.prepare("UPDATE manual_run_handoff SET status='ready',updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND step=? AND sha256=? AND agent=? AND claimed_at=? AND status='reserved' AND file_id=? AND lease_token=? AND lease_until>? RETURNING file_id").bind(now(),...key,rec.file_id,lease,now()).first();
   if(end?.file_id!==rec.file_id)fail(409);uncertain=false;
   return response({receipt:meta})
  }finally{await env.DB.prepare("UPDATE manual_run_handoff SET lease_token=NULL,lease_until=?,updated=? WHERE pipeline=? AND run=? AND creation_instance=? AND step=? AND sha256=? AND agent=? AND claimed_at=? AND lease_token=?").bind(uncertain?now()+180:0,now(),...key,lease).run()}
 }catch(e){const s=e instanceof Reject?e.status:[400,403,409,503].includes(e?.status)?e.status:503;return response({error:s===409?'Current handoff unavailable or changed; refresh.':s===403?'Verified creator and assigned stage required.':s===400?'Invalid handoff package.':'Private handoff unavailable or outcome unconfirmed; refresh before retry.'},s)}
}

// Validate recorded final-review linkage and exact public report files at the
// pinned source, including the reviewed prior claim. This is a metadata proof,
// not actual private package/file readback or a fresh independent audiovisual
// review. Budget exhaustion/ambiguous source never becomes verified status.
async function uploadReviewMetadataVerified(env,f,h,d,budget){
 const s=d.state,q=s.final_review,projection=publicationProjection(s,{artifacts:d.artifacts,handoff_packages:d.handoffPackages});
 if(projection.final_review!=='verified'||budget.remaining<2)return false;
 try{
  const steps=workflowGraph(s.format,s.version,s.route),upload=steps.at(-1).id,render=steps.at(-2).id,qaKey=s.version===7?'short_review':'format_review',approval=s.approval_log.findLast(e=>e?.gate==='final');
  if(!/^(?:yes[ ,]+)?(?:please[ ,]+)?approve upload review[.!]?$/i.test(approval?.quote?.trim()||'')||!Number.isSafeInteger(approval?.revision)||approval.revision<1||approval.revision>q.reviewed_revision||q.reviewed_head===h)return false;
  budget.remaining--;
  const prior=await details(env,f,q.reviewed_head,'video',s.run),old=prior?.state;
  if(!old||old.revision!==q.reviewed_revision||old.creation_instance!==s.creation_instance||old.steps?.[upload]?.state!=='claimed'||old.steps[upload].claimed_at!==q.claim_epoch||old.steps[upload].agent!==q.reviewer||old.approvals?.final!=='approved'||styleCanonical(old.publication)!==styleCanonical(s.publication)||styleCanonical(old.approval_log?.findLast(e=>e?.gate==='final'))!==styleCanonical(approval)||styleCanonical(old[qaKey]?.qa)!==styleCanonical(s[qaKey]?.qa)||styleCanonical(old.manual_assignments?.[upload])!==styleCanonical(s.manual_assignments?.[upload])||styleCanonical(prior.artifacts)!==styleCanonical(d.artifacts)||styleCanonical(prior.handoffPackages)!==styleCanonical(d.handoffPackages))return false;
  const reportRows=steps.map(({id})=>({name:id+'.md',digest:s.steps[id].report_sha256,sameBefore:id!==upload}));
  reportRows.push({name:render.slice(0,2)+'-quality-check.md',digest:s[qaKey].qa.report_sha256,sameBefore:true});
  const entry=(tree,name)=>tree.entries.filter(e=>e.name===name&&e.mode===33188&&e.type==='blob'&&hex(e.object?.oid,40));
  const vars={},selection=[];
  for(const [i,row] of reportRows.entries()){
   if(!hex(row.digest,64))return false;
   const current=entry(d.tree,row.name),before=row.sameBefore?entry(prior.tree,row.name):[];
   if(current.length!==1||row.sameBefore&&(before.length!==1||before[0].object.oid!==current[0].object.oid))return false;
   if(row.sameBefore&&row.name!==render.slice(0,2)+'-quality-check.md'&&old.steps?.[row.name.slice(0,-3)]?.report_sha256!==row.digest)return false;
   row.oid=current[0].object.oid;const k='r'+i;vars[k]=h+':'+d.base+'/'+row.name;selection.push(k+':object(expression:$'+k+'){'+B+'}');
  }
  budget.remaining--;
  const reports=await read(env,f,'UploadReviewReports',selection.join(' '),vars);
  for(const [i,row] of reportRows.entries()){
   const b=reports['r'+i];if(b?.oid!==row.oid)return false;
   const text=await verifiedBlob(b);if(await hash(text)!==row.digest)return false;
   if(row.name===upload+'.md'){
    const required={'Verdict':'VERIFIED','Metadata review':'VERIFIED','Source review':'VERIFIED','Final video SHA256':q.media_sha256,'Upload metadata SHA256':q.metadata_sha256};
    for(const [label,value] of Object.entries(required)){const actual=[...text.matchAll(new RegExp('^'+label+': (.*)$','gm'))].map(m=>m[1]);if(actual.length!==1||actual[0]!==value)return false}
    if(/https?:\/\/|\S+@\S+|auth\.subhajitkey|bearer\s/i.test(text))return false;
   }
  }
  return true;
 }catch{return false}
}

// Private read-only Upload source. The caller projects this internal result;
// do not export raw state, registry, creator IDs or storage metadata to clients.
// Fetch only the verified creator's native ownership receipts (not every
// shared run), pin the exact Git head, and independently fence auth and the
// ownership set after all immutable reads. Missing/old generations are never
// inferred from the run name or redirected to another owner.
export async function readUploadCandidateSnapshot(env,auth,fetcher=fetch){
 if(typeof auth?.actor!=='function'||!env.DB||!env.WORKFLOW_DB)fail(503);
 const a=await principal(env,auth,true);if(!a.owner)fail(403);
 const owned=async()=>{
  const q=await env.WORKFLOW_DB.prepare("SELECT "+ownershipFields+" FROM run_ownership o WHERE o.pipeline='video' AND o.creator_id=? AND o.status='verified' AND "+noDeletion+" ORDER BY o.run,o.creation_instance LIMIT 101").bind(a.owner.id).all();
  const values=q?.results;if(!Array.isArray(values)||values.length>100||values.some(r=>!native(r.run)||!hex(r.creation_instance,32)||!hex(r.creation_commit,40)||!hex(r.state_sha256,64)))fail(503);return values;
 };
 const rows=await owned(),h=(await head(env,fetcher)).oid;
 const names=[...new Set(rows.map(r=>r.run))],targets=names.map(r=>({h,p:'video',r})),budget={remaining:30};
 const decoded=await batchedDetails(env,fetcher,targets,budget),existing=targets.map((t,i)=>({t,d:decoded[i]})).filter(({d})=>d&&rows.some(row=>row.run===d.state.run&&row.creation_instance===d.state.creation_instance));
 const proofs=await batchedReceipts(env,fetcher,existing.map(v=>v.t),existing.map(v=>v.d),budget);
 const out=[];
 for(const [i,{d}] of existing.entries()){
  const proof=proofs[i];if(!proof||proof.creator_id!==a.owner.id)fail(409);
  const review_metadata_verified=await uploadReviewMetadataVerified(env,fetcher,h,d,budget);
  out.push({source_head:h,state:d.state,artifacts:d.artifacts,handoff_packages:d.handoffPackages,review_metadata_verified});
 }
 if((await head(env,fetcher)).oid!==h||JSON.stringify(await owned())!==JSON.stringify(rows))fail(409);
 const fresh=await principal(env,auth,true);if(!sameOwner(a.owner,fresh.owner))fail(403);
 return out;
}

// Selected creator-only final review metadata read. Do not impersonate the
// assigned reviewer with a browser-supplied agent, receipt or file locator;
// derive the exact immutable package solely from the canonical reviewed run.
// The returned private bytes/recheck closure stay in this Worker process and
// must be decoded into the narrow permitted metadata projection by the caller.
export async function readUploadMetadataPackage(env,b,auth,fetcher=fetch){
 if(typeof auth?.actor!=='function'||!env.DB||!env.WORKFLOW_DB||typeof env.WORKFLOW_DRIVE_PROVIDER?.serverStorageHandoff!=='function')fail(503);
 if(!obj(b)||Object.keys(b).sort().join(',')!=='creation_instance,expected_head,expected_revision,run'||!native(b.run)||!hex(b.creation_instance,32)||!hex(b.expected_head,40)||!Number.isSafeInteger(b.expected_revision)||b.expected_revision<1)fail(400);
 const a=await principal(env,auth,true);if(!a.owner)fail(403);
 if((await head(env,fetcher)).oid!==b.expected_head)fail(409);
 const d=await details(env,fetcher,b.expected_head,'video',b.run);
 if(!d||d.state.revision!==b.expected_revision||d.state.creation_instance!==b.creation_instance)fail(409);
 const proof=await receipt(env,'video',b.run,d.state,fetcher,d.text);if(!proof||proof.creator_id!==a.owner.id)fail(403);
 if(!await uploadReviewMetadataVerified(env,fetcher,b.expected_head,d,{remaining:4}))fail(409);
 const final=workflowGraph(d.state.format,d.state.version,d.state.route).at(-1).id,q=d.state.final_review,st=d.state.steps[final],assigned=manualAssignment(d.state,final);
 if(st.state!=='done'||!assigned||displayAgent(assigned.agent)!==displayAgent(q.reviewer)||st.claimed_at!==q.claim_epoch)fail(409);
 const rows=d.handoffPackages.filter(r=>r?.receipt_version===2&&r.pipeline==='video'&&r.run===b.run&&r.creation_instance===b.creation_instance&&r.step===final&&r.claimed_at===q.claim_epoch&&r.sha256===q.metadata_package_sha256&&Object.keys(r.files||{}).join(',')==='upload-metadata.json'&&r.files['upload-metadata.json']===q.metadata_sha256);
 if(rows.length!==1)fail(409);const packageRow=rows[0];
 const scope={pipeline:'video',run:b.run,creation_instance:b.creation_instance},storage=await handoffStorage(env,scope,proof);
 const lookup=()=>env.DB.prepare("SELECT * FROM manual_run_handoff WHERE pipeline=? AND run=? AND creation_instance=? AND step=? AND sha256=? AND agent=? AND claimed_at=?").bind('video',b.run,b.creation_instance,final,packageRow.sha256,assigned.agent,q.claim_epoch).first();
 const matches=r=>r?.status==='ready'&&r.creator_id===proof.creator_id&&r.agent===assigned.agent&&r.claimed_at===q.claim_epoch&&r.sha256===packageRow.sha256&&r.md5===packageRow.md5&&r.size===packageRow.size&&r.storage_identity===storage.expectedIdentity&&storageId(r.file_id);
 const row=await lookup();if(!matches(row))fail(409);
 const recheck=async()=>{
  if((await head(env,fetcher)).oid!==b.expected_head)fail(409);
  const current=await env.WORKFLOW_DB.prepare("SELECT creator_id,creation_commit FROM run_ownership WHERE pipeline='video' AND run=? AND creation_instance=? AND status='verified' AND NOT EXISTS(SELECT 1 FROM run_ownership_deletions t WHERE t.pipeline=run_ownership.pipeline AND t.run=run_ownership.run AND t.creation_instance=run_ownership.creation_instance)").bind(b.run,b.creation_instance).first();
  const latest=await lookup();if(current?.creator_id!==proof.creator_id||current.creation_commit!==proof.creation_commit||styleCanonical(await handoffStorage(env,scope,proof))!==styleCanonical(storage)||!matches(latest)||latest.file_id!==row.file_id)fail(409);
  if(!sameOwner(a.owner,(await principal(env,auth,true)).owner))fail(403);
 };
 await recheck();
 const params={...storage,fileId:row.file_id,sha256:packageRow.sha256,md5:packageRow.md5,size:packageRow.size};
 const result=await env.WORKFLOW_DRIVE_PROVIDER.serverStorageHandoff(scope,'get',params);
 if(result?.identity!==storage.expectedIdentity||result.fileId!==row.file_id||result.state!=='ready'||result.sha256!==params.sha256||result.size!==params.size||!await validPackage(result.bytes,params))fail(503);
 await recheck();return {bytes:result.bytes,metadata_sha256:q.metadata_sha256,recheck};
}

// All three native producer contracts record the measured encoded MP4
// duration, independently of narration, draft/source estimates or a user
// supplied duration. Convert that measured scalar to nearest millisecond.
// Long permits up to 1500 s; e.g. the staging provider independently caps
// its own transport at 600 s, not the manual or YouTube source path.
export function verifiedVideoDurationMs(version,artifact){
 const limits=[7,8,9].includes(version)?{7:[30,45],8:[.001,1500],9:[30,50]}[version]:null;
 const c=version===7?artifact?.short_contract:artifact?.format_contract;
 const d=c?.actual_video_duration_seconds;
 if(!limits||artifact?.type!=='final_video'||artifact.verified!==true||artifact.accessible!==true||!hex(artifact.sha256,64)||/^0+$/.test(artifact.sha256)||c?.video_sha256!==artifact.sha256||c.technical_timing_status!=='measured'||typeof d!=='number'||!Number.isFinite(d)||d<limits[0]||d>limits[1])return null;
 const ms=Math.round(d*1000);
 return Number.isSafeInteger(ms)&&ms>=1&&ms<=1500000?ms:null;
}

// Selected creator-only final media resolver. Caller sends only the current
// candidate scope; canonical artifact.file is a basename, never the registry's
// arbitrary location or an identifier supplied by a browser. Internal return
// includes a fresh authority fence and private storage route, not URLs.
export async function resolveUploadDriveMedia(env,b,auth,fetcher=fetch){
 if(!env.DB||!env.WORKFLOW_DB||typeof auth?.identity!=='function')fail(503);
 if(!obj(b)||Object.keys(b).sort().join(',')!=='creation_instance,expected_head,expected_revision,run'||!native(b.run)||!hex(b.creation_instance,32)||/^0+$/.test(b.creation_instance)||!hex(b.expected_head,40)||/^0+$/.test(b.expected_head)||!Number.isSafeInteger(b.expected_revision)||b.expected_revision<1)fail(400);
 const session=auth.session;
 if(!obj(session)||Object.keys(session).sort().join(',')!=='id,revision,sessionHash'||typeof session.id!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(session.id)||!hex(session.sessionHash,64)||/^0+$/.test(session.sessionHash)||!Number.isSafeInteger(session.revision)||session.revision<1)fail(403);
 const creator=async()=>{
  const a=await auth.identity();
  if(!a||a.id!==session.id||a.revision!==session.revision||a.status!=='approved'||a.access!=='full'||typeof a.email!=='string'||a.email!==a.email.trim().toLowerCase()||a.email.length>254||! /^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(a.email)||!hex(a.owner_ref,64)||!a.drive_profile||!a.key_created)fail(403);
  const p=await principal(env,{actor:async()=>({profile:a.drive_profile,access:a.access})},true);
  if(!p.owner||p.owner.id!==a.owner_ref||p.owner.profile!==a.drive_profile||p.owner.generation!==a.key_created)fail(403);
  // Independent exact recipient binding; no caller's address is accepted.
  const row=await env.DB.prepare('SELECT email FROM drive_access_keys WHERE profile=? AND created=?').bind(a.drive_profile,a.key_created).first();
  if(row?.email!==a.email)fail(403);
  return {owner:p.owner,email:a.email,id:a.id,revision:a.revision};
 };
 const a=await creator();
 if((await head(env,fetcher)).oid!==b.expected_head)fail(409);
 const d=await details(env,fetcher,b.expected_head,'video',b.run);
 if(!d||d.state.revision!==b.expected_revision||d.state.creation_instance!==b.creation_instance)fail(409);
 const proof=await receipt(env,'video',b.run,d.state,fetcher,d.text);if(!proof||proof.creator_id!==a.owner.id)fail(403);
 if(!await uploadReviewMetadataVerified(env,fetcher,b.expected_head,d,{remaining:4}))fail(409);
 const q=d.state.final_review,stage=workflowGraph(d.state.format,d.state.version,d.state.route).at(-1).id;
 const media=d.artifacts.filter(x=>x?.type==='final_video');
 if(d.state.publication?.mode!=='review'||d.state.steps?.[stage]?.state!=='done'||media.length!==1)fail(409);
 const v=media[0],contract=d.state.version===7?v.short_contract:v.format_contract;
 if(v.verified!==true||v.accessible!==true||typeof v.file!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,115}\.mp4$/i.test(v.file)||v.file.includes('..')||!hex(v.sha256,64)||/^0+$/.test(v.sha256)||q.media_sha256!==v.sha256||contract?.video_sha256!==v.sha256||!Number.isSafeInteger(v.size)||v.size<1||v.size>15_000_000_000||q.media_size!==v.size)fail(409);
 const scope={pipeline:'video',run:b.run,creation_instance:b.creation_instance};
 const storage=async()=>{
  const s=await env.DB.prepare("SELECT folder_id,storage_identity,layout_json FROM server_run_drive WHERE pipeline=? AND run=? AND creation_instance=? AND creator_id=? AND source_head=? AND status='active' AND lease_token IS NULL AND lease_until<=?").bind(scope.pipeline,scope.run,scope.creation_instance,proof.creator_id,proof.creation_commit,now()).first();
  if(!storageId(s?.folder_id)||!hex(s.storage_identity,64)||/^0+$/.test(s.storage_identity)||typeof s.layout_json!=='string'||s.layout_json.length>2048)fail(503);
  let layout;try{layout=JSON.parse(s.layout_json)}catch{fail(503)}
  if(!obj(layout)||Object.keys(layout).sort().join(',')!=='captions,manifest,packages,temporary,thumbnails,videos'||Object.values(layout).some(id=>!storageId(id)||id===s.folder_id)||new Set(Object.values(layout)).size!==6)fail(503);
  return {expectedIdentity:s.storage_identity,folderId:s.folder_id,containerId:layout.videos};
 };
 const route=await storage();
 const recheck=async()=>{
  const current=await env.WORKFLOW_DB.prepare("SELECT creator_id,creation_commit,state_sha256,drive_profile FROM run_ownership WHERE pipeline='video' AND run=? AND creation_instance=? AND status='verified' AND NOT EXISTS(SELECT 1 FROM run_ownership_deletions t WHERE t.pipeline=run_ownership.pipeline AND t.run=run_ownership.run AND t.creation_instance=run_ownership.creation_instance)").bind(b.run,b.creation_instance).first();
  if(current?.creator_id!==proof.creator_id||current.creation_commit!==proof.creation_commit||current.state_sha256!==proof.state_sha256||current.drive_profile!==proof.drive_profile||styleCanonical(await storage())!==styleCanonical(route))fail(409);
  const fresh=await creator();if(!sameOwner(a.owner,fresh.owner)||fresh.id!==a.id||fresh.revision!==a.revision||fresh.email!==a.email)fail(403);
  if((await head(env,fetcher)).oid!==b.expected_head)fail(409);
 };
 await recheck();
 const nativeMediaScope={pipeline:'video',run:b.run,creation_instance:b.creation_instance,creator_id:proof.creator_id,source_head:b.expected_head,source_revision:b.expected_revision,final_review_sha256:await hash(styleCanonical(q)),approval_scope_sha256:q.approval_scope_sha256,storage_identity:route.expectedIdentity,folder_id:route.folderId,container_id:route.containerId,artifact_sha256:v.sha256,artifact_size:v.size,artifact_filename:v.file};
 return {scope,params:{...route,filename:v.file,sha256:v.sha256,size:v.size,email:a.email},authorization:{id:a.id,revision:a.revision,sessionHash:session.sessionHash,creator_id:proof.creator_id,creation_commit:proof.creation_commit},nativeMediaScope,nativeMediaDurationMs:verifiedVideoDurationMs(d.state.version,v),recheck};
}

// Historical private native-upload proof is a durable exact assigned lease
// receipt minted at ready, not an arbitrary job ID or the mutable current
// orchestrator assignment. Verify the pinned historic Git state and genesis.
export async function verifyNativeMediaHistorical(env,b,auth,expected,lease,fetcher=fetch){
 try{
  if(env.NATIVE_FINAL_MEDIA_SCOPE_ENABLED!=='1'||!obj(lease)||Object.keys(lease).sort().join(',')!=='account_id,agent,claimed_at,creation_instance,creator_id,generation,input_digest,job_id,lease_epoch,run_id,selection_revision,source_head,source_revision,step_id,upload_id'||!hex(lease.upload_id,64)||!hex(lease.job_id,32)||!hex(lease.source_head,40)||!hex(lease.input_digest,64)||!['source_revision','generation','selection_revision','lease_epoch','claimed_at'].every(k=>Number.isSafeInteger(lease[k])&&lease[k]>0)||typeof lease.account_id!=='string'||!/^(?:portal-[A-Za-z0-9_-]{22}|console-drive-[a-f0-9]{64})$/.test(lease.account_id))return false;
  const selected=await resolveUploadDriveMedia(env,b,auth,fetcher),scope=selected.nativeMediaScope;
  if(!obj(expected)||styleCanonical(expected)!==styleCanonical(scope)||lease.run_id!==scope.run||lease.creation_instance!==scope.creation_instance||lease.creator_id!==scope.creator_id||lease.source_revision>=scope.source_revision||lease.source_head===scope.source_head)return false;
  const historic=await details(env,fetcher,lease.source_head,'video',lease.run_id),s=historic?.state;
  if(!s||s.revision!==lease.source_revision||s.creation_instance!==scope.creation_instance)return false;
  const origin=await receipt(env,'video',lease.run_id,s,fetcher,historic.text);
  if(origin?.creator_id!==scope.creator_id||origin.creation_commit!==selected.authorization.creation_commit)return false;
  const producer=workflowGraph(s.format,s.version,s.route).at(-2)?.id,assignment=manualAssignment(s,producer);
  // The final stage is review, not a producer. Only the exact canonical
  // native assignment and selection receipt can certify this historical job.
  if(!producer||lease.step_id!==producer||!assignment||assignment.mode==='manual_external'||assignment.agent!==lease.agent||assignment.selection_revision!==lease.selection_revision||assignment.input_digest!==lease.input_digest||s.steps?.[producer]?.state!=='pending'||lease.claimed_at<assignment.iat||lease.claimed_at>=assignment.exp)return false;
  await selected.recheck();return true;
 }catch{return false}
}

// Private artifact resolver: verifies immutable current-state and genesis blobs
// using the same canonical lifecycle checks. No mutation or user-facing route.
export async function verifiedNativeArtifactSource(env,run,sourceHead,sourceRevision,fetcher=fetch){
 if(!native(run)||!hex(sourceHead,40)||!Number.isSafeInteger(sourceRevision)||sourceRevision<1)return null;
 try{
  const d=await details(env,fetcher,sourceHead,'video',run);
  if(!d||d.state.revision!==sourceRevision)return null;
  const proof=await receipt(env,'video',run,d.state,fetcher,d.text);
  return proof?{creation_instance:proof.creation_instance,creator_id:proof.creator_id,creation_commit:proof.creation_commit,state_sha256:proof.state_sha256}:null;
 }catch{return null}
}

// Verified canonical lifecycle receipt; never infer creator from slug, Git author or viewer.
async function currentOwnershipMember(env,p,r,fetcher){
 if(!valid(p,r))return null;
 const {oid:h}=await head(env,fetcher),d=await details(env,fetcher,h,p,r);
 if(!d)return null;
 const m=await receipt(env,p,r,d.state,fetcher,d.text);
 return m&&(await head(env,fetcher)).oid===h?m:null;
}
export async function creatorRunAvatar(env,scope,recheck,fetcher=fetch){
 try{
  if(!scope||!valid(scope.pipeline,scope.run))return {status:404};
  if(!await recheck())return {status:403};
  const canonical=()=>env.WORKFLOW_DB.prepare('SELECT 1 AS present FROM run_ownership WHERE pipeline=? AND run=? LIMIT 1').bind(scope.pipeline,scope.run).first();
  // Historical generic ledger only when there has never been a canonical
  // lifecycle receipt for this slug. A mismatch/replacement/tombstone must
  // not fall back into obsolete author information, even during avatar read.
  if(scope.pipeline!=='video'&&!await canonical())return legacyCreatorRunAvatar(env,scope,async()=>await recheck()&&!await canonical(),fetcher);
  return readRunCreatorAvatar(env.WORKFLOW_DB,scope,recheck,(p,r)=>currentOwnershipMember(env,p,r,fetcher),env.WORKFLOW_DRIVE_PROVIDER,(m,bytes)=>ownershipCreatorRow(env,m,bytes));
 }catch{return {status:503}}
}

// An existing human-created run authorizes completion of its own reserved
// central layout, not a new run, a deletion, or another account's storage.
// Drain only one due row per existing scheduler wake; no provider calls idle.
export async function resumePendingServer(env,fetcher=fetch){
 if(env.SERVER_DRIVE_STORAGE_ENABLED!=='true')return;
 // Record the scheduler's attempt atomically before checking Git or the
 // provider. A stale/tombstoned/replaced run may return before taking its
 // storage lease; without this rotation it stays oldest forever and prevents
 // all later pending runs from progressing. The timestamp is not readiness
 // or ownership proof, and no file/lease/immutable receipt is changed here.
 const t=now(),row=await env.DB.prepare("UPDATE server_run_drive SET updated=? WHERE (pipeline,run,creation_instance)=(SELECT pipeline,run,creation_instance FROM server_run_drive WHERE status='pending' AND lease_until<=? AND updated<=? ORDER BY updated,pipeline,run,creation_instance LIMIT 1) AND status='pending' AND lease_until<=? AND updated<=? RETURNING pipeline,run,creation_instance,creator_id,source_head").bind(t,t,t-10,t,t-10).first();
 if(!row||!valid(row.pipeline,row.run)||!hex(row.creation_instance,32)||!hex(row.creator_id,64))return;
 try{
  const {oid:h}=await head(env,fetcher),d=await details(env,fetcher,h,row.pipeline,row.run);
  if(!d||d.state.creation_instance!==row.creation_instance)return;
  const proof=await receipt(env,row.pipeline,row.run,d.state,fetcher,d.text);
  if(!proof||proof.creator_id!==row.creator_id||proof.creation_commit!==row.source_head)return;
  const k=await env.DB.prepare("SELECT created FROM drive_access_keys WHERE profile=?").bind(proof.drive_profile).first();
  if(!k?.created||(await head(env,fetcher)).oid!==h)return;
  await connectExistingServer(env,{pipeline:row.pipeline,run:row.run,creation_instance:row.creation_instance,creator_id:row.creator_id,source_head:h,profile:proof.drive_profile,key_created:k.created},fetcher)
 }catch{console.warn('Automatic server connection pending; exact storage verification did not complete.')}
}
