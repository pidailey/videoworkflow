// Shared browser scheduler. Keep the portal mirror byte-identical; both
// self-contained functions are serialized into authenticated browser JS.
// No timers, fetches, provider actions or global sync requests of its own.
export function createScopedPollScheduler({now=()=>Date.now(),limit=16}={}){
 const lanes=new Map(),maxLanes=Number.isFinite(limit)?Math.min(16,Math.max(1,Math.floor(limit))):16;
 const duration=(n,fallback)=>Number.isFinite(n)?Math.min(120000,Math.max(1000,n)):fallback;
 const clock=()=>{const t=now();return Number.isFinite(t)?t:Date.now()};
 function record(name,scope){
  if(typeof name!=='string'||!name||name.length>80)return null;
  let lane=lanes.get(name);
  if(!lane){if(lanes.size>=maxLanes)return null;lane={scope,epoch:0,nextAt:0,busy:null};lanes.set(name,lane)}
  // The lane key stays static; account, run and view identities only replace
  // its scope. No unbounded cache of previous runs or account identifiers.
  if(!Object.is(lane.scope,scope)){lane.scope=scope;lane.epoch++;lane.nextAt=0}
  return lane;
 }
 async function run(name,{eligible=false,scope='',interval=30000,backoff=60000,force=false,task}={}){
  const lane=record(name,scope);if(!lane)return {status:'unavailable'};
  if(!eligible||typeof task!=='function')return {status:'paused'};
  if(lane.busy)return {status:'busy'};
  if(!force&&clock()<lane.nextAt)return {status:'waiting',nextAt:lane.nextAt};
  const token={epoch:lane.epoch},isCurrent=()=>lane.busy===token&&lane.epoch===token.epoch;
  lane.busy=token;let ok=false;
  try{ok=(await task({scope,isCurrent}))!==false}catch{ok=false}
  const current=isCurrent();
  if(lane.busy===token)lane.busy=null;
  if(current){
   // Schedule from completion, not from ticks during the request. A slow
   // response cannot cause an immediate catch-up burst or stacked reads.
   lane.nextAt=Math.max(lane.nextAt,clock()+duration(ok?interval:backoff,ok?30000:60000));
  }
  return {status:current?(ok?'ok':'error'):'stale',nextAt:lane.nextAt};
 }
 function mark(name,{scope='',interval=30000}={}){
  const lane=record(name,scope);if(!lane)return false;
  // A scoped mutation already returned the updated payload. Mark its read
  // cadence without invoking any read, mutation, or unrelated lane.
  lane.nextAt=clock()+duration(interval,30000);return true;
 }
 function invalidate(name,{scope=''}={}){
  const lane=record(name,scope);if(!lane)return false;
  lane.epoch++;lane.nextAt=0;
  // Leave any old read in flight until it settles; client ownership/epoch
  // guards reject stale payloads. This prevents concurrent duplicate reads.
  return true;
 }
 return {run,mark,invalidate};
}
export function visiblePollPanel(panel,doc=typeof document==='undefined'?null:document,win=typeof window==='undefined'?null:window){
 if(!panel||doc&&doc.visibilityState&&doc.visibilityState!=='visible'||win?.navigator?.onLine===false)return false;
 if(panel.hidden||panel.closest?.('[hidden],[aria-hidden="true"]'))return false;
 if(win?.getComputedStyle){const style=win.getComputedStyle(panel);if(style.display==='none'||style.visibility==='hidden')return false}
 if(typeof panel.getClientRects==='function'&&!panel.getClientRects().length)return false;
 if(typeof panel.getBoundingClientRect==='function'){
  const box=panel.getBoundingClientRect(),width=win?.innerWidth??doc?.documentElement?.clientWidth,height=win?.innerHeight??doc?.documentElement?.clientHeight;
  if(Number.isFinite(width)&&Number.isFinite(height)&&width>0&&height>0){
   return box.right>0&&box.bottom>0&&box.left<width&&box.top<height&&box.right>box.left&&box.bottom>box.top;
  }
 }
 // Synthetic clients may expose only the explicit mounted/hidden flag.
 // Real browsers always provide geometry for the viewport intersection.
 return true;
}
