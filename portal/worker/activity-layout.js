// Read-only current-run activity rows. Keep real agent, step and state labels.
// Reuses the same agent identity, card and accent layout as Assignment rows.
export const activityLayoutCss=`
:is(#workflow-shell,.workspace-main) .activity-layout-row{grid-template-columns:minmax(100px,.9fr) minmax(0,1.35fr);gap:8px 14px;padding:10px 12px 10px 20px;border:1px solid #303030;margin:0 0 6px;background:#000}
:is(#workflow-shell,.workspace-main) .activity-layout-row:is([data-assignment-state="done"],[data-assignment-state="completed"],[data-assignment-state="approved"]){--assignment-accent:#64cf93;--assignment-state-text:#64cf93}
:is(#workflow-shell,.workspace-main) .activity-layout-row:is([data-assignment-state="pending"],[data-assignment-state="ready"],[data-assignment-state="claimed"],[data-assignment-state="running"],[data-assignment-state="paused"]){--assignment-accent:#ffdf43;--assignment-state-text:#ffdf43}
:is(#workflow-shell,.workspace-main) .activity-layout-row:is([data-assignment-state="blocked"],[data-assignment-state="failed"]){--assignment-accent:#f08a8a;--assignment-state-text:#f08a8a}
:is(#workflow-shell,.workspace-main) .activity-layout-row>.assignment-layout-agent{width:100%;min-height:42px}
:is(#workflow-shell,.workspace-main) .activity-step-heading{display:flex;align-items:flex-start;gap:8px;min-width:0;overflow-wrap:anywhere}
:is(#workflow-shell,.workspace-main) .activity-step-dot{display:block;width:7px;height:7px;flex:0 0 7px;margin-top:5px;border-radius:50%;background:var(--assignment-accent)}
:is(#workflow-shell,.workspace-main) .activity-layout-row .activity-status{margin:0 0 0 15px;padding:0;border:0;border-radius:0;background:transparent;color:var(--assignment-state-text);font-size:11px;font-weight:600;white-space:normal;overflow-wrap:anywhere;display:block}
:is(#workflow-shell,.workspace-main) .activity-layout-row .activity-status::before{display:none}
:is(#workflow-shell,.workspace-main) .activity-layout-row .activity-deliverable{margin:2px 0 0 15px;overflow-wrap:anywhere}
:is(#workflow-shell,.workspace-main) .activity-layout-row>:nth-child(n+3){grid-column:1/-1;min-width:0}
@media(max-width:760px){:is(#workflow-shell,.workspace-main) .activity-layout-row{grid-template-columns:minmax(94px,1fr) minmax(0,1.35fr);gap:8px 10px;padding:9px 10px 9px 19px}}
@media(max-width:350px){:is(#workflow-shell,.workspace-main) .activity-layout-row{grid-template-columns:minmax(86px,1fr) minmax(0,1.15fr);gap:8px;padding-left:18px}:is(#workflow-shell,.workspace-main) .activity-layout-row>.assignment-layout-agent{padding:6px;gap:5px}}
`;
// Kept self-contained so the actual Worker can serialize this function into
// the authenticated client. No DOM HTML injection, fetch or session changes.
export function renderActivityRow(make,{tag='div',rowClass='step-row',id,label,index,agent,icon,state,detail}){
 const key=typeof id==='string'&&id?id:'',name=typeof label==='string'&&label?label:key||'Unknown step';
 const prefix=/^(\d{2,})-/.exec(key)?.[1],number=prefix||(Number.isInteger(index)&&index>=0?String(index+1).padStart(2,'0'):'');
 const title=(number?number+' ':'')+(prefix&&name===key?key.slice(prefix.length+1):name);
 const actual=typeof state==='string'?state:'other';
 const kind=['done','completed','approved'].includes(actual)?'done':['claimed','running'].includes(actual)?'active':['blocked','failed'].includes(actual)?'blocked':'other';
 const statuses={done:'Completed',completed:'Completed',approved:'Approved',claimed:'Claimed',running:'Running',blocked:'Blocked',failed:'Failed',pending:'Pending',ready:'Ready',paused:'Paused',skipped:'Skipped',cancelled:'Cancelled'};const status=Object.hasOwn(statuses,actual)?statuses[actual]:'Unavailable';
 const row=make(tag,undefined,rowClass+' assignment-layout-row activity-layout-row');row.dataset.state=actual;row.dataset.assignmentState=actual;row.dataset.activityStep=key;
 const identity=make('div',undefined,'assignment-layout-agent'),mark=make('span',undefined,'assignment-mark');mark.setAttribute('aria-hidden','true');
 if(icon)mark.append(icon);else mark.textContent='—';identity.append(mark,make('strong',typeof agent==='string'&&agent?agent:'Unavailable','assignment-agent'));
 const task=make('div',undefined,'assignment-layout-task'),heading=make('div',undefined,'activity-step-heading'),dot=make('span',undefined,'activity-step-dot');dot.setAttribute('aria-hidden','true');heading.append(dot,make('strong',title,'activity-step-title'));
 const chip=make('span',status,'status-label chip activity-status');chip.dataset.state=actual;chip.dataset.kind=kind;task.append(heading,chip);
 if(typeof detail==='string'&&detail)task.append(make('p',detail,'meta activity-deliverable'));row.append(identity,task);return row;
}
