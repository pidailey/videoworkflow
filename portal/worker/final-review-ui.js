// Public-safe display only. Canonical native IDs stay fixed for historical
// receipts and claims. A verified final review is NOT a provider upload.
export function finalReviewPresentation(run,id,state){
 const short=run?.version===7&&run.format==='short',video=run?.version===8&&run.format==='video'&&['topic','reference'].includes(run.route),clip=run?.version===9&&run.format==='clip';
 if(!short&&!video&&!clip)return null;
 const step=clip?'02-upload':video&&run.route==='topic'?'06-upload':'04-upload';
 if(id!==undefined&&id!==step)return null;
 const status=run.final_review,mode=run.publication?.mode==='review'&&Object.keys(run.publication).length===1;
 if(!['pending','verified','unverified'].includes(status)&&!mode)return null;
 const steps=Array.isArray(run.steps)?run.steps:Array.isArray(run.view?.steps)?run.view.steps:[];
 const actual=state??steps.find(x=>x?.id===step)?.state;
 // A done marker without current proof cannot count as completed review.
 const done=['done','completed','approved'].includes(actual);
 const verified=status==='verified'&&done,blocked=status==='unverified'||done&&!verified;
 const message=verified?'Final review recorded · Publishing is separate.':blocked?'Final review unverified · Upload blocked.':status==='pending'?'Metadata, source and summary review · Publishing is separate.':'Final review verification unavailable · Upload blocked.';
 return {id:step,label:'Final Review',message,state:blocked?'blocked':actual==='ready'&&!mode?'pending':actual,verified,blocked};
}
