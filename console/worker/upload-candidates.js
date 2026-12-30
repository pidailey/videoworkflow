// Creator-scoped read-only projection. Git metadata is not proof of physical media.
// Do not return provider object IDs, locations, hashes, private receipts or URLs.
import {projectRunCreative,workflowGraph,publicationProjection} from './creative-projection.js';
import {readUploadCandidateSnapshot} from './run-lifecycle.js';
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const runName=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v)&&!v.startsWith('draft-');
const validRevision=v=>Number.isSafeInteger(v)&&v>0;
const err=(status)=>{const e=Error('Upload unavailable');e.status=status;throw e};
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});

export function projectUploadCandidate({source_head:snapshotHead,state,artifacts,handoff_packages=[],review_metadata_verified=false}){
 if(!hex(snapshotHead,40)||!runName(state?.run)||!hex(state.creation_instance,32)||!validRevision(state.revision)||!Array.isArray(artifacts)||artifacts.length>250)err(503);
 // Validate native topology, assignment dependencies and independent review
 // schema using the same canonical projection already used by both dashboards.
 const {publication,final_review,...safeState}=state;
 const publicReview=publicationProjection(state,{artifacts,handoff_packages});
 const projected=projectRunCreative({...safeState,artifacts,...publicReview});
 const graph=workflowGraph(state.format,state.version,state.route),upload=graph.at(-1),render=graph.at(-2);
 if(!upload?.id?.endsWith('-upload')||!render||!projected.steps?.[upload.id])err(503);
 const final=artifacts.filter(v=>v?.type==='final_video');
 const video=final[0],contract=state.version===7?video?.short_contract:video?.format_contract;
 const outputRecorded=final.length===1&&video.verified===true&&video.accessible===true&&hex(video.sha256,64)&&Number.isSafeInteger(video.size)&&video.size>0&&contract?.video_sha256===video.sha256;
 const review=state.version===7?projected.short_review:projected.format_review;
 const reviewRecorded=!!review?.qa&&outputRecorded&&projected.steps[render.id]?.state==='done';
 const approvals=Array.isArray(state.approval_log)?state.approval_log.filter(x=>x?.gate==='final'):[];
 const last=approvals.at(-1);
 const approvedRecorded=projected.approvals.final==='approved'&&hex(last?.scope_sha256,64)&&validRevision(last?.revision)&&last.revision<=state.revision&&typeof last?.quote==='string'&&!!last.quote.trim();
 const stage=projected.steps[upload.id].state;
 const reviewVerified=reviewRecorded&&approvedRecorded&&publicReview.final_review==='verified'&&review_metadata_verified===true;
 const finalApproved=reviewVerified&&projected.publication?.mode==='review';
 // Verified means metadata and canonical report linkage only. Full private
 // QA scope/artifact/approval recomputation and provider readback are not implemented
 // in this read-only route. In particular, a green folder or an accessible
 // registry flag must not be used to claim an actual playable output.
 let reason='verified_media_receipt_missing';
 if(stage==='done'&&state.publication?.mode!=='review')reason='already_published';
 else if(stage==='claimed'||stage==='blocked'&&state.steps[upload.id]?.claimed_at)reason=state.publication?.mode==='review'?'review_in_progress':'upload_in_progress';
 else if(!outputRecorded)reason='final_output_missing';
 else if(!reviewRecorded)reason='independent_review_required';
 else if(!approvedRecorded)reason='final_approval_required';
 else if(reviewVerified&&finalApproved)reason='approved_review_pending_media';
 else reason='upload_review_required';
 return {run:state.run,format:state.format,revision:state.revision,creation_instance:state.creation_instance,source_head:snapshotHead,upload_step:upload.id,state:stage,final_output_recorded:outputRecorded,review_recorded:reviewRecorded,final_approval_recorded:approvedRecorded,review_verified:reviewVerified,final_approved:finalApproved,media_available:false,preview_url:null,upload_available:false,reason};
}
export async function uploadCandidates(env,auth,fetcher=fetch){
 try{
  const values=await readUploadCandidateSnapshot(env,auth,fetcher);
  return json({available:true,candidates:values.map(projectUploadCandidate).filter(c=>c.review_verified===true&&c.final_approved===true)})
 }catch(e){const status=[403,409,503].includes(e?.status)?e.status:503;return json({error:status===403?'Verified creator access required.':status===409?'Exact source changed; refresh.':'Upload candidates unavailable.'},status)}
}
