// Public-safe display projection only. A registered receipt is not a live
// readback of the stored bytes, and no UI resource request is needed.
export function draftHandoffPresentation(run){
 const clip=run?.version===9&&run.format==='clip',short=run?.version===7&&run.format==='short',video=run?.version===8&&run.format==='video'&&['topic','reference'].includes(run.route);
 if(clip||!short&&!video||run?.draft_handoff==='not_required')return null;
 const producer=video&&run.route==='topic'?'02-storyboard':'01-reference',steps=Array.isArray(run.steps)?run.steps:Array.isArray(run.view?.steps)?run.view.steps:[],at=steps.findIndex(s=>s?.id===producer);
 if(at<0||steps[at].state!=='done')return null;
 const pending=steps.slice(at+1).filter(s=>s&&typeof s.id==='string'&&!['done','skipped'].includes(s.state)).map(s=>s.id);
 if(!pending.length)return null;
 const status=run.draft_handoff,message=status==='registered'?'Private draft receipt registered · physical access not verified':status==='missing'?'Private draft package not registered':'Private draft package unverified — refresh source';
 return {blocked:status!=='registered',message,pending};
}
