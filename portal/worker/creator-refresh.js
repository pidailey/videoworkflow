// Browser-only badge refresh cadence. No workflow mutation, automatic run
// creation, draft repaint or independent repeating timer. Existing visible
// shell schedulers call due()/tick(); one automatic GET per minute at most.
export function createCreatorRefreshPoll({snapshot,read,apply,settled=()=>{},now=()=>Date.now(),schedule=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id)}){
 const interval=60000,deadline=15000;
 let seen=null,serial=0,nextAt=0,globalNextAt=0,flight=null,resumePending=false;
 function current(){
  let s;try{s=snapshot()}catch{s=null}
  const key=typeof s?.key==='string'&&s.key?s.key:null;
  if(key!==seen){seen=key;serial++;nextAt=key===null?0:now()+(resumePending?0:interval);if(key!==null)resumePending=false}
  return key===null?null:s
 }
 function due(){return current()&&!flight?Math.max(nextAt,globalNextAt):null}
 function pause(resume=false){seen=null;serial++;nextAt=0;resumePending=resume===true;flight?.controller?.abort()}
 async function tick(){
  const s=current();if(!s||flight||now()<Math.max(nextAt,globalNextAt))return false;
  const epoch=serial,token={controller:typeof AbortController==='function'?new AbortController():null};flight=token;
  // Deadline is only a single in-flight GET abort timer, not a polling lane.
  let timeout;
  try{
   const timed=new Promise((_,reject)=>{timeout=schedule(()=>{token.controller?.abort();reject(Error('Creator refresh timed out.'))},deadline)});
   let result=null;
   try{result=await Promise.race([Promise.resolve().then(()=>read(token.controller?.signal)),timed])}catch{}
   if(flight===token&&epoch===serial&&current()?.key===s.key&&serial===epoch){try{apply(result,s.scope)}catch{}}
  }finally{
   if(timeout!==undefined)cancel(timeout);
   if(flight===token){flight=null;globalNextAt=now()+interval;nextAt=Math.max(nextAt,globalNextAt)}
   settled()
  }
  return true
 }
 return {due,tick,pause}
}
