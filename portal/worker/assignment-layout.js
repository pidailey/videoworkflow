// Identical assignment presentation contract for the independent Console and Workflow workers.
// Keep the sibling module byte-identical; role checks, data and editors remain local.
export const assignmentLayoutCss=`
/* One shared agent-first visual card; all status colors still have visible text. */
:is(#workflow-shell,.workspace-main) .assignment-layout-row{--assignment-accent:#666;--assignment-state-text:#a8a8a8;position:relative;display:grid;grid-template-columns:minmax(64px,1fr) minmax(72px,1.3fr) auto auto;align-items:center;gap:8px 12px;min-width:0;min-height:56px;margin:0;padding:10px 12px 10px 20px;border:1px solid #303030;border-radius:10px;background:#000;box-shadow:none}
:is(#workflow-shell,.workspace-main) .assignment-layout-row::before{content:"";position:absolute;inset-block:10px;left:5px;width:3px;background:var(--assignment-accent);border-radius:0;pointer-events:none}
:is(#workflow-shell,.workspace-main) .assignment-layout-row:is([data-assignment-state="ready"],[data-assignment-state="done"]){--assignment-accent:#64cf93;--assignment-state-text:#64cf93}
:is(#workflow-shell,.workspace-main) .assignment-layout-row:is([data-assignment-state="claimed"],[data-assignment-state="paused"]){--assignment-accent:#ffdf43;--assignment-state-text:#ffdf43}
:is(#workflow-shell,.workspace-main) .assignment-layout-row:is([data-assignment-state="blocked"],[data-assignment-state="failed"]){--assignment-accent:#f08a8a;--assignment-state-text:#f08a8a}
:is(#workflow-shell,.workspace-main) .assignment-layout-row>.assignment-layout-agent{display:flex;align-items:center;gap:8px;min-width:0;min-height:42px;padding:6px 8px;border:1px solid #303030;border-radius:8px;background:#0a0a0a;overflow-wrap:anywhere}
:is(#workflow-shell,.workspace-main) .assignment-layout-agent :is(.assignment-logo,.assignment-mark,.pipeline-agent-slot){display:grid;place-items:center;width:28px;height:28px;flex:0 0 28px;border-radius:6px;border:1px solid #292929;background:#111;color:#999;font-size:12px}
:is(#workflow-shell,.workspace-main) .assignment-layout-agent :is(.assignment-logo,.assignment-mark,.pipeline-agent-slot) img{width:22px;height:22px;object-fit:contain;display:block}
:is(#workflow-shell,.workspace-main) .assignment-layout-agent :is(strong,.assignment-agent,.universal-agent-mark){display:flex;align-items:center;gap:7px;font-weight:650;color:#f0f0f0;font-size:13px;line-height:1.25;min-width:0;overflow-wrap:anywhere}
:is(#workflow-shell,.workspace-main) .assignment-layout-agent .universal-agent-mark img,:is(#workflow-shell,.workspace-main) .assignment-layout-agent .universal-agent-mark:not(:has(img))::before{box-sizing:border-box;width:28px;height:28px;flex:0 0 28px;padding:3px;border:1px solid #292929;border-radius:6px;background:#111;object-fit:contain}
:is(#workflow-shell,.workspace-main) .assignment-layout-agent .universal-agent-mark:not(:has(img))::before,:is(#workflow-shell,.workspace-main) .assignment-layout-agent .pipeline-agent-slot:empty::before{content:"—";color:#999;text-align:center;line-height:20px}
:is(#workflow-shell,.workspace-main) .assignment-layout-agent small{display:block;color:var(--muted);font-size:10px;line-height:1.3;margin-top:2px;overflow-wrap:anywhere}
:is(#workflow-shell,.workspace-main) .assignment-layout-task{display:grid;gap:3px;min-width:0;overflow-wrap:anywhere}
:is(#workflow-shell,.workspace-main) .assignment-layout-task :is(strong,.assignment-step){font-size:14px;font-weight:650;color:var(--text);line-height:1.25;overflow-wrap:anywhere}
:is(#workflow-shell,.workspace-main) .assignment-layout-task :is(small,.assignment-id,.meta){font-size:11px;line-height:1.35;color:var(--muted);margin:0;overflow-wrap:anywhere}
:is(#workflow-shell,.workspace-main) .assignment-layout-state{display:flex;align-items:center;justify-content:flex-start;min-width:0;color:var(--assignment-state-text);font-size:11px;font-weight:600;line-height:1.25;white-space:normal;overflow-wrap:anywhere;max-width:110px}
:is(#workflow-shell,.workspace-main) .assignment-layout-state :is(.pill,.assignment-state){margin:0;border:0;background:transparent;color:inherit;padding:0;font-size:inherit;font-weight:inherit}
:is(#workflow-shell,.workspace-main) .assignment-layout-controls{display:flex;align-items:center;justify-content:flex-end;min-width:0;gap:6px}
:is(#workflow-shell,.workspace-main) .assignment-layout-controls:empty{display:none}
:is(#workflow-shell,.workspace-main) .assignment-layout-controls :is(.assignment-open,.assignment-action){min-height:36px;min-width:68px;padding:7px 10px;border-radius:8px;font-size:12px;white-space:nowrap}
:is(#workflow-shell,.workspace-main) .assignment-layout-controls :is(.assignment-open,.assignment-action):not(:disabled){border-color:#ffdf43;color:#ffdf43;background:transparent}
:is(#workflow-shell,.workspace-main) .assignment-layout-controls select{max-width:100%;min-width:0}
:is(#workflow-shell,.workspace-main) .assignment-layout-controls>select{width:120px;max-width:100%;font-size:14px}
:is(#workflow-shell,.workspace-main) .assignment-layout-controls:has(.assignment-editor){grid-column:1/-1;display:block;border-top:1px solid #2a2a2a;padding-top:8px}
:is(#workflow-shell,.workspace-main) .assignment-layout-row>.assignment-editor{grid-column:1/-1}
@media(max-width:900px){:is(#workflow-shell,.workspace-main) .assignment-layout-row{grid-template-columns:minmax(92px,1fr) minmax(0,1.35fr);gap:8px 10px;padding:9px 10px 9px 19px}:is(#workflow-shell,.workspace-main) .assignment-layout-state{grid-column:1}:is(#workflow-shell,.workspace-main) .assignment-layout-controls{grid-column:2}:is(#workflow-shell,.workspace-main) .assignment-layout-controls:has(.assignment-editor){grid-column:1/-1}:is(#workflow-shell,.workspace-main) .assignment-layout-agent{min-height:42px}:is(#workflow-shell,.workspace-main) .assignment-layout-state{max-width:none}}
@media(max-width:760px),(pointer:coarse){:is(#workflow-shell,.workspace-main) .assignment-layout-controls :is(.assignment-open,.assignment-action),:is(#workflow-shell,.workspace-main) .assignment-layout-row select{min-height:44px}:is(#workflow-shell,.workspace-main) .assignment-layout-row select{font-size:16px}}
`;
