// Signed exact-main publisher projects only the independently replayed
// generic journal. These closed observations never contain run names, source
// report hashes, quotes, user identities or private input/definition labels.
import catalog from './pipeline-catalog.js';
import {opaqueNoticeStatement,policyReady} from './discord-notifications.js';
const definitions=new Map(catalog.pipelines.map(d=>[d.id,d]));
const agents=new Set(['ChatGPT','Gemini','Claude','Muse']);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const err=()=>{throw Error('Invalid generic observation')};
const agent=x=>x===null||agents.has(x);
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),v=>v.toString(16).padStart(2,'0')).join('');
const initial=r=>r.specs.map(()=>({state:'pending',agent:null,approved:false}));
const depsDone=(r,states,i)=>r.specs[i].deps.every(x=>states[x-1].state==='done');
function stateView(r,states,i){
 const v=states[i],ready=v.state==='pending'&&v.agent!==null&&depsDone(r,states,i)&&(!r.specs[i].gate||v.approved);
 return {step:i+1,agent:v.agent,state:v.state,ready};
}
function readiness(r,states,i){
 const v=states[i];
 if(v.state!=='pending'||v.agent===null||!depsDone(r,states,i))return null;
 return r.specs[i].gate&&!v.approved?'approval_waiting':'handoff';
}
function nextIndex(r,states){
 for(const pred of [(_,i)=>states[i].state==='claimed',(_,i)=>readiness(r,states,i)==='handoff',(_,i)=>readiness(r,states,i)==='approval_waiting',(_,i)=>states[i].state==='pending'&&depsDone(r,states,i),(_,i)=>states[i].state==='pending']){
  const n=states.findIndex(pred);if(n>=0)return n;
 }return -1;
}
function details(r,states,revision,stage=null,focal=-1){
 // Current catalog alignment was proven by the publisher, and is rechecked
 // below. A historically drifted non-Builder definition stays generic.
 if(r.custom&&r.pipeline!=='builder')return null;
 const n=focal>=0?focal:nextIndex(r,states);
 return {schema:3,pipeline:r.pipeline,custom:r.custom,revision,total:states.length,
   completed:states.flatMap((s,i)=>s.state==='done'?[{step:i+1,agent:s.agent}]:[]),
   stage,next:n<0?null:stateView(r,states,n),waiting:n>=0&&readiness(r,states,n)==='approval_waiting'};
}
function apply(r,states,event){
 const ix=event.step-1;
 if(event.action==='assign'){
  for(const c of event.changes){const v=states[c.step-1];if(v.state!=='pending')err();v.agent=c.agent;v.approved=false}
 }else{
  const v=states[ix],spec=r.specs[ix];if(v.agent===null||!depsDone(r,states,ix))err();
  if(event.action==='approve'){if(v.state!=='pending'||!spec.gate)err();v.approved=true}
  else{if(v.agent!==event.agent)err();
   if(event.action==='claim'){if(v.state!=='pending'||spec.gate&&!v.approved)err();v.state='claimed'}
   else if(event.action==='release'){if(v.state!=='claimed')err();v.state='pending';v.approved=false}
   else if(event.action==='complete'){if(v.state!=='claimed')err();v.state='done'}
   else err();
  }
 }
}
export function validateGenericObservation(input){
 if(!Array.isArray(input)||input.length>100)err();
 const seen=new Set(),out=[];
 for(const raw of input){
  if(!exact(raw,['pipeline','instance','custom','specs','events'])||!definitions.has(raw.pipeline)||!hex(raw.instance)||seen.has(raw.instance)||typeof raw.custom!=='boolean'||!Array.isArray(raw.specs)||!raw.specs.length||raw.specs.length>24||!Array.isArray(raw.events)||raw.events.length>999)err();
  seen.add(raw.instance);
  const size=raw.specs.length,ordinal=x=>Number.isSafeInteger(x)&&x>=1&&x<=size;
  const specs=raw.specs.map(s=>{if(!exact(s,['deps','gate'])||typeof s.gate!=='boolean'||!Array.isArray(s.deps)||!s.deps.every(ordinal)||new Set(s.deps).size!==s.deps.length)err();return {deps:[...s.deps],gate:s.gate}});
  const visiting=new Set(),done=new Set();function visit(i){if(done.has(i))return;if(visiting.has(i))err();visiting.add(i);for(const d of specs[i-1].deps)visit(d);visiting.delete(i);done.add(i)}for(let i=1;i<=size;i++)visit(i);
  if(!raw.custom){const d=definitions.get(raw.pipeline),idx=new Map(d.stages.map((s,i)=>[s.id,i+1]));if(JSON.stringify(specs)!==JSON.stringify(d.stages.map(s=>({deps:s.dependsOn.map(x=>idx.get(x)),gate:s.approvalRequired}))))err()}
  const events=raw.events.map(e=>{
   if(e?.action==='assign'){
    if(!exact(e,['action','changes'])||!Array.isArray(e.changes)||!e.changes.length||e.changes.length>size||e.changes.some(c=>!exact(c,['step','agent'])||!ordinal(c.step)||!agent(c.agent))||new Set(e.changes.map(c=>c.step)).size!==e.changes.length)err();
    return {action:'assign',changes:e.changes.map(c=>({step:c.step,agent:c.agent}))};
   }
   if(e?.action==='approve'){if(!exact(e,['action','step'])||!ordinal(e.step))err();return {action:'approve',step:e.step}}
   if(!exact(e,['action','step','agent'])||!['claim','complete','release'].includes(e.action)||!ordinal(e.step)||!agents.has(e.agent))err();
   return {action:e.action,step:e.step,agent:e.agent};
  });
  const r={pipeline:raw.pipeline,instance:raw.instance,custom:raw.custom,specs,events},state=initial(r);
  for(const e of r.events)apply(r,state,e);
  out.push(r);
 }return out;
}
const prefix=(r,revision)=>hash({pipeline:r.pipeline,specs:r.specs,events:r.events.slice(0,revision-1)});
// Caller supplies this only for a verified signed CI action. Statements are
// committed with the existing native ingest transaction and action sequence.
// A first complete observation records baseline silently. Retain inactive
// cursors indefinitely; replay after deletion/recreation cannot re-notify.
export async function genericObservationBatch(db,input,env,t,observedAt,complete=true){
 const runs=validateGenericObservation(input),ready=policyReady(env),stamp=Date.parse(observedAt);
 if(!Number.isFinite(stamp))err();
 const marker=await db.prepare("SELECT payload FROM workspace WHERE id='generic_notice_observation'").first();
 const config=await db.prepare("SELECT generation,updated FROM discord_notification_config WHERE id=1").first();
 const generation=Number(config?.generation)||0;
 let baseline=false,prevComplete=false;try{const m=JSON.parse(marker?.payload||'null');baseline=m?.generation===generation;prevComplete=m?.complete===true}catch{}
 // A configuration generation transition may straddle unobserved commits.
 // The first observation in a newly bound generation is always baseline.
 // Same-second config changes are deliberately ambiguous and not notified.
 const postConfig=Number(config?.updated)<Math.floor(stamp/1000);
 baseline=baseline&&postConfig;
 const changes=[],notices=[],keep=runs.map(r=>r.instance);
 const previous=new Map();
 if(keep.length){
  const result=await db.prepare('SELECT instance,revision,digest,active FROM generic_notice_runs WHERE instance IN ('+keep.map(()=>'?').join(',')+')').bind(...keep).all();
  for(const row of result.results)previous.set(row.instance,row);
 }
 for(const r of runs){
  const prior=previous.get(r.instance);
  const revision=r.events.length+1,digest=await prefix(r,revision);
  // A rewritten or regressed instance is not an attributable transition.
  // Keep its old watermark, and do not block other independent/native events.
  if(prior&&(prior.revision>revision||prior.digest!==await prefix(r,prior.revision)))continue;
  const floor=!baseline||prior&&prior.active!==1||!prior&&(!complete||!prevComplete)?revision:prior?.revision??0;
  const states=initial(r);
  const add=async(category,rev,step,detail)=>{
   if(!ready||notices.length>=100)return;
   const id='generic:'+await hash([r.instance,rev,step,category]);
   const statement=opaqueNoticeStatement(db,id,category,true,stamp,detail);
   if(statement)notices.push(statement);
  };
  if(floor===0)await add('run_connected',1,0,details(r,states,1));
  for(let k=0;k<r.events.length;k++){
   const e=r.events[k],rev=k+2,before=states.map((v,i)=>({category:readiness(r,states,i),agent:v.agent}));
   apply(r,states,e);
   if(rev<=floor)continue;
   if(e.action==='complete')await add(states.every(s=>s.state==='done')?'workflow_complete':'stage_completed',rev,e.step,details(r,states,rev,e.step));
   for(let i=0;i<states.length;i++){
    const category=readiness(r,states,i);
    if(category&&(category!==before[i].category||states[i].agent!==before[i].agent))await add(category,rev,i+1,details(r,states,rev,null,i));
   }
  }
  if(!prior||prior.revision!==revision||prior.active!==1)changes.push([r.instance,revision,digest,t]);
 }
 // D1 has a 100-parameter bound. Up to 25 cursor writes per statement,
 // one inventory read; a stable snapshot performs no cursor upsert.
 const batch=[];
 for(let i=0;i<changes.length;i+=25){
  const group=changes.slice(i,i+25);
  batch.push(db.prepare("INSERT INTO generic_notice_runs(instance,revision,digest,active,updated) VALUES"+group.map(()=>"(?,?,?,1,?)").join(",")+" ON CONFLICT(instance) DO UPDATE SET revision=excluded.revision,digest=excluded.digest,active=1,updated=excluded.updated").bind(...group.flat()));
 }
 const inactive=db.prepare('UPDATE generic_notice_runs SET active=0 WHERE active=1'+(keep.length?' AND instance NOT IN ('+keep.map(()=>'?').join(',')+')':'')).bind(...keep);
 return [...(complete?[inactive]:[]),...notices,...batch,db.prepare("INSERT INTO workspace(id,payload,updated) VALUES('generic_notice_observation',?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated").bind(JSON.stringify({generation:postConfig?generation:0,complete}),t)];
}
